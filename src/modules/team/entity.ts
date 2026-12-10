import { Activity } from "lucide-react";
import { defineEntity } from "@/core/schema/types";

/**
 * Team feed (10 Dec 2026): one line per thing a staff member did (task given / started / done,
 * check in / out, a booking, a payment, a petty cash entry …). Written by database triggers on the
 * tables staff already use, read by the Team today page. Nobody edits it.
 */
export const activityFeed = defineEntity({
  name: "activity-feed",
  label: "Team feed",
  labelSingular: "Feed line",
  icon: Activity,
  table: "activity_feed",
  teams: ["hr", "operations"],
  hidden: true,
  titleField: "title",
  searchFields: ["title", "detail"],
  defaultSort: { field: "at", dir: "desc" },
  fields: [
    { name: "at", label: "When", type: "datetime", readOnly: true },
    { name: "staff_id", label: "Staff", type: "relation", entity: "staff", readOnly: true },
    { name: "actor_id", label: "Marked by", type: "relation", entity: "staff", readOnly: true },
    { name: "kind", label: "Kind", type: "text", readOnly: true },
    { name: "entity", label: "From", type: "text", readOnly: true },
    { name: "record_id", label: "Record", type: "text", readOnly: true },
    { name: "title", label: "What", type: "text", readOnly: true },
    { name: "detail", label: "Detail", type: "text", readOnly: true },
    { name: "amount", label: "Amount", type: "money", readOnly: true },
    { name: "photo", label: "Photo", type: "boolean", readOnly: true },
  ],
  listColumns: ["at", "staff_id", "title"],
});
