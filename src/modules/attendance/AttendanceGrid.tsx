"use client";
/**
 * Month grid: rows = staff, columns = days. Tapping a cell cycles
 * blank → P → A → H → L → O (off) → blank and saves immediately.
 * Chairman / Director / HR (anyone with Attendance "edit" access): tapping a cell opens the day instead –
 * status, check-in and check-out time (and shift 2) for any date, e.g. when someone forgot to punch.
 * "Check-out missing" lists everyone who checked in and never checked out, to add the time in one tap.
 * The database works out the hours and Full / Half day, and the salary picks it up at once.
 * The Director's changes go to the Chairman's "Director changes" list (database trigger).
 * Everyone who works here is listed, including group people (JD Group HQ), because everyone's salary runs on it.
 */
import { useMemo, useState } from "react";
import { AlertTriangle, Plus } from "lucide-react";
import { moduleLevel } from "@/core/auth/access";
import { computeSalaries, openPunch } from "@/modules/salaries/compute";
import Link from "next/link";
import { getStore } from "@/core/data";
import { currentMonth, formatDate, formatMoney, formatMonth, monthRange, calendarTodayISO } from "@/core/format";
import { useUser } from "@/core/auth/AuthProvider";
import { listHref } from "@/core/routes";
import { Field, Input, Select, Textarea } from "@/core/ui/Input";
import { Button } from "@/core/ui/Button";
import { Dialog } from "@/core/ui/Dialog";
import type { Row } from "@/core/schema/types";
import { useList } from "@/core/ui/hooks";
import { Loading, PageHeader } from "@/core/ui/misc";
import { useToast } from "@/core/ui/Toast";
import { cn } from "@/core/ui/cn";
import { ATTENDANCE_STATUSES, ATTENDANCE_LABELS } from "./entity";

const CYCLE = ["", ...ATTENDANCE_STATUSES];
const cellTone: Record<string, string> = { P: "bg-emerald-100 text-emerald-800", A: "bg-red-100 text-red-800", H: "bg-amber-100 text-amber-800", L: "bg-sky-100 text-sky-800", O: "bg-violet-100 text-violet-800" };

