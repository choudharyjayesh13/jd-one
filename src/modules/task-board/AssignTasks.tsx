"use client";
/**
 * HR → Staff duties → Extra tasks (was HR → Assign tasks). One-off work for any staff member, on top
 * of their daily duties: what, by when, priority, type, points. It shows on that person's My Day under
 * Today's tasks; they finish it with a time-stamped photo.
 * Who can give tasks: the Chairman, the Director, the Property Supervisor and the Task Manager
 * (a post the Chairman or Director gives to one person, chosen here).
 */
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { AlertTriangle, CalendarClock, CheckCircle2, ClipboardList, Plus, Search, UserCog } from "lucide-react";
import { getStore } from "@/core/data";
import type { Row } from "@/core/schema/types";
import { useUser } from "@/core/auth/AuthProvider";
import { addDays, calendarTodayISO, formatDate } from "@/core/format";
import { viewHref } from "@/core/routes";
import { Button } from "@/core/ui/Button";
import { Dialog } from "@/core/ui/Dialog";
import { Field, Input, Select, Textarea } from "@/core/ui/Input";
import { useList } from "@/core/ui/hooks";
import { Loading } from "@/core/ui/misc";
import { useToast } from "@/core/ui/Toast";
import { cn } from "@/core/ui/cn";
import { useHoldsPost, useIsPropertySupervisor } from "@/modules/night-audit/access";
import { byTier } from "@/modules/home/Roster";

const TYPES = ["Routine", "Room making", "Cleaning", "Maintenance", "Housekeeping", "Purchase", "Follow-up", "Other"];
const PRIORITY_TONE: Record<string, string> = { High: "bg-red-500", Medium: "bg-amber-400", Low: "bg-emerald-400" };

export function useCanAssignTasks() {
  const user = useUser();
  const sup = useIsPropertySupervisor(user);
  const tm = useHoldsPost(user, "task_manager");
  return !!user.post || sup || tm;
}

