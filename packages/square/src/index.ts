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
  discoverDemoBooking,
  exchangeCode,
  PREFIX,
  revokeToken,
  syncConfirmedBooking,
  verifySquareSignature,
} from "./square.ts";

const SESSION_COOKIE = "carver_sq_session";

const fallbackStore = new MemoryStore();

function storeFor(env: Env): KeyValueStore {
  return storeFromEnv(env.TOKENS, fallbackStore);
}

function launchPage(connected: boolean, merchantId: string | undefined, notice: string): string {
  const connect = connected
    ? `<p>Square is connected${merchantId ? ` for seller ${escapeHtml(merchantId)}` : ""}.</p>
       <p><a class="secondary" href="/disconnect${merchantId ? `?merchantId=${encodeURIComponent(merchantId)}` : ""}">Disconnect Square</a></p>
       <p><a href="/demo">Open the reviewer demo</a></p>`
    : `<p><a class="button" href="/oauth/start">Connect Square</a></p>`;
  return page(
    "Carver for Square",
    `<h1>Carver for Square</h1>
     <p>Sync a confirmed Carver booking with Square Appointments and create a deposit invoice with the remaining balance.</p>
     ${notice ? `<div class="card"><p>${escapeHtml(notice)}</p></div>` : ""}
     <div class="card">${connect}</div>
     <p><a href="/demo">Reviewer demo</a></p>
     <p class="muted">Sandbox mode is the default. The seller needs Square Appointments for booking sync.</p>`,
  );
}

