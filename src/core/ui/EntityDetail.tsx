"use client";
/** Generic record page: fields, module actions, edit/delete, related-record tabs. */
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Pencil, Trash2 } from "lucide-react";
import type { EntityAction } from "@/core/schema/types";
import { getEntity } from "@/core/schema/registry";
import { getStore } from "@/core/data";
import { deleteRecord, recordTitle } from "@/core/data/service";
import { useUser } from "@/core/auth/AuthProvider";
import { canCreate, canDelete, canUpdate } from "@/core/auth/access";
import { DELETE_BY_REQUEST } from "@/modules/edit-requests/entity";
import { Textarea } from "./Input";
import { listHref } from "@/core/routes";
import { formatDateTime } from "@/core/format";
import { Button } from "./Button";
import { Dialog } from "./Dialog";
import { EntityForm } from "./EntityForm";
import { EntityList } from "./EntityList";
import { FieldValue } from "./FieldValue";
import { useRecord, useRelationMaps } from "./hooks";
import { Loading, ErrorBox, PageHeader } from "./misc";
import { useToast } from "./Toast";
import { cn } from "./cn";

export function EntityDetail({ entity, id, startEditing }: { entity: string; id: string; startEditing?: boolean }) {
  const def = getEntity(entity);
  const user = useUser();
  const router = useRouter();
  const { toast, confirm } = useToast();
  const { row, loading, error, reload } = useRecord(entity, id);
  const maps = useRelationMaps(def);
  const [editing, setEditing] = useState(Boolean(startEditing));
  const [tab, setTab] = useState(0);
  const [busy, setBusy] = useState<string | null>(null);
  // Action that asks for a few fields first (e.g. "Mark done" → resolution notes + photo).
  const [formAction, setFormAction] = useState<EntityAction | null>(null);
  const [askDelete, setAskDelete] = useState(false);
  const [deleteReason, setDeleteReason] = useState("");
  const [sending, setSending] = useState(false);

  if (loading) return <Loading />;
  if (error) return <ErrorBox message={error} />;
  if (!row) return <ErrorBox message={`${def.labelSingular} not found.`} />;

  const staffId = (user.staff?.id as string | undefined) ?? null;
  const statusField = def.fields.find((f) => f.type === "select" && (f.name === "status" || f.name === "stage"));

  const actionCtx = (record = row) => ({ record, store: getStore(), staffId, navigate: (href: string) => router.push(href), toast, confirm, refresh: reload });

  const runAction = async (a: EntityAction) => {
    if (a.form) {
      setFormAction(a);
      return;
    }
    setBusy(a.id);
    try {
      await a.run?.(actionCtx());
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setBusy(null);
    }
  };

  const remove = async () => {
    if (!(await confirm(`Delete this ${def.labelSingular.toLowerCase()}? This cannot be undone.`))) return;
    try {
      await deleteRecord(entity, id, { store: getStore(), staffId });
      toast(`${def.labelSingular} deleted`);
      router.push(listHref(entity));
    } catch (e) {
      toast((e as Error).message, "error");
    }
  };

  // Petty cash and the like: others ask; the Director or Chairman approve, then it is deleted.
  const canAskDelete = !canDelete(user.role, def) && (DELETE_BY_REQUEST as readonly string[]).includes(entity) && canCreate(user.role, def) && !!row && !row.voucher_id;
  const sendDeleteRequest = async () => {
    if (deleteReason.trim().length < 3) return toast("Write why it has to be deleted", "error");
    setSending(true);
    try {
      await getStore().create("edit-requests", {
        entity,
        record_id: id,
        record_label: `${def.labelSingular} · ${recordTitle(def, row)}`.trim(),
        changes: [{ field: "__delete", label: "Delete this entry", from: recordTitle(def, row), to: "Deleted" }],
        patch: { __delete: true },
        reason: deleteReason.trim(),
        status: "Pending",
        requested_by: staffId,
      });
      toast("Delete request sent to the Director / Chairman. The entry is deleted once they approve.", "success");
      setAskDelete(false);
      setDeleteReason("");
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setSending(false);
    }
  };

  const visibleActions = (def.actions ?? []).filter((a) => !a.visible || a.visible(row));
  const tabs = def.reverse ?? [];

  return (
    <div>
      <PageHeader
        title={recordTitle(def, row)}
        subtitle={
          <span className="flex flex-wrap items-center gap-2">
            {statusField && <FieldValue field={statusField} value={row[statusField.name]} maps={maps} />}
            <span>Updated {formatDateTime(row.updated_at)}</span>
          </span>
        }
        back={listHref(entity)}
        actions={
          <>
            {visibleActions.map((a) => (
              <Button key={a.id} variant={a.variant ?? "secondary"} icon={a.icon} loading={busy === a.id} onClick={() => void runAction(a)}>
                {a.label}
              </Button>
            ))}
            {canUpdate(user.role, def) && (
              <Button variant="secondary" icon={Pencil} onClick={() => setEditing(true)}>
                Edit
              </Button>
            )}
            {canDelete(user.role, def) && <Button variant="ghost" icon={Trash2} onClick={() => void remove()} aria-label="Delete" />}
            {canAskDelete && (
              <Button variant="ghost" icon={Trash2} onClick={() => setAskDelete(true)}>
                Request delete
              </Button>
            )}
          </>
        }
      />

      <div className="rounded-xl border border-line bg-white p-4 shadow-sm">
        <dl className="grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-2 lg:grid-cols-3">
          {def.fields
            .filter((f) => !f.hidden && (!f.showIf || f.showIf(row)))
            .map((f) => (
              <div key={f.name} className={cn((f.type === "textarea" || f.type === "files") && "sm:col-span-2 lg:col-span-3")}>
                <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">{f.label}</dt>
                <dd className="mt-0.5 text-sm text-slate-900">
                  <FieldValue field={f} value={f.computed ? f.computed(row) : row[f.name]} maps={maps} />
                </dd>
              </div>
            ))}
        </dl>
      </div>

      {tabs.length > 0 && (
        <div className="mt-6">
          <div className="mb-3 flex gap-1 overflow-x-auto border-b border-line">
            {tabs.map((t, i) => (
              <button
                key={t.entity + t.field}
                type="button"
                onClick={() => setTab(i)}
                className={cn("-mb-px whitespace-nowrap border-b-2 px-3 py-2 text-sm font-medium", i === tab ? "border-gold text-navy" : "border-transparent text-slate-500 hover:text-navy")}
              >
                {t.label}
              </button>
            ))}
          </div>
          {tabs[tab] && <EntityList key={tabs[tab].entity + tabs[tab].field} entity={tabs[tab].entity} fixedFilter={{ [tabs[tab].field]: id }} newPrefill={{ [tabs[tab].field]: id }} embedded />}
        </div>
      )}

      <Dialog open={Boolean(formAction)} onClose={() => setFormAction(null)} title={formAction?.form?.title ?? formAction?.label ?? ""}>
        {formAction?.form && (
          <EntityForm
            entity={entity}
            id={id}
            only={formAction.form.fields}
            prefill={formAction.form.patch}
            submitLabel={formAction.form.submitLabel ?? formAction.label}
            onSaved={async (saved) => {
              const a = formAction;
              setFormAction(null);
              try {
                await a.run?.(actionCtx(saved));
              } catch (e) {
                toast((e as Error).message, "error");
              }
              void reload();
            }}
            onCancel={() => setFormAction(null)}
          />
        )}
      </Dialog>

      <Dialog open={editing} onClose={() => setEditing(false)} title={`Edit ${def.labelSingular.toLowerCase()}`} wide>
        {editing && (
          <EntityForm
            entity={entity}
            id={id}
            onSaved={() => {
              setEditing(false);
              void reload();
            }}
            onCancel={() => setEditing(false)}
          />
        )}
      </Dialog>
      {askDelete && (
        <Dialog open onClose={() => setAskDelete(false)} title={`Delete this ${def.labelSingular.toLowerCase()}?`}>
          <div className="flex flex-col gap-4">
            <p className="text-sm text-slate-600">The entry is deleted only after the Director or Chairman approves. Write why it has to go.</p>
            <Textarea rows={3} value={deleteReason} onChange={(e) => setDeleteReason(e.target.value)} placeholder="e.g. Entered twice, wrong amount – a new entry is made" />
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setAskDelete(false)}>
                Cancel
              </Button>
              <Button variant="danger" icon={Trash2} loading={sending} onClick={() => void sendDeleteRequest()}>
                Send for approval
              </Button>
            </div>
          </div>
        </Dialog>
      )}
    </div>
  );
}
