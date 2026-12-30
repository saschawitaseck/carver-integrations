import {
  decryptSecret,
  draftReplyForInquiry,
  encryptSecret,
  getInquiry,
  type Inquiry,
  type KeyValueStore,
  loadTokenRecord,
  saveTokenRecord,
  searchOpenDates,
  type TokenRecord,
  tokenNeedsRefresh,
  verifyEd25519,
} from "@carver/core";
import type { Env } from "./env.ts";

export const PREFIX = "ghl";
export const GHL_SCOPES = [
  "contacts.write",
  "opportunities.write",
  "calendars.readonly",
  "oauth.readonly",
  "oauth.write",
].join(" ");

const API = "https://services.leadconnectorhq.com";

export const DEFAULT_WEBHOOK_PUBLIC_KEY = `-----BEGIN PUBLIC KEY-----
MCowBQYDK2VwAyEAzhX2Zu2n99HuGVhwjXS13e9gkypdaI/p6YN8XLpFLOY=
-----END PUBLIC KEY-----`;

export function authorizeUrl(env: Env, state: string): string {
  const url = new URL("https://marketplace.gohighlevel.com/v2/oauth/chooselocation");
  url.searchParams.set("response_type", "code");
  url.searchParams.set("redirect_uri", env.GHL_REDIRECT_URI);
  url.searchParams.set("client_id", env.GHL_CLIENT_ID ?? "");
  url.searchParams.set("scope", GHL_SCOPES);
  url.searchParams.set("state", state);
  return url.toString();
}

export async function exchangeCode(
  env: Env,
  code: string,
  fetchImpl: typeof fetch,
): Promise<TokenRecord> {
  const response = await fetchImpl("https://services.leadconnectorhq.com/oauth/token", {
    method: "POST",
    headers: {
      accept: "application/json",
      "content-type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams({
      client_id: env.GHL_CLIENT_ID ?? "",
      client_secret: env.GHL_CLIENT_SECRET ?? "",
      grant_type: "authorization_code",
      code,
      user_type: "Location",
      redirect_uri: env.GHL_REDIRECT_URI,
    }),
  });
  if (!response.ok) {
    throw new Error(`HighLevel token exchange failed with HTTP ${response.status}.`);
  }
  const payload = (await response.json()) as {
    access_token: string;
    refresh_token: string;
    expires_in: number;
    locationId?: string;
    companyId?: string;
    userType?: string;
  };
  return {
    access_token: payload.access_token,
    refresh_token: payload.refresh_token,
    expires_at: Date.now() + payload.expires_in * 1000,
    extra: {
      locationId: payload.locationId ?? "",
      companyId: payload.companyId ?? "",
      userType: payload.userType ?? "Location",
    },
  };
}

/**
 * An install from Agency View returns a Company token with no location.
 * Trade it for one Location token per sub-account the app is installed on.
 */
export async function locationTokensFromCompany(
  env: Env,
  company: TokenRecord,
  fetchImpl: typeof fetch,
): Promise<TokenRecord[]> {
  const companyId = company.extra?.companyId;
  if (!companyId) {
    throw new Error("HighLevel returned neither a location id nor a company id.");
  }
  const appId = (env.GHL_CLIENT_ID ?? "").split("-")[0] ?? "";
  const headers = {
    accept: "application/json",
    authorization: `Bearer ${company.access_token}`,
    version: env.GHL_API_VERSION,
  };
  const listUrl = new URL(`${API}/oauth/installedLocations`);
  listUrl.searchParams.set("companyId", companyId);
  listUrl.searchParams.set("appId", appId);
  listUrl.searchParams.set("isInstalled", "true");
  const listed = await fetchImpl(listUrl.toString(), { headers });
  if (!listed.ok) {
    throw new Error(`HighLevel installed locations lookup failed with HTTP ${listed.status}.`);
  }
  const { locations = [] } = (await listed.json()) as {
    locations?: Array<{ _id: string; isInstalled?: boolean }>;
  };
  const records: TokenRecord[] = [];
  for (const location of locations) {
    if (location.isInstalled === false) continue;
    const minted = await fetchImpl(`${API}/oauth/locationToken`, {
      method: "POST",
      headers: { ...headers, "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ companyId, locationId: location._id }),
    });
    if (!minted.ok) {
      throw new Error(`HighLevel location token request failed with HTTP ${minted.status}.`);
    }
    const payload = (await minted.json()) as {
      access_token: string;
      refresh_token?: string;
      expires_in: number;
      locationId?: string;
    };
    records.push({
      access_token: payload.access_token,
      refresh_token: payload.refresh_token ?? "",
      expires_at: Date.now() + payload.expires_in * 1000,
      extra: { locationId: payload.locationId ?? location._id, companyId, userType: "Location" },
    });
  }
  return records;
}

export async function refreshTokens(
  env: Env,
  record: TokenRecord,
  fetchImpl: typeof fetch,
): Promise<TokenRecord> {
  const response = await fetchImpl("https://services.leadconnectorhq.com/oauth/token", {
    method: "POST",
    headers: {
      accept: "application/json",
      "content-type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams({
      client_id: env.GHL_CLIENT_ID ?? "",
      client_secret: env.GHL_CLIENT_SECRET ?? "",
      grant_type: "refresh_token",
      refresh_token: record.refresh_token,
      user_type: "Location",
      redirect_uri: env.GHL_REDIRECT_URI,
    }),
  });
  if (!response.ok) {
    throw new Error(`HighLevel token refresh failed with HTTP ${response.status}.`);
  }
  const payload = (await response.json()) as {
    access_token: string;
    refresh_token: string;
    expires_in: number;
    locationId?: string;
  };
  return {
    access_token: payload.access_token,
    refresh_token: payload.refresh_token,
    expires_at: Date.now() + payload.expires_in * 1000,
    extra: {
      locationId: payload.locationId ?? record.extra?.locationId ?? "",
      userType: "Location",
    },
  };
}

