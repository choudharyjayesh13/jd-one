"use client";
/**
 * Property switch (14 Dec 2026): people who may work at more than one JD Stays property
 * (HR → Property access) change property from the top bar without signing out.
 * PropertyBlocked is shown when someone signs in at a property that is not one of theirs.
 */
import { useEffect, useRef, useState } from "react";
import { Check, ChevronDown, LogOut } from "lucide-react";
import { useAuth, useUser } from "@/core/auth/AuthProvider";
import { BRAND_STORAGE_KEY, STAYS_PROPERTIES, unitForBrand, type Brand } from "@/core/auth/brands";
import { useList } from "@/core/ui/hooks";
import { cn } from "@/core/ui/cn";

const BASE = process.env.NEXT_PUBLIC_BASE_PATH ?? "";

/** The JD Stays properties this person may open (with their business unit). */
export function usePropertyChoices(): { brand: Brand; unitId: string }[] {
  const user = useUser();
  const { rows: units } = useList("business-units");
  return STAYS_PROPERTIES.map((brand) => ({ brand, unit: unitForBrand(brand, units) }))
    .filter((x): x is { brand: Brand; unit: (typeof units)[number] } => !!x.unit)
    .filter((x) => !user.properties || user.properties.includes(String(x.unit.id)))
    .map((x) => ({ brand: x.brand, unitId: String(x.unit.id) }));
}

export function switchProperty(brand: Brand) {
  try {
    window.localStorage.setItem(BRAND_STORAGE_KEY, brand.id);
  } catch {
    /* private mode */
  }
  window.location.href = `${BASE}/`;
}

export function PropertyLogo({ brand, size = 32 }: { brand: Brand; size?: number }) {
  if (!brand.logo)
    return (
      <span className="flex shrink-0 items-center justify-center rounded-full bg-[#17140f] text-[10px] font-semibold text-[#d7aa60]" style={{ width: size, height: size }}>
        {brand.initials ?? brand.name.slice(0, 2)}
      </span>
    );
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={`${BASE}/brands/${brand.logo}`} alt="" style={{ width: size, height: size }} className={cn("shrink-0 rounded-full", brand.plate === "light" ? "border border-[#e7e1d5] bg-white object-contain p-1" : "object-cover")} />
  );
}

/** Top bar: the current property; with more than one allowed, a menu to switch. */
export function PropertyMenu({ property }: { property: Brand }) {
  const choices = usePropertyChoices();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);
  const canSwitch = choices.length > 1;
  return (
    <div ref={ref} className="relative">
      <button type="button" disabled={!canSwitch} onClick={() => setOpen(!open)} className={cn("flex items-center gap-2.5 rounded-full py-1 pl-1 pr-2 text-left sm:pr-3", canSwitch && "hover:bg-[#17140f]/[0.05]")} aria-haspopup={canSwitch ? "menu" : undefined} title={canSwitch ? "Change property" : undefined}>
        <PropertyLogo brand={property} />
        <span className="hidden flex-col sm:flex">
          <span className="jd-serif text-[15px] font-semibold uppercase leading-tight tracking-[0.16em] text-[#17140f]">{property.name}</span>
          <span className="text-[10px] uppercase leading-tight tracking-[0.26em] text-[#9a7128]">JD Stays &amp; Hospitality</span>
        </span>
        {canSwitch && <ChevronDown className="h-4 w-4 text-[#9a7128]" />}
      </button>
      {open && (
        <div role="menu" className="absolute left-0 top-full z-50 mt-2 w-72 overflow-hidden rounded-xl border border-[#e7e1d5] bg-white shadow-lg sm:left-auto sm:right-0">
          <div className="border-b border-[#e7e1d5] px-4 py-2 text-[10px] uppercase tracking-[0.22em] text-[#9a7128]">Change property</div>
          {choices.map(({ brand }) => (
            <button key={brand.id} type="button" role="menuitem" onClick={() => switchProperty(brand)} className="flex w-full items-center gap-3 px-4 py-2.5 text-left hover:bg-[#faf5ea]">
              <PropertyLogo brand={brand} size={30} />
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-medium text-[#17140f]">{brand.name}</span>
                <span className="block text-[11px] text-slate-500">{brand.tagline}</span>
              </span>
              {brand.id === property.id && <Check className="h-4 w-4 text-emerald-600" />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** Signed in at a property that is not theirs: say so, and offer theirs (or sign out). */
export function PropertyBlocked() {
  const user = useUser();
  const { signOut } = useAuth();
  const choices = usePropertyChoices();
  return (
    <div className="jd-light jd-sans flex min-h-screen items-center justify-center bg-[#faf8f4] px-5">
      <div className="w-full max-w-md rounded-2xl border border-[#e7e1d5] bg-white p-7 text-center shadow-sm">
        <p className="text-[11px] uppercase tracking-[0.26em] text-[#9a7128]">No access</p>
        <h1 className="jd-serif mt-2 text-2xl font-semibold text-[#17140f]">{user.blockedProperty}</h1>
        <p className="mt-3 text-sm text-slate-600">
          {user.name.split(" ")[0]}, aapko <b>{user.blockedProperty}</b> ki access nahi hai. Access ke liye Director, HR ya Chairman se kaho (HR → Property access).
        </p>
        {choices.length > 0 && (
          <div className="mt-5 flex flex-col gap-2">
            <p className="text-xs text-slate-500">Aap in properties mein kaam kar sakte ho:</p>
            {choices.map(({ brand }) => (
              <button key={brand.id} type="button" onClick={() => switchProperty(brand)} className="flex items-center gap-3 rounded-xl border border-[#e7e1d5] px-4 py-3 text-left hover:border-[#d7aa60] hover:bg-[#faf5ea]">
                <PropertyLogo brand={brand} size={36} />
                <span className="text-sm font-medium text-[#17140f]">{brand.name} kholo →</span>
              </button>
            ))}
          </div>
        )}
        <button type="button" onClick={() => void signOut()} className="mt-5 inline-flex items-center gap-2 text-sm text-slate-500 underline underline-offset-2">
          <LogOut className="h-4 w-4" /> Sign out
        </button>
      </div>
    </div>
  );
}
