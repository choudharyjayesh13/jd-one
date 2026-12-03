import { LayoutGrid, CalendarDays, CheckCircle2 } from "lucide-react";
import { defineEntity } from "@/core/schema/types";

/** Which departments see each Home card (Administration → Home cards). */
export const homeCards = defineEntity({
  name: "home-cards",
  label: "Home cards",
  labelSingular: "Home card",
  icon: LayoutGrid,
  table: "home_cards",
  teams: ["operations"],
  hidden: true,
  titleField: "card",
  searchFields: ["card"],
  defaultSort: { field: "card", dir: "asc" },
  fields: [
    { name: "card", label: "Card", type: "text", required: true },
    { name: "departments", label: "Departments", type: "multiselect", hidden: true },
  ],
  listColumns: ["card"],
});

/** HR shift roster: one row per staff member per day that differs from their usual shifts (or is a day off). */
export const shiftRoster = defineEntity({
  name: "shift-roster",
  label: "Shift roster",
  labelSingular: "Roster day",
  icon: CalendarDays,
  table: "shift_roster",
  teams: ["hr"],
  hidden: true,
  titleField: "date",
  searchFields: ["note"],
  defaultSort: { field: "date", dir: "asc" },
  fields: [
    { name: "staff_id", label: "Staff", type: "relation", entity: "staff", required: true },
    { name: "date", label: "Date", type: "date", required: true },
    { name: "off", label: "Day off", type: "boolean", default: false },
    { name: "shift1_start", label: "Shift 1 starts", type: "text" },
    { name: "shift1_end", label: "Shift 1 ends", type: "text" },
    { name: "shift2_start", label: "Shift 2 starts", type: "text" },
    { name: "shift2_end", label: "Shift 2 ends", type: "text" },
    { name: "note", label: "Note", type: "text" },
    { name: "checklist_id", label: "Checklist", type: "relation", entity: "shift-checklists" },
  ],
  listColumns: ["date", "staff_id", "off"],
});

/**
 * Shift checklists (HR → Staff duties → Checklists): the jobs of a Day / Night / any shift, one per
 * line, optionally with a time ("22:00 Lock main gate"). Given to people in Staff duties; their My Day
 * shows the jobs for today's kind of shift and each is closed with a stamped photo.
 */
export const shiftChecklists = defineEntity({
  name: "shift-checklists",
  label: "Shift checklists",
  labelSingular: "Shift checklist",
  icon: CheckCircle2,
  table: "shift_checklists",
  teams: ["hr"],
  hidden: true,
  titleField: "name",
  searchFields: ["name", "items"],
  defaultSort: { field: "name", dir: "asc" },
  fields: [
    { name: "name", label: "Name", type: "text", required: true },
    { name: "shift_kind", label: "Shift", type: "select", options: ["Day", "Night", "Any"], default: "Any" },
    { name: "items", label: "Jobs (one per line)", type: "textarea" },
    { name: "active", label: "Active", type: "boolean", default: true },
  ],
  listColumns: ["name", "shift_kind", "active"],
});

/** Which checklists each person has (HR → Staff duties → Who does what). */
export const staffDuties = defineEntity({
  name: "staff-duties",
  label: "Staff duties",
  labelSingular: "Staff duty",
  icon: CheckCircle2,
  table: "staff_duties",
  teams: ["hr"],
  hidden: true,
  titleField: "staff_id",
  searchFields: [],
  defaultSort: { field: "created_at", dir: "asc" },
  fields: [
    { name: "staff_id", label: "Staff", type: "relation", entity: "staff", required: true },
    { name: "checklist_id", label: "Checklist", type: "relation", entity: "shift-checklists", required: true },
  ],
  listColumns: ["staff_id", "checklist_id"],
});
