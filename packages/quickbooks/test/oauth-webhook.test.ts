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
import { invoicePayload } from "../src/qbo.ts";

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
  return new Request(`https://carver-quickbooks.example.workers.dev${path}`, init);
}

describe("quickbooks oauth and webhooks", () => {
  it("starts OAuth with the accounting scope and a state value", async () => {
    const response = await handleRequest(req("/oauth/start"), env);
    expect(response.status).toBe(302);
    const location = response.headers.get("location") ?? "";
    expect(location).toContain("https://appcenter.intuit.com/connect/oauth2");
    expect(location).toContain("com.intuit.quickbooks.accounting");
    expect(location).toContain("state=");
  });

  it("exchanges an authorization code and stores tokens", async () => {
    const isolated = { ...env, TOKENS: new MemoryStore() };
    const start = await handleRequest(req("/oauth/start"), isolated);
    const state = new URL(start.headers.get("location") ?? "").searchParams.get("state");
    const fetchImpl: typeof fetch = async (input) => {
      expect(String(input)).toBe("https://oauth.platform.intuit.com/oauth2/v1/tokens/bearer");
      return new Response(
        JSON.stringify({
          access_token: "access",
          refresh_token: "refresh",
          expires_in: 3600,
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    };
    const callback = await handleRequest(
      req(`/oauth/callback?code=abc&state=${state}&realmId=12345`),
      isolated,
      fetchImpl,
    );
    expect(callback.status).toBe(302);
    expect(callback.headers.get("location")).toBe("/launch?connected=1");
  });

  it("rejects a webhook with a bad intuit-signature and accepts a valid one", async () => {
    const body = JSON.stringify({
      eventNotifications: [
        {
          realmId: "12345",
          dataChangeEvent: { entities: [{ name: "Payment", id: "99", operation: "Create" }] },
        },
      ],
    });
    const bad = await handleRequest(
      req("/webhooks", {
        method: "POST",
        headers: { "intuit-signature": "nope", "content-type": "application/json" },
        body,
      }),
      env,
    );
    expect(bad.status).toBe(401);

    const store = new MemoryStore();
    await saveTokenRecord(
      store,
      "qbo",
      "12345",
      {
        access_token: "access",
        refresh_token: "refresh",
        expires_at: Date.now() + 3600_000,
      },
      env.TOKEN_ENCRYPTION_KEY ?? "",
      encryptSecret,
    );
    const signature = await hmacSha256Base64("verifier-token", body);
    const fetchImpl: typeof fetch = async (input) => {
      const url = String(input);
      if (url.includes("/payment/99")) {
        return Response.json({
          Payment: { Line: [{ LinkedTxn: [{ TxnId: "55", TxnType: "Invoice" }] }] },
        });
      }
      if (url.includes("/invoice/55")) {
        return Response.json({ Invoice: { Balance: 0, TotalAmt: 180 } });
      }
      return new Response("not mocked", { status: 500 });
    };
    const goodEnv = { ...env, TOKENS: store };
    const good = await handleRequest(
      req("/webhooks", {
        method: "POST",
        headers: { "intuit-signature": signature, "content-type": "application/json" },
        body,
      }),
      goodEnv,
      fetchImpl,
    );
    expect(good.status).toBe(200);
    const payload = (await good.json()) as { updates: Array<{ payment_status: string }> };
    expect(payload.updates[0]?.payment_status).toBe("paid");
  });

  it("builds an invoice that records deposit and balance notes", () => {
    const booking = getBooking("bk_salon_01");
    expect(booking).toBeTruthy();
    const invoice = invoicePayload(booking!, "12");
    expect(String(invoice.PrivateNote)).toContain("Deposit");
    expect(String(invoice.PrivateNote)).toContain("Balance");
    expect(String((invoice.CustomerMemo as { value: string }).value)).toContain("Balance");
    expect(invoice.DueDate).toBe("2027-02-11");
  });

  it("shows Connect to QuickBooks on the launch page and a disconnect page", async () => {
    const isolated = { ...env, TOKENS: new MemoryStore() };
    const launch = await handleRequest(req("/launch"), isolated);
    expect(await launch.text()).toContain("Connect to QuickBooks");
    const disconnect = await handleRequest(req("/disconnect?realmId=12345"), isolated);
    expect(await disconnect.text()).toContain("Disconnected from QuickBooks");
  });

  it("refreshes an expired access token before creating a customer and invoice", async () => {
    const store = new MemoryStore();
    await saveTokenRecord(
      store,
      "qbo",
      "12345",
      {
        access_token: "expired",
        refresh_token: "refresh",
        expires_at: Date.now() - 1000,
      },
      env.TOKEN_ENCRYPTION_KEY ?? "",
      encryptSecret,
    );
    const calls: string[] = [];
    const fetchImpl: typeof fetch = async (input, init) => {
      const url = String(input);
      calls.push(url);
      if (url.includes("/tokens/bearer")) {
        const body = String(init?.body);
        expect(body).toContain("grant_type=refresh_token");
        return Response.json({
          access_token: "fresh",
          refresh_token: "refresh-2",
          expires_in: 3600,
        });
      }
      if (url.includes("/customer")) {
        expect((init?.headers as Record<string, string>).authorization).toBe("Bearer fresh");
        return Response.json({ Customer: { Id: "12" } });
      }
      if (url.includes("/invoice")) {
        return Response.json({ Invoice: { Id: "55" } });
      }
      return new Response("not mocked", { status: 500 });
    };
    const response = await handleRequest(
      req("/sync/booking", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ realm_id: "12345", booking_id: "bk_salon_01" }),
      }),
      { ...env, TOKENS: store },
      fetchImpl,
    );
    expect(response.status).toBe(200);
    const payload = (await response.json()) as { customer_id: string; invoice_id: string };
    expect(payload.customer_id).toBe("12");
    expect(payload.invoice_id).toBe("55");
    expect(calls.some((url) => url.includes("sandbox-quickbooks.api.intuit.com"))).toBe(true);
  });

  it("revokes the refresh token when the disconnect URL is opened", async () => {
    const store = new MemoryStore();
    await saveTokenRecord(
      store,
      "qbo",
      "12345",
      {
        access_token: "access",
        refresh_token: "refresh",
        expires_at: Date.now() + 3600_000,
      },
      env.TOKEN_ENCRYPTION_KEY ?? "",
      encryptSecret,
    );
    const fetchImpl: typeof fetch = async (input, init) => {
      expect(String(input)).toBe("https://developer.api.intuit.com/v2/oauth2/tokens/revoke");
      expect(String(init?.body)).toContain("refresh");
      return new Response(null, { status: 200 });
    };
    const response = await handleRequest(
      req("/disconnect?realmId=12345"),
      { ...env, TOKENS: store },
      fetchImpl,
    );
    expect(response.status).toBe(200);
    expect(await response.text()).toContain("Disconnected from QuickBooks");
  });

  it("rejects a sync request when SYNC_SECRET is set and the bearer token is missing", async () => {
    const response = await handleRequest(
      req("/sync/booking", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ realm_id: "12345", booking_id: "bk_salon_01" }),
      }),
      { ...env, SYNC_SECRET: "sync-secret" },
    );
    expect(response.status).toBe(401);
  });
});
