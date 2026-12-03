"use client";
/**
 * My Day → "My shifts": the signed-in person's next 30 days from the shift roster
 * (usual shifts unless changed, day off, leave). Only for people on the roster.
 */
import { useState } from "react";
import { CalendarDays, ChevronDown, ChevronUp } from "lucide-react";
import type { Row } from "@/core/schema/types";
import { addDays, calendarTodayISO } from "@/core/format";
import { useList } from "@/core/ui/hooks";
import { cn } from "@/core/ui/cn";
import { leaveOn } from "@/modules/leave/entity";
import { dayName, onRoster, shiftText, shiftsForDay, shortTime } from "@/modules/home/Roster";

const DAYS = 30;

export function MyShifts({ me, profile }: { me: string | null; profile: Row }) {
  const today = calendarTodayISO();
  const last = addDays(today, DAYS - 1);
  const show = !!me && onRoster(profile);
  const [all, setAll] = useState(false);
  const { rows: roster } = useList(show ? "shift-roster" : null, { filter: { staff_id: me }, range: { date: { gte: today, lte: last } } });
  const { rows: checklists } = useList(show ? "shift-checklists" : null);
  const { rows: leaves } = useList(show ? "leave-requests" : null, { filter: { staff_id: me, status: "Approved" }, range: { date_to: { gte: today } } });
  if (!show) return null;

  const days = Array.from({ length: DAYS }, (_, i) => addDays(today, i));
  const changes = days.filter((d) => roster.some((r) => String(r.date) === d)).length;
  const visible = all ? days : days.slice(0, 7);

  return (
    <section className="overflow-hidden rounded-2xl border border-line bg-white shadow-sm">
      <header className="flex flex-wrap items-start justify-between gap-2 px-5 pt-5 sm:px-6">
        <div className="flex items-start gap-3">
          <span className="flex h-9 w-9 items-center justify-center rounded-full bg-[#faf5ea] text-[#9a7128]">
            <CalendarDays className="h-5 w-5" />
          </span>
          <div>
            <h2 className="text-base font-semibold text-navy">My shifts</h2>
            <p className="text-xs text-slate-500">
              Next {DAYS} days from the shift roster{changes ? ` · ${changes} day${changes > 1 ? "s" : ""} changed from your usual timings` : ""}
            </p>
          </div>
        </div>
      </header>
      <ul className="grid gap-2 p-5 sm:grid-cols-2 sm:p-6 lg:grid-cols-4">
        {visible.map((d) => {
          const row = roster.find((r) => String(r.date) === d) ?? null;
          const sh = shiftsForDay(profile, row);
          const lv = leaveOn(leaves, me as string, d);
          return (
            <li
              key={d}
              className={cn(
                "rounded-xl border px-3 py-2 text-sm",
                lv ? "border-amber-200 bg-amber-50" : sh.off ? "border-slate-200 bg-slate-100" : sh.changed ? "border-[#d4bf96] bg-[#faf5ea]" : "border-line",
                d === today && "ring-1 ring-navy",
              )}
            >
              <span className="block text-xs text-slate-500">{d === today ? "Today" : dayName(d)}</span>
              {lv ? (
                <span className="font-medium text-amber-800">{String(lv.kind) === "Half day" ? "Half day leave" : "On leave"}</span>
              ) : sh.off ? (
                <span className="font-medium text-slate-600">Day off</span>
              ) : (
                <span className="font-medium text-navy">
                  {shiftText(sh, shortTime)}
                  <span className="ml-1.5 text-[10px] font-normal uppercase tracking-[0.12em] text-slate-400">{sh.single ? "Full" : "Break"}</span>
                </span>
              )}
              {row?.note ? <span className="block text-xs text-slate-500">{String(row.note)}</span> : null}
              {!sh.off && !lv && row?.checklist_id ? (
                <span className="mt-0.5 block truncate text-[11px] text-emerald-700">✓ {String(checklists.find((c) => c.id === row.checklist_id)?.name ?? "Checklist")}</span>
              ) : null}
            </li>
          );
        })}
      </ul>
      <button type="button" onClick={() => setAll((v) => !v)} className="flex w-full items-center justify-center gap-1 border-t border-line py-2.5 text-xs font-medium uppercase tracking-[0.18em] text-[#9a7128] hover:bg-slate-50">
        {all ? (
          <>
            Show this week <ChevronUp className="h-4 w-4" />
          </>
        ) : (
          <>
            Show the next {DAYS} days <ChevronDown className="h-4 w-4" />
          </>
        )}
      </button>
    </section>
  );
}
