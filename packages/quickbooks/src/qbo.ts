import {
  type Booking,
  basicAuthHeader,
  confirmedBookings,
  decryptSecret,
  encryptSecret,
  getBooking,
  hmacSha256Base64,
  type KeyValueStore,
  loadTokenRecord,
  majorAmount,
  saveTokenRecord,
  type TokenRecord,
  timingSafeEqual,
  tokenNeedsRefresh,
} from "@carver/core";
import type { Env } from "./env.ts";

export const QBO_SCOPE = "com.intuit.quickbooks.accounting";
export const PREFIX = "qbo";

export function qboApiBase(env: Env): string {
  return env.QBO_ENV === "production"
    ? "https://quickbooks.api.intuit.com"
    : "https://sandbox-quickbooks.api.intuit.com";
}

export function authorizeUrl(env: Env, state: string): string {
  const url = new URL("https://appcenter.intuit.com/connect/oauth2");
  url.searchParams.set("client_id", env.QBO_CLIENT_ID ?? "");
  url.searchParams.set("redirect_uri", env.QBO_REDIRECT_URI);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", QBO_SCOPE);
  url.searchParams.set("state", state);
  return url.toString();
}

export async function exchangeCode(
  env: Env,
  code: string,
  fetchImpl: typeof fetch,
): Promise<TokenRecord> {
  const body = new URLSearchParams({
    grant_type: "authorization_code",
    code,
    redirect_uri: env.QBO_REDIRECT_URI,
  });
  const response = await fetchImpl("https://oauth.platform.intuit.com/oauth2/v1/tokens/bearer", {
    method: "POST",
    headers: {
      accept: "application/json",
      "content-type": "application/x-www-form-urlencoded",
      authorization: basicAuthHeader(env.QBO_CLIENT_ID ?? "", env.QBO_CLIENT_SECRET ?? ""),
    },
    body,
  });
  if (!response.ok) {
    throw new Error(`QuickBooks token exchange failed with HTTP ${response.status}.`);
  }
  const payload = (await response.json()) as {
    access_token: string;
    refresh_token: string;
    expires_in: number;
  };
  return {
    access_token: payload.access_token,
    refresh_token: payload.refresh_token,
    expires_at: Date.now() + payload.expires_in * 1000,
    scope: QBO_SCOPE,
  };
}

export async function refreshTokens(
  env: Env,
  record: TokenRecord,
  fetchImpl: typeof fetch,
): Promise<TokenRecord> {
  const body = new URLSearchParams({
    grant_type: "refresh_token",
    refresh_token: record.refresh_token,
  });
  const response = await fetchImpl("https://oauth.platform.intuit.com/oauth2/v1/tokens/bearer", {
    method: "POST",
    headers: {
      accept: "application/json",
      "content-type": "application/x-www-form-urlencoded",
      authorization: basicAuthHeader(env.QBO_CLIENT_ID ?? "", env.QBO_CLIENT_SECRET ?? ""),
    },
    body,
  });
  if (!response.ok) {
    throw new Error(`QuickBooks token refresh failed with HTTP ${response.status}.`);
  }
  const payload = (await response.json()) as {
    access_token: string;
    refresh_token: string;
    expires_in: number;
  };
  const refreshed: TokenRecord = {
    access_token: payload.access_token,
    refresh_token: payload.refresh_token,
    expires_at: Date.now() + payload.expires_in * 1000,
  };
  if (record.scope) {
    refreshed.scope = record.scope;
  }
  if (record.extra) {
    refreshed.extra = record.extra;
  }
  return refreshed;
}

export async function revokeToken(env: Env, token: string, fetchImpl: typeof fetch): Promise<void> {
  const response = await fetchImpl("https://developer.api.intuit.com/v2/oauth2/tokens/revoke", {
    method: "POST",
    headers: {
      accept: "application/json",
      "content-type": "application/json",
      authorization: basicAuthHeader(env.QBO_CLIENT_ID ?? "", env.QBO_CLIENT_SECRET ?? ""),
    },
    body: JSON.stringify({ token }),
  });
  if (!response.ok) {
    throw new Error(`QuickBooks revoke failed with HTTP ${response.status}.`);
  }
}

export async function getValidToken(
  env: Env,
  store: KeyValueStore,
  realmId: string,
  fetchImpl: typeof fetch,
): Promise<TokenRecord> {
  const key = env.TOKEN_ENCRYPTION_KEY ?? "local-dev-key";
  const record = await loadTokenRecord(store, PREFIX, realmId, key, decryptSecret);
  if (!record) {
    throw new Error("QuickBooks is not connected for this company.");
  }
  if (!tokenNeedsRefresh(record)) {
    return record;
  }
  const refreshed = await refreshTokens(env, record, fetchImpl);
  await saveTokenRecord(store, PREFIX, realmId, refreshed, key, encryptSecret);
  return refreshed;
}

async function qboFetch(
  env: Env,
  token: TokenRecord,
  realmId: string,
  path: string,
  fetchImpl: typeof fetch,
  init: RequestInit = {},
): Promise<Record<string, unknown>> {
  const url = `${qboApiBase(env)}/v3/company/${realmId}${path}${path.includes("?") ? "&" : "?"}minorversion=${env.QBO_MINOR_VERSION}`;
  const response = await fetchImpl(url, {
    ...init,
    headers: {
      accept: "application/json",
      "content-type": "application/json",
      authorization: `Bearer ${token.access_token}`,
      ...(init.headers ?? {}),
    },
  });
  const payload = (await response.json()) as Record<string, unknown>;
  if (!response.ok) {
    throw new Error(`QuickBooks API ${path} failed with HTTP ${response.status}.`);
  }
  return payload;
}

