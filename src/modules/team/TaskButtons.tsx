"use client";
/**
 * Staff side of the Team feed (10 Dec 2026):
 * - StartButton: "Shuru kiya" — marks a task as started, so the Chairman sees what the person is doing now.
 * - RunningFor: "Chal raha hai · 12 min" for a started task.
 * - SelfLogButton: "+ Maine ye kiya" — work nobody assigned, written in one line and closed with a photo.
 */
import { useEffect, useState } from "react";
import { Play, Plus } from "lucide-react";
import type { Row } from "@/core/schema/types";
import { getStore } from "@/core/data";
import { calendarTodayISO } from "@/core/format";
import { Button } from "@/core/ui/Button";
import { Dialog } from "@/core/ui/Dialog";
import { Field, Input } from "@/core/ui/Input";
import { useToast } from "@/core/ui/Toast";
import { cn } from "@/core/ui/cn";

export const isStarted = (t: Row) => !!t.started_at && t.status !== "Done";

export function minutesSince(iso: unknown, now = Date.now()): number {
  return Math.max(0, Math.round((now - new Date(String(iso)).getTime()) / 60000));
}
export function ago(min: number): string {
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60), m = min % 60;
  return m ? `${h}h ${m}m` : `${h}h`;
}
/** "3:00 PM" from "15:00" / "15:00:00". */
export function timeLabel(t: unknown): string {
  const [h, m] = String(t ?? "").split(":").map(Number);
  if (Number.isNaN(h)) return "";
  return `${((h + 11) % 12) + 1}:${String(m || 0).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
}
/** Due today with a time that has passed, or due on an earlier day. */
export function isLate(t: Row, today = calendarTodayISO(), now = new Date()): boolean {
  if (t.status === "Done" || !t.due) return false;
  if (String(t.due) < today) return true;
  if (String(t.due) > today || !t.due_time) return false;
  const [h, m] = String(t.due_time).split(":").map(Number);
  return now.getHours() * 60 + now.getMinutes() > h * 60 + (m || 0);
}

export function StartButton({ task, onStarted, small }: { task: Row; onStarted?: () => void; small?: boolean }) {
  const { toast } = useToast();
  const [busy, setBusy] = useState(false);
  if (task.status === "Done" || task.started_at) return null;
  const start = async () => {
    setBusy(true);
    try {
      await getStore().update("tasks", task.id, { started_at: new Date().toISOString(), status: "In progress" });
      toast(`Started: ${String(task.title)}`, "success");
      onStarted?.();
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setBusy(false);
    }
  };
  return (
    <button type="button" disabled={busy} onClick={() => void start()} className={cn("inline-flex shrink-0 items-center gap-1 rounded-lg border border-navy/20 bg-white font-semibold text-navy hover:bg-navy/5 disabled:opacity-50", small ? "px-2 py-1 text-[11px]" : "px-3 py-1.5 text-xs")}>
      <Play className="h-3 w-3" /> Shuru kiya
    </button>
  );
}

export function RunningFor({ task }: { task: Row }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(t);
  }, []);
  if (!isStarted(task)) return null;
  return (
    <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-sky-50 px-2 py-0.5 text-[11px] font-medium text-sky-700">
      <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-sky-500" /> Chal raha hai · {ago(minutesSince(task.started_at, now))}
    </span>
  );
}

/** "+ Maine ye kiya": makes a task for me, due today, then hands it to the photo dialog to close it. */
export function SelfLogButton({ me, unitId, onCreated, className }: { me: string | null; unitId: string | null; onCreated: (task: Row) => void; className?: string }) {
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [busy, setBusy] = useState(false);
  const save = async () => {
    if (title.trim().length < 3) return toast("Ek line mein likho kya kaam kiya", "error");
    setBusy(true);
    try {
      const row = await getStore().create("tasks", { title: title.trim(), business_unit_id: unitId, type: "Other", priority: "Medium", assigned_to: me, due: calendarTodayISO(), status: "In progress", started_at: new Date().toISOString(), points: 1, notes: "Maine khud kiya (not assigned)", created_by: me });
      setOpen(false);
      setTitle("");
      onCreated(row);
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <Button size="sm" variant="secondary" icon={Plus} disabled={!me} onClick={() => setOpen(true)} className={className}>
        Maine ye kiya
      </Button>
      {open && (
        <Dialog open onClose={() => setOpen(false)} title="Maine ye kaam kiya">
          <div className="flex flex-col gap-4">
            <p className="text-sm text-slate-600">Jo kaam kisi ne diya nahi tha par aapne kiya — ek line likho, phir photo lo. Ye aapke kaam mein gina jayega.</p>
            <Field label="Kya kaam kiya" required>
              <Input autoFocus value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Room 105 ka nal theek karwaya" onKeyDown={(e) => e.key === "Enter" && void save()} />
            </Field>
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setOpen(false)}>Cancel</Button>
              <Button loading={busy} onClick={() => void save()}>Aage · photo lo</Button>
            </div>
          </div>
        </Dialog>
      )}
    </>
  );
}
