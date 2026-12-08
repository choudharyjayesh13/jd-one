import { Wallet } from "lucide-react";
import { defineEntity } from "@/core/schema/types";
import { todayISO } from "@/core/format";
import { EXPENSE_CATEGORIES } from "@/modules/expenses/entity";
import { PettyCashSummary } from "./PettyCashSummary";
import { BulkCashOutHint } from "./BulkCashOut";
import { PETTY_LIMIT } from "./limit";

export const PETTY_KINDS = ["Cash in", "Cash out"] as const;
export const PETTY_MODES = ["Cash", "UPI", "Card", "Bank transfer", "Cheque"] as const;
const WRITE_ROLES = ["owner", "manager", "staff", "accounts"] as const;

/**
 * Petty cash ledger per property: cash handed to the front desk (Cash in) and
 * small spends (Cash out). Balance = Σ in − Σ out, shown above the list. Bulk cash out also
 * records how each bill was paid (Cash, UPI, Card, Bank transfer, Cheque).
 * Bigger vendor bills belong under Expenses.
 */
export const pettyCash = defineEntity({
  name: "petty-cash",
  label: "Petty cash",
  labelSingular: "Petty cash entry",
  icon: Wallet,
  table: "petty_cash",
  teams: ["property", "accounts"],
  unitField: "business_unit_id",
  titleField: "purpose",
  searchFields: ["purpose", "category", "paid_to"],
  defaultSort: { field: "date", dir: "desc" },
  secondarySort: { field: "created_at", dir: "desc" },
  permissions: { create: [...WRITE_ROLES], update: ["owner", "manager", "accounts"], delete: ["owner"] },
  listExtra: PettyCashSummary,
  listExtraOnly: true,
  hooks: {
    beforeSave(values) {
      if (values.kind !== "Cash in" && Number(values.amount) > PETTY_LIMIT)
        throw new Error(`Petty cash is for spends up to ₹${PETTY_LIMIT.toLocaleString("en-IN")}. Make a voucher for this one (Accounts → Vouchers).`);
      // Petty cash comes in only from the admin team.
      if (values.kind === "Cash in") return { ...values, category: "From admin team", payment_mode: values.payment_mode || "Bank transfer" };
      return { ...values, payment_mode: "Cash" };
    },
  },
  formExtra: BulkCashOutHint,
  fields: [
    { name: "date", label: "Date", type: "date", required: true, default: todayISO },
    { name: "business_unit_id", label: "Property", type: "relation", entity: "business-units", required: true },
    { name: "kind", label: "Type", type: "select", options: PETTY_KINDS, required: true, default: "Cash out", help: "Cash in = petty cash given by the admin team. Guest payments never go here – they are in Payments." },
    { name: "amount", label: "Amount", type: "money", required: true, min: 1, help: "Spends up to ₹2,000 only – anything bigger is a voucher." },
    { name: "voucher_id", label: "From voucher", type: "relation", entity: "vouchers", readOnly: true, showIf: (v) => !!v.voucher_id, help: "A voucher paid from petty cash – change the voucher, not this entry." },
    // Cash in: how the admin team sent it (Bank transfer / Cash / UPI…). Cash out: set per bill in Bulk cash out.
    { name: "payment_mode", label: "Received by", type: "select", options: PETTY_MODES, default: "Bank transfer", showIf: (v) => v.kind === "Cash in" },
    { name: "purpose", label: "Purpose", type: "text", required: true, placeholder: "Milk, auto fare, gas refill…" },
    // Cash in is always "From admin team" (set on save); the category is only asked for spends.
    { name: "category", label: "Category", type: "select", options: [...EXPENSE_CATEGORIES], required: true, default: "Kitchen & food", showIf: (v) => v.kind !== "Cash in" },
    { name: "paid_to", label: "Paid to / received from", type: "text" },
    { name: "handled_by", label: "Handled by", type: "relation", entity: "staff", defaultToMe: true },
    { name: "photos", label: "Bill photos", type: "files", maxFiles: 8, photosOnly: true, help: "Up to 8 photos – bill, items, receipt. Can be added later without approval." },
    // Older entries had a single photo; it still shows there.
    { name: "receipt", label: "Receipt photo (earlier)", type: "file", showIf: (v) => !!v.receipt },
    { name: "notes", label: "Notes", type: "textarea" },
    { name: "payment_id", label: "Payment", type: "relation", entity: "payments", readOnly: true, hidden: true },
  ],
  listColumns: ["date", "kind", "amount", "payment_mode", "purpose", "category", "handled_by", "business_unit_id"],
});
