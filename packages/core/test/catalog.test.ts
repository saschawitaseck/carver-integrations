import { describe, expect, it } from "vitest";
import {
  confirmedBookings,
  draftReplyForInquiry,
  formatMoney,
  listBusinesses,
  listFollowUps,
  listInquiries,
  money,
  paymentTerms,
  SAMPLE_BUSINESSES,
  searchOpenDates,
  splitDeposit,
} from "../src/index.ts";

describe("sample catalog", () => {
  it("covers a mix of local business types", () => {
    const kinds = new Set(SAMPLE_BUSINESSES.map((business) => business.kind));
    expect(kinds.has("salon")).toBe(true);
    expect(kinds.has("trades")).toBe(true);
    expect(kinds.has("photographer")).toBe(true);
    expect(kinds.has("caterer")).toBe(true);
    expect(kinds.has("venue")).toBe(true);
    expect(SAMPLE_BUSINESSES.length).toBeGreaterThanOrEqual(6);
  });

  it("uses fictional businesses in the sample cities", () => {
    const cities = new Set(SAMPLE_BUSINESSES.map((business) => business.city));
    expect(cities.has("Portland")).toBe(true);
    expect(cities.has("Toronto")).toBe(true);
    expect(cities.has("Austin")).toBe(true);
    expect(cities.has("Melbourne")).toBe(true);
    for (const business of SAMPLE_BUSINESSES) {
      expect(business.email.endsWith(".example")).toBe(true);
    }
  });

  it("filters businesses, inquiries, dates, and follow-ups", () => {
    expect(listBusinesses("salon")).toHaveLength(1);
    expect(listInquiries("harbor-pine-salon")[0]?.customer_name).toBe("Priya Shah");
    expect(searchOpenDates({ businessId: "lantern-hall" })).toHaveLength(1);
    expect(listFollowUps("bloom-studio")).toHaveLength(1);
    expect(confirmedBookings().every((booking) => booking.status === "confirmed")).toBe(true);
  });
});

describe("money and drafts", () => {
  it("splits a deposit and formats yen without decimals", () => {
    const price = money(48000, "JPY");
    const split = splitDeposit(price, 50);
    expect(split.deposit.amount_minor).toBe(24000);
    expect(formatMoney(price)).toContain("48,000");
    const terms = paymentTerms(money(18000, "USD"), 30, 1, "Deposit holds the chair.");
    expect(terms.deposit.amount_minor).toBe(5400);
    expect(terms.balance.amount_minor).toBe(12600);
  });

  it("drafts a reply that waits for owner approval", () => {
    const draft = draftReplyForInquiry("inq_salon_01");
    expect(draft.needs_owner_approval).toBe(true);
    expect(draft.body).toContain("Harbor and Pine Salon");
    expect(draft.body).toContain("Nothing is booked until I approve it.");
  });
});
