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
import { CONNECT_TO_QUICKBOOKS_DEFAULT, CONNECT_TO_QUICKBOOKS_HOVER } from "./connect-button.ts";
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

const SESSION_COOKIE = "carver_qbo_session";

const fallbackStore = new MemoryStore();

function storeFor(env: Env): KeyValueStore {
  return storeFromEnv(env.TOKENS, fallbackStore);
}

const CONNECT_BUTTON = `<a class="c2qb" href="/oauth/start"><img class="c2qb-default" src="/assets/connect-to-quickbooks.svg" width="223" height="36" alt="Connect to QuickBooks"><img class="c2qb-hover" src="/assets/connect-to-quickbooks-hover.svg" width="223" height="36" alt=""></a>`;

const BUTTON_STYLE = `<style>
    a.c2qb { display: inline-block; line-height: 0; background: none; padding: 0; border-radius: 0; }
    a.c2qb img { display: block; width: 223px; height: 36px; }
    a.c2qb .c2qb-hover { display: none; }
    a.c2qb:hover .c2qb-default, a.c2qb:focus .c2qb-default { display: none; }
    a.c2qb:hover .c2qb-hover, a.c2qb:focus .c2qb-hover { display: block; }
  </style>`;

const LAUNCH_ERRORS: Record<string, string> = {
  access_denied: "QuickBooks did not approve the connection.",
  missing: "The authorization response was missing a code, state, or company id.",
  state: "The connection request expired or could not be verified. Start again.",
  failed: "QuickBooks could not finish connecting. Try again.",
};

function launchRedirect(query: string, cookie?: string): Response {
  const headers = new Headers({ location: "/launch?" + query, "cache-control": "no-store" });
  if (cookie) {
    headers.append("set-cookie", cookie);
  }
  return new Response(null, { status: 302, headers });
}

function svg(body: string): Response {
  return new Response(body, {
    status: 200,
    headers: {
      "content-type": "image/svg+xml; charset=utf-8",
      "cache-control": "public, max-age=86400",
    },
  });
}

function launchPage(connected: boolean, realmId: string | undefined, notice: string): string {
  const connect = connected
    ? `<p>QuickBooks is connected${realmId ? ` for company ${escapeHtml(realmId)}` : ""}.</p>
       <p><a class="secondary" href="/disconnect${realmId ? `?realmId=${encodeURIComponent(realmId)}` : ""}">Disconnect from QuickBooks</a></p>
       <p><a href="/demo">Open the reviewer demo</a></p>`
    : `<p>${CONNECT_BUTTON}</p>`;
  return page(
    "Carver for QuickBooks",
    `${BUTTON_STYLE}
     <h1>Carver for QuickBooks</h1>
     <p>Turn a confirmed Carver booking into a QuickBooks customer, an invoice with a deposit, and a remaining balance. Payment status syncs back when QuickBooks sends a webhook.</p>
     ${notice ? `<div class="card"><p>${escapeHtml(notice)}</p></div>` : ""}
     <div class="card">${connect}</div>
     <p><a href="/demo">Reviewer demo</a></p>
     <p class="muted">Sandbox mode is the default. Sample bookings include a salon, a plumber, a caterer, a hall, a studio, a repair shop, and an alterations shop.</p>
     <p>Confirmed sample bookings: ${sampleConfirmedBookingIds().join(", ")}</p>
     <p class="muted">Intuit and QuickBooks are registered trademarks of Intuit Inc. Used with permission.</p>`,
  );
}

