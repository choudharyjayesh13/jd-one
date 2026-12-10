"use client";
/**
 * "+ Extras" on a guest's bill (10 Dec 2026): add-ons (bonfire, horse riding, cab…) and any other
 * charge, on the day they were taken (any day of the stay, an earlier day too). They are saved on the
 * booking (bookings.addons with the date) and show on the guest bill and at check-out.
 */
import { useState } from "react";
import { Minus, Plus } from "lucide-react";
import type { Row } from "@/core/schema/types";
import { getStore } from "@/core/data";
import { saveRecord } from "@/core/data/service";
import { useUser } from "@/core/auth/AuthProvider";
import { formatDate, formatMoney, todayISO } from "@/core/format";
import { Button } from "@/core/ui/Button";
import { Dialog } from "@/core/ui/Dialog";
import { Field, Input } from "@/core/ui/Input";
import { useList } from "@/core/ui/hooks";
import { useToast } from "@/core/ui/Toast";
import { cn } from "@/core/ui/cn";
import { nightsBetween } from "@/modules/customers/stats";
import { roomLines } from "@/modules/rooms/occupancy";
import { extrasOf, type Extra } from "@/modules/frontdesk/desk";

/** Price of one add-on for this stay ("per" Booking / Night / Person / Person per night). */
function unitPrice(a: Row, b: Row): number {
  const price = Number(a.price ?? 0);
  const nights = Math.max(1, nightsBetween(b.check_in, b.check_out));
  const people = Math.max(1, (Number(b.adults) || 0) + (Number(b.children) || 0));
  switch (String(a.per ?? "Booking")) {
    case "Night":
      return price * nights;
    case "Person":
      return price * people;
    case "Person per night":
      return price * people * nights;
    default:
      return price;
  }
}

export function AddExtrasDialog({ booking, onClose, onDone }: { booking: Row; onClose: () => void; onDone: () => void }) {
  const user = useUser();
  const { toast } = useToast();
  const last = String(booking.check_out ?? todayISO());
  const first = String(booking.check_in ?? todayISO());
  const [date, setDate] = useState(todayISO() < first ? first : todayISO() > last ? last : todayISO());
  const [qty, setQty] = useState<Record<string, number>>({});
  const [other, setOther] = useState({ amount: "", note: "" });
  const [busy, setBusy] = useState(false);
  const { rows: addOns } = useList("add-ons", { filter: { business_unit_id: booking.business_unit_id, active: true }, sort: { field: "name", dir: "asc" } });

  const picked: Extra[] = [
    ...addOns
      .filter((a) => (qty[String(a.id)] ?? 0) > 0)
      .map((a) => {
        const q = qty[String(a.id)];
        const each = unitPrice(a, booking);
        return { id: String(a.id), name: String(a.name), qty: q, per: String(a.per ?? "Booking"), price: each, amount: each * q, date };
      }),
    ...(Number(other.amount) > 0 ? [{ id: null, name: other.note.trim() || "Other charges", qty: 1, per: "Booking", price: Number(other.amount), amount: Number(other.amount), date }] : []),
  ];
  const added = picked.reduce((s, x) => s + x.amount, 0);

  const save = async () => {
    if (!picked.length) return toast("Kam se kam ek extra chuno ya amount likho", "error");
    setBusy(true);
    try {
      const fresh = (await getStore().get("bookings", String(booking.id))) ?? booking;
      const all = [...extrasOf(fresh), ...picked];
      const sum = all.reduce((s, x) => s + x.amount, 0);
      // Bookings with room lines re-add the extras on save; single-room ones keep their total, so add here.
      const values: Row = { ...fresh, addons: all, addons_amount: sum };
      if (!roomLines(fresh).length) values.total = (Number(fresh.total) || 0) + added;
      await saveRecord("bookings", values, { store: getStore(), staffId: (user.staff?.id as string | undefined) ?? null }, String(booking.id));
      toast(`${formatMoney(added)} ke extras ${formatDate(date)} ke naam se bill mein jud gaye`, "success");
      onDone();
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open wide onClose={onClose} title={`Extras · ${String(booking.guest_name ?? "")}`}>
      <div className="flex flex-col gap-4">
        <Field label="Kis din liya" help={`Stay: ${formatDate(first)} → ${formatDate(last)}`}>
          <Input type="date" value={date} min={first} max={last} onChange={(e) => e.target.value && setDate(e.target.value)} />
        </Field>
        <div>
          <p className="mb-2 text-sm font-medium text-navy">Add-ons</p>
          {addOns.length === 0 ? (
            <p className="text-sm text-slate-500">Koi add-on set nahi hai (Reservations → Add-on services). Neeche "Other" mein amount likh sakte ho.</p>
          ) : (
            <div className="flex flex-wrap gap-2">
              {addOns.map((a) => {
                const q = qty[String(a.id)] ?? 0;
                return (
                  <span key={a.id} className={cn("inline-flex items-center overflow-hidden rounded-full border text-sm", q ? "border-[#d7aa60] bg-[#faf3e3]" : "border-line")}>
                    <button type="button" onClick={() => setQty({ ...qty, [String(a.id)]: q + 1 })} className="px-3 py-1.5" title={`${formatMoney(a.price)} per ${String(a.per ?? "booking").toLowerCase()}`}>
                      {String(a.name)} <span className="text-xs text-slate-500">{formatMoney(unitPrice(a, booking))}</span>
                      {q ? <b className="ml-1 text-navy">× {q}</b> : <Plus className="ml-1 inline h-3 w-3" />}
                    </button>
                    {q > 0 && (
                      <button type="button" aria-label={`One less ${String(a.name)}`} onClick={() => setQty({ ...qty, [String(a.id)]: q - 1 })} className="border-l border-[#d7aa60]/50 px-2 py-1.5">
                        <Minus className="h-3 w-3" />
                      </button>
                    )}
                  </span>
                );
              })}
            </div>
          )}
        </div>
        <div className="grid grid-cols-[120px_1fr] gap-3">
          <Field label="Other ₹">
            <Input type="number" min={0} value={other.amount} onChange={(e) => setOther({ ...other, amount: e.target.value })} />
          </Field>
          <Field label="Kis cheez ka">
            <Input value={other.note} onChange={(e) => setOther({ ...other, note: e.target.value })} placeholder="e.g. Laundry, extra mattress, cab" />
          </Field>
        </div>
        <div className="flex items-center justify-between border-t border-line pt-4">
          <span className="text-sm text-slate-600">
            Bill mein judega: <b className="text-navy">{formatMoney(added)}</b>
          </span>
          <span className="flex gap-2">
            <Button variant="secondary" onClick={onClose}>Cancel</Button>
            <Button icon={Plus} loading={busy} onClick={() => void save()}>Bill mein daalo</Button>
          </span>
        </div>
      </div>
    </Dialog>
  );
}
