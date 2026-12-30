import { encryptSecret, MemoryStore, saveTokenRecord } from "@carver/core";
import { describe, expect, it } from "vitest";
import type { Env } from "../src/env.ts";
import { handleRequest } from "../src/index.ts";

const env: Env = {
  PUBLIC_BASE_URL: "https://carver-quickbooks.example.workers.dev",
  QBO_ENV: "sandbox",
  QBO_REDIRECT_URI: "https://carver-quickbooks.example.workers.dev/oauth/callback",
  QBO_MINOR_VERSION: "75",
  QBO_CLIENT_ID: "client-id",
  QBO_CLIENT_SECRET: "client-secret",
  QBO_WEBHOOK_VERIFIER: "verifier-token",
  TOKEN_ENCRYPTION_KEY: "test-encryption-key",
};

function req(path: string, init?: RequestInit): Request {
  return new Request("https://carver-quickbooks.example.workers.dev" + path, init);
}

function cookieFrom(response: Response): string {
  const header = response.headers.get("set-cookie") ?? "";
  return header.split(";")[0] ?? "";
}

async function connect(isolated: Env): Promise<string> {
  const start = await handleRequest(req("/oauth/start"), isolated);
  const state = new URL(start.headers.get("location") ?? "").searchParams.get("state");
  const fetchImpl: typeof fetch = async () =>
    Response.json({ access_token: "access", refresh_token: "refresh", expires_in: 3600 });
  const callback = await handleRequest(
    req("/oauth/callback?code=abc&state=" + state + "&realmId=12345"),
    isolated,
    fetchImpl,
  );
  expect(callback.status).toBe(302);
  expect(callback.headers.get("location")).toBe("/launch?connected=1");
  const cookie = cookieFrom(callback);
  expect(cookie.startsWith("carver_qbo_session=")).toBe(true);
  expect(callback.headers.get("set-cookie") ?? "").toContain("HttpOnly");
  return cookie;
}

describe("quickbooks reviewer demo", () => {
  it("serves the official Connect to QuickBooks button", async () => {
    const launch = await handleRequest(req("/launch"), { ...env, TOKENS: new MemoryStore() });
    const body = await launch.text();
    expect(body).toContain("/assets/connect-to-quickbooks.svg");
    expect(body).toContain("/assets/connect-to-quickbooks-hover.svg");
    const asset = await handleRequest(req("/assets/connect-to-quickbooks.svg"), env);
    expect(asset.status).toBe(200);
    expect(asset.headers.get("content-type")).toContain("image/svg+xml");
    expect(await asset.text()).toContain('width="223"');
  });

  it("redirects a failed callback to a readable launch error", async () => {
    const isolated = { ...env, TOKENS: new MemoryStore() };
    const denied = await handleRequest(req("/oauth/callback?error=access_denied"), isolated);
    expect(denied.status).toBe(302);
    expect(denied.headers.get("location")).toBe("/launch?error=access_denied");
    const launch = await handleRequest(req("/launch?error=access_denied"), isolated);
    expect(await launch.text()).toContain("QuickBooks did not approve the connection.");
  });

  it("lets a connected reviewer run the sample invoice without an API key", async () => {
    const isolated = { ...env, TOKENS: new MemoryStore() };
    const cookie = await connect(isolated);
    const demo = await handleRequest(req("/demo", { headers: { cookie } }), isolated);
    const page = await demo.text();
    expect(demo.status).toBe(200);
    expect(page).toContain("Run the sample invoice");
    expect(page).not.toContain("SYNC_SECRET");
    const csrf = page.match(/name="csrf" value="([^"]+)"/)?.[1] ?? "";
    expect(csrf.length).toBeGreaterThan(10);

    const fetchImpl: typeof fetch = async (input) => {
      const url = String(input);
      if (url.includes("/customer")) {
        return Response.json({ Customer: { Id: "cust-1" } });
      }
      if (url.includes("/invoice")) {
        return Response.json({ Invoice: { Id: "inv-1" } });
      }
      return new Response("not mocked", { status: 500 });
    };
    const run = await handleRequest(
      req("/demo", {
        method: "POST",
        headers: {
          cookie,
          origin: "https://carver-quickbooks.example.workers.dev",
          "content-type": "application/x-www-form-urlencoded",
        },
        body: "csrf=" + encodeURIComponent(csrf),
      }),
      isolated,
      fetchImpl,
    );
    const result = await run.text();
    expect(run.status).toBe(200);
    expect(result).toContain("cust-1");
    expect(result).toContain("inv-1");
  });

  it("rejects a demo run without a session, a bad CSRF token, or a foreign origin", async () => {
    const isolated = { ...env, TOKENS: new MemoryStore() };
    const anonymous = await handleRequest(
      req("/demo", { method: "POST", body: "csrf=x" }),
      isolated,
    );
    expect(anonymous.status).toBe(401);

    const cookie = await connect(isolated);
    const badCsrf = await handleRequest(
      req("/demo", {
        method: "POST",
        headers: { cookie, "content-type": "application/x-www-form-urlencoded" },
        body: "csrf=wrong",
      }),
      isolated,
    );
    expect(badCsrf.status).toBe(403);

    const demo = await handleRequest(req("/demo", { headers: { cookie } }), isolated);
    const csrf = (await demo.text()).match(/name="csrf" value="([^"]+)"/)?.[1] ?? "";
    const foreign = await handleRequest(
      req("/demo", {
        method: "POST",
        headers: {
          cookie,
          origin: "https://evil.example",
          "content-type": "application/x-www-form-urlencoded",
        },
        body: "csrf=" + encodeURIComponent(csrf),
      }),
      isolated,
    );
    expect(foreign.status).toBe(403);
  });

  it("rate limits repeated demo runs", async () => {
    const isolated = { ...env, TOKENS: new MemoryStore() };
    const cookie = await connect(isolated);
    const demo = await handleRequest(req("/demo", { headers: { cookie } }), isolated);
    const csrf = (await demo.text()).match(/name="csrf" value="([^"]+)"/)?.[1] ?? "";
    const fetchImpl: typeof fetch = async (input) => {
      const url = String(input);
      if (url.includes("/customer")) return Response.json({ Customer: { Id: "cust-1" } });
      if (url.includes("/invoice")) return Response.json({ Invoice: { Id: "inv-1" } });
      return new Response("not mocked", { status: 500 });
    };
    let last = 0;
    for (let i = 0; i < 9; i += 1) {
      const run = await handleRequest(
        req("/demo", {
          method: "POST",
          headers: { cookie, "content-type": "application/x-www-form-urlencoded" },
          body: "csrf=" + encodeURIComponent(csrf),
        }),
        isolated,
        fetchImpl,
      );
      last = run.status;
    }
    expect(last).toBe(429);
  });
});
