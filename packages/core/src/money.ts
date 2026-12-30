import type { Money, PaymentTerms } from "./types.ts";

const MINOR_UNITS: Record<string, number> = {
  JPY: 0,
  KRW: 0,
};

export function minorUnitDigits(currency: string): number {
  return MINOR_UNITS[currency.toUpperCase()] ?? 2;
}

export function money(amountMinor: number, currency: string): Money {
  if (!Number.isInteger(amountMinor) || amountMinor < 0) {
    throw new Error("Amount must be a non-negative integer in the currency minor unit.");
  }
  return { amount_minor: amountMinor, currency: currency.toUpperCase() };
}

export function formatMoney(value: Money): string {
  const digits = minorUnitDigits(value.currency);
  const major = value.amount_minor / 10 ** digits;
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: value.currency,
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(major);
}

export function splitDeposit(
  price: Money,
  depositPercent: number,
): { deposit: Money; balance: Money } {
  if (!Number.isFinite(depositPercent) || depositPercent < 0 || depositPercent > 100) {
    throw new Error("Deposit percent must be between 0 and 100.");
  }
  const depositMinor = Math.round((price.amount_minor * depositPercent) / 100);
  return {
    deposit: money(depositMinor, price.currency),
    balance: money(price.amount_minor - depositMinor, price.currency),
  };
}

export function paymentTerms(
  price: Money,
  depositPercent: number,
  balanceDueDaysBeforeService: number,
  notes: string,
): PaymentTerms {
  const split = splitDeposit(price, depositPercent);
  return {
    deposit_percent: depositPercent,
    deposit: split.deposit,
    balance: split.balance,
    balance_due_days_before_service: balanceDueDaysBeforeService,
    notes,
  };
}

export function majorAmount(value: Money): number {
  const digits = minorUnitDigits(value.currency);
  return value.amount_minor / 10 ** digits;
}
