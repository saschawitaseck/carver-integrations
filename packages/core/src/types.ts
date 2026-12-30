export type BusinessKind =
  | "salon"
  | "trades"
  | "studio"
  | "photographer"
  | "caterer"
  | "venue"
  | "auto_repair"
  | "alterations";

export type InquiryStatus = "new" | "drafted" | "awaiting_owner" | "replied" | "closed";

export type BookingStatus =
  | "held"
  | "pending_owner_approval"
  | "confirmed"
  | "cancelled"
  | "completed";

export type HoldStatus = "active" | "expired" | "cancelled" | "converted";

export type PaymentKind = "deposit" | "balance";

export type PaymentStatus = "unpaid" | "partial" | "paid" | "refunded";

export interface Money {
  amount_minor: number;
  currency: string;
}

export interface PaymentTerms {
  deposit_percent: number;
  deposit: Money;
  balance: Money;
  balance_due_days_before_service: number;
  notes: string;
}

export interface Business {
  id: string;
  name: string;
  kind: BusinessKind;
  city: string;
  region: string;
  country: string;
  timezone: string;
  currency: string;
  email: string;
  website: string;
  services: string[];
}

export interface Inquiry {
  id: string;
  business_id: string;
  customer_name: string;
  customer_email: string;
  customer_phone?: string;
  service: string;
  requested_date: string;
  message: string;
  status: InquiryStatus;
  received_at: string;
}

export interface Hold {
  id: string;
  business_id: string;
  inquiry_id?: string;
  date: string;
  starts_at: string;
  ends_at: string;
  expires_at: string;
  status: HoldStatus;
}

export interface Booking {
  id: string;
  business_id: string;
  inquiry_id?: string;
  hold_id?: string;
  customer_name: string;
  customer_email: string;
  customer_phone?: string;
  service: string;
  starts_at: string;
  ends_at: string;
  status: BookingStatus;
  price: Money;
  payment_terms: PaymentTerms;
  payment_status: PaymentStatus;
  confirmed_at?: string;
}

export interface FollowUp {
  id: string;
  business_id: string;
  inquiry_id: string;
  due_at: string;
  reason: string;
  draft: string;
}

export interface OpenDate {
  business_id: string;
  date: string;
  starts_at: string;
  ends_at: string;
  service: string;
}

export interface DraftReply {
  inquiry_id: string;
  business_id: string;
  subject: string;
  body: string;
  needs_owner_approval: true;
}
