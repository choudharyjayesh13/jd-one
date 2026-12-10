-- Phone notifications for the Chairman and the Director (10 Dec 2026). See supabase/functions/team-push.
-- The cron jobs (9 pm report, alerts every 15 min) are added separately: they carry the function's key.

create table if not exists jdone.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  staff_id uuid not null references jdone.staff(id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  device text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid
);
alter table jdone.push_subscriptions enable row level security;
drop policy if exists "own phones" on jdone.push_subscriptions;
create policy "own phones" on jdone.push_subscriptions for all
  using (staff_id = jdone.my_staff_id()) with check (staff_id = jdone.my_staff_id());
grant select, insert, update, delete on jdone.push_subscriptions to authenticated;

-- One row per alert already sent (so each alert goes once). Only the function writes it.
create table if not exists jdone.push_log (
  key text primary key,
  sent_at timestamptz not null default now()
);
alter table jdone.push_log enable row level security;

create extension if not exists pg_net;
create extension if not exists pg_cron;

-- The push keys are made on the server and never leave it: the cron key here, the VAPID pair by the
-- team-push function on its first run. Only the service role can read this table; the app gets the
-- public key through jdone.push_public_key().
create table if not exists jdone.push_keys (
  id int primary key default 1 check (id = 1),
  cron_key text not null default encode(gen_random_bytes(24), 'hex'),
  vapid_public text,
  vapid_private text
);
alter table jdone.push_keys enable row level security;
revoke all on jdone.push_keys from anon, authenticated;
grant select, insert, update on jdone.push_keys to service_role;
insert into jdone.push_keys (id) values (1) on conflict do nothing;

create or replace function jdone.push_public_key() returns text
language sql stable security definer set search_path = jdone, public as $$
  select vapid_public from jdone.push_keys where id = 1 and jdone.is_staff()
$$;
revoke all on function jdone.push_public_key() from public, anon;
grant execute on function jdone.push_public_key() to authenticated;

-- Service role reads for the function.
grant select on jdone.staff, jdone.org_posts, jdone.tasks, jdone.attendance, jdone.shift_roster, jdone.activity_feed to service_role;
grant select, delete on jdone.push_subscriptions to service_role;
grant select, insert on jdone.push_log to service_role;

-- Calls the team-push function with the key from jdone.push_keys (the key never leaves the database).
create or replace function jdone.team_push_call(p_mode text) returns bigint
language sql security definer set search_path = jdone, public as $$
  select net.http_post(
    url := 'https://cyimbgjzxxxszjadxpgv.supabase.co/functions/v1/team-push',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-key', (select cron_key from jdone.push_keys where id = 1)),
    body := jsonb_build_object('mode', p_mode),
    timeout_milliseconds := 30000
  )
$$;
revoke all on function jdone.team_push_call(text) from public, anon, authenticated;

-- 9:00 pm IST = 15:30 UTC: the day's team report.
select cron.schedule('team-push-daily', '30 15 * * *', $$select jdone.team_push_call('daily')$$);
-- Every 15 minutes, 8:30 am – 11:15 pm IST (03:00–17:45 UTC): late jobs, no check-in, 2 hours quiet.
select cron.schedule('team-push-alerts', '*/15 3-17 * * *', $$select jdone.team_push_call('alerts')$$);
select jdone.team_push_call('setup');
