/**
 * Salary from attendance, month by month.
 *   Per-day rate = monthly salary ÷ days in the month.
 *   Paid days    = Present + ½ × Half day + Off (weekly / granted off is paid).
 *   Leave and Absent are not paid. A day nobody marked is not paid either (shown as "Not marked").
 *   Check-in AND check-out (Jayesh 3 Dec 2026): a day with a check-in but no check-out is not paid
 *   ("No check-out") until HR fixes it. Full day / Half day follows the hours worked (8 h or more =
 *   Full day), set by the database when the person checks out (jdone.attendance_day_status).
 *   Each day is credited once it is over: today counts as soon as the person has checked out.
 *   Earned so far = rate × paid days (up to today).
 *   Full month    = earned so far + rate × the days still to come (if the person is present on all of them).
 *   Balance       = earned so far − salary / advance already paid for that month.
 * Monthly salary comes from Salaries & pay settings (fixed salary; incentive is not included).
 */
import { useList } from "@/core/ui/hooks";
import { calendarTodayISO, monthRange } from "@/core/format";
import type { Row } from "@/core/schema/types";

export type SalaryLine = {
  staff: Row;
  salary: number;
  rate: number;
  P: number;
  H: number;
  O: number;
  L: number;
  A: number;
  notMarked: number;
  paidDays: number;
  earned: number;
  full: number;
  paid: number;
  balance: number;
  left: boolean;
  /** Past days checked in but never checked out: not paid. */
  noCheckout: number;
  /** Checked in today and not out yet: credited after check-out. */
  onDuty: boolean;
  /** Each credited day, newest first. */
  credits: { date: string; status: string; amount: number; minutes: number | null }[];
};

const hasPunch = (a: Row) => !!(a.checked_in_at || a.shift2_in_at);
/** Inside a shift: punched in and not out. */
export const openPunch = (a: Row | null | undefined) => !!a && ((!!a.checked_in_at && !a.checked_out_at) || (!!a.shift2_in_at && !a.shift2_out_at));

export type SalaryTotals = { earned: number; full: number; paid: number; balance: number; people: number; noSalary: number };

const PAID_KINDS = ["Salary", "Advance", "Settlement"];

export function computeSalaries(month: string, staff: Row[], pays: Row[], attendance: Row[], payments: Row[], today = calendarTodayISO()): { lines: SalaryLine[]; totals: SalaryTotals } {
  const { start, end, days } = monthRange(month);
  const lastDone = today < start ? "" : today > end ? end : today; // the last day that has happened
  const lines: SalaryLine[] = [];
  for (const s of staff) {
    const left = String(s.left_on ?? "");
    const joined = String(s.joined_on ?? "");
    // Only people in the company now; anyone removed or gone is left out of the sheet.
    const worksThisMonth = s.active === true && (!joined || joined <= end);
    if (!worksThisMonth) continue;
    const pay = pays.find((p) => p.staff_id === s.id);
    const salary = Number(pay?.fixed_salary ?? pay?.monthly_salary ?? s.salary ?? 0) || 0;
    const rate = salary / days;
    const from = joined && joined > start ? joined : start;
    const to = left && left < end ? left : end;
    const mine = attendance.filter((a) => a.staff_id === s.id && String(a.date) >= from && String(a.date) <= to);
    // Days up to today decide what is earned; days already marked ahead (an approved off or leave) count for the full month.
    const c = { P: 0, H: 0, O: 0, L: 0, A: 0 } as Record<string, number>;
    const worth = (st: string) => (st === "P" || st === "O" ? 1 : st === "H" ? 0.5 : 0);
    let aheadPaid = 0;
    let noCheckout = 0;
    let onDuty = false;
    const credits: SalaryLine["credits"] = [];
    for (const a of mine) {
      const st = String(a.status);
      if (!(st in c)) continue;
      const date = String(a.date);
      if (!lastDone || date > lastDone) {
        aheadPaid += worth(st);
        continue;
      }
      // Checked in, not out: today it is still running; an earlier day is not paid.
      if ((st === "P" || st === "H") && hasPunch(a) && openPunch(a)) {
        if (date === today) {
          onDuty = true;
          aheadPaid += 1;
        } else noCheckout++;
        continue;
      }
      // Today's off / leave / absence is credited once the day is over.
      if (date === today && !hasPunch(a) && st !== "P" && st !== "H") {
        aheadPaid += worth(st);
        continue;
      }
      c[st]++;
      if (worth(st)) credits.push({ date, status: st, amount: Math.round(rate * worth(st)), minutes: a.worked_minutes == null ? null : Number(a.worked_minutes) });
    }
    credits.sort((x, y) => y.date.localeCompare(x.date));
    const marked = new Set(mine.filter((a) => String(a.date) <= lastDone).map((a) => String(a.date)));
    let passed = 0;
    let ahead = 0;
    for (let d = new Date(`${from}T00:00:00Z`); d.toISOString().slice(0, 10) <= to; d.setUTCDate(d.getUTCDate() + 1)) {
      const day = d.toISOString().slice(0, 10);
      if (lastDone && day <= lastDone) passed++;
      else if (!mine.some((a) => String(a.date) === day)) ahead++;
    }
    const paidDays = c.P + c.H / 2 + c.O;
    const earned = Math.round(rate * paidDays);
    const full = Math.round(rate * (paidDays + aheadPaid + ahead));
    const paid = payments.filter((p) => p.staff_id === s.id && PAID_KINDS.includes(String(p.kind ?? "Salary"))).reduce((a, p) => a + Number(p.amount ?? 0), 0);
    lines.push({ staff: s, salary, rate, P: c.P, H: c.H, O: c.O, L: c.L, A: c.A, notMarked: Math.max(passed - marked.size, 0), paidDays, earned, full, paid, balance: earned - paid, left: !s.active, noCheckout, onDuty, credits });
  }
  lines.sort((a, b) => Number(a.left) - Number(b.left) || b.salary - a.salary || String(a.staff.name).localeCompare(String(b.staff.name)));
  const totals: SalaryTotals = {
    earned: lines.reduce((a, l) => a + l.earned, 0),
    full: lines.reduce((a, l) => a + l.full, 0),
    paid: lines.reduce((a, l) => a + l.paid, 0),
    balance: lines.reduce((a, l) => a + l.balance, 0),
    people: lines.length,
    noSalary: lines.filter((l) => !l.salary).length,
  };
  return { lines, totals };
}

/** Everything the salary sheet needs for one month, kept live. */
export function useSalaries(month: string, enabled = true) {
  const { start, end } = monthRange(month);
  const { rows: staff, loading: l1 } = useList(enabled ? "staff" : null, { sort: { field: "name", dir: "asc" } });
  const { rows: pays, loading: l2 } = useList(enabled ? "staff-pay" : null);
  const { rows: attendance, loading: l3 } = useList(enabled ? "attendance" : null, { range: { date: { gte: start, lte: end } } });
  const { rows: payments, loading: l4 } = useList(enabled ? "salary-payments" : null, { filter: { salary_month: month } });
  const loading = l1 || l2 || l3 || l4;
  return { loading, ...computeSalaries(month, staff, pays, attendance, payments) };
}
