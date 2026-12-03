"use client";
/**
 * Accounts → Petty cash → "Bulk cash out" (Jayesh 3 Dec 2026): many spends at once, e.g. 10–12 days of
 * last month's slips. Pick a start date and the number of days to get one line per day (or add lines by
 * hand), fill purpose, category, amount and a bill photo per line, and save them all together.
 * Every line is saved as an ordinary "Cash out" entry, so the balance and reports stay the same.
 */
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { listHref } from "@/core/routes";
import { Banknote, Camera, CalendarPlus, CalendarRange, Layers, Plus, Smartphone, Trash2, X } from "lucide-react";
import { getStore } from "@/core/data";
import type { Row } from "@/core/schema/types";
import { useUser } from "@/core/auth/AuthProvider";
import { addDays, formatMoney, todayISO } from "@/core/format";
import { useList } from "@/core/ui/hooks";
import { useToast } from "@/core/ui/Toast";
import { Button } from "@/core/ui/Button";
import { Dialog } from "@/core/ui/Dialog";
import { Field, Input, Select } from "@/core/ui/Input";
import { toResizedDataUrl } from "@/core/ui/FileInput";
import { cn } from "@/core/ui/cn";
import { EXPENSE_CATEGORIES } from "@/modules/expenses/entity";

type Mode = "Cash" | "Online";
type Line = { key: number; date: string; purpose: string; category: string; paid_to: string; amount: string; mode: Mode; receipt: string | null };

const CATEGORIES = EXPENSE_CATEGORIES as readonly string[];
let seq = 0;
const line = (date: string, category = "Kitchen & food", mode: Mode = "Cash"): Line => ({ key: ++seq, date, purpose: "", category, paid_to: "", amount: "", mode, receipt: null });
const dayLabel = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
const weekday = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-IN", { weekday: "long", timeZone: "UTC" });
const fullDate = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

export function BulkCashOutButton() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant="secondary" icon={Layers} onClick={() => setOpen(true)}>
        Bulk cash out
      </Button>
      {open && <BulkCashOut onClose={() => setOpen(false)} />}
    </>
  );
}

/** On a new petty-cash entry set to Cash out: switch to Bulk cash out for many bills at once. */
export function BulkCashOutHint({ values, isNew }: { values: Record<string, unknown>; isNew: boolean }) {
  const [open, setOpen] = useState(false);
  const router = useRouter();
  if (!isNew || values.kind !== "Cash out") return null;
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#d7aa60]/60 bg-[#fffaf0] px-4 py-3">
        <div className="flex items-center gap-3">
          <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#faf3e3] text-[#9a7128]">
            <Layers className="h-5 w-5" />
          </span>
          <div>
            <div className="text-sm font-medium text-navy">Many bills or several days?</div>
            <div className="text-xs text-slate-500">Enter them all at once – one line per bill, each with its date and photo.</div>
          </div>
        </div>
        <Button icon={Layers} onClick={() => setOpen(true)}>
          Bulk cash out
        </Button>
      </div>
      {open && <BulkCashOut onClose={() => setOpen(false)} onSaved={() => router.push(listHref("petty-cash"))} />}
    </>
  );
}

function PhotoCell({ value, onChange }: { value: string | null; onChange: (v: string | null) => void }) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <div className="flex items-center gap-1">
      {value ? (
        <span className="relative">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={value} alt="Bill" className="h-10 w-10 rounded-md border border-line object-cover" />
          <button type="button" aria-label="Remove photo" onClick={() => onChange(null)} className="absolute -right-1.5 -top-1.5 flex h-4 w-4 items-center justify-center rounded-full bg-navy text-white">
            <X className="h-3 w-3" />
          </button>
        </span>
      ) : (
        <button type="button" onClick={() => input.current?.click()} className="flex h-10 w-10 items-center justify-center rounded-md border border-dashed border-line text-slate-400 hover:border-[#d7aa60] hover:text-[#9a7128]" aria-label="Add bill photo">
          <Camera className="h-4 w-4" />
        </button>
      )}
      <input
        ref={input}
        type="file"
        accept="image/*"
        capture="environment"
        className="hidden"
        onChange={async (e) => {
          const f = e.target.files?.[0];
          if (f) onChange(await toResizedDataUrl(f));
          e.target.value = "";
        }}
      />
    </div>
  );
}

