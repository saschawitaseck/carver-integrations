import { describe, expect, it } from "vitest";
import agent from "../appPackage/declarativeAgent.json";
import manifest from "../appPackage/manifest.json";
import type { Env } from "../src/env.ts";
import { handleRequest } from "../src/index.ts";

const env: Env = {
  PUBLIC_BASE_URL: "https://carver-microsoft365.example.workers.dev",
  WEBSITE_URL: "https://meetcarver.com",
  PRIVACY_URL: "https://meetcarver.com/privacy",
  TERMS_URL: "https://meetcarver.com/terms",
};

function request(path: string, init?: RequestInit): Request {
  return new Request(`https://carver-microsoft365.example.workers.dev${path}`, init);
}

describe("microsoft365 worker", () => {
  it("lists businesses and inquiries over the API plugin routes", async () => {
    const businesses = await handleRequest(request("/api/businesses?kind=salon"), env);
    expect(businesses.status).toBe(200);
    const businessBody = (await businesses.json()) as { businesses: Array<{ name: string }> };
    expect(businessBody.businesses[0]?.name).toBe("Harbor and Pine Salon");

    const inquiries = await handleRequest(request("/api/inquiries"), env);
    const inquiryBody = (await inquiries.json()) as { inquiries: unknown[] };
    expect(inquiryBody.inquiries.length).toBeGreaterThan(3);
  });

  it("drafts a reply that still needs owner approval", async () => {
    const response = await handleRequest(
      request("/api/draft-reply", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ inquiry_id: "inq_photo_01" }),
      }),
      env,
    );
    const draft = (await response.json()) as { needs_owner_approval: boolean; body: string };
    expect(draft.needs_owner_approval).toBe(true);
    expect(draft.body).toContain("Oak Street Photography");
  });

  it("serves OpenAPI and MCP tools for Copilot", async () => {
    const openapi = await handleRequest(request("/openapi.json"), env);
    const spec = (await openapi.json()) as { paths: Record<string, unknown> };
    expect(spec.paths["/api/follow-ups"]).toBeTruthy();

    const listed = await handleRequest(
      request("/mcp", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
      }),
      env,
    );
    const tools = (await listed.json()) as { result: { tools: Array<{ name: string }> } };
    expect(tools.result.tools.map((tool) => tool.name)).toContain("draft_reply");

    const called = await handleRequest(
      request("/mcp", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 2,
          method: "tools/call",
          params: { name: "list_follow_ups", arguments: { business_id: "northline-plumbing" } },
        }),
      }),
      env,
    );
    const result = (await called.json()) as {
      result: { structuredContent: { follow_ups: unknown[] } };
    };
    expect(result.result.structuredContent.follow_ups).toHaveLength(1);
  });

  it("ships a v1.19 Teams manifest with a declarative agent and both plugins", () => {
    expect(manifest.manifestVersion).toBe("1.19");
    expect(manifest.copilotAgents.declarativeAgents[0]?.file).toBe("declarativeAgent.json");
    expect(agent.actions.map((action) => action.file)).toEqual([
      "api-plugin.json",
      "mcp-plugin.json",
    ]);
  });
});
