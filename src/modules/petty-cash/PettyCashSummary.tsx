"use client";
/**
 * Accounts → Petty cash, month by month (Jayesh 3 Dec 2026).
 * Petty cash is only what the accountant enters: Cash in (petty cash the admin team gives, by bank or
 * cash) and Cash out (spends). Guest payments go straight to the admin team (Accounts → Payments) and
 * never appear here. Each month stands on its own – nothing is carried over from earlier months:
 * received from admin, spent, and the balance of that month, with Cash in and Cash out listed apart.
 * A saved entry is final: only the Chairman / Director change it; others send an edit request.
 */
import Link from "next/link";
import { useMemo, useState } from "react";
import { ArrowDownLeft, ArrowUpRight, Camera, ChevronLeft, ChevronRight } from "lucide-react";
import { useRouter } from "next/navigation";
import { calendarTodayISO, formatMoney, formatMonth, monthRange } from "@/core/format";
import { useUser } from "@/core/auth/AuthProvider";
import { canCreate } from "@/core/auth/access";
import { getEntity } from "@/core/schema/registry";
import type { Row } from "@/core/schema/types";
import { newHref, viewHref } from "@/core/routes";
import { useList } from "@/core/ui/hooks";
import { Button } from "@/core/ui/Button";
import { Loading } from "@/core/ui/misc";
import { cn } from "@/core/ui/cn";
import { BulkCashOutButton } from "./BulkCashOut";

const shiftMonth = (m: string, n: number) => {
  const [y, mo] = m.split("-").map(Number);
  const d = new Date(Date.UTC(y, mo - 1 + n, 1));
  return d.toISOString().slice(0, 7);
};
const dayLabel = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
const amt = (r: Row) => Number(r.amount ?? 0);

export function PettyCashSummary() {
  const user = useUser();
  const unitFilter = user.unitId ? { business_unit_id: user.unitId } : {};
  const { rows, loading } = useList("petty-cash", { filter: unitFilter, sort: { field: "date", dir: "asc" } });
  const { rows: units } = useList("business-units");
  const { rows: staff } = useList("staff");
  const thisMonth = calendarTodayISO().slice(0, 7);
  const [month, setMonth] = useState(thisMonth);
  const [unit, setUnit] = useState("");
  const canAdd = canCreate(user.role, getEntity("petty-cash"));
  const router = useRouter();

  const mine = unit ? rows.filter((r) => String(r.business_unit_id) === unit) : rows;
  const { start, end } = monthRange(month);
  const inMonth = mine.filter((r) => String(r.date) >= start && String(r.date) <= end);
  const cashIn = inMonth.filter((r) => r.kind === "Cash in");
  const cashOut = inMonth.filter((r) => r.kind === "Cash out");
  const totalIn = cashIn.reduce((s, r) => s + amt(r), 0);
  const totalOut = cashOut.reduce((s, r) => s + amt(r), 0);
  const balance = totalIn - totalOut;
  const months = useMemo(() => {
    const set = new Set<string>([thisMonth, ...rows.map((r) => String(r.date).slice(0, 7))]);
    return [...set].sort().reverse();
  }, [rows, thisMonth]);
  const name = (id: unknown) => String(staff.find((s) => s.id === id)?.name ?? "");

  return (
    <div>
      {/* Toolbar */}
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div className="flex items-center rounded-lg border border-line bg-white">
          <button type="button" aria-label="Previous month" onClick={() => setMonth(shiftMonth(month, -1))} className="flex h-9 w-9 items-center justify-center text-slate-600 hover:bg-slate-50">
            <ChevronLeft className="h-4 w-4" />
          </button>
          <select value={month} onChange={(e) => setMonth(e.target.value)} aria-label="Month" className="h-9 border-x border-line bg-white px-3 text-sm font-medium text-navy outline-none">
            {[...new Set([month, ...months])].sort().reverse().map((m) => (
              <option key={m} value={m}>
                {formatMonth(m)}
              </option>
            ))}
          </select>
          <button type="button" aria-label="Next month" disabled={month >= thisMonth} onClick={() => setMonth(shiftMonth(month, 1))} className="flex h-9 w-9 items-center justify-center text-slate-600 hover:bg-slate-50 disabled:opacity-30">
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>
        {!user.unitId && units.length > 1 && (
          <select value={unit} onChange={(e) => setUnit(e.target.value)} aria-label="Property" className="h-9 rounded-lg border border-line bg-white px-3 text-sm text-navy outline-none">
            <option value="">All properties</option>
            {units.map((u) => (
              <option key={u.id} value={u.id}>
                {String(u.name)}
              </option>
            ))}
          </select>
        )}
        {canAdd && (
          <div className="ml-auto flex flex-wrap gap-2">
            <Button variant="secondary" icon={ArrowDownLeft} onClick={() => router.push(newHref("petty-cash", { kind: "Cash in", payment_mode: "Bank transfer", purpose: "Petty cash from admin team" }))}>
              Cash in
            </Button>
            <Button variant="secondary" icon={ArrowUpRight} onClick={() => router.push(newHref("petty-cash", { kind: "Cash out" }))}>
              Cash out
            </Button>
            <BulkCashOutButton />
          </div>
        )}
      </div>

      {/* Month summary */}
      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Tile label="Cash in · from admin team" value={totalIn} hint={`${cashIn.length} entries`} tone="in" />
        <Tile label="Cash out · spent" value={totalOut} hint={`${cashOut.length} entries`} tone="out" />
        <Tile label={`Balance · ${formatMonth(month)}`} value={balance} hint="cash in − cash out, this month only" strong />
        <Tile label="Entries" value={inMonth.length} hint={`${inMonth.filter((r) => r.receipt).length} with bill photo`} count />
      </div>

      {loading ? (
        <Loading />
      ) : (
        <div className="grid gap-5 xl:grid-cols-2">
          <Ledger title="Cash in · from admin team" tone="in" rows={cashIn} total={totalIn} name={name} empty="No petty cash received from the admin team this month." />
          <Ledger title="Cash out" tone="out" rows={cashOut} total={totalOut} name={name} empty="No spends this month." />
        </div>
      )}
      <p className="mt-4 text-[11px] text-slate-500">
        Petty cash is only what the accountant enters: Cash in = petty cash given by the admin team (bank or cash), Cash out = spends. Guest payments go straight to the admin team (Accounts → Payments) and are never part of petty cash. Each month stands on its own; nothing is carried over. A saved entry is final – the Chairman or Director can change it; others send an edit request from the entry.
      </p>
    </div>
  );
}

