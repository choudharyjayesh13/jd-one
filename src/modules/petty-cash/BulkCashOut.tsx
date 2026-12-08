"use client";
/**
 * Accounts → Petty cash → "Bulk cash out" (Jayesh 3 Dec 2026): many spends at once, e.g. several days of
 * last month's slips. Day by day: pick the date, fill the entry (purpose, category, amount, mode, bill
 * photo), "Add entry" for the next one that day, "Add day" for another date; save them all together.
 * Every line is saved as an ordinary "Cash out" entry, so the balance and reports stay the same.
 */
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { listHref } from "@/core/routes";
import { Camera, CalendarPlus, Images, Layers, Plus, Trash2, X } from "lucide-react";
import { getStore } from "@/core/data";
import type { Row } from "@/core/schema/types";
import { useUser } from "@/core/auth/AuthProvider";
import { calendarTodayISO, formatMoney } from "@/core/format";
import { useList } from "@/core/ui/hooks";
import { useToast } from "@/core/ui/Toast";
import { Button } from "@/core/ui/Button";
import { Dialog } from "@/core/ui/Dialog";
import { Field, Input, Select } from "@/core/ui/Input";
import { filesToItems } from "@/core/ui/FilesInput";
import type { FileItem } from "@/core/schema/types";
import { cn } from "@/core/ui/cn";
import { EXPENSE_CATEGORIES } from "@/modules/expenses/entity";
import { PETTY_MODES } from "./entity";
import { PETTY_LIMIT, voucherFor } from "./limit";

type Mode = (typeof PETTY_MODES)[number];
type Line = { key: number; purpose: string; category: string; paid_to: string; amount: string; mode: Mode; photos: FileItem[] };
type Day = { key: number; date: string; lines: Line[] };

const CATEGORIES = EXPENSE_CATEGORIES as readonly string[];
let seq = 0;
const line = (category = "Kitchen & food", mode: Mode = "Cash"): Line => ({ key: ++seq, purpose: "", category, paid_to: "", amount: "", mode, photos: [] });
const day = (date: string, mode: Mode = "Cash"): Day => ({ key: ++seq, date, lines: [line("Kitchen & food", mode)] });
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
  if (values.kind !== "Cash out") return null;
  const over = Number(values.amount) > PETTY_LIMIT;
  return (
    <>
      {over && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3">
          <div>
            <div className="text-sm font-medium text-rose-800">Above ₹{PETTY_LIMIT.toLocaleString("en-IN")} – this is a voucher, not petty cash</div>
            <div className="text-xs text-rose-700">Payments over ₹{PETTY_LIMIT.toLocaleString("en-IN")}, cash or online, are made as a Payment Voucher – paid by the admin team directly, or from petty cash (then it shows here by itself).</div>
          </div>
          <Button variant="danger" onClick={() => router.push(voucherFor(values))}>
            Make voucher
          </Button>
        </div>
      )}
      {isNew && !over && (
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
      )}
      {open && <BulkCashOut onClose={() => setOpen(false)} onSaved={() => router.push(listHref("petty-cash"))} />}
    </>
  );
}

const MAX_PHOTOS = 8;

/** Bill photos of one entry: take one by one or choose many from the gallery (up to 8). */
function PhotoCell({ value, onChange }: { value: FileItem[]; onChange: (v: FileItem[]) => void }) {
  const camera = useRef<HTMLInputElement>(null);
  const gallery = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const add = async (list: FileList | null) => {
    if (!list?.length) return;
    setBusy(true);
    try {
      const room = MAX_PHOTOS - value.length;
      const { items } = await filesToItems(Array.from(list).filter((f) => f.type.startsWith("image/")).slice(0, room));
      onChange([...value, ...items]);
    } finally {
      setBusy(false);
    }
  };
  const full = value.length >= MAX_PHOTOS;
  return (
    <div className="flex flex-wrap items-center gap-1">
      {value.map((p, i) => (
        <span key={i} className="relative">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={p.url} alt={`Bill ${i + 1}`} className="h-10 w-10 rounded-md border border-line object-cover" />
          <button type="button" aria-label={`Remove photo ${i + 1}`} onClick={() => onChange(value.filter((_, j) => j !== i))} className="absolute -right-1.5 -top-1.5 flex h-4 w-4 items-center justify-center rounded-full bg-navy text-white">
            <X className="h-3 w-3" />
          </button>
        </span>
      ))}
      {!full && (
        <>
          <button type="button" disabled={busy} onClick={() => camera.current?.click()} className="flex h-10 w-10 items-center justify-center rounded-md border border-dashed border-line text-slate-400 hover:border-[#d7aa60] hover:text-[#9a7128]" aria-label="Take a bill photo" title="Take a photo">
            <Camera className="h-4 w-4" />
          </button>
          <button type="button" disabled={busy} onClick={() => gallery.current?.click()} className="flex h-10 w-10 items-center justify-center rounded-md border border-dashed border-line text-slate-400 hover:border-[#d7aa60] hover:text-[#9a7128]" aria-label="Choose photos from the gallery" title="Choose many photos">
            <Images className="h-4 w-4" />
          </button>
        </>
      )}
      {value.length > 0 && <span className="text-[10px] tabular-nums text-slate-400">{value.length}/{MAX_PHOTOS}</span>}
      <input ref={camera} type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => void add(e.target.files).then(() => (e.target.value = ""))} />
      <input ref={gallery} type="file" accept="image/*" multiple className="hidden" onChange={(e) => void add(e.target.files).then(() => (e.target.value = ""))} />
    </div>
  );
}

