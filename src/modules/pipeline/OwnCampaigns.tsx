"use client";
/**
 * Sales → Campaign pipelines → own campaigns (Jayesh 7 Dec 2026).
 *  - Cards for each campaign the team made, with "New campaign".
 *  - Campaign editor: name, property, what it is, and its own steps (name, what to do, follow up after n days).
 *  - Campaign board: one column per step plus Won / Lost. "+ New lead" adds a lead by hand at Step 1;
 *    "Next step" moves it on and sets the next action and follow-up date from that step.
 */
import Link from "next/link";
import { useState, type ReactNode } from "react";
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, MessageCircle, Pencil, Phone, Plus, Trash2, Trophy, X } from "lucide-react";
import { getStore } from "@/core/data";
import type { Row } from "@/core/schema/types";
import { useUser } from "@/core/auth/AuthProvider";
import { canCreate } from "@/core/auth/access";
import { getEntity } from "@/core/schema/registry";
import { addDays, calendarTodayISO, formatDate } from "@/core/format";
import { newHref, viewHref } from "@/core/routes";
import { useList } from "@/core/ui/hooks";
import { useToast } from "@/core/ui/Toast";
import { Button } from "@/core/ui/Button";
import { Dialog } from "@/core/ui/Dialog";
import { Field, Input, Select, Textarea } from "@/core/ui/Input";
import { Loading } from "@/core/ui/misc";
import { cn } from "@/core/ui/cn";
import { LOST_REASONS } from "@/modules/leads/options";
import { followUpStatus } from "@/modules/leads/entity";
import { DEFAULT_STEPS, stepsOf, type CampaignStep } from "./campaigns";

const PALETTE = ["#64748b", "#0ea5e9", "#4f46e5", "#7c3aed", "#db2777", "#ea580c", "#ca8a04", "#0d9488", "#2563eb", "#9333ea"];
const stepColor = (i: number) => PALETTE[i % PALETTE.length];
const isClosed = (l: Row) => l.stage === "Won" || l.stage === "Lost";
const TONE: Record<string, string> = { Overdue: "bg-rose-100 text-rose-700", Today: "bg-amber-100 text-amber-800", "Call now": "bg-orange-100 text-orange-700", Upcoming: "bg-emerald-50 text-emerald-700", "Not set": "bg-slate-100 text-slate-500", Closed: "bg-slate-100 text-slate-400" };

export function useCanEditCampaigns() {
  const user = useUser();
  return canCreate(user.role, getEntity("leads"));
}

/** Cards of the team's own campaigns, shown at the top of Campaign pipelines. */
export function OwnCampaignCards({ onOpen }: { onOpen: (id: string) => void }) {
  const canEdit = useCanEditCampaigns();
  const { rows: campaigns, reload } = useList("sales-campaigns", { sort: { field: "created_at", dir: "asc" } });
  const { rows: leads } = useList("leads");
  const [edit, setEdit] = useState<Row | "new" | null>(null);
  const list = campaigns.filter((c) => c.active !== false);
  const paused = campaigns.filter((c) => c.active === false);

  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="jd-serif text-xl font-semibold text-navy">Our campaigns</h2>
          <p className="text-sm text-slate-500">Campaigns the sales team made – with your own steps. Add leads by hand and move them step by step.</p>
        </div>
        {canEdit && (
          <Button icon={Plus} onClick={() => setEdit("new")}>
            New campaign
          </Button>
        )}
      </div>
      {list.length === 0 ? (
        <div className="rounded-xl border border-dashed border-line bg-white px-5 py-6 text-sm text-slate-500">
          No campaigns of your own yet.{canEdit ? " Use “New campaign” – give it a name and your steps (Step 1 … Step 8)." : ""}
        </div>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {list.map((c) => (
            <OwnCard key={c.id} c={c} leads={leads.filter((l) => String(l.campaign_id) === String(c.id))} onOpen={() => onOpen(String(c.id))} onEdit={canEdit ? () => setEdit(c) : undefined} />
          ))}
        </div>
      )}
      {paused.length > 0 && (
        <p className="text-xs text-slate-500">
          Paused:{" "}
          {paused.map((c, i) => (
            <button key={c.id} type="button" onClick={() => onOpen(String(c.id))} className="underline underline-offset-2">
              {String(c.name)}
              {i < paused.length - 1 ? ", " : ""}
            </button>
          ))}
        </p>
      )}
      {edit && <CampaignEditor campaign={edit === "new" ? null : edit} onClose={() => setEdit(null)} onSaved={() => void reload()} />}
    </section>
  );
}

