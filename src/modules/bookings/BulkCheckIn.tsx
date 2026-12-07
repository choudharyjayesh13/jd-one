"use client";
/**
 * Front office → Bookings / Check-ins → "Bulk check-in" (Jayesh 7 Dec 2026).
 * Enter many stays at once – e.g. every guest since the last night audit – day by day, like Bulk cash
 * out: pick the check-in date, add each guest (room type, rooms – several rooms under one name for a
 * group –, room numbers, nights, guests, meal plan, rate, extras, payment), "Add check-in" for the next
 * guest that day, "Add day" for another date, then Save all.
 * Each guest becomes a normal booking (customer matched by phone, total = rooms + extras), a check-in
 * record (and check-out when the stay is over) and a payment, so bills, room chart, night audit,
 * vouchers and reports all see them.
 */
import { useMemo, useState, type ReactNode } from "react";
import { BedDouble, CalendarPlus, LogIn, Plus, Trash2, Users, X } from "lucide-react";
import { getStore } from "@/core/data";
import { saveRecord } from "@/core/data/service";
import type { Row } from "@/core/schema/types";
import { useUser } from "@/core/auth/AuthProvider";
import { canCreate } from "@/core/auth/access";
import { getEntity } from "@/core/schema/registry";
import { addDays, calendarTodayISO, formatMoney } from "@/core/format";
import { useList } from "@/core/ui/hooks";
import { useToast } from "@/core/ui/Toast";
import { Button } from "@/core/ui/Button";
import { Dialog } from "@/core/ui/Dialog";
import { Field, Input, Select } from "@/core/ui/Input";
import { cn } from "@/core/ui/cn";
import { BOOKING_SOURCES } from "./entity";
import { suggestRate } from "./BookingForm";

const PAY_MODES = ["Cash", "UPI", "Card", "Bank", "OTA"] as const;
const PLANS = ["CP", "MAP", "AP", "EP"] as const;

type Guest = {
  key: number;
  name: string;
  phone: string;
  type: string;
  rooms: string;
  roomIds: string[];
  nights: string;
  adults: string;
  children: string;
  plan: string;
  rate: string;
  source: string;
  extras: Record<string, number>; // add-on id → qty
  other: string; // other charges ₹
  otherNote: string;
  paid: string;
  mode: string;
};
type Day = { key: number; date: string; guests: Guest[] };

let seq = 0;
const guest = (type = "", source = "Walk-in"): Guest => ({ key: ++seq, name: "", phone: "", type, rooms: "1", roomIds: [], nights: "1", adults: "2", children: "0", plan: "CP", rate: "", source, extras: {}, other: "", otherNote: "", paid: "", mode: "Cash" });
const day = (date: string, type = ""): Day => ({ key: ++seq, date, guests: [guest(type)] });
const weekday = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-IN", { weekday: "long", timeZone: "UTC" });
const fullDate = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
const short = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
const n = (v: string, d = 0) => (Number.isFinite(Number(v)) && v !== "" ? Number(v) : d);

export function BulkCheckInButton() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button icon={LogIn} onClick={() => setOpen(true)}>
        Bulk check-in
      </Button>
      {open && <BulkCheckIn onClose={() => setOpen(false)} />}
    </>
  );
}

/** Bar above the Bookings / Check-ins lists. */
export function BulkCheckInBar() {
  const user = useUser();
  if (!canCreate(user.role, getEntity("bookings"))) return null;
  return (
    <div className="mb-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#d7aa60]/60 bg-[#fffaf0] px-4 py-3">
      <div>
        <div className="text-sm font-medium text-navy">Many check-ins to enter?</div>
        <div className="text-xs text-slate-500">Enter several guests or several days at once – rooms, extras and payment – then save all together.</div>
      </div>
      <BulkCheckInButton />
    </div>
  );
}

