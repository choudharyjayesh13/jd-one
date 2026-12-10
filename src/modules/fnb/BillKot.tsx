"use client";
/**
 * Bill a food order (KOT) — 10 Dec 2026. After the order is made, billing asks one clear question:
 *   🛏 In-room dining → choose the room guest (staying on the day it was served, also an earlier day):
 *      the amount goes on that guest's bill and is paid at check-out.
 *   💵 Outside guest / pay now → Cash / UPI / Card, paid on the spot after service (a receipt voucher is made).
 */
import { useState } from "react";
import { BedDouble, Banknote } from "lucide-react";
import type { Row } from "@/core/schema/types";
import { getStore } from "@/core/data";
import { useUser } from "@/core/auth/AuthProvider";
import { formatDate, formatMoney, todayISO } from "@/core/format";
import { Button } from "@/core/ui/Button";
import { Dialog } from "@/core/ui/Dialog";
import { Field, Input, Select } from "@/core/ui/Input";
import { useToast } from "@/core/ui/Toast";
import { cn } from "@/core/ui/cn";
import { useGuestsOn } from "./guests";

export const PAY_MODES = ["Cash", "UPI", "Card"] as const;

export function kotDate(k: Row): string {
  return String(k.served_on ?? String(k.created_at ?? "").slice(0, 10));
}

