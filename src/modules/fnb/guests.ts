"use client";
/** Room guests who were staying on a given day (for in-room dining and extras on an earlier date, too). */
import { useMemo } from "react";
import type { Row } from "@/core/schema/types";
import { useList } from "@/core/ui/hooks";
import { roomLines } from "@/modules/rooms/occupancy";

export interface StayingGuest {
  booking: Row;
  rooms: string;
  label: string;
}

/** Bookings that were in house on `date` (checked in on or before it, leaving on or after it). */
export function useGuestsOn(date: string, unitId?: string | null): { guests: StayingGuest[]; loading: boolean } {
  const { rows: bookings, loading } = useList("bookings", { range: { check_in: { lte: date }, check_out: { gte: date } }, ...(unitId ? { filter: { business_unit_id: unitId } } : {}) });
  const { rows: rooms } = useList("rooms");
  const ids = bookings.map((b) => String(b.id));
  const { rows: checkins } = useList(ids.length ? "checkins" : null);
  const guests = useMemo(
    () =>
      bookings
        .filter((b) => b.status === "Checked-in" || b.status === "Checked-out")
        .map((b) => {
          const fromLines = roomLines(b).flatMap((l) => l.room_ids ?? []).filter(Boolean).map((id) => String(rooms.find((r) => r.id === id)?.name ?? "")).filter(Boolean);
          const fromDesk = checkins.filter((c) => c.booking_id === b.id && c.room_numbers).map((c) => String(c.room_numbers));
          const single = b.room_id ? String(rooms.find((r) => r.id === b.room_id)?.name ?? "") : "";
          const names = [...new Set([...fromLines, ...fromDesk.flatMap((s) => s.split(/,\s*/)), single].filter(Boolean))];
          const roomsText = names.join(", ");
          return { booking: b, rooms: roomsText, label: `${roomsText ? `Room ${roomsText} · ` : ""}${String(b.guest_name ?? "Guest")}${b.status === "Checked-out" ? " (checked out)" : ""}` };
        })
        .sort((a, b) => a.label.localeCompare(b.label)),
    [bookings, rooms, checkins],
  );
  return { guests, loading };
}
