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
import { CalendarDays, CalendarOff, ChevronLeft, ChevronRight, Clock3, Moon, Pencil, Printer, RotateCcw, Search, ShieldCheck, Sun, Users } from "lucide-react";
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
import { pretty, shiftsOf } from "@/modules/attendance/shifts";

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
export function shiftsForDay(staff: Row | null | undefined, roster: Row | null | undefined) {
  const usual = shiftsOf(staff);
  if (!roster) return { off: false, changed: false, ...usual };
  if (roster.off) return { off: true, changed: true, ...usual };
  const r = shiftsOf({ ...staff, ...Object.fromEntries(["shift1_start", "shift1_end", "shift2_start", "shift2_end"].map((k) => [k, roster[k] || staff?.[k]])) } as Row);
  return { off: false, changed: true, ...r };
}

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
type Scope = "day" | "weekday" | "all";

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
  const [edit, setEdit] = useState<{ staff: Row; date: string; row: Row | null } | null>(null);
  const [form, setForm] = useState({ off: false, s1a: "", s1b: "", s2a: "", s2b: "", note: "", scope: "day" as Scope });
  const [busy, setBusy] = useState(false);
  const [people, setPeople] = useState(false);

  if (!canView) return <NoAccess />;

  const isWeek = mode === "week";
  const everyone = staffRows.filter((s) => s.role !== "owner");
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
    setForm({ off: sh.off, s1a: sh.s1[0], s1b: sh.s1[1], s2a: sh.s2[0], s2b: sh.s2[1], note: String(row?.note ?? ""), scope: "day" });
    setEdit({ staff: s, date, row });
  };

  const targetsFor = (date: string, scope: Scope) => (scope === "all" ? days : scope === "weekday" ? days.filter((d) => weekdayOf(d) === weekdayOf(date)) : [date]);

  const save = async (kind: "save" | "usual") => {
    if (!edit) return;
    if (kind === "save" && !form.off && (!form.s1a || !form.s1b)) {
      toast("Enter when Shift 1 starts and ends.", "error");
      return;
    }
    setBusy(true);
    try {
      const store = getStore();
      for (const date of targetsFor(edit.date, form.scope)) {
        const row = cell(edit.staff.id, date);
        if (kind === "usual") {
          if (row) await store.remove("shift-roster", row.id);
          continue;
        }
        const payload = { staff_id: edit.staff.id, date, off: form.off, shift1_start: form.off ? null : form.s1a, shift1_end: form.off ? null : form.s1b, shift2_start: form.off ? null : form.s2a || null, shift2_end: form.off ? null : form.s2b || null, note: form.note.trim() || null };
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
  const formMinutes = form.off ? 0 : dayMinutes([form.s1a, form.s1b], [form.s2a, form.s2b]);
  const scopeDays = edit ? targetsFor(edit.date, form.scope).length : 0;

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
              {staff.map((s) => {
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
                      const tip = `${String(s.name)} · ${dayName(d)}${sh.off ? " · Day off" : ` · ${pretty(sh.s1[0])}–${pretty(sh.s1[1])}, ${pretty(sh.s2[0])}–${pretty(sh.s2[1])} · ${hoursLabel(minutes)}`}${row?.note ? ` · ${String(row.note)}` : ""}`;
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
                                      <span className={cn("rounded px-1 text-[9px] font-semibold uppercase tracking-[0.14em]", KIND[k].chip)}>{KIND[k].label}</span>
                                      <span className="text-[10px] tabular-nums text-slate-400">{hoursLabel(minutes)}</span>
                                    </span>
                                    <span className="text-[11px] font-medium tabular-nums leading-tight text-navy">
                                      {clock(sh.s1[0])}–{clock(sh.s1[1])}
                                    </span>
                                    <span className="text-[11px] tabular-nums leading-tight text-slate-600">
                                      {clock(sh.s2[0])}–{clock(sh.s2[1])}
                                    </span>
                                  </span>
                                ) : (
                                  <span className="flex min-w-0 flex-1 flex-col items-center justify-center py-1 text-[10px] tabular-nums leading-tight">
                                    <span className="font-medium text-navy">{shortTime(sh.s1[0])}</span>
                                    <span className="text-slate-500">{shortTime(sh.s2[1])}</span>
                                  </span>
                                )}
                              </>
                            )}
                            {sh.changed && <span className="absolute right-1 top-1 h-1.5 w-1.5 rounded-full bg-[#ee8122]" aria-hidden="true" />}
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
              })}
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
            {KIND[k].label} shift {k === "early" ? "(starts before 8 am)" : k === "day" ? "(starts 8 am – noon)" : "(starts after noon)"}
          </span>
        ))}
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
        <Dialog open onClose={() => setEdit(null)} title="Edit shift">
          <div className="flex flex-col gap-5">
            <div className="flex items-center gap-3 rounded-lg border border-line bg-[#fbf9f5] px-3 py-2.5">
              <Avatar name={String(edit.staff.name ?? "")} />
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-medium text-navy">{String(edit.staff.name)}</div>
                <div className="truncate text-xs text-slate-500">
                  {fmt(edit.date, { weekday: "long", day: "numeric", month: "long" })} · usual {clock(usual.s1[0])}–{clock(usual.s1[1])}, {clock(usual.s2[0])}–{clock(usual.s2[1])}
                </div>
              </div>
            </div>

            <div>
              <div className="mb-2 text-[10px] font-medium uppercase tracking-[0.2em] text-slate-500">Quick set</div>
              <div className="flex flex-wrap gap-2">
                <button type="button" onClick={() => setForm((f) => ({ ...f, off: false, s1a: usual.s1[0], s1b: usual.s1[1], s2a: usual.s2[0], s2b: usual.s2[1] }))} className="rounded-lg border border-line px-3 py-1.5 text-xs text-navy hover:border-[#d7aa60]">
                  Usual shifts
                </button>
                <button type="button" onClick={() => setForm((f) => ({ ...f, off: false, s2a: "", s2b: "" }))} className="rounded-lg border border-line px-3 py-1.5 text-xs text-navy hover:border-[#d7aa60]">
                  Single shift
                </button>
                <button type="button" onClick={() => setForm((f) => ({ ...f, off: !f.off }))} className={cn("rounded-lg border px-3 py-1.5 text-xs", form.off ? "border-navy bg-navy text-white" : "border-line text-navy hover:border-[#d7aa60]")}>
                  Day off
                </button>
              </div>
            </div>

            {!form.off && (
              <div className="grid gap-3 sm:grid-cols-2">
                {(
                  [
                    ["Shift 1", "s1a", "s1b"],
                    ["Shift 2", "s2a", "s2b"],
                  ] as const
                ).map(([title, a, b]) => (
                  <div key={title} className="rounded-lg border border-line p-3">
                    <div className="mb-2 flex items-center justify-between">
                      <span className="text-[10px] font-medium uppercase tracking-[0.2em] text-slate-500">{title}</span>
                      <span className="text-[11px] tabular-nums text-slate-400">{form[a] && form[b] ? hoursLabel(span(form[a], form[b])) : title === "Shift 2" ? "optional" : ""}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <Input type="time" aria-label={`${title} starts`} value={form[a]} onChange={(e) => setForm((f) => ({ ...f, [a]: e.target.value }) as typeof f)} />
                      <span className="text-slate-400">–</span>
                      <Input type="time" aria-label={`${title} ends`} value={form[b]} onChange={(e) => setForm((f) => ({ ...f, [b]: e.target.value }) as typeof f)} />
                    </div>
                  </div>
                ))}
              </div>
            )}

            <label className="block">
              <span className="mb-1 block text-[10px] font-medium uppercase tracking-[0.2em] text-slate-500">Note (optional)</span>
              <Input value={form.note} onChange={(e) => setForm((f) => ({ ...f, note: e.target.value }))} placeholder="e.g. Covering for Sunder" />
            </label>

            <div>
              <div className="mb-2 text-[10px] font-medium uppercase tracking-[0.2em] text-slate-500">Apply to</div>
              <div className="grid gap-2 sm:grid-cols-3">
                {(
                  [
                    ["day", "This day only"],
                    ["weekday", `Every ${fmt(edit.date, { weekday: "long" })}`],
                    ["all", isWeek ? "Whole week" : `All of ${fmt(month, { month: "long" })}`],
                  ] as const
                ).map(([k, l]) => (
                  <button key={k} type="button" onClick={() => setForm((f) => ({ ...f, scope: k }))} className={cn("rounded-lg border px-3 py-2 text-left text-xs", form.scope === k ? "border-[#d7aa60] bg-[#faf5ea] font-medium text-navy" : "border-line text-slate-600 hover:border-[#d7aa60]")}>
                    {l}
                  </button>
                ))}
              </div>
              <p className="mt-1.5 text-[11px] text-slate-500">
                {scopeDays} day{scopeDays > 1 ? "s" : ""} in this {isWeek ? "week" : "month"} · {form.off ? "day off" : `${hoursLabel(formMinutes)} a day`}
              </p>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-4">
              {edit.row ? (
                <Button variant="ghost" size="sm" icon={RotateCcw} loading={busy} onClick={() => void save("usual")}>
                  Back to usual
                </Button>
              ) : (
                <span />
              )}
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
            {staff.map((s) => {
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
            })}
          </ul>
        </div>
        <div className="flex justify-end">
          <Button onClick={onClose}>Done</Button>
        </div>
      </div>
    </Dialog>
  );
}