function BulkCheckIn({ onClose }: { onClose: () => void }) {
  const user = useUser();
  const { toast } = useToast();
  const today = calendarTodayISO();
  const { rows: units } = useList("business-units", { filter: { active: true } });
  const [unit, setUnit] = useState<string>(user.unitId ?? "");
  const unitId = unit || (units.length === 1 ? String(units[0].id) : "");
  const { rows: rooms } = useList(unitId ? "rooms" : null, { filter: { business_unit_id: unitId, active: true }, sort: { field: "name", dir: "asc" } });
  const { rows: rates } = useList(unitId ? "rates" : null, { filter: { business_unit_id: unitId } });
  const { rows: addOns } = useList(unitId ? "add-ons" : null, { filter: { business_unit_id: unitId, active: true }, sort: { field: "name", dir: "asc" } });
  const { rows: staff } = useList("staff", { filter: { active: true }, sort: { field: "name", dir: "asc" } });
  const [handledBy, setHandledBy] = useState<string>(String(user.staff?.id ?? ""));
  const types = useMemo(() => [...new Set(rooms.map((r) => String(r.unit_type)).filter(Boolean))].sort(), [rooms]);
  const [days, setDays] = useState<Day[]>([day("")]);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState("");

  const setDay = (dk: number, patch: Partial<Day>) => setDays((ds) => ds.map((d) => (d.key === dk ? { ...d, ...patch } : d)));
  const setGuest = (dk: number, gk: number, patch: Partial<Guest>) => setDays((ds) => ds.map((d) => (d.key === dk ? { ...d, guests: d.guests.map((g) => (g.key === gk ? { ...g, ...patch } : g)) } : d)));
  const addGuest = (dk: number) => setDays((ds) => ds.map((d) => (d.key === dk ? { ...d, guests: [...d.guests, guest(d.guests[d.guests.length - 1]?.type || types[0] || "", d.guests[d.guests.length - 1]?.source)] } : d)));
  const removeGuest = (dk: number, gk: number) => setDays((ds) => ds.map((d) => (d.key === dk ? { ...d, guests: d.guests.length > 1 ? d.guests.filter((g) => g.key !== gk) : [guest(types[0] || "")] } : d)));
  const addDay = () => setDays((ds) => [...ds, day("", types[0] || "")]);
  const removeDay = (dk: number) => setDays((ds) => (ds.length > 1 ? ds.filter((d) => d.key !== dk) : [day("", types[0] || "")]));

  const rateFor = (g: Guest, date: string) => (g.type && date ? suggestRate(rates, unitId, g.type, g.plan, date) : null);
  const extrasLines = (g: Guest) =>
    addOns
      .filter((a) => (g.extras[String(a.id)] ?? 0) > 0)
      .map((a) => {
        const qty = g.extras[String(a.id)];
        const perNight = a.per === "Night" || a.per === "Person per night";
        const amount = Math.round(Number(a.price ?? 0) * qty * (perNight ? Math.max(1, n(g.nights, 1)) : 1) * (1 + Number(a.tax_pct ?? 0) / 100));
        return { id: a.id, name: String(a.name), qty, per: a.per, price: Number(a.price ?? 0), amount };
      });
  const money = (g: Guest, date: string) => {
    const rate = g.rate !== "" ? n(g.rate) : (rateFor(g, date) ?? 0);
    const roomAmt = rate * Math.max(1, n(g.rooms, 1)) * Math.max(1, n(g.nights, 1));
    const extras = extrasLines(g).reduce((s, x) => s + x.amount, 0) + n(g.other);
    return { rate, roomAmt, extras, total: roomAmt + extras, paid: n(g.paid), balance: roomAmt + extras - n(g.paid) };
  };
  const filled = (g: Guest) => !!(g.name.trim() || g.phone.trim() || g.paid);
  const all = days.flatMap((d) => d.guests.filter(filled).map((g) => ({ d, g })));
  const totals = all.reduce(
    (s, { d, g }) => {
      const m = money(g, d.date);
      return { total: s.total + m.total, paid: s.paid + m.paid, rooms: s.rooms + Math.max(1, n(g.rooms, 1)) };
    },
    { total: 0, paid: 0, rooms: 0 },
  );

  const save = async () => {
    if (!unitId) return toast("Choose the property.", "error");
    if (!all.length) return toast("Fill at least one guest.", "error");
    const noDate = days.find((d) => d.guests.some(filled) && !d.date);
    if (noDate) return toast(`Day ${days.indexOf(noDate) + 1}: choose the check-in date.`, "error");
    const future = days.find((d) => d.date > today);
    if (future) return toast(`${short(future.date)} is in the future – use a normal booking for that.`, "error");
    for (const { d, g } of all) {
      const who = `${short(d.date)} · ${g.name || "guest"}`;
      if (!g.name.trim()) return toast(`${who}: write the guest name.`, "error");
      if (g.phone.replace(/\D/g, "").length < 10) return toast(`${who}: enter a 10-digit phone number.`, "error");
      if (!g.type) return toast(`${who}: choose the room type.`, "error");
      if (n(g.paid) > 0 && !g.mode) return toast(`${who}: choose how the payment came.`, "error");
    }
    setBusy(true);
    const ctx = { store: getStore(), staffId: user.staff?.id ?? null };
    const done = new Set<number>();
    try {
      let i = 0;
      for (const { d, g } of [...all].sort((a, b) => a.d.date.localeCompare(b.d.date))) {
        setProgress(`Saving ${++i} of ${all.length}…`);
        const nights = Math.max(1, n(g.nights, 1));
        const roomsN = Math.max(1, n(g.rooms, 1));
        const checkOut = addDays(d.date, nights);
        const over = checkOut <= today;
        const m = money(g, d.date);
        const extras = extrasLines(g);
        const addons = [...extras, ...(n(g.other) > 0 ? [{ id: null, name: g.otherNote.trim() || "Other charges", qty: 1, per: "Booking", price: n(g.other), amount: n(g.other) }] : [])];
        const roomIds = g.roomIds.slice(0, roomsN);
        const booking = await saveRecord(
          "bookings",
          {
            guest_name: g.name.trim(),
            phone: g.phone,
            business_unit_id: unitId,
            check_in: d.date,
            check_out: checkOut,
            unit_type: g.type,
            units: roomsN,
            rooms_count: roomsN,
            room_id: roomIds[0] ?? null,
            room_lines: [{ unit_type: g.type, rooms: roomsN, adults: n(g.adults), children: n(g.children), meal_plan: g.plan, rate: m.rate, room_ids: roomIds }],
            adults: n(g.adults),
            children: n(g.children),
            meal_plan: g.plan,
            rate: m.rate,
            room_amount: m.roomAmt,
            addons,
            addons_amount: m.extras,
            source: g.source,
            status: over ? "Checked-out" : "Checked-in",
            booked_by: user.name,
            special_requests: "Bulk check-in",
          },
          ctx,
        );
        const roomNames = roomIds.map((id) => String(rooms.find((r) => r.id === id)?.name ?? "")).filter(Boolean).join(", ");
        await ctx.store.create("checkins", {
          booking_id: booking.id,
          actual_in: new Date(`${d.date}T12:00:00+05:30`).toISOString(),
          actual_out: over ? new Date(`${checkOut}T11:00:00+05:30`).toISOString() : null,
          room_numbers: roomNames || null,
          handled_by: handledBy || null,
          notes: "Bulk check-in",
          created_by: ctx.staffId,
        });
        if (m.paid > 0) {
          await saveRecord("payments", { booking_id: booking.id, customer_id: booking.customer_id ?? null, date: over ? checkOut : d.date, amount: m.paid, mode: g.mode, received_by: handledBy || null, notes: "Bulk check-in" }, ctx);
        }
        done.add(g.key);
      }
      toast(`${done.size} check-in${done.size === 1 ? "" : "s"} saved · ${formatMoney(totals.total)} billed · ${formatMoney(totals.paid)} received`, "success");
      onClose();
    } catch (e) {
      // Keep the guests not saved yet on screen so nothing is typed twice.
      setDays((ds) => ds.map((d) => ({ ...d, guests: d.guests.filter((g) => !done.has(g.key)) })).filter((d) => d.guests.length > 0));
      toast(`${done.size ? `${done.size} saved, then ` : ""}could not save: ${(e as Error).message}`, "error");
    } finally {
      setBusy(false);
      setProgress("");
    }
  };

  return (
    <Dialog open wide onClose={onClose} title="Bulk check-in">
      <div className="flex flex-col gap-4">
        <p className="text-xs text-slate-500">Day by day: choose the check-in date, fill each guest, “Add check-in” for the next guest that day, “Add day” for another date. A group is one guest with several rooms. Stays that are already over are saved as checked out.</p>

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
          <Field label="Handled by (front desk)">
            <Select value={handledBy} onChange={(e) => setHandledBy(e.target.value)}>
              <option value="">—</option>
              {staff.map((s) => (
                <option key={s.id} value={s.id}>
                  {String(s.name)}
                </option>
              ))}
            </Select>
          </Field>
        </div>

        {days.map((d, di) => {
          const dayTotal = d.guests.filter(filled).reduce((s, g) => s + money(g, d.date).total, 0);
          return (
            <section key={d.key} className="overflow-hidden rounded-xl border border-line shadow-[0_1px_2px_rgba(23,20,15,0.04)]">
              <header className="flex flex-wrap items-end gap-3 border-b border-line bg-[#fbf9f5] px-4 py-3">
                <span className="mb-2 rounded-md bg-navy px-2 py-0.5 text-[10px] font-semibold uppercase tracking-[0.18em] text-white">Day {di + 1}</span>
                <label className="block">
                  <span className="mb-1 block text-[10px] font-medium uppercase tracking-[0.2em] text-slate-500">Check-in date</span>
                  <Input type="date" value={d.date} max={today} onChange={(e) => setDay(d.key, { date: e.target.value })} aria-label={`Day ${di + 1} check-in date`} />
                </label>
                {d.date && (
                  <div className="mb-1.5">
                    <div className="text-sm font-semibold text-navy">{weekday(d.date)}</div>
                    <div className="text-[11px] text-slate-500">{fullDate(d.date)}</div>
                  </div>
                )}
                <div className="mb-1.5 ml-auto text-right">
                  <div className="text-sm font-semibold tabular-nums text-navy">{formatMoney(dayTotal)}</div>
                  <div className="text-[11px] text-slate-500">
                    {d.guests.filter(filled).length} check-in{d.guests.filter(filled).length === 1 ? "" : "s"}
                  </div>
                </div>
                <button type="button" aria-label={`Remove day ${di + 1}`} onClick={() => removeDay(d.key)} className="mb-1 flex h-8 w-8 items-center justify-center rounded-md text-slate-400 hover:bg-white hover:text-red-600">
                  <Trash2 className="h-4 w-4" />
                </button>
              </header>

              <div className="flex flex-col divide-y divide-line">
                {d.guests.map((g, gi) => {
                  const m = money(g, d.date);
                  const suggested = rateFor(g, d.date);
                  const roomsN = Math.max(1, n(g.rooms, 1));
                  const typeRooms = rooms.filter((r) => String(r.unit_type) === g.type);
                  return (
                    <div key={g.key} className="flex flex-col gap-3 px-4 py-4">
                      <div className="flex items-center gap-2">
                        <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[#faf3e3] text-[11px] font-semibold text-[#7a5a1f]">{gi + 1}</span>
                        <span className="text-sm font-medium text-navy">{g.name || "Guest"}</span>
                        {roomsN > 1 && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-navy px-2 py-0.5 text-[10px] font-semibold text-white">
                            <Users className="h-3 w-3" /> Group · {roomsN} rooms
                          </span>
                        )}
                        {d.date && <span className="text-[11px] text-slate-500">· out {short(addDays(d.date, Math.max(1, n(g.nights, 1))))}</span>}
                        <button type="button" aria-label={`Remove guest ${gi + 1}`} onClick={() => removeGuest(d.key, g.key)} className="ml-auto flex h-8 w-8 items-center justify-center rounded-md text-slate-400 hover:bg-slate-50 hover:text-red-600">
                          <X className="h-4 w-4" />
                        </button>
                      </div>

                      {/* Guest + stay */}
                      <div className="grid gap-2 sm:grid-cols-[1.4fr_1fr_1fr_70px_70px]">
                        <Small label="Guest name">
                          <Input value={g.name} onChange={(e) => setGuest(d.key, g.key, { name: e.target.value })} placeholder="Name on the booking" />
                        </Small>
                        <Small label="Phone">
                          <Input type="tel" inputMode="numeric" value={g.phone} onChange={(e) => setGuest(d.key, g.key, { phone: e.target.value })} placeholder="10-digit mobile" />
                        </Small>
                        <Small label="Source">
                          <Select value={g.source} onChange={(e) => setGuest(d.key, g.key, { source: e.target.value })}>
                            {BOOKING_SOURCES.map((s) => (
                              <option key={s}>{s}</option>
                            ))}
                          </Select>
                        </Small>
                        <Small label="Adults">
                          <Input type="number" min={0} value={g.adults} onChange={(e) => setGuest(d.key, g.key, { adults: e.target.value })} />
                        </Small>
                        <Small label="Kids">
                          <Input type="number" min={0} value={g.children} onChange={(e) => setGuest(d.key, g.key, { children: e.target.value })} />
                        </Small>
                      </div>
                      <div className="grid gap-2 sm:grid-cols-[1.3fr_70px_70px_80px_1fr]">
                        <Small label="Room type">
                          <Select value={g.type} onChange={(e) => setGuest(d.key, g.key, { type: e.target.value, roomIds: [], rate: "" })}>
                            <option value="">Choose…</option>
                            {types.map((t) => (
                              <option key={t}>{t}</option>
                            ))}
                          </Select>
                        </Small>
                        <Small label="Rooms">
                          <Input type="number" min={1} value={g.rooms} onChange={(e) => setGuest(d.key, g.key, { rooms: e.target.value })} />
                        </Small>
                        <Small label="Nights">
                          <Input type="number" min={1} value={g.nights} onChange={(e) => setGuest(d.key, g.key, { nights: e.target.value })} />
                        </Small>
                        <Small label="Meal plan">
                          <Select value={g.plan} onChange={(e) => setGuest(d.key, g.key, { plan: e.target.value, rate: "" })}>
                            {PLANS.map((p) => (
                              <option key={p}>{p}</option>
                            ))}
                          </Select>
                        </Small>
                        <Small label={`Rate / room / night${suggested !== null && g.rate === "" ? " · from rates" : ""}`}>
                          <Input type="number" min={0} value={g.rate !== "" ? g.rate : suggested !== null ? String(suggested) : ""} onChange={(e) => setGuest(d.key, g.key, { rate: e.target.value })} placeholder="₹" />
                        </Small>
                      </div>

                      {/* Room numbers */}
                      {typeRooms.length > 0 && (
                        <div>
                          <span className="mb-1 block text-[10px] font-medium uppercase tracking-[0.18em] text-slate-500">
                            Room no. · pick {roomsN} ({g.roomIds.length} chosen)
                          </span>
                          <div className="flex flex-wrap gap-1.5">
                            {typeRooms.map((r) => {
                              const on = g.roomIds.includes(String(r.id));
                              return (
                                <button
                                  key={r.id}
                                  type="button"
                                  onClick={() => setGuest(d.key, g.key, { roomIds: on ? g.roomIds.filter((x) => x !== r.id) : [...g.roomIds, String(r.id)].slice(-roomsN) })}
                                  className={cn("inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs", on ? "border-navy bg-navy text-white" : "border-line text-slate-600 hover:border-[#d7aa60]")}
                                >
                                  <BedDouble className="h-3 w-3" />
                                  {String(r.name)}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      )}

                      {/* Extras */}
                      <div>
                        <span className="mb-1 block text-[10px] font-medium uppercase tracking-[0.18em] text-slate-500">Extras</span>
                        <div className="flex flex-wrap items-center gap-1.5">
                          {addOns.map((a) => {
                            const q = g.extras[String(a.id)] ?? 0;
                            return (
                              <span key={a.id} className={cn("inline-flex items-center overflow-hidden rounded-full border text-xs", q ? "border-[#d7aa60] bg-[#faf5ea] text-navy" : "border-line text-slate-600")}>
                                <button type="button" onClick={() => setGuest(d.key, g.key, { extras: { ...g.extras, [String(a.id)]: q + 1 } })} className="px-2.5 py-1 hover:bg-[#faf3e3]" title={`${formatMoney(Number(a.price ?? 0))} per ${String(a.per ?? "booking").toLowerCase()}`}>
                                  {q ? `${q} × ` : "+ "}
                                  {String(a.name)}
                                </button>
                                {q > 0 && (
                                  <button type="button" aria-label={`One less ${String(a.name)}`} onClick={() => setGuest(d.key, g.key, { extras: { ...g.extras, [String(a.id)]: q - 1 } })} className="border-l border-[#d7aa60]/50 px-1.5 py-1 hover:bg-white">
                                    −
                                  </button>
                                )}
                              </span>
                            );
                          })}
                          <Input type="number" min={0} value={g.other} onChange={(e) => setGuest(d.key, g.key, { other: e.target.value })} placeholder="Other ₹" className="h-8 w-24 text-xs" aria-label="Other charges" />
                          {n(g.other) > 0 && <Input value={g.otherNote} onChange={(e) => setGuest(d.key, g.key, { otherNote: e.target.value })} placeholder="What for" className="h-8 w-36 text-xs" aria-label="Other charges – what for" />}
                        </div>
                      </div>

                      {/* Money */}
                      <div className="grid items-end gap-2 rounded-lg bg-[#fbf9f5] p-3 sm:grid-cols-[1fr_1fr_1fr_120px_110px]">
                        <MoneyCell label="Rooms" value={m.roomAmt} hint={`${formatMoney(m.rate)} × ${roomsN} × ${Math.max(1, n(g.nights, 1))}`} />
                        <MoneyCell label="Extras" value={m.extras} />
                        <MoneyCell label="Total" value={m.total} strong />
                        <Small label="Paid ₹">
                          <Input type="number" min={0} value={g.paid} onChange={(e) => setGuest(d.key, g.key, { paid: e.target.value })} placeholder="0" />
                        </Small>
                        <Small label="Paid by">
                          <Select value={g.mode} onChange={(e) => setGuest(d.key, g.key, { mode: e.target.value })}>
                            {PAY_MODES.map((p) => (
                              <option key={p}>{p}</option>
                            ))}
                          </Select>
                        </Small>
                        {m.total > 0 && (
                          <div className={cn("text-xs sm:col-span-5", m.balance > 0 ? "text-rose-700" : "text-emerald-700")}>{m.balance > 0 ? `Balance due ${formatMoney(m.balance)}` : m.balance < 0 ? `Paid ${formatMoney(-m.balance)} more than the bill` : "Fully paid"}</div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
              <div className="border-t border-line bg-white px-4 py-2.5">
                <Button variant="ghost" size="sm" icon={Plus} onClick={() => addGuest(d.key)}>
                  Add check-in{d.date ? ` for ${short(d.date)}` : ""}
                </Button>
              </div>
            </section>
          );
        })}
        <div>
          <Button variant="secondary" icon={CalendarPlus} onClick={addDay}>
            Add day
          </Button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
          <div>
            <div className="jd-serif text-2xl font-semibold text-navy">{formatMoney(totals.total)}</div>
            <div className="text-xs text-slate-600">
              {all.length} check-in{all.length === 1 ? "" : "s"} · {totals.rooms} room{totals.rooms === 1 ? "" : "s"} · received {formatMoney(totals.paid)} · due {formatMoney(Math.max(0, totals.total - totals.paid))}
            </div>
          </div>
          <div className="flex items-center gap-2">
            {progress && <span className="text-xs text-slate-500">{progress}</span>}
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

function Small({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block min-w-0">
      <span className="mb-1 block truncate text-[10px] font-medium uppercase tracking-[0.18em] text-slate-500">{label}</span>
      {children}
    </label>
  );
}

function MoneyCell({ label, value, hint, strong }: { label: string; value: number; hint?: string; strong?: boolean }) {
  return (
    <div>
      <div className="text-[10px] font-medium uppercase tracking-[0.18em] text-slate-500">{label}</div>
      <div className={cn("tabular-nums", strong ? "jd-serif text-lg font-semibold text-navy" : "text-sm text-navy")}>{formatMoney(value)}</div>
      {hint && <div className="text-[10px] text-slate-400">{hint}</div>}
    </div>
  );
}
