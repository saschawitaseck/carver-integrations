import {
  encryptSecret,
  getBooking,
  hmacSha256Base64,
  MemoryStore,
  saveTokenRecord,
} from "@carver/core";
import { describe, expect, it } from "vitest";
import type { Env } from "../src/env.ts";
import { handleRequest } from "../src/index.ts";
import { bookingPayload, invoicePayload } from "../src/square.ts";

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
  return new Request(`https://carver-square.example.workers.dev${path}`, init);
}

describe("square oauth and webhooks", () => {
  it("starts sandbox OAuth with Appointments, Customers, and Invoices scopes", async () => {
    const response = await handleRequest(req("/oauth/start"), env);
    expect(response.status).toBe(302);
    const location = response.headers.get("location") ?? "";
    expect(location).toContain("https://connect.squareupsandbox.com/oauth2/authorize");
    expect(location).toContain("APPOINTMENTS_WRITE");
    expect(location).toContain("CUSTOMERS_WRITE");
    expect(location).toContain("INVOICES_WRITE");
    expect(location).not.toContain("APPOINTMENTS_ALL_WRITE");
    expect(location).toContain("state=");
  });

  it("exchanges an authorization code", async () => {
    const start = await handleRequest(req("/oauth/start"), env);
    const state = new URL(start.headers.get("location") ?? "").searchParams.get("state");
    const fetchImpl: typeof fetch = async (input, init) => {
      expect(String(input)).toBe("https://connect.squareupsandbox.com/oauth2/token");
      const body = JSON.parse(String(init?.body)) as { grant_type: string };
      expect(body.grant_type).toBe("authorization_code");
      return Response.json({
        access_token: "access",
        refresh_token: "refresh",
        expires_at: "2027-02-01T00:00:00Z",
        merchant_id: "MERCHANT1",
      });
    };
    const callback = await handleRequest(
      req(`/oauth/callback?code=abc&state=${state}`),
      env,
      fetchImpl,
    );
    expect(callback.status).toBe(200);
    expect(await callback.text()).toContain("Square connected");
  });

  it("rejects a webhook with a bad signature and accepts a valid one", async () => {
    const body = JSON.stringify({
      type: "invoice.payment_made",
      merchant_id: "MERCHANT1",
      data: { object: { invoice: { id: "inv_1", status: "PAID" } } },
    });
    const bad = await handleRequest(
      req("/webhooks", {
        method: "POST",
        headers: { "x-square-hmacsha256-signature": "nope" },
        body,
      }),
      env,
    );
    expect(bad.status).toBe(401);

    const signature = await hmacSha256Base64("sig-key", `${env.SQUARE_WEBHOOK_URL}${body}`);
    const good = await handleRequest(
      req("/webhooks", {
        method: "POST",
        headers: { "x-square-hmacsha256-signature": signature },
        body,
      }),
      env,
    );
    expect(good.status).toBe(200);
  });

  it("builds appointment and deposit invoice payloads from a confirmed booking", () => {
    const booking = getBooking("bk_cater_01");
    expect(booking).toBeTruthy();
    const appointment = bookingPayload(booking!, "LOC", "CUST", "TM", "SVC", 1);
    expect((appointment.booking as { location_id: string }).location_id).toBe("LOC");
    const segment = (appointment.booking as { appointment_segments: Array<object> })
      .appointment_segments[0];
    // Buyer-level booking: no seller-only fields, so it works on the Free plan.
    expect(segment).not.toHaveProperty("duration_minutes");
    const invoice = invoicePayload(booking!, "ORDER", "CUST");
    const requests = (invoice.invoice as { payment_requests: Array<{ request_type: string }> })
      .payment_requests;
    expect(requests[0]?.request_type).toBe("DEPOSIT");
    expect(requests[1]?.request_type).toBe("BALANCE");
  });

  it("refreshes a stale token and syncs a booking, order, and deposit invoice", async () => {
    const store = new MemoryStore();
    await saveTokenRecord(
      store,
      "square",
      "MERCHANT1",
      {
        access_token: "stale",
        refresh_token: "refresh",
        expires_at: Date.now() + 60_000,
        extra: { merchant_id: "MERCHANT1" },
      },
      env.TOKEN_ENCRYPTION_KEY ?? "",
      encryptSecret,
    );
    const fetchImpl: typeof fetch = async (input, init) => {
      const url = String(input);
      if (url.endsWith("/oauth2/token")) {
        const body = JSON.parse(String(init?.body)) as { grant_type: string };
        expect(body.grant_type).toBe("refresh_token");
        return Response.json({
          access_token: "fresh",
          refresh_token: "refresh",
          expires_at: "2027-03-01T00:00:00Z",
          merchant_id: "MERCHANT1",
        });
      }
      if (url.endsWith("/v2/customers/search")) {
        return Response.json({});
      }
      if (url.endsWith("/v2/customers")) {
        return Response.json({ customer: { id: "CUST1" } });
      }
      if (url.endsWith("/v2/bookings")) {
        return Response.json({ booking: { id: "BK1" } });
      }
      if (url.endsWith("/v2/orders")) {
        return Response.json({ order: { id: "ORD1" } });
      }
      if (url.endsWith("/v2/invoices")) {
        const body = JSON.parse(String(init?.body)) as {
          invoice: { payment_requests: Array<{ request_type: string }> };
        };
        expect(body.invoice.payment_requests[0]?.request_type).toBe("DEPOSIT");
        return Response.json({ invoice: { id: "INV1" } });
      }
      return new Response(`not mocked ${url}`, { status: 500 });
    };
    const response = await handleRequest(
      req("/sync/booking", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          merchant_id: "MERCHANT1",
          booking_id: "bk_salon_01",
          location_id: "LOC1",
          team_member_id: "TM1",
          service_variation_id: "SVC1",
          service_variation_version: 1,
        }),
      }),
      { ...env, TOKENS: store },
      fetchImpl,
    );
    expect(response.status).toBe(200);
    const payload = (await response.json()) as { invoice_id: string; square_booking_id: string };
    expect(payload.square_booking_id).toBe("BK1");
    expect(payload.invoice_id).toBe("INV1");
  });

  it("reuses the existing customer and passes Square's error through when a booking is refused", async () => {
    const store = new MemoryStore();
    await saveTokenRecord(
      store,
      "square",
      "MERCHANT1",
      {
        access_token: "live",
        refresh_token: "refresh",
        expires_at: Date.now() + 30 * 86_400_000,
        extra: { merchant_id: "MERCHANT1" },
      },
      env.TOKEN_ENCRYPTION_KEY ?? "",
      encryptSecret,
    );
    const fetchImpl: typeof fetch = async (input) => {
      const url = String(input);
      if (url.endsWith("/v2/customers/search")) {
        return Response.json({ customers: [{ id: "CUST_EXISTING" }] });
      }
      if (url.endsWith("/v2/customers")) {
        throw new Error("an existing customer must be reused, not created again");
      }
      if (url.endsWith("/v2/bookings")) {
        return Response.json(
          {
            errors: [
              {
                category: "AUTHENTICATION_ERROR",
                code: "FORBIDDEN",
                detail: "Merchant subscription does not support write operations.",
              },
            ],
          },
          { status: 403 },
        );
      }
      return new Response(`not mocked ${url}`, { status: 500 });
    };
    const response = await handleRequest(
      req("/sync/booking", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          merchant_id: "MERCHANT1",
          booking_id: "bk_salon_01",
          location_id: "LOC1",
          team_member_id: "TM1",
          service_variation_id: "SVC1",
          service_variation_version: 1,
        }),
      }),
      { ...env, TOKENS: store },
      fetchImpl,
    );
    const payload = (await response.json()) as { error: string };
    expect(payload.error).toContain("HTTP 403");
    expect(payload.error).toContain(
      "FORBIDDEN: Merchant subscription does not support write operations.",
    );
  });

  it("revokes the access token on disconnect", async () => {
    const store = new MemoryStore();
    await saveTokenRecord(
      store,
      "square",
      "MERCHANT1",
      {
        access_token: "access",
        refresh_token: "refresh",
        expires_at: Date.now() + 30 * 24 * 60 * 60 * 1000,
        extra: { merchant_id: "MERCHANT1" },
      },
      env.TOKEN_ENCRYPTION_KEY ?? "",
      encryptSecret,
    );
    const fetchImpl: typeof fetch = async (input, init) => {
      expect(String(input)).toBe("https://connect.squareupsandbox.com/oauth2/revoke");
      const body = JSON.parse(String(init?.body)) as { access_token: string };
      expect(body.access_token).toBe("access");
      return Response.json({ success: true });
    };
    const response = await handleRequest(
      req("/disconnect?merchantId=MERCHANT1"),
      { ...env, TOKENS: store },
      fetchImpl,
    );
    expect(response.status).toBe(200);
    expect(await response.text()).toContain("Disconnected from Square");
  });
});
