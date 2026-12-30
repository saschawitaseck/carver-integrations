import {
  allowDemoRun,
  bearerAuthorized,
  clearSessionCookie,
  consumeOAuthState,
  createOAuthState,
  createReviewSession,
  csrfMatches,
  decryptSecret,
  deleteReviewSession,
  deleteTokenRecord,
  encryptSecret,
  escapeHtml,
  html,
  json,
  type KeyValueStore,
  loadReviewSession,
  loadTokenRecord,
  MemoryStore,
  page,
  privacyPage,
  sameOrigin,
  saveTokenRecord,
  sessionCookie,
  storeFromEnv,
  supportPage,
  termsPage,
  unauthorized,
  withCookie,
} from "@carver/core";
import type { Env } from "./env.ts";
import {
  authorizeUrl,
  DEFAULT_WEBHOOK_PUBLIC_KEY,
  draftReplyAction,
  exchangeCode,
  firstCalendarId,
  firstPipelineId,
  getValidToken,
  locationTokensFromCompany,
  PREFIX,
  pushInquiry,
  syncCalendarAvailability,
  uninstallHighLevelApp,
  verifyHighLevelWebhook,
} from "./ghl.ts";

const SESSION_COOKIE = "carver_ghl_session";

const fallbackStore = new MemoryStore();

function storeFor(env: Env): KeyValueStore {
  return storeFromEnv(env.TOKENS, fallbackStore);
}

function launchPage(connected: boolean, locationId: string | undefined, notice: string): string {
  const connect = connected
    ? `<p>HighLevel is connected${locationId ? ` for this business account` : ""}.</p>
       <p><a class="secondary" href="/disconnect${locationId ? `?locationId=${encodeURIComponent(locationId)}` : ""}">Disconnect HighLevel</a></p>
       <p><a href="/demo">Open the reviewer demo</a></p>`
    : `<p><a class="button" href="/oauth/start">Connect HighLevel</a></p>`;
  return page(
    "Carver for HighLevel",
    `<h1>Carver for HighLevel</h1>
     <p>Push Carver inquiries into HighLevel contacts and opportunities, sync calendar availability, and draft a reply with the workflow action Draft reply with Carver.</p>
     ${notice ? `<div class="card"><p>${escapeHtml(notice)}</p></div>` : ""}
     <div class="card">${connect}</div>
     <p><a href="/demo">Reviewer demo</a></p>
     <p class="muted">Install for a business account. Sample inquiries cover a salon, a plumber, a photographer, a caterer, a hall, and a studio.</p>`,
  );
}

function demoPage(options: {
  connected: boolean;
  csrf?: string;
  result?: string;
  error?: string;
}): string {
  const body = options.connected
    ? `<p>This sends the fictional sample inquiry <code>inq_salon_01</code> to the HighLevel business account connected in this browser, and shows the draft reply.</p>
       <form method="post" action="/demo">
         <input type="hidden" name="csrf" value="${escapeHtml(options.csrf ?? "")}">
         <p><label>Pipeline id, if Carver cannot read it automatically<br><input name="pipeline_id" autocomplete="off"></label></p>
         <p><button type="submit">Run the sample sync</button></p>
       </form>`
    : `<p>Connect a HighLevel business account first. The demo uses the connection stored for this browser.</p>
       <p><a class="button" href="/oauth/start">Connect HighLevel</a></p>`;
  return page(
    "Carver for HighLevel demo",
    `<h1>Reviewer demo</h1>
     ${options.error ? `<div class="card"><p>${escapeHtml(options.error)}</p></div>` : ""}
     <div class="card">${body}</div>
     ${options.result ? `<div class="card"><h2>Sample result</h2>${options.result}</div>` : ""}
     <p><a href="/launch">Back to the launch page</a></p>`,
  );
}

