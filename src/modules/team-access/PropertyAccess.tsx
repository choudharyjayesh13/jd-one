"use client";
/**
 * HR → Property access (14 Dec 2026): which JD Stays properties each person may sign in to and
 * work at – The Udaisarovar, The Glass House … A Glass House person who should also help at
 * The Udaisarovar gets both ticked, and then switches property from the top bar.
 * For the Chairman, the Director and HR (anyone given "Property access" edit in Team access).
 * The Chairman, the Director and the owner always have every property.
 */
import { useMemo, useState } from "react";
import { Check, Lock } from "lucide-react";
import type { Row } from "@/core/schema/types";
import { getStore } from "@/core/data";
import { useUser } from "@/core/auth/AuthProvider";
import { moduleLevel } from "@/core/auth/access";
import { STAYS_PROPERTIES, unitForBrand } from "@/core/auth/brands";
import { NoAccess } from "@/core/ui/AuthGate";
import { useList } from "@/core/ui/hooks";
import { Loading, PageHeader } from "@/core/ui/misc";
import { useToast } from "@/core/ui/Toast";
import { cn } from "@/core/ui/cn";
import { PropertyLogo } from "@/core/ui/PropertySwitch";

export function useCanSetPropertyAccess() {
  const user = useUser();
  return !!user.post || user.role === "owner" || (moduleLevel("property-access") ?? 0) >= 2;
}

export function PropertyAccess() {
  const user = useUser();
  const can = useCanSetPropertyAccess();
  const { toast } = useToast();
  const { rows: staff, loading, reload } = useList("staff", { filter: { active: true }, sort: { field: "name", dir: "asc" } });
  const { rows: units } = useList("business-units");
  const { rows: posts } = useList("org-posts");
  const [busy, setBusy] = useState<string | null>(null);

  const props = useMemo(() => STAYS_PROPERTIES.map((brand) => ({ brand, unit: unitForBrand(brand, units) })).filter((p) => !!p.unit) as { brand: (typeof STAYS_PROPERTIES)[number]; unit: Row }[], [units]);
  const leadEmails = new Set(posts.filter((p) => (p.post === "chairman" || p.post === "director") && p.email).map((p) => String(p.email).toLowerCase()));
  const always = (s: Row) => s.role === "owner" || leadEmails.has(String(s.email ?? "").toLowerCase());
  const allowed = (s: Row): string[] => {
    const list = Array.isArray(s.property_ids) ? (s.property_ids as unknown[]).map(String) : [];
    return list.length ? list : s.business_unit_id ? [String(s.business_unit_id)] : [];
  };

  if (!can) return <NoAccess />;

  const toggle = async (s: Row, unitId: string) => {
    const cur = allowed(s);
    const next = cur.includes(unitId) ? cur.filter((x) => x !== unitId) : [...cur, unitId];
    if (!next.length) return toast("Kam se kam ek property rehni chahiye", "error");
    const name = String(props.find((p) => String(p.unit.id) === unitId)?.brand.name ?? "");
    setBusy(`${s.id}|${unitId}`);
    try {
      await getStore().update("staff", String(s.id), { property_ids: next });
      toast(cur.includes(unitId) ? `${String(s.name)}: ${name} ki access hata di` : `${String(s.name)}: ${name} ki access de di`, "success");
      await reload();
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader title="Property access" subtitle="Kaun kis property mein sign in karke kaam kar sakta hai. Ek se zyada property wale upar se property badal sakte hain." />
      {loading ? (
        <Loading />
      ) : (
        <div className="overflow-x-auto rounded-xl border border-line bg-white shadow-sm">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-line bg-slate-50 text-left">
                <th className="px-4 py-3 font-semibold text-slate-600">Staff</th>
                {props.map((p) => (
                  <th key={p.brand.id} className="px-3 py-3 text-center font-semibold text-slate-600">
                    <span className="flex flex-col items-center gap-1">
                      <PropertyLogo brand={p.brand} size={34} />
                      <span className="text-[11px] leading-tight">{p.brand.name}</span>
                    </span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {staff.map((s) => {
                const all = always(s);
                const mine = allowed(s);
                const home = units.find((u) => u.id === s.business_unit_id);
                return (
                  <tr key={s.id}>
                    <td className="px-4 py-3">
                      <span className="block font-medium text-navy">{String(s.name)}</span>
                      <span className="text-xs text-slate-500">
                        {String(s.designation ?? s.role ?? "")} · {String(home?.name ?? "—")}
                      </span>
                    </td>
                    {props.map((p) => {
                      const id = String(p.unit.id);
                      const on = all || mine.includes(id);
                      return (
                        <td key={p.brand.id} className="px-3 py-3 text-center">
                          {all ? (
                            <span className="inline-flex items-center gap-1 text-xs text-slate-400" title="Chairman / Director: every property">
                              <Lock className="h-3.5 w-3.5" /> All
                            </span>
                          ) : (
                            <button
                              type="button"
                              disabled={busy === `${s.id}|${id}` || (String(s.id) === user.staff?.id && !user.post)}
                              onClick={() => void toggle(s, id)}
                              aria-pressed={on}
                              aria-label={`${String(s.name)} – ${p.brand.name}`}
                              className={cn("inline-flex h-8 w-8 items-center justify-center rounded-lg border transition disabled:opacity-40", on ? "border-emerald-600 bg-emerald-600 text-white" : "border-line bg-white text-transparent hover:border-slate-400")}
                            >
                              <Check className="h-4 w-4" />
                            </button>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <p className="mt-3 text-xs text-slate-500">Tick = us property mein sign in kar sakta hai. Jo property tick nahi, wahan sign in karne par “access nahi hai” dikhega. Chairman aur Director ke paas hamesha sab properties hain.</p>
    </div>
  );
}
