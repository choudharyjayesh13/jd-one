"use client";
/**
 * HR → Salaries & pay (/salaries/). For the Chairman, the Director and the owner.
 * Each person's salary for the month, worked out from attendance as it is marked
 * (see compute.ts for the rule), with totals: earned so far, full month, paid, balance.
 */
import { useState } from "react";
import Link from "next/link";
import { useUser } from "@/core/auth/AuthProvider";
import { calendarTodayISO, formatMoney, formatMonth, monthRange } from "@/core/format";
import { listHref, newHref, viewHref } from "@/core/routes";
import { NoAccess } from "@/core/ui/AuthGate";
import { Input } from "@/core/ui/Input";
import { useList } from "@/core/ui/hooks";
import { Loading, PageHeader } from "@/core/ui/misc";
import { cn } from "@/core/ui/cn";
import { useSalaries } from "./compute";

export function canSeeSalaries(user: { post?: string | null; role?: string }) {
  return !!user.post || user.role === "owner";
}

export function SalarySheet() {
  const user = useUser();
  const [month, setMonth] = useState(calendarTodayISO().slice(0, 7));
  const allowed = canSeeSalaries(user);
  const { loading, lines, totals } = useSalaries(month, allowed);
  const { rows: pays } = useList(allowed ? "staff-pay" : null);
  if (!allowed) return <NoAccess />;

  const { days } = monthRange(month);
  const today = calendarTodayISO();
  const current = today.slice(0, 7) === month;
  const past = month < today.slice(0, 7);
  const asOf = current ? `up to ${Number(today.slice(8))} ${formatMonth(month).split(" ")[0]}` : past ? "whole month" : "not started";

  return (
    <div className="space-y-5">
      <PageHeader
        title="Salaries & pay"
        subtitle={`${formatMonth(month)} · from attendance · ${asOf}`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Input type="month" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} className="w-44" />
            <Link href={listHref("staff-pay")} className="rounded-lg border border-line bg-white px-3 py-2 text-sm font-medium text-navy hover:bg-slate-50">
              Set salaries
            </Link>
          </div>
        }
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Tile label={current ? "Salary earned so far" : past ? "Salary for the month" : "Salary earned"} value={formatMoney(totals.earned)} sub={`${totals.people} people`} gold />
        <Tile label="Full month (if present every day left)" value={formatMoney(totals.full)} sub={past ? "month is over" : `${days} days in ${formatMonth(month).split(" ")[0]}`} />
        <Tile label="Already paid / advance" value={formatMoney(totals.paid)} sub="for this month" />
        <Tile label="Balance to pay" value={formatMoney(totals.balance)} sub={totals.balance < 0 ? "paid more than earned" : "earned − paid"} warn={totals.balance < 0} />
      </div>

      {totals.noSalary > 0 && (
        <p className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-2.5 text-sm text-amber-900">
          {totals.noSalary} {totals.noSalary === 1 ? "person has" : "people have"} no salary set, so their pay shows ₹0. Use <b>Set salary</b> on their line.
        </p>
      )}

      {loading ? (
        <Loading />
      ) : (
        <section className="overflow-hidden rounded-xl border border-line bg-white">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1040px] text-sm">
              <thead>
                <tr className="border-b border-line bg-slate-50 text-left text-[11px] uppercase tracking-wide text-slate-500">
                  <th className="sticky left-0 z-10 bg-slate-50 px-4 py-2.5 font-medium">Staff</th>
                  <th className="px-3 py-2.5 text-right font-medium">Monthly salary</th>
                  <th className="px-2 py-2.5 text-center font-medium" title="Present">P</th>
                  <th className="px-2 py-2.5 text-center font-medium" title="Half day">H</th>
                  <th className="px-2 py-2.5 text-center font-medium" title="Off (paid)">O</th>
                  <th className="px-2 py-2.5 text-center font-medium" title="Leave (not paid)">L</th>
                  <th className="px-2 py-2.5 text-center font-medium" title="Absent">A</th>
                  <th className="px-2 py-2.5 text-center font-medium" title="Days gone by with nothing marked">Not marked</th>
                  <th className="px-2 py-2.5 text-center font-medium" title="Checked in but never checked out – not paid until HR fixes the day">No check-out</th>
                  <th className="px-3 py-2.5 text-right font-medium">Paid days</th>
                  <th className="px-3 py-2.5 text-right font-medium">Per day</th>
                  <th className="px-3 py-2.5 text-right font-medium text-navy">Earned so far</th>
                  <th className="px-3 py-2.5 text-right font-medium">Full month</th>
                  <th className="px-3 py-2.5 text-right font-medium">Paid</th>
                  <th className="px-4 py-2.5 text-right font-medium">Balance</th>
                </tr>
              </thead>
              <tbody>
                {lines.map((l) => {
                  const pay = pays.find((p) => p.staff_id === l.staff.id);
                  return (
                    <tr key={String(l.staff.id)} className={cn("border-b border-line/60 last:border-0", l.left && "bg-slate-50/60 text-slate-500")}>
                      <td className={cn("sticky left-0 z-10 px-4 py-2.5", l.left ? "bg-slate-50" : "bg-white")}>
                        <div className="font-medium text-navy">{String(l.staff.name)}</div>
                        <div className="text-xs text-slate-500">
                          {l.left ? `Left ${String(l.staff.left_on ?? "")}` : String(l.staff.designation ?? l.staff.role ?? "")}
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-right tabular-nums">
                        {l.salary ? (
                          formatMoney(l.salary)
                        ) : (
                          <Link href={pay ? viewHref("staff-pay", String(pay.id)) : newHref("staff-pay", { staff_id: l.staff.id })} className="text-xs font-medium text-[#9a7b2f] underline underline-offset-2">
                            Set salary
                          </Link>
                        )}
                      </td>
                      <Num n={l.P} tone="text-emerald-700" />
                      <Num n={l.H} tone="text-amber-700" />
                      <Num n={l.O} tone="text-violet-700" />
                      <Num n={l.L} tone="text-sky-700" />
                      <Num n={l.A} tone="text-rose-700" />
                      <Num n={l.notMarked} tone="text-rose-700" />
                      <Num n={l.noCheckout} tone="text-rose-700" />
                      <td className="px-3 py-2.5 text-right tabular-nums">{l.paidDays}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums text-slate-500">{l.salary ? formatMoney(Math.round(l.rate)) : "—"}</td>
                      <td className="px-3 py-2.5 text-right font-semibold tabular-nums text-navy">{formatMoney(l.earned)}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums">{formatMoney(l.full)}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums">{l.paid ? formatMoney(l.paid) : "—"}</td>
                      <td className={cn("px-4 py-2.5 text-right font-medium tabular-nums", l.balance < 0 && "text-rose-700")}>{formatMoney(l.balance)}</td>
                    </tr>
                  );
                })}
                {lines.length === 0 && (
                  <tr>
                    <td colSpan={15} className="px-4 py-6 text-center text-slate-500">
                      Nobody worked this month.
                    </td>
                  </tr>
                )}
              </tbody>
              {lines.length > 0 && (
                <tfoot>
                  <tr className="border-t-2 border-line bg-slate-50 font-semibold text-navy">
                    <td className="sticky left-0 z-10 bg-slate-50 px-4 py-2.5">Total</td>
                    <td className="px-3 py-2.5 text-right tabular-nums">{formatMoney(lines.reduce((a, l) => a + l.salary, 0))}</td>
                    <td colSpan={9} />
                    <td className="px-3 py-2.5 text-right tabular-nums">{formatMoney(totals.earned)}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums">{formatMoney(totals.full)}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums">{formatMoney(totals.paid)}</td>
                    <td className="px-4 py-2.5 text-right tabular-nums">{formatMoney(totals.balance)}</td>
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        </section>
      )}

      <section className="rounded-xl border border-line bg-white p-4 text-sm text-slate-600">
        <div className="font-semibold text-navy">How it is worked out</div>
        <ul className="mt-2 list-disc space-y-1 pl-5">
          <li>Per day = monthly salary ÷ {days} days in {formatMonth(month).split(" ")[0]}.</li>
          <li>Paid days = Present (Full day) + half of each Half day + Off. Leave, Absent and days not marked are not paid.</li>
          <li>Full day = 8 hours or more between check-in and check-out (both shifts added up); less than 8 hours = Half day. A day with a check-in but no check-out is not paid until it is fixed in HR → Attendance.</li>
          <li>Each day is credited when it is over – today as soon as the person checks out.</li>
          <li>Earned so far = per day × paid days. It goes up each time attendance is marked – mark missing days in HR → Attendance.</li>
          <li>Paid = salary, advance and settlement entered in Accounts → Salaries paid for this month. Incentive and bonus are not counted here.</li>
        </ul>
      </section>
    </div>
  );
}

function Tile({ label, value, sub, gold, warn }: { label: string; value: string; sub?: string; gold?: boolean; warn?: boolean }) {
  return (
    <div className={cn("rounded-xl border bg-white px-4 py-3", gold ? "border-[#c9a54c]" : "border-line")}>
      <div className="text-[11px] uppercase tracking-wide text-slate-500">{label}</div>
      <div className={cn("mt-1 text-2xl font-semibold tabular-nums", warn ? "text-rose-700" : "text-navy")}>{value}</div>
      {sub ? <div className="text-xs text-slate-500">{sub}</div> : null}
    </div>
  );
}

function Num({ n, tone }: { n: number; tone: string }) {
  return <td className={cn("px-2 py-2.5 text-center tabular-nums", n ? tone : "text-slate-300")}>{n}</td>;
}