export async function handleRequest(
  request: Request,
  env: Env,
  fetchImpl: typeof fetch = fetch,
): Promise<Response> {
  const url = new URL(request.url);
  const store = storeFor(env);
  const encryptionKey = env.TOKEN_ENCRYPTION_KEY ?? "local-dev-key";

  try {
    if (url.pathname === "/health") {
      return json({ ok: true, service: "carver-highlevel" });
    }
    if (url.pathname === "/" || url.pathname === "/launch") {
      const session = await loadReviewSession(store, PREFIX, request, SESSION_COOKIE);
      const locationId =
        session?.session.account_id ?? url.searchParams.get("locationId") ?? undefined;
      const connected = locationId
        ? Boolean(await loadTokenRecord(store, PREFIX, locationId, encryptionKey, decryptSecret))
        : false;
      const notice =
        url.searchParams.get("connected") === "1" && connected ? "HighLevel is connected." : "";
      return html(launchPage(connected, connected ? locationId : undefined, notice));
    }
    if (url.pathname === "/privacy") {
      return html(privacyPage("Carver for HighLevel"));
    }
    if (url.pathname === "/terms") {
      return html(termsPage("Carver for HighLevel"));
    }
    if (url.pathname === "/support") {
      return html(supportPage("Carver for HighLevel"));
    }
    if (url.pathname === "/oauth/start") {
      if (!env.GHL_CLIENT_ID) {
        return html(
          page(
            "HighLevel is not configured",
            `<h1>HighLevel is not configured</h1><p>Set GHL_CLIENT_ID and GHL_CLIENT_SECRET before installing the app.</p>`,
          ),
          503,
        );
      }
      const state = await createOAuthState(store, PREFIX);
      return Response.redirect(authorizeUrl(env, state), 302);
    }
    if (url.pathname === "/oauth/callback") {
      const state = await consumeOAuthState(store, PREFIX, url.searchParams.get("state"));
      const code = url.searchParams.get("code");
      if (!state || !code) {
        return html(
          page(
            "HighLevel connection failed",
            `<h1>HighLevel connection failed</h1><p>The authorization response was missing a code or state.</p>`,
          ),
          400,
        );
      }
      const tokens = await exchangeCode(env, code, fetchImpl);
      const records = tokens.extra?.locationId
        ? [tokens]
        : await locationTokensFromCompany(env, tokens, fetchImpl);
      if (records.length === 0) {
        return json({ error: "The app is not installed on any sub-account yet." }, 502);
      }
      for (const record of records) {
        const id = record.extra?.locationId ?? "";
        await saveTokenRecord(store, PREFIX, id, record, encryptionKey, encryptSecret);
      }
      const ids = records.map((record) => record.extra?.locationId ?? "");
      const created = await createReviewSession(store, PREFIX, ids[0] ?? "");
      const list = ids.map((id) => `<li>${escapeHtml(id)}</li>`).join("");
      return withCookie(
        html(
          page(
            "HighLevel connected",
            `<h1>HighLevel connected</h1><p>${ids.length === 1 ? "Business account" : "Business accounts"} connected:</p><ul>${list}</ul><p><a href="/launch">Open the launch page</a></p><p><a href="/demo">Open the reviewer demo</a></p>`,
          ),
        ),
        sessionCookie(SESSION_COOKIE, created.id),
      );
    }
    if (url.pathname === "/disconnect") {
      const session = await loadReviewSession(store, PREFIX, request, SESSION_COOKIE);
      const locationId = session?.session.account_id ?? url.searchParams.get("locationId");
      let uninstallFailed = false;
      if (locationId) {
        const record = await loadTokenRecord(
          store,
          PREFIX,
          locationId,
          encryptionKey,
          decryptSecret,
        );
        if (record) {
          try {
            const valid = await getValidToken(env, store, locationId, fetchImpl);
            await uninstallHighLevelApp({
              env,
              accessToken: valid.access_token,
              locationId,
              fetchImpl,
            });
          } catch {
            uninstallFailed = true;
          }
          await deleteTokenRecord(store, PREFIX, locationId);
        }
      }
      if (session) {
        await deleteReviewSession(store, PREFIX, session.id);
      }
      const note = uninstallFailed
        ? "<p>Carver removed its stored connection. HighLevel did not confirm the uninstall, so uninstall the app from the Marketplace if it is still listed.</p>"
        : "<p>This business account is no longer connected. Contacts and opportunities already synced to HighLevel stay there. Reinstall the app from the Marketplace if needed.</p>";
      return withCookie(
        html(page("Disconnected from HighLevel", `<h1>Disconnected from HighLevel</h1>${note}`)),
        clearSessionCookie(SESSION_COOKIE),
      );
    }
    if (url.pathname === "/demo" && request.method === "GET") {
      const session = await loadReviewSession(store, PREFIX, request, SESSION_COOKIE);
      const connected = session
        ? Boolean(
            await loadTokenRecord(
              store,
              PREFIX,
              session.session.account_id,
              encryptionKey,
              decryptSecret,
            ),
          )
        : false;
      return html(demoPage({ connected, csrf: connected ? session?.session.csrf : undefined }));
    }
    if (url.pathname === "/demo" && request.method === "POST") {
      const session = await loadReviewSession(store, PREFIX, request, SESSION_COOKIE);
      if (!session) {
        return html(
          demoPage({ connected: false, error: "Connect HighLevel before running the demo." }),
          401,
        );
      }
      const locationId = session.session.account_id;
      const connected = Boolean(
        await loadTokenRecord(store, PREFIX, locationId, encryptionKey, decryptSecret),
      );
      if (!connected) {
        return html(
          demoPage({ connected: false, error: "Connect HighLevel before running the demo." }),
          401,
        );
      }
      if (!sameOrigin(request)) {
        return html(
          demoPage({
            connected: true,
            csrf: session.session.csrf,
            error: "This demo request did not come from the Carver page.",
          }),
          403,
        );
      }
      const form = await request.formData();
      const csrf = form.get("csrf");
      if (!csrfMatches(session.session.csrf, typeof csrf === "string" ? csrf : null)) {
        return html(
          demoPage({
            connected: true,
            csrf: session.session.csrf,
            error: "The demo form expired. Reload the page and try again.",
          }),
          403,
        );
      }
      if (!(await allowDemoRun(store, PREFIX, session.id))) {
        return html(
          demoPage({
            connected: true,
            csrf: session.session.csrf,
            error: "Too many demo runs. Wait a few minutes and try again.",
          }),
          429,
        );
      }
      const typed = form.get("pipeline_id");
      const pipelineId =
        (typeof typed === "string" && typed.trim() ? typed.trim() : null) ??
        (await firstPipelineId({ env, store, locationId, fetchImpl }));
      if (!pipelineId) {
        return html(
          demoPage({
            connected: true,
            csrf: session.session.csrf,
            error:
              "Carver could not read a pipeline for this business account. Enter a pipeline id and try again.",
          }),
          400,
        );
      }
      try {
        const synced = await pushInquiry({
          env,
          store,
          locationId,
          inquiryId: "inq_salon_01",
          pipelineId,
          fetchImpl,
        });
        const draft = draftReplyAction("inq_salon_01");
        const calendarId = await firstCalendarId({ env, store, locationId, fetchImpl });
        let availability = "Calendar availability was not read.";
        if (calendarId) {
          const slots = await syncCalendarAvailability({
            env,
            store,
            locationId,
            calendarId,
            businessId: "harbor-pine-salon",
            fetchImpl,
          });
          availability =
            "Read " +
            String(slots.open_dates.length) +
            " Carver open dates next to HighLevel free slots.";
        }
        const summary = `<p>Sent the fictional sample inquiry to HighLevel.</p>
          <ul>
            <li>Contact id: ${escapeHtml(synced.contact_id)}</li>
            <li>Opportunity id: ${escapeHtml(synced.opportunity_id)}</li>
            <li>Draft subject: ${escapeHtml(draft.subject)}</li>
            <li>Owner approval required: yes</li>
          </ul>
          <p>${escapeHtml(availability)}</p>
          <p>${escapeHtml(draft.draft)}</p>`;
        return html(demoPage({ connected: true, csrf: session.session.csrf, result: summary }));
      } catch (error) {
        const message =
          error instanceof Error ? error.message : "The sample sync could not be completed.";
        return html(demoPage({ connected: true, csrf: session.session.csrf, error: message }), 502);
      }
    }
    if (url.pathname === "/sync/inquiry" && request.method === "POST") {
      if (!bearerAuthorized(request, env.SYNC_SECRET)) {
        return unauthorized();
      }
      const body = (await request.json()) as {
        location_id?: string;
        inquiry_id?: string;
        pipeline_id?: string;
      };
      if (!body.location_id || !body.inquiry_id || !body.pipeline_id) {
        return json({ error: "location_id, inquiry_id, and pipeline_id are required." }, 400);
      }
      return json(
        await pushInquiry({
          env,
          store,
          locationId: body.location_id,
          inquiryId: body.inquiry_id,
          pipelineId: body.pipeline_id,
          fetchImpl,
        }),
      );
    }
    if (url.pathname === "/sync/availability" && request.method === "POST") {
      if (!bearerAuthorized(request, env.SYNC_SECRET)) {
        return unauthorized();
      }
      const body = (await request.json()) as {
        location_id?: string;
        calendar_id?: string;
        business_id?: string;
      };
      if (!body.location_id || !body.calendar_id || !body.business_id) {
        return json({ error: "location_id, calendar_id, and business_id are required." }, 400);
      }
      return json(
        await syncCalendarAvailability({
          env,
          store,
          locationId: body.location_id,
          calendarId: body.calendar_id,
          businessId: body.business_id,
          fetchImpl,
        }),
      );
    }
    if (url.pathname === "/workflow/draft-reply" && request.method === "POST") {
      const body = (await request.json()) as {
        data?: { inquiry_id?: string };
        extras?: { locationId?: string };
        inquiry_id?: string;
      };
      const inquiryId = body.data?.inquiry_id ?? body.inquiry_id;
      if (!inquiryId) {
        return json({ error: "inquiry_id is required." }, 400);
      }
      try {
        return json(draftReplyAction(inquiryId));
      } catch (error) {
        return json(
          { error: error instanceof Error ? error.message : "Could not draft a reply." },
          404,
        );
      }
    }
    if (url.pathname === "/webhooks" && request.method === "POST") {
      const raw = new Uint8Array(await request.arrayBuffer());
      const publicKey = env.GHL_WEBHOOK_PUBLIC_KEY ?? DEFAULT_WEBHOOK_PUBLIC_KEY;
      const ok = await verifyHighLevelWebhook(
        publicKey,
        raw,
        request.headers.get("x-ghl-signature"),
      );
      if (!ok) {
        return json({ error: "Invalid HighLevel signature." }, 401);
      }
      const payload = JSON.parse(new TextDecoder().decode(raw)) as {
        type?: string;
        locationId?: string;
      };
      if (payload.type === "UNINSTALL" && payload.locationId) {
        await deleteTokenRecord(store, PREFIX, payload.locationId);
      }
      if (payload.type === "INSTALL" && payload.locationId) {
        await store.put(`${PREFIX}:install:${payload.locationId}`, JSON.stringify(payload));
      }
      return json({ ok: true });
    }
    return json({ error: "Not found." }, 404);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unexpected error.";
    return json({ error: message }, 500);
  }
}

export default {
  fetch(request: Request, env: Env): Promise<Response> {
    return handleRequest(request, env);
  },
};
