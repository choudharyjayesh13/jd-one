"use client";
/**
 * HR → Shift roster (/roster/). Every staff member's shifts, a week or a month at a glance.
 * A day follows the person's usual shifts (set on their staff record) unless it is changed
 * here – to other timings or a day off. My Day shows each person today's shift and their
 * coming month from this roster.
 *
 * Who may change it (3 Dec 2026): the Chairman and the Director, and anyone given
 * "Shift roster" at Edit in Team access (also set from "Who is on the roster" below).
 * People not set up in Team access keep the old rule (owner, manager, hr).
 * The database enforces the same rule (jdone.can_edit_roster()).
 *
 * Who is on it: the Chairman/Director switch people on or off (staff.on_roster).
 */
import { leaveOn } from "@/modules/leave/entity";
import { useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, Users } from "lucide-react";
import { getStore } from "@/core/data";
import type { Row } from "@/core/schema/types";
import { useUser } from "@/core/auth/AuthProvider";
import { moduleLevel } from "@/core/auth/access";
import { addDays, calendarTodayISO } from "@/core/format";
import { useList } from "@/core/ui/hooks";
import { useToast } from "@/core/ui/Toast";
import { Button } from "@/core/ui/Button";
import { Dialog } from "@/core/ui/Dialog";
import { Field, Input } from "@/core/ui/Input";
import { Loading, PageHeader } from "@/core/ui/misc";
import { NoAccess } from "@/core/ui/AuthGate";
import { cn } from "@/core/ui/cn";
import { pretty, shiftsOf } from "@/modules/attendance/shifts";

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
export const dayName = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
const monthName = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-IN", { month: "long", year: "numeric", timeZone: "UTC" });
const dayNum = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-IN", { weekday: "narrow", day: "numeric", timeZone: "UTC" });
export const shortTime = (t: string) => pretty(t).replace(":00", "").replace(" ", "");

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

/** Can the signed-in person change the roster? Same rule as jdone.can_edit_roster() in the database. */
export function useCanEditRoster(): { canEdit: boolean; canView: boolean } {
  const user = useUser();
  const lvl = moduleLevel("roster");
  const canEdit = !!user.post || (lvl === null ? ["owner", "manager", "hr"].includes(user.role) : lvl >= 2);
  const canView = canEdit || lvl === null || lvl >= 1;
  return { canEdit, canView };
}

const ACCESS_CHOICES = [
  { level: 0, label: "No access" },
  { level: 1, label: "View" },
  { level: 2, label: "Edit" },
] as const;

