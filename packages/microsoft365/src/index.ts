import {
  draftReplyForInquiry,
  html,
  json,
  listBookings,
  listBusinesses,
  listFollowUps,
  listInquiries,
  methodNotAllowed,
  notFound,
  page,
  privacyPage,
  searchOpenDates,
  supportPage,
  termsPage,
} from "@carver/core";
import type { Env } from "./env.ts";
import { handleMcp } from "./mcp.ts";
import { openApiDocument } from "./openapi.ts";

function query(url: URL, key: string): string | undefined {
  return url.searchParams.get(key) ?? undefined;
}

export async function handleRequest(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);
  const baseUrl = env.PUBLIC_BASE_URL || url.origin;

  if (url.pathname === "/health") {
    return json({ ok: true, service: "carver-microsoft365" });
  }
  if (url.pathname === "/" || url.pathname === "/launch") {
    return html(
      page(
        "Carver for Microsoft 365 Copilot",
        `<h1>Carver for Microsoft 365 Copilot</h1>
         <p>Ask Copilot about inquiries, open dates, bookings, and follow-ups. Drafts wait for the owner to approve them.</p>
         <div class="card">
           <p>Sample businesses include a salon in Portland, a plumber in Toronto, a photographer and a hall in Austin, a caterer in Melbourne, a studio in Osaka, a repair shop in Lyon, and an alterations shop in Vancouver.</p>
         </div>
         <p><a href="https://meetcarver.com">meetcarver.com</a></p>`,
      ),
    );
  }
  if (url.pathname === "/privacy") {
    return html(privacyPage("Carver for Microsoft 365 Copilot"));
  }
  if (url.pathname === "/terms") {
    return html(termsPage("Carver for Microsoft 365 Copilot"));
  }
  if (url.pathname === "/support") {
    return html(supportPage("Carver for Microsoft 365 Copilot"));
  }
  if (url.pathname === "/openapi.json") {
    return json(openApiDocument(baseUrl));
  }
  if (url.pathname === "/mcp") {
    return handleMcp(request);
  }
  if (url.pathname === "/api/businesses" && request.method === "GET") {
    return json({ businesses: listBusinesses(query(url, "kind")) });
  }
  if (url.pathname === "/api/inquiries" && request.method === "GET") {
    return json({ inquiries: listInquiries(query(url, "business_id")) });
  }
  if (url.pathname === "/api/open-dates" && request.method === "GET") {
    return json({
      open_dates: searchOpenDates({
        businessId: query(url, "business_id"),
        from: query(url, "from"),
        to: query(url, "to"),
      }),
    });
  }
  if (url.pathname === "/api/bookings" && request.method === "GET") {
    return json({ bookings: listBookings(query(url, "business_id"), query(url, "status")) });
  }
  if (url.pathname === "/api/follow-ups" && request.method === "GET") {
    return json({ follow_ups: listFollowUps(query(url, "business_id")) });
  }
  if (url.pathname === "/api/draft-reply") {
    if (request.method !== "POST") {
      return methodNotAllowed();
    }
    const body = (await request.json()) as { inquiry_id?: string };
    if (!body.inquiry_id) {
      return json({ error: "inquiry_id is required." }, 400);
    }
    try {
      return json(draftReplyForInquiry(body.inquiry_id));
    } catch (error) {
      return json(
        { error: error instanceof Error ? error.message : "Could not draft a reply." },
        404,
      );
    }
  }
  return notFound();
}

export default {
  fetch(request: Request, env: Env): Promise<Response> {
    return handleRequest(request, env);
  },
};
