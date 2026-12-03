"use client";
/**
 * HR → Staff duties (/duties/). Everything staff have to do, in one place (Jayesh 3 Dec 2026):
 *  - Daily duties: for each person, duties on/off and which checklists they have (every day).
 *  - Checklists: the jobs of a Day shift, a Night shift or any shift, one per line, optional time.
 *  - Extra tasks: one-off work on top of the duties (was HR → Assign tasks).
 * My Day shows a person their duties for today's shift (Day / Night from the roster; Any always);
 * each job is closed with a stamped photo.
 * Who may change it: the Chairman and the Director, and anyone with "Staff duties" at Edit in Team
 * access; people not set up in Team access keep the old rule (owner, manager, hr). The database
 * enforces the same rule (jdone.can_edit_duties()).
 */
import { useState } from "react";
import { CheckCircle2, ClipboardList, Moon, Pencil, Plus, Sun, Trash2, Users } from "lucide-react";
import { getStore } from "@/core/data";
import type { Row } from "@/core/schema/types";
import { useUser } from "@/core/auth/AuthProvider";
import { moduleLevel } from "@/core/auth/access";
import { useList } from "@/core/ui/hooks";
import { useToast } from "@/core/ui/Toast";
import { Button } from "@/core/ui/Button";
import { Input } from "@/core/ui/Input";
import { Loading } from "@/core/ui/misc";
import { NoAccess } from "@/core/ui/AuthGate";
import { cn } from "@/core/ui/cn";
import { jobsOf } from "@/modules/attendance/shifts";
import { byTier } from "./Roster";
import { ExtraTasks, useCanAssignTasks } from "@/modules/task-board/AssignTasks";

/** Day or Night, from when the shift starts: 6 pm to 5 am = Night. */
export const shiftKindOf = (start: string): "Day" | "Night" => {
  const h = Number(String(start).slice(0, 2));
  return h >= 18 || h < 5 ? "Night" : "Day";
};

/** The checklists a person works through today: theirs, active, for today's kind of shift (or Any). */
export function dutiesFor(staff: Row | null | undefined, assignments: Row[], checklists: Row[], shiftStart: string, off = false): Row[] {
  if (!staff?.id || staff.duties_on === false || off) return [];
  const kind = shiftKindOf(shiftStart);
  const mine = new Set(assignments.filter((a) => String(a.staff_id) === String(staff.id)).map((a) => String(a.checklist_id)));
  return checklists.filter((c) => mine.has(String(c.id)) && c.active !== false && (String(c.shift_kind) === "Any" || String(c.shift_kind) === kind));
}

export function useCanEditDuties(): { canEdit: boolean; canView: boolean } {
  const user = useUser();
  const lvl = moduleLevel("duties");
  const canEdit = !!user.post || (lvl === null ? ["owner", "manager", "hr"].includes(user.role) : lvl >= 2);
  const canView = canEdit || lvl === null || lvl >= 1;
  return { canEdit, canView };
}

const initialsOf = (name: string) =>
  name
    .split(" ")
    .filter((w) => /^[A-Za-z]/.test(w))
    .slice(0, 2)
    .map((w) => w[0].toUpperCase())
    .join("");

