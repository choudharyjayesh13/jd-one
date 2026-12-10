/**
 * Team day report as a PDF (HR → Team today → Report PDF / Share): one line per person (in, out,
 * hours, jobs done, late, entries), then each person's day in time order and what is still pending.
 */
import { Pdf, type TableRow } from "@/core/pdf";
import { TIMEZONE } from "@/core/format";
import type { Row } from "@/core/schema/types";

export interface PersonDay {
  staff: Row;
  attendance: Row | null;
  off: boolean;
  shift: string;
  onDuty: boolean;
  feed: Row[];
  tasksToday: Row[];
  done: Row[];
  open: Row[];
  late: Row[];
  doing: Row | null;
  last: Row | null;
  entries: number;
  idle: boolean;
  quietMin: number;
}

const t = (iso: unknown) => (iso ? new Date(String(iso)).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", timeZone: TIMEZONE }) : "-");
const hrs = (m: unknown) => (m == null ? "-" : `${Math.floor(Number(m) / 60)}h ${Number(m) % 60}m`);
const LABEL: Record<string, string> = { task_done: "Done", self_done: "Did (own)", task_started: "Started", task_assigned: "Gave job", check_in: "In", check_out: "Out", entry: "Entry" };

export function teamDayReport(opts: { date: string; people: PersonDay[]; by: string; nameOf: (id: unknown) => string }): Blob {
  const { date, people, by, nameOf } = opts;
  const day = new Date(`${date}T00:00:00Z`).toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
  const pdf = new Pdf((p) => {
    p.rect(36, 28, p.width, 3, [0.84, 0.67, 0.38]);
    p.text("JD STAYS & HOSPITALITY  ·  THE UDAISAROVAR", 36, 48, 8, "B", [0.6, 0.44, 0.16]);
    p.text("Team day report", 36, 66, 16, "B");
    p.textRight(day, 36 + p.width, 64, 9);
    p.line(36, 76, 36 + p.width, 76);
    p.y = 90;
  });

  const done = people.reduce((n, p) => n + p.done.length, 0);
  const total = people.reduce((n, p) => n + p.tasksToday.length, 0);
  const late = people.reduce((n, p) => n + p.late.length, 0);
  const came = people.filter((p) => p.attendance?.checked_in_at).length;
  const boxes: [string, string][] = [
    ["CAME TO WORK", `${came} of ${people.filter((p) => !p.off).length}`],
    ["JOBS DONE", `${done} of ${total}`],
    ["LATE / PENDING", String(late)],
    ["UPDATES IN THE APP", String(people.reduce((n, p) => n + p.feed.length, 0))],
  ];
  const bw = (pdf.width - 18) / 4;
  boxes.forEach(([label, value], i) => {
    const x = 36 + i * (bw + 6);
    pdf.rect(x, pdf.y, bw, 44, [0.98, 0.97, 0.94]);
    pdf.text(label, x + 8, pdf.y + 14, 6.5, "B", [0.45, 0.42, 0.38]);
    pdf.text(value, x + 8, pdf.y + 33, 12, "B", i === 2 && late ? [0.75, 0.15, 0.2] : [0.09, 0.08, 0.06]);
  });
  pdf.y += 60;

  const rows: TableRow[] = people.map((p) => ({
    cells: [
      String(p.staff.name ?? ""),
      p.off ? "Day off" : t(p.attendance?.checked_in_at),
      p.off ? "" : p.attendance?.checked_out_at ? t(p.attendance.checked_out_at) : p.attendance?.checked_in_at ? "not out" : "",
      hrs(p.attendance?.worked_minutes),
      `${p.done.length}/${p.tasksToday.length}`,
      String(p.late.length || ""),
      String(p.entries || ""),
      p.last ? `${t(p.last.at)} ${String(p.last.title)}` : "-",
    ],
    color: !p.off && !p.attendance?.checked_in_at ? [0.75, 0.15, 0.2] : undefined,
  }));
  pdf.table(
    [
      { label: "Staff", width: 110 },
      { label: "In", width: 52 },
      { label: "Out", width: 52 },
      { label: "Hours", width: 46, align: "right" },
      { label: "Jobs", width: 38, align: "right" },
      { label: "Late", width: 32, align: "right" },
      { label: "Entries", width: 42, align: "right" },
      { label: "Last update", width: pdf.width - 372 },
    ],
    rows,
  );
  pdf.y += 18;

  for (const p of people) {
    if (p.off && !p.feed.length) continue;
    pdf.need(60);
    pdf.text(String(p.staff.name ?? ""), 36, pdf.y, 11, "B");
    pdf.textRight(`${String(p.staff.designation ?? "")}  ·  ${p.shift}`, 36 + pdf.width, pdf.y, 8, "R", [0.45, 0.42, 0.38]);
    pdf.y += 6;
    const lines = [...p.feed].sort((a, b) => String(a.at).localeCompare(String(b.at)));
    const body: TableRow[] = lines.map((f) => ({
      cells: [t(f.at), LABEL[String(f.kind)] ?? "", `${String(f.title)}${f.detail ? `  -  ${String(f.detail)}` : ""}`, f.amount != null && Number(f.amount) > 0 ? `Rs ${Number(f.amount).toLocaleString("en-IN")}` : "", f.photo ? "yes" : "", f.actor_id ? nameOf(f.actor_id) : ""],
    }));
    for (const o of p.open) body.push({ cells: ["", "PENDING", `${String(o.title)}  -  due ${String(o.due)}${o.started_at ? " (started)" : ""}`, "", "", ""], color: [0.75, 0.15, 0.2] });
    if (!body.length) body.push({ cells: ["", "", "No update in the app this day", "", "", ""], color: [0.45, 0.42, 0.38] });
    pdf.table(
      [
        { label: "Time", width: 52 },
        { label: "What", width: 58 },
        { label: "Detail", width: pdf.width - 52 - 58 - 64 - 34 - 70 },
        { label: "Amount", width: 64, align: "right" },
        { label: "Photo", width: 34 },
        { label: "Marked by", width: 70 },
      ],
      body,
      { size: 8, rowH: 15 },
    );
    pdf.y += 16;
  }

  return pdf.build(`Made by ${by} on ${new Date().toLocaleString("en-IN", { timeZone: TIMEZONE })} · JD One`);
}
