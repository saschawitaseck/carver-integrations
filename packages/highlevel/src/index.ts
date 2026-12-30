import {
  bearerAuthorized,
  consumeOAuthState,
  createOAuthState,
  decryptSecret,
  deleteTokenRecord,
  encryptSecret,
  escapeHtml,
  html,
  json,
  type KeyValueStore,
  loadTokenRecord,
  MemoryStore,
  page,
  privacyPage,
  saveTokenRecord,
  storeFromEnv,
  supportPage,
  termsPage,
  unauthorized,
} from "@carver/core";
import type { Env } from "./env.ts";
import {
  authorizeUrl,
  DEFAULT_WEBHOOK_PUBLIC_KEY,
  draftReplyAction,
  exchangeCode,
  locationTokensFromCompany,
  PREFIX,
  pushInquiry,
  syncCalendarAvailability,
  verifyHighLevelWebhook,
} from "./ghl.ts";

const fallbackStore = new MemoryStore();

function storeFor(env: Env): KeyValueStore {
  return storeFromEnv(env.TOKENS, fallbackStore);
}

function launchPage(connected: boolean, locationId?: string): string {
  const connect = connected
    ? `<p>HighLevel is connected${locationId ? ` for location ${escapeHtml(locationId)}` : ""}.</p>
       <p><a class="secondary" href="/disconnect${locationId ? `?locationId=${encodeURIComponent(locationId)}` : ""}">Disconnect HighLevel</a></p>`
    : `<p><a class="button" href="/oauth/start">Connect HighLevel</a></p>`;
  return page(
    "Carver for HighLevel",
    `<h1>Carver for HighLevel</h1>
     <p>Push Carver inquiries into HighLevel contacts and opportunities, sync calendar availability, and draft a reply with the workflow action Draft reply with Carver.</p>
     <div class="card">${connect}</div>
     <p class="muted">Install at location level. Sample inquiries cover a salon, a plumber, a photographer, a caterer, a hall, and a studio.</p>`,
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
      const locationId = url.searchParams.get("locationId") ?? undefined;
      const connected = locationId
        ? Boolean(await loadTokenRecord(store, PREFIX, locationId, encryptionKey, decryptSecret))
        : false;
      return html(launchPage(connected, locationId));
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
      const list = ids.map((id) => `<li>${escapeHtml(id)}</li>`).join("");
      return html(
        page(
          "HighLevel connected",
          `<h1>HighLevel connected</h1><p>${ids.length === 1 ? "Location" : "Locations"} connected:</p><ul>${list}</ul><p><a href="/launch?locationId=${encodeURIComponent(ids[0] ?? "")}">Open the launch page</a></p>`,
        ),
      );
    }
    if (url.pathname === "/disconnect") {
      const locationId = url.searchParams.get("locationId");
      if (locationId) {
        await deleteTokenRecord(store, PREFIX, locationId);
      }
      return html(
        page(
          "Disconnected from HighLevel",
          `<h1>Disconnected from HighLevel</h1><p>This location is no longer connected. Reinstall the app from the Marketplace if needed.</p>`,
        ),
      );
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
