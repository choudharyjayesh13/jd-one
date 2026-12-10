"use client";
/**
 * Room charge & billing (/fb-billing/): the food orders of a day (by the day they were served, so
 * an earlier day can be billed too). Each unbilled order gets "Bill karo": In-room dining (on the
 * room guest's bill) or Pay now (Cash / UPI / Card, a receipt voucher is made).
 * /fb-billing/?kot=<id> opens the bill of that order straight away (from the KOT page).
 */
import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { formatDate, formatMoney, todayISO } from "@/core/format";
import { useUser } from "@/core/auth/AuthProvider";
import { getStore } from "@/core/data";
import { viewHref } from "@/core/routes";
import { useList } from "@/core/ui/hooks";
import { Button } from "@/core/ui/Button";
import { Input } from "@/core/ui/Input";
import { Loading, PageHeader } from "@/core/ui/misc";
import type { Row } from "@/core/schema/types";
import { BillKotDialog, kotDate } from "./BillKot";

export function FbBilling() {
  const user = useUser();
  const params = useSearchParams();
  const [day, setDay] = useState(todayISO());
  const [billing, setBilling] = useState<Row | null>(null);
  const unitFilter = user.unitId ? { business_unit_id: user.unitId } : {};
  const { rows, loading, reload } = useList("kots", { filter: { ...unitFilter, served_on: day }, sort: { field: "created_at", dir: "asc" } });

  // Opened from a KOT: bill it now, on its own day.
  const kotParam = params.get("kot");
  useEffect(() => {
    if (!kotParam) return;
    void getStore()
      .get("kots", kotParam)
      .then((k) => {
        if (!k) return;
        setDay(kotDate(k));
        if (k.status !== "Billed" && k.status !== "Cancelled") setBilling(k);
      });
  }, [kotParam]);

  const live = rows.filter((k) => k.status !== "Cancelled");
  const open = live.filter((k) => k.status !== "Billed");
  const room = live.filter((k) => k.status === "Billed" && k.booking_id);
  const paid = live.filter((k) => k.status === "Billed" && !k.booking_id);
  const sum = (xs: Row[]) => xs.reduce((s, k) => s + (Number(k.amount) || 0), 0);

  const row = (k: Row, right: ReactNode) => (
    <li key={k.id} className="flex flex-wrap items-center justify-between gap-3 border-t border-line py-2.5 text-sm">
      <Link href={viewHref("kots", k.id)} className="min-w-0">
        <span className="font-medium">KOT {String(k.kot_no ?? "")}</span>
        <span className="text-slate-500">
          {" "}
          · {String(k.order_type ?? "")}
          {k.table_or_room ? ` ${String(k.table_or_room)}` : ""}
          {k.guest_name ? ` · ${String(k.guest_name)}` : ""}
          {k.status !== "Billed" ? ` · ${String(k.status)}` : k.paid_mode ? ` · ${String(k.paid_mode)}` : ""}
        </span>
        <span className="block truncate text-xs text-slate-400">{String(k.items ?? "").split("\n").join(", ")}</span>
      </Link>
      <span className="flex items-center gap-3">
        <span className="font-semibold">{formatMoney(k.amount)}</span>
        {right}
      </span>
    </li>
  );

  return (
    <div>
      <PageHeader
        title="Room charge & billing"
        subtitle={`Food orders served on ${formatDate(day)}`}
        actions={<Input type="date" value={day} max={todayISO()} onChange={(e) => e.target.value && setDay(e.target.value)} className="w-auto" />}
      />
      {loading ? (
        <Loading />
      ) : (
        <div className="flex flex-col gap-6">
          <section>
            <h2 className="jd-serif text-2xl font-semibold">Bill banana hai · {formatMoney(sum(open))}</h2>
            <p className="text-xs text-slate-500">Har order par: In-room dining (room guest ke bill mein) ya abhi payment (Cash / UPI / Card).</p>
            {open.length === 0 ? <p className="text-sm text-slate-500">Sab orders ka bill ban gaya.</p> : <ul>{open.map((k) => row(k, <Button size="sm" onClick={() => setBilling(k)}>Bill karo</Button>))}</ul>}
          </section>
          <section>
            <h2 className="jd-serif text-2xl font-semibold">In-room dining · room bill mein · {formatMoney(sum(room))}</h2>
            <p className="text-xs text-slate-500">Ye guest ke final bill mein dikhte hain aur check-out par paid hote hain.</p>
            {room.length === 0 ? (
              <p className="text-sm text-slate-500">Koi nahi.</p>
            ) : (
              <ul>
                {room.map((k) =>
                  row(
                    k,
                    <Link href={`/guest-bill/?id=${String(k.booking_id)}`} className="text-sm underline">
                      Guest bill
                    </Link>,
                  ),
                )}
              </ul>
            )}
          </section>
          <section>
            <h2 className="jd-serif text-2xl font-semibold">Payment mil gaya · {formatMoney(sum(paid))}</h2>
            {paid.length === 0 ? <p className="text-sm text-slate-500">Abhi koi nahi.</p> : <ul>{paid.map((k) => row(k, null))}</ul>}
          </section>
        </div>
      )}
      {billing && (
        <BillKotDialog
          kot={billing}
          onClose={() => setBilling(null)}
          onDone={() => {
            setBilling(null);
            void reload();
          }}
        />
      )}
    </div>
  );
}