export async function getValidToken(
  env: Env,
  store: KeyValueStore,
  locationId: string,
  fetchImpl: typeof fetch,
): Promise<TokenRecord> {
  const key = env.TOKEN_ENCRYPTION_KEY ?? "local-dev-key";
  const record = await loadTokenRecord(store, PREFIX, locationId, key, decryptSecret);
  if (!record) {
    throw new Error("HighLevel is not connected for this business account.");
  }
  if (!tokenNeedsRefresh(record)) {
    return record;
  }
  const refreshed = await refreshTokens(env, record, fetchImpl);
  await saveTokenRecord(store, PREFIX, locationId, refreshed, key, encryptSecret);
  return refreshed;
}

async function ghlFetch(
  env: Env,
  token: TokenRecord,
  path: string,
  fetchImpl: typeof fetch,
  init: RequestInit = {},
): Promise<Record<string, unknown>> {
  const response = await fetchImpl(`https://services.leadconnectorhq.com${path}`, {
    ...init,
    headers: {
      authorization: `Bearer ${token.access_token}`,
      accept: "application/json",
      "content-type": "application/json",
      version: env.GHL_API_VERSION,
      ...(init.headers ?? {}),
    },
  });
  const payload = (await response.json()) as Record<string, unknown>;
  if (!response.ok) {
    throw new Error(`HighLevel API ${path} failed with HTTP ${response.status}.`);
  }
  return payload;
}

export function contactPayload(inquiry: Inquiry, locationId: string): Record<string, unknown> {
  const [firstName, ...rest] = inquiry.customer_name.split(" ");
  return {
    locationId,
    firstName,
    lastName: rest.join(" ") || firstName,
    name: inquiry.customer_name,
    email: inquiry.customer_email,
    phone: inquiry.customer_phone,
    source: "Carver",
    tags: ["carver-inquiry"],
  };
}

export async function pushInquiry(options: {
  env: Env;
  store: KeyValueStore;
  locationId: string;
  inquiryId: string;
  pipelineId: string;
  fetchImpl: typeof fetch;
}): Promise<{ contact_id: string; opportunity_id: string }> {
  const inquiry = getInquiry(options.inquiryId);
  if (!inquiry) {
    throw new Error("Inquiry not found.");
  }
  const token = await getValidToken(
    options.env,
    options.store,
    options.locationId,
    options.fetchImpl,
  );
  const contact = await ghlFetch(options.env, token, "/contacts/upsert", options.fetchImpl, {
    method: "POST",
    body: JSON.stringify(contactPayload(inquiry, options.locationId)),
  });
  const contactId = String(
    (contact.contact as { id?: string } | undefined)?.id ??
      (contact.id as string | undefined) ??
      "",
  );
  const opportunity = await ghlFetch(
    options.env,
    token,
    "/opportunities/upsert",
    options.fetchImpl,
    {
      method: "POST",
      body: JSON.stringify({
        locationId: options.locationId,
        pipelineId: options.pipelineId,
        contactId,
        name: `${inquiry.customer_name}: ${inquiry.service}`,
        status: "open",
        monetaryValue: 0,
      }),
    },
  );
  const opportunityId = String(
    (opportunity.opportunity as { id?: string } | undefined)?.id ??
      (opportunity.id as string | undefined) ??
      "",
  );
  await options.store.put(
    `${PREFIX}:inquiry:${options.locationId}:${inquiry.id}`,
    JSON.stringify({ contact_id: contactId, opportunity_id: opportunityId }),
  );
  return { contact_id: contactId, opportunity_id: opportunityId };
}

