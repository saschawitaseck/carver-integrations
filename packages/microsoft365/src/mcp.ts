import {
  draftReplyForInquiry,
  json,
  listBookings,
  listBusinesses,
  listFollowUps,
  listInquiries,
  searchOpenDates,
} from "@carver/core";

const TOOLS = [
  {
    name: "list_businesses",
    description: "List sample local businesses that use Carver.",
    inputSchema: {
      type: "object",
      properties: { kind: { type: "string", description: "Optional business type." } },
    },
    annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
  },
  {
    name: "list_inquiries",
    description: "List customer inquiries for a local business.",
    inputSchema: {
      type: "object",
      properties: { business_id: { type: "string" } },
    },
    annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
  },
  {
    name: "search_open_dates",
    description: "Search open dates for a business.",
    inputSchema: {
      type: "object",
      properties: {
        business_id: { type: "string" },
        from: { type: "string" },
        to: { type: "string" },
      },
    },
    annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
  },
  {
    name: "list_bookings",
    description: "List bookings and payment status.",
    inputSchema: {
      type: "object",
      properties: {
        business_id: { type: "string" },
        status: { type: "string" },
      },
    },
    annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
  },
  {
    name: "list_follow_ups",
    description: "List follow-ups waiting for the owner.",
    inputSchema: {
      type: "object",
      properties: { business_id: { type: "string" } },
    },
    annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
  },
  {
    name: "draft_reply",
    description: "Draft a reply to an inquiry. The owner must approve it before anything is sent.",
    inputSchema: {
      type: "object",
      properties: { inquiry_id: { type: "string" } },
      required: ["inquiry_id"],
    },
    annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
  },
];

function toolResult(data: unknown) {
  return {
    content: [{ type: "text", text: JSON.stringify(data, null, 2) }],
    structuredContent: data,
  };
}

function callTool(name: string, args: Record<string, unknown>) {
  switch (name) {
    case "list_businesses":
      return toolResult({ businesses: listBusinesses(args.kind as string | undefined) });
    case "list_inquiries":
      return toolResult({ inquiries: listInquiries(args.business_id as string | undefined) });
    case "search_open_dates":
      return toolResult({
        open_dates: searchOpenDates({
          businessId: args.business_id as string | undefined,
          from: args.from as string | undefined,
          to: args.to as string | undefined,
        }),
      });
    case "list_bookings":
      return toolResult({
        bookings: listBookings(
          args.business_id as string | undefined,
          args.status as string | undefined,
        ),
      });
    case "list_follow_ups":
      return toolResult({ follow_ups: listFollowUps(args.business_id as string | undefined) });
    case "draft_reply":
      return toolResult(draftReplyForInquiry(String(args.inquiry_id ?? "")));
    default:
      throw new Error(`Unknown tool ${name}.`);
  }
}

export async function handleMcp(request: Request): Promise<Response> {
  if (request.method === "GET") {
    return json({ error: "Use POST for Streamable HTTP." }, 405);
  }
  if (request.method !== "POST") {
    return json({ error: "Method not allowed." }, 405);
  }

  const payload = (await request.json()) as {
    jsonrpc?: string;
    id?: string | number | null;
    method?: string;
    params?: Record<string, unknown>;
  };

  if (payload.method === "notifications/initialized") {
    return new Response(null, { status: 202 });
  }

  if (payload.method === "initialize") {
    return json({
      jsonrpc: "2.0",
      id: payload.id ?? null,
      result: {
        protocolVersion: "2025-11-25",
        capabilities: { tools: {} },
        serverInfo: { name: "carver-microsoft365", version: "0.1.0" },
      },
    });
  }

  if (payload.method === "tools/list") {
    return json({
      jsonrpc: "2.0",
      id: payload.id ?? null,
      result: { tools: TOOLS },
    });
  }

  if (payload.method === "tools/call") {
    const params = payload.params ?? {};
    const name = String(params.name ?? "");
    const args = (params.arguments ?? {}) as Record<string, unknown>;
    try {
      return json({
        jsonrpc: "2.0",
        id: payload.id ?? null,
        result: callTool(name, args),
      });
    } catch (error) {
      return json({
        jsonrpc: "2.0",
        id: payload.id ?? null,
        error: { code: -32000, message: error instanceof Error ? error.message : "Tool failed." },
      });
    }
  }

  return json({
    jsonrpc: "2.0",
    id: payload.id ?? null,
    error: { code: -32601, message: "Method not found." },
  });
}

export { TOOLS };