const MODE_TONE: Record<string, string> = { Cash: "text-emerald-700", UPI: "text-violet-700", Card: "text-sky-700", "Bank transfer": "text-indigo-700", Cheque: "text-amber-700" };

function ModeSelect({ value, onChange, label }: { value: Mode; onChange: (m: Mode) => void; label: string }) {
  return (
    <Select value={value} onChange={(e) => onChange(e.target.value as Mode)} aria-label={label} className={cn("font-medium", MODE_TONE[value])}>
      {PETTY_MODES.map((m) => (
        <option key={m} value={m}>
          {m}
        </option>
      ))}
    </Select>
  );
}

function BulkCashOut({ onClose, onSaved }: { onClose: () => void; onSaved?: () => void }) {
  const user = useUser();
  const { toast } = useToast();
  // The real calendar date: bills can be entered for any day up to today, whatever the business day.
  const today = calendarTodayISO();
  const { rows: units } = useList("business-units");
  const { rows: staff } = useList("staff", { filter: { active: true }, sort: { field: "name", dir: "asc" } });
  const [unit, setUnit] = useState<string>(user.unitId ?? "");
  const [handledBy, setHandledBy] = useState<string>(String(user.staff?.id ?? ""));
  const [days, setDays] = useState<Day[]>([day("")]);
  const [busy, setBusy] = useState(false);
  const unitId = unit || (units.length === 1 ? String(units[0].id) : "");

  const setDay = (dk: number, patch: Partial<Day>) => setDays((ds) => ds.map((d) => (d.key === dk ? { ...d, ...patch } : d)));
  const setLine = (dk: number, lk: number, patch: Partial<Line>) => setDays((ds) => ds.map((d) => (d.key === dk ? { ...d, lines: d.lines.map((l) => (l.key === lk ? { ...l, ...patch } : l)) } : d)));
  const addEntry = (dk: number) =>
    setDays((ds) => ds.map((d) => (d.key === dk ? { ...d, lines: [...d.lines, line(d.lines[d.lines.length - 1]?.category, d.lines[d.lines.length - 1]?.mode)] } : d)));
  const removeEntry = (dk: number, lk: number) => setDays((ds) => ds.map((d) => (d.key === dk ? { ...d, lines: d.lines.length > 1 ? d.lines.filter((l) => l.key !== lk) : [line()] } : d)));
  const addDay = () => setDays((ds) => [...ds, day("", ds[ds.length - 1]?.lines.slice(-1)[0]?.mode)]);
  const removeDay = (dk: number) => setDays((ds) => (ds.length > 1 ? ds.filter((d) => d.key !== dk) : [day("")]));

  const isFilled = (l: Line) => !!(l.purpose.trim() || Number(l.amount) > 0 || l.photos.length);
  const sum = (ls: Line[]) => ls.reduce((n, l) => n + (Number(l.amount) || 0), 0);
  const all = days.flatMap((d) => d.lines.filter(isFilled).map((l) => ({ d, l })));
  const total = sum(all.map((x) => x.l));
  const byMode = PETTY_MODES.map((m) => ({ m, amt: sum(all.filter((x) => x.l.mode === m).map((x) => x.l)) })).filter((x) => x.amt > 0);

  const save = async () => {
    if (!unitId) return toast("Choose the property.", "error");
    if (!all.length) return toast("Fill at least one entry.", "error");
    const noDate = days.find((d) => d.lines.some(isFilled) && !d.date);
    if (noDate) return toast(`Day ${days.indexOf(noDate) + 1}: choose the date.`, "error");
    const future = days.find((d) => d.date > today);
    if (future) return toast(`${dayLabel(future.date)} is in the future.`, "error");
    const big = all.find((x) => Number(x.l.amount) > PETTY_LIMIT);
    if (big) return toast(`${dayLabel(big.d.date)}: ₹${Number(big.l.amount).toLocaleString("en-IN")} is above ₹${PETTY_LIMIT.toLocaleString("en-IN")} – make a voucher for it and remove it here.`, "error");
    const bad = all.find((x) => !x.l.purpose.trim() || !(Number(x.l.amount) > 0));
    if (bad) return toast(`${dayLabel(bad.d.date)}: ${!bad.l.purpose.trim() ? "write the purpose" : "enter the amount"}.`, "error");
    setBusy(true);
    const done = new Set<number>();
    try {
      const store = getStore();
      for (const { d, l } of [...all].sort((a, b) => a.d.date.localeCompare(b.d.date))) {
        await store.create("petty-cash", {
          date: d.date,
          business_unit_id: unitId,
          kind: "Cash out",
          amount: Number(l.amount),
          payment_mode: l.mode,
          purpose: l.purpose.trim(),
          category: l.category,
          paid_to: l.paid_to.trim() || null,
          handled_by: handledBy || null,
          photos: l.photos,
          notes: "Bulk entry",
        });
        done.add(l.key);
      }
      toast(`${done.size} cash-out ${done.size === 1 ? "entry" : "entries"} saved · ${formatMoney(total)}`, "success");
      onClose();
      onSaved?.();
    } catch (e) {
      // Keep what is not saved yet on screen so nothing is typed twice.
      setDays((ds) => ds.map((d) => ({ ...d, lines: d.lines.filter((l) => !done.has(l.key)) })).filter((d) => d.lines.length > 0));
      toast(`${done.size ? `${done.size} saved, then ` : ""}could not save: ${(e as Error).message}`, "error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open wide onClose={onClose} title="Bulk cash out">
      <div className="flex flex-col gap-4">
        <p className="text-xs text-slate-500">Day by day: choose the date, fill the entry, then “Add entry” for the next one that day or “Add day” for another date. Save all at the end. Each bill up to ₹2,000 – bigger payments are vouchers.</p>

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
              {staff.map((st: Row) => (
                <option key={st.id} value={st.id}>
                  {String(st.name)}
                </option>
              ))}
            </Select>
          </Field>
        </div>

        {/* Days */}
        <div className="flex flex-col gap-4">
          {days.map((d, di) => {
            const daySum = sum(d.lines);
            return (
              <section key={d.key} className="overflow-hidden rounded-xl border border-line shadow-[0_1px_2px_rgba(23,20,15,0.04)]">
                <header className="flex flex-wrap items-end gap-3 border-b border-line bg-[#fbf9f5] px-4 py-3">
                  <span className="mb-2 rounded-md bg-navy px-2 py-0.5 text-[10px] font-semibold uppercase tracking-[0.18em] text-white">Day {di + 1}</span>
                  <label className="block">
                    <span className="mb-1 block text-[10px] font-medium uppercase tracking-[0.2em] text-slate-500">Date</span>
                    <Input type="date" value={d.date} max={today} onChange={(e) => setDay(d.key, { date: e.target.value })} aria-label={`Day ${di + 1} date`} />
                  </label>
                  {d.date && (
                    <div className="mb-1.5">
                      <div className="text-sm font-semibold text-navy">{weekday(d.date)}</div>
                      <div className="text-[11px] text-slate-500">{fullDate(d.date)}</div>
                    </div>
                  )}
                  <div className="mb-1.5 ml-auto text-right">
                    <div className="text-sm font-semibold tabular-nums text-navy">{formatMoney(daySum)}</div>
                    <div className="text-[11px] text-slate-500">
                      {d.lines.filter(isFilled).length} {d.lines.filter(isFilled).length === 1 ? "entry" : "entries"}
                    </div>
                  </div>
                  <button type="button" aria-label={`Remove day ${di + 1}`} onClick={() => removeDay(d.key)} className="mb-1 flex h-8 w-8 items-center justify-center rounded-md text-slate-400 hover:bg-white hover:text-red-600">
                    <Trash2 className="h-4 w-4" />
                  </button>
                </header>

                <div className="flex flex-col divide-y divide-line/70">
                  {d.lines.map((l, i) => (
                    <div key={l.key} className="grid gap-2 px-4 py-3 sm:grid-cols-[28px_1.6fr_1.2fr_1fr_1fr_110px_32px] sm:items-end">
                      <span className="hidden pb-2.5 text-xs tabular-nums text-slate-400 sm:block">{i + 1}.</span>
                      <label className="block">
                        <span className="mb-1 block text-[10px] font-medium uppercase tracking-[0.18em] text-slate-500">Purpose</span>
                        <Input value={l.purpose} onChange={(e) => setLine(d.key, l.key, { purpose: e.target.value })} placeholder="Milk, auto fare, gas refill…" />
                      </label>
                      <label className="block">
                        <span className="mb-1 block text-[10px] font-medium uppercase tracking-[0.18em] text-slate-500">Category</span>
                        <Select value={l.category} onChange={(e) => setLine(d.key, l.key, { category: e.target.value })}>
                          {CATEGORIES.map((c) => (
                            <option key={c}>{c}</option>
                          ))}
                        </Select>
                      </label>
                      <label className="block">
                        <span className="mb-1 block text-[10px] font-medium uppercase tracking-[0.18em] text-slate-500">Paid to</span>
                        <Input value={l.paid_to} onChange={(e) => setLine(d.key, l.key, { paid_to: e.target.value })} placeholder="optional" />
                      </label>
                      <label className="block">
                        <span className="mb-1 block text-[10px] font-medium uppercase tracking-[0.18em] text-slate-500">Mode</span>
                        <ModeSelect value={l.mode} onChange={(m) => setLine(d.key, l.key, { mode: m })} label={`Day ${di + 1} entry ${i + 1} mode`} />
                      </label>
                      <label className="block">
                        <span className="mb-1 block text-[10px] font-medium uppercase tracking-[0.18em] text-slate-500">Amount ₹</span>
                        <Input type="number" min={1} max={PETTY_LIMIT} inputMode="decimal" invalid={Number(l.amount) > PETTY_LIMIT} className="text-right" value={l.amount} onChange={(e) => setLine(d.key, l.key, { amount: e.target.value })} />
                        {Number(l.amount) > PETTY_LIMIT && (
                          <a href={`${process.env.NEXT_PUBLIC_BASE_PATH ?? ""}${voucherFor({ date: d.date, business_unit_id: unitId, amount: l.amount, purpose: l.purpose, paid_to: l.paid_to, payment_mode: l.mode })}`} target="_blank" rel="noreferrer" className="mt-1 block text-[11px] font-medium text-rose-700 underline">
                            Over ₹2,000 → make voucher
                          </a>
                        )}
                      </label>
                      <button type="button" aria-label={`Remove entry ${i + 1}`} onClick={() => removeEntry(d.key, l.key)} className="flex h-10 w-8 items-center justify-center rounded-md text-slate-400 hover:bg-slate-50 hover:text-red-600">
                        <X className="h-4 w-4" />
                      </button>
                      <div className="flex items-center gap-2 sm:col-span-full sm:pl-[36px]">
                        <span className="text-[10px] font-medium uppercase tracking-[0.18em] text-slate-500">Bill photos</span>
                        <PhotoCell value={l.photos} onChange={(v) => setLine(d.key, l.key, { photos: v })} />
                      </div>
                    </div>
                  ))}
                </div>
                <div className="border-t border-line bg-white px-4 py-2.5">
                  <Button variant="ghost" size="sm" icon={Plus} onClick={() => addEntry(d.key)}>
                    Add entry{d.date ? ` for ${dayLabel(d.date)}` : ""}
                  </Button>
                </div>
              </section>
            );
          })}
        </div>
        <div>
          <Button variant="secondary" icon={CalendarPlus} onClick={addDay}>
            Add day
          </Button>
        </div>

        {/* Total + save */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
          <div>
            <div className="jd-serif text-2xl font-semibold text-navy">{formatMoney(total)}</div>
            <div className="text-xs text-slate-600">
              {byMode.map((x) => (
                <span key={x.m} className={MODE_TONE[x.m]}>
                  {x.m} {formatMoney(x.amt)} ·{" "}
                </span>
              ))}
              {all.length} {all.length === 1 ? "entry" : "entries"} · {days.filter((d) => d.lines.some(isFilled)).length} days · {all.filter((x) => x.l.photos.length).length} with photos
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
