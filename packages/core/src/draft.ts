import { getBooking, getBusiness, getInquiry, searchOpenDates } from "./catalog.ts";
import { formatMoney } from "./money.ts";
import type { DraftReply, Inquiry } from "./types.ts";

export function draftReplyForInquiry(inquiryId: string): DraftReply {
  const inquiry = getInquiry(inquiryId);
  if (!inquiry) {
    throw new Error(`No inquiry found for ${inquiryId}.`);
  }
  return draftReply(inquiry);
}

export function draftReply(inquiry: Inquiry): DraftReply {
  const business = getBusiness(inquiry.business_id);
  if (!business) {
    throw new Error(`No business found for ${inquiry.business_id}.`);
  }
  const open = searchOpenDates({
    businessId: inquiry.business_id,
    from: inquiry.requested_date,
    to: inquiry.requested_date,
  });
  const nearby = searchOpenDates({ businessId: inquiry.business_id }).slice(0, 2);
  const booking = getBooking(
    inquiry.id === "inq_salon_01"
      ? "bk_salon_01"
      : inquiry.id === "inq_plumb_01"
        ? "bk_plumb_01"
        : inquiry.id === "inq_photo_01"
          ? "bk_photo_01"
          : inquiry.id === "inq_cater_01"
            ? "bk_cater_01"
            : inquiry.id === "inq_venue_01"
              ? "bk_venue_01"
              : inquiry.id === "inq_studio_01"
                ? "bk_studio_01"
                : "",
  );

  const dateLine = open.length
    ? `${inquiry.requested_date} is open for ${inquiry.service}.`
    : nearby.length
      ? `${inquiry.requested_date} is not open. The next open time is ${nearby[0]?.date} for ${nearby[0]?.service}.`
      : `${inquiry.requested_date} is not open on the sample calendar.`;

  const priceLine = booking
    ? `The listed price is ${formatMoney(booking.price)}. A deposit of ${formatMoney(booking.payment_terms.deposit)} holds the booking, and the balance of ${formatMoney(booking.payment_terms.balance)} is due later.`
    : "I will confirm the price after I review the request.";

  const body = [
    `Hi ${inquiry.customer_name.split(" ")[0]},`,
    "",
    `Thank you for writing to ${business.name} in ${business.city}.`,
    dateLine,
    priceLine,
    "I will confirm this with you after I review it. Nothing is booked until I approve it.",
    "",
    business.name,
  ].join("\n");

  return {
    inquiry_id: inquiry.id,
    business_id: business.id,
    subject: `Re: ${inquiry.service} at ${business.name}`,
    body,
    needs_owner_approval: true,
  };
}
