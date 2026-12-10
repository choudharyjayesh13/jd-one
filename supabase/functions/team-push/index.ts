// team-push — phone notifications for the Chairman and the Director (10 Dec 2026).
//
// Called by pg_cron (through pg_net) with the header x-cron-key:
//   { "mode": "daily" }   at 9 pm IST: the team's day in one notification (tap → Team today)
//   { "mode": "alerts" }  every 15 min, 8:30 am – 11 pm IST:
//        - a job whose "by time" has passed and is not done
//        - someone on duty with nothing in the app for 2 hours
//        - someone on the roster who has not checked in 30 min after the shift started
//   { "mode": "test" }    one test notification
// Each alert is sent once (jdone.push_log). Phones that unsubscribed (404/410) are removed.
//
// Keys live in jdone.push_keys (service role only): the cron key is made by the database, the VAPID
// pair by this function on its first run ({ "mode": "setup" }). Nobody copies a key by hand.
// SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY are automatic.

import { createClient } from "npm:@supabase/supabase-js@2";
import webpush from "npm:web-push@3.6.7";

const SCHEMA = "jdone";
const TZ = "Asia/Kolkata";
const IDLE_MIN = 120;

const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { "Content-Type": "application/json" } });

type Row = Record<string, unknown>;

function istParts(d = new Date()) {
  const f = new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false }).formatToParts(d);
  const g = (t: string) => f.find((p) => p.type === t)?.value ?? "00";
  return { date: `${g("year")}-${g("month")}-${g("day")}`, min: Number(g("hour")) % 24 * 60 + Number(g("minute")) };
}
const toMin = (t: unknown) => {
  const [h, m] = String(t ?? "").split(":").map(Number);
  return Number.isNaN(h) ? null : h * 60 + (m || 0);
};
const hm = (t: unknown) => {
  const m = toMin(t);
  if (m == null) return "";
  const h = Math.floor(m / 60), mm = m % 60;
  return `${((h + 11) % 12) + 1}:${String(mm).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
};
const first = (n: unknown) => String(n ?? "").split(" ")[0];

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "POST only" }, 405);
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { db: { schema: SCHEMA }, auth: { persistSession: false } });
  const { data: keyRow } = await db.from("push_keys").select("*").eq("id", 1).maybeSingle();
  const c = (keyRow ?? {}) as { cron_key?: string; vapid_public?: string | null; vapid_private?: string | null };
  if (!c.cron_key || req.headers.get("x-cron-key") !== c.cron_key) return json({ error: "forbidden" }, 403);
  const { mode = "alerts" } = await req.json().catch(() => ({}));
  if (!c.vapid_public || !c.vapid_private) {
    const k = webpush.generateVAPIDKeys();
    const { error } = await db.from("push_keys").update({ vapid_public: k.publicKey, vapid_private: k.privateKey }).eq("id", 1).is("vapid_public", null);
    if (error) return json({ error: error.message }, 500);
    c.vapid_public = k.publicKey;
    c.vapid_private = k.privateKey;
  }
  if (mode === "setup") return json({ ok: true, ready: true });
  webpush.setVapidDetails("mailto:noreply@myjdgroup.com", c.vapid_public!, c.vapid_private!);

  // Who gets them: the Chairman, the Director, and owners.
  const [{ data: posts }, { data: staffAll }] = await Promise.all([db.from("org_posts").select("post,email"), db.from("staff").select("*").eq("active", true)]);
  const leadEmails = new Set((posts ?? []).filter((p: Row) => (p.post === "chairman" || p.post === "director") && p.email).map((p: Row) => String(p.email).toLowerCase()));
  const staff = (staffAll ?? []) as Row[];
  const leadIds = staff.filter((s) => s.role === "owner" || leadEmails.has(String(s.email ?? "").toLowerCase())).map((s) => s.id);
  const { data: subs } = await db.from("push_subscriptions").select("*").in("staff_id", leadIds);
  if (!subs?.length) return json({ ok: true, sent: 0, note: "no phones subscribed" });

  const send = async (title: string, body: string, url = "/team/", tag?: string) => {
    let n = 0;
    for (const s of subs as Row[]) {
      try {
        await webpush.sendNotification({ endpoint: String(s.endpoint), keys: { p256dh: String(s.p256dh), auth: String(s.auth) } }, JSON.stringify({ title, body, url, tag }), { TTL: 3600 });
        n++;
      } catch (e) {
        const code = (e as { statusCode?: number }).statusCode;
        if (code === 404 || code === 410) await db.from("push_subscriptions").delete().eq("id", s.id);
      }
    }
    return n;
  };
  // Send once per key.
  const once = async (key: string) => {
    const { error } = await db.from("push_log").insert({ key });
    return !error;
  };

  const { date, min: nowMin } = istParts();
  const team = staff.filter((s) => s.role !== "owner" && !leadEmails.has(String(s.email ?? "").toLowerCase()));
  const name = (id: unknown) => String(staff.find((s) => s.id === id)?.name ?? "Someone");
  const [{ data: tasks }, { data: att }, { data: roster }, { data: feed }] = await Promise.all([
    db.from("tasks").select("id,title,assigned_to,due,due_time,status,started_at,completed_at").lte("due", date).gte("due", date),
    db.from("attendance").select("staff_id,checked_in_at,checked_out_at,worked_minutes").eq("date", date),
    db.from("shift_roster").select("*").eq("date", date),
    db.from("activity_feed").select("staff_id,kind,at").gte("at", `${date}T00:00:00+05:30`).order("at", { ascending: false }),
  ]);
  const T = (tasks ?? []) as Row[], A = (att ?? []) as Row[], R = (roster ?? []) as Row[], F = (feed ?? []) as Row[];

  if (mode === "test") {
    const n = await send("JD One · test", "Phone par team alerts chalu hain ✅");
    return json({ ok: true, sent: n });
  }

  if (mode === "daily") {
    const lines: string[] = [];
    let came = 0, done = 0, total = 0, late = 0;
    for (const s of team) {
      const r = R.find((x) => x.staff_id === s.id);
      if (r?.off) continue;
      const a = A.find((x) => x.staff_id === s.id);
      const mine = T.filter((t) => t.assigned_to === s.id);
      const d = mine.filter((t) => t.status === "Done").length;
      const open = mine.length - d;
      if (a?.checked_in_at) came++;
      done += d; total += mine.length; late += open;
      lines.push(a?.checked_in_at ? `${first(s.name)} ${d}/${mine.length}${open ? ` (${open} baaki)` : ""}` : `${first(s.name)} nahi aaya`);
    }
    if (!(await once(`daily:${date}`))) return json({ ok: true, skipped: "already sent" });
    const n = await send(`Team report · aaj`, `Aaye ${came} · Kaam ${done}/${total}${late ? ` · ${late} baaki` : ""}\n${lines.join(" · ")}`, `/team/`, `daily-${date}`);
    return json({ ok: true, sent: n });
  }

  // Alerts.
  const sent: string[] = [];
  // 1) Late jobs.
  for (const t of T) {
    const by = toMin(t.due_time);
    if (t.status === "Done" || by == null || nowMin <= by) continue;
    if (await once(`late:${t.id}`)) {
      await send(`Late: ${String(t.title)}`, `${name(t.assigned_to)} · ${hm(t.due_time)} tak tha, abhi poora nahi`, `/team/`, `late-${t.id}`);
      sent.push(`late ${t.id}`);
    }
  }
  for (const s of team) {
    const r = R.find((x) => x.staff_id === s.id);
    if (r?.off) continue;
    const a = A.find((x) => x.staff_id === s.id);
    // 2) Not checked in 30 min after the shift started (roster time, else the usual time).
    const start = toMin(r?.shift1_start || s.shift1_start);
    if (!a?.checked_in_at && start != null && nowMin > start + 30 && nowMin < start + 240) {
      if (await once(`absent:${date}:${s.id}`)) {
        await send(`${first(s.name)} abhi tak nahi aaya`, `Shift ${hm(r?.shift1_start || s.shift1_start)} se thi · check-in nahi hua`, `/team/`, `absent-${s.id}`);
        sent.push(`absent ${s.id}`);
      }
      continue;
    }
    // 3) On duty, nothing in the app for 2 hours, nothing started.
    if (a?.checked_in_at && !a.checked_out_at) {
      const doing = T.some((t) => t.assigned_to === s.id && t.status !== "Done" && t.started_at);
      const last = F.find((f) => f.staff_id === s.id && f.kind !== "check_out" && f.kind !== "task_assigned");
      const lastAt = new Date(String(last?.at ?? a.checked_in_at)).getTime();
      const quiet = Math.round((Date.now() - lastAt) / 60000);
      if (!doing && quiet >= IDLE_MIN) {
        const slot = Math.floor(lastAt / 60000); // one alert per quiet stretch
        if (await once(`idle:${s.id}:${slot}`)) {
          await send(`${first(s.name)}: ${Math.floor(quiet / 60)} ghante se koi kaam nahi`, `On duty hai, par app mein ${Math.floor(quiet / 60)}h se koi update nahi`, `/team/`, `idle-${s.id}`);
          sent.push(`idle ${s.id}`);
        }
      }
    }
  }
  return json({ ok: true, sent });
});
