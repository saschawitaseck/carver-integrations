import {
  SAMPLE_BOOKINGS,
  SAMPLE_BUSINESSES,
  SAMPLE_FOLLOW_UPS,
  SAMPLE_HOLDS,
  SAMPLE_INQUIRIES,
  SAMPLE_OPEN_DATES,
} from "./sample.ts";
import type { Booking, Business, FollowUp, Hold, Inquiry, OpenDate } from "./types.ts";

export function listBusinesses(kind?: string): Business[] {
  if (!kind) {
    return [...SAMPLE_BUSINESSES];
  }
  return SAMPLE_BUSINESSES.filter((business) => business.kind === kind);
}

export function getBusiness(id: string): Business | undefined {
  return SAMPLE_BUSINESSES.find((business) => business.id === id);
}

export function listInquiries(businessId?: string): Inquiry[] {
  if (!businessId) {
    return [...SAMPLE_INQUIRIES];
  }
  return SAMPLE_INQUIRIES.filter((inquiry) => inquiry.business_id === businessId);
}

export function getInquiry(id: string): Inquiry | undefined {
  return SAMPLE_INQUIRIES.find((inquiry) => inquiry.id === id);
}

export function listHolds(businessId?: string): Hold[] {
  if (!businessId) {
    return [...SAMPLE_HOLDS];
  }
  return SAMPLE_HOLDS.filter((hold) => hold.business_id === businessId);
}

export function listBookings(businessId?: string, status?: string): Booking[] {
  return SAMPLE_BOOKINGS.filter((booking) => {
    if (businessId && booking.business_id !== businessId) {
      return false;
    }
    if (status && booking.status !== status) {
      return false;
    }
    return true;
  });
}

export function getBooking(id: string): Booking | undefined {
  return SAMPLE_BOOKINGS.find((booking) => booking.id === id);
}

export function searchOpenDates(options: {
  businessId?: string;
  from?: string;
  to?: string;
}): OpenDate[] {
  return SAMPLE_OPEN_DATES.filter((slot) => {
    if (options.businessId && slot.business_id !== options.businessId) {
      return false;
    }
    if (options.from && slot.date < options.from) {
      return false;
    }
    if (options.to && slot.date > options.to) {
      return false;
    }
    return true;
  });
}

export function listFollowUps(businessId?: string): FollowUp[] {
  if (!businessId) {
    return [...SAMPLE_FOLLOW_UPS];
  }
  return SAMPLE_FOLLOW_UPS.filter((followUp) => followUp.business_id === businessId);
}

export function confirmedBookings(): Booking[] {
  return SAMPLE_BOOKINGS.filter((booking) => booking.status === "confirmed");
}
