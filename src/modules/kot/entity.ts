import { ChefHat, Flame, BellRing, Utensils, ReceiptIndianRupee, QrCode, PackageMinus, Printer } from "lucide-react";
import { newHref } from "@/core/routes";
import { KotListBanner } from "./KotOrder";
import { defineEntity } from "@/core/schema/types";
import { todayISO } from "@/core/format";

export const KOT_TYPES = ["Table", "Room", "Camping", "Event", "Takeaway", "Staff meal"] as const;
export const KOT_STATUSES = ["New", "Preparing", "Ready", "Served", "Billed", "Cancelled"] as const;

/**
 * KOT — Kitchen Order Ticket. Service staff write the order (one item per line),
 * the kitchen moves it New → Preparing → Ready, service marks Served, then Billed.
 * KOT numbers (KOT-1001…) are assigned by the database.
 */
export const kots = defineEntity({
  name: "kots",
  label: "KOT – Orders",
  labelSingular: "KOT",
  icon: ChefHat,
  table: "kots",
  teams: ["operations"],
  unitField: "business_unit_id",
  titleField: "kot_no",
  searchFields: ["kot_no", "table_or_room", "guest_name", "items"],
  defaultSort: { field: "created_at", dir: "desc" },
  listExtra: KotListBanner,
  fields: [
    { name: "kot_no", label: "KOT no.", type: "text", readOnly: true, help: "Given automatically when saved" },
    { name: "served_on", label: "Served on", type: "date", default: todayISO, help: "The day the food was served (an earlier day is fine)" },
    { name: "order_type", label: "Order for", type: "select", options: KOT_TYPES, required: true, default: "Table" },
    { name: "table_or_room", label: "Table / room no.", type: "text", placeholder: "T3, Earth cottage, Tent 2…" },
    { name: "guest_name", label: "Guest name", type: "text" },
    { name: "pax", label: "Guests (pax)", type: "number", min: 1 },
    { name: "items", label: "Items (one per line)", type: "textarea", required: true, placeholder: "2 x Paneer tikka\n1 x Dal makhani\n3 x Butter roti\n2 x Cold coffee" },
    { name: "lines", label: "Order lines", type: "multiselect", options: [], hidden: true },
    { name: "special_notes", label: "Kitchen notes", type: "textarea", placeholder: "Less spicy, no onion, Jain…" },
    { name: "status", label: "Status", type: "select", options: KOT_STATUSES, required: true, default: "New" },
    { name: "amount", label: "Bill amount", type: "money", min: 0 },
    { name: "taken_by", label: "Order taken by", type: "relation", entity: "staff" },
    { name: "booking_id", label: "Booking (room orders)", type: "relation", entity: "bookings" },
    { name: "business_unit_id", label: "Business unit", type: "relation", entity: "business-units", required: true },
    { name: "source", label: "Ordered from", type: "select", options: ["Staff", "Guest app"], default: "Staff", readOnly: true },
    { name: "printed_at", label: "Printed at", type: "datetime", readOnly: true },
    { name: "bill_to", label: "Billed to", type: "select", options: ["Room", "Paid"], readOnly: true },
    { name: "paid_mode", label: "Paid by", type: "text", readOnly: true },
  ],
  listColumns: ["kot_no", "served_on", "order_type", "table_or_room", "items", "status", "amount", "taken_by"],
  hooks: {
    beforeSave(values, ctx, id) {
      const out = { ...values };
      if (!id && !out.taken_by && ctx.staffId) out.taken_by = ctx.staffId;
      if (out.status === "Served" && !out.served_at) out.served_at = new Date().toISOString();
      if (!id) delete out.kot_no; // database assigns KOT-1001, KOT-1002…
      if (!id && !out.served_on) out.served_on = todayISO();
      return out;
    },
  },
  actions: [
    { id: "prep", label: "Start preparing", icon: Flame, variant: "primary", visible: (r) => r.status === "New",
      async run({ record, store, toast, refresh }) { await store.update("kots", record.id, { status: "Preparing" }); toast("Kitchen is preparing"); await refresh(); } },
    { id: "ready", label: "Ready", icon: BellRing, variant: "primary", visible: (r) => r.status === "Preparing",
      async run({ record, store, toast, refresh }) { await store.update("kots", record.id, { status: "Ready" }); toast("Order ready to serve"); await refresh(); } },
    { id: "served", label: "Served", icon: Utensils, variant: "primary", visible: (r) => r.status === "Ready",
      async run({ record, store, toast, refresh }) { await store.update("kots", record.id, { status: "Served", served_at: new Date().toISOString() }); toast("Served"); await refresh(); } },
    { id: "qr", label: "Show QR to guest", icon: QrCode, visible: (r) => r.status !== "Cancelled" && r.status !== "New",
      async run({ record }) {
        const base = process.env.NEXT_PUBLIC_BASE_PATH ?? "";
        window.location.href = `${base}/pay-qr/?kot=${encodeURIComponent(String(record.kot_no ?? ""))}${record.amount ? `&amount=${record.amount}` : ""}`;
      } },
    { id: "print", label: "Print KOT", icon: Printer, visible: (r) => r.status !== "Cancelled",
      run: ({ navigate }) => navigate("/kot-print/") },
    { id: "ingredients", label: "Log ingredients used", icon: PackageMinus, visible: (r) => r.status !== "Cancelled",
      run: ({ record, navigate }) => navigate(newHref("stock-movements", { kot_id: record.id, direction: "Out", source: "KOT", business_unit_id: record.business_unit_id })) },
    // In-room dining (room guest's bill) or pay now — /fb-billing/ asks which.
    { id: "bill", label: "Bill karo", icon: ReceiptIndianRupee, variant: "primary", visible: (r) => r.status !== "Billed" && r.status !== "Cancelled",
      run: ({ record, navigate }) => navigate(`/fb-billing/?kot=${String(record.id)}`) },
  ],
});