export function ExtraTasks({ openNew = 0 }: { openNew?: number }) {
  const user = useUser();
  const { toast } = useToast();
  const today = calendarTodayISO();
  const [view, setView] = useState<"today" | "overdue" | "upcoming">("today");
  const [q, setQ] = useState("");
  const { rows: staffRows, loading } = useList("staff", { filter: { active: true }, sort: { field: "name", dir: "asc" } });
  const { rows: tasks, reload } = useList("tasks", { range: { due: { gte: addDays(today, -30), lte: addDays(today, 30) } } });
  const { rows: posts } = useList("org-posts");
  const tmRow = posts.find((p) => p.post === "task_manager");
  const postEmails = new Set(posts.filter((p) => (p.post === "chairman" || p.post === "director") && p.email).map((p) => String(p.email).toLowerCase()));
  const [picking, setPicking] = useState(false);
  const [open, setOpen] = useState(false);
  const blank = { title: "", who: [] as string[], due: today, time: "", priority: "Medium", type: "Other", points: "1", notes: "" };
  const [form, setForm] = useState(blank);
  const [busy, setBusy] = useState(false);
  const staff = staffRows.filter((s) => s.role !== "owner");
  // Extra tasks only: the daily duties / routine jobs are made automatically and listed in My Day.
  const extra = tasks.filter((t) => !t.routine_key);

  useEffect(() => {
    if (openNew > 0) {
      setForm({ ...blank, due: calendarTodayISO() });
      setOpen(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openNew]);

  const inView = (t: Row) => {
    const due = String(t.due ?? "");
    if (view === "today") return due === today;
    if (view === "overdue") return !!due && due < today && t.status !== "Done";
    return due > today;
  };
  const byPerson = useMemo(() => {
    const m = new Map<string, Row[]>();
    for (const t of extra.filter(inView)) m.set(String(t.assigned_to ?? ""), [...(m.get(String(t.assigned_to ?? "")) ?? []), t]);
    return m;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tasks, view, today]);

  const todayList = extra.filter((t) => String(t.due ?? "") === today);
  const stats = {
    today: todayList.length,
    done: todayList.filter((t) => t.status === "Done").length,
    overdue: extra.filter((t) => t.due && String(t.due) < today && t.status !== "Done").length,
    upcoming: extra.filter((t) => String(t.due ?? "") > today).length,
  };

  const toggle = (id: string) => setForm((f) => ({ ...f, who: f.who.includes(id) ? f.who.filter((x) => x !== id) : [...f.who, id] }));
  const giveTo = (ids: string[]) => {
    setForm({ ...blank, due: today, who: ids });
    setOpen(true);
  };
  const save = async () => {
    if (form.title.trim().length < 3) return toast("Write what has to be done", "error");
    if (!form.who.length) return toast("Choose at least one person", "error");
    setBusy(true);
    try {
      for (const id of form.who) {
        const s = staff.find((x) => x.id === id);
        await getStore().create("tasks", {
          title: form.title.trim(),
          business_unit_id: s?.business_unit_id ?? user.unitId,
          type: form.type,
          priority: form.priority,
          assigned_to: id,
          due: form.due || null,
          due_time: form.time || null,
          status: "Open",
          points: Number(form.points) || 1,
          notes: [form.notes.trim(), `Given by ${user.name}`].filter(Boolean).join("\n"),
          created_by: user.staff?.id ?? null,
        });
      }
      toast(`Task given to ${form.who.length} ${form.who.length === 1 ? "person" : "people"} – it is on their My Day`, "success");
      setOpen(false);
      setForm(blank);
      await reload();
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setBusy(false);
    }
  };

  const term = q.trim().toLowerCase();
  const shown = staff.filter((s) => !term || `${String(s.name ?? "")} ${String(s.designation ?? "")}`.toLowerCase().includes(term));

  return (
    <div>
      {/* Summary */}
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <TaskStat icon={ClipboardList} label="Extra tasks today" value={stats.today} />
        <TaskStat icon={CheckCircle2} label="Done today" value={stats.done} hint={stats.today ? `${Math.round((stats.done / stats.today) * 100)}% complete` : undefined} tone="green" />
        <TaskStat icon={AlertTriangle} label="Overdue" value={stats.overdue} tone={stats.overdue ? "red" : undefined} />
        <TaskStat icon={CalendarClock} label="Coming up" value={stats.upcoming} hint="next 30 days" />
      </div>

      {/* Toolbar */}
      <div className="mb-4 flex flex-wrap items-center gap-2 rounded-xl border border-line bg-white p-2 shadow-[0_1px_2px_rgba(23,20,15,0.04)]">
        <div className="inline-flex overflow-hidden rounded-lg border border-line text-xs">
          {(
            [
              ["today", "Today"],
              ["overdue", "Overdue"],
              ["upcoming", "Coming up"],
            ] as const
          ).map(([k, l], i) => (
            <button key={k} type="button" onClick={() => setView(k)} className={cn("min-h-8 px-3", i > 0 && "border-l border-line", view === k ? "bg-navy text-white" : "text-slate-600 hover:bg-slate-50")}>
              {l}
              {k === "overdue" && stats.overdue > 0 && <span className="ml-1.5 rounded-full bg-red-500 px-1.5 text-[10px] font-semibold text-white">{stats.overdue}</span>}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-2 rounded-lg border border-line px-2.5 py-1 text-xs">
          <UserCog className="h-3.5 w-3.5 text-[#9a7128]" />
          <span className="text-slate-500">Task manager</span>
          <span className="font-medium text-navy">{String(tmRow?.holder_name ?? "Not chosen")}</span>
          {!!user.post && tmRow && (
            <button type="button" onClick={() => setPicking(true)} className="font-medium text-[#9a7128] underline underline-offset-2">
              Change
            </button>
          )}
        </div>
        <label className="relative w-full sm:ml-auto sm:w-56">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search staff" aria-label="Search staff" className="h-8 w-full rounded-lg border border-line bg-white pl-8 pr-3 text-sm text-navy outline-none placeholder:text-slate-400 focus:border-[#d7aa60]" />
        </label>
      </div>

      {/* Board */}
      {loading ? (
        <Loading />
      ) : (
        <div className="flex flex-col gap-5">
          {byTier(shown, postEmails).map((g) => (
            <section key={g.key}>
              <div className="mb-2 flex items-baseline gap-2">
                <span className="text-[10px] font-semibold uppercase tracking-[0.22em] text-[#7a5a1f]">{g.label}</span>
                <span className="text-[11px] text-slate-500">{g.people.length}</span>
              </div>
              <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
                {g.people.map((s) => {
                  const list = byPerson.get(s.id) ?? [];
                  const done = list.filter((t) => t.status === "Done").length;
                  const pct = list.length ? Math.round((done / list.length) * 100) : 0;
                  return (
                    <article key={s.id} className="flex flex-col rounded-xl border border-line bg-white p-4 shadow-[0_1px_2px_rgba(23,20,15,0.04)]">
                      <header className="mb-3 flex items-center gap-3">
                        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-[#d7aa60]/50 bg-[#faf5ea] text-[11px] font-semibold text-[#7a5a1f]">
                          {String(s.name ?? "")
                            .split(" ")
                            .filter((w) => /^[A-Za-z]/.test(w))
                            .slice(0, 2)
                            .map((w) => w[0].toUpperCase())
                            .join("")}
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-medium text-navy">{String(s.name)}</p>
                          <p className="truncate text-[11px] text-slate-500">{String(s.designation ?? "")}</p>
                        </div>
                        <span className={cn("shrink-0 text-[11px] tabular-nums", list.length && done === list.length ? "text-emerald-700" : "text-slate-500")}>{list.length ? `${done}/${list.length} done` : "No tasks"}</span>
                      </header>
                      {list.length > 0 && (
                        <div className="mb-2 h-1 overflow-hidden rounded-full bg-slate-100">
                          <div className="h-full rounded-full bg-[#9a7128]" style={{ width: `${pct}%` }} />
                        </div>
                      )}
                      <ul className="flex flex-1 flex-col gap-1">
                        {list.slice(0, 6).map((t) => (
                          <li key={t.id}>
                            <Link href={viewHref("tasks", t.id)} className="flex items-center gap-2 rounded-md px-1.5 py-1 text-sm hover:bg-slate-50">
                              <span className={cn("h-2 w-2 shrink-0 rounded-full", PRIORITY_TONE[String(t.priority)] ?? "bg-slate-300")} title={`${String(t.priority ?? "")} priority`} />
                              <span className={cn("min-w-0 flex-1 truncate", t.status === "Done" ? "text-slate-400 line-through" : "text-slate-700")}>{String(t.title)}</span>
                              {view !== "today" && <span className="shrink-0 text-[11px] text-slate-400">{formatDate(t.due)}</span>}
                            </Link>
                          </li>
                        ))}
                        {list.length > 6 && <li className="px-1.5 text-xs text-slate-500">+{list.length - 6} more</li>}
                      </ul>
                      <button type="button" onClick={() => giveTo([s.id])} className="mt-3 inline-flex w-fit items-center gap-1 rounded-md border border-dashed border-line px-2.5 py-1 text-xs font-medium text-[#9a7128] hover:border-[#d7aa60]">
                        <Plus className="h-3 w-3" /> Task for {String(s.name).split(" ")[0]}
                      </button>
                    </article>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      )}

      {/* Assign task */}
      {open && (
        <Dialog open wide onClose={() => setOpen(false)} title="Assign task">
          <div className="flex flex-col gap-4">
            <Field label="What has to be done" required>
              <Input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="e.g. Deep clean Cottage 3 before 2 pm" />
            </Field>
            <div className="grid gap-3 sm:grid-cols-[1fr_120px_auto_1fr_90px]">
              <Field label="By">
                <Input type="date" value={form.due} min={today} onChange={(e) => setForm({ ...form, due: e.target.value })} />
              </Field>
              <Field label="By time">
                <Input type="time" value={form.time} onChange={(e) => setForm({ ...form, time: e.target.value })} />
              </Field>
              <div>
                <span className="mb-1 block text-sm font-medium text-navy">Priority</span>
                <div className="inline-flex overflow-hidden rounded-lg border border-line">
                  {["High", "Medium", "Low"].map((p, i) => (
                    <button key={p} type="button" onClick={() => setForm({ ...form, priority: p })} className={cn("flex h-10 items-center gap-1.5 px-3 text-xs", i > 0 && "border-l border-line", form.priority === p ? "bg-navy font-medium text-white" : "text-slate-600 hover:bg-slate-50")}>
                      <span className={cn("h-2 w-2 rounded-full", PRIORITY_TONE[p])} />
                      {p}
                    </button>
                  ))}
                </div>
              </div>
              <Field label="Type">
                <Select value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value })}>
                  {TYPES.map((t) => (
                    <option key={t}>{t}</option>
                  ))}
                </Select>
              </Field>
              <Field label="Points">
                <Input type="number" min={0} value={form.points} onChange={(e) => setForm({ ...form, points: e.target.value })} />
              </Field>
            </div>
            <div>
              <p className="mb-1.5 text-sm font-medium text-navy">
                Give to <span className="text-red-600">*</span> <span className="font-normal text-slate-500">· tap one or more · {form.who.length} chosen</span>
              </p>
              <div className="flex max-h-60 flex-col gap-3 overflow-y-auto rounded-lg border border-line p-3">
                {byTier(staff, postEmails).map((g) => {
                  const ids = g.people.map((s) => String(s.id));
                  const all = ids.every((id) => form.who.includes(id));
                  return (
                    <div key={g.key}>
                      <div className="mb-1.5 flex items-center gap-2">
                        <span className="text-[10px] font-semibold uppercase tracking-[0.22em] text-[#7a5a1f]">{g.label}</span>
                        <button type="button" onClick={() => setForm((f) => ({ ...f, who: all ? f.who.filter((x) => !ids.includes(x)) : [...new Set([...f.who, ...ids])] }))} className="text-[11px] text-[#9a7128] underline underline-offset-2">
                          {all ? "Clear" : "Everyone"}
                        </button>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        {g.people.map((s) => (
                          <button
                            key={s.id}
                            type="button"
                            onClick={() => toggle(s.id)}
                            className={cn("rounded-full border px-3 py-1.5 text-sm", form.who.includes(s.id) ? "border-[#17140f] bg-[#17140f] text-white" : "border-line bg-white text-slate-700 hover:border-slate-400")}
                          >
                            {String(s.name)}
                            {s.designation ? <span className={cn("ml-1 text-xs", form.who.includes(s.id) ? "text-white/60" : "text-slate-400")}>· {String(s.designation).toLowerCase()}</span> : null}
                          </button>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
            <Field label="Details (optional)">
              <Textarea rows={2} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
            </Field>
            <div className="flex justify-end gap-2 border-t border-line pt-4">
              <Button variant="secondary" onClick={() => setOpen(false)}>
                Cancel
              </Button>
              <Button icon={Plus} loading={busy} onClick={() => void save()}>
                Give task
              </Button>
            </div>
          </div>
        </Dialog>
      )}
      {picking && tmRow && <PickManager row={tmRow} staff={staff} onClose={() => setPicking(false)} />}
    </div>
  );
}

function TaskStat({ icon: Icon, label, value, hint, tone }: { icon: typeof Plus; label: string; value: number; hint?: string; tone?: "green" | "red" }) {
  return (
    <div className="flex items-center gap-3 rounded-xl border border-line bg-white px-4 py-3.5 shadow-[0_1px_2px_rgba(23,20,15,0.04)]">
      <span className={cn("flex h-10 w-10 shrink-0 items-center justify-center rounded-lg", tone === "green" ? "bg-emerald-50 text-emerald-700" : tone === "red" ? "bg-red-50 text-red-600" : "bg-[#faf3e3] text-[#9a7128]")}>
        <Icon className="h-5 w-5" />
      </span>
      <div className="min-w-0">
        <div className="text-[10px] uppercase tracking-[0.18em] text-slate-500">{label}</div>
        <div className="jd-serif text-2xl font-semibold leading-tight text-navy">{value}</div>
        {hint && <div className="truncate text-[11px] text-slate-500">{hint}</div>}
      </div>
    </div>
  );
}

function PickManager({ row, staff, onClose }: { row: Row; staff: Row[]; onClose: () => void }) {
  const { toast } = useToast();
  const [id, setId] = useState(String(staff.find((s) => String(s.email ?? "").toLowerCase() === String(row.email ?? "").toLowerCase())?.id ?? ""));
  const [busy, setBusy] = useState(false);
  const save = async () => {
    const s = staff.find((x) => x.id === id);
    if (s && !s.email) return toast(`${String(s.name)} has no login email yet`, "error");
    setBusy(true);
    try {
      await getStore().update("org-posts", row.id, { holder_name: s ? String(s.name) : null, email: s ? String(s.email).toLowerCase() : null });
      toast(s ? `${String(s.name)} is now the Task manager` : "No Task manager now", "success");
      onClose();
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open onClose={onClose} title="Task manager">
      <div className="flex flex-col gap-4">
        <p className="text-sm text-slate-600">The Task manager can give tasks to every staff member from this page. The Chairman, the Director and the Property Supervisor can always do it.</p>
        <Field label="Person">
          <Select value={id} onChange={(e) => setId(e.target.value)}>
            <option value="">Nobody</option>
            {staff.map((s) => (
              <option key={s.id} value={s.id}>
                {String(s.name)} {s.designation ? `· ${String(s.designation)}` : ""}
              </option>
            ))}
          </Select>
        </Field>
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button loading={busy} onClick={() => void save()}>
            Save
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