function demoPage(options: {
  connected: boolean;
  csrf?: string;
  result?: string;
  error?: string;
}): string {
  const body = options.connected
    ? `<p>This runs the fictional sample booking <code>bk_salon_01</code> against the QuickBooks company connected in this browser.</p>
       <form method="post" action="/demo">
         <input type="hidden" name="csrf" value="${escapeHtml(options.csrf ?? "")}">
         <p><button type="submit">Run the sample invoice</button></p>
       </form>`
    : `<p>Connect a QuickBooks company first. The demo uses the connection stored for this browser.</p>
       <p>${CONNECT_BUTTON}</p>`;
  return page(
    "Carver for QuickBooks demo",
    `${BUTTON_STYLE}
     <h1>Reviewer demo</h1>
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
      return json({ ok: true, service: "carver-quickbooks", env: env.QBO_ENV });
    }
    if (url.pathname === "/assets/connect-to-quickbooks.svg") {
      return svg(CONNECT_TO_QUICKBOOKS_DEFAULT);
    }
    if (url.pathname === "/assets/connect-to-quickbooks-hover.svg") {
      return svg(CONNECT_TO_QUICKBOOKS_HOVER);
    }
    if (url.pathname === "/" || url.pathname === "/launch") {
      const session = await loadReviewSession(store, PREFIX, request, SESSION_COOKIE);
      const realmId = session?.session.account_id ?? url.searchParams.get("realmId") ?? undefined;
      const connected = realmId
        ? Boolean(await loadTokenRecord(store, PREFIX, realmId, encryptionKey, decryptSecret))
        : false;
      const error = url.searchParams.get("error");
      const notice = error
        ? (LAUNCH_ERRORS[error] ?? "QuickBooks could not finish connecting. Try again.")
        : url.searchParams.get("connected") === "1" && connected
          ? "QuickBooks is connected."
          : "";
      return html(launchPage(connected, connected ? realmId : undefined, notice));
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
        const codeName = error === "access_denied" ? "access_denied" : "failed";
        return launchRedirect("error=" + codeName);
      }
      const stateParam = url.searchParams.get("state");
      const state = await consumeOAuthState(store, PREFIX, stateParam);
      const code = url.searchParams.get("code");
      const realmId = url.searchParams.get("realmId");
      if (!stateParam || !state) {
        return launchRedirect("error=state");
      }
      if (!code || !realmId) {
        return launchRedirect("error=missing");
      }
      try {
        const tokens = await exchangeCode(env, code, fetchImpl);
        tokens.extra = { realmId };
        await saveTokenRecord(store, PREFIX, realmId, tokens, encryptionKey, encryptSecret);
        const created = await createReviewSession(store, PREFIX, realmId);
        return launchRedirect("connected=1", sessionCookie(SESSION_COOKIE, created.id));
      } catch {
        return launchRedirect("error=failed");
      }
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
      return html(
        demoPage({
          connected,
          csrf: connected ? session?.session.csrf : undefined,
        }),
      );
    }
    if (url.pathname === "/demo" && request.method === "POST") {
      const session = await loadReviewSession(store, PREFIX, request, SESSION_COOKIE);
      if (!session) {
        return html(
          demoPage({ connected: false, error: "Connect QuickBooks before running the demo." }),
          401,
        );
      }
      const connected = Boolean(
        await loadTokenRecord(
          store,
          PREFIX,
          session.session.account_id,
          encryptionKey,
          decryptSecret,
        ),
      );
      if (!connected) {
        return html(
          demoPage({ connected: false, error: "Connect QuickBooks before running the demo." }),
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
      try {
        const result = await syncConfirmedBooking({
          env,
          store,
          realmId: session.session.account_id,
          bookingId: "bk_salon_01",
          fetchImpl,
        });
        const summary = `<p>Created a QuickBooks customer and invoice from the fictional sample booking.</p>
          <ul>
            <li>Booking: ${escapeHtml(result.booking_id)}</li>
            <li>Customer id: ${escapeHtml(result.customer_id)}</li>
            <li>Invoice id: ${escapeHtml(result.invoice_id)}</li>
          </ul>`;
        return html(demoPage({ connected: true, csrf: session.session.csrf, result: summary }));
      } catch (error) {
        const message =
          error instanceof Error ? error.message : "The sample invoice could not be created.";
        return html(demoPage({ connected: true, csrf: session.session.csrf, error: message }), 502);
      }
    }
    if (url.pathname === "/disconnect") {
      const realmId = url.searchParams.get("realmId");
      if (realmId && (request.method === "GET" || request.method === "POST")) {
        const record = await loadTokenRecord(store, PREFIX, realmId, encryptionKey, decryptSecret);
        if (record) {
          await revokeToken(env, record.refresh_token, fetchImpl);
          await deleteTokenRecord(store, PREFIX, realmId);
        }
        const session = await loadReviewSession(store, PREFIX, request, SESSION_COOKIE);
        if (session) {
          await deleteReviewSession(store, PREFIX, session.id);
        }
        return withCookie(
          html(
            page(
              "Disconnected from QuickBooks",
              `${BUTTON_STYLE}<h1>Disconnected from QuickBooks</h1><p>This company is no longer connected. To reconnect, open Carver and choose Connect to QuickBooks.</p><p>${CONNECT_BUTTON}</p>`,
            ),
          ),
          clearSessionCookie(SESSION_COOKIE),
        );
      }
      return html(
        page(
          "Disconnected from QuickBooks",
          `<h1>Disconnected from QuickBooks</h1>
           <p>The connection between Carver and this QuickBooks company has ended. Tokens for that company are no longer used.</p>
           <p>If this was unintentional, reconnect from the launch page.</p>
           <p>${CONNECT_BUTTON}</p>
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
