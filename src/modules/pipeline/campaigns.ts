/**
 * Own sales campaigns (Jayesh 7 Dec 2026): besides the Meta sheet campaigns, the sales team makes its own
 * campaign with its own steps – Step 1 … Step n, each with what to do and when to follow up – adds leads
 * by hand and moves each lead through those steps. Leads keep their normal stage for reports.
 */
import { Megaphone } from "lucide-react";
import { defineEntity, type Row } from "@/core/schema/types";

export type CampaignStep = { name: string; action: string; days: number };

/** A ready set of steps for a new campaign – change, add or remove any of them. */
export const DEFAULT_STEPS: CampaignStep[] = [
  { name: "New enquiry", action: "Call or WhatsApp within 1 hour", days: 0 },
  { name: "First call done", action: "Share photos, location and rate card on WhatsApp", days: 1 },
  { name: "Requirement taken", action: "Note dates, guests, rooms, occasion and budget", days: 1 },
  { name: "Quote sent", action: "Send the approved package and price", days: 1 },
  { name: "Follow-up", action: "Call to answer questions and objections", days: 2 },
  { name: "Negotiation", action: "Final offer (approval for any discount)", days: 1 },
  { name: "Advance pending", action: "Send payment link / QR and confirm dates", days: 1 },
  { name: "Booking confirmed", action: "Make the booking and hand over to front office", days: 0 },
];

export function stepsOf(c: Row | null | undefined): CampaignStep[] {
  const raw = c?.steps;
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((s): s is Record<string, unknown> => !!s && typeof s === "object")
    .map((s) => ({ name: String(s.name ?? "").trim(), action: String(s.action ?? "").trim(), days: Math.max(0, Number(s.days) || 0) }))
    .filter((s) => s.name);
}

export const salesCampaigns = defineEntity({
  name: "sales-campaigns",
  label: "Own campaigns",
  labelSingular: "Campaign",
  icon: Megaphone,
  table: "sales_campaigns",
  teams: ["marketing"],
  hidden: true,
  titleField: "name",
  searchFields: ["name", "description"],
  defaultSort: { field: "created_at", dir: "asc" },
  fields: [
    { name: "name", label: "Campaign name", type: "text", required: true },
    { name: "description", label: "What is it", type: "textarea" },
    { name: "business_unit_id", label: "Property", type: "relation", entity: "business-units" },
    { name: "steps", label: "Steps", type: "multiselect", options: [], hidden: true },
    { name: "active", label: "Running", type: "boolean", default: true },
  ],
  listColumns: ["name", "business_unit_id", "active"],
});
