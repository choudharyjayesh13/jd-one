"use client";
/** My Day strip for the Chairman / Director: this month's salary so far, from attendance. */
import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { calendarTodayISO, formatMoney, formatMonth } from "@/core/format";
import { useSalaries } from "./compute";

export function SalaryStrip() {
  const month = calendarTodayISO().slice(0, 7);
  const { loading, totals } = useSalaries(month);
  if (loading) return null;
  return (
    <Link href="/salaries/" className="flex flex-wrap items-center gap-x-8 gap-y-2 rounded-2xl border border-[#c9a54c] bg-white px-5 py-4 hover:bg-[#fdf9ef]">
      <div>
        <div className="text-[11px] uppercase tracking-[0.2em] text-slate-500">Salaries · {formatMonth(month)}</div>
        <div className="jd-serif text-2xl font-semibold text-navy">{formatMoney(totals.earned)} <span className="text-sm font-normal text-slate-500">earned so far</span></div>
      </div>
      <Stat label="Full month" value={formatMoney(totals.full)} />
      <Stat label="Paid" value={formatMoney(totals.paid)} />
      <Stat label="Balance" value={formatMoney(totals.balance)} />
      <Stat label="People" value={String(totals.people)} />
      <ChevronRight className="ml-auto h-5 w-5 text-slate-400" />
    </Link>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div className="text-[11px] uppercase tracking-wide text-slate-500">{label}</div>
      <div className="font-semibold tabular-nums text-navy">{value}</div>
    </div>
  );
}