function demoPage(options: {
  connected: boolean;
  csrf?: string;
  result?: string;
  error?: string;
}): string {
  const body = options.connected
    ? `<p>This sends the fictional sample booking <code>bk_salon_01</code> to the Square seller connected in this browser, then creates the deposit invoice.</p>
       <form method="post" action="/demo">
         <input type="hidden" name="csrf" value="${escapeHtml(options.csrf ?? "")}">
         <p><label>Service variation id, only if this seller has no existing booking Carver can read<br><input name="service_variation_id" autocomplete="off"></label></p>
         <p><label>Service variation version<br><input name="service_variation_version" inputmode="numeric" autocomplete="off"></label></p>
         <p><button type="submit">Run the sample sync</button></p>
       </form>`
    : `<p>Connect a Square seller first. The demo uses the connection stored for this browser.</p>
       <p><a class="button" href="/oauth/start">Connect Square</a></p>`;
  return page(
    "Carver for Square demo",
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
      return json({ ok: true, service: "carver-square", env: env.SQUARE_ENV });
    }
    if (url.pathname === "/" || url.pathname === "/launch") {
      const session = await loadReviewSession(store, PREFIX, request, SESSION_COOKIE);
      const merchantId =
        session?.session.account_id ?? url.searchParams.get("merchantId") ?? undefined;
      const connected = merchantId
        ? Boolean(await loadTokenRecord(store, PREFIX, merchantId, encryptionKey, decryptSecret))
        : false;
      const notice =
        url.searchParams.get("connected") === "1" && connected ? "Square is connected." : "";
      return html(launchPage(connected, connected ? merchantId : undefined, notice));
    }
    if (url.pathname === "/privacy") {
      return html(privacyPage("Carver for Square"));
    }
    if (url.pathname === "/terms") {
      return html(termsPage("Carver for Square"));
    }
    if (url.pathname === "/support") {
      return html(supportPage("Carver for Square"));
    }
    if (url.pathname === "/oauth/start") {
      if (!env.SQUARE_APPLICATION_ID) {
        return html(
          page(
            "Square is not configured",
            `<h1>Square is not configured</h1><p>Set SQUARE_APPLICATION_ID and SQUARE_APPLICATION_SECRET before connecting a seller.</p>`,
          ),
          503,
        );
      }
      const state = await createOAuthState(store, PREFIX);
      return Response.redirect(authorizeUrl(env, state), 302);
    }
    if (url.pathname === "/oauth/callback") {
      if (url.searchParams.get("error")) {
        return html(
          page(
            "Square connection failed",
            `<h1>Square connection failed</h1><p>The seller did not approve the connection.</p><p><a class="button" href="/launch">Try again</a></p>`,
          ),
          400,
        );
      }
      const state = await consumeOAuthState(store, PREFIX, url.searchParams.get("state"));
      const code = url.searchParams.get("code");
      if (!state || !code) {
        return html(
          page(
            "Square connection failed",
            `<h1>Square connection failed</h1><p>The authorization response was missing a code or state.</p>`,
          ),
          400,
        );
      }
      const tokens = await exchangeCode(env, code, fetchImpl);
      const merchantId = tokens.extra?.merchant_id;
      if (!merchantId) {
        return json({ error: "Square did not return a merchant id." }, 502);
      }
      await saveTokenRecord(store, PREFIX, merchantId, tokens, encryptionKey, encryptSecret);
      const created = await createReviewSession(store, PREFIX, merchantId);
      return withCookie(
        html(
          page(
            "Square connected",
            `<h1>Square connected</h1><p>Seller ${escapeHtml(merchantId)} is connected.</p><p><a href="/launch">Open the launch page</a></p><p><a href="/demo">Open the reviewer demo</a></p>`,
          ),
        ),
        sessionCookie(SESSION_COOKIE, created.id),
      );
    }
    if (url.pathname === "/disconnect") {
      const session = await loadReviewSession(store, PREFIX, request, SESSION_COOKIE);
      const merchantId = session?.session.account_id ?? url.searchParams.get("merchantId");
      if (merchantId && (request.method === "GET" || request.method === "POST")) {
        const record = await loadTokenRecord(
          store,
          PREFIX,
          merchantId,
          encryptionKey,
          decryptSecret,
        );
        if (record) {
          await revokeToken(env, record.access_token, fetchImpl);
          await deleteTokenRecord(store, PREFIX, merchantId);
        }
      }
      if (session) {
        await deleteReviewSession(store, PREFIX, session.id);
      }
      return withCookie(
        html(
          page(
            "Disconnected from Square",
            `<h1>Disconnected from Square</h1><p>This seller is no longer connected. Reconnect from the launch page if needed.</p><p><a class="button" href="/oauth/start">Connect Square</a></p>`,
          ),
        ),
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
          demoPage({ connected: false, error: "Connect Square before running the demo." }),
          401,
        );
      }
      const merchantId = session.session.account_id;
      const connected = Boolean(
        await loadTokenRecord(store, PREFIX, merchantId, encryptionKey, decryptSecret),
      );
      if (!connected) {
        return html(
          demoPage({ connected: false, error: "Connect Square before running the demo." }),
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
      const typedId = form.get("service_variation_id");
      const typedVersion = form.get("service_variation_version");
      try {
        const found = await discoverDemoBooking({ env, store, merchantId, fetchImpl });
        const serviceVariationId =
          (typeof typedId === "string" && typedId.trim() ? typedId.trim() : null) ??
          found.serviceVariationId;
        const versionText = typeof typedVersion === "string" ? typedVersion.trim() : "";
        const serviceVariationVersion = versionText
          ? Number(versionText)
          : found.serviceVariationVersion;
        if (!found.locationId || !found.teamMemberId) {
          return html(
            demoPage({
              connected: true,
              csrf: session.session.csrf,
              error:
                "Square did not return a location and a bookable team member for this seller. Turn on Square Appointments for the sandbox seller and try again.",
            }),
            400,
          );
        }
        if (
          !serviceVariationId ||
          !serviceVariationVersion ||
          !Number.isFinite(serviceVariationVersion)
        ) {
          return html(
            demoPage({
              connected: true,
              csrf: session.session.csrf,
              error:
                "Carver could not read a service from an existing Square booking. Enter a service variation id and version, then try again.",
            }),
            400,
          );
        }
        const result = await syncConfirmedBooking({
          env,
          store,
          merchantId,
          bookingId: "bk_salon_01",
          locationId: found.locationId,
          teamMemberId: found.teamMemberId,
          serviceVariationId,
          serviceVariationVersion,
          customerEmail: "priya.shah@meetcarver.com",
          fetchImpl,
        });
        const summary = `<p>Created a Square booking and deposit invoice from the fictional sample booking.</p>
          <ul>
            <li>Booking: ${escapeHtml(result.booking_id)}</li>
            <li>Customer id: ${escapeHtml(result.customer_id)}</li>
            <li>Square booking id: ${escapeHtml(result.square_booking_id)}</li>
            <li>Invoice id: ${escapeHtml(result.invoice_id)}</li>
          </ul>`;
        return html(demoPage({ connected: true, csrf: session.session.csrf, result: summary }));
      } catch (error) {
        const message =
          error instanceof Error ? error.message : "The sample sync could not be completed.";
        return html(demoPage({ connected: true, csrf: session.session.csrf, error: message }), 502);
      }
    }
    if (url.pathname === "/sync/booking" && request.method === "POST") {
      if (!bearerAuthorized(request, env.SYNC_SECRET)) {
        return unauthorized();
      }
      const body = (await request.json()) as {
        merchant_id?: string;
        booking_id?: string;
        location_id?: string;
        team_member_id?: string;
        service_variation_id?: string;
        service_variation_version?: number;
      };
      if (
        !body.merchant_id ||
        !body.booking_id ||
        !body.location_id ||
        !body.team_member_id ||
        !body.service_variation_id ||
        !body.service_variation_version
      ) {
        return json({ error: "Missing Square booking fields." }, 400);
      }
      const result = await syncConfirmedBooking({
        env,
        store,
        merchantId: body.merchant_id,
        bookingId: body.booking_id,
        locationId: body.location_id,
        teamMemberId: body.team_member_id,
        serviceVariationId: body.service_variation_id,
        serviceVariationVersion: body.service_variation_version,
        fetchImpl,
      });
      return json(result);
    }
    if (url.pathname === "/webhooks" && request.method === "POST") {
      const raw = await request.text();
      const ok = await verifySquareSignature(
        env.SQUARE_WEBHOOK_SIGNATURE_KEY ?? "",
        env.SQUARE_WEBHOOK_URL,
        raw,
        request.headers.get("x-square-hmacsha256-signature"),
      );
      if (!ok) {
        return json({ error: "Invalid Square signature." }, 401);
      }
      const payload = JSON.parse(raw) as {
        type?: string;
        merchant_id?: string;
        data?: { object?: { invoice?: { id?: string; status?: string } } };
      };
      if (payload.type === "oauth.authorization.revoked" && payload.merchant_id) {
        await deleteTokenRecord(store, PREFIX, payload.merchant_id);
      }
      if (payload.type === "invoice.payment_made" && payload.merchant_id) {
        await store.put(
          `${PREFIX}:invoice-status:${payload.merchant_id}:${payload.data?.object?.invoice?.id ?? "unknown"}`,
          JSON.stringify({ status: payload.data?.object?.invoice?.status ?? "paid" }),
        );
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
