"use client";
/**
 * My Day → "My salary": what the signed-in person has earned this month, credited day by day.
 * A day is credited once it is over (today: as soon as they check out). Full day = 8 h or more
 * between check-in and check-out, less = Half day. No check-out = not paid until HR fixes it.
 * Same numbers as HR → Salaries & pay (computeSalaries).
 */
import { useState } from "react";
import { ChevronDown, ChevronUp, IndianRupee } from "lucide-react";
import type { Row } from "@/core/schema/types";
import { calendarTodayISO, formatMoney, formatMonth, monthRange } from "@/core/format";
import { useList } from "@/core/ui/hooks";
import { cn } from "@/core/ui/cn";
import { computeSalaries, openPunch } from "./compute";

const STATUS: Record<string, { label: string; tone: string }> = {
  P: { label: "Full day", tone: "bg-emerald-50 text-emerald-700" },
  H: { label: "Half day", tone: "bg-amber-50 text-amber-700" },
  O: { label: "Off (paid)", tone: "bg-violet-50 text-violet-700" },
};
const hm = (m: number | null) => (m == null ? "" : `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, "0")}m`);
const dayLabel = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });

export function MyEarnings({ me, profile, pay }: { me: string | null; profile: Row; pay: Row | null }) {
  const today = calendarTodayISO();
  const month = today.slice(0, 7);
  const { start, end } = monthRange(month);
  const [all, setAll] = useState(false);
  const { rows: attendance } = useList(me ? "attendance" : null, { filter: { staff_id: me }, range: { date: { gte: start, lte: end } } });
  const { rows: payments } = useList(me ? "salary-payments" : null, { filter: { staff_id: me, salary_month: month } });
  if (!me || !profile?.id) return null;

  const { lines } = computeSalaries(month, [profile], pay ? [pay] : [], attendance, payments, today);
  const line = lines[0];
  if (!line) return null;
  const att = attendance.find((a) => String(a.date) === today) ?? null;
  const credited = line.credits.find((c) => c.date === today) ?? null;
  const shown = all ? line.credits : line.credits.slice(0, 5);

  return (
    <section className="overflow-hidden rounded-2xl border border-[#d7aa60]/60 bg-white shadow-sm">
      <header className="flex flex-wrap items-start justify-between gap-4 px-5 pt-5 sm:px-6">
        <div className="flex items-start gap-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-full bg-[#faf3e3] text-[#9a7128]">
            <IndianRupee className="h-5 w-5" />
          </span>
          <div>
            <div className="text-[11px] uppercase tracking-[0.2em] text-slate-500">My salary · {formatMonth(month)}</div>
            <div className="jd-serif text-3xl font-semibold leading-tight text-navy">
              {formatMoney(line.earned)} <span className="text-sm font-normal text-slate-500">earned so far</span>
            </div>
            <div className="text-xs text-slate-500">Only you can see this</div>
          </div>
        </div>
        <dl className="grid grid-cols-3 gap-x-6 gap-y-1 text-right text-xs">
          <div>
            <dt className="uppercase tracking-wide text-slate-500">Per day</dt>
            <dd className="font-semibold tabular-nums text-navy">{line.salary ? formatMoney(Math.round(line.rate)) : "—"}</dd>
          </div>
          <div>
            <dt className="uppercase tracking-wide text-slate-500">Paid days</dt>
            <dd className="font-semibold tabular-nums text-navy">{line.paidDays}</dd>
          </div>
          <div>
            <dt className="uppercase tracking-wide text-slate-500">Full month</dt>
            <dd className="font-semibold tabular-nums text-navy">{formatMoney(line.full)}</dd>
          </div>
        </dl>
      </header>

      {/* Today */}
      <div className="mx-5 mt-4 rounded-xl border border-line bg-[#fbf9f5] px-4 py-3 text-sm sm:mx-6">
        {!line.salary ? (
          <span className="text-slate-600">Your salary is not set yet – the office will add it.</span>
        ) : credited ? (
          <span className="text-navy">
            Today credited <b className="font-semibold text-emerald-700">+{formatMoney(credited.amount)}</b> · {STATUS[credited.status]?.label ?? credited.status}
            {credited.minutes != null ? ` · worked ${hm(credited.minutes)}` : ""}
          </span>
        ) : openPunch(att) ? (
          <span className="text-navy">On duty now – today&apos;s pay is credited when you <b className="font-semibold">check out</b>. 8 hours or more = Full day, less = Half day.</span>
        ) : (
          <span className="text-slate-600">Today is credited after you check in and check out. Both are needed.</span>
        )}
      </div>

      {line.noCheckout > 0 && (
        <p className="mx-5 mt-3 rounded-lg border border-rose-200 bg-rose-50 px-4 py-2 text-xs text-rose-800 sm:mx-6">
          {line.noCheckout} day{line.noCheckout > 1 ? "s" : ""} this month {line.noCheckout > 1 ? "have" : "has"} a check-in but no check-out, so {line.noCheckout > 1 ? "they are" : "it is"} not paid. Ask HR to correct {line.noCheckout > 1 ? "them" : "it"}.
        </p>
      )}

      {/* Daily credits */}
      <div className="px-5 pb-2 pt-4 sm:px-6">
        <div className="mb-2 text-[10px] font-medium uppercase tracking-[0.2em] text-slate-500">Daily credits</div>
        {line.credits.length === 0 ? (
          <p className="pb-3 text-sm text-slate-500">Nothing credited yet this month.</p>
        ) : (
          <ul className="divide-y divide-line">
            {shown.map((c) => (
              <li key={c.date} className="flex items-center gap-3 py-2 text-sm">
                <span className="w-28 shrink-0 text-slate-600">{c.date === today ? "Today" : dayLabel(c.date)}</span>
                <span className={cn("rounded-md px-2 py-0.5 text-[11px] font-medium", STATUS[c.status]?.tone ?? "bg-slate-100 text-slate-600")}>{STATUS[c.status]?.label ?? c.status}</span>
                <span className="text-xs tabular-nums text-slate-500">{hm(c.minutes)}</span>
                <span className="ml-auto font-semibold tabular-nums text-emerald-700">+{formatMoney(c.amount)}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
      {line.credits.length > 5 && (
        <button type="button" onClick={() => setAll((v) => !v)} className="flex w-full items-center justify-center gap-1 border-t border-line py-2.5 text-xs font-medium uppercase tracking-[0.18em] text-[#9a7128] hover:bg-slate-50">
          {all ? (
            <>
              Show fewer <ChevronUp className="h-4 w-4" />
            </>
          ) : (
            <>
              All {line.credits.length} days <ChevronDown className="h-4 w-4" />
            </>
          )}
        </button>
      )}
    </section>
  );
}
