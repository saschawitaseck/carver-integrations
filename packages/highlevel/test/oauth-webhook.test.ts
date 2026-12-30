import { encryptSecret, MemoryStore, saveTokenRecord } from "@carver/core";
import { describe, expect, it } from "vitest";
import type { Env } from "../src/env.ts";
import { handleRequest } from "../src/index.ts";

async function ed25519Fixture() {
  const keys = (await crypto.subtle.generateKey({ name: "Ed25519" }, true, [
    "sign",
    "verify",
  ])) as CryptoKeyPair;
  const spki = new Uint8Array(await crypto.subtle.exportKey("spki", keys.publicKey));
  const pem = `-----BEGIN PUBLIC KEY-----\n${btoa(String.fromCharCode(...spki))}\n-----END PUBLIC KEY-----`;
  return { keys, pem };
}

const baseEnv: Env = {
  PUBLIC_BASE_URL: "https://carver-highlevel.example.workers.dev",
  GHL_REDIRECT_URI: "https://carver-highlevel.example.workers.dev/oauth/callback",
  GHL_API_VERSION: "2021-07-28",
  GHL_CLIENT_ID: "ghl-client",
  GHL_CLIENT_SECRET: "ghl-secret",
  TOKEN_ENCRYPTION_KEY: "test-encryption-key",
};

function req(path: string, init?: RequestInit): Request {
  return new Request(`https://carver-highlevel.example.workers.dev${path}`, init);
}