function OwnCard({ c, leads, onOpen, onEdit }: { c: Row; leads: Row[]; onOpen: () => void; onEdit?: () => void }) {
  const steps = stepsOf(c);
  const open = leads.filter((l) => !isClosed(l));
  const won = leads.filter((l) => l.stage === "Won").length;
  const overdue = open.filter((l) => followUpStatus(l) === "Overdue").length;
  const per = steps.map((s, i) => ({ s, i, n: open.filter((l) => l.campaign_step === s.name).length }));
  const total = open.length || 1;
  return (
    <section className="flex flex-col rounded-xl border border-[#d7aa60]/60 bg-white">
      <div className="flex items-start justify-between gap-3 border-b border-line px-5 py-4">
        <div className="min-w-0">
          <div className="text-[10px] font-semibold uppercase tracking-[0.2em] text-[#9a7128]">Our campaign</div>
          <h3 className="jd-serif truncate text-xl font-semibold text-navy">{String(c.name)}</h3>
          <p className="truncate text-xs text-slate-500">{String(c.description ?? "") || `${steps.length} steps`}</p>
        </div>
        <div className="flex items-start gap-3">
          <div className="text-right">
            <div className="text-2xl font-semibold tabular-nums text-navy">{leads.length}</div>
            <div className="text-xs text-slate-500">
              {open.length} open · {won} won
            </div>
          </div>
          {onEdit && (
            <button type="button" onClick={onEdit} aria-label={`Edit ${String(c.name)}`} className="rounded-md p-1.5 text-slate-400 hover:bg-slate-50 hover:text-navy">
              <Pencil className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>
      <div className="px-5 py-4">
        <div className="flex h-2.5 overflow-hidden rounded-full bg-slate-100">
          {per.filter((x) => x.n).map((x) => (
            <div key={x.s.name} title={`${x.s.name}: ${x.n}`} style={{ width: `${(x.n / total) * 100}%`, background: stepColor(x.i) }} />
          ))}
        </div>
        <div className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1.5 text-xs">
          {per.map((x) => (
            <div key={x.s.name} className={x.n ? "flex items-center gap-1.5 text-slate-700" : "flex items-center gap-1.5 text-slate-300"}>
              <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: x.n ? stepColor(x.i) : "#e2e8f0" }} />
              <span className="truncate">
                {String(x.i + 1).padStart(2, "0")} {x.s.name}
              </span>
              <span className="ml-auto font-semibold tabular-nums">{x.n}</span>
            </div>
          ))}
        </div>
        {overdue > 0 && <p className="mt-2 text-xs font-medium text-rose-700">{overdue} follow-up{overdue > 1 ? "s" : ""} overdue</p>}
      </div>
      <div className="mt-auto border-t border-line px-5 py-3">
        <button type="button" onClick={onOpen} className="flex w-full items-center justify-center gap-2 rounded-lg bg-navy px-4 py-2.5 text-sm font-semibold text-white hover:opacity-90">
          Open {String(c.name)}
          <ArrowRight className="h-4 w-4" />
        </button>
      </div>
    </section>
  );
}

