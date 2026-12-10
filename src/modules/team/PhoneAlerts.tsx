"use client";
/**
 * "Phone par alerts" (10 Dec 2026): the Chairman / Director turns on notifications on their phone.
 * The phone gets: the team report at 9 pm, and alerts when a job is late, someone has not come,
 * or someone on duty has done nothing in the app for 2 hours (supabase/functions/team-push).
 * iPhone: works only after "Add to Home Screen" and opening JD One from there (iOS 16.4+).
 */
import { useEffect, useState } from "react";
import { Bell, BellOff, BellRing } from "lucide-react";
import { getSupabaseClient } from "@/core/data";
import { useUser } from "@/core/auth/AuthProvider";
import { Button } from "@/core/ui/Button";
import { useToast } from "@/core/ui/Toast";

const b64ToBytes = (b64: string): ArrayBuffer => {
  const s = atob((b64 + "=".repeat((4 - (b64.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/"));
  const buf = new ArrayBuffer(s.length);
  const view = new Uint8Array(buf);
  for (let i = 0; i < s.length; i++) view[i] = s.charCodeAt(i);
  return buf;
};
const isIOS = () => typeof navigator !== "undefined" && /iPhone|iPad|iPod/.test(navigator.userAgent);
const standalone = () => typeof window !== "undefined" && (window.matchMedia?.("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true);

type State = "loading" | "unsupported" | "ios-home" | "off" | "on" | "blocked";

export function PhoneAlerts() {
  const user = useUser();
  const { toast } = useToast();
  const me = (user.staff?.id as string | undefined) ?? null;
  const [state, setState] = useState<State>("loading");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    (async () => {
      if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) return setState(isIOS() && !standalone() ? "ios-home" : "unsupported");
      if (Notification.permission === "denied") return setState("blocked");
      const reg = await navigator.serviceWorker.getRegistration();
      const sub = await reg?.pushManager.getSubscription();
      setState(sub ? "on" : "off");
    })().catch(() => setState("unsupported"));
  }, []);

  const turnOn = async () => {
    const client = getSupabaseClient();
    if (!client || !me) return toast("Ye sirf live app mein, apne login se chalta hai", "error");
    setBusy(true);
    try {
      const perm = await Notification.requestPermission();
      if (perm !== "granted") {
        setState(perm === "denied" ? "blocked" : "off");
        return toast("Notification ki permission nahi mili", "error");
      }
      const { data: key, error } = await client.rpc("push_public_key");
      if (error || !key) throw new Error(error?.message ?? "Phone alerts are not set up on the server yet");
      const reg = await navigator.serviceWorker.ready;
      const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(String(key)) }));
      const j = sub.toJSON() as { endpoint: string; keys: { p256dh: string; auth: string } };
      await client.from("push_subscriptions").delete().eq("endpoint", j.endpoint);
      const { error: e2 } = await client.from("push_subscriptions").insert({ staff_id: me, endpoint: j.endpoint, p256dh: j.keys.p256dh, auth: j.keys.auth, device: navigator.userAgent.slice(0, 200), created_by: me });
      if (e2) throw new Error(e2.message);
      setState("on");
      toast("Phone alerts chalu ✅ Raat 9 baje team report aayegi", "success");
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setBusy(false);
    }
  };
  const turnOff = async () => {
    const client = getSupabaseClient();
    setBusy(true);
    try {
      const reg = await navigator.serviceWorker.getRegistration();
      const sub = await reg?.pushManager.getSubscription();
      if (sub) {
        await client?.from("push_subscriptions").delete().eq("endpoint", sub.endpoint);
        await sub.unsubscribe();
      }
      setState("off");
      toast("Is phone par alerts band", "success");
    } finally {
      setBusy(false);
    }
  };

  if (state === "loading") return null;
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-xl border border-line bg-white px-4 py-3 shadow-sm">
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#faf3e3] text-[#9a7128]">{state === "on" ? <BellRing className="h-5 w-5" /> : <Bell className="h-5 w-5" />}</span>
      <div className="min-w-0 flex-1 text-sm">
        <p className="font-medium text-navy">{state === "on" ? "Is phone par alerts chalu hain" : "Phone par alerts"}</p>
        <p className="text-xs text-slate-500">
          {state === "ios-home"
            ? "iPhone par: Safari mein Share → \"Add to Home Screen\", phir Home Screen se JD One kholo aur yahan dabao."
            : state === "unsupported"
              ? "Is browser mein notification nahi chalte. Phone par Chrome (Android) ya Home Screen wala JD One (iPhone) use karo."
              : state === "blocked"
                ? "Notification block hain. Browser settings mein app.myjdgroup.com ke notifications Allow karo."
                : "Raat 9 baje team report · kaam late ho · koi na aaye · koi 2 ghante se khaali ho"}
        </p>
      </div>
      {state === "off" && (
        <Button icon={Bell} loading={busy} onClick={() => void turnOn()}>
          Chalu karo
        </Button>
      )}
      {state === "on" && (
        <Button variant="secondary" icon={BellOff} loading={busy} onClick={() => void turnOff()}>
          Band karo
        </Button>
      )}
    </div>
  );
}
