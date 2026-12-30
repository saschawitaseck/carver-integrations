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
  applyPaymentWebhook,
  authorizeUrl,
  exchangeCode,
  PREFIX,
  revokeToken,
  sampleConfirmedBookingIds,
  syncConfirmedBooking,
  verifyIntuitSignature,
} from "./qbo.ts";

const fallbackStore = new MemoryStore();

function storeFor(env: Env): KeyValueStore {
  return storeFromEnv(env.TOKENS, fallbackStore);
}

function launchPage(connected: boolean, realmId?: string): string {
  const connect = connected
    ? `<p>QuickBooks is connected${realmId ? ` for company ${escapeHtml(realmId)}` : ""}.</p>
       <p><a class="secondary" href="/disconnect${realmId ? `?realmId=${encodeURIComponent(realmId)}` : ""}">Disconnect from QuickBooks</a></p>`
    : `<p><a class="button" href="/oauth/start">Connect to QuickBooks</a></p>`;
  return page(
    "Carver for QuickBooks",
    `<h1>Carver for QuickBooks</h1>
     <p>Turn a confirmed Carver booking into a QuickBooks customer, an invoice with a deposit, and a remaining balance. Payment status syncs back when QuickBooks sends a webhook.</p>
     <div class="card">${connect}</div>
     <p class="muted">Sandbox mode is the default. Sample bookings include a salon, a plumber, a caterer, a hall, a studio, a repair shop, and an alterations shop.</p>
     <p>Confirmed sample bookings: ${sampleConfirmedBookingIds().join(", ")}</p>`,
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
      return json({ ok: true, service: "carver-quickbooks", env: env.QBO_ENV });
    }
    if (url.pathname === "/" || url.pathname === "/launch") {
      const realmId = url.searchParams.get("realmId") ?? undefined;
      const connected = realmId
        ? Boolean(await loadTokenRecord(store, PREFIX, realmId, encryptionKey, decryptSecret))
        : false;
      return html(launchPage(connected, realmId));
    }
    if (url.pathname === "/privacy") {
      return html(privacyPage("Carver for QuickBooks"));
    }
    if (url.pathname === "/terms") {
      return html(termsPage("Carver for QuickBooks"));
    }
    if (url.pathname === "/support") {
      return html(supportPage("Carver for QuickBooks"));
    }
    if (url.pathname === "/oauth/start") {
      if (!env.QBO_CLIENT_ID) {
        return html(
          page(
            "QuickBooks is not configured",
            `<h1>QuickBooks is not configured</h1><p>Set QBO_CLIENT_ID and QBO_CLIENT_SECRET before connecting a company.</p>`,
          ),
          503,
        );
      }
      const state = await createOAuthState(store, PREFIX);
      return Response.redirect(authorizeUrl(env, state), 302);
    }
    if (url.pathname === "/oauth/callback") {
      const error = url.searchParams.get("error");
      if (error) {
        return html(
          page(
            "QuickBooks connection failed",
            `<h1>QuickBooks connection failed</h1><p>${escapeHtml(error)}</p><p><a class="button" href="/launch">Try again</a></p>`,
          ),
          400,
        );
      }
      const state = await consumeOAuthState(store, PREFIX, url.searchParams.get("state"));
      const code = url.searchParams.get("code");
      const realmId = url.searchParams.get("realmId");
      if (!state || !code || !realmId) {
        return html(
          page(
            "QuickBooks connection failed",
            `<h1>QuickBooks connection failed</h1><p>The authorization response was missing a code, state, or company id.</p>`,
          ),
          400,
        );
      }
      const tokens = await exchangeCode(env, code, fetchImpl);
      tokens.extra = { realmId };
      await saveTokenRecord(store, PREFIX, realmId, tokens, encryptionKey, encryptSecret);
      return html(
        page(
          "QuickBooks connected",
          `<h1>QuickBooks connected</h1><p>Company ${escapeHtml(realmId)} is connected. You can close this page or return to Carver.</p><p><a href="/launch?realmId=${encodeURIComponent(realmId)}">Open the launch page</a></p>`,
        ),
      );
    }
    if (url.pathname === "/disconnect") {
      const realmId = url.searchParams.get("realmId");
      if (realmId && (request.method === "GET" || request.method === "POST")) {
        const record = await loadTokenRecord(store, PREFIX, realmId, encryptionKey, decryptSecret);
        if (record) {
          await revokeToken(env, record.refresh_token, fetchImpl);
          await deleteTokenRecord(store, PREFIX, realmId);
        }
        return html(
          page(
            "Disconnected from QuickBooks",
            `<h1>Disconnected from QuickBooks</h1><p>This company is no longer connected. To reconnect, open Carver and choose Connect to QuickBooks.</p><p><a class="button" href="/oauth/start">Connect to QuickBooks</a></p>`,
          ),
        );
      }
      return html(
        page(
          "Disconnected from QuickBooks",
          `<h1>Disconnected from QuickBooks</h1>
           <p>The connection between Carver and this QuickBooks company has ended. Tokens for that company are no longer used.</p>
           <p>If this was unintentional, reconnect from the launch page.</p>
           <p><a class="button" href="/oauth/start">Connect to QuickBooks</a></p>
           ${realmId ? `<form method="post" action="/disconnect?realmId=${encodeURIComponent(realmId)}"><button type="submit">Disconnect from QuickBooks</button></form>` : ""}`,
        ),
      );
    }
    if (url.pathname === "/sync/booking" && request.method === "POST") {
      if (!bearerAuthorized(request, env.SYNC_SECRET)) {
        return unauthorized();
      }
      const body = (await request.json()) as { realm_id?: string; booking_id?: string };
      if (!body.realm_id || !body.booking_id) {
        return json({ error: "realm_id and booking_id are required." }, 400);
      }
      const result = await syncConfirmedBooking({
        env,
        store,
        realmId: body.realm_id,
        bookingId: body.booking_id,
        fetchImpl,
      });
      return json(result);
    }
    if (url.pathname === "/webhooks" && request.method === "POST") {
      const raw = await request.text();
      const verifier = env.QBO_WEBHOOK_VERIFIER ?? "";
      const ok = await verifyIntuitSignature(
        verifier,
        raw,
        request.headers.get("intuit-signature"),
      );
      if (!ok) {
        return json({ error: "Invalid intuit-signature." }, 401);
      }
      const payload = JSON.parse(raw) as {
        eventNotifications?: Array<{
          realmId: string;
          dataChangeEvent?: { entities?: Array<{ name: string; id: string; operation: string }> };
        }>;
      };
      const updates = [];
      for (const notice of payload.eventNotifications ?? []) {
        for (const entity of notice.dataChangeEvent?.entities ?? []) {
          if (entity.name === "Payment") {
            updates.push(
              await applyPaymentWebhook({
                env,
                store,
                realmId: notice.realmId,
                paymentId: entity.id,
                fetchImpl,
              }),
            );
          }
        }
      }
      return json({ ok: true, updates });
    }
    return json({ error: "Not found." }, 404);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unexpected error.";
    if (request.headers.get("accept")?.includes("text/html")) {
      return html(
        page("Something went wrong", `<h1>Something went wrong</h1><p>${escapeHtml(message)}</p>`),
        500,
      );
    }
    return json({ error: message }, 500);
  }
}

export default {
  fetch(request: Request, env: Env): Promise<Response> {
    return handleRequest(request, env);
  },
};
