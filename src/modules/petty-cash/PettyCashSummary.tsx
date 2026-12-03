"use client";
/**
 * Cash-in-hand tiles above the petty cash list: balance per property + this month's movement.
 * Petty cash is only what the accountant enters (Cash in / Cash out). Cash collected from guests
 * (Payments in Cash) is shown on its own line below and is not part of the petty cash balance.
 */
import { calendarTodayISO, currentMonth, formatMoney, monthRange } from "@/core/format";
import { useUser } from "@/core/auth/AuthProvider";
import { Stat } from "@/core/ui/Card";
import { useList } from "@/core/ui/hooks";
import { canCreate } from "@/core/auth/access";
import { getEntity } from "@/core/schema/registry";
import { BulkCashOutButton } from "./BulkCashOut";

export function PettyCashSummary() {
  const user = useUser();
  const unitFilter = user.unitId ? { business_unit_id: user.unitId } : {};
  const { rows } = useList("petty-cash", { filter: unitFilter });
  const { rows: units } = useList("business-units");
  const today = calendarTodayISO();
  const { rows: guestCash } = useList("payments", { filter: { mode: "Cash" }, range: { date: { gte: monthRange(currentMonth()).start, lte: today } } });
  const guestToday = guestCash.filter((p) => String(p.date) === today).reduce((s, p) => s + Number(p.amount ?? 0), 0);
  const guestMonth = guestCash.reduce((s, p) => s + Number(p.amount ?? 0), 0);
  const { start, end } = monthRange(currentMonth());
  const signed = (r: Record<string, unknown>) => (r.kind === "Cash in" ? 1 : -1) * Number(r.amount ?? 0);
  const balance = rows.reduce((s, r) => s + signed(r), 0);
  const month = rows.filter((r) => String(r.date) >= start && String(r.date) <= end);
  const spent = month.filter((r) => r.kind === "Cash out").reduce((s, r) => s + Number(r.amount ?? 0), 0);
  const received = month.filter((r) => r.kind === "Cash in").reduce((s, r) => s + Number(r.amount ?? 0), 0);
  const perUnit = units
    .map((u) => ({ name: String(u.name), bal: rows.filter((r) => r.business_unit_id === u.id).reduce((s, r) => s + signed(r), 0) }))
    .filter((u) => u.bal !== 0);
  const canAdd = canCreate(user.role, getEntity("petty-cash"));
  return (
    <>
    {canAdd && (
      <div className="mb-3 flex justify-end">
        <BulkCashOutButton />
      </div>
    )}
    <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
      <Stat label="Cash in hand" value={formatMoney(balance)} tone={balance < 0 ? "bad" : "good"} hint={perUnit.length > 1 ? perUnit.map((u) => `${u.name}: ${formatMoney(u.bal)}`).join(" · ") : undefined} />
      <Stat label="Spent this month" value={formatMoney(spent)} />
      <Stat label="Received this month" value={formatMoney(received)} />
      <Stat label="Entries this month" value={month.length} />
    </div>
    <div className="mb-4 flex flex-wrap items-center gap-x-6 gap-y-1 rounded-xl border border-dashed border-line bg-white px-4 py-2.5 text-sm">
      <span className="text-[10px] font-medium uppercase tracking-[0.2em] text-slate-500">Cash collected from guests · not in petty cash</span>
      <span>
        Today <b className="tabular-nums text-navy">{formatMoney(guestToday)}</b>
      </span>
      <span>
        This month <b className="tabular-nums text-navy">{formatMoney(guestMonth)}</b>
      </span>
      <span className="text-xs text-slate-500">If this cash is handed to the accountant, enter it as a Cash in.</span>
    </div>
    </>
  );
}
