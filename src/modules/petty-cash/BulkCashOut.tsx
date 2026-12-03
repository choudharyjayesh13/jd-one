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
import { Camera, CalendarRange, Layers, Plus, Trash2, X } from "lucide-react";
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

type Line = { key: number; date: string; purpose: string; category: string; paid_to: string; amount: string; receipt: string | null };

const CATEGORIES = EXPENSE_CATEGORIES as readonly string[];
let seq = 0;
const line = (date: string, category = "Kitchen & food"): Line => ({ key: ++seq, date, purpose: "", category, paid_to: "", amount: "", receipt: null });
const dayLabel = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });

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

function BulkCashOut({ onClose, onSaved }: { onClose: () => void; onSaved?: () => void }) {
  const user = useUser();
  const { toast } = useToast();
  const today = todayISO();
  const { rows: units } = useList("business-units");
  const { rows: staff } = useList("staff", { filter: { active: true }, sort: { field: "name", dir: "asc" } });
  const [unit, setUnit] = useState<string>(user.unitId ?? "");
  const [handledBy, setHandledBy] = useState<string>(String(user.staff?.id ?? ""));
  const [from, setFrom] = useState(addDays(today, -9));
  const [count, setCount] = useState("10");
  const [lines, setLines] = useState<Line[]>([line(today)]);
  const [busy, setBusy] = useState(false);
  const unitId = unit || (units.length === 1 ? String(units[0].id) : "");

  const set = (key: number, patch: Partial<Line>) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  const fillDays = () => {
    const n = Math.min(62, Math.max(1, Number(count) || 0));
    const days = Array.from({ length: n }, (_, i) => addDays(from, i)).filter((d) => d <= today);
    const blank = lines.every((l) => !l.purpose && !l.amount && !l.receipt);
    setLines((ls) => [...(blank ? [] : ls), ...days.map((d) => line(d))]);
  };
  const fillEndRaw = addDays(from, Math.min(62, Math.max(1, Number(count) || 1)) - 1);
  const fillEnd = fillEndRaw > today ? today : fillEndRaw;
  const addLine = () => setLines((ls) => [...ls, line(ls.length ? ls[ls.length - 1].date : today, ls[ls.length - 1]?.category)]);

  const filled = lines.filter((l) => l.purpose.trim() || Number(l.amount) > 0 || l.receipt);
  const total = filled.reduce((n, l) => n + (Number(l.amount) || 0), 0);
  const days = new Set(filled.map((l) => l.date)).size;

  const save = async () => {
    if (!unitId) return toast("Choose the property.", "error");
    if (!filled.length) return toast("Fill at least one line.", "error");
    const bad = filled.find((l) => !l.purpose.trim() || !(Number(l.amount) > 0) || !l.date || l.date > today);
    if (bad) return toast(`Line for ${dayLabel(bad.date)}: ${!bad.purpose.trim() ? "write the purpose" : !(Number(bad.amount) > 0) ? "enter the amount" : "date cannot be in the future"}.`, "error");
    setBusy(true);
    let saved = 0;
    try {
      const store = getStore();
      for (const l of filled) {
        await store.create("petty-cash", {
          date: l.date,
          business_unit_id: unitId,
          kind: "Cash out",
          amount: Number(l.amount),
          purpose: l.purpose.trim(),
          category: l.category,
          paid_to: l.paid_to.trim() || null,
          handled_by: handledBy || null,
          receipt: l.receipt,
          notes: "Bulk entry",
        });
        saved++;
      }
      toast(`${saved} cash-out ${saved === 1 ? "entry" : "entries"} saved · ${formatMoney(total)}`, "success");
      onClose();
      onSaved?.();
    } catch (e) {
      // Keep what is not saved yet on screen so nothing is typed twice.
      setLines((ls) => ls.filter((l) => !filled.slice(0, saved).includes(l)));
      toast(`${saved ? `${saved} saved, then ` : ""}could not save: ${(e as Error).message}`, "error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open wide onClose={onClose} title="Bulk cash out">
      <div className="flex flex-col gap-4">
        <p className="text-xs text-slate-500">Enter many petty-cash spends at once – for example several days of bills. Each line is saved as its own Cash out entry with its date and bill photo.</p>

        {/* Common */}
        <div className="grid gap-3 sm:grid-cols-2">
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
              {staff.map((s: Row) => (
                <option key={s.id} value={s.id}>
                  {String(s.name)}
                </option>
              ))}
            </Select>
          </Field>
        </div>

        {/* Quick fill */}
        <div className="flex flex-wrap items-end gap-3 rounded-lg border border-[#d7aa60]/50 bg-[#fffaf0] p-3">
          <CalendarRange className="mb-2.5 h-5 w-5 text-[#9a7128]" />
          <label className="block">
            <span className="mb-1 block text-[10px] font-medium uppercase tracking-[0.2em] text-slate-500">From date</span>
            <Input type="date" value={from} max={today} onChange={(e) => setFrom(e.target.value)} />
          </label>
          <label className="block w-28">
            <span className="mb-1 block text-[10px] font-medium uppercase tracking-[0.2em] text-slate-500">Days</span>
            <Input type="number" min={1} max={62} value={count} onChange={(e) => setCount(e.target.value)} />
          </label>
          <Button variant="secondary" onClick={fillDays}>
            Add a line for each day
          </Button>
          <span className="pb-2 text-[11px] text-slate-500">
            {dayLabel(from)} → {dayLabel(fillEnd)}
          </span>
        </div>

        {/* Lines */}
        <div className="overflow-x-auto rounded-xl border border-line">
          <table className="w-full min-w-[820px] text-sm">
            <thead>
              <tr className="border-b border-line bg-[#fbf9f5] text-left text-[10px] uppercase tracking-[0.18em] text-slate-500">
                <th className="w-8 px-2 py-2 font-medium">#</th>
                <th className="w-[150px] px-2 py-2 font-medium">Date</th>
                <th className="px-2 py-2 font-medium">Purpose</th>
                <th className="w-[170px] px-2 py-2 font-medium">Category</th>
                <th className="w-[140px] px-2 py-2 font-medium">Paid to</th>
                <th className="w-[110px] px-2 py-2 text-right font-medium">Amount ₹</th>
                <th className="w-[60px] px-2 py-2 font-medium">Bill</th>
                <th className="w-8" />
              </tr>
            </thead>
            <tbody>
              {lines.map((l, i) => (
                <tr key={l.key} className={cn("border-b border-line/70 last:border-0", i > 0 && l.date !== lines[i - 1].date && "border-t-2 border-t-line")}>
                  <td className="px-2 py-1.5 text-xs tabular-nums text-slate-400">{i + 1}</td>
                  <td className="px-2 py-1.5">
                    <Input type="date" value={l.date} max={today} onChange={(e) => set(l.key, { date: e.target.value })} aria-label={`Line ${i + 1} date`} />
                  </td>
                  <td className="px-2 py-1.5">
                    <Input value={l.purpose} onChange={(e) => set(l.key, { purpose: e.target.value })} placeholder="Milk, auto fare, gas refill…" aria-label={`Line ${i + 1} purpose`} />
                  </td>
                  <td className="px-2 py-1.5">
                    <Select value={l.category} onChange={(e) => set(l.key, { category: e.target.value })} aria-label={`Line ${i + 1} category`}>
                      {CATEGORIES.map((c) => (
                        <option key={c}>{c}</option>
                      ))}
                    </Select>
                  </td>
                  <td className="px-2 py-1.5">
                    <Input value={l.paid_to} onChange={(e) => set(l.key, { paid_to: e.target.value })} placeholder="optional" aria-label={`Line ${i + 1} paid to`} />
                  </td>
                  <td className="px-2 py-1.5">
                    <Input type="number" min={1} inputMode="decimal" className="text-right" value={l.amount} onChange={(e) => set(l.key, { amount: e.target.value })} aria-label={`Line ${i + 1} amount`} />
                  </td>
                  <td className="px-2 py-1.5">
                    <PhotoCell value={l.receipt} onChange={(v) => set(l.key, { receipt: v })} />
                  </td>
                  <td className="px-1 py-1.5">
                    <button type="button" aria-label={`Remove line ${i + 1}`} onClick={() => setLines((ls) => (ls.length > 1 ? ls.filter((x) => x.key !== l.key) : [line(today)]))} className="flex h-8 w-8 items-center justify-center rounded-md text-slate-400 hover:bg-slate-50 hover:text-red-600">
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div>
          <Button variant="secondary" size="sm" icon={Plus} onClick={addLine}>
            Add line
          </Button>
        </div>

        {/* Total + save */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
          <div className="text-sm text-slate-600">
            <span className="jd-serif text-2xl font-semibold text-navy">{formatMoney(total)}</span>
            <span className="ml-2">
              cash out · {filled.length} {filled.length === 1 ? "entry" : "entries"} · {days} {days === 1 ? "day" : "days"} · {filled.filter((l) => l.receipt).length} with bill photo
            </span>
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
