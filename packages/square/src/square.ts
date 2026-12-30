import {
  type Booking,
  decryptSecret,
  encryptSecret,
  getBooking,
  hmacSha256Base64,
  type KeyValueStore,
  loadTokenRecord,
  saveTokenRecord,
  type TokenRecord,
  timingSafeEqual,
  tokenNeedsRefresh,
} from "@carver/core";
import type { Env } from "./env.ts";

export const PREFIX = "square";
export const SQUARE_SCOPES = [
  "MERCHANT_PROFILE_READ",
  "CUSTOMERS_READ",
  "CUSTOMERS_WRITE",
  "APPOINTMENTS_READ",
  "APPOINTMENTS_WRITE",
  "APPOINTMENTS_ALL_READ",
  "APPOINTMENTS_ALL_WRITE",
  "APPOINTMENTS_BUSINESS_SETTINGS_READ",
  "INVOICES_READ",
  "INVOICES_WRITE",
  "ORDERS_READ",
  "ORDERS_WRITE",
].join(" ");

export function squareBase(env: Env): string {
  return env.SQUARE_ENV === "production"
    ? "https://connect.squareup.com"
    : "https://connect.squareupsandbox.com";
}

export function authorizeUrl(env: Env, state: string): string {
  const url = new URL(`${squareBase(env)}/oauth2/authorize`);
  url.searchParams.set("client_id", env.SQUARE_APPLICATION_ID ?? "");
  url.searchParams.set("scope", SQUARE_SCOPES);
  url.searchParams.set("session", "false");
  url.searchParams.set("state", state);
  url.searchParams.set("redirect_uri", env.SQUARE_REDIRECT_URI);
  return url.toString();
}

export async function exchangeCode(
  env: Env,
  code: string,
  fetchImpl: typeof fetch,
): Promise<TokenRecord> {
  const response = await fetchImpl(`${squareBase(env)}/oauth2/token`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "square-version": env.SQUARE_VERSION,
    },
    body: JSON.stringify({
      client_id: env.SQUARE_APPLICATION_ID,
      client_secret: env.SQUARE_APPLICATION_SECRET,
      code,
      grant_type: "authorization_code",
      redirect_uri: env.SQUARE_REDIRECT_URI,
    }),
  });
  if (!response.ok) {
    throw new Error(`Square token exchange failed with HTTP ${response.status}.`);
  }
  const payload = (await response.json()) as {
    access_token: string;
    refresh_token: string;
    expires_at: string;
    merchant_id: string;
  };
  return {
    access_token: payload.access_token,
    refresh_token: payload.refresh_token,
    expires_at: Date.parse(payload.expires_at),
    extra: { merchant_id: payload.merchant_id },
  };
}

export async function refreshTokens(
  env: Env,
  record: TokenRecord,
  fetchImpl: typeof fetch,
): Promise<TokenRecord> {
  const response = await fetchImpl(`${squareBase(env)}/oauth2/token`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "square-version": env.SQUARE_VERSION,
    },
    body: JSON.stringify({
      client_id: env.SQUARE_APPLICATION_ID,
      client_secret: env.SQUARE_APPLICATION_SECRET,
      grant_type: "refresh_token",
      refresh_token: record.refresh_token,
    }),
  });
  if (!response.ok) {
    throw new Error(`Square token refresh failed with HTTP ${response.status}.`);
  }
  const payload = (await response.json()) as {
    access_token: string;
    refresh_token: string;
    expires_at: string;
    merchant_id?: string;
  };
  return {
    access_token: payload.access_token,
    refresh_token: payload.refresh_token,
    expires_at: Date.parse(payload.expires_at),
    extra: { merchant_id: payload.merchant_id ?? record.extra?.merchant_id ?? "" },
  };
}

export async function revokeToken(
  env: Env,
  accessToken: string,
  fetchImpl: typeof fetch,
): Promise<void> {
  const response = await fetchImpl(`${squareBase(env)}/oauth2/revoke`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: `Client ${env.SQUARE_APPLICATION_SECRET ?? ""}`,
      "square-version": env.SQUARE_VERSION,
    },
    body: JSON.stringify({
      client_id: env.SQUARE_APPLICATION_ID,
      access_token: accessToken,
    }),
  });
  if (!response.ok) {
    throw new Error(`Square revoke failed with HTTP ${response.status}.`);
  }
}

export async function getValidToken(
  env: Env,
  store: KeyValueStore,
  merchantId: string,
  fetchImpl: typeof fetch,
): Promise<TokenRecord> {
  const key = env.TOKEN_ENCRYPTION_KEY ?? "local-dev-key";
  const record = await loadTokenRecord(store, PREFIX, merchantId, key, decryptSecret);
  if (!record) {
    throw new Error("Square is not connected for this seller.");
  }
  if (!tokenNeedsRefresh(record, 7 * 24 * 60 * 60 * 1000)) {
    return record;
  }
  const refreshed = await refreshTokens(env, record, fetchImpl);
  await saveTokenRecord(store, PREFIX, merchantId, refreshed, key, encryptSecret);
  return refreshed;
}

