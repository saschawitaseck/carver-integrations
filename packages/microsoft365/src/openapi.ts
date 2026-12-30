export function openApiDocument(baseUrl: string): Record<string, unknown> {
  return {
    openapi: "3.0.3",
    info: {
      title: "Carver for Microsoft 365 Copilot",
      version: "0.1.0",
      description:
        "Lets a local business owner ask about inquiries, open dates, bookings, and follow-ups. Sample data is fictional.",
    },
    servers: [{ url: baseUrl }],
    paths: {
      "/api/businesses": {
        get: {
          operationId: "listBusinesses",
          summary: "List sample local businesses",
          parameters: [
            {
              name: "kind",
              in: "query",
              schema: { type: "string" },
              description: "Optional business type such as salon, trades, or caterer.",
            },
          ],
          responses: { "200": { description: "Business list" } },
        },
      },
      "/api/inquiries": {
        get: {
          operationId: "listInquiries",
          summary: "List customer inquiries",
          parameters: [
            {
              name: "business_id",
              in: "query",
              schema: { type: "string" },
            },
          ],
          responses: { "200": { description: "Inquiry list" } },
        },
      },
      "/api/open-dates": {
        get: {
          operationId: "searchOpenDates",
          summary: "Search open dates",
          parameters: [
            { name: "business_id", in: "query", schema: { type: "string" } },
            { name: "from", in: "query", schema: { type: "string" } },
            { name: "to", in: "query", schema: { type: "string" } },
          ],
          responses: { "200": { description: "Open dates" } },
        },
      },
      "/api/bookings": {
        get: {
          operationId: "listBookings",
          summary: "List bookings",
          parameters: [
            { name: "business_id", in: "query", schema: { type: "string" } },
            { name: "status", in: "query", schema: { type: "string" } },
          ],
          responses: { "200": { description: "Booking list" } },
        },
      },
      "/api/follow-ups": {
        get: {
          operationId: "listFollowUps",
          summary: "List follow-ups waiting for the owner",
          parameters: [{ name: "business_id", in: "query", schema: { type: "string" } }],
          responses: { "200": { description: "Follow-up list" } },
        },
      },
      "/api/draft-reply": {
        post: {
          operationId: "draftReply",
          summary: "Draft a reply for the owner to approve",
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["inquiry_id"],
                  properties: { inquiry_id: { type: "string" } },
                },
              },
            },
          },
          responses: { "200": { description: "Draft reply" } },
        },
      },
    },
  };
}