export function BillKotDialog({ kot, onClose, onDone }: { kot: Row; onClose: () => void; onDone: () => void }) {
  const user = useUser();
  const { toast } = useToast();
  const [date, setDate] = useState(kotDate(kot) || todayISO());
  const [how, setHow] = useState<"room" | "pay" | null>(kot.booking_id ? "room" : null);
  const [bookingId, setBookingId] = useState(String(kot.booking_id ?? ""));
  const [mode, setMode] = useState<string>("UPI");
  const [amount, setAmount] = useState(String(Number(kot.amount ?? 0) || ""));
  const [party, setParty] = useState(String(kot.guest_name ?? ""));
  const [busy, setBusy] = useState(false);
  const { guests, loading } = useGuestsOn(date, (kot.business_unit_id as string) ?? null);
  const chosen = guests.find((g) => String(g.booking.id) === bookingId);

  const save = async () => {
    const amt = Number(amount);
    if (!(amt > 0)) return toast("Bill ki amount likho", "error");
    if (!how) return toast("Chuno: In-room dining ya Pay now", "error");
    if (how === "room" && !chosen) return toast("Kis room ke guest ke bill mein daalna hai, wo chuno", "error");
    setBusy(true);
    try {
      if (how === "room" && chosen) {
        await getStore().update("kots", kot.id, {
          amount: amt,
          served_on: date,
          booking_id: chosen.booking.id,
          guest_name: String(chosen.booking.guest_name ?? kot.guest_name ?? ""),
          order_type: "Room",
          table_or_room: chosen.rooms || kot.table_or_room || null,
          status: "Billed",
          bill_to: "Room",
          paid_mode: null,
        });
        toast(`${formatMoney(amt)} ${String(chosen.booking.guest_name)} ke room bill mein jud gaya`, "success");
      } else {
        await getStore().create("vouchers", {
          vtype: "RV",
          date,
          business_unit_id: kot.business_unit_id,
          party: party.trim() || String(kot.table_or_room || "Walk-in guest"),
          against: `Food & drinks · KOT ${String(kot.kot_no ?? "")}`,
          amount: amt,
          mode,
          status: "Received",
          paid_on: date,
          ledger: "JD Stays & Hospitality",
          created_by: user.staff?.id ?? null,
        });
        await getStore().update("kots", kot.id, { amount: amt, served_on: date, booking_id: null, guest_name: party.trim() || kot.guest_name || null, status: "Billed", bill_to: "Paid", paid_mode: mode });
        toast(`KOT ${String(kot.kot_no ?? "")}: ${formatMoney(amt)} ${mode} se mil gaya`, "success");
      }
      onDone();
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setBusy(false);
    }
  };

  const opt = (key: "room" | "pay", Icon: typeof BedDouble, title: string, hint: string) => (
    <button type="button" onClick={() => setHow(key)} className={cn("flex flex-1 items-start gap-3 rounded-xl border-2 p-4 text-left transition", how === key ? "border-navy bg-navy/5" : "border-line hover:border-slate-300")}>
      <Icon className={cn("mt-0.5 h-6 w-6 shrink-0", how === key ? "text-navy" : "text-slate-400")} />
      <span>
        <span className="block font-semibold text-navy">{title}</span>
        <span className="block text-xs text-slate-500">{hint}</span>
      </span>
    </button>
  );

  return (
    <Dialog open wide onClose={onClose} title={`Bill · KOT ${String(kot.kot_no ?? "")}`}>
      <div className="flex flex-col gap-4">
        <div className="rounded-lg bg-slate-50 px-4 py-3 text-sm">
          <p className="whitespace-pre-line text-slate-700">{String(kot.items ?? "")}</p>
          {kot.table_or_room ? <p className="mt-1 text-xs text-slate-500">Order for: {String(kot.order_type ?? "")} {String(kot.table_or_room)}</p> : null}
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Kis din serve hua" help="Pichhle din ka bhi chun sakte ho">
            <Input type="date" value={date} max={todayISO()} onChange={(e) => { if (e.target.value) { setDate(e.target.value); setBookingId(""); } }} />
          </Field>
          <Field label="Bill amount ₹" required>
            <Input type="number" min={0} value={amount} onChange={(e) => setAmount(e.target.value)} />
          </Field>
        </div>

        <div>
          <p className="mb-2 text-sm font-medium text-navy">Bill kiske naam?</p>
          <div className="flex flex-col gap-2 sm:flex-row">
            {opt("room", BedDouble, "In-room dining", "Room guest ke bill mein judega · check-out par payment")}
            {opt("pay", Banknote, "Bahar ka guest / abhi payment", "Walk-in ya table · service ke baad turant payment")}
          </div>
        </div>

        {how === "room" && (
          <Field label={`Kaunsa room / guest · ${formatDate(date)} ko ruke hue`} required plain>
            {loading ? (
              <p className="text-sm text-slate-500">Loading…</p>
            ) : guests.length === 0 ? (
              <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">{formatDate(date)} ko koi room guest check-in nahi tha. Date check karo, ya pehle guest ka check-in daalo.</p>
            ) : (
              <Select value={bookingId} onChange={(e) => setBookingId(e.target.value)}>
                <option value="">Room / guest chuno…</option>
                {guests.map((g) => (
                  <option key={String(g.booking.id)} value={String(g.booking.id)}>
                    {g.label}
                  </option>
                ))}
              </Select>
            )}
          </Field>
        )}
        {how === "pay" && (
          <div className="grid grid-cols-2 gap-3">
            <Field label="Payment kaise aaya" required plain>
              <div className="inline-flex overflow-hidden rounded-lg border border-line">
                {PAY_MODES.map((m, i) => (
                  <button key={m} type="button" onClick={() => setMode(m)} className={cn("h-10 px-4 text-sm", i > 0 && "border-l border-line", mode === m ? "bg-navy font-medium text-white" : "text-slate-600 hover:bg-slate-50")}>
                    {m}
                  </button>
                ))}
              </div>
            </Field>
            <Field label="Guest ka naam (optional)">
              <Input value={party} onChange={(e) => setParty(e.target.value)} placeholder="Walk-in guest" />
            </Field>
          </div>
        )}

        <div className="flex justify-end gap-2 border-t border-line pt-4">
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button loading={busy} disabled={!how} onClick={() => void save()}>
            {how === "room" ? "Room bill mein daalo" : how === "pay" ? `Payment mila · ${mode}` : "Save bill"}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
