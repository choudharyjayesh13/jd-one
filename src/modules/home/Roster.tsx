"use client";
/**
 * HR → Shift roster (/roster/). Workforce schedule: every staff member's shifts for a week or a
 * month. A day follows the person's usual shifts (staff record) unless it is changed here – to
 * other timings or a day off. My Day shows each person today's shift and their coming month.
 *
 * Who may change it (3 Dec 2026): the Chairman and the Director, and anyone given "Shift roster"
 * at Edit in Team access (also set from "Who is on the roster"). People not set up in Team access
 * keep the old rule (owner, manager, hr). The database enforces the same rule (jdone.can_edit_roster()).
 * Who is on it: the Chairman/Director switch people on or off (staff.on_roster).
 */
import { leaveOn } from "@/modules/leave/entity";
import { useMemo, useState, type ComponentType, type CSSProperties, type ReactNode } from "react";
import { CalendarDays, CalendarOff, CheckCircle2, ChevronLeft, ChevronRight, Clock3, Moon, Pencil, Plus, Printer, RotateCcw, Search, ShieldCheck, Sun, Trash2, Users } from "lucide-react";
import { getStore } from "@/core/data";
import type { Row } from "@/core/schema/types";
import { useUser } from "@/core/auth/AuthProvider";
import { moduleLevel } from "@/core/auth/access";
import { addDays, calendarTodayISO } from "@/core/format";
import { useList } from "@/core/ui/hooks";
import { useToast } from "@/core/ui/Toast";
import { Button } from "@/core/ui/Button";
import { Dialog } from "@/core/ui/Dialog";
import { Input } from "@/core/ui/Input";
import { Loading } from "@/core/ui/misc";
import { NoAccess } from "@/core/ui/AuthGate";
import { cn } from "@/core/ui/cn";
import { pretty, routineOf, shiftsOf } from "@/modules/attendance/shifts";