export function Roster() {
  const user = useUser();
  const { toast } = useToast();
  const { canEdit, canView } = useCanEditRoster();
  const [mode, setMode] = useState<"week" | "month">("week");
  const [start, setStart] = useState(weekStart(calendarTodayISO()));
  const [month, setMonth] = useState(monthStart(calendarTodayISO()));
  const days = useMemo(
    () => (mode === "week" ? Array.from({ length: 7 }, (_, i) => addDays(start, i)) : Array.from({ length: daysInMonth(month) }, (_, i) => addDays(month, i))),
    [mode, start, month],
  );
  const first = days[0];
  const last = days[days.length - 1];
  const { rows: staffRows, loading, reload: reloadStaff } = useList("staff", { filter: { active: true }, sort: { field: "name", dir: "asc" } });
  const { rows: roster, error, reload } = useList("shift-roster", { range: { date: { gte: first, lte: last } } });
  const { rows: leaves } = useList("leave-requests", { filter: { status: "Approved" }, range: { date_to: { gte: first } } });
  const [edit, setEdit] = useState<{ staff: Row; date: string; row: Row | null } | null>(null);
  const [form, setForm] = useState({ off: false, s1a: "", s1b: "", s2a: "", s2b: "", note: "", all: false });
  const [busy, setBusy] = useState(false);
  const [people, setPeople] = useState(false);

  if (!canView) return <NoAccess />;

  const everyone = staffRows.filter((s) => s.role !== "owner");
  const staff = everyone.filter(onRoster);
  const offRoster = everyone.filter((s) => !onRoster(s));
  const cell = (sid: string, date: string) => roster.find((r) => String(r.staff_id) === sid && String(r.date) === date) ?? null;

  const open = (s: Row, date: string) => {
    if (!canEdit) return;
    const row = cell(s.id, date);
    const sh = shiftsForDay(s, row);
    setForm({ off: sh.off, s1a: sh.s1[0], s1b: sh.s1[1], s2a: sh.s2[0], s2b: sh.s2[1], note: String(row?.note ?? ""), all: false });
    setEdit({ staff: s, date, row });
  };

  const save = async (kind: "save" | "usual") => {
    if (!edit) return;
    setBusy(true);
    try {
      const store = getStore();
      const targets = form.all ? days : [edit.date];
      for (const date of targets) {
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
      toast("Roster saved.", "success");
    } catch (e) {
      toast(`Could not save: ${(e as Error).message}`, "error");
    } finally {
      setBusy(false);
    }
  };

  const today = calendarTodayISO();
  const isWeek = mode === "week";
  const label = isWeek ? `${dayName(first)} – ${dayName(last)}` : monthName(month);
  const step = (n: number) => (isWeek ? setStart(addDays(start, 7 * n)) : setMonth(addMonths(month, n)));
  const atCurrent = isWeek ? start === weekStart(today) : month === monthStart(today);

  return (
    <div>
      <PageHeader
        title="Shift roster"
        subtitle={canEdit ? "Each person's shifts, day by day · tap a day to change it" : "Each person's shifts, day by day · view only"}
        actions={
          user.post ? (
            <Button variant="secondary" size="sm" icon={Users} onClick={() => setPeople(true)}>
              Who is on the roster
            </Button>
          ) : undefined
        }
      />
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div role="tablist" aria-label="Roster view" className="mr-2 inline-flex overflow-hidden rounded-lg border border-line">
          {(["week", "month"] as const).map((m) => (
            <button key={m} type="button" role="tab" aria-selected={mode === m} onClick={() => setMode(m)} className={cn("px-3 py-1.5 text-sm", mode === m ? "bg-navy text-white" : "text-slate-600 hover:bg-slate-50")}>
              {m === "week" ? "Week" : "Month"}
            </button>
          ))}
        </div>
        <Button variant="secondary" size="sm" aria-label={isWeek ? "Previous week" : "Previous month"} onClick={() => step(-1)}>
          <ChevronLeft className="h-4 w-4" />
        </Button>
        <span className="text-sm font-medium text-navy">{label}</span>
        <Button variant="secondary" size="sm" aria-label={isWeek ? "Next week" : "Next month"} onClick={() => step(1)}>
          <ChevronRight className="h-4 w-4" />
        </Button>
        {!atCurrent && (
          <Button variant="ghost" size="sm" onClick={() => (isWeek ? setStart(weekStart(today)) : setMonth(monthStart(today)))}>
            {isWeek ? "This week" : "This month"}
          </Button>
        )}
      </div>
      {error && <p className="mb-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">The roster table is not in the database yet – everyone follows their usual shifts. Run the latest database update to make changes.</p>}
      {loading ? (
        <Loading />
      ) : (
        <div className="overflow-x-auto rounded-xl border border-line bg-white">
          <table className={cn("w-full text-sm", isWeek ? "min-w-[960px]" : "min-w-[1500px]")}>
            <thead>
              <tr className="border-b border-line bg-slate-50 text-left text-xs text-slate-500">
                <th className="sticky left-0 z-10 bg-slate-50 px-3 py-2 font-medium">Staff</th>
                {days.map((d) => (
                  <th key={d} className={cn("py-2 text-center font-medium", isWeek ? "px-2" : "px-0.5", d === today && "text-navy")}>
                    {isWeek ? dayName(d) : dayNum(d)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {staff.length === 0 && (
                <tr>
                  <td colSpan={days.length + 1} className="px-3 py-6 text-center text-sm text-slate-500">
                    Nobody is on the roster. {user.post ? "Use “Who is on the roster” to add people." : ""}
                  </td>
                </tr>
              )}
              {staff.map((s) => (
                <tr key={s.id} className="border-b border-line last:border-0">
                  <td className="sticky left-0 z-10 bg-white px-3 py-2">
                    <span className="block font-medium text-navy">{String(s.name)}</span>
                    <span className="block text-xs text-slate-500">{String(s.designation ?? "")}</span>
                  </td>
                  {days.map((d) => {
                    const sh = shiftsForDay(s, cell(s.id, d));
                    const lv = leaveOn(leaves, s.id, d);
                    const pad = isWeek ? "px-1.5 py-1.5" : "px-0.5 py-1";
                    if (lv)
                      return (
                        <td key={d} className={cn(pad, "text-center")}>
                          <span title={String(lv.reason ?? "")} className="block w-full rounded-md border border-amber-200 bg-amber-50 px-1 py-1.5 text-[11px] font-medium leading-tight text-amber-800">
                            {String(lv.kind) === "Half day" ? (isWeek ? "Half day" : "½") : isWeek ? "On leave" : "L"}
                          </span>
                        </td>
                      );
                    return (
                      <td key={d} className={cn(pad, "text-center")}>
                        <button
                          type="button"
                          disabled={!canEdit}
                          onClick={() => open(s, d)}
                          title={`${String(s.name)} · ${dayName(d)}${sh.off ? " · Off" : ` · ${pretty(sh.s1[0])}–${pretty(sh.s1[1])}, ${pretty(sh.s2[0])}–${pretty(sh.s2[1])}`}`}
                          className={cn(
                            "w-full rounded-md border leading-tight",
                            isWeek ? "px-1.5 py-1.5 text-[11px]" : "px-0.5 py-1 text-[10px]",
                            sh.off ? "border-slate-200 bg-slate-100 text-slate-500" : sh.changed ? "border-[#d4bf96] bg-[#faf5ea] text-navy" : "border-transparent text-slate-600 hover:border-line",
                          )}
                        >
                          {sh.off ? (
                            "Off"
                          ) : (
                            <>
                              {shortTime(sh.s1[0])}
                              {isWeek ? `–${shortTime(sh.s1[1])}` : ""}
                              <br />
                              {isWeek ? `${shortTime(sh.s2[0])}–` : ""}
                              {shortTime(sh.s2[1])}
                            </>
                          )}
                        </button>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="mt-3 text-xs text-slate-500">
        Plain = usual shifts from the staff record · gold = changed for that day · grey = day off{isWeek ? "" : " · month view shows when the day starts and ends"}.
        {offRoster.length > 0 && <> Not on the roster (usual shifts): {offRoster.map((s) => String(s.name)).join(", ")}.</>}
      </p>

      {edit && (
        <Dialog open onClose={() => setEdit(null)} title={`${String(edit.staff.name)} · ${dayName(edit.date)}`}>
          <div className="flex flex-col gap-4">
            <label className="flex items-center gap-2 text-sm text-navy">
              <input type="checkbox" className="h-4 w-4 accent-[#17140f]" checked={form.off} onChange={(e) => setForm((f) => ({ ...f, off: e.target.checked }))} /> Day off
            </label>
            {!form.off && (
              <div className="grid grid-cols-2 gap-3">
                <Field label="Shift 1 starts">
                  <Input type="time" value={form.s1a} onChange={(e) => setForm((f) => ({ ...f, s1a: e.target.value }))} />
                </Field>
                <Field label="Shift 1 ends">
                  <Input type="time" value={form.s1b} onChange={(e) => setForm((f) => ({ ...f, s1b: e.target.value }))} />
                </Field>
                <Field label="Shift 2 starts">
                  <Input type="time" value={form.s2a} onChange={(e) => setForm((f) => ({ ...f, s2a: e.target.value }))} />
                </Field>
                <Field label="Shift 2 ends">
                  <Input type="time" value={form.s2b} onChange={(e) => setForm((f) => ({ ...f, s2b: e.target.value }))} />
                </Field>
              </div>
            )}
            <Field label="Note (optional)">
              <Input value={form.note} onChange={(e) => setForm((f) => ({ ...f, note: e.target.value }))} placeholder="e.g. Covering for Sunder" />
            </Field>
            <label className="flex items-center gap-2 text-sm text-slate-700">
              <input type="checkbox" className="h-4 w-4 accent-[#17140f]" checked={form.all} onChange={(e) => setForm((f) => ({ ...f, all: e.target.checked }))} /> {isWeek ? "Apply to the whole week" : `Apply to all of ${monthName(month)}`}
            </label>
            <div className="flex flex-wrap justify-end gap-2">
              {edit.row && (
                <Button variant="ghost" loading={busy} onClick={() => void save("usual")}>
                  Back to usual shifts
                </Button>
              )}
              <Button variant="secondary" onClick={() => setEdit(null)}>
                Cancel
              </Button>
              <Button loading={busy} onClick={() => void save("save")}>
                Save
              </Button>
            </div>
          </div>
        </Dialog>
      )}

      {people && user.post && <RosterPeople staff={everyone} onClose={() => setPeople(false)} onChanged={() => void reloadStaff()} />}
    </div>
  );
}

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
      <div className="flex flex-col gap-3">
        <p className="text-xs text-slate-500">
          <b>On roster</b>: their shifts are planned here and shown in their My Day with the coming month. Off = they follow their usual shifts.
          <br />
          <b>Roster access</b>: View = can see everyone&apos;s roster · Edit = can change shifts. The Chairman and the Director can always change it.
        </p>
        <ul className="divide-y divide-line rounded-xl border border-line">
          {staff.map((s) => {
            const mine = rowsOf(s.id);
            const isPost = !!s.email && postEmails.has(String(s.email).toLowerCase());
            const configured = mine.length > 0;
            const level = Number(mine.find((a) => a.module === "roster")?.level ?? 0);
            return (
              <li key={s.id} className="flex flex-wrap items-center gap-3 px-3 py-2.5">
                <div className="min-w-[160px] flex-1">
                  <span className="block text-sm font-medium text-navy">{String(s.name)}</span>
                  <span className="block text-xs text-slate-500">{String(s.designation ?? s.role ?? "")}</span>
                </div>
                <label className="flex items-center gap-2 text-xs text-slate-700">
                  <input type="checkbox" className="h-4 w-4 accent-[#17140f]" checked={onRoster(s)} disabled={busyId === s.id} onChange={() => void toggle(s)} /> On roster
                </label>
                {isPost ? (
                  <span className="rounded-md bg-[#faf5ea] px-2 py-1 text-xs text-[#9a7128]">Full access</span>
                ) : configured ? (
                  <div role="radiogroup" aria-label={`${String(s.name)} roster access`} className="inline-flex overflow-hidden rounded-md border border-line">
                    {ACCESS_CHOICES.map((c) => (
                      <button
                        key={c.level}
                        type="button"
                        role="radio"
                        aria-checked={Math.min(level, 2) === c.level}
                        disabled={busyId === s.id}
                        onClick={() => void setLevel(s, c.level)}
                        className={cn("px-2 py-1 text-xs", Math.min(level, 2) === c.level ? "bg-navy text-white" : "text-slate-600 hover:bg-slate-50")}
                      >
                        {c.label}
                      </button>
                    ))}
                  </div>
                ) : (
                  <span className="text-xs text-slate-500" title="This person has no Team access set, so the old role rules apply. Set them up in Administration → Team access to choose here.">
                    {["manager", "hr"].includes(String(s.role)) ? "Edit (by role)" : "View (by role)"} · set up in Team access
                  </span>
                )}
              </li>
            );
          })}
        </ul>
        <div className="flex justify-end">
          <Button variant="secondary" onClick={onClose}>
            Done
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