/** Make or change a campaign and its steps. */
export function CampaignEditor({ campaign, onClose, onSaved }: { campaign: Row | null; onClose: () => void; onSaved: () => void }) {
  const user = useUser();
  const { toast } = useToast();
  const { rows: units } = useList("business-units", { filter: { active: true } });
  const [name, setName] = useState(String(campaign?.name ?? ""));
  const [description, setDescription] = useState(String(campaign?.description ?? ""));
  const [unit, setUnit] = useState(String(campaign?.business_unit_id ?? user.unitId ?? ""));
  const [active, setActive] = useState(campaign ? campaign.active !== false : true);
  const [steps, setSteps] = useState<CampaignStep[]>(campaign ? stepsOf(campaign) : DEFAULT_STEPS.map((s) => ({ ...s })));
  const [busy, setBusy] = useState(false);

  const set = (i: number, patch: Partial<CampaignStep>) => setSteps((ss) => ss.map((s, j) => (j === i ? { ...s, ...patch } : s)));
  const move = (i: number, d: number) =>
    setSteps((ss) => {
      const j = i + d;
      if (j < 0 || j >= ss.length) return ss;
      const out = [...ss];
      [out[i], out[j]] = [out[j], out[i]];
      return out;
    });

  const save = async () => {
    const clean = steps.map((s) => ({ name: s.name.trim(), action: s.action.trim(), days: Math.max(0, Number(s.days) || 0) })).filter((s) => s.name);
    if (!name.trim()) return toast("Give the campaign a name.", "error");
    if (clean.length < 2) return toast("Add at least two steps.", "error");
    if (new Set(clean.map((s) => s.name.toLowerCase())).size !== clean.length) return toast("Two steps have the same name – make each one different.", "error");
    setBusy(true);
    try {
      const store = getStore();
      const values = { name: name.trim(), description: description.trim() || null, business_unit_id: unit || null, steps: clean, active };
      if (campaign) {
        await store.update("sales-campaigns", campaign.id, values);
        // Leads on a step that was renamed or removed go back to Step 1.
        const names = new Set(clean.map((s) => s.name));
        const lost = (await store.list("leads", { filter: { campaign_id: campaign.id } })).filter((l) => !names.has(String(l.campaign_step ?? "")));
        for (const l of lost) await store.update("leads", l.id, { campaign_step: clean[0].name });
      } else await store.create("sales-campaigns", { ...values, created_by: user.staff?.id ?? null });
      toast(campaign ? "Campaign saved." : "Campaign made – add your first lead.", "success");
      onSaved();
      onClose();
    } catch (e) {
      toast(`Could not save: ${(e as Error).message}`, "error");
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!campaign) return;
    if (!window.confirm(`Delete the campaign “${String(campaign.name)}”? Its leads stay in Leads (without this campaign).`)) return;
    setBusy(true);
    try {
      await getStore().remove("sales-campaigns", campaign.id);
      toast("Campaign deleted.", "success");
      onSaved();
      onClose();
    } catch (e) {
      toast(`Could not delete: ${(e as Error).message}`, "error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open wide onClose={onClose} title={campaign ? "Edit campaign" : "New campaign"}>
      <div className="flex flex-col gap-4">
        <div className="grid gap-3 sm:grid-cols-[1.4fr_1fr]">
          <Field label="Campaign name" required>
            <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Diwali packages, Corporate offsite, Wedding season" />
          </Field>
          <Field label="Property">
            <Select value={unit} onChange={(e) => setUnit(e.target.value)}>
              <option value="">All properties</option>
              {units.map((u) => (
                <option key={u.id} value={u.id}>
                  {String(u.name)}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <Field label="What is it (optional)">
          <Textarea rows={2} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Offer, target guests, where the leads come from…" />
        </Field>

        <div>
          <div className="mb-2 flex items-center justify-between">
            <span className="text-sm font-medium text-navy">Steps · in order</span>
            <span className="text-xs text-slate-500">Won and Lost are added at the end by themselves</span>
          </div>
          <ol className="flex flex-col gap-2">
            {steps.map((s, i) => (
              <li key={i} className="grid items-center gap-2 rounded-lg border border-line p-2 sm:grid-cols-[32px_1.1fr_1.6fr_96px_auto]">
                <span className="flex h-7 w-7 items-center justify-center rounded-full text-[11px] font-semibold text-white" style={{ background: stepColor(i) }}>
                  {i + 1}
                </span>
                <Input value={s.name} onChange={(e) => set(i, { name: e.target.value })} placeholder={`Step ${i + 1} name`} aria-label={`Step ${i + 1} name`} />
                <Input value={s.action} onChange={(e) => set(i, { action: e.target.value })} placeholder="What to do at this step" aria-label={`Step ${i + 1} what to do`} />
                <label className="flex items-center gap-1 text-xs text-slate-500">
                  <Input type="number" min={0} value={String(s.days)} onChange={(e) => set(i, { days: Number(e.target.value) })} aria-label={`Step ${i + 1} follow up after days`} className="w-14" />
                  days
                </label>
                <div className="flex gap-0.5">
                  <IconBtn label="Move up" onClick={() => move(i, -1)} disabled={i === 0}>
                    <ArrowUp className="h-3.5 w-3.5" />
                  </IconBtn>
                  <IconBtn label="Move down" onClick={() => move(i, 1)} disabled={i === steps.length - 1}>
                    <ArrowDown className="h-3.5 w-3.5" />
                  </IconBtn>
                  <IconBtn label="Remove step" onClick={() => setSteps((ss) => ss.filter((_, j) => j !== i))}>
                    <X className="h-3.5 w-3.5" />
                  </IconBtn>
                </div>
              </li>
            ))}
          </ol>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <Button variant="secondary" size="sm" icon={Plus} onClick={() => setSteps((ss) => [...ss, { name: "", action: "", days: 1 }])}>
              Add step
            </Button>
            <span className="text-[11px] text-slate-500">“days” = follow up this many days after the lead reaches the step (0 = same day).</span>
          </div>
        </div>

        {campaign && (
          <label className="flex items-center gap-2 text-sm text-slate-700">
            <input type="checkbox" className="h-4 w-4 accent-[#17140f]" checked={active} onChange={(e) => setActive(e.target.checked)} /> Running (untick to pause it)
          </label>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-4">
          {campaign ? (
            <Button variant="ghost" size="sm" icon={Trash2} loading={busy} onClick={() => void remove()}>
              Delete campaign
            </Button>
          ) : (
            <span />
          )}
          <div className="flex gap-2">
            <Button variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button loading={busy} onClick={() => void save()}>
              {campaign ? "Save campaign" : "Make campaign"}
            </Button>
          </div>
        </div>
      </div>
    </Dialog>
  );
}

function IconBtn({ label, onClick, disabled, children }: { label: string; onClick: () => void; disabled?: boolean; children: ReactNode }) {
  return (
    <button type="button" aria-label={label} title={label} disabled={disabled} onClick={onClick} className="flex h-8 w-8 items-center justify-center rounded-md text-slate-500 hover:bg-slate-50 hover:text-navy disabled:opacity-30">
      {children}
    </button>
  );
}

/** One own campaign as a board: a column per step, then Won and Lost. */
export function OwnCampaignBoard({ id, onBack }: { id: string; onBack: () => void }) {
  const { toast } = useToast();
  const canEdit = useCanEditCampaigns();
  const { rows: campaigns, reload: reloadCampaigns, loading: cLoading } = useList("sales-campaigns");
  const { rows: all, reload, loading } = useList("leads", { filter: { campaign_id: id } });
  const { rows: staff } = useList("staff", { filter: { active: true } });
  const [editing, setEditing] = useState(false);
  const [q, setQ] = useState("");
  const [lostFor, setLostFor] = useState<Row | null>(null);
  const [lostReason, setLostReason] = useState<string>(LOST_REASONS[0]);
  const c = campaigns.find((x) => String(x.id) === id) ?? null;
  if (loading || cLoading) return <Loading />;
  if (!c)
    return (
      <div className="rounded-xl border border-line bg-white p-6 text-sm text-slate-500">
        This campaign is not there any more.{" "}
        <button type="button" onClick={onBack} className="underline">
          Back to campaigns
        </button>
      </div>
    );
  const steps = stepsOf(c);
  const today = calendarTodayISO();
  const t = q.trim().toLowerCase();
  const leads = all.filter((l) => !t || `${l.name} ${l.phone} ${l.requirement ?? ""} ${l.city ?? ""}`.toLowerCase().includes(t));
  const name = (sid: unknown) => String(staff.find((s) => s.id === sid)?.name ?? "");
  const indexOf = (l: Row) => Math.max(0, steps.findIndex((s) => s.name === l.campaign_step));

  const update = async (l: Row, values: Record<string, unknown>, msg: string) => {
    try {
      await getStore().update("leads", l.id, values);
      await reload();
      toast(msg, "success");
    } catch (e) {
      toast(`Could not save: ${(e as Error).message}`, "error");
    }
  };
  const goTo = (l: Row, i: number) => {
    const s = steps[i];
    void update(
      l,
      {
        campaign_step: s.name,
        next_action: s.action || null,
        next_follow_up: addDays(today, s.days),
        last_contact: today,
        // The normal stage moves on from New once the lead is being worked.
        ...(i > 0 && (l.stage === "New" || !l.stage) ? { stage: "Contacted" } : {}),
      },
      `${String(l.name)} → ${s.name}`,
    );
  };
  const markWon = (l: Row) => void update(l, { stage: "Won", next_follow_up: null }, `${String(l.name)} won 🎉`);
  const markLost = () => {
    if (!lostFor) return;
    void update(lostFor, { stage: "Lost", lost_reason: lostReason, next_follow_up: null }, `${String(lostFor.name)} marked lost`);
    setLostFor(null);
  };
  const reopen = (l: Row) => void update(l, { stage: "Contacted", lost_reason: null, next_follow_up: today }, `${String(l.name)} reopened`);

  const open = leads.filter((l) => !isClosed(l));
  const columns = [...steps.map((s, i) => ({ key: s.name, title: s.name, hint: s.action, color: stepColor(i), list: open.filter((l) => indexOf(l) === i), i })), { key: "__won", title: "Won", hint: "Booked", color: "#16a34a", list: leads.filter((l) => l.stage === "Won"), i: -1 }, { key: "__lost", title: "Lost", hint: "With the reason", color: "#dc2626", list: leads.filter((l) => l.stage === "Lost"), i: -2 }];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <button type="button" onClick={onBack} className="mb-1 inline-flex items-center gap-1 text-xs text-slate-500 hover:text-navy">
            <ArrowLeft className="h-3.5 w-3.5" /> All campaigns
          </button>
          <div className="text-[10px] font-semibold uppercase tracking-[0.2em] text-[#9a7128]">Our campaign{c.active === false ? " · paused" : ""}</div>
          <h1 className="jd-serif text-2xl font-semibold text-navy">{String(c.name)}</h1>
          {c.description ? <p className="text-sm text-slate-500">{String(c.description)}</p> : null}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search leads" aria-label="Search leads" className="h-9 w-44 rounded-lg border border-line bg-white px-3 text-sm outline-none focus:border-[#d7aa60]" />
          {canEdit && (
            <>
              <Button variant="secondary" icon={Pencil} onClick={() => setEditing(true)}>
                Steps
              </Button>
              <Link href={newHref("leads", { campaign_id: id, campaign_step: steps[0]?.name ?? "", stage: "New", source: "WhatsApp", campaign: String(c.name), business_unit_id: c.business_unit_id ?? undefined })}>
                <span className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-navy px-4 text-sm font-semibold text-white hover:opacity-90">
                  <Plus className="h-4 w-4" /> New lead
                </span>
              </Link>
            </>
          )}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Mini label="Leads" n={leads.length} />
        <Mini label="Open" n={open.length} />
        <Mini label="Follow-up overdue" n={open.filter((l) => followUpStatus(l) === "Overdue").length} warn />
        <Mini label="Won" n={leads.filter((l) => l.stage === "Won").length} good />
      </div>

      <div className="flex gap-3 overflow-x-auto pb-3">
        {columns.map((col) => (
          <section key={col.key} className="flex w-72 shrink-0 flex-col rounded-xl border border-line bg-[#fbf9f5]">
            <header className="border-b border-line px-3 py-2.5" style={{ borderTop: `3px solid ${col.color}` }}>
              <div className="flex items-center justify-between gap-2">
                <span className="truncate text-sm font-semibold text-navy">
                  {col.i >= 0 ? `${col.i + 1}. ` : ""}
                  {col.title}
                </span>
                <span className="rounded-full bg-white px-2 text-xs font-semibold tabular-nums text-slate-600">{col.list.length}</span>
              </div>
              {col.hint ? <p className="mt-0.5 line-clamp-2 text-[11px] text-slate-500">{col.hint}</p> : null}
            </header>
            <div className="flex flex-col gap-2 p-2">
              {col.list.length === 0 && <p className="px-1 py-3 text-center text-[11px] text-slate-400">No leads</p>}
              {col.list.map((l) => {
                const fu = followUpStatus(l);
                const i = indexOf(l);
                const phone = String(l.phone ?? "").replace(/\D/g, "");
                return (
                  <article key={l.id} className="rounded-lg border border-line bg-white p-2.5 shadow-[0_1px_2px_rgba(23,20,15,0.04)]">
                    <Link href={viewHref("leads", l.id)} className="block">
                      <div className="flex items-start justify-between gap-2">
                        <span className="truncate text-sm font-medium text-navy">{String(l.name)}</span>
                        {!isClosed(l) && <span className={cn("shrink-0 rounded px-1.5 py-0.5 text-[10px] font-medium", TONE[fu] ?? TONE["Not set"])}>{fu}</span>}
                      </div>
                      <div className="truncate text-[11px] text-slate-500">
                        {[l.phone, l.requirement, l.visit_from ? formatDate(l.visit_from) : null].filter(Boolean).map(String).join(" · ")}
                      </div>
                      {l.next_action && !isClosed(l) ? <div className="mt-1 line-clamp-2 text-[11px] text-slate-700">→ {String(l.next_action)}</div> : null}
                      {l.stage === "Lost" && l.lost_reason ? <div className="mt-1 text-[11px] text-rose-700">{String(l.lost_reason)}</div> : null}
                      {l.assigned_to ? <div className="mt-1 text-[10px] text-slate-400">{name(l.assigned_to)}</div> : null}
                    </Link>
                    <div className="mt-2 flex items-center gap-1">
                      {phone && (
                        <>
                          <a href={`tel:${phone}`} aria-label="Call" className="flex h-7 w-7 items-center justify-center rounded-md border border-line text-slate-600 hover:border-[#d7aa60]">
                            <Phone className="h-3.5 w-3.5" />
                          </a>
                          <a href={`https://wa.me/${phone.length === 10 ? `91${phone}` : phone}`} target="_blank" rel="noreferrer" aria-label="WhatsApp" className="flex h-7 w-7 items-center justify-center rounded-md border border-line text-emerald-600 hover:border-emerald-400">
                            <MessageCircle className="h-3.5 w-3.5" />
                          </a>
                        </>
                      )}
                      {canEdit && !isClosed(l) && (
                        <div className="ml-auto flex items-center gap-1">
                          {i > 0 && (
                            <button type="button" onClick={() => goTo(l, i - 1)} aria-label="Back one step" title="Back one step" className="flex h-7 w-7 items-center justify-center rounded-md border border-line text-slate-500 hover:border-slate-400">
                              <ArrowLeft className="h-3.5 w-3.5" />
                            </button>
                          )}
                          {i < steps.length - 1 ? (
                            <button type="button" onClick={() => goTo(l, i + 1)} className="inline-flex h-7 items-center gap-1 rounded-md bg-navy px-2 text-[11px] font-semibold text-white hover:opacity-90" title={`Move to ${steps[i + 1].name}`}>
                              Next <ArrowRight className="h-3 w-3" />
                            </button>
                          ) : (
                            <button type="button" onClick={() => markWon(l)} className="inline-flex h-7 items-center gap-1 rounded-md bg-emerald-600 px-2 text-[11px] font-semibold text-white">
                              <Trophy className="h-3 w-3" /> Won
                            </button>
                          )}
                          <button type="button" onClick={() => setLostFor(l)} aria-label="Lost" title="Mark lost" className="flex h-7 w-7 items-center justify-center rounded-md border border-line text-rose-600 hover:border-rose-300">
                            <X className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      )}
                      {canEdit && isClosed(l) && (
                        <button type="button" onClick={() => reopen(l)} className="ml-auto text-[11px] text-slate-500 underline">
                          Reopen
                        </button>
                      )}
                    </div>
                    {canEdit && !isClosed(l) && i < steps.length - 1 && (
                      <button type="button" onClick={() => markWon(l)} className="mt-1.5 text-[10px] text-emerald-700 underline">
                        Booked already? Mark won
                      </button>
                    )}
                  </article>
                );
              })}
            </div>
          </section>
        ))}
      </div>

      {editing && (
        <CampaignEditor
          campaign={c}
          onClose={() => setEditing(false)}
          onSaved={() => {
            void reloadCampaigns();
            void reload();
          }}
        />
      )}
      {lostFor && (
        <Dialog open onClose={() => setLostFor(null)} title={`Lost – ${String(lostFor.name)}`}>
          <div className="flex flex-col gap-4">
            <Field label="Why was it lost?">
              <Select value={lostReason} onChange={(e) => setLostReason(e.target.value)}>
                {LOST_REASONS.map((r) => (
                  <option key={r}>{r}</option>
                ))}
              </Select>
            </Field>
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setLostFor(null)}>
                Cancel
              </Button>
              <Button variant="danger" onClick={markLost}>
                Mark lost
              </Button>
            </div>
          </div>
        </Dialog>
      )}
    </div>
  );
}

function Mini({ label, n, warn, good }: { label: string; n: number; warn?: boolean; good?: boolean }) {
  return (
    <div className="rounded-xl border border-line bg-white px-4 py-3">
      <div className="text-[10px] uppercase tracking-[0.18em] text-slate-500">{label}</div>
      <div className={cn("jd-serif text-2xl font-semibold tabular-nums", warn && n ? "text-rose-700" : good && n ? "text-emerald-700" : "text-navy")}>{n}</div>
    </div>
  );
}
