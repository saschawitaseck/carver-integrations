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
    const errors = (payload.errors ?? []) as Array<{
      code?: string;
      detail?: string;
      field?: string;
    }>;
    const reason = errors
      .map((error) =>
        [error.code, [error.field, error.detail].filter(Boolean).join(" ")]
          .filter(Boolean)
          .join(": "),
      )
      .filter(Boolean)
      .join("; ");
    throw new Error(
      `Square API ${path} failed with HTTP ${response.status}${reason ? ` (${reason})` : ""}.`,
    );
  }
  return payload;
}

/**
 * Carver books on the customer's behalf, so this is a buyer-level booking.
 * Buyer-level calls work on every Appointments plan, including Free. Adding
 * seller-only fields such as `duration_minutes` would turn the call into a
 * seller-level write, which Square refuses unless the seller pays for
 * Appointments Plus or Premium. Square takes the length from the service.
 */
export function bookingPayload(
  booking: Booking,
  locationId: string,
  customerId: string,
  teamMemberId: string,
  serviceVariationId: string,
  serviceVariationVersion: number,
): Record<string, unknown> {
  return {
    idempotency_key: booking.id,
    booking: {
      location_id: locationId,
      start_at: booking.starts_at,
      customer_id: customerId,
      customer_note: `Carver booking ${booking.id}`,
      appointment_segments: [
        {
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

/** Reuse the seller's existing customer with this email, so a retry never makes a duplicate. */
async function findOrCreateCustomer(
  env: Env,
  token: TokenRecord,
  booking: Booking,
  fetchImpl: typeof fetch,
): Promise<string> {
  const found = await squareFetch(env, token, "/v2/customers/search", fetchImpl, {
    method: "POST",
    body: JSON.stringify({
      limit: 1,
      query: { filter: { email_address: { exact: booking.customer_email } } },
    }),
  });
  const existing = (found.customers as Array<{ id: string }> | undefined)?.[0];
  if (existing) {
    return existing.id;
  }
  const [given, ...rest] = booking.customer_name.split(" ");
  const created = await squareFetch(env, token, "/v2/customers", fetchImpl, {
    method: "POST",
    body: JSON.stringify({
      idempotency_key: `${booking.id}-customer`,
      given_name: given,
      family_name: rest.join(" ") || given,
      email_address: booking.customer_email,
      phone_number: booking.customer_phone,
    }),
  });
  return String((created.customer as { id: string }).id);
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
  customerEmail?: string;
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
  const customerId = await findOrCreateCustomer(
    options.env,
    token,
    options.customerEmail ? { ...booking, customer_email: options.customerEmail } : booking,
    options.fetchImpl,
  );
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

export async function discoverDemoBooking(options: {
  env: Env;
  store: KeyValueStore;
  merchantId: string;
  fetchImpl: typeof fetch;
}): Promise<{
  locationId: string | null;
  teamMemberId: string | null;
  serviceVariationId: string | null;
  serviceVariationVersion: number | null;
}> {
  const token = await getValidToken(
    options.env,
    options.store,
    options.merchantId,
    options.fetchImpl,
  );
  const locationsPayload = await squareFetch(
    options.env,
    token,
    "/v2/locations",
    options.fetchImpl,
  );
  const locations = (locationsPayload.locations ?? []) as Array<{ id?: string; status?: string }>;
  const locationId =
    locations.find((location) => location.id && location.status !== "INACTIVE")?.id ??
    locations.find((location) => location.id)?.id ??
    null;

  let teamMemberId: string | null = null;
  try {
    const profilesPayload = await squareFetch(
      options.env,
      token,
      "/v2/bookings/team-member-booking-profiles",
      options.fetchImpl,
    );
    const profiles = (profilesPayload.team_member_booking_profiles ?? []) as Array<{
      team_member_id?: string;
      is_bookable?: boolean;
    }>;
    teamMemberId =
      profiles.find((profile) => profile.team_member_id && profile.is_bookable !== false)
        ?.team_member_id ??
      profiles.find((profile) => profile.team_member_id)?.team_member_id ??
      null;
  } catch {
    teamMemberId = null;
  }

  let serviceVariationId: string | null = null;
  let serviceVariationVersion: number | null = null;
  if (locationId) {
    try {
      const bookingsPayload = await squareFetch(
        options.env,
        token,
        "/v2/bookings?location_id=" + encodeURIComponent(locationId) + "&limit=20",
        options.fetchImpl,
      );
      const bookings = (bookingsPayload.bookings ?? []) as Array<{
        appointment_segments?: Array<{
          team_member_id?: string;
          service_variation_id?: string;
          service_variation_version?: number;
        }>;
      }>;
      for (const booking of bookings) {
        const segment = booking.appointment_segments?.find(
          (item) => item.service_variation_id && item.service_variation_version,
        );
        if (segment?.service_variation_id && segment.service_variation_version) {
          serviceVariationId = segment.service_variation_id;
          serviceVariationVersion = segment.service_variation_version;
          if (!teamMemberId && segment.team_member_id) {
            teamMemberId = segment.team_member_id;
          }
          break;
        }
      }
    } catch {
      serviceVariationId = null;
    }
  }

  return { locationId, teamMemberId, serviceVariationId, serviceVariationVersion };
}
