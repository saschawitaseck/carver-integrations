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
  exchangeCode,
  PREFIX,
  revokeToken,
  syncConfirmedBooking,
  verifySquareSignature,
} from "./square.ts";

const fallbackStore = new MemoryStore();

function storeFor(env: Env): KeyValueStore {
  return storeFromEnv(env.TOKENS, fallbackStore);
}

function launchPage(connected: boolean, merchantId?: string): string {
  const connect = connected
    ? `<p>Square is connected${merchantId ? ` for seller ${escapeHtml(merchantId)}` : ""}.</p>
       <p><a class="secondary" href="/disconnect${merchantId ? `?merchantId=${encodeURIComponent(merchantId)}` : ""}">Disconnect Square</a></p>`
    : `<p><a class="button" href="/oauth/start">Connect Square</a></p>`;
  return page(
    "Carver for Square",
    `<h1>Carver for Square</h1>
     <p>Sync a confirmed Carver booking with Square Appointments and create a deposit invoice with the remaining balance.</p>
     <div class="card">${connect}</div>
     <p class="muted">Sandbox mode is the default. The seller needs Square Appointments for booking sync.</p>`,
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
      const merchantId = url.searchParams.get("merchantId") ?? undefined;
      const connected = merchantId
        ? Boolean(await loadTokenRecord(store, PREFIX, merchantId, encryptionKey, decryptSecret))
        : false;
      return html(launchPage(connected, merchantId));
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
      return html(
        page(
          "Square connected",
          `<h1>Square connected</h1><p>Seller ${escapeHtml(merchantId)} is connected.</p><p><a href="/launch?merchantId=${encodeURIComponent(merchantId)}">Open the launch page</a></p>`,
        ),
      );
    }
    if (url.pathname === "/disconnect") {
      const merchantId = url.searchParams.get("merchantId");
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
      return html(
        page(
          "Disconnected from Square",
          `<h1>Disconnected from Square</h1><p>This seller is no longer connected. Reconnect from the launch page if needed.</p><p><a class="button" href="/oauth/start">Connect Square</a></p>`,
        ),
      );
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