export function balanceDueDate(booking: Booking): string {
  const start = new Date(booking.starts_at);
  start.setUTCDate(start.getUTCDate() - booking.payment_terms.balance_due_days_before_service);
  return start.toISOString().slice(0, 10);
}

export function invoicePayload(booking: Booking, customerId: string): Record<string, unknown> {
  const serviceDate = booking.starts_at.slice(0, 10);
  const due = balanceDueDate(booking);
  const deposit = majorAmount(booking.payment_terms.deposit);
  const balance = majorAmount(booking.payment_terms.balance);
  const currency = booking.price.currency;
  return {
    CustomerRef: { value: customerId },
    DueDate: due,
    PrivateNote: `Carver booking ${booking.id}. Deposit ${deposit} ${currency}. Balance ${balance} ${currency} due ${due}.`,
    CustomerMemo: {
      value: `Deposit ${deposit} ${currency} holds this booking. Balance ${balance} ${currency} is due ${due}.`,
    },
    Line: [
      {
        Amount: majorAmount(booking.price),
        DetailType: "SalesItemLineDetail",
        Description: `${booking.service} on ${serviceDate}. Deposit ${deposit} ${currency}. Balance due ${due}.`,
        SalesItemLineDetail: {
          ItemRef: { value: "1", name: "Services" },
          Qty: 1,
          UnitPrice: majorAmount(booking.price),
        },
      },
    ],
  };
}

export async function syncConfirmedBooking(options: {
  env: Env;
  store: KeyValueStore;
  realmId: string;
  bookingId: string;
  fetchImpl: typeof fetch;
}): Promise<{ customer_id: string; invoice_id: string; booking_id: string }> {
  const booking = getBooking(options.bookingId);
  if (!booking) {
    throw new Error("Booking not found.");
  }
  if (booking.status !== "confirmed") {
    throw new Error("Only a confirmed Carver booking can be invoiced.");
  }
  const token = await getValidToken(options.env, options.store, options.realmId, options.fetchImpl);
  const customer = await qboFetch(
    options.env,
    token,
    options.realmId,
    "/customer",
    options.fetchImpl,
    {
      method: "POST",
      body: JSON.stringify({
        DisplayName: booking.customer_name,
        PrimaryEmailAddr: { Address: booking.customer_email },
        PrimaryPhone: booking.customer_phone
          ? { FreeFormNumber: booking.customer_phone }
          : undefined,
      }),
    },
  );
  const customerId = String((customer.Customer as { Id: string }).Id);
  const invoice = await qboFetch(
    options.env,
    token,
    options.realmId,
    "/invoice",
    options.fetchImpl,
    {
      method: "POST",
      body: JSON.stringify(invoicePayload(booking, customerId)),
    },
  );
  const invoiceId = String((invoice.Invoice as { Id: string }).Id);
  await options.store.put(
    `${PREFIX}:invoice:${options.realmId}:${booking.id}`,
    JSON.stringify({
      customer_id: customerId,
      invoice_id: invoiceId,
      payment_status: booking.payment_status,
    }),
  );
  return { customer_id: customerId, invoice_id: invoiceId, booking_id: booking.id };
}

export async function applyPaymentWebhook(options: {
  env: Env;
  store: KeyValueStore;
  realmId: string;
  paymentId: string;
  fetchImpl: typeof fetch;
}): Promise<{ invoice_id?: string; payment_status: string }> {
  const token = await getValidToken(options.env, options.store, options.realmId, options.fetchImpl);
  const payment = await qboFetch(
    options.env,
    token,
    options.realmId,
    `/payment/${options.paymentId}`,
    options.fetchImpl,
  );
  const paymentObj = payment.Payment as {
    Line?: Array<{ LinkedTxn?: Array<{ TxnId: string; TxnType: string }> }>;
  };
  const invoiceId = paymentObj.Line?.flatMap((line) => line.LinkedTxn ?? []).find(
    (txn) => txn.TxnType === "Invoice",
  )?.TxnId;
  if (!invoiceId) {
    return { payment_status: "unpaid" };
  }
  const invoice = await qboFetch(
    options.env,
    token,
    options.realmId,
    `/invoice/${invoiceId}`,
    options.fetchImpl,
  );
  const invoiceObj = invoice.Invoice as { Balance?: number; TotalAmt?: number };
  const balance = invoiceObj.Balance ?? 0;
  const total = invoiceObj.TotalAmt ?? 0;
  const payment_status = balance <= 0 ? "paid" : balance < total ? "partial" : "unpaid";
  await options.store.put(
    `${PREFIX}:payment:${options.realmId}:${invoiceId}`,
    JSON.stringify({ invoice_id: invoiceId, payment_status, balance, total }),
  );
  return { invoice_id: invoiceId, payment_status };
}

export async function verifyIntuitSignature(
  verifier: string,
  payload: string,
  header: string | null,
): Promise<boolean> {
  if (!header) {
    return false;
  }
  const expected = await hmacSha256Base64(verifier, payload);
  return timingSafeEqual(expected, header);
}

export function sampleConfirmedBookingIds(): string[] {
  return confirmedBookings().map((booking) => booking.id);
}
