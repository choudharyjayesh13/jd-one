"use client";
/**
 * Accounts → Payments: guest money, kept apart from petty cash (Jayesh 3 Dec 2026).
 * Cash from guests goes straight to the admin team; it is never part of petty cash.
 * Today and this month, by mode (Cash, UPI, Card, Bank, OTA).
 */
import { calendarTodayISO, currentMonth, formatMoney, monthRange } from "@/core/format";
import { useUser } from "@/core/auth/AuthProvider";
import { useList } from "@/core/ui/hooks";
import { cn } from "@/core/ui/cn";

const MODES = ["Cash", "UPI", "Card", "Bank", "OTA"];

export function PaymentsSummary() {
  useUser();
  const today = calendarTodayISO();
  const { start } = monthRange(currentMonth());
  const { rows } = useList("payments", { range: { date: { gte: start, lte: today } } });
  const sum = (rs: typeof rows) => rs.reduce((s, r) => s + Number(r.amount ?? 0), 0);
  const todayRows = rows.filter((r) => String(r.date) === today);
  return (
    <div className="mb-4 grid gap-3 lg:grid-cols-2">
      {(
        [
          ["Guest payments today", todayRows],
          ["Guest payments this month", rows],
        ] as const
      ).map(([title, list]) => (
        <section key={title} className="rounded-xl border border-line bg-white p-4 shadow-[0_1px_2px_rgba(23,20,15,0.04)]">
          <div className="flex items-baseline justify-between">
            <div className="text-[10px] uppercase tracking-[0.18em] text-slate-500">{title}</div>
            <div className="jd-serif text-2xl font-semibold tabular-nums text-navy">{formatMoney(sum([...list]))}</div>
          </div>
          <div className="mt-2 flex flex-wrap gap-2">
            {MODES.map((m) => {
              const v = sum(list.filter((r) => r.mode === m));
              return (
                <span key={m} className={cn("rounded-md border px-2 py-1 text-xs tabular-nums", m === "Cash" ? "border-[#d7aa60] bg-[#faf5ea] text-navy" : "border-line text-slate-600", !v && "opacity-50")}>
                  {m} <b>{formatMoney(v)}</b>
                </span>
              );
            })}
          </div>
          {title.endsWith("today") && <p className="mt-2 text-[11px] text-slate-500">Guest cash goes to the admin team – it is not part of petty cash.</p>}
        </section>
      ))}
    </div>
  );
}
