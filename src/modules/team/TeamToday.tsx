"use client";
/**
 * HR → Team today (10 Dec 2026). For the Chairman and the Director, from anywhere:
 * - who is on duty, who has not come, who is on a day off
 * - what each person is doing right now ("Shuru kiya") or did last, and who has done nothing for 2 hours
 * - each person's jobs for the day (done / open / late), with "+ Kaam do" to give a job from the phone
 * - a live feed of everything the team does in the app (tasks, attendance, bookings, payments, petty cash …)
 * - the pending list, and the day's report as a PDF.
 * The Task manager / Property supervisor also sees it, to give jobs and to mark a helper's job done with a photo.
 */
import { useEffect, useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import { AlertTriangle, Camera, CheckCircle2, Clock, Download, FileText, Image as ImageIcon, LogIn, LogOut, Play, Plus, Radio, Share2, UserX, Users } from "lucide-react";
import type { Row } from "@/core/schema/types";
import { getStore } from "@/core/data";
import { useUser } from "@/core/auth/AuthProvider";
import { addDays, calendarTodayISO, TIMEZONE } from "@/core/format";
import { viewHref } from "@/core/routes";
import { getEntityByTable } from "@/core/schema/registry";
import { Button } from "@/core/ui/Button";
import { Dialog } from "@/core/ui/Dialog";
import { Field, Input, Textarea } from "@/core/ui/Input";
import { useList } from "@/core/ui/hooks";
import { Loading } from "@/core/ui/misc";
import { useToast } from "@/core/ui/Toast";
import { cn } from "@/core/ui/cn";
import { CompleteTaskDialog } from "@/core/ui/CompleteTask";
import { shareOrDownload } from "@/core/pdf";
import { byTier, shiftsForDay } from "@/modules/home/Roster";
import { pretty } from "@/modules/attendance/shifts";
import { useHoldsPost, useIsPropertySupervisor } from "@/modules/night-audit/access";
import { ago, isLate, minutesSince, timeLabel } from "./TaskButtons";
import { teamDayReport, type PersonDay } from "./report";
import { PhoneAlerts } from "./PhoneAlerts";

/** No work in the app for this long while on duty = shown in red. */
export const IDLE_MIN = 120;

export function useCanSeeTeam() {
  const user = useUser();
  const tm = useHoldsPost(user, "task_manager");
  const sup = useIsPropertySupervisor(user);
  return { full: !!user.post || user.role === "owner", lead: !!user.post || user.role === "owner" || tm || sup };
}

const clock = (iso: unknown) => (iso ? new Date(String(iso)).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", timeZone: TIMEZONE }) : "");
const initials = (n: unknown) =>
  String(n ?? "")
    .split(" ")
    .filter((w) => /^[A-Za-z]/.test(w))
    .slice(0, 2)
    .map((w) => w[0].toUpperCase())
    .join("") || "?";
const money = (n: unknown) => `₹${Number(n).toLocaleString("en-IN", { maximumFractionDigits: 0 })}`;

const KIND: Record<string, { icon: typeof Play; tone: string; label: string }> = {
  task_done: { icon: CheckCircle2, tone: "bg-emerald-50 text-emerald-700", label: "Kaam poora" },
  self_done: { icon: CheckCircle2, tone: "bg-emerald-50 text-emerald-700", label: "Khud kiya" },
  task_started: { icon: Play, tone: "bg-sky-50 text-sky-700", label: "Shuru kiya" },
  task_assigned: { icon: Plus, tone: "bg-[#faf3e3] text-[#9a7128]", label: "Kaam diya" },
  check_in: { icon: LogIn, tone: "bg-navy/5 text-navy", label: "Aaya" },
  check_out: { icon: LogOut, tone: "bg-slate-100 text-slate-600", label: "Gaya" },
  entry: { icon: FileText, tone: "bg-violet-50 text-violet-700", label: "Entry" },
};
const MONEY_TABLES = ["payments", "petty_cash", "vouchers", "expenses", "purchases", "daily_reports", "shift_closes", "kots", "gas_logs", "wastage"];

function feedHref(f: Row): string | null {
  const def = getEntityByTable(String(f.entity));
  return def && f.record_id ? viewHref(def.name, String(f.record_id)) : null;
}

export function TeamToday() {
  const user = useUser();
  const access = useCanSeeTeam();
  const today = calendarTodayISO();
  const [date, setDate] = useState(today);
  const [now, setNow] = useState(new Date());
  const [filter, setFilter] = useState<"all" | "tasks" | "money" | "attendance">("all");
  const [who, setWho] = useState<string | null>(null);
  const [assignFor, setAssignFor] = useState<string[] | null>(null);
  const [marking, setMarking] = useState<{ task: Row; name: string } | null>(null);
  const [pdfBusy, setPdfBusy] = useState<"d" | "s" | null>(null);
  const { toast } = useToast();
  const isToday = date === today;

  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 60000);
    return () => clearInterval(t);
  }, []);

  const { rows: staffRows, loading } = useList("staff", { filter: { active: true }, sort: { field: "name", dir: "asc" } });
  const { rows: posts } = useList("org-posts");
  const { rows: feed, reload: reloadFeed } = useList("activity-feed", { range: { at: { gte: `${date}T00:00:00+05:30`, lte: `${date}T23:59:59+05:30` } }, sort: { field: "at", dir: "desc" }, limit: 1000 });
  const { rows: tasks, reload: reloadTasks } = useList("tasks", { range: { due: { gte: addDays(date, -14), lte: date } } });
  const { rows: att } = useList("attendance", { filter: { date } });
  const { rows: roster } = useList("shift-roster", { filter: { date } });

  // tasks is not in the realtime publication: refresh it whenever the feed moves (a task started / done writes a feed line).
  useEffect(() => {
    void reloadTasks();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [feed.length]);
  useEffect(() => {
    if (!isToday) return;
    const t = setInterval(() => void reloadFeed(), 120000);
    return () => clearInterval(t);
  }, [isToday, reloadFeed]);

  const postEmails = useMemo(() => new Set(posts.filter((p) => (p.post === "chairman" || p.post === "director") && p.email).map((p) => String(p.email).toLowerCase())), [posts]);
  const chairmanEmail = String(posts.find((p) => p.post === "chairman")?.email ?? "").toLowerCase();
  // Everyone but the Chairman (the page is for him).
  const team = staffRows.filter((s) => s.role !== "owner" && String(s.email ?? "").toLowerCase() !== chairmanEmail);
  const nameOf = (id: unknown) => String(staffRows.find((s) => s.id === id)?.name ?? "—");

  const people: PersonDay[] = useMemo(
    () =>
      team.map((s) => {
        const a = att.find((x) => x.staff_id === s.id) ?? null;
        const r = roster.find((x) => x.staff_id === s.id) ?? null;
        const shift = shiftsForDay(s, r);
        const mine = feed.filter((f) => f.staff_id === s.id);
        const dayTasks = tasks.filter((t) => t.assigned_to === s.id && (String(t.due) === date || (t.status !== "Done" && String(t.due) < date)));
        const todays = dayTasks.filter((t) => String(t.due) === date);
        const open = dayTasks.filter((t) => t.status !== "Done");
        const late = open.filter((t) => isLate(t, today, now) || (!isToday && String(t.due) <= date));
        const doing = open.filter((t) => t.started_at).sort((x, y) => String(y.started_at).localeCompare(String(x.started_at)))[0] ?? null;
        const work = mine.filter((f) => f.kind !== "check_out" && f.kind !== "task_assigned");
        const lastAt = work[0]?.at ?? null;
        const onDuty = !!a?.checked_in_at && !a?.checked_out_at;
        const quietMin = onDuty && isToday ? minutesSince(doing ? now.toISOString() : (lastAt ?? a?.checked_in_at), now.getTime()) : 0;
        return {
          staff: s,
          attendance: a,
          off: shift.off,
          shift: shift.off ? "Day off" : shift.single ? `${pretty(shift.s1[0])} – ${pretty(shift.s1[1])}` : `${pretty(shift.s1[0])} – ${pretty(shift.s1[1])}, ${pretty(shift.s2[0])} – ${pretty(shift.s2[1])}`,
          onDuty,
          feed: mine,
          tasksToday: todays,
          done: todays.filter((t) => t.status === "Done"),
          open,
          late,
          doing,
          last: work.find((f) => f.kind !== "check_in") ?? null,
          entries: mine.filter((f) => f.kind === "entry").length,
          idle: onDuty && !doing && quietMin >= IDLE_MIN,
          quietMin,
        };
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [team.length, staffRows, att, roster, feed, tasks, date, now],
  );

  if (!access.lead) {
    return <div className="mx-auto max-w-xl rounded-2xl border border-line bg-white p-6 text-sm text-slate-600">Team today is for the Chairman, the Director and the Task manager.</div>;
  }

  const working = people.filter((p) => !p.off);
  const tiles = {
    onDuty: people.filter((p) => p.onDuty).length,
    notIn: working.filter((p) => !p.attendance?.checked_in_at).length,
    done: people.reduce((n, p) => n + p.done.length, 0),
    total: people.reduce((n, p) => n + p.tasksToday.length, 0),
    late: people.reduce((n, p) => n + p.late.length, 0),
    idle: people.filter((p) => p.idle).length,
  };
  const shownFeed = feed.filter((f) => (!who || f.staff_id === who) && (filter === "all" || (filter === "tasks" ? String(f.kind).startsWith("task") || f.kind === "self_done" : filter === "money" ? MONEY_TABLES.includes(String(f.entity)) : f.kind === "check_in" || f.kind === "check_out")));
  const pending = people.flatMap((p) => p.open.map((t) => ({ t, p }))).sort((a, b) => Number(isLate(b.t, today, now)) - Number(isLate(a.t, today, now)) || String(a.t.due).localeCompare(String(b.t.due)));

  const pdf = async (share: boolean) => {
    setPdfBusy(share ? "s" : "d");
    try {
      const blob = teamDayReport({ date, people, by: user.name, nameOf });
      const how = await shareOrDownload(blob, `Team report ${date}.pdf`, `Team report ${date}`, share);
      toast(how === "shared" ? "Report ready to share." : "Report downloaded.", "success");
    } catch (e) {
      toast(`Could not make the report: ${(e as Error).message}`, "error");
    } finally {
      setPdfBusy(null);
    }
  };

  return (
    <div className="mx-auto max-w-7xl space-y-5 pb-10">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-[11px] uppercase tracking-[0.26em] text-[#9a7128]">HR · Team</p>
          <h1 className="jd-serif text-3xl font-light text-navy">Team {isToday ? "today" : "on " + new Date(date + "T00:00:00").toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" })}</h1>
          <p className="text-sm text-slate-500">Kaun kya kar raha hai, kya hua, kya baaki hai{isToday ? " · updates live" : ""}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Input type="date" value={date} max={today} onChange={(e) => e.target.value && setDate(e.target.value)} className="w-40" />
          <Button variant="secondary" icon={Download} loading={pdfBusy === "d"} onClick={() => void pdf(false)}>Report PDF</Button>
          <Button variant="secondary" icon={Share2} loading={pdfBusy === "s"} onClick={() => void pdf(true)}>Share</Button>
          <Button icon={Plus} onClick={() => setAssignFor([])}>Kaam do</Button>
        </div>
      </div>

      {access.full && <PhoneAlerts />}

      {/* Tiles */}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <Tile icon={Users} label="On duty now" value={tiles.onDuty} tone="navy" />
        <Tile icon={UserX} label="Not checked in" value={tiles.notIn} tone={tiles.notIn ? "red" : "green"} hint={`${working.length} working today`} />
        <Tile icon={CheckCircle2} label="Jobs done" value={`${tiles.done}/${tiles.total}`} tone="green" hint={tiles.total ? `${Math.round((tiles.done / tiles.total) * 100)}% of today's jobs` : "no jobs for today"} />
        <Tile icon={AlertTriangle} label="Late / pending" value={tiles.late} tone={tiles.late ? "red" : "green"} />
        <Tile icon={Clock} label={`Quiet ${IDLE_MIN / 60}h+`} value={tiles.idle} tone={tiles.idle ? "red" : "green"} hint="on duty, nothing in the app" />
        <Tile icon={Radio} label="Updates today" value={feed.length} tone="navy" />
      </div>

      {loading ? (
        <Loading />
      ) : (
        <div className="grid gap-5 lg:grid-cols-5">
          {/* People */}
          <div className="space-y-5 lg:col-span-3">
            {byTier(people.map((p) => p.staff), postEmails).map((g) => (
              <section key={g.key}>
                <div className="mb-2 flex items-baseline gap-2">
                  <span className="text-[10px] font-semibold uppercase tracking-[0.22em] text-[#7a5a1f]">{g.label}</span>
                  <span className="text-[11px] text-slate-500">{g.people.length}</span>
                </div>
                <div className="grid gap-3 md:grid-cols-2">
                  {g.people.map((s) => {
                    const p = people.find((x) => x.staff.id === s.id)!;
                    return <PersonCard key={s.id} p={p} isToday={isToday} now={now} selected={who === s.id} onSelect={() => setWho(who === s.id ? null : String(s.id))} onAssign={() => setAssignFor([String(s.id)])} onMark={(t) => setMarking({ task: t, name: String(s.name) })} />;
                  })}
                </div>
              </section>
            ))}
          </div>

          {/* Live feed */}
          <section className="rounded-2xl border border-line bg-white shadow-sm lg:col-span-2 lg:sticky lg:top-4 lg:max-h-[calc(100vh-2rem)] lg:overflow-hidden lg:flex lg:flex-col">
            <header className="border-b border-line px-4 py-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="flex items-center gap-2 text-base font-semibold text-navy">
                  {isToday && <span className="h-2 w-2 animate-pulse rounded-full bg-emerald-500" />} Live feed
                </h2>
                {who && (
                  <button type="button" onClick={() => setWho(null)} className="rounded-full bg-navy px-2.5 py-0.5 text-[11px] text-white">
                    {nameOf(who).split(" ")[0]} ✕
                  </button>
                )}
              </div>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {(
                  [
                    ["all", "Sab"],
                    ["tasks", "Kaam"],
                    ["money", "Paisa"],
                    ["attendance", "Aana-jaana"],
                  ] as const
                ).map(([k, l]) => (
                  <button key={k} type="button" onClick={() => setFilter(k)} className={cn("rounded-full border px-2.5 py-1 text-xs", filter === k ? "border-navy bg-navy text-white" : "border-line text-slate-600 hover:bg-slate-50")}>
                    {l}
                  </button>
                ))}
              </div>
            </header>
            <ol className="flex-1 divide-y divide-line overflow-y-auto">
              {shownFeed.length === 0 && <li className="px-4 py-10 text-center text-sm text-slate-400">Abhi koi update nahi.</li>}
              {shownFeed.slice(0, 300).map((f) => {
                const k = KIND[String(f.kind)] ?? KIND.entry;
                const href = feedHref(f);
                const body = (
                  <div className="flex gap-3 px-4 py-3 hover:bg-slate-50">
                    <span className={cn("mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full", k.tone)}>
                      <k.icon className="h-4 w-4" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="truncate text-sm font-medium text-navy">{nameOf(f.staff_id)}</span>
                        <span className="shrink-0 text-[11px] tabular-nums text-slate-400">{clock(f.at)}</span>
                      </div>
                      <p className="text-sm text-slate-700">
                        <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">{k.label} · </span>
                        {String(f.title)}
                        {f.amount != null && Number(f.amount) > 0 ? <b className="ml-1 font-semibold text-navy">{money(f.amount)}</b> : null}
                      </p>
                      <p className="flex flex-wrap items-center gap-x-2 text-xs text-slate-500">
                        {f.detail ? <span className="truncate">{String(f.detail)}</span> : null}
                        {f.photo ? (
                          <span className="inline-flex items-center gap-0.5 text-emerald-700">
                            <ImageIcon className="h-3 w-3" /> photo
                          </span>
                        ) : null}
                        {f.actor_id ? <span className="text-[#9a7128]">marked by {nameOf(f.actor_id).split(" ")[0]}</span> : null}
                      </p>
                    </div>
                  </div>
                );
                return <li key={f.id}>{href ? <Link href={href}>{body}</Link> : body}</li>;
              })}
            </ol>
          </section>
        </div>
      )}

      {/* Pending */}
      <section className="rounded-2xl border border-line bg-white p-5 shadow-sm">
        <div className="mb-3 flex items-baseline justify-between">
          <h2 className="text-base font-semibold text-navy">Pending kaam · {pending.length}</h2>
          <span className="text-xs text-slate-500">late upar</span>
        </div>
        {pending.length === 0 ? (
          <p className="rounded-xl bg-emerald-50 px-4 py-5 text-center text-sm text-emerald-700">Sab kaam poore. 👍</p>
        ) : (
          <ul className="divide-y divide-line">
            {pending.slice(0, 80).map(({ t, p }) => {
              const late = isLate(t, today, now);
              return (
                <li key={t.id} className="flex flex-wrap items-center gap-3 py-2.5">
                  <span className={cn("h-2 w-2 shrink-0 rounded-full", late ? "bg-red-500" : t.started_at ? "bg-sky-500" : "bg-amber-400")} />
                  <Link href={viewHref("tasks", String(t.id))} className="min-w-0 flex-1">
                    <span className="block truncate text-sm text-navy">{String(t.title)}</span>
                    <span className={cn("text-xs", late ? "font-medium text-red-600" : "text-slate-500")}>
                      {String(p.staff.name)} · {late ? "Late · " : ""}due {String(t.due) === today ? "today" : new Date(String(t.due) + "T00:00:00").toLocaleDateString("en-IN", { day: "numeric", month: "short" })}
                      {t.due_time ? ` by ${timeLabel(t.due_time)}` : ""}
                      {t.started_at ? ` · started ${clock(t.started_at)}` : " · not started"}
                    </span>
                  </Link>
                  <button type="button" onClick={() => setMarking({ task: t, name: String(p.staff.name) })} className="inline-flex items-center gap-1 rounded-lg border border-line px-2.5 py-1 text-xs text-slate-600 hover:bg-slate-50">
                    <Camera className="h-3 w-3" /> Mark done
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {assignFor && <QuickAssign staff={team} postEmails={postEmails} initial={assignFor} date={isToday ? today : date} onClose={() => setAssignFor(null)} onSaved={() => { setAssignFor(null); void reloadTasks(); void reloadFeed(); }} />}
      <CompleteTaskDialog
        task={marking?.task ?? null}
        personName={marking?.name ?? ""}
        doneBy={(user.staff?.id as string | undefined) ?? null}
        markedBy={user.name}
        onClose={() => setMarking(null)}
        onDone={() => {
          setMarking(null);
          void reloadTasks();
          void reloadFeed();
        }}
      />
    </div>
  );
}

function Tile({ icon: Icon, label, value, hint, tone }: { icon: typeof Play; label: string; value: ReactNode; hint?: string; tone: "navy" | "green" | "red" }) {
  const tones = { navy: "bg-navy/5 text-navy", green: "bg-emerald-50 text-emerald-700", red: "bg-red-50 text-red-600" };
  return (
    <div className="flex items-center gap-3 rounded-xl border border-line bg-white px-4 py-3.5 shadow-sm">
      <span className={cn("flex h-10 w-10 shrink-0 items-center justify-center rounded-lg", tones[tone])}>
        <Icon className="h-5 w-5" />
      </span>
      <div className="min-w-0">
        <div className="text-[10px] uppercase tracking-[0.16em] text-slate-500">{label}</div>
        <div className={cn("jd-serif text-2xl font-semibold leading-tight", tone === "red" ? "text-red-600" : "text-navy")}>{value}</div>
        {hint && <div className="truncate text-[11px] text-slate-500">{hint}</div>}
      </div>
    </div>
  );
}

function PersonCard({ p, isToday, now, selected, onSelect, onAssign, onMark }: { p: PersonDay; isToday: boolean; now: Date; selected: boolean; onSelect: () => void; onAssign: () => void; onMark: (t: Row) => void }) {
  const a = p.attendance;
  const status = p.off
    ? { text: "Day off", tone: "bg-slate-100 text-slate-500" }
    : p.onDuty
      ? { text: `On duty · in ${clock(a?.checked_in_at)}`, tone: "bg-emerald-50 text-emerald-700" }
      : a?.checked_out_at
        ? { text: `Gaya ${clock(a.checked_out_at)}${a?.worked_minutes ? ` · ${ago(Number(a?.worked_minutes))}` : ""}`, tone: "bg-slate-100 text-slate-600" }
        : { text: "Check-in nahi kiya", tone: "bg-red-50 text-red-600" };
  const pct = p.tasksToday.length ? Math.round((p.done.length / p.tasksToday.length) * 100) : 0;
  return (
    <article className={cn("flex flex-col rounded-xl border bg-white p-4 shadow-sm transition", p.idle ? "border-red-300 ring-1 ring-red-200" : selected ? "border-navy" : "border-line")}>
      <header className="flex items-center gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-[#d7aa60]/50 bg-[#faf5ea] text-xs font-semibold text-[#7a5a1f]">{initials(p.staff.name)}</span>
        <button type="button" onClick={onSelect} className="min-w-0 flex-1 text-left">
          <p className="truncate text-sm font-semibold text-navy">{String(p.staff.name)}</p>
          <p className="truncate text-[11px] text-slate-500">{String(p.staff.designation ?? "")} · {p.shift}</p>
        </button>
        <span className={cn("shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium", status.tone)}>{status.text}</span>
      </header>

      {/* Now */}
      <div className="mt-3 rounded-lg bg-slate-50 px-3 py-2 text-sm">
        {p.doing ? (
          <p className="text-sky-800">
            <span className="mr-1 inline-block h-2 w-2 animate-pulse rounded-full bg-sky-500" /> <b className="font-medium">Abhi:</b> {String(p.doing.title)}
            <span className="text-xs text-sky-600"> · {ago(minutesSince(p.doing.started_at, now.getTime()))} se</span>
          </p>
        ) : p.idle ? (
          <p className="font-medium text-red-600">⚠ {ago(p.quietMin)} se app mein koi kaam nahi</p>
        ) : p.last ? (
          <p className="truncate text-slate-600">
            <span className="text-xs text-slate-400">Last {clock(p.last.at)}{isToday ? ` (${ago(minutesSince(p.last.at, now.getTime()))} pehle)` : ""}: </span>
            {String(p.last.title)}
          </p>
        ) : (
          <p className="text-slate-400">{p.off ? "Aaj chhutti" : "Aaj abhi tak koi update nahi"}</p>
        )}
      </div>

      {/* Jobs */}
      <div className="mt-3 flex items-center justify-between text-xs">
        <span className="text-slate-500">
          Aaj ke kaam <b className="text-navy">{p.done.length}/{p.tasksToday.length}</b>
          {p.entries ? <> · {p.entries} entries</> : null}
        </span>
        {p.late.length > 0 && <span className="font-medium text-red-600">{p.late.length} late</span>}
      </div>
      {p.tasksToday.length > 0 && (
        <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-slate-100">
          <div className={cn("h-full rounded-full", pct === 100 ? "bg-emerald-500" : "bg-[#9a7128]")} style={{ width: `${pct}%` }} />
        </div>
      )}
      {p.open.length > 0 && (
        <ul className="mt-2 space-y-1">
          {p.open.slice(0, 4).map((t) => (
            <li key={t.id} className="flex items-center gap-2 text-xs">
              <span className={cn("h-1.5 w-1.5 shrink-0 rounded-full", isLate(t, undefined, now) ? "bg-red-500" : t.started_at ? "bg-sky-500" : "bg-amber-400")} />
              <Link href={viewHref("tasks", String(t.id))} className="min-w-0 flex-1 truncate text-slate-700 hover:underline">
                {String(t.title)}
                {t.due_time ? <span className="text-slate-400"> · {timeLabel(t.due_time)}</span> : null}
              </Link>
              <button type="button" onClick={() => onMark(t)} className="shrink-0 text-[11px] text-[#9a7128] underline underline-offset-2" title="Check the work and mark it done with a photo">
                mark
              </button>
            </li>
          ))}
          {p.open.length > 4 && <li className="text-[11px] text-slate-400">+{p.open.length - 4} more</li>}
        </ul>
      )}

      <div className="mt-3 flex items-center gap-2 border-t border-line pt-3">
        <button type="button" onClick={onAssign} className="inline-flex items-center gap-1 rounded-md border border-dashed border-[#d7aa60] px-2.5 py-1 text-xs font-medium text-[#9a7128] hover:bg-[#faf5ea]">
          <Plus className="h-3 w-3" /> Kaam do
        </button>
        <button type="button" onClick={onSelect} className="text-xs text-slate-500 underline underline-offset-2">
          {selected ? "Sabka feed" : "Sirf iska feed"}
        </button>
        <span className="ml-auto text-[11px] text-slate-400">{p.feed.length} updates</span>
      </div>
    </article>
  );
}

const PRIORITIES = ["High", "Medium", "Low"];
function QuickAssign({ staff, postEmails, initial, date, onClose, onSaved }: { staff: Row[]; postEmails: Set<string>; initial: string[]; date: string; onClose: () => void; onSaved: () => void }) {
  const user = useUser();
  const { toast } = useToast();
  const [f, setF] = useState({ title: "", who: initial, due: date, time: "", priority: "Medium", notes: "" });
  const [busy, setBusy] = useState(false);
  const toggle = (id: string) => setF((x) => ({ ...x, who: x.who.includes(id) ? x.who.filter((y) => y !== id) : [...x.who, id] }));
  const save = async () => {
    if (f.title.trim().length < 3) return toast("Likho kya kaam karna hai", "error");
    if (!f.who.length) return toast("Kam se kam ek insaan chuno", "error");
    setBusy(true);
    try {
      for (const id of f.who) {
        const s = staff.find((x) => x.id === id);
        await getStore().create("tasks", {
          title: f.title.trim(),
          business_unit_id: s?.business_unit_id ?? user.unitId,
          type: "Other",
          priority: f.priority,
          assigned_to: id,
          due: f.due || null,
          due_time: f.time || null,
          status: "Open",
          points: 1,
          notes: [f.notes.trim(), `Given by ${user.name}`].filter(Boolean).join("\n"),
          created_by: user.staff?.id ?? null,
        });
      }
      toast(`Kaam diya: ${f.who.length} ${f.who.length === 1 ? "insaan" : "log"} – unke My Day mein aa gaya`, "success");
      onSaved();
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open wide onClose={onClose} title="Kaam do">
      <div className="flex flex-col gap-4">
        <Field label="Kya kaam karna hai" required>
          <Input autoFocus value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} placeholder="e.g. Cottage 3 ki deep cleaning, 2 baje tak" />
        </Field>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-[1fr_130px_auto]">
          <Field label="Kis din tak">
            <Input type="date" value={f.due} min={calendarTodayISO()} onChange={(e) => setF({ ...f, due: e.target.value })} />
          </Field>
          <Field label="Kitne baje tak">
            <Input type="time" value={f.time} onChange={(e) => setF({ ...f, time: e.target.value })} />
          </Field>
          <div className="col-span-2 sm:col-span-1">
            <span className="mb-1 block text-sm font-medium text-navy">Priority</span>
            <div className="inline-flex overflow-hidden rounded-lg border border-line">
              {PRIORITIES.map((p, i) => (
                <button key={p} type="button" onClick={() => setF({ ...f, priority: p })} className={cn("h-10 px-3 text-xs", i > 0 && "border-l border-line", f.priority === p ? "bg-navy font-medium text-white" : "text-slate-600 hover:bg-slate-50")}>
                  {p}
                </button>
              ))}
            </div>
          </div>
        </div>
        <div>
          <p className="mb-1.5 text-sm font-medium text-navy">
            Kisko <span className="text-red-600">*</span> <span className="font-normal text-slate-500">· ek ya zyada · {f.who.length} chune</span>
          </p>
          <div className="flex max-h-56 flex-col gap-3 overflow-y-auto rounded-lg border border-line p-3">
            {byTier(staff, postEmails).map((g) => {
              const ids = g.people.map((s) => String(s.id));
              const all = ids.every((id) => f.who.includes(id));
              return (
                <div key={g.key}>
                  <div className="mb-1.5 flex items-center gap-2">
                    <span className="text-[10px] font-semibold uppercase tracking-[0.22em] text-[#7a5a1f]">{g.label}</span>
                    <button type="button" onClick={() => setF((x) => ({ ...x, who: all ? x.who.filter((y) => !ids.includes(y)) : [...new Set([...x.who, ...ids])] }))} className="text-[11px] text-[#9a7128] underline underline-offset-2">
                      {all ? "Clear" : "Sab"}
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {g.people.map((s) => (
                      <button key={s.id} type="button" onClick={() => toggle(String(s.id))} className={cn("rounded-full border px-3 py-1.5 text-sm", f.who.includes(String(s.id)) ? "border-[#17140f] bg-[#17140f] text-white" : "border-line bg-white text-slate-700 hover:border-slate-400")}>
                        {String(s.name)}
                      </button>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
        <Field label="Details (optional)">
          <Textarea rows={2} value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} />
        </Field>
        <div className="flex justify-end gap-2 border-t border-line pt-4">
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button icon={Plus} loading={busy} onClick={() => void save()}>Kaam do</Button>
        </div>
      </div>
    </Dialog>
  );
}

