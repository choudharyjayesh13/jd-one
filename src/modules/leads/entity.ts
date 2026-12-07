import { Target, BedDouble, MessageSquarePlus, PhoneOff, PhoneCall, Trophy, ShieldCheck } from "lucide-react";
import { addDays, calendarTodayISO } from "@/core/format";
import { defineEntity } from "@/core/schema/types";
import { normalizePhone } from "@/core/phone";
import { newHref } from "@/core/routes";
import { customerLiveHint, findCustomerByPhone } from "@/modules/customers/match";
import { stepsOf } from "@/modules/pipeline/campaigns";
import { APPROVAL_STATUSES, LEAD_QUALIFICATIONS, LEAD_SOURCES, LEAD_STAGES, LEAD_TYPES, LOST_REASONS } from "./options";

export const leads = defineEntity({
  name: "leads",
  label: "Leads & CRM",
  labelSingular: "Lead",
  icon: Target,
  table: "leads",
  teams: ["marketing"],
  unitField: "business_unit_id",
  titleField: "name",
  searchFields: ["name", "phone", "email", "campaign", "ad_name", "sheet_tab", "requirement"],
  defaultSort: { field: "created_at", dir: "desc" },
  unique: [["external_id"]],
  liveHint: { watch: ["phone"], compute: customerLiveHint },
  fields: [
    { name: "name", label: "Name", type: "text", required: true },
    { name: "phone", label: "Phone", type: "phone", required: true },
    { name: "email", label: "Email", type: "email" },
    { name: "customer_id", label: "Customer", type: "relation", entity: "customers", help: "Matched automatically by phone" },
    { name: "business_unit_id", label: "Business unit", type: "relation", entity: "business-units", required: true },
    { name: "source", label: "Source", type: "select", options: LEAD_SOURCES, required: true },
    { name: "campaign_id", label: "Own campaign", type: "relation", entity: "sales-campaigns", help: "A campaign the sales team made (Sales → Campaign pipelines). The lead starts at its Step 1." },
    { name: "campaign_step", label: "Campaign step", type: "text", hidden: true },
    { name: "campaign", label: "Campaign / ad", type: "text" },
    { name: "ad_name", label: "Ad", type: "text", readOnly: true, showIf: (v) => !!v.sheet_tab },
    { name: "sheet_tab", label: "Meta sheet tab", type: "text", readOnly: true, showIf: (v) => !!v.sheet_tab },
    { name: "form_with", label: "Travelling with", type: "text", readOnly: true, showIf: (v) => !!v.sheet_tab },
    { name: "form_occasion", label: "Occasion", type: "text", readOnly: true, showIf: (v) => !!v.sheet_tab },
    { name: "form_when", label: "Planning to visit", type: "text", readOnly: true, showIf: (v) => !!v.sheet_tab },
    { name: "form_package", label: "Package chosen in the ad form", type: "text", readOnly: true, showIf: (v) => !!v.sheet_tab },
    { name: "lead_type", label: "Lead type", type: "select", options: LEAD_TYPES },
    { name: "city", label: "City", type: "text" },
    { name: "requirement", label: "Requirement", type: "textarea", placeholder: "What are they looking for?" },
    { name: "visit_from", label: "Check-in / event date", type: "date" },
    { name: "visit_to", label: "Check-out", type: "date" },
    { name: "adults", label: "Adults", type: "number", min: 0 },
    { name: "children", label: "Children", type: "number", min: 0 },
    { name: "guests", label: "Total guests", type: "number", min: 0, computed: (v) => (v.adults != null || v.children != null ? Number(v.adults ?? 0) + Number(v.children ?? 0) || null : v.guests ?? null) },
    { name: "rooms_count", label: "Rooms / units", type: "number", min: 0 },
    { name: "event_requirement", label: "Event / lawn requirement", type: "text" },
    { name: "budget", label: "Budget shared (₹)", type: "money", min: 0 },
    { name: "qualification", label: "Qualification", type: "select", options: LEAD_QUALIFICATIONS },
    { name: "stage", label: "Stage", type: "select", options: LEAD_STAGES, required: true, default: "New" },
    { name: "assigned_to", label: "Assigned to", type: "relation", entity: "staff" },
    { name: "next_follow_up", label: "Next follow-up", type: "date" },
    { name: "next_action", label: "Next action", type: "text", placeholder: "Call back 6 pm with pool-view rates" },
    { name: "follow_up_status", label: "Follow-up", type: "text", virtual: true, computed: (v) => followUpStatus(v) },
    { name: "call_attempts", label: "Call attempts", type: "number", min: 0, default: 0 },
    { name: "last_contact", label: "Last contact", type: "date" },
    { name: "package_proposed", label: "Package / rate proposed (₹)", type: "money", min: 0 },
    { name: "approval_status", label: "Approval (Akshayraj)", type: "select", options: APPROVAL_STATUSES, default: "Not needed" },
    { name: "approval_notes", label: "Decision-maker notes", type: "textarea" },
    { name: "booking_value", label: "Booking value (₹)", type: "money", min: 0 },
    { name: "lost_reason", label: "Lost reason", type: "select", options: LOST_REASONS },
    { name: "notes", label: "Notes", type: "textarea" },
    { name: "external_source", label: "Imported from", type: "text", readOnly: true },
    { name: "crm_id", label: "CRM / sheet ref", type: "text", readOnly: true },
    { name: "won_at", label: "Converted on", type: "datetime", readOnly: true },
    { name: "external_id", label: "External id", type: "text", readOnly: true, hidden: true },
  ],
  listColumns: ["name", "stage", "follow_up_status", "next_follow_up", "next_action", "assigned_to", "qualification", "phone"],
  reverse: [
    { entity: "activities", field: "lead_id", label: "Activities" },
    { entity: "bookings", field: "lead_id", label: "Bookings" },
  ],
  hooks: {
    async beforeSave(values, ctx) {
      // Leads link to an EXISTING guest by phone; a new guest (JDG number, lifetime CRM record) is created
      // by the database only when the lead is converted (stage Won or a booking is made from it).
      const phone = normalizePhone(values.phone) || null;
      const existing = values.customer_id ? null : await findCustomerByPhone(ctx.store, phone);
      // Own campaign: a lead without a step (or with a step the campaign no longer has) starts at Step 1.
      let campaign_step = values.campaign_id ? (values.campaign_step ?? null) : null;
      if (values.campaign_id) {
        const c = await ctx.store.get("sales-campaigns", String(values.campaign_id));
        const steps = stepsOf(c);
        if (steps.length && !steps.some((s) => s.name === campaign_step)) campaign_step = steps[0].name;
      }
      return { ...values, phone, customer_id: values.customer_id ?? existing?.id ?? null, campaign_step };
    },
  },
  actions: [
    {
      id: "no-answer",
      label: "Called – no answer",
      icon: PhoneOff,
      visible: (r) => r.stage !== "Won" && r.stage !== "Lost",
      async run({ record, store, toast, refresh }) {
        await store.update("leads", record.id, {
          call_attempts: Number(record.call_attempts ?? 0) + 1,
          last_contact: calendarTodayISO(),
          next_follow_up: addDays(calendarTodayISO(), 1),
          stage: record.stage === "New" ? "Contact attempted" : record.stage,
        });
        toast("Logged — follow-up set for tomorrow");
        await refresh();
      },
    },
    {
      id: "after-call",
      label: "Update after call",
      icon: PhoneCall,
      visible: (r) => r.stage !== "Won" && r.stage !== "Lost",
      form: { title: "What happened on the call?", fields: ["stage", "qualification", "next_action", "next_follow_up", "visit_from", "visit_to", "adults", "children", "rooms_count", "budget", "lost_reason", "notes"], submitLabel: "Save" },
    },
    {
      id: "send-approval",
      label: "Send quote for approval",
      icon: ShieldCheck,
      visible: (r) => r.stage !== "Won" && r.stage !== "Lost" && r.approval_status !== "Pending",
      form: { title: "Quote for Akshayraj's approval", fields: ["package_proposed", "approval_notes", "next_follow_up"], patch: { stage: "Awaiting approval", approval_status: "Pending" }, submitLabel: "Send for approval" },
    },
    {
      id: "won",
      label: "Mark converted (Won)",
      icon: Trophy,
      visible: (r) => r.stage !== "Won",
      async run({ record, store, toast, refresh }) {
        await store.update("leads", record.id, { stage: "Won", last_contact: calendarTodayISO() });
        toast("Converted — saved as a lifetime guest (JDG number) in Customers");
        await refresh();
      },
    },
    {
      id: "convert",
      label: "Convert to booking",
      icon: BedDouble,
      variant: "primary",
      visible: (r) => r.stage !== "Won" && r.stage !== "Lost",
      run: ({ record, navigate }) =>
        navigate(
          newHref("bookings", {
            lead_id: record.id,
            customer_id: record.customer_id,
            guest_name: record.name,
            phone: record.phone,
            business_unit_id: record.business_unit_id,
            check_in: record.visit_from,
            check_out: record.visit_to,
            adults: record.guests,
            special_requests: record.requirement,
          }),
        ),
    },
    {
      id: "log-activity",
      label: "Log activity",
      icon: MessageSquarePlus,
      run: ({ record, navigate }) => navigate(newHref("activities", { lead_id: record.id, customer_id: record.customer_id })),
    },
  ],
});

/** Overdue / Today / Upcoming / Not set, for open leads. */
export function followUpStatus(v: Record<string, unknown>): string {
  if (v.stage === "Won" || v.stage === "Lost") return "Closed";
  const d = String(v.next_follow_up ?? "").slice(0, 10);
  if (!d) return v.stage === "New" ? "Call now" : "Not set";
  const t = calendarTodayISO();
  return d < t ? "Overdue" : d === t ? "Today" : "Upcoming";
}