function ModeToggle({ value, onChange, label }: { value: Mode; onChange: (m: Mode) => void; label: string }) {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex overflow-hidden rounded-lg border border-line">
      {(["Cash", "Online"] as const).map((m, i) => (
        <button
          key={m}
          type="button"
          role="radio"
          aria-checked={value === m}
          onClick={() => onChange(m)}
          className={cn("flex h-10 items-center gap-1 px-2.5 text-xs", i > 0 && "border-l border-line", value === m ? (m === "Cash" ? "bg-emerald-600 font-medium text-white" : "bg-sky-600 font-medium text-white") : "text-slate-600 hover:bg-slate-50")}
        >
          {m === "Cash" ? <Banknote className="h-3.5 w-3.5" /> : <Smartphone className="h-3.5 w-3.5" />}
          {m}
        </button>
      ))}
    </div>
  );
}

function BulkCashOut({ onClose, onSaved }: { onClose: () => void; onSaved?: () => void }) {
  const user = useUser();
  const { toast } = useToast();
  const today = todayISO();
  const { rows: units } = useList("business-units");
  const { rows: staff } = useList("staff", { filter: { active: true }, sort: { field: "name", dir: "asc" } });
  const [unit, setUnit] = useState<string>(user.unitId ?? "");
  const [handledBy, setHandledBy] = useState<string>(String(user.staff?.id ?? ""));
  const [mode, setMode] = useState<Mode>("Cash");
  const [from, setFrom] = useState(addDays(today, -9));
  const [count, setCount] = useState("10");
  const [extraDate, setExtraDate] = useState(today);
  const [lines, setLines] = useState<Line[]>([line(today)]);
  const [busy, setBusy] = useState(false);
  const unitId = unit || (units.length === 1 ? String(units[0].id) : "");

  const set = (key: number, patch: Partial<Line>) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  const isBlank = (l: Line) => !l.purpose && !l.amount && !l.receipt;
  const fillEndRaw = addDays(from, Math.min(62, Math.max(1, Number(count) || 1)) - 1);
  const fillEnd = fillEndRaw > today ? today : fillEndRaw;
  const fillDays = () => {
    const n = Math.min(62, Math.max(1, Number(count) || 0));
    const add = Array.from({ length: n }, (_, i) => addDays(from, i)).filter((d) => d <= today);
    setLines((ls) => {
      const kept = ls.every(isBlank) ? [] : ls;
      const have = new Set(kept.map((l) => l.date));
      return [...kept, ...add.filter((d) => !have.has(d)).map((d) => line(d, "Kitchen & food", mode))];
    });
  };
  const addBill = (date: string) => setLines((ls) => [...ls, line(date, ls.filter((l) => l.date === date).slice(-1)[0]?.category, mode)]);
  const addDate = () => {
    if (!extraDate || extraDate > today) return;
    setLines((ls) => [...ls, line(extraDate, "Kitchen & food", mode)]);
  };
  const removeDay = (date: string) => setLines((ls) => (ls.some((l) => l.date !== date) ? ls.filter((l) => l.date !== date) : [line(today)]));
  const setAllMode = (m: Mode) => {
    setMode(m);
    setLines((ls) => ls.map((l) => ({ ...l, mode: m })));
  };

  // Day-wise: one block per date, oldest first.
  const dates = [...new Set(lines.map((l) => l.date))].sort();
  const filled = lines.filter((l) => l.purpose.trim() || Number(l.amount) > 0 || l.receipt);
  const sum = (ls: Line[]) => ls.reduce((n, l) => n + (Number(l.amount) || 0), 0);
  const total = sum(filled);
  const cashTotal = sum(filled.filter((l) => l.mode === "Cash"));
  const onlineTotal = sum(filled.filter((l) => l.mode === "Online"));
  const dayCount = new Set(filled.map((l) => l.date)).size;

  const save = async () => {
    if (!unitId) return toast("Choose the property.", "error");
    if (!filled.length) return toast("Fill at least one bill.", "error");
    const bad = filled.find((l) => !l.purpose.trim() || !(Number(l.amount) > 0) || !l.date || l.date > today);
    if (bad) return toast(`${dayLabel(bad.date)}: ${!bad.purpose.trim() ? "write the purpose" : !(Number(bad.amount) > 0) ? "enter the amount" : "date cannot be in the future"}.`, "error");
    setBusy(true);
    const done = new Set<number>();
    try {
      const store = getStore();
      for (const l of [...filled].sort((a, b) => a.date.localeCompare(b.date))) {
        await store.create("petty-cash", {
          date: l.date,
          business_unit_id: unitId,
          kind: "Cash out",
          amount: Number(l.amount),
          payment_mode: l.mode,
          purpose: l.purpose.trim(),
          category: l.category,
          paid_to: l.paid_to.trim() || null,
          handled_by: handledBy || null,
          receipt: l.receipt,
          notes: "Bulk entry",
        });
        done.add(l.key);
      }
      toast(`${done.size} cash-out ${done.size === 1 ? "entry" : "entries"} saved · ${formatMoney(total)}`, "success");
      onClose();
      onSaved?.();
    } catch (e) {
      // Keep what is not saved yet on screen so nothing is typed twice.
      setLines((ls) => ls.filter((l) => !done.has(l.key)));
      toast(`${done.size ? `${done.size} saved, then ` : ""}could not save: ${(e as Error).message}`, "error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open wide onClose={onClose} title="Bulk cash out">
      <div className="flex flex-col gap-4">
        <p className="text-xs text-slate-500">Enter many petty-cash spends at once, day by day. Each bill is saved as its own Cash out entry with its date, payment mode and photo.</p>

        {/* Common */}
        <div className="grid gap-3 sm:grid-cols-[1fr_1fr_auto]">
          <Field label="Property" required>
            <Select value={unitId} onChange={(e) => setUnit(e.target.value)} disabled={!!user.unitId}>
              <option value="">Choose…</option>
              {units.map((u) => (
                <option key={u.id} value={u.id}>
                  {String(u.name)}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Handled by">
            <Select value={handledBy} onChange={(e) => setHandledBy(e.target.value)}>
              <option value="">—</option>
              {staff.map((st: Row) => (
                <option key={st.id} value={st.id}>
                  {String(st.name)}
                </option>
              ))}
            </Select>
          </Field>
          <div>
            <span className="mb-1 block text-sm font-medium text-navy">Paid by · all bills</span>
            <ModeToggle value={mode} onChange={setAllMode} label="Payment mode for all bills" />
          </div>
        </div>

        {/* Quick fill */}
        <div className="flex flex-wrap items-end gap-3 rounded-lg border border-[#d7aa60]/50 bg-[#fffaf0] p-3">
          <CalendarRange className="mb-2.5 h-5 w-5 text-[#9a7128]" />
          <label className="block">
            <span className="mb-1 block text-[10px] font-medium uppercase tracking-[0.2em] text-slate-500">From date</span>
            <Input type="date" value={from} max={today} onChange={(e) => setFrom(e.target.value)} />
          </label>
          <label className="block w-24">
            <span className="mb-1 block text-[10px] font-medium uppercase tracking-[0.2em] text-slate-500">Days</span>
            <Input type="number" min={1} max={62} value={count} onChange={(e) => setCount(e.target.value)} />
          </label>
          <Button variant="secondary" onClick={fillDays}>
            Add these days
          </Button>
          <span className="pb-2 text-[11px] text-slate-500">
            {dayLabel(from)} → {dayLabel(fillEnd)}
          </span>
        </div>

        {/* Day by day */}
        <div className="flex flex-col gap-3">
          {dates.map((d) => {
            const dayLines = lines.filter((l) => l.date === d);
            const daySum = sum(dayLines);
            return (
              <section key={d} className="overflow-hidden rounded-xl border border-line">
                <header className="flex flex-wrap items-center gap-3 border-b border-line bg-[#fbf9f5] px-3 py-2">
                  <div className="flex h-11 w-11 flex-col items-center justify-center rounded-lg border border-[#d7aa60]/50 bg-white leading-none">
                    <span className="jd-serif text-lg font-semibold text-navy">{d.slice(8, 10)}</span>
                    <span className="text-[9px] uppercase tracking-[0.12em] text-[#9a7128]">{new Date(`${d}T00:00:00Z`).toLocaleDateString("en-IN", { month: "short", timeZone: "UTC" })}</span>
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-semibold text-navy">{weekday(d)}</div>
                    <div className="text-[11px] text-slate-500">
                      {fullDate(d)} · {dayLines.length} {dayLines.length === 1 ? "bill" : "bills"}
                    </div>
                  </div>
                  <span className="text-sm font-semibold tabular-nums text-navy">{formatMoney(daySum)}</span>
                  <Button variant="ghost" size="sm" icon={Plus} onClick={() => addBill(d)}>
                    Bill
                  </Button>
                  <button type="button" aria-label={`Remove ${fullDate(d)}`} onClick={() => removeDay(d)} className="flex h-8 w-8 items-center justify-center rounded-md text-slate-400 hover:bg-white hover:text-red-600">
                    <Trash2 className="h-4 w-4" />
                  </button>
                </header>
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[860px] text-sm">
                    <thead>
                      <tr className="text-left text-[10px] uppercase tracking-[0.18em] text-slate-400">
                        <th className="px-2 pb-1 pt-2 font-medium">Purpose</th>
                        <th className="w-[170px] px-2 pb-1 pt-2 font-medium">Category</th>
                        <th className="w-[130px] px-2 pb-1 pt-2 font-medium">Paid to</th>
                        <th className="w-[170px] px-2 pb-1 pt-2 font-medium">Paid by</th>
                        <th className="w-[110px] px-2 pb-1 pt-2 text-right font-medium">Amount ₹</th>
                        <th className="w-[56px] px-2 pb-1 pt-2 font-medium">Bill</th>
                        <th className="w-8" />
                      </tr>
                    </thead>
                    <tbody>
                      {dayLines.map((l, i) => (
                        <tr key={l.key} className="border-t border-line/60 first:border-0">
                          <td className="px-2 py-1.5">
                            <Input value={l.purpose} onChange={(e) => set(l.key, { purpose: e.target.value })} placeholder="Milk, auto fare, gas refill…" aria-label={`${dayLabel(d)} bill ${i + 1} purpose`} />
                          </td>
                          <td className="px-2 py-1.5">
                            <Select value={l.category} onChange={(e) => set(l.key, { category: e.target.value })} aria-label={`${dayLabel(d)} bill ${i + 1} category`}>
                              {CATEGORIES.map((c) => (
                                <option key={c}>{c}</option>
                              ))}
                            </Select>
                          </td>
                          <td className="px-2 py-1.5">
                            <Input value={l.paid_to} onChange={(e) => set(l.key, { paid_to: e.target.value })} placeholder="optional" aria-label={`${dayLabel(d)} bill ${i + 1} paid to`} />
                          </td>
                          <td className="px-2 py-1.5">
                            <ModeToggle value={l.mode} onChange={(m) => set(l.key, { mode: m })} label={`${dayLabel(d)} bill ${i + 1} paid by`} />
                          </td>
                          <td className="px-2 py-1.5">
                            <Input type="number" min={1} inputMode="decimal" className="text-right" value={l.amount} onChange={(e) => set(l.key, { amount: e.target.value })} aria-label={`${dayLabel(d)} bill ${i + 1} amount`} />
                          </td>
                          <td className="px-2 py-1.5">
                            <PhotoCell value={l.receipt} onChange={(v) => set(l.key, { receipt: v })} />
                          </td>
                          <td className="px-1 py-1.5">
                            <button type="button" aria-label={`Remove ${dayLabel(d)} bill ${i + 1}`} onClick={() => setLines((ls) => (ls.length > 1 ? ls.filter((x) => x.key !== l.key) : [line(today)]))} className="flex h-8 w-8 items-center justify-center rounded-md text-slate-400 hover:bg-slate-50 hover:text-red-600">
                              <X className="h-4 w-4" />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            );
          })}
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <label className="block">
            <span className="mb-1 block text-[10px] font-medium uppercase tracking-[0.2em] text-slate-500">Another date</span>
            <Input type="date" value={extraDate} max={today} onChange={(e) => setExtraDate(e.target.value)} />
          </label>
          <Button variant="secondary" icon={CalendarPlus} onClick={addDate}>
            Add date
          </Button>
        </div>

        {/* Total + save */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
          <div>
            <div className="jd-serif text-2xl font-semibold text-navy">{formatMoney(total)}</div>
            <div className="text-xs text-slate-600">
              <span className="text-emerald-700">Cash {formatMoney(cashTotal)}</span> · <span className="text-sky-700">Online {formatMoney(onlineTotal)}</span> · {filled.length} {filled.length === 1 ? "bill" : "bills"} · {dayCount} {dayCount === 1 ? "day" : "days"} · {filled.filter((l) => l.receipt).length} with photo
            </div>
          </div>
          <div className="flex gap-2">
            <Button variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button loading={busy} onClick={() => void save()}>
              Save all
            </Button>
          </div>
        </div>
      </div>
    </Dialog>
  );
}