function Tile({ label, value, hint, tone, strong, count }: { label: string; value: number; hint?: string; tone?: "in" | "out"; strong?: boolean; count?: boolean }) {
  return (
    <div className={cn("rounded-xl border bg-white px-4 py-3.5 shadow-[0_1px_2px_rgba(23,20,15,0.04)]", strong ? "border-[#d7aa60]" : "border-line")}>
      <div className="text-[10px] uppercase tracking-[0.18em] text-slate-500">{label}</div>
      <div className={cn("jd-serif text-2xl font-semibold tabular-nums", tone === "in" ? "text-emerald-700" : tone === "out" ? "text-rose-700" : value < 0 ? "text-rose-700" : "text-navy")}>
        {tone === "in" ? "+" : tone === "out" ? "−" : ""}
        {count ? value : formatMoney(tone ? Math.abs(value) : value)}
      </div>
      {hint && <div className="text-[11px] text-slate-500">{hint}</div>}
    </div>
  );
}

function Ledger({ title, tone, rows, total, name, empty }: { title: string; tone: "in" | "out"; rows: Row[]; total: number; name: (id: unknown) => string; empty: string }) {
  const sorted = [...rows].sort((a, b) => String(b.date).localeCompare(String(a.date)) || String(b.created_at ?? "").localeCompare(String(a.created_at ?? "")));
  return (
    <section className="overflow-hidden rounded-xl border border-line bg-white shadow-[0_1px_3px_rgba(23,20,15,0.06)]">
      <header className={cn("flex items-center justify-between border-b border-line px-4 py-3", tone === "in" ? "bg-emerald-50/60" : "bg-rose-50/60")}>
        <div className="flex items-center gap-2">
          {tone === "in" ? <ArrowDownLeft className="h-4 w-4 text-emerald-700" /> : <ArrowUpRight className="h-4 w-4 text-rose-700" />}
          <h2 className="text-sm font-semibold text-navy">{title}</h2>
          <span className="text-xs text-slate-500">· {rows.length}</span>
        </div>
        <span className={cn("text-sm font-semibold tabular-nums", tone === "in" ? "text-emerald-700" : "text-rose-700")}>{formatMoney(total)}</span>
      </header>
      {sorted.length === 0 ? (
        <p className="px-4 py-8 text-center text-sm text-slate-500">{empty}</p>
      ) : (
        <ul className="divide-y divide-line/70">
          {sorted.map((r) => (
            <li key={r.id}>
              <Link href={viewHref("petty-cash", r.id)} className="flex items-center gap-3 px-4 py-2.5 hover:bg-[#fdfcf9]">
                <span className="w-20 shrink-0 text-xs text-slate-500">{dayLabel(String(r.date))}</span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm text-navy">{String(r.purpose ?? "")}</span>
                  <span className="block truncate text-[11px] text-slate-500">
                    {[tone === "in" ? (r.payment_mode ? `by ${String(r.payment_mode)}` : null) : r.category, tone === "out" ? r.payment_mode : null, r.paid_to, name(r.handled_by)].filter(Boolean).map(String).join(" · ")}
                  </span>
                </span>
                {r.receipt ? <Camera className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-label="Bill photo" /> : null}
                <span className={cn("w-24 shrink-0 text-right text-sm font-semibold tabular-nums", tone === "in" ? "text-emerald-700" : "text-rose-700")}>{formatMoney(r.amount)}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      <div className="flex justify-end border-t border-line px-4 py-2 text-[11px] text-slate-500">
        Total {title.toLowerCase()}: <b className="ml-1 tabular-nums text-navy">{formatMoney(total)}</b>
      </div>
    </section>
  );
}