function Avatar({ name }: { name: string }) {
  return <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-[#d7aa60]/50 bg-[#faf5ea] text-[11px] font-semibold tracking-wide text-[#7a5a1f]">{initialsOf(name) || "·"}</span>;
}

function Stat({ icon: Icon, label, value, hint }: { icon: typeof Users; label: string; value: number; hint?: string }) {
  return (
    <div className="flex items-center gap-3 rounded-xl border border-line bg-white px-4 py-3.5 shadow-[0_1px_2px_rgba(23,20,15,0.04)]">
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[#faf3e3] text-[#9a7128]">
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

type Tab = "people" | "checklists" | "tasks";

export function StaffDuties({ initialTab }: { initialTab?: Tab }) {
  const user = useUser();
  const { toast } = useToast();
  const { canEdit, canView } = useCanEditDuties();
  const canAssign = useCanAssignTasks();
  const [tab, setTab] = useState<Tab>(initialTab ?? (canView ? "people" : "tasks"));
  const [openNew, setOpenNew] = useState(0);
  const { rows: staff, loading, reload: reloadStaff } = useList("staff", { filter: { active: true }, sort: { field: "name", dir: "asc" } });
  const { rows: checklists, reload: reloadChecklists } = useList("shift-checklists", { sort: { field: "name", dir: "asc" } });
  const { rows: assignments, reload: reloadAssignments } = useList("staff-duties");
  const { rows: posts } = useList("org-posts");
  const [busy, setBusy] = useState<string | null>(null);

  if (!canView && !canAssign) return <NoAccess />;
  const tabs = (
    [
      ["people", "Daily duties", canView],
      ["checklists", "Checklists", canView],
      ["tasks", "Extra tasks", canAssign],
    ] as const
  ).filter(([, , ok]) => ok);
  const current: Tab = tabs.some(([k]) => k === tab) ? tab : tabs[0][0];

  const postEmails = new Set(posts.filter((p) => (p.post === "chairman" || p.post === "director") && p.email).map((p) => String(p.email).toLowerCase()));
  const active = checklists.filter((c) => c.active !== false);
  const has = (sid: string, cid: string) => assignments.find((a) => String(a.staff_id) === sid && String(a.checklist_id) === cid) ?? null;
  const withDuties = staff.filter((s) => s.duties_on !== false && assignments.some((a) => String(a.staff_id) === String(s.id)));

  const toggleOn = async (s: Row) => {
    setBusy(`on-${s.id}`);
    try {
      await getStore().update("staff", s.id, { duties_on: s.duties_on === false });
      await reloadStaff();
      toast(`Duties ${s.duties_on === false ? "switched on" : "switched off"} for ${String(s.name)}.`, "success");
    } catch (e) {
      toast(`Could not save: ${(e as Error).message}`, "error");
    } finally {
      setBusy(null);
    }
  };

  const toggleChecklist = async (s: Row, c: Row) => {
    setBusy(`${s.id}-${c.id}`);
    try {
      const store = getStore();
      const row = has(String(s.id), String(c.id));
      if (row) await store.remove("staff-duties", row.id);
      else await store.create("staff-duties", { staff_id: s.id, checklist_id: c.id, created_by: user.staff?.id ?? null });
      await reloadAssignments();
    } catch (e) {
      toast(`Could not save: ${(e as Error).message}`, "error");
    } finally {
      setBusy(null);
    }
  };

  return (
    <div>
      <div className="mb-5 flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="text-[11px] uppercase tracking-[0.24em] text-[#9a7128]">HR · Staff duties</div>
          <h1 className="jd-serif mt-1 text-3xl font-semibold text-navy sm:text-4xl">Staff duties</h1>
          <p className="mt-1 text-sm text-slate-500">Daily duties for every shift, plus extra tasks when needed. Everything shows in each person&apos;s My Day and is closed with a photo.</p>
        </div>
        {canAssign && (
          <Button
            icon={Plus}
            onClick={() => {
              setTab("tasks");
              setOpenNew((n) => n + 1);
            }}
          >
            Assign task
          </Button>
        )}
      </div>

      {current !== "tasks" && <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat icon={ClipboardList} label="Checklists" value={active.length} hint={`${active.filter((c) => c.shift_kind === "Day").length} day · ${active.filter((c) => c.shift_kind === "Night").length} night · ${active.filter((c) => c.shift_kind === "Any").length} any`} />
        <Stat icon={CheckCircle2} label="People with duties" value={withDuties.length} hint={`of ${staff.length} active staff`} />
        <Stat icon={Users} label="Duties switched off" value={staff.filter((s) => s.duties_on === false).length} />
        <Stat icon={ClipboardList} label="Jobs given out" value={assignments.reduce((n, a) => n + jobsOf(checklists.find((c) => c.id === a.checklist_id)?.items).length, 0)} hint="across everyone's checklists" />
      </div>}

      <div role="tablist" aria-label="Staff duties" className="mb-4 inline-flex rounded-lg bg-[#17140f]/[0.05] p-0.5">
        {tabs.map(([k, l]) => (
          <button key={k} type="button" role="tab" aria-selected={current === k} onClick={() => setTab(k)} className={cn("min-h-9 rounded-md px-4 text-xs font-medium uppercase tracking-[0.14em] transition", current === k ? "bg-white text-navy shadow-sm" : "text-slate-500 hover:text-navy")}>
            {l}
          </button>
        ))}
      </div>

      {current === "tasks" ? (
        <ExtraTasks openNew={openNew} />
      ) : current === "checklists" ? (
        <ChecklistsPanel checklists={checklists} canEdit={canEdit} onChanged={() => void reloadChecklists()} />
      ) : loading ? (
        <Loading />
      ) : (
        <div className="overflow-x-auto rounded-xl border border-line bg-white shadow-[0_1px_3px_rgba(23,20,15,0.06)]">
          <table className="w-full min-w-[760px] border-separate border-spacing-0 text-sm">
            <thead>
              <tr className="text-left text-[10px] font-medium uppercase tracking-[0.2em] text-slate-500">
                <th className="w-[260px] border-b border-line bg-[#fbf9f5] px-4 py-3 font-medium">Employee</th>
                <th className="w-[120px] border-b border-l border-line bg-[#fbf9f5] px-3 py-3 text-center font-medium">Duties in My Day</th>
                <th className="border-b border-l border-line bg-[#fbf9f5] px-3 py-3 font-medium">Checklists {canEdit ? "· tap to give or take away" : ""}</th>
              </tr>
            </thead>
            <tbody>
              {active.length === 0 && (
                <tr>
                  <td colSpan={3} className="px-4 py-8 text-center text-sm text-slate-500">
                    No checklists yet. {canEdit ? "Make one under Checklists first." : ""}
                  </td>
                </tr>
              )}
              {active.length > 0 &&
                byTier(staff, postEmails).flatMap((g) => [
                  <tr key={`tier-${g.key}`}>
                    <td colSpan={3} className="border-b border-line bg-[#f4efe5] px-4 py-2">
                      <span className="text-[10px] font-semibold uppercase tracking-[0.22em] text-[#7a5a1f]">{g.label}</span>
                      <span className="ml-2 text-[11px] text-slate-500">
                        {g.hint} · {g.people.length}
                      </span>
                    </td>
                  </tr>,
                  ...g.people.map((s) => {
                    const on = s.duties_on !== false;
                    const jobs = assignments.filter((a) => String(a.staff_id) === String(s.id)).reduce((n, a) => n + jobsOf(checklists.find((c) => c.id === a.checklist_id)?.items).length, 0);
                    return (
                      <tr key={s.id} className={cn(!on && "opacity-60")}>
                        <td className="border-b border-line px-4 py-3">
                          <div className="flex items-center gap-3">
                            <Avatar name={String(s.name ?? "")} />
                            <div className="min-w-0">
                              <span className="block truncate text-sm font-medium text-navy">{String(s.name)}</span>
                              <span className="block truncate text-[11px] text-slate-500">
                                {String(s.designation ?? s.role ?? "")}
                                {on && jobs ? ` · ${jobs} jobs` : ""}
                              </span>
                            </div>
                          </div>
                        </td>
                        <td className="border-b border-l border-line px-3 py-3 text-center">
                          <button
                            type="button"
                            role="switch"
                            aria-checked={on}
                            aria-label={`Duties for ${String(s.name)}`}
                            disabled={!canEdit || busy === `on-${s.id}`}
                            onClick={() => void toggleOn(s)}
                            className={cn("relative inline-block h-6 w-11 rounded-full transition disabled:cursor-default", on ? "bg-[#9a7128]" : "bg-slate-300")}
                          >
                            <span className={cn("absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all", on ? "left-[22px]" : "left-0.5")} />
                          </button>
                        </td>
                        <td className="border-b border-l border-line px-3 py-3">
                          <div className="flex flex-wrap gap-1.5">
                            {active.map((c) => {
                              const given = !!has(String(s.id), String(c.id));
                              if (!canEdit && !given) return null;
                              return (
                                <button
                                  key={c.id}
                                  type="button"
                                  aria-pressed={given}
                                  disabled={!canEdit || !on || busy === `${s.id}-${c.id}`}
                                  onClick={() => void toggleChecklist(s, c)}
                                  title={`${String(c.name)} · ${jobsOf(c.items).length} jobs`}
                                  className={cn(
                                    "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs transition disabled:cursor-default",
                                    given ? "border-[#d7aa60] bg-[#faf5ea] font-medium text-navy" : "border-dashed border-line text-slate-500 hover:border-[#d7aa60] hover:text-navy",
                                  )}
                                >
                                  {c.shift_kind === "Night" ? <Moon className="h-3 w-3" /> : <Sun className={cn("h-3 w-3", c.shift_kind === "Any" && "opacity-50")} />}
                                  {String(c.name)}
                                  {given && <span className="text-[#9a7128]">✓</span>}
                                </button>
                              );
                            })}
                            {!canEdit && !assignments.some((a) => String(a.staff_id) === String(s.id)) && <span className="text-xs text-slate-400">No duties</span>}
                          </div>
                        </td>
                      </tr>
                    );
                  }),
                ])}
            </tbody>
          </table>
        </div>
      )}
      {current === "people" && <p className="mt-3 text-[11px] text-slate-500">
        <Sun className="mr-1 inline h-3 w-3" /> Day shift checklists show when the shift starts before 6 pm · <Moon className="mx-1 inline h-3 w-3" /> Night shift ones when it starts at 6 pm or later · “Any” ones every working day. Days off and leave have no duties.
      </p>}
    </div>
  );
}

/* ---------- checklists panel ---------- */
const BLANK_CHECKLIST = { id: "", name: "", shift_kind: "Day", items: "", active: true };

/**
 * Create and edit shift checklists: a name, the kind of shift and the jobs (one per line, optional time).
 * Given to people in “Who does what”; they see the jobs in My Day and close each with a photo.
 */
function ChecklistsPanel({ checklists, canEdit, onChanged }: { checklists: Row[]; canEdit: boolean; onChanged: () => void }) {
  const user = useUser();
  const { toast } = useToast();
  const [draft, setDraft] = useState<typeof BLANK_CHECKLIST | null>(null);
  const [busy, setBusy] = useState(false);

  const edit = (c: Row) => setDraft({ id: String(c.id), name: String(c.name ?? ""), shift_kind: String(c.shift_kind ?? "Any"), items: String(c.items ?? ""), active: c.active !== false });
  const save = async () => {
    if (!draft) return;
    if (!draft.name.trim()) {
      toast("Give the checklist a name.", "error");
      return;
    }
    if (!draft.items.trim()) {
      toast("Add at least one job.", "error");
      return;
    }
    setBusy(true);
    try {
      const store = getStore();
      const values = { name: draft.name.trim(), shift_kind: draft.shift_kind, items: draft.items.trim(), active: draft.active };
      if (draft.id) await store.update("shift-checklists", draft.id, values);
      else await store.create("shift-checklists", { ...values, created_by: user.staff?.id ?? null });
      onChanged();
      setDraft(null);
      toast("Checklist saved.", "success");
    } catch (e) {
      toast(`Could not save: ${(e as Error).message}`, "error");
    } finally {
      setBusy(false);
    }
  };
  const remove = async () => {
    if (!draft?.id) return;
    if (!window.confirm(`Delete the checklist “${draft.name}”? Days that use it keep their shifts but lose the checklist.`)) return;
    setBusy(true);
    try {
      await getStore().remove("shift-checklists", draft.id);
      onChanged();
      setDraft(null);
      toast("Checklist deleted.", "success");
    } catch (e) {
      toast(`Could not delete: ${(e as Error).message}`, "error");
    } finally {
      setBusy(false);
    }
  };
  const jobs = draft ? jobsOf(draft.items) : [];

  return (
    <section className="rounded-xl border border-line bg-white p-4 shadow-[0_1px_2px_rgba(23,20,15,0.04)] sm:p-5">
      <h2 className="jd-serif mb-3 text-xl font-semibold text-navy">{draft ? (draft.id ? "Edit checklist" : "New checklist") : "Checklists"}</h2>
      {!draft ? (
        <div className="flex flex-col gap-4">
          <p className="text-xs text-slate-500">
            A checklist is a list of jobs for a Day shift, a Night shift or any shift. Give it to people under “Who does what”: the jobs appear in their My Day on that kind of shift, and each one is closed with a photo.
          </p>
          {(["Day", "Night", "Any"] as const).map((k) => {
            const list = checklists.filter((c) => String(c.shift_kind) === k);
            if (!list.length) return null;
            return (
              <div key={k}>
                <div className="mb-1.5 text-[10px] font-semibold uppercase tracking-[0.22em] text-[#7a5a1f]">{k === "Any" ? "Any shift" : `${k} shift`}</div>
                <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line">
                  {list.map((c) => (
                    <li key={c.id}>
                      <button type="button" onClick={() => canEdit && edit(c)} disabled={!canEdit} className="flex w-full items-center gap-3 px-3 py-2.5 text-left hover:bg-[#fdfcf9] disabled:cursor-default">
                        {k === "Night" ? <Moon className="h-4 w-4 text-slate-500" /> : <Sun className="h-4 w-4 text-[#9a7128]" />}
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-medium text-navy">{String(c.name)}</span>
                          <span className="block text-[11px] text-slate-500">
                            {jobsOf(c.items).length} jobs{c.active === false ? " · not in use" : ""}
                          </span>
                        </span>
                        {canEdit && <Pencil className="h-3.5 w-3.5 text-slate-400" />}
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
          {checklists.length === 0 && <p className="rounded-lg border border-dashed border-line px-4 py-6 text-center text-sm text-slate-500">No checklists yet.</p>}
          {canEdit && (
            <div>
              <Button variant="secondary" icon={Plus} onClick={() => setDraft({ ...BLANK_CHECKLIST })}>
                New checklist
              </Button>
            </div>
          )}
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          <div className="grid gap-3 sm:grid-cols-[1fr_auto]">
            <label className="block">
              <span className="mb-1 block text-[10px] font-medium uppercase tracking-[0.2em] text-slate-500">Name</span>
              <Input value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} placeholder="e.g. Night shift – Front office" />
            </label>
            <div>
              <span className="mb-1 block text-[10px] font-medium uppercase tracking-[0.2em] text-slate-500">Shift</span>
              <div className="inline-flex overflow-hidden rounded-lg border border-line">
                {(["Day", "Night", "Any"] as const).map((k, i) => (
                  <button key={k} type="button" onClick={() => setDraft({ ...draft, shift_kind: k })} className={cn("h-10 px-3 text-xs", i > 0 && "border-l border-line", draft.shift_kind === k ? "bg-navy font-medium text-white" : "text-slate-600 hover:bg-slate-50")}>
                    {k === "Any" ? "Any" : `${k} shift`}
                  </button>
                ))}
              </div>
            </div>
          </div>
          <label className="block">
            <span className="mb-1 block text-[10px] font-medium uppercase tracking-[0.2em] text-slate-500">Jobs · one per line, time first if it has one</span>
            <textarea
              value={draft.items}
              onChange={(e) => setDraft({ ...draft, items: e.target.value })}
              rows={9}
              placeholder={"21:00 Take handover from day shift\n22:00 Lock main gate and check CCTV\nRound of the property – lights, water, pool"}
              className="w-full rounded-lg border border-line bg-white px-3 py-2 font-mono text-sm leading-relaxed text-navy outline-none focus:border-[#d7aa60]"
            />
          </label>
          {jobs.length > 0 && (
            <div className="rounded-lg border border-line bg-[#fbf9f5] p-3">
              <div className="mb-1.5 text-[10px] font-medium uppercase tracking-[0.2em] text-slate-500">Preview · {jobs.length} jobs, each closed with a photo</div>
              <ol className="space-y-1 text-sm text-navy">
                {jobs.map((j, i) => (
                  <li key={i} className="flex gap-3">
                    <span className="w-12 shrink-0 tabular-nums text-slate-400">{j.time ?? "—"}</span>
                    <span>{j.text}</span>
                  </li>
                ))}
              </ol>
            </div>
          )}
          <label className="flex items-center gap-2 text-sm text-slate-700">
            <input type="checkbox" className="h-4 w-4 accent-[#17140f]" checked={draft.active} onChange={(e) => setDraft({ ...draft, active: e.target.checked })} /> In use
          </label>
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-4">
            {draft.id ? (
              <Button variant="ghost" size="sm" icon={Trash2} loading={busy} onClick={() => void remove()}>
                Delete
              </Button>
            ) : (
              <span />
            )}
            <div className="flex gap-2">
              <Button variant="secondary" onClick={() => setDraft(null)}>
                Back
              </Button>
              <Button loading={busy} onClick={() => void save()}>
                Save checklist
              </Button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
