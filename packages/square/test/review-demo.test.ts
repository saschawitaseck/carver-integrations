import { MemoryStore } from "@carver/core";
import { describe, expect, it } from "vitest";
import type { Env } from "../src/env.ts";
import { handleRequest } from "../src/index.ts";

const env: Env = {
  PUBLIC_BASE_URL: "https://carver-square.example.workers.dev",
  SQUARE_ENV: "sandbox",
  SQUARE_REDIRECT_URI: "https://carver-square.example.workers.dev/oauth/callback",
  SQUARE_WEBHOOK_URL: "https://carver-square.example.workers.dev/webhooks",
  SQUARE_VERSION: "2026-12-16",
  SQUARE_APPLICATION_ID: "sandbox-app",
  SQUARE_APPLICATION_SECRET: "sandbox-secret",
  SQUARE_WEBHOOK_SIGNATURE_KEY: "sig-key",
  TOKEN_ENCRYPTION_KEY: "test-encryption-key",
};

function req(path: string, init?: RequestInit): Request {
  return new Request("https://carver-square.example.workers.dev" + path, init);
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
      expires_at: "2027-02-01T00:00:00Z",
      merchant_id: "merchant_1",
    });
  const callback = await handleRequest(
    req("/oauth/callback?code=abc&state=" + state),
    isolated,
    fetchImpl,
  );
  expect(callback.status).toBe(200);
  return cookieFrom(callback);
}

describe("square reviewer demo", () => {
  it("lets a connected reviewer run the sample sync from the browser", async () => {
    const isolated = { ...env, TOKENS: new MemoryStore() };
    const cookie = await connect(isolated);
    expect(cookie.startsWith("carver_sq_session=")).toBe(true);
    const demo = await handleRequest(req("/demo", { headers: { cookie } }), isolated);
    const page = await demo.text();
    expect(page).toContain("Run the sample sync");
    const csrf = page.match(/name="csrf" value="([^"]+)"/)?.[1] ?? "";

    const fetchImpl: typeof fetch = async (input, init) => {
      const url = String(input);
      if (url.endsWith("/v2/locations")) {
        return Response.json({ locations: [{ id: "loc_1", status: "ACTIVE" }] });
      }
      if (url.includes("/team-member-booking-profiles")) {
        return Response.json({
          team_member_booking_profiles: [{ team_member_id: "team_1", is_bookable: true }],
        });
      }
      if (url.includes("/v2/bookings?") && (init?.method ?? "GET") === "GET") {
        return Response.json({
          bookings: [
            {
              appointment_segments: [
                {
                  team_member_id: "team_1",
                  service_variation_id: "svc_1",
                  service_variation_version: 3,
                },
              ],
            },
          ],
        });
      }
      if (url.includes("/v2/customers/search")) {
        return Response.json({ customers: [] });
      }
      if (url.endsWith("/v2/customers")) {
        const body = String(init?.body ?? "");
        expect(body).toContain("meetcarver.com");
        expect(body).not.toContain("example.com");
        return Response.json({ customer: { id: "cust_1" } });
      }
      if (url.endsWith("/v2/bookings")) {
        return Response.json({ booking: { id: "sq_booking_1" } });
      }
      if (url.endsWith("/v2/orders")) {
        return Response.json({ order: { id: "order_1" } });
      }
      if (url.endsWith("/v2/invoices")) {
        return Response.json({ invoice: { id: "inv_1", version: 0 } });
      }
      if (url.includes("/v2/invoices/") && url.endsWith("/publish")) {
        return Response.json({ invoice: { id: "inv_1" } });
      }
      return new Response("not mocked " + url, { status: 500 });
    };
    const run = await handleRequest(
      req("/demo", {
        method: "POST",
        headers: {
          cookie,
          origin: "https://carver-square.example.workers.dev",
          "content-type": "application/x-www-form-urlencoded",
        },
        body: "csrf=" + encodeURIComponent(csrf),
      }),
      isolated,
      fetchImpl,
    );
    const result = await run.text();
    expect(run.status).toBe(200);
    expect(result).toContain("sq_booking_1");
    expect(result).toContain("inv_1");
  });

  it("rejects a demo run without the browser session", async () => {
    const isolated = { ...env, TOKENS: new MemoryStore() };
    const response = await handleRequest(req("/demo", { method: "POST" }), isolated);
    expect(response.status).toBe(401);
    const page = await handleRequest(req("/demo"), isolated);
    expect(await page.text()).toContain("Connect a Square seller first");
  });
});
