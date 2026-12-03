import { newHref } from "@/core/routes";

/**
 * Petty cash is for spends up to ₹2,000 (Jayesh 3 Dec 2026). Anything bigger – cash or online – is a
 * voucher (PV) paid from the Chairman's main account. The database enforces it (jdone.petty_cash_limit).
 */
export const PETTY_LIMIT = 2000;

const VOUCHER_MODE: Record<string, string> = { Cash: "Cash", UPI: "UPI", Card: "Card", "Bank transfer": "Bank", Cheque: "Bank" };

/** A new Payment Voucher filled from a petty-cash spend that is over the limit. */
export function voucherFor(spend: { date?: unknown; business_unit_id?: unknown; amount?: unknown; purpose?: unknown; paid_to?: unknown; payment_mode?: unknown }): string {
  return newHref("vouchers", {
    vtype: "PV",
    date: spend.date || undefined,
    business_unit_id: spend.business_unit_id || undefined,
    amount: spend.amount || undefined,
    party: spend.paid_to || undefined,
    against: spend.purpose || undefined,
    mode: VOUCHER_MODE[String(spend.payment_mode ?? "Cash")] ?? "Cash",
    notes: "Paid from the Chairman's main account (over the ₹2,000 petty cash limit)",
  });
}
