import {
  decryptSecret,
  encryptSecret,
  loadTokenRecord,
  MemoryStore,
  saveTokenRecord,
} from "@carver/core";
import { describe, expect, it } from "vitest";
import type { Env } from "../src/env.ts";
import { handleRequest } from "../src/index.ts";

const env: Env = {
  PUBLIC_BASE_URL: "https://carver-highlevel.example.workers.dev",
  GHL_REDIRECT_URI: "https://carver-highlevel.example.workers.dev/oauth/callback",
  GHL_API_VERSION: "2021-07-28",
  GHL_CLIENT_ID: "app789-suffix",
  GHL_CLIENT_SECRET: "ghl-secret",
  TOKEN_ENCRYPTION_KEY: "test-encryption-key",
};

function req(path: string, init?: RequestInit): Request {
  return new Request("https://carver-highlevel.example.workers.dev" + path, init);
}

function cookieFrom(response: Response): string {
  return (response.headers.get("set-cookie") ?? "").split(";")[0] ?? "";
}

async function connect(isolated: Env): Promise<string> {
  const start = await handleRequest(req("/oauth/start"), isolated);
  const state = new URL(start.headers.get("location") ?? "").searchParams.get("state");
  const fetchImpl: typeof fetch = async () =>
    Response.json({
      access_token: "access",
      refresh_token: "refresh",
      expires_in: 86399,
      locationId: "loc_123",
      userType: "Location",
    });
  const callback = await handleRequest(
    req("/oauth/callback?code=abc&state=" + state),
    isolated,
    fetchImpl,
  );
  expect(callback.status).toBe(200);
  const body = await callback.text();
  expect(body).toContain("Business account");
  expect(body).not.toMatch(/location/i);
  return cookieFrom(callback);
}

describe("highlevel review fixes", () => {
  it("uses business account wording on the launch page", async () => {
    const launch = await handleRequest(req("/launch"), { ...env, TOKENS: new MemoryStore() });
    const body = await launch.text();
    expect(body).toContain("business account");
    expect(body).not.toMatch(/location level/i);
    expect(body).not.toMatch(/for location/i);
  });

  it("uninstalls the HighLevel app before deleting the stored token", async () => {
    const store = new MemoryStore();
    await saveTokenRecord(
      store,
      "ghl",
      "loc_123",
      {
        access_token: "access",
        refresh_token: "refresh",
        expires_at: Date.now() + 3600_000,
        extra: { locationId: "loc_123" },
      },
      env.TOKEN_ENCRYPTION_KEY ?? "",
      encryptSecret,
    );
    const calls: string[] = [];
    const fetchImpl: typeof fetch = async (input, init) => {
      calls.push((init?.method ?? "GET") + " " + String(input));
      expect(String(input)).toBe(
        "https://services.leadconnectorhq.com/marketplace/app/app789/installations",
      );
      expect(init?.method).toBe("DELETE");
      expect(String(init?.body)).toContain("loc_123");
      return Response.json({ success: true });
    };
    const response = await handleRequest(
      req("/disconnect?locationId=loc_123"),
      { ...env, TOKENS: store },
      fetchImpl,
    );
    expect(response.status).toBe(200);
    expect(await response.text()).toContain("business account");
    expect(calls).toHaveLength(1);
    expect(
      await loadTokenRecord(store, "ghl", "loc_123", env.TOKEN_ENCRYPTION_KEY ?? "", decryptSecret),
    ).toBeNull();
  });

  it("still removes the stored token when HighLevel uninstall fails", async () => {
    const store = new MemoryStore();
    await saveTokenRecord(
      store,
      "ghl",
      "loc_123",
      {
        access_token: "access",
        refresh_token: "refresh",
        expires_at: Date.now() + 3600_000,
      },
      env.TOKEN_ENCRYPTION_KEY ?? "",
      encryptSecret,
    );
    const fetchImpl: typeof fetch = async () => new Response("nope", { status: 500 });
    const response = await handleRequest(
      req("/disconnect?locationId=loc_123"),
      { ...env, TOKENS: store },
      fetchImpl,
    );
    expect(await response.text()).toContain("did not confirm the uninstall");
    expect(
      await loadTokenRecord(store, "ghl", "loc_123", env.TOKEN_ENCRYPTION_KEY ?? "", decryptSecret),
    ).toBeNull();
  });

  it("lets a connected reviewer run the sample sync from the demo page", async () => {
    const isolated = { ...env, TOKENS: new MemoryStore() };
    const cookie = await connect(isolated);
    expect(cookie.startsWith("carver_ghl_session=")).toBe(true);
    const demo = await handleRequest(req("/demo", { headers: { cookie } }), isolated);
    const page = await demo.text();
    expect(page).toContain("Run the sample sync");
    const csrf = page.match(/name="csrf" value="([^"]+)"/)?.[1] ?? "";

    const fetchImpl: typeof fetch = async (input) => {
      const url = String(input);
      if (url.includes("/opportunities/pipelines")) {
        return Response.json({ pipelines: [{ id: "pipe_1" }] });
      }
      if (url.includes("/contacts/upsert")) {
        return Response.json({ contact: { id: "contact_1" } });
      }
      if (url.includes("/opportunities/upsert")) {
        return Response.json({ opportunity: { id: "opp_1" } });
      }
      if (url.includes("/calendars")) {
        return Response.json({ calendars: [] });
      }
      return new Response("not mocked " + url, { status: 500 });
    };
    const run = await handleRequest(
      req("/demo", {
        method: "POST",
        headers: {
          cookie,
          origin: "https://carver-highlevel.example.workers.dev",
          "content-type": "application/x-www-form-urlencoded",
        },
        body: "csrf=" + encodeURIComponent(csrf),
      }),
      isolated,
      fetchImpl,
    );
    const result = await run.text();
    expect(run.status).toBe(200);
    expect(result).toContain("contact_1");
    expect(result).toContain("opp_1");
  });

  it("rejects an unauthenticated or cross-site demo run", async () => {
    const isolated = { ...env, TOKENS: new MemoryStore() };
    const anonymous = await handleRequest(req("/demo", { method: "POST" }), isolated);
    expect(anonymous.status).toBe(401);
    const cookie = await connect(isolated);
    const foreign = await handleRequest(
      req("/demo", {
        method: "POST",
        headers: {
          cookie,
          origin: "https://evil.example",
          "content-type": "application/x-www-form-urlencoded",
        },
        body: "csrf=nope",
      }),
      isolated,
    );
    expect(foreign.status).toBe(403);
  });
});