describe("highlevel oauth and webhooks", () => {
  it("starts location-level OAuth with a state value", async () => {
    const response = await handleRequest(req("/oauth/start"), baseEnv);
    expect(response.status).toBe(302);
    const location = response.headers.get("location") ?? "";
    expect(location).toContain("https://marketplace.gohighlevel.com/v2/oauth/chooselocation");
    expect(location).toContain("contacts.write");
    expect(location).toContain("opportunities.write");
    expect(location).toContain("calendars.readonly");
    expect(location).toContain("state=");
  });

  it("exchanges an authorization code for a location token", async () => {
    const start = await handleRequest(req("/oauth/start"), baseEnv);
    const state = new URL(start.headers.get("location") ?? "").searchParams.get("state");
    const fetchImpl: typeof fetch = async (input, init) => {
      expect(String(input)).toBe("https://services.leadconnectorhq.com/oauth/token");
      const body = String(init?.body);
      expect(body).toContain("user_type=Location");
      return Response.json({
        access_token: "access",
        refresh_token: "refresh",
        expires_in: 86399,
        locationId: "loc_123",
        userType: "Location",
      });
    };
    const callback = await handleRequest(
      req(`/oauth/callback?code=abc&state=${state}`),
      baseEnv,
      fetchImpl,
    );
    expect(callback.status).toBe(200);
    expect(await callback.text()).toContain("HighLevel connected");
  });

  it("turns an agency install into one location token per installed sub-account", async () => {
    const start = await handleRequest(req("/oauth/start"), baseEnv);
    const state = new URL(start.headers.get("location") ?? "").searchParams.get("state");
    const env = { ...baseEnv, GHL_CLIENT_ID: "app_789-suffix" };
    const calls: string[] = [];
    const fetchImpl: typeof fetch = async (input, init) => {
      const url = String(input);
      calls.push(`${init?.method ?? "GET"} ${url}`);
      if (url.endsWith("/oauth/token")) {
        return Response.json({
          access_token: "company-access",
          refresh_token: "company-refresh",
          expires_in: 86399,
          companyId: "co_456",
          userType: "Company",
        });
      }
      if (url.includes("/oauth/installedLocations")) {
        const params = new URL(url).searchParams;
        expect(params.get("companyId")).toBe("co_456");
        expect(params.get("appId")).toBe("app_789");
        expect(new Headers(init?.headers).get("authorization")).toBe("Bearer company-access");
        return Response.json({
          locations: [
            { _id: "loc_a", isInstalled: true },
            { _id: "loc_b", isInstalled: false },
          ],
        });
      }
      if (url.endsWith("/oauth/locationToken")) {
        expect(String(init?.body)).toContain("locationId=loc_a");
        return Response.json({
          access_token: "loc-access",
          refresh_token: "loc-refresh",
          expires_in: 86399,
          locationId: "loc_a",
        });
      }
      throw new Error(`unexpected ${url}`);
    };
    const callback = await handleRequest(
      req(`/oauth/callback?code=abc&state=${state}`),
      env,
      fetchImpl,
    );
    expect(callback.status).toBe(200);
    const text = await callback.text();
    expect(text).toContain("loc_a");
    expect(text).not.toContain("loc_b");
    expect(calls.filter((call) => call.includes("locationToken"))).toHaveLength(1);
  });

  it("rejects an unsigned webhook and accepts a valid Ed25519 signature", async () => {
    const { keys, pem } = await ed25519Fixture();
    const env = { ...baseEnv, GHL_WEBHOOK_PUBLIC_KEY: pem };
    const body = JSON.stringify({
      type: "INSTALL",
      locationId: "loc_123",
      installType: "Location",
    });
    const unsigned = await handleRequest(req("/webhooks", { method: "POST", body }), env);
    expect(unsigned.status).toBe(401);

    const signature = new Uint8Array(
      await crypto.subtle.sign(
        { name: "Ed25519" },
        keys.privateKey,
        new TextEncoder().encode(body),
      ),
    );
    const signed = await handleRequest(
      req("/webhooks", {
        method: "POST",
        headers: { "x-ghl-signature": btoa(String.fromCharCode(...signature)) },
        body,
      }),
      env,
    );
    expect(signed.status).toBe(200);
  });

  it("returns a draft from the workflow action", async () => {
    const response = await handleRequest(
      req("/workflow/draft-reply", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          data: { inquiry_id: "inq_cater_01" },
          extras: { locationId: "loc_123" },
        }),
      }),
      baseEnv,
    );
    const payload = (await response.json()) as { needs_owner_approval: boolean; draft: string };
    expect(payload.needs_owner_approval).toBe(true);
    expect(payload.draft).toContain("Cedar Table Catering");
  });

  it("refreshes a location token and upserts a contact and opportunity", async () => {
    const store = new MemoryStore();
    await saveTokenRecord(
      store,
      "ghl",
      "loc_123",
      {
        access_token: "expired",
        refresh_token: "refresh",
        expires_at: Date.now() - 1000,
        extra: { locationId: "loc_123", userType: "Location" },
      },
      baseEnv.TOKEN_ENCRYPTION_KEY ?? "",
      encryptSecret,
    );
    const fetchImpl: typeof fetch = async (input, init) => {
      const url = String(input);
      if (url.endsWith("/oauth/token")) {
        expect(String(init?.body)).toContain("grant_type=refresh_token");
        return Response.json({
          access_token: "fresh",
          refresh_token: "refresh-2",
          expires_in: 86399,
          locationId: "loc_123",
        });
      }
      if (url.endsWith("/contacts/upsert")) {
        expect((init?.headers as Record<string, string>).authorization).toBe("Bearer fresh");
        return Response.json({ contact: { id: "con_1" }, new: true });
      }
      if (url.endsWith("/opportunities/upsert")) {
        return Response.json({ opportunity: { id: "opp_1" }, new: true });
      }
      return new Response(`not mocked ${url}`, { status: 500 });
    };
    const response = await handleRequest(
      req("/sync/inquiry", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          location_id: "loc_123",
          inquiry_id: "inq_salon_01",
          pipeline_id: "pipe_1",
        }),
      }),
      { ...baseEnv, TOKENS: store },
      fetchImpl,
    );
    expect(response.status).toBe(200);
    const payload = (await response.json()) as { contact_id: string; opportunity_id: string };
    expect(payload.contact_id).toBe("con_1");
    expect(payload.opportunity_id).toBe("opp_1");
  });

  it("reads HighLevel free slots next to Carver open dates", async () => {
    const store = new MemoryStore();
    await saveTokenRecord(
      store,
      "ghl",
      "loc_123",
      {
        access_token: "access",
        refresh_token: "refresh",
        expires_at: Date.now() + 3600_000,
        extra: { locationId: "loc_123", userType: "Location" },
      },
      baseEnv.TOKEN_ENCRYPTION_KEY ?? "",
      encryptSecret,
    );
    const fetchImpl: typeof fetch = async (input) => {
      const url = String(input);
      expect(url).toContain("/calendars/cal_1/free-slots");
      return Response.json({ "2027-02-13": { slots: ["2027-02-13T10:00:00-08:00"] } });
    };
    const response = await handleRequest(
      req("/sync/availability", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          location_id: "loc_123",
          calendar_id: "cal_1",
          business_id: "harbor-pine-salon",
        }),
      }),
      { ...baseEnv, TOKENS: store },
      fetchImpl,
    );
    expect(response.status).toBe(200);
    const payload = (await response.json()) as { open_dates: unknown[]; highlevel_slots: unknown };
    expect(payload.open_dates.length).toBeGreaterThan(0);
    expect(payload.highlevel_slots).toBeTruthy();
  });
});
