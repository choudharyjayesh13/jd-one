"use client";
/** Front desk helpers: the guest bill total, and check-in / check-out actions. */
import { istDate } from "@/core/ui/Backdate";
import type { DataStore } from "@/core/data/types";
import type { Row } from "@/core/schema/types";
import { saveRecord } from "@/core/data/service";
import { todayISO } from "@/core/format";
import { nightsBetween } from "@/modules/customers/stats";
import { roomLines, type RoomLine } from "@/modules/rooms/occupancy";

export const PAY_LATER_TAG = "[Pay at check-out]";

/** One extra on a booking (add-on or other charge), as saved in bookings.addons. */
export interface Extra {
  id?: string | null;
  name: string;
  qty: number;
  per?: string;
  price: number;
  amount: number;
  /** The day it was taken (yyyy-mm-dd); older extras have none. */
  date?: string | null;
}
export function extrasOf(b: Row): Extra[] {
  const raw = b.addons;
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((x): x is Record<string, unknown> => !!x && typeof x === "object")
    .map((x) => ({ id: (x.id as string) ?? null, name: String(x.name ?? "Extra"), qty: Number(x.qty) || 1, per: x.per ? String(x.per) : undefined, price: Number(x.price) || 0, amount: Number(x.amount) || 0, date: x.date ? String(x.date) : null }))
    .filter((x) => x.amount !== 0);
}
/** Room charges only (bookings.total also holds the extras). */
export function roomsAmount(b: Row): number {
  const nights = nightsBetween(b.check_in, b.check_out);
  const lines = roomLines(b);
  if (lines.length) return lines.reduce((s, l) => s + l.rate * l.rooms * nights, 0);
  if (b.booking_ref && b.room_amount != null) return Number(b.room_amount) || 0;
  return (Number(b.total) || 0) - (Number(b.addons_amount) || 0);
}

/** Same sums as the printed guest bill: rooms (+ GST on website bookings) + extras + food & drinks − payments. */
export async function billFor(store: DataStore, b: Row): Promise<{ total: number; paid: number; balance: number; rooms: number; fnb: number; extras: number }> {
  const [payments, kots] = await Promise.all([store.list("payments", { filter: { booking_id: b.id } }), store.list("kots", { filter: { booking_id: b.id } })]);
  const rooms = roomsAmount(b);
  const tax = b.booking_ref ? Number(b.tax_amount ?? 0) : 0;
  const extras = extrasOf(b).reduce((s, x) => s + x.amount, 0);
  const fnb = kots.filter((k) => k.status !== "Cancelled").reduce((s, k) => s + (Number(k.amount) || 0), 0);
  const total = rooms + tax + extras + fnb;
  const paid = payments.reduce((s, p) => s + (Number(p.amount) || 0), 0);
  return { total, paid, balance: total - paid, rooms: rooms + tax, fnb, extras };
}

export interface CheckInInput {
  booking: Row;
  guestName: string;
  phone: string;
  idType: string;
  idNumber: string;
  roomIds: string[]; // one per booked room, in room-line order
  roomNames: string[];
  payChoice: "full" | "advance" | "later";
  amount: number;
  mode: string;
  reference: string;
  laterReason: string;
  laterApprovedBy: string;
  staffId: string | null;
  /** Chairman / Director only: when the guest actually came in (ISO). Default: now. */
  at?: string;
}

/** Records the check-in: payment (if any), the check-in register line, rooms on the booking, status. */
export async function doCheckIn(store: DataStore, x: CheckInInput): Promise<void> {
  const ctx = { store, staffId: x.staffId };
  const b = x.booking;
  const at = x.at ?? new Date().toISOString();
  if (x.payChoice !== "later" && x.amount > 0) {
    await saveRecord("payments", { booking_id: b.id, date: x.at ? istDate(x.at) : todayISO(), amount: x.amount, mode: x.mode, reference: x.reference || null, received_by: x.staffId, notes: x.payChoice === "full" ? "Full payment at check-in" : "Advance at check-in" }, ctx);
  }
  // Rooms onto the booking (per category line).
  const lines = roomLines(b);
  let k = 0;
  const newLines: RoomLine[] = lines.map((l) => {
    const ids = Array.from({ length: l.rooms }, () => x.roomIds[k++] ?? null);
    return { ...l, room_ids: ids };
  });
  const roomNames = x.roomNames.filter(Boolean);
  const notes = x.payChoice === "later" ? `${PAY_LATER_TAG} ${x.laterReason}${x.laterApprovedBy ? ` · approved by ${x.laterApprovedBy}` : ""}` : null;
  await store.create("checkins", {
    booking_id: b.id,
    actual_in: at,
    id_proof_type: x.idType,
    id_number: x.idNumber.replace(/\s/g, "").slice(-4),
    room_numbers: roomNames.length ? roomNames.join(", ") : null,
    handled_by: x.staffId,
    notes,
    created_by: x.staffId,
  });
  await store.update("bookings", b.id, {
    status: "Checked-in",
    guest_name: x.guestName.trim() || b.guest_name,
    phone: x.phone.trim() || b.phone,
    ...(lines.length ? { room_lines: newLines } : {}),
    ...(x.roomIds[0] ? { room_id: x.roomIds[0] } : {}),
  });
}

/** Records the check-out: final payment (if any), time out, status, and the rooms go to "Dirty" for housekeeping. */
export async function doCheckOut(store: DataStore, b: Row, pay: { amount: number; mode: string; reference: string; note: string }, staffId: string | null, atISO?: string): Promise<void> {
  const ctx = { store, staffId };
  const at = atISO ?? new Date().toISOString();
  if (pay.amount > 0) await saveRecord("payments", { booking_id: b.id, date: atISO ? istDate(atISO) : todayISO(), amount: pay.amount, mode: pay.mode, reference: pay.reference || null, received_by: staffId, notes: "Paid at check-out" }, ctx);
  const open = (await store.list("checkins", { filter: { booking_id: b.id } })).find((c) => !c.actual_out);
  const note = pay.note ? `Check-out: ${pay.note}` : null;
  if (open) await store.update("checkins", open.id, { actual_out: at, ...(note ? { notes: [open.notes, note].filter(Boolean).join("\n") } : {}) });
  else await store.create("checkins", { booking_id: b.id, actual_out: at, handled_by: staffId, notes: note, created_by: staffId });
  await store.update("bookings", b.id, { status: "Checked-out" });
  const ids = new Set([String(b.room_id ?? ""), ...roomLines(b).flatMap((l) => (l.room_ids ?? []).map(String))].filter((v) => v && v !== "null"));
  for (const id of ids) await store.update("rooms", id, { hk_status: "Dirty", dnd: false }).catch(() => undefined);
}