async function squareFetch(
  env: Env,
  token: TokenRecord,
  path: string,
  fetchImpl: typeof fetch,
  init: RequestInit = {},
): Promise<Record<string, unknown>> {
  const response = await fetchImpl(`${squareBase(env)}${path}`, {
    ...init,
    headers: {
      authorization: `Bearer ${token.access_token}`,
      "content-type": "application/json",
      "square-version": env.SQUARE_VERSION,
      ...(init.headers ?? {}),
    },
  });
  const payload = (await response.json()) as Record<string, unknown>;
  if (!response.ok) {
    throw new Error(`Square API ${path} failed with HTTP ${response.status}.`);
  }
  return payload;
}

export function bookingPayload(
  booking: Booking,
  locationId: string,
  customerId: string,
  teamMemberId: string,
  serviceVariationId: string,
  serviceVariationVersion: number,
): Record<string, unknown> {
  const duration = Math.max(
    15,
    Math.round((Date.parse(booking.ends_at) - Date.parse(booking.starts_at)) / 60000),
  );
  return {
    idempotency_key: booking.id,
    booking: {
      location_id: locationId,
      start_at: booking.starts_at,
      customer_id: customerId,
      customer_note: `Carver booking ${booking.id}`,
      appointment_segments: [
        {
          duration_minutes: duration,
          team_member_id: teamMemberId,
          service_variation_id: serviceVariationId,
          service_variation_version: serviceVariationVersion,
        },
      ],
    },
  };
}

export function invoicePayload(
  booking: Booking,
  orderId: string,
  customerId: string,
): Record<string, unknown> {
  const depositDue = booking.confirmed_at?.slice(0, 10) ?? booking.starts_at.slice(0, 10);
  const balanceDue = booking.starts_at.slice(0, 10);
  const payment_requests =
    booking.payment_terms.deposit.amount_minor > 0
      ? [
          {
            request_type: "DEPOSIT",
            due_date: depositDue,
            percentage_requested: String(booking.payment_terms.deposit_percent),
          },
          { request_type: "BALANCE", due_date: balanceDue },
        ]
      : [{ request_type: "BALANCE", due_date: balanceDue }];
  return {
    idempotency_key: `${booking.id}-invoice`,
    invoice: {
      order_id: orderId,
      primary_recipient: { customer_id: customerId },
      delivery_method: "EMAIL",
      payment_requests,
      accepted_payment_methods: { card: true },
      title: `${booking.service} deposit`,
      description: `Carver booking ${booking.id}`,
    },
  };
}

export async function syncConfirmedBooking(options: {
  env: Env;
  store: KeyValueStore;
  merchantId: string;
  bookingId: string;
  locationId: string;
  teamMemberId: string;
  serviceVariationId: string;
  serviceVariationVersion: number;
  fetchImpl: typeof fetch;
}): Promise<{
  customer_id: string;
  booking_id: string;
  square_booking_id: string;
  invoice_id: string;
}> {
  const booking = getBooking(options.bookingId);
  if (!booking) {
    throw new Error("Booking not found.");
  }
  if (booking.status !== "confirmed") {
    throw new Error("Only a confirmed Carver booking can be synced to Square.");
  }
  const token = await getValidToken(
    options.env,
    options.store,
    options.merchantId,
    options.fetchImpl,
  );
  const [given, ...rest] = booking.customer_name.split(" ");
  const customer = await squareFetch(options.env, token, "/v2/customers", options.fetchImpl, {
    method: "POST",
    body: JSON.stringify({
      idempotency_key: `${booking.id}-customer`,
      given_name: given,
      family_name: rest.join(" ") || given,
      email_address: booking.customer_email,
      phone_number: booking.customer_phone,
    }),
  });
  const customerId = String((customer.customer as { id: string }).id);
  const createdBooking = await squareFetch(options.env, token, "/v2/bookings", options.fetchImpl, {
    method: "POST",
    body: JSON.stringify(
      bookingPayload(
        booking,
        options.locationId,
        customerId,
        options.teamMemberId,
        options.serviceVariationId,
        options.serviceVariationVersion,
      ),
    ),
  });
  const squareBookingId = String((createdBooking.booking as { id: string }).id);
  const order = await squareFetch(options.env, token, "/v2/orders", options.fetchImpl, {
    method: "POST",
    body: JSON.stringify({
      idempotency_key: `${booking.id}-order`,
      order: {
        location_id: options.locationId,
        customer_id: customerId,
        line_items: [
          {
            name: booking.service,
            quantity: "1",
            base_price_money: {
              amount: booking.price.amount_minor,
              currency: booking.price.currency,
            },
          },
        ],
      },
    }),
  });
  const orderId = String((order.order as { id: string }).id);
  const invoice = await squareFetch(options.env, token, "/v2/invoices", options.fetchImpl, {
    method: "POST",
    body: JSON.stringify(invoicePayload(booking, orderId, customerId)),
  });
  const invoiceId = String((invoice.invoice as { id: string }).id);
  await options.store.put(
    `${PREFIX}:map:${options.merchantId}:${booking.id}`,
    JSON.stringify({
      customer_id: customerId,
      square_booking_id: squareBookingId,
      invoice_id: invoiceId,
    }),
  );
  return {
    customer_id: customerId,
    booking_id: booking.id,
    square_booking_id: squareBookingId,
    invoice_id: invoiceId,
  };
}

export async function verifySquareSignature(
  signatureKey: string,
  notificationUrl: string,
  rawBody: string,
  header: string | null,
): Promise<boolean> {
  if (!header) {
    return false;
  }
  const expected = await hmacSha256Base64(signatureKey, `${notificationUrl}${rawBody}`);
  return timingSafeEqual(expected, header);
}