export async function syncCalendarAvailability(options: {
  env: Env;
  store: KeyValueStore;
  locationId: string;
  calendarId: string;
  businessId: string;
  fetchImpl: typeof fetch;
}): Promise<{ open_dates: unknown[]; highlevel_slots: unknown }> {
  const token = await getValidToken(
    options.env,
    options.store,
    options.locationId,
    options.fetchImpl,
  );
  const open = searchOpenDates({ businessId: options.businessId });
  const start = Date.parse(open[0]?.starts_at ?? new Date().toISOString());
  const end = start + 14 * 24 * 60 * 60 * 1000;
  const slots = await ghlFetch(
    options.env,
    token,
    `/calendars/${options.calendarId}/free-slots?startDate=${start}&endDate=${end}`,
    options.fetchImpl,
  );
  await options.store.put(
    `${PREFIX}:availability:${options.locationId}:${options.calendarId}`,
    JSON.stringify({ open_dates: open, highlevel_slots: slots }),
  );
  return { open_dates: open, highlevel_slots: slots };
}

export function draftReplyAction(inquiryId: string): {
  inquiry_id: string;
  subject: string;
  draft: string;
  needs_owner_approval: true;
} {
  const draft = draftReplyForInquiry(inquiryId);
  return {
    inquiry_id: draft.inquiry_id,
    subject: draft.subject,
    draft: draft.body,
    needs_owner_approval: true,
  };
}

export async function verifyHighLevelWebhook(
  publicKeyPem: string,
  rawBody: Uint8Array,
  signature: string | null,
): Promise<boolean> {
  if (!signature) {
    return false;
  }
  return verifyEd25519(publicKeyPem, rawBody, signature);
}

export function highLevelAppId(clientId: string | undefined): string {
  return (clientId ?? "").split("-")[0] ?? "";
}

export async function uninstallHighLevelApp(options: {
  env: Env;
  accessToken: string;
  locationId: string;
  fetchImpl: typeof fetch;
}): Promise<void> {
  const appId = highLevelAppId(options.env.GHL_CLIENT_ID);
  if (!appId) {
    throw new Error("HighLevel app id is not configured.");
  }
  const response = await options.fetchImpl(
    "https://services.leadconnectorhq.com/marketplace/app/" + appId + "/installations",
    {
      method: "DELETE",
      headers: {
        accept: "application/json",
        authorization: "Bearer " + options.accessToken,
        "content-type": "application/json",
        version: options.env.GHL_API_VERSION,
      },
      body: JSON.stringify({
        locationId: options.locationId,
        reason: "The business disconnected Carver.",
      }),
    },
  );
  if (!response.ok) {
    throw new Error("HighLevel uninstall failed with HTTP " + response.status + ".");
  }
}

export async function firstPipelineId(options: {
  env: Env;
  store: KeyValueStore;
  locationId: string;
  fetchImpl: typeof fetch;
}): Promise<string | null> {
  const token = await getValidToken(
    options.env,
    options.store,
    options.locationId,
    options.fetchImpl,
  );
  try {
    const payload = await ghlFetch(
      options.env,
      token,
      "/opportunities/pipelines?locationId=" + encodeURIComponent(options.locationId),
      options.fetchImpl,
    );
    const pipelines = (payload.pipelines ?? []) as Array<{ id?: string }>;
    return pipelines.find((pipeline) => pipeline.id)?.id ?? null;
  } catch {
    return null;
  }
}

export async function firstCalendarId(options: {
  env: Env;
  store: KeyValueStore;
  locationId: string;
  fetchImpl: typeof fetch;
}): Promise<string | null> {
  const token = await getValidToken(
    options.env,
    options.store,
    options.locationId,
    options.fetchImpl,
  );
  try {
    const payload = await ghlFetch(
      options.env,
      token,
      "/calendars/?locationId=" + encodeURIComponent(options.locationId),
      options.fetchImpl,
    );
    const calendars = (payload.calendars ?? []) as Array<{ id?: string }>;
    return calendars.find((calendar) => calendar.id)?.id ?? null;
  } catch {
    return null;
  }
}