export function AttendanceGrid() {
  const user = useUser();
  const { toast } = useToast();
  const [month, setMonth] = useState(currentMonth());
  const [unit, setUnit] = useState(user.unitId ?? "");
  const { start, end, days } = monthRange(month);
  const { rows: units } = useList("business-units");
  const { rows: allStaff, loading } = useList("staff", { filter: { active: true }, sort: { field: "name", dir: "asc" } });
  // Group-level people (Director and others under "JD Group HQ") work across properties: show them under
  // every property's grid in their own section, so their attendance can be marked from any property.
  const hqIds = new Set(units.filter((u) => /\bhq\b|head ?office/i.test(String(u.name ?? ""))).map((u) => String(u.id)));
  const staff = allStaff.filter((s) => !unit || s.business_unit_id === unit);
  const hqStaff = unit && !hqIds.has(unit) ? allStaff.filter((s) => hqIds.has(String(s.business_unit_id ?? ""))) : [];
  const hqName = String(units.find((u) => hqIds.has(String(u.id)))?.name ?? "JD Group HQ");
  const { rows: entries, reload } = useList("attendance", { range: { date: { gte: start, lte: end } } });
  // Chairman / Director: salary earned so far beside each person, updated as days are marked.
  const showPay = !!user.post || user.role === "owner";
  const { rows: pays } = useList(showPay ? "staff-pay" : null);
  const { rows: salaryPaid } = useList(showPay ? "salary-payments" : null, { filter: { salary_month: month } });
  const earnedBy = useMemo(() => {
    const m = new Map<string, { earned: number; salary: number }>();
    if (showPay) for (const l of computeSalaries(month, allStaff, pays, entries, salaryPaid).lines) m.set(String(l.staff.id), { earned: l.earned, salary: l.salary });
    return m;
  }, [showPay, month, allStaff, pays, entries, salaryPaid]);
  const today = calendarTodayISO();

  const byKey = useMemo(() => new Map(entries.map((e) => [`${e.staff_id}|${e.date}`, e])), [entries]);
  const dayList = Array.from({ length: days }, (_, i) => `${month}-${String(i + 1).padStart(2, "0")}`);

  const [editing, setEditing] = useState<{ staff: Row; date: string } | null>(null);
  // HR = anyone the Chairman gave Attendance "edit" (or full) access in Team access.
  const canFix = !!user.post || user.role === "owner" || (moduleLevel("attendance") ?? 0) >= 2;
  const tap = (s: Row, date: string) => (canFix ? setEditing({ staff: s, date }) : void cycle(String(s.id), date));
  const visibleIds = new Set([...staff, ...hqStaff].map((s) => String(s.id)));
  const missingOut = entries
    .filter((e) => visibleIds.has(String(e.staff_id)) && openPunch(e) && String(e.date) < today)
    .sort((a, b) => String(b.date).localeCompare(String(a.date)));
  const cycle = async (staffId: string, date: string) => {
    const existing = byKey.get(`${staffId}|${date}`);
    const next = CYCLE[(CYCLE.indexOf(String(existing?.status ?? "")) + 1) % CYCLE.length];
    try {
      const store = getStore();
      if (!next && existing) await store.remove("attendance", existing.id);
      else if (existing) await store.update("attendance", existing.id, { status: next });
      else await store.create("attendance", { staff_id: staffId, date, status: next, created_by: (user.staff?.id as string) ?? null });
      await reload();
    } catch (e) {
      toast((e as Error).message, "error");
    }
  };

  const totals = (staffId: string) => {
    const t: Record<string, number> = { P: 0, A: 0, H: 0, L: 0, O: 0 };
    for (const d of dayList) {
      const s = String(byKey.get(`${staffId}|${d}`)?.status ?? "");
      if (s in t) t[s]++;
    }
    return t;
  };

  return (
    <div>
      <PageHeader
        title="Attendance grid"
        subtitle={
          <>
            {formatMonth(month)} · {canFix ? "tap a cell to set the day and its check-in / check-out times." : "tap a cell to cycle P → A → H → L → O."}{" "}
            <Link href={listHref("attendance")} className="underline">
              List view
            </Link>
          </>
        }
        actions={
          <>
            <Input type="month" value={month} onChange={(e) => setMonth(e.target.value)} className="w-auto" />
            {!user.unitId && (
              <Select value={unit} onChange={(e) => setUnit(e.target.value)} className="w-auto">
                <option value="">All units</option>
                {units.map((u) => (
                  <option key={u.id} value={u.id}>
                    {String(u.name)}
                  </option>
                ))}
              </Select>
            )}
          </>
        }
      />
      {canFix && missingOut.length > 0 && (
        <section className="mb-4 rounded-xl border border-amber-300 bg-amber-50 p-4">
          <h2 className="flex items-center gap-2 text-sm font-semibold text-amber-900">
            <AlertTriangle className="h-4 w-4" /> Check-out missing · {missingOut.length}
          </h2>
          <p className="mb-2 text-xs text-amber-800">Inhone check-in kiya par check-out nahi. Jab tak check-out nahi daloge, ye din salary mein nahi judega.</p>
          <ul className="divide-y divide-amber-200">
            {missingOut.map((e) => {
              const s = allStaff.find((x) => x.id === e.staff_id);
              if (!s) return null;
              return (
                <li key={e.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                  <span>
                    <b className="font-medium text-navy">{String(s.name)}</b>
                    <span className="text-slate-600">
                      {" "}
                      · {formatDate(String(e.date))} · in {timeOf(e.checked_out_at ? e.shift2_in_at : e.checked_in_at) || "—"}
                      {e.checked_out_at ? " (shift 2)" : ""}
                    </span>
                  </span>
                  <Button size="sm" icon={Plus} onClick={() => setEditing({ staff: s, date: String(e.date) })}>
                    Check-out daalo
                  </Button>
                </li>
              );
            })}
          </ul>
        </section>
      )}
      <div className="mb-2 flex flex-wrap gap-3 text-xs text-slate-600">
        {ATTENDANCE_STATUSES.map((s) => (
          <span key={s} className="inline-flex items-center gap-1">
            <span className={cn("inline-block h-4 w-4 rounded text-center text-[10px] font-semibold leading-4", cellTone[s])}>{s}</span> {ATTENDANCE_LABELS[s]}
          </span>
        ))}
      </div>
      {loading ? (
        <Loading />
      ) : (
        <div className="overflow-x-auto rounded-xl border border-line bg-white shadow-sm">
          <table className="text-xs">
            <thead>
              <tr>
                <th className="sticky left-0 z-10 bg-slate-50 px-3 py-2 text-left font-semibold text-slate-600">Staff</th>
                {dayList.map((d) => (
                  <th key={d} className={cn("min-w-[30px] px-0.5 py-2 text-center font-medium text-slate-500", d === today && "bg-gold/20 text-navy")}>
                    {Number(d.slice(8))}
                  </th>
                ))}
                <th className="px-2 py-2 text-center font-semibold text-slate-600">P/A/H/L/O</th>
                {showPay && <th className="whitespace-nowrap px-3 py-2 text-right font-semibold text-slate-600">Salary so far</th>}
              </tr>
            </thead>
            <tbody>
              {[...staff, ...(hqStaff.length ? [null] : []), ...hqStaff].map((s) => {
                if (!s)
                  return (
                    <tr key="hq-head" className="border-t-2 border-line bg-slate-50">
                      <td className="sticky left-0 z-10 bg-slate-50 px-3 py-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500">{hqName}</td>
                      <td colSpan={days + 1 + (showPay ? 1 : 0)} />
                    </tr>
                  );
                const t = totals(s.id);
                return (
                  <tr key={s.id} className="border-t border-line">
                    <td className="sticky left-0 z-10 whitespace-nowrap bg-white px-3 py-1 font-medium text-navy">{String(s.name)}</td>
                    {dayList.map((d) => {
                      const st = String(byKey.get(`${s.id}|${d}`)?.status ?? "");
                      return (
                        <td key={d} className="p-0.5 text-center">
                          <button type="button" onClick={() => tap(s, d)} className={cn("h-7 w-7 rounded text-[11px] font-semibold", st ? cellTone[st] : "bg-slate-50 text-slate-300 hover:bg-slate-100", d > today && "opacity-60")} aria-label={`${s.name} ${d}`}>
                            {st || "·"}
                          </button>
                        </td>
                      );
                    })}
                    <td className="whitespace-nowrap px-2 text-center tabular-nums text-slate-600">
                      {t.P}/{t.A}/{t.H}/{t.L}/{t.O}
                    </td>
                    {showPay && (
                      <td className="whitespace-nowrap px-3 text-right tabular-nums">
                        {earnedBy.get(String(s.id))?.salary ? (
                          <Link href="/salaries/" className="font-semibold text-navy hover:underline">
                            {formatMoney(earnedBy.get(String(s.id))?.earned ?? 0)}
                          </Link>
                        ) : (
                          <span className="text-xs text-slate-400">no salary set</span>
                        )}
                      </td>
                    )}
                  </tr>
                );
              })}
              {staff.length === 0 && hqStaff.length === 0 && (
                <tr>
                  <td colSpan={days + 2 + (showPay ? 1 : 0)} className="px-3 py-6 text-center text-slate-500">
                    No active staff{unit ? " in this unit" : ""}. Add them under Staff.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}
      {editing && (
        <DayDialog
          staff={editing.staff}
          date={editing.date}
          entry={byKey.get(`${editing.staff.id}|${editing.date}`) ?? null}
          byStaffId={(user.staff?.id as string) ?? null}
          byName={user.name}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            void reload();
          }}
        />
      )}
    </div>
  );
}

const timeOf = (iso: unknown) => (iso ? new Date(String(iso)).toLocaleTimeString("en-GB", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit" }) : "");
const stamp = (date: string, hhmm: string) => (hhmm ? new Date(`${date}T${hhmm}:00+05:30`).toISOString() : null);
/** Out time on the same day, or the next day when it is earlier than the in time (night shift). */
const outStamp = (date: string, inHHMM: string, outHHMM: string) => {
  if (!outHHMM) return null;
  const t = new Date(`${date}T${outHHMM}:00+05:30`);
  if (inHHMM && outHHMM <= inHHMM) t.setUTCDate(t.getUTCDate() + 1);
  return t.toISOString();
};
const mins = (date: string, a: string, b: string) => {
  const x = stamp(date, a), y = outStamp(date, a, b);
  return x && y ? Math.max(0, Math.round((new Date(y).getTime() - new Date(x).getTime()) / 60000)) : 0;
};
const hm = (m: number) => `${Math.floor(m / 60)}h ${m % 60}m`;

/**
 * Chairman / Director / HR: one person's day – status, check-in and check-out (and shift 2) – for any date.
 * Hours and Full / Half day (8h+) are worked out by the database; the salary follows straight away.
 */
function DayDialog({ staff, date, entry, byStaffId, byName, onClose, onSaved }: { staff: Row; date: string; entry: Row | null; byStaffId: string | null; byName: string; onClose: () => void; onSaved: () => void }) {
  const { toast, confirm } = useToast();
  const [status, setStatus] = useState(String(entry?.status ?? "P"));
  const [inT, setInT] = useState(timeOf(entry?.checked_in_at));
  const [outT, setOutT] = useState(timeOf(entry?.checked_out_at));
  const [in2, setIn2] = useState(timeOf(entry?.shift2_in_at));
  const [out2, setOut2] = useState(timeOf(entry?.shift2_out_at));
  const [two, setTwo] = useState(!!(entry?.shift2_in_at || entry?.shift2_out_at));
  const [remarks, setRemarks] = useState(String(entry?.remarks ?? "").replace(/\s*\[(Fixed|Updated) by [^\]]*\]\s*$/, ""));
  const [busy, setBusy] = useState(false);
  const working = status === "P" || status === "H";
  const total = working ? mins(date, inT, outT) + (two ? mins(date, in2, out2) : 0) : 0;
  const complete = working && !!inT && !!outT && (!two || !in2 || !!out2);
  const save = async (clear = false) => {
    if (!clear && working && outT && !inT) return toast("Check-out ke saath check-in time bhi daalo", "error");
    if (!clear && working && inT && outT && outT <= inT && !(await confirm(`Check-out ${outT} is before check-in ${inT}. Save it as the next morning (night shift)?`, "Save"))) return;
    setBusy(true);
    try {
      const store = getStore();
      if (clear) {
        if (entry) await store.remove("attendance", entry.id);
      } else {
        const tag = `[Fixed by ${byName} · ${new Date().toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" })}]`;
        const v = {
          status,
          checked_in_at: working ? stamp(date, inT) : null,
          checked_out_at: working ? outStamp(date, inT, outT) : null,
          shift2_in_at: working && two ? stamp(date, in2) : null,
          shift2_out_at: working && two ? outStamp(date, in2, out2) : null,
          remarks: [remarks.trim(), tag].filter(Boolean).join(" "),
        };
        if (entry) await store.update("attendance", entry.id, v);
        else await store.create("attendance", { staff_id: staff.id, date, created_by: byStaffId, ...v });
      }
      toast(clear ? `${String(staff.name)} · ${formatDate(date)} cleared` : `${String(staff.name)} · ${formatDate(date)} saved${complete ? ` · ${hm(total)} · ${total >= 480 ? "Full day" : "Half day"} – salary updated` : ""}`, "success");
      onSaved();
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open onClose={onClose} title={`${String(staff.name)} · ${formatDate(date)}`}>
      <div className="flex flex-col gap-4">
        <Field label="Day" plain>
          <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
            {ATTENDANCE_STATUSES.map((st) => (
              <button key={st} type="button" onClick={() => setStatus(st)} className={cn("rounded-lg border px-2 py-2 text-sm font-medium", status === st ? "border-navy bg-navy text-white" : "border-line bg-white text-navy")}>
                {ATTENDANCE_LABELS[st] ?? st}
              </button>
            ))}
          </div>
        </Field>
        {working && (
          <>
            <div className="grid grid-cols-2 gap-3">
              <Field label={two ? "Shift 1 · check-in" : "Check-in time"}>
                <Input type="time" value={inT} onChange={(e) => setInT(e.target.value)} />
              </Field>
              <Field label={two ? "Shift 1 · check-out" : "Check-out time"}>
                <Input type="time" value={outT} onChange={(e) => setOutT(e.target.value)} />
              </Field>
            </div>
            {two ? (
              <div className="grid grid-cols-2 gap-3">
                <Field label="Shift 2 · check-in">
                  <Input type="time" value={in2} onChange={(e) => setIn2(e.target.value)} />
                </Field>
                <Field label="Shift 2 · check-out">
                  <Input type="time" value={out2} onChange={(e) => setOut2(e.target.value)} />
                </Field>
              </div>
            ) : (
              <button type="button" onClick={() => setTwo(true)} className="self-start text-xs text-[#9a7128] underline underline-offset-2">
                + Break shift (shift 2 ka time bhi daalna hai)
              </button>
            )}
            <p className={cn("rounded-lg px-3 py-2 text-sm", complete ? (total >= 480 ? "bg-emerald-50 text-emerald-800" : "bg-amber-50 text-amber-800") : "bg-slate-50 text-slate-600")}>
              {complete
                ? `${hm(total)} kaam · ${total >= 480 ? "Full day" : "Half day (8 ghante se kam)"} · salary mein judega`
                : inT
                  ? "Check-out time daalo – tabhi ye din salary mein judega"
                  : "Check-in aur check-out time daalo"}
            </p>
          </>
        )}
        <Field label="Remark (optional)">
          <Textarea rows={2} value={remarks} onChange={(e) => setRemarks(e.target.value)} placeholder="e.g. Check-out bhool gaya, 7 baje gaya tha" />
        </Field>
        <p className="text-[11px] text-slate-500">Save karne par likha jayega: “Fixed by {byName}”.</p>
        <div className="flex flex-wrap justify-between gap-2">
          {entry ? (
            <Button variant="secondary" disabled={busy} onClick={() => void save(true)}>
              Clear day
            </Button>
          ) : (
            <span />
          )}
          <div className="flex gap-2">
            <Button variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button loading={busy} onClick={() => void save()}>
              Save
            </Button>
          </div>
        </div>
      </div>
    </Dialog>
  );
}