/* ---------- dates ---------- */
const weekStart = (iso: string) => {
  const d = new Date(`${iso}T00:00:00Z`);
  return addDays(iso, -((d.getUTCDay() + 6) % 7)); // Monday
};
const monthStart = (iso: string) => `${iso.slice(0, 7)}-01`;
const addMonths = (iso: string, n: number) => {
  const d = new Date(`${monthStart(iso)}T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + n);
  return d.toISOString().slice(0, 10);
};
const daysInMonth = (iso: string) => {
  const d = new Date(`${monthStart(iso)}T00:00:00Z`);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
};
const fmt = (iso: string, o: Intl.DateTimeFormatOptions) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-IN", { ...o, timeZone: "UTC" });
export const dayName = (iso: string) => fmt(iso, { weekday: "short", day: "numeric", month: "short" });
const monthName = (iso: string) => fmt(iso, { month: "long", year: "numeric" });
const weekdayOf = (iso: string) => new Date(`${iso}T00:00:00Z`).getUTCDay();
const isWeekend = (iso: string) => [0, 6].includes(weekdayOf(iso));
export const shortTime = (t: string) => pretty(t).replace(":00", "").replace(" ", "");
const clock = (t: string) => t.slice(0, 5);

/* ---------- shifts ---------- */
/** The shifts a person works on `date`: the roster entry if there is one, else their usual shifts. */
export function shiftsForDay(staff: Row | null | undefined, roster: Row | null | undefined): { off: boolean; changed: boolean; single: boolean; s1: [string, string]; s2: [string, string] } {
  const usual = shiftsOf(staff);
  if (!roster) return { off: false, changed: false, single: false, ...usual };
  if (roster.off) return { off: true, changed: true, single: false, ...usual };
  const r = shiftsOf({ ...staff, ...Object.fromEntries(["shift1_start", "shift1_end", "shift2_start", "shift2_end"].map((k) => [k, roster[k] || staff?.[k]])) } as Row);
  // A full shift (one block, no break) is saved with Shift 1 only.
  const single = !!roster.shift1_start && !roster.shift2_start;
  return { off: false, changed: true, single, s1: r.s1, s2: single ? ["", ""] : r.s2 };
}

/** "7:00–15:00" or "7:00–11:00 · 13:00–17:00". */
export const shiftText = (sh: { single: boolean; s1: readonly string[]; s2: readonly string[] }, f: (t: string) => string = (t) => t.slice(0, 5)) =>
  sh.single ? `${f(sh.s1[0])}–${f(sh.s1[1])}` : `${f(sh.s1[0])}–${f(sh.s1[1])} · ${f(sh.s2[0])}–${f(sh.s2[1])}`;

/** "07:00" + hours → "15:00" (wraps past midnight). */
const plusHours = (t: string, h: number) => {
  if (!/^\d{1,2}:\d{2}$/.test(t)) return "";
  const m = (mins(t) + h * 60 + 24 * 60) % (24 * 60);
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
};
/**
 * Full shift (Jayesh 3 Dec 2026): 8 hours + extra hours: 8+1 up to 8+10 (default 8+2).
 * The end time follows from the start. A break shift is two parts whose timings the person
 * making the roster sets; nothing is filled in for them.
 */
const BASE_HOURS = 8;
const EXTRA_CHOICES = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10] as const;
const DEFAULT_EXTRA = 2;
const fullFrom = (start: string, extra: number) => ({ s1a: start, s1b: plusHours(start, BASE_HOURS + extra), s2a: "", s2b: "" });
/** The extra hours of a saved full shift (at least +2). */
const extraOf = (a: string, b: string) => Math.min(EXTRA_CHOICES[EXTRA_CHOICES.length - 1], Math.max(EXTRA_CHOICES[0], Math.round(span(a, b) / 60) - BASE_HOURS));
const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/** Whether a staff member is on the roster (switched by the Chairman/Director; on unless switched off). */
export const onRoster = (s: Row | null | undefined) => s?.on_roster !== false;

const mins = (t: string) => {
  const [h, m] = t.split(":").map(Number);
  return (h || 0) * 60 + (m || 0);
};
const span = (a: string, b: string) => {
  if (!a || !b) return 0;
  const d = mins(b) - mins(a);
  return d > 0 ? d : d < 0 ? d + 24 * 60 : 0;
};
/** Working minutes of a day (both shifts). */
const dayMinutes = (s1: readonly string[], s2: readonly string[]) => span(s1[0], s1[1]) + span(s2[0], s2[1]);
const hoursLabel = (m: number) => (m % 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m / 60}h`);

/** Shift type by start time – the colour code used across the roster. */
type Kind = "early" | "day" | "late";
const kindOf = (start: string): Kind => (mins(start) < 8 * 60 ? "early" : mins(start) < 12 * 60 ? "day" : "late");
const KIND: Record<Kind, { label: string; bar: string; chip: string }> = {
  early: { label: "Early", bar: "bg-[#d7aa60]", chip: "bg-[#faf3e3] text-[#7a5a1f]" },
  day: { label: "Day", bar: "bg-[#5b7a99]", chip: "bg-[#eef2f6] text-[#38506a]" },
  late: { label: "Late", bar: "bg-[#2e271d]", chip: "bg-[#ece9e4] text-[#2e271d]" },
};
const STRIPES: CSSProperties = { backgroundImage: "repeating-linear-gradient(135deg, rgba(23,20,15,0.045) 0 6px, transparent 6px 12px)" };

/* ---------- teams ---------- */
/**
 * The roster is shown in three layers (Jayesh 3 Dec 2026):
 * Administration – Chairman, Admin Director, Director; Management – managers / HR; Team – everyone else.
 */
export type Tier = "admin" | "management" | "team";
export const TIERS: { key: Tier; label: string; hint: string }[] = [
  { key: "admin", label: "Administration", hint: "Chairman · Directors" },
  { key: "management", label: "Management", hint: "Managers" },
  { key: "team", label: "Team", hint: "Staff" },
];
export function tierOf(s: Row, postEmails: Set<string>): Tier {
  const desig = String(s.designation ?? "").toLowerCase();
  if (s.role === "owner" || (!!s.email && postEmails.has(String(s.email).toLowerCase())) || /chairman|director/.test(desig)) return "admin";
  if (["manager", "hr"].includes(String(s.role)) || /manager/.test(desig)) return "management";
  return "team";
}
/** Order inside Administration: Chairman, Admin Director, Director. */
const adminRank = (s: Row) => {
  const d = String(s.designation ?? "").toLowerCase();
  return s.role === "owner" || d.includes("chairman") ? 0 : d.includes("admin director") ? 1 : d.includes("director") ? 2 : 3;
};
export function byTier(list: Row[], postEmails: Set<string>) {
  return TIERS.map((t) => ({
    ...t,
    people: list
      .filter((s) => tierOf(s, postEmails) === t.key)
      .sort((a, b) => (t.key === "admin" ? adminRank(a) - adminRank(b) : 0) || String(a.name).localeCompare(String(b.name))),
  })).filter((g) => g.people.length > 0);
}

/* ---------- access ---------- */
/** Can the signed-in person change the roster? Same rule as jdone.can_edit_roster() in the database. */
export function useCanEditRoster(): { canEdit: boolean; canView: boolean } {
  const user = useUser();
  const lvl = moduleLevel("roster");
  const canEdit = !!user.post || (lvl === null ? ["owner", "manager", "hr"].includes(user.role) : lvl >= 2);
  const canView = canEdit || lvl === null || lvl >= 1;
  return { canEdit, canView };
}

const initialsOf = (name: string) =>
  name
    .split(" ")
    .filter((w) => /^[A-Za-z]/.test(w))
    .slice(0, 2)
    .map((w) => w[0].toUpperCase())
    .join("");

function Avatar({ name }: { name: string }) {
  return <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-[#d7aa60]/50 bg-[#faf5ea] text-[11px] font-semibold tracking-wide text-[#7a5a1f]">{initialsOf(name) || "·"}</span>;
}

function Stat({ icon: Icon, label, value, hint, tone }: { icon: ComponentType<{ className?: string }>; label: string; value: ReactNode; hint?: string; tone?: "gold" | "amber" | "slate" }) {
  return (
    <div className="flex items-center gap-3 rounded-xl border border-line bg-white px-4 py-3.5 shadow-[0_1px_2px_rgba(23,20,15,0.04)]">
      <span
        className={cn(
          "flex h-10 w-10 shrink-0 items-center justify-center rounded-lg",
          tone === "gold" ? "bg-[#faf3e3] text-[#9a7128]" : tone === "amber" ? "bg-amber-50 text-amber-700" : tone === "slate" ? "bg-slate-100 text-slate-500" : "bg-[#17140f]/[0.06] text-navy",
        )}
      >
        <Icon className="h-5 w-5" />
      </span>
      <div className="min-w-0">
        <div className="text-[10px] uppercase tracking-[0.18em] text-slate-500">{label}</div>
        <div className="jd-serif text-2xl font-semibold leading-tight text-navy">{value}</div>
        {hint && <div className="truncate text-[11px] text-slate-500">{hint}</div>}
      </div>
    </div>
  );
}

/* ---------- page ---------- */
type Scope = "day" | "week" | "month";
type ShiftType = "full" | "break" | "off";

export function Roster() {
  const user = useUser();
  const { toast } = useToast();
  const { canEdit, canView } = useCanEditRoster();
  const today = calendarTodayISO();
  const [mode, setMode] = useState<"week" | "month">("week");
  const [start, setStart] = useState(weekStart(today));
  const [month, setMonth] = useState(monthStart(today));
  const [q, setQ] = useState("");
  const [show, setShow] = useState<"all" | "changed" | "off">("all");
  const days = useMemo(
    () => (mode === "week" ? Array.from({ length: 7 }, (_, i) => addDays(start, i)) : Array.from({ length: daysInMonth(month) }, (_, i) => addDays(month, i))),
    [mode, start, month],
  );
  const first = days[0];
  const last = days[days.length - 1];
  // Today is always loaded too, so the summary cards are right whichever week or month is shown.
  const from = first < today ? first : today;
  const to = last > today ? last : today;
  const { rows: staffRows, loading, reload: reloadStaff } = useList("staff", { filter: { active: true }, sort: { field: "name", dir: "asc" } });
  const { rows: roster, error, reload } = useList("shift-roster", { range: { date: { gte: from, lte: to } } });
  const { rows: leaves } = useList("leave-requests", { filter: { status: "Approved" }, range: { date_to: { gte: from } } });
  const { rows: posts } = useList("org-posts");
  const { rows: checklists, reload: reloadChecklists } = useList("shift-checklists", { sort: { field: "name", dir: "asc" } });
  const [manage, setManage] = useState(false);
  const [edit, setEdit] = useState<{ staff: Row; date: string; row: Row | null } | null>(null);
  const [form, setForm] = useState({ type: "full" as ShiftType, extra: DEFAULT_EXTRA, s1a: "", s1b: "", s2a: "", s2b: "", note: "", scope: "day" as Scope, weeklyOff: "", month: monthStart(calendarTodayISO()), checklist: "" });
  const [busy, setBusy] = useState(false);
  const [people, setPeople] = useState(false);

  if (!canView) return <NoAccess />;

  const isWeek = mode === "week";
  // Everyone active, the Chairman included (Administration layer).
  const postEmails = new Set(posts.filter((p) => (p.post === "chairman" || p.post === "director") && p.email).map((p) => String(p.email).toLowerCase()));
  const everyone = staffRows;
  const rostered = everyone.filter(onRoster);
  const offRoster = everyone.filter((s) => !onRoster(s));
  const cell = (sid: string, date: string) => roster.find((r) => String(r.staff_id) === sid && String(r.date) === date) ?? null;
  const dayOf = (s: Row, d: string) => {
    const lv = leaveOn(leaves, s.id, d);
    const sh = shiftsForDay(s, cell(s.id, d));
    return { lv, sh, minutes: lv || sh.off ? 0 : dayMinutes(sh.s1, sh.s2) };
  };

  const term = q.trim().toLowerCase();
  const staff = rostered.filter((s) => {
    if (term && !`${String(s.name ?? "")} ${String(s.designation ?? "")}`.toLowerCase().includes(term)) return false;
    if (show === "changed") return days.some((d) => !!cell(s.id, d));
    if (show === "off") return days.some((d) => {
      const x = dayOf(s, d);
      return x.sh.off || !!x.lv;
    });
    return true;
  });

  // Today's headcount (summary) and per-day cover (footer).
  const todays = rostered.map((s) => dayOf(s, today));
  const onDutyToday = todays.filter((d) => !d.lv && !d.sh.off).length;
  const offToday = todays.filter((d) => !d.lv && d.sh.off).length;
  const leaveToday = todays.filter((d) => !!d.lv).length;
  const plannedMinutes = rostered.reduce((n, s) => n + days.reduce((m, d) => m + dayOf(s, d).minutes, 0), 0);
  const changedCount = roster.filter((r) => String(r.date) >= first && String(r.date) <= last && rostered.some((s) => s.id === r.staff_id)).length;
  const cover = (d: string) => rostered.filter((s) => {
    const x = dayOf(s, d);
    return !x.lv && !x.sh.off;
  }).length;

  const open = (s: Row, date: string) => {
    if (!canEdit) return;
    const row = cell(s.id, date);
    const sh = shiftsForDay(s, row);
    const base = { note: String(row?.note ?? ""), scope: "day" as Scope, weeklyOff: "", month: monthStart(date) < monthStart(today) ? monthStart(today) : monthStart(date), checklist: String(row?.checklist_id ?? "") };
    // Opens on Shift starts / Shift ends (full shift) unless the day is already a break shift or a day off.
    if (row && sh.off) setForm({ type: "off", extra: DEFAULT_EXTRA, ...fullFrom(sh.s1[0], DEFAULT_EXTRA), ...base });
    else if (row && !sh.single) setForm({ type: "break", extra: DEFAULT_EXTRA, s1a: sh.s1[0], s1b: sh.s1[1], s2a: sh.s2[0], s2b: sh.s2[1], ...base });
    else if (row) {
      const extra = extraOf(sh.s1[0], sh.s1[1]);
      setForm({ type: "full", extra, ...fullFrom(sh.s1[0], extra), ...base });
    } else setForm({ type: "full", extra: DEFAULT_EXTRA, ...fullFrom(sh.s1[0], DEFAULT_EXTRA), ...base });
    setEdit({ staff: s, date, row });
  };

  /** The days a change covers: that day, its week (Mon–Sun) or its whole month – whatever the view shows. */
  /** "Whole month" uses the month picked in the form (any month, not only the one clicked). */
  const targetsFor = (date: string, scope: Scope, monthIso = date) =>
    scope === "week" ? Array.from({ length: 7 }, (_, i) => addDays(weekStart(date), i)) : scope === "month" ? Array.from({ length: daysInMonth(monthIso) }, (_, i) => addDays(monthStart(monthIso), i)) : [date];

  const save = async (kind: "save" | "usual") => {
    if (!edit) return;
    if (kind === "save" && form.type !== "off" && (!form.s1a || !form.s1b)) {
      toast(form.type === "full" ? "Enter when the shift starts and ends." : "Enter when Shift 1 starts and ends.", "error");
      return;
    }
    if (kind === "save" && form.type === "break" && (!form.s2a || !form.s2b)) {
      toast("Enter when Shift 2 starts and ends.", "error");
      return;
    }
    setBusy(true);
    try {
      const store = getStore();
      const targets = targetsFor(edit.date, form.scope, form.month);
      // The week or month may reach past what is on screen, so read its saved days first.
      const saved = await store.list("shift-roster", { filter: { staff_id: edit.staff.id }, range: { date: { gte: targets[0], lte: targets[targets.length - 1] } } });
      const weeklyOff = form.scope !== "day" && form.weeklyOff !== "" ? Number(form.weeklyOff) : null;
      for (const date of targets) {
        const row = saved.find((r) => String(r.date) === date) ?? null;
        if (kind === "usual") {
          if (row) await store.remove("shift-roster", row.id);
          continue;
        }
        const off = form.type === "off" || weeklyOff === weekdayOf(date);
        const payload = {
          staff_id: edit.staff.id,
          date,
          off,
          shift1_start: off ? null : form.s1a,
          shift1_end: off ? null : form.s1b,
          shift2_start: off || form.type === "full" ? null : form.s2a,
          shift2_end: off || form.type === "full" ? null : form.s2b,
          note: form.note.trim() || null,
          checklist_id: off ? null : form.checklist || null,
        };
        if (row) await store.update("shift-roster", row.id, payload);
        else await store.create("shift-roster", payload);
      }
      await reload();
      setEdit(null);
      toast(kind === "usual" ? "Back to usual shifts." : "Roster saved.", "success");
    } catch (e) {
      toast(`Could not save: ${(e as Error).message}`, "error");
    } finally {
      setBusy(false);
    }
  };

  const label = isWeek ? `${fmt(first, { day: "numeric", month: "short" })} – ${fmt(last, { day: "numeric", month: "short", year: "numeric" })}` : monthName(month);
  const step = (n: number) => (isWeek ? setStart(addDays(start, 7 * n)) : setMonth(addMonths(month, n)));
  const atCurrent = isWeek ? start === weekStart(today) : month === monthStart(today);
  const usual = edit ? shiftsOf(edit.staff) : null;
  const formMinutes = form.type === "off" ? 0 : form.type === "full" ? span(form.s1a, form.s1b) : dayMinutes([form.s1a, form.s1b], [form.s2a, form.s2b]);
  const breakMinutes = form.type === "break" ? span(form.s1b, form.s2a) : 0;
  const scopeDays = edit ? targetsFor(edit.date, form.scope, form.month).length : 0;
  // Months to choose from for "Whole month": last month to a year ahead.
  const monthChoices = Array.from({ length: 14 }, (_, i) => addMonths(today, i - 1));

  return (
    <div>
      {/* Header */}
      <div className="mb-5 flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="text-[11px] uppercase tracking-[0.24em] text-[#9a7128]">HR · Workforce planning</div>
          <h1 className="jd-serif mt-1 text-3xl font-semibold text-navy sm:text-4xl">Shift roster</h1>
          <p className="mt-1 text-sm text-slate-500">{canEdit ? "Plan who works when. Click any shift to change it." : "Who works when · view only."}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2 print:hidden">
          <Button variant="secondary" size="sm" icon={Printer} onClick={() => window.print()}>
            Print
          </Button>
          {canEdit && (
            <Button variant="secondary" size="sm" icon={CheckCircle2} onClick={() => setManage(true)}>
              Checklists
            </Button>
          )}
          {user.post && (
            <Button variant="secondary" size="sm" icon={Users} onClick={() => setPeople(true)}>
              Who is on the roster
            </Button>
          )}
        </div>
      </div>

      {/* Summary */}
      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-5 print:hidden">
        <Stat icon={Users} label="On roster" value={rostered.length} hint={offRoster.length ? `${offRoster.length} not on roster` : "everyone active"} />
        <Stat icon={Sun} tone="gold" label="On duty today" value={onDutyToday} hint={fmt(today, { weekday: "long", day: "numeric", month: "short" })} />
        <Stat icon={Moon} tone="slate" label="Day off today" value={offToday} />
        <Stat icon={CalendarOff} tone="amber" label="On leave today" value={leaveToday} />
        <Stat icon={Clock3} label={isWeek ? "Hours this week" : "Hours this month"} value={`${Math.round(plannedMinutes / 60)}h`} hint={changedCount ? `${changedCount} day${changedCount > 1 ? "s" : ""} changed` : "all usual shifts"} />
      </div>

      {/* Toolbar */}
      <div className="mb-3 flex flex-wrap items-center gap-2 rounded-xl border border-line bg-white p-2 shadow-[0_1px_2px_rgba(23,20,15,0.04)] print:hidden">
        <div role="tablist" aria-label="Roster view" className="inline-flex rounded-lg bg-[#17140f]/[0.05] p-0.5">
          {(["week", "month"] as const).map((m) => (
            <button key={m} type="button" role="tab" aria-selected={mode === m} onClick={() => setMode(m)} className={cn("min-h-8 rounded-md px-3.5 text-xs font-medium uppercase tracking-[0.14em] transition", mode === m ? "bg-white text-navy shadow-sm" : "text-slate-500 hover:text-navy")}>
              {m}
            </button>
          ))}
        </div>
        <div className="flex items-center rounded-lg border border-line">
          <button type="button" aria-label={isWeek ? "Previous week" : "Previous month"} onClick={() => step(-1)} className="flex h-8 w-8 items-center justify-center text-slate-600 hover:bg-slate-50">
            <ChevronLeft className="h-4 w-4" />
          </button>
          <span className="flex min-w-[170px] items-center justify-center gap-2 border-x border-line px-3 text-sm font-medium text-navy">
            <CalendarDays className="h-4 w-4 text-[#9a7128]" />
            {label}
          </span>
          <button type="button" aria-label={isWeek ? "Next week" : "Next month"} onClick={() => step(1)} className="flex h-8 w-8 items-center justify-center text-slate-600 hover:bg-slate-50">
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>
        <button
          type="button"
          disabled={atCurrent}
          onClick={() => (isWeek ? setStart(weekStart(today)) : setMonth(monthStart(today)))}
          className="min-h-8 rounded-lg border border-line px-3 text-xs font-medium uppercase tracking-[0.14em] text-slate-600 hover:bg-slate-50 disabled:opacity-40"
        >
          Today
        </button>
        <div className="mx-1 hidden h-6 w-px bg-line sm:block" />
        <div className="inline-flex overflow-hidden rounded-lg border border-line text-xs">
          {(
            [
              ["all", "All staff"],
              ["changed", "Changed"],
              ["off", "Off / leave"],
            ] as const
          ).map(([k, l], i) => (
            <button key={k} type="button" onClick={() => setShow(k)} className={cn("min-h-8 px-3", i > 0 && "border-l border-line", show === k ? "bg-navy text-white" : "text-slate-600 hover:bg-slate-50")}>
              {l}
            </button>
          ))}
        </div>
        <label className="relative w-full sm:ml-auto sm:w-56">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search staff" aria-label="Search staff" className="h-8 w-full rounded-lg border border-line bg-white pl-8 pr-3 text-sm text-navy outline-none placeholder:text-slate-400 focus:border-[#d7aa60]" />
        </label>
      </div>

      {error && <p className="mb-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">The roster table is not in the database yet – everyone follows their usual shifts. Run the latest database update to make changes.</p>}

      {/* Schedule */}
      {loading ? (
        <Loading />
      ) : (
        <div className="overflow-x-auto rounded-xl border border-line bg-white shadow-[0_1px_3px_rgba(23,20,15,0.06)]">
          <table className={cn("w-full border-separate border-spacing-0 text-sm", isWeek ? "min-w-[1080px]" : "min-w-[1600px]")}>
            <thead>
              <tr>
                <th className="sticky left-0 z-20 w-[230px] border-b border-line bg-[#fbf9f5] px-4 py-3 text-left text-[10px] font-medium uppercase tracking-[0.2em] text-slate-500">Employee · hours</th>
                {days.map((d) => (
                  <th key={d} className={cn("border-b border-l border-line px-1 py-2 text-center font-normal", d === today ? "bg-[#faf3e3]" : isWeekend(d) ? "bg-[#f7f4ee]" : "bg-[#fbf9f5]")}>
                    <span className={cn("block text-[10px] uppercase tracking-[0.18em]", d === today ? "text-[#9a7128]" : "text-slate-500")}>{fmt(d, { weekday: isWeek ? "short" : "narrow" })}</span>
                    <span className={cn("jd-serif block leading-tight text-navy", isWeek ? "text-xl" : "text-base", d === today && "font-semibold")}>{fmt(d, { day: "numeric" })}</span>
                    {d === today && <span className="mx-auto mt-0.5 block h-0.5 w-6 rounded bg-[#d7aa60]" />}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {staff.length === 0 && (
                <tr>
                  <td colSpan={days.length + 1} className="px-4 py-10 text-center text-sm text-slate-500">
                    {rostered.length === 0 ? (user.post ? "Nobody is on the roster yet. Use “Who is on the roster” to add people." : "Nobody is on the roster yet.") : "No one matches this filter."}
                  </td>
                </tr>
              )}
              {byTier(staff, postEmails).flatMap((g) => [
                <tr key={`tier-${g.key}`}>
                  <td className="sticky left-0 z-10 border-b border-line bg-[#f4efe5] px-4 py-2">
                    <span className="text-[10px] font-semibold uppercase tracking-[0.22em] text-[#7a5a1f]">{g.label}</span>
                    <span className="ml-2 text-[11px] text-slate-500">
                      {g.hint} · {g.people.length}
                    </span>
                  </td>
                  <td colSpan={days.length} className="border-b border-line bg-[#f4efe5]" />
                </tr>,
                ...g.people.map((s) => {
                const total = days.reduce((n, d) => n + dayOf(s, d).minutes, 0);
                return (
                  <tr key={s.id} className="group/row">
                    <td className="sticky left-0 z-10 border-b border-line bg-white px-4 py-2.5 group-hover/row:bg-[#fdfcf9]">
                      <div className="flex items-center gap-3">
                        <Avatar name={String(s.name ?? "")} />
                        <div className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-medium text-navy">{String(s.name)}</span>
                          <span className="block truncate text-[11px] text-slate-500">{String(s.designation ?? "")}</span>
                        </div>
                        <span className="rounded-md bg-[#17140f]/[0.05] px-1.5 py-0.5 text-[11px] font-medium tabular-nums text-navy">{hoursLabel(total)}</span>
                      </div>
                    </td>
                    {days.map((d) => {
                      const { lv, sh, minutes } = dayOf(s, d);
                      const row = cell(s.id, d);
                      const colBg = d === today ? "bg-[#fffaf0]" : isWeekend(d) ? "bg-[#fcfbf8]" : "";
                      if (lv)
                        return (
                          <td key={d} className={cn("border-b border-l border-line p-1", colBg)}>
                            <div title={String(lv.reason ?? "")} className="flex min-h-[52px] flex-col items-center justify-center rounded-md border border-amber-200 bg-amber-50 text-amber-800">
                              <span className="text-[10px] font-semibold uppercase tracking-[0.16em]">{String(lv.kind) === "Half day" ? (isWeek ? "Half day" : "½") : isWeek ? "Leave" : "L"}</span>
                              {isWeek && <span className="text-[10px] text-amber-700/80">approved</span>}
                            </div>
                          </td>
                        );
                      const k = kindOf(sh.s1[0]);
                      const tip = `${String(s.name)} · ${dayName(d)}${sh.off ? " · Day off" : ` · ${sh.single ? "Full shift" : "Break shift"} ${shiftText(sh, pretty)} · ${hoursLabel(minutes)}`}${row?.note ? ` · ${String(row.note)}` : ""}${!sh.off && row?.checklist_id ? ` · Checklist: ${String(checklists.find((c) => c.id === row.checklist_id)?.name ?? "")}` : ""}`;
                      return (
                        <td key={d} className={cn("border-b border-l border-line p-1", colBg)}>
                          <button
                            type="button"
                            disabled={!canEdit}
                            onClick={() => open(s, d)}
                            title={tip}
                            aria-label={tip}
                            style={sh.off ? STRIPES : undefined}
                            className={cn(
                              "group/cell relative flex min-h-[52px] w-full overflow-hidden rounded-md border text-left transition",
                              sh.off ? "items-center justify-center border-slate-200 bg-slate-50" : "border-[#ebe5d9] bg-white",
                              canEdit ? "hover:border-[#d7aa60] hover:shadow-[0_2px_8px_rgba(169,128,47,0.15)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#d7aa60]" : "cursor-default",
                            )}
                          >
                            {sh.off ? (
                              <span className="text-[10px] font-semibold uppercase tracking-[0.2em] text-slate-500">Off</span>
                            ) : (
                              <>
                                <span className={cn("w-1 shrink-0", KIND[k].bar)} aria-hidden="true" />
                                {isWeek ? (
                                  <span className="flex min-w-0 flex-1 flex-col justify-center gap-0.5 px-2 py-1.5">
                                    <span className="flex items-center justify-between gap-1">
                                      <span className={cn("rounded px-1 text-[9px] font-semibold uppercase tracking-[0.14em]", KIND[k].chip)}>{sh.single ? "Full" : "Break"}</span>
                                      <span className="text-[10px] tabular-nums text-slate-400">{hoursLabel(minutes)}</span>
                                    </span>
                                    <span className="text-[11px] font-medium tabular-nums leading-tight text-navy">
                                      {clock(sh.s1[0])}–{clock(sh.s1[1])}
                                    </span>
                                    {sh.single ? (
                                      <span className="text-[10px] leading-tight text-slate-400">no break</span>
                                    ) : (
                                      <span className="text-[11px] tabular-nums leading-tight text-slate-600">
                                        {clock(sh.s2[0])}–{clock(sh.s2[1])}
                                      </span>
                                    )}
                                  </span>
                                ) : (
                                  <span className="flex min-w-0 flex-1 flex-col items-center justify-center py-1 text-[10px] tabular-nums leading-tight">
                                    <span className="font-medium text-navy">{shortTime(sh.s1[0])}</span>
                                    <span className="text-slate-500">{shortTime(sh.single ? sh.s1[1] : sh.s2[1])}</span>
                                  </span>
                                )}
                              </>
                            )}
                            {sh.changed && <span className="absolute right-1 top-1 h-1.5 w-1.5 rounded-full bg-[#ee8122]" aria-hidden="true" />}
                            {!sh.off && row?.checklist_id && (
                              <span className={cn("absolute text-emerald-600", isWeek ? "right-1 top-3" : "bottom-0.5 left-1/2 -translate-x-1/2")} aria-hidden="true">
                                <CheckCircle2 className={isWeek ? "h-3 w-3" : "h-2.5 w-2.5"} />
                              </span>
                            )}
                            {canEdit && isWeek && (
                              <span className="absolute bottom-1 right-1 hidden rounded bg-white/90 p-0.5 text-[#9a7128] group-hover/cell:block" aria-hidden="true">
                                <Pencil className="h-3 w-3" />
                              </span>
                            )}
                          </button>
                        </td>
                      );
                    })}
                  </tr>
                );
              }),
              ])}
            </tbody>
            {staff.length > 0 && (
              <tfoot>
                <tr>
                  <td className="sticky left-0 z-10 bg-[#fbf9f5] px-4 py-2.5 text-[10px] font-medium uppercase tracking-[0.2em] text-slate-500">On duty</td>
                  {days.map((d) => {
                    const n = cover(d);
                    return (
                      <td key={d} className={cn("border-l border-line px-1 py-2 text-center", d === today ? "bg-[#faf3e3]" : "bg-[#fbf9f5]")}>
                        <span className={cn("text-sm font-semibold tabular-nums", n === 0 ? "text-[#ee8122]" : "text-navy")}>{n}</span>
                        {isWeek && <span className="text-[11px] text-slate-400"> / {rostered.length}</span>}
                      </td>
                    );
                  })}
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      )}

      {/* Legend */}
      <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-2 text-[11px] text-slate-500">
        {(Object.keys(KIND) as Kind[]).map((k) => (
          <span key={k} className="flex items-center gap-1.5">
            <span className={cn("h-2.5 w-1 rounded-sm", KIND[k].bar)} />
            {k === "early" ? "Starts before 8 am" : k === "day" ? "Starts 8 am – noon" : "Starts after noon"}
          </span>
        ))}
        <span className="flex items-center gap-1.5">
          <b className="font-semibold text-navy">Full</b> = {BASE_HOURS} h + 1 to 10 extra hours · <b className="font-semibold text-navy">Break</b> = two parts
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-1.5 w-1.5 rounded-full bg-[#ee8122]" /> Changed for that day
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-3 w-4 rounded-sm border border-slate-200 bg-slate-50" style={STRIPES} /> Day off
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-3 w-4 rounded-sm border border-amber-200 bg-amber-50" /> Approved leave
        </span>
      </div>
      {offRoster.length > 0 && <p className="mt-2 text-[11px] text-slate-500">Not on the roster (follow their usual shifts): {offRoster.map((s) => String(s.name)).join(", ")}.</p>}

      {/* Edit shift */}
      {edit && usual && (
        <Dialog open wide onClose={() => setEdit(null)} title="Edit shift">
          <div className="flex flex-col gap-5">
            <div className="flex items-center gap-3 rounded-lg border border-line bg-[#fbf9f5] px-3 py-2.5">
              <Avatar name={String(edit.staff.name ?? "")} />
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-medium text-navy">{String(edit.staff.name)}</div>
                <div className="truncate text-xs text-slate-500">
                  {fmt(edit.date, { weekday: "long", day: "numeric", month: "long", year: "numeric" })} · usual {clock(usual.s1[0])}–{clock(usual.s1[1])}, {clock(usual.s2[0])}–{clock(usual.s2[1])}
                </div>
              </div>
            </div>

            {/* Shift type */}
            <div role="tablist" aria-label="Shift type" className="grid grid-cols-3 rounded-xl bg-[#17140f]/[0.05] p-1">
              {(
                [
                  ["full", "Full shift", `${BASE_HOURS} h + extra hours`],
                  ["break", "Break shift", "Two parts, your timings"],
                  ["off", "Day off", "No duty"],
                ] as const
              ).map(([k, l, hint]) => (
                <button
                  key={k}
                  type="button"
                  role="tab"
                  aria-selected={form.type === k}
                  onClick={() =>
                    setForm((f) => {
                      const startAt = f.s1a || usual.s1[0];
                      if (k === "full") return { ...f, type: k, ...(f.type === "full" ? {} : fullFrom(startAt, f.extra)) };
                      // Break shift: start from the person's usual two shifts; the roster maker sets the timings.
                      if (k === "break") return { ...f, type: k, ...(f.type === "break" ? {} : { s1a: startAt, s1b: usual.s1[1], s2a: usual.s2[0], s2b: usual.s2[1] }) };
                      return { ...f, type: k };
                    })
                  }
                  className={cn("rounded-lg px-3 py-2 text-left transition", form.type === k ? "bg-white shadow-sm ring-1 ring-[#d7aa60]/60" : "hover:bg-white/60")}
                >
                  <span className={cn("block text-sm font-medium", form.type === k ? "text-navy" : "text-slate-600")}>{l}</span>
                  <span className="block text-[11px] text-slate-500">{hint}</span>
                </button>
              ))}
            </div>

            {/* Timings */}
            {form.type === "full" && (
              <div className="flex flex-col gap-3">
                <div>
                  <div className="mb-2 text-[10px] font-medium uppercase tracking-[0.2em] text-slate-500">Shift length · {BASE_HOURS} hours +</div>
                  <div role="radiogroup" aria-label="Extra hours" className="grid grid-cols-5 gap-2">
                    {EXTRA_CHOICES.map((x) => (
                      <button
                        key={x}
                        type="button"
                        role="radio"
                        aria-checked={form.extra === x}
                        onClick={() => setForm((f) => ({ ...f, extra: x, ...fullFrom(f.s1a || usual.s1[0], x) }))}
                        className={cn("rounded-lg border px-2.5 py-2 text-left transition", form.extra === x ? "border-[#d7aa60] bg-[#faf5ea]" : "border-line hover:border-[#d7aa60]")}
                      >
                        <span className={cn("block text-sm tabular-nums", form.extra === x ? "font-semibold text-navy" : "text-slate-700")}>
                          {BASE_HOURS} + {x}
                        </span>
                        <span className="block text-[11px] tabular-nums text-slate-500">{BASE_HOURS + x} hours</span>
                      </button>
                    ))}
                  </div>
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="block rounded-lg border border-line p-3">
                    <span className="mb-1.5 block text-[10px] font-medium uppercase tracking-[0.2em] text-slate-500">Shift starts</span>
                    <Input type="time" value={form.s1a} onChange={(e) => setForm((f) => ({ ...f, ...fullFrom(e.target.value, f.extra) }))} />
                  </label>
                  <div className="rounded-lg border border-line bg-[#fbf9f5] p-3">
                    <span className="mb-1.5 block text-[10px] font-medium uppercase tracking-[0.2em] text-slate-500">Shift ends</span>
                    <span className="flex h-10 items-center text-sm font-semibold tabular-nums text-navy">
                      {form.s1b ? pretty(form.s1b) : "—"}
                      <span className="ml-2 text-[11px] font-normal text-slate-500">{form.s1b && mins(form.s1b) <= mins(form.s1a) ? "next day · " : ""}set by the length</span>
                    </span>
                  </div>
                </div>
              </div>
            )}
            {form.type === "break" && (
              <div className="grid items-stretch gap-3 sm:grid-cols-[1fr_auto_1fr]">
                {(
                  [
                    ["Shift 1", "s1a", "s1b"],
                    ["Shift 2", "s2a", "s2b"],
                  ] as const
                ).map(([title, a, b], i) => (
                  <div key={title} className={cn("rounded-lg border border-line p-3", i === 1 && "sm:order-3")}>
                    <div className="mb-2 flex items-center justify-between">
                      <span className="text-[10px] font-medium uppercase tracking-[0.2em] text-slate-500">{title}</span>
                      <span className="text-[11px] tabular-nums text-slate-400">{form[a] && form[b] ? hoursLabel(span(form[a], form[b])) : ""}</span>
                    </div>
                    <label className="mb-2 block">
                      <span className="mb-1 block text-[11px] text-slate-500">{title} starts</span>
                      <Input
                        type="time"
                        value={form[a]}
                        onChange={(e) => {
                          const v = e.target.value;
                          setForm((f) => ({ ...f, [a]: v }) as typeof f);
                        }}
                      />
                    </label>
                    <label className="block">
                      <span className="mb-1 block text-[11px] text-slate-500">{title} ends</span>
                      <Input type="time" value={form[b]} onChange={(e) => setForm((f) => ({ ...f, [b]: e.target.value }) as typeof f)} />
                    </label>
                  </div>
                ))}
                <div className="flex items-center justify-center sm:order-2">
                  <span className="rounded-full border border-dashed border-[#d7aa60] bg-[#faf5ea] px-3 py-1 text-[11px] font-medium text-[#7a5a1f]">Break {hoursLabel(breakMinutes)}</span>
                </div>
              </div>
            )}
            {form.type === "off" && (
              <div className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-5 text-center text-sm text-slate-600" style={STRIPES}>
                No duty on the {form.scope === "day" ? "day" : "days"} you apply this to.
              </div>
            )}

            {form.type !== "off" && (
              <div className="flex flex-wrap items-center gap-x-6 gap-y-1 rounded-lg bg-[#fbf9f5] px-3 py-2 text-xs text-slate-600">
                <span>
                  Working time <b className="font-semibold tabular-nums text-navy">{hoursLabel(formMinutes)}</b>
                </span>
                {form.type === "break" && (
                  <span>
                    Break <b className="font-semibold tabular-nums text-navy">{hoursLabel(breakMinutes)}</b>
                  </span>
                )}
                {form.type === "full" && (
                  <span>
                    Shift <b className="font-semibold tabular-nums text-navy">{BASE_HOURS} h + {form.extra} h</b>
                  </span>
                )}
              </div>
            )}

            {/* Checklist */}
            {form.type !== "off" && (
              <div className="rounded-lg border border-line p-3">
                <div className="mb-2 flex items-center justify-between gap-2">
                  <span className="text-[10px] font-medium uppercase tracking-[0.2em] text-slate-500">Checklist for this shift</span>
                  <button type="button" onClick={() => setManage(true)} className="text-[11px] font-medium text-[#9a7128] underline underline-offset-2">
                    Manage checklists
                  </button>
                </div>
                <select
                  aria-label="Checklist for this shift"
                  value={form.checklist}
                  onChange={(e) => setForm((f) => ({ ...f, checklist: e.target.value }))}
                  className="h-10 w-full rounded-lg border border-line bg-white px-3 text-sm text-navy outline-none focus:border-[#d7aa60]"
                >
                  <option value="">No checklist</option>
                  {(["Day", "Night", "Any"] as const).map((k) => {
                    const list = checklists.filter((c) => c.active !== false && String(c.shift_kind) === k);
                    return list.length ? (
                      <optgroup key={k} label={k === "Any" ? "Any shift" : `${k} shift`}>
                        {list.map((c) => (
                          <option key={c.id} value={c.id}>
                            {String(c.name)}
                          </option>
                        ))}
                      </optgroup>
                    ) : null;
                  })}
                </select>
                {(() => {
                  const c = checklists.find((x) => x.id === form.checklist);
                  if (!c) return <p className="mt-1.5 text-[11px] text-slate-500">The person sees the jobs in My Day and closes each one with a photo.</p>;
                  const jobs = routineOf({ daily_routine: c.items } as Row);
                  return (
                    <ol className="mt-2 max-h-32 space-y-0.5 overflow-y-auto text-xs text-slate-600">
                      {jobs.map((j, i) => (
                        <li key={i} className="flex gap-2">
                          <span className="w-10 shrink-0 tabular-nums text-slate-400">{j.time ?? "—"}</span>
                          {j.text}
                        </li>
                      ))}
                    </ol>
                  );
                })()}
              </div>
            )}

            {/* Apply to + weekly off */}
            <div className="grid gap-4 sm:grid-cols-[1fr_200px]">
              <div>
                <div className="mb-2 text-[10px] font-medium uppercase tracking-[0.2em] text-slate-500">Apply to</div>
                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      ["day", "This day", fmt(edit.date, { day: "numeric", month: "short" })],
                      ["week", "Whole week", `${fmt(weekStart(edit.date), { day: "numeric", month: "short" })} – ${fmt(addDays(weekStart(edit.date), 6), { day: "numeric", month: "short" })}`],
                      ["month", "Whole month", fmt(form.month, { month: "long", year: "numeric" })],
                    ] as const
                  ).map(([k, l, hint]) => (
                    <button key={k} type="button" onClick={() => setForm((f) => ({ ...f, scope: k }))} className={cn("rounded-lg border px-3 py-2 text-left", form.scope === k ? "border-[#d7aa60] bg-[#faf5ea]" : "border-line hover:border-[#d7aa60]")}>
                      <span className={cn("block text-xs", form.scope === k ? "font-semibold text-navy" : "text-slate-700")}>{l}</span>
                      <span className="block text-[11px] text-slate-500">{hint}</span>
                    </button>
                  ))}
                </div>
                {form.scope === "month" && (
                  <div className="mt-2 flex items-center gap-2 rounded-lg border border-[#d7aa60]/60 bg-[#fffaf0] px-2 py-1.5">
                    <span className="pl-1 text-[10px] font-medium uppercase tracking-[0.2em] text-slate-500">Month</span>
                    <button
                      type="button"
                      aria-label="Previous month"
                      onClick={() => setForm((f) => ({ ...f, month: addMonths(f.month, -1) }))}
                      className="ml-auto flex h-8 w-8 items-center justify-center rounded-md text-slate-600 hover:bg-white"
                    >
                      <ChevronLeft className="h-4 w-4" />
                    </button>
                    <select
                      aria-label="Month to fill"
                      value={form.month}
                      onChange={(e) => setForm((f) => ({ ...f, month: e.target.value }))}
                      className="h-8 min-w-[170px] rounded-md border border-line bg-white px-2 text-sm font-medium text-navy outline-none focus:border-[#d7aa60]"
                    >
                      {[...new Set([...monthChoices, form.month])].sort().map((m) => (
                        <option key={m} value={m}>
                          {monthName(m)}
                          {m === monthStart(today) ? " (this month)" : ""}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      aria-label="Next month"
                      onClick={() => setForm((f) => ({ ...f, month: addMonths(f.month, 1) }))}
                      className="flex h-8 w-8 items-center justify-center rounded-md text-slate-600 hover:bg-white"
                    >
                      <ChevronRight className="h-4 w-4" />
                    </button>
                  </div>
                )}
              </div>
              <label className={cn("block", form.scope === "day" && "opacity-50")}>
                <span className="mb-2 block text-[10px] font-medium uppercase tracking-[0.2em] text-slate-500">Weekly off (optional)</span>
                <select
                  value={form.weeklyOff}
                  disabled={form.scope === "day" || form.type === "off"}
                  onChange={(e) => setForm((f) => ({ ...f, weeklyOff: e.target.value }))}
                  className="h-[46px] w-full rounded-lg border border-line bg-white px-3 text-sm text-navy outline-none focus:border-[#d7aa60]"
                >
                  <option value="">No weekly off</option>
                  {WEEKDAYS.map((w, i) => (
                    <option key={w} value={String(i)}>
                      Every {w}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <label className="block">
              <span className="mb-1 block text-[10px] font-medium uppercase tracking-[0.2em] text-slate-500">Note (optional)</span>
              <Input value={form.note} onChange={(e) => setForm((f) => ({ ...f, note: e.target.value }))} placeholder="e.g. Covering for Sunder" />
            </label>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-4">
              <div className="flex items-center gap-3">
                <Button variant="ghost" size="sm" icon={RotateCcw} loading={busy} onClick={() => void save("usual")}>
                  Back to usual
                </Button>
                <span className="text-[11px] text-slate-500">
                  {scopeDays} day{scopeDays > 1 ? "s" : ""}
                  {form.scope !== "day" && form.weeklyOff !== "" && form.type !== "off" ? ` · every ${WEEKDAYS[Number(form.weeklyOff)]} off` : ""}
                </span>
              </div>
              <div className="flex gap-2">
                <Button variant="secondary" onClick={() => setEdit(null)}>
                  Cancel
                </Button>
                <Button loading={busy} onClick={() => void save("save")}>
                  Save shift
                </Button>
              </div>
            </div>
          </div>
        </Dialog>
      )}

      {manage && canEdit && (
        <ChecklistManager
          checklists={checklists}
          onClose={() => setManage(false)}
          onChanged={() => void reloadChecklists()}
        />
      )}

      {people && user.post && <RosterPeople staff={everyone} onClose={() => setPeople(false)} onChanged={() => void reloadStaff()} />}
    </div>
  );
}

/* ---------- who is on the roster ---------- */
const ACCESS_CHOICES = [
  { level: 0, label: "No access" },
  { level: 1, label: "View" },
  { level: 2, label: "Edit" },
] as const;

/**
 * Chairman / Director: who is on the roster, and who may see or change it.
 * Access is the "roster" module of Team access (same rows), so both screens always agree.
 */
function RosterPeople({ staff, onClose, onChanged }: { staff: Row[]; onClose: () => void; onChanged: () => void }) {
  const user = useUser();
  const { toast } = useToast();
  const { rows: access, reload: reloadAccess } = useList("staff-access");
  const { rows: posts } = useList("org-posts");
  const [busyId, setBusyId] = useState<string | null>(null);

  const postEmails = new Set(posts.filter((p) => (p.post === "chairman" || p.post === "director") && p.email).map((p) => String(p.email).toLowerCase()));
  const rowsOf = (sid: string) => access.filter((a) => String(a.staff_id) === sid);

  const toggle = async (s: Row) => {
    setBusyId(s.id);
    try {
      await getStore().update("staff", s.id, { on_roster: !onRoster(s) });
      onChanged();
      toast(`${String(s.name)} ${onRoster(s) ? "taken off" : "added to"} the roster.`, "success");
    } catch (e) {
      toast(`Could not save: ${(e as Error).message}`, "error");
    } finally {
      setBusyId(null);
    }
  };

  const setLevel = async (s: Row, level: number) => {
    setBusyId(s.id);
    try {
      const store = getStore();
      const row = rowsOf(s.id).find((a) => a.module === "roster");
      if (level === 0) {
        if (row) await store.remove("staff-access", row.id);
      } else if (row) await store.update("staff-access", row.id, { level });
      else await store.create("staff-access", { staff_id: s.id, module: "roster", level, created_by: user.staff?.id ?? null });
      await reloadAccess();
      toast("Roster access saved.", "success");
    } catch (e) {
      toast(`Could not save: ${(e as Error).message}`, "error");
    } finally {
      setBusyId(null);
    }
  };

  return (
    <Dialog open wide onClose={onClose} title="Who is on the roster">
      <div className="flex flex-col gap-4">
        <div className="grid gap-2 text-xs text-slate-600 sm:grid-cols-2">
          <div className="rounded-lg border border-line bg-[#fbf9f5] px-3 py-2.5">
            <div className="mb-0.5 font-medium text-navy">On roster</div>
            Their shifts are planned here and shown in their My Day with the coming month. Off = they follow their usual shifts.
          </div>
          <div className="rounded-lg border border-line bg-[#fbf9f5] px-3 py-2.5">
            <div className="mb-0.5 font-medium text-navy">Roster access</div>
            View = can see everyone&apos;s roster · Edit = can change shifts. The Chairman and the Director always have full access.
          </div>
        </div>
        <div className="overflow-x-auto rounded-xl border border-line">
          <div className="grid min-w-[560px] grid-cols-[1fr_90px_220px] items-center gap-3 border-b border-line bg-[#fbf9f5] px-3 py-2 text-[10px] font-medium uppercase tracking-[0.2em] text-slate-500">
            <span>Employee</span>
            <span className="text-center">On roster</span>
            <span className="text-center">Roster access</span>
          </div>
          <ul className="min-w-[560px] divide-y divide-line">
            {byTier(staff, postEmails).flatMap((g) => [
              <li key={`tier-${g.key}`} className="bg-[#f4efe5] px-3 py-1.5 text-[10px] font-semibold uppercase tracking-[0.22em] text-[#7a5a1f]">
                {g.label} <span className="ml-1 font-normal normal-case tracking-normal text-slate-500">· {g.people.length}</span>
              </li>,
              ...g.people.map((s) => {
              const mine = rowsOf(s.id);
              const isPost = !!s.email && postEmails.has(String(s.email).toLowerCase());
              const configured = mine.length > 0;
              const level = Math.min(Number(mine.find((a) => a.module === "roster")?.level ?? 0), 2);
              const on = onRoster(s);
              return (
                <li key={s.id} className="grid grid-cols-[1fr_90px_220px] items-center gap-3 px-3 py-2.5">
                  <div className="flex min-w-0 items-center gap-3">
                    <Avatar name={String(s.name ?? "")} />
                    <div className="min-w-0">
                      <span className="block truncate text-sm font-medium text-navy">{String(s.name)}</span>
                      <span className="block truncate text-xs text-slate-500">{String(s.designation ?? s.role ?? "")}</span>
                    </div>
                  </div>
                  <div className="flex justify-center">
                    <button
                      type="button"
                      role="switch"
                      aria-checked={on}
                      aria-label={`${String(s.name)} on roster`}
                      disabled={busyId === s.id}
                      onClick={() => void toggle(s)}
                      className={cn("relative h-6 w-11 rounded-full transition disabled:opacity-50", on ? "bg-[#9a7128]" : "bg-slate-300")}
                    >
                      <span className={cn("absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all", on ? "left-[22px]" : "left-0.5")} />
                    </button>
                  </div>
                  <div className="flex justify-center">
                    {isPost ? (
                      <span className="inline-flex items-center gap-1.5 rounded-md bg-[#faf5ea] px-2.5 py-1 text-xs font-medium text-[#9a7128]">
                        <ShieldCheck className="h-3.5 w-3.5" /> Full access
                      </span>
                    ) : configured ? (
                      <div role="radiogroup" aria-label={`${String(s.name)} roster access`} className="inline-flex overflow-hidden rounded-lg border border-line">
                        {ACCESS_CHOICES.map((c, i) => (
                          <button
                            key={c.level}
                            type="button"
                            role="radio"
                            aria-checked={level === c.level}
                            disabled={busyId === s.id}
                            onClick={() => void setLevel(s, c.level)}
                            className={cn("min-h-8 px-2.5 text-xs", i > 0 && "border-l border-line", level === c.level ? (c.level === 2 ? "jd-gold-btn font-semibold" : "bg-navy font-medium text-white") : "text-slate-600 hover:bg-slate-50")}
                          >
                            {c.label}
                          </button>
                        ))}
                      </div>
                    ) : (
                      <span className="text-center text-[11px] leading-tight text-slate-500" title="No Team access set for this person, so the old role rules apply. Set them up in Administration → Team access to choose here.">
                        {["manager", "hr"].includes(String(s.role)) ? "Edit" : "View"} (by role)
                        <br />
                        set up in Team access
                      </span>
                    )}
                  </div>
                </li>
              );
            }),
            ])}
          </ul>
        </div>
        <div className="flex justify-end">
          <Button onClick={onClose}>Done</Button>
        </div>
      </div>
    </Dialog>
  );
}

/* ---------- checklists ---------- */
const BLANK_CHECKLIST = { id: "", name: "", shift_kind: "Day", items: "", active: true };

/**
 * Create and edit shift checklists: a name, the kind of shift and the jobs (one per line, optional time).
 * Used by the roster's edit form; the person sees the jobs in My Day and closes each with a photo.
 */
function ChecklistManager({ checklists, onClose, onChanged }: { checklists: Row[]; onClose: () => void; onChanged: () => void }) {
  const user = useUser();
  const { toast } = useToast();
  const [draft, setDraft] = useState<typeof BLANK_CHECKLIST | null>(null);
  const [busy, setBusy] = useState(false);

  const edit = (c: Row) => setDraft({ id: String(c.id), name: String(c.name ?? ""), shift_kind: String(c.shift_kind ?? "Any"), items: String(c.items ?? ""), active: c.active !== false });
  const save = async () => {
    if (!draft) return;
    if (!draft.name.trim()) {
      toast("Give the checklist a name.", "error");
      return;
    }
    if (!draft.items.trim()) {
      toast("Add at least one job.", "error");
      return;
    }
    setBusy(true);
    try {
      const store = getStore();
      const values = { name: draft.name.trim(), shift_kind: draft.shift_kind, items: draft.items.trim(), active: draft.active };
      if (draft.id) await store.update("shift-checklists", draft.id, values);
      else await store.create("shift-checklists", { ...values, created_by: user.staff?.id ?? null });
      onChanged();
      setDraft(null);
      toast("Checklist saved.", "success");
    } catch (e) {
      toast(`Could not save: ${(e as Error).message}`, "error");
    } finally {
      setBusy(false);
    }
  };
  const remove = async () => {
    if (!draft?.id) return;
    if (!window.confirm(`Delete the checklist “${draft.name}”? Days that use it keep their shifts but lose the checklist.`)) return;
    setBusy(true);
    try {
      await getStore().remove("shift-checklists", draft.id);
      onChanged();
      setDraft(null);
      toast("Checklist deleted.", "success");
    } catch (e) {
      toast(`Could not delete: ${(e as Error).message}`, "error");
    } finally {
      setBusy(false);
    }
  };
  const jobs = draft ? routineOf({ daily_routine: draft.items } as Row) : [];

  return (
    <Dialog open wide onClose={onClose} title={draft ? (draft.id ? "Edit checklist" : "New checklist") : "Shift checklists"}>
      {!draft ? (
        <div className="flex flex-col gap-4">
          <p className="text-xs text-slate-500">
            A checklist is the list of jobs for a shift. Pick it when you set someone&apos;s shift in the roster: that day the jobs appear in their My Day, and each one is closed with a photo.
          </p>
          {(["Day", "Night", "Any"] as const).map((k) => {
            const list = checklists.filter((c) => String(c.shift_kind) === k);
            if (!list.length) return null;
            return (
              <div key={k}>
                <div className="mb-1.5 text-[10px] font-semibold uppercase tracking-[0.22em] text-[#7a5a1f]">{k === "Any" ? "Any shift" : `${k} shift`}</div>
                <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line">
                  {list.map((c) => (
                    <li key={c.id}>
                      <button type="button" onClick={() => edit(c)} className="flex w-full items-center gap-3 px-3 py-2.5 text-left hover:bg-[#fdfcf9]">
                        {k === "Night" ? <Moon className="h-4 w-4 text-slate-500" /> : <Sun className="h-4 w-4 text-[#9a7128]" />}
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-medium text-navy">{String(c.name)}</span>
                          <span className="block text-[11px] text-slate-500">
                            {routineOf({ daily_routine: c.items } as Row).length} jobs{c.active === false ? " · not in use" : ""}
                          </span>
                        </span>
                        <Pencil className="h-3.5 w-3.5 text-slate-400" />
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
          {checklists.length === 0 && <p className="rounded-lg border border-dashed border-line px-4 py-6 text-center text-sm text-slate-500">No checklists yet.</p>}
          <div className="flex justify-between gap-2">
            <Button variant="secondary" icon={Plus} onClick={() => setDraft({ ...BLANK_CHECKLIST })}>
              New checklist
            </Button>
            <Button onClick={onClose}>Done</Button>
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          <div className="grid gap-3 sm:grid-cols-[1fr_auto]">
            <label className="block">
              <span className="mb-1 block text-[10px] font-medium uppercase tracking-[0.2em] text-slate-500">Name</span>
              <Input value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} placeholder="e.g. Night shift – Front office" />
            </label>
            <div>
              <span className="mb-1 block text-[10px] font-medium uppercase tracking-[0.2em] text-slate-500">Shift</span>
              <div className="inline-flex overflow-hidden rounded-lg border border-line">
                {(["Day", "Night", "Any"] as const).map((k, i) => (
                  <button key={k} type="button" onClick={() => setDraft({ ...draft, shift_kind: k })} className={cn("h-10 px-3 text-xs", i > 0 && "border-l border-line", draft.shift_kind === k ? "bg-navy font-medium text-white" : "text-slate-600 hover:bg-slate-50")}>
                    {k === "Any" ? "Any" : `${k} shift`}
                  </button>
                ))}
              </div>
            </div>
          </div>
          <label className="block">
            <span className="mb-1 block text-[10px] font-medium uppercase tracking-[0.2em] text-slate-500">Jobs · one per line, time first if it has one</span>
            <textarea
              value={draft.items}
              onChange={(e) => setDraft({ ...draft, items: e.target.value })}
              rows={9}
              placeholder={"21:00 Take handover from day shift\n22:00 Lock main gate and check CCTV\nRound of the property – lights, water, pool"}
              className="w-full rounded-lg border border-line bg-white px-3 py-2 font-mono text-sm leading-relaxed text-navy outline-none focus:border-[#d7aa60]"
            />
          </label>
          {jobs.length > 0 && (
            <div className="rounded-lg border border-line bg-[#fbf9f5] p-3">
              <div className="mb-1.5 text-[10px] font-medium uppercase tracking-[0.2em] text-slate-500">Preview · {jobs.length} jobs, each closed with a photo</div>
              <ol className="space-y-1 text-sm text-navy">
                {jobs.map((j, i) => (
                  <li key={i} className="flex gap-3">
                    <span className="w-12 shrink-0 tabular-nums text-slate-400">{j.time ?? "—"}</span>
                    <span>{j.text}</span>
                  </li>
                ))}
              </ol>
            </div>
          )}
          <label className="flex items-center gap-2 text-sm text-slate-700">
            <input type="checkbox" className="h-4 w-4 accent-[#17140f]" checked={draft.active} onChange={(e) => setDraft({ ...draft, active: e.target.checked })} /> In use (shown in the roster&apos;s list)
          </label>
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-4">
            {draft.id ? (
              <Button variant="ghost" size="sm" icon={Trash2} loading={busy} onClick={() => void remove()}>
                Delete
              </Button>
            ) : (
              <span />
            )}
            <div className="flex gap-2">
              <Button variant="secondary" onClick={() => setDraft(null)}>
                Back
              </Button>
              <Button loading={busy} onClick={() => void save()}>
                Save checklist
              </Button>
            </div>
          </div>
        </div>
      )}
    </Dialog>
  );
}
