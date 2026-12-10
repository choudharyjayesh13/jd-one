-- Team feed (10 Dec 2026): what every staff member did today, for the Chairman and the Director.
-- Rows are written by triggers on the tables staff already use (tasks, attendance, bookings, payments,
-- petty cash, leads, housekeeping …), so staff do not report anything extra.
-- Tasks also get: started_at ("Shuru kiya"), due_time (by what time) and done_by (who marked it,
-- e.g. the Task manager for a helper without a phone).

alter table jdone.tasks add column if not exists started_at timestamptz;
alter table jdone.tasks add column if not exists due_time time;
alter table jdone.tasks add column if not exists done_by uuid references jdone.staff(id) on delete set null;

create table if not exists jdone.activity_feed (
  id uuid primary key default gen_random_uuid(),
  at timestamptz not null default now(),
  staff_id uuid references jdone.staff(id) on delete cascade,   -- whose work it is
  actor_id uuid references jdone.staff(id) on delete set null,  -- who pressed the button (if different)
  kind text not null,          -- task_assigned · task_started · task_done · self_done · check_in · check_out · entry
  entity text not null,        -- source table
  record_id uuid,
  title text not null,
  detail text,
  amount numeric,
  photo boolean not null default false,
  business_unit_id uuid,
  created_at timestamptz not null default now()
);
create index if not exists activity_feed_at on jdone.activity_feed (at desc);
create index if not exists activity_feed_staff_at on jdone.activity_feed (staff_id, at desc);

-- Who leads the team: Chairman, Director, owner, Task manager, Property supervisor.
create or replace function jdone.is_team_lead() returns boolean
language sql stable security definer set search_path = jdone, public as $$
  select jdone.is_owner() or jdone.is_chairman() or exists (
    select 1 from jdone.org_posts
    where post in ('task_manager', 'property_supervisor') and email is not null
      and lower(email) = jdone.current_email() and jdone.current_email() <> ''
  )
$$;

create or replace function jdone.my_staff_id() returns uuid
language sql stable security definer set search_path = jdone, public as $$
  select id from jdone.staff where auth_user_id = auth.uid() limit 1
$$;

alter table jdone.activity_feed enable row level security;
drop policy if exists "feed read" on jdone.activity_feed;
create policy "feed read" on jdone.activity_feed for select
  using (jdone.is_team_lead() or staff_id = jdone.my_staff_id());
-- Written only by the triggers below (security definer); nobody edits or deletes it from the app.
grant select on jdone.activity_feed to authenticated;

create or replace function jdone.feed_add(p_staff uuid, p_kind text, p_entity text, p_record uuid, p_title text,
  p_detail text default null, p_amount numeric default null, p_photo boolean default false, p_unit uuid default null)
returns void language plpgsql security definer set search_path = jdone, public as $$
declare v_actor uuid := jdone.my_staff_id();
begin
  insert into jdone.activity_feed (staff_id, actor_id, kind, entity, record_id, title, detail, amount, photo, business_unit_id)
  values (coalesce(p_staff, v_actor), case when v_actor is distinct from coalesce(p_staff, v_actor) then v_actor end,
          p_kind, p_entity, p_record, left(coalesce(nullif(p_title, ''), p_entity), 200), left(p_detail, 300), p_amount, coalesce(p_photo, false), p_unit);
exception when others then
  null; -- the feed must never stop real work from saving
end $$;

-- Tasks: given, started, done (with photo), and "Maine ye kiya" (created already Done).
create or replace function jdone.feed_tasks() returns trigger
language plpgsql security definer set search_path = jdone, public as $$
declare v_who text;
begin
  if tg_op = 'INSERT' then
    if new.status = 'Done' then
      perform jdone.feed_add(new.assigned_to, 'self_done', 'tasks', new.id, new.title, new.notes, null, new.completion_photo is not null, new.business_unit_id);
    elsif new.routine_key is null and new.assigned_to is not null
      and new.assigned_to is distinct from jdone.my_staff_id() then
      select name into v_who from jdone.staff where id = new.assigned_to;
      perform jdone.feed_add(jdone.my_staff_id(), 'task_assigned', 'tasks', new.id, new.title,
        'for ' || coalesce(v_who, '—') || coalesce(' · by ' || to_char(new.due_time, 'HH12:MI AM'), ''), null, false, new.business_unit_id);
    end if;
  else
    if new.started_at is not null and old.started_at is null and new.status <> 'Done' then
      perform jdone.feed_add(new.assigned_to, 'task_started', 'tasks', new.id, new.title, null, null, false, new.business_unit_id);
    end if;
    if new.status = 'Done' and old.status is distinct from 'Done' then
      perform jdone.feed_add(new.assigned_to, 'task_done', 'tasks', new.id, new.title,
        case when new.started_at is not null then 'took ' || greatest(1, round(extract(epoch from (now() - new.started_at)) / 60))::int || ' min' end,
        null, new.completion_photo is not null, new.business_unit_id);
    end if;
  end if;
  return new;
end $$;
drop trigger if exists feed_tasks on jdone.tasks;
create trigger feed_tasks after insert or update on jdone.tasks for each row execute function jdone.feed_tasks();

-- Attendance: in / out.
create or replace function jdone.feed_attendance() returns trigger
language plpgsql security definer set search_path = jdone, public as $$
begin
  if new.checked_in_at is not null and (tg_op = 'INSERT' or old.checked_in_at is null) then
    perform jdone.feed_add(new.staff_id, 'check_in', 'attendance', new.id, 'Checked in', null, null, new.selfie is not null, null);
  end if;
  if new.checked_out_at is not null and (tg_op = 'INSERT' or old.checked_out_at is null) then
    perform jdone.feed_add(new.staff_id, 'check_out', 'attendance', new.id, 'Checked out',
      case when new.worked_minutes is not null then (new.worked_minutes::int / 60) || 'h ' || (new.worked_minutes::int % 60) || 'm worked' end, null, new.selfie_out is not null, null);
  end if;
  return new;
end $$;
drop trigger if exists feed_attendance on jdone.attendance;
create trigger feed_attendance after insert or update on jdone.attendance for each row execute function jdone.feed_attendance();

-- Everything else: one line per new entry.
-- One feed line for a new entry of table tb (also used to fill in the days before this went live).
create or replace function jdone.feed_line(tb text, j jsonb, out staff_id uuid, out title text, out detail text, out amount numeric, out photo boolean)
language plpgsql stable security definer set search_path = jdone, public as $$
declare t text; d text; a numeric; p boolean := false; s uuid;
begin
  case tb
    when 'bookings' then t := 'New booking · ' || coalesce(j->>'guest_name', ''); d := coalesce(j->>'check_in', '') || ' → ' || coalesce(j->>'check_out', '') || ' · ' || coalesce(j->>'status', ''); a := (j->>'total')::numeric;
    when 'checkins' then t := 'Guest checked in'; d := 'Rooms ' || coalesce(j->>'room_numbers', '—');
    when 'payments' then t := 'Payment received · ' || coalesce(j->>'mode', ''); a := (j->>'amount')::numeric; d := j->>'reference';
    when 'petty_cash' then t := 'Petty cash ' || lower(coalesce(j->>'kind', '')) || ' · ' || coalesce(j->>'purpose', ''); a := (j->>'amount')::numeric; p := coalesce(j->>'receipt', '') <> '' or coalesce(j->'photos', '[]'::jsonb) not in ('[]'::jsonb, 'null'::jsonb);
    when 'vouchers' then t := 'Voucher ' || coalesce(j->>'voucher_no', '') || ' · ' || coalesce(j->>'party', ''); a := (j->>'amount')::numeric; p := coalesce(j->>'payment_proof', '') <> '';
    when 'leads' then t := 'New lead · ' || coalesce(j->>'name', ''); d := j->>'requirement';
    when 'activities' then t := coalesce(j->>'type', 'Follow-up') || ' with lead'; d := j->>'summary';
    when 'tickets' then t := 'Issue reported · ' || coalesce(j->>'title', ''); d := j->>'location'; p := coalesce(j->>'media', '') not in ('', '[]');
    when 'guest_requests' then t := 'Guest request · ' || coalesce(j->>'request_type', ''); d := j->>'details';
    when 'housekeeping_reports' then t := 'Room ' || lower(coalesce(j->>'task', j->>'status', 'checked')); d := j->>'notes'; p := coalesce(j->>'photos', '') not in ('', '[]');
    when 'purchases' then t := 'Purchase · ' || coalesce(j->>'item', ''); a := (j->>'amount')::numeric; p := coalesce(j->>'bill_photo', '') <> '';
    when 'expenses' then t := 'Expense · ' || coalesce(j->>'category', ''); a := (j->>'amount')::numeric; d := j->>'detail';
    when 'kots' then t := 'KOT ' || coalesce(j->>'kot_no', '') || ' · ' || coalesce(j->>'table_or_room', ''); a := (j->>'amount')::numeric;
    when 'sales_eod_reports' then t := 'Sales day report'; d := coalesce(j->>'calls_made', '0') || ' calls · ' || coalesce(j->>'followups_done', '0') || ' follow-ups · ' || coalesce(j->>'bookings_confirmed', '0') || ' bookings'; s := (j->>'staff_id')::uuid;
    when 'linen_logs' then t := 'Linen · ' || coalesce(j->>'item', '') || ' ' || lower(coalesce(j->>'movement', '')); d := coalesce(j->>'quantity', '') || ' pcs';
    when 'hygiene_checks' then t := 'Kitchen hygiene check · ' || coalesce(j->>'shift', ''); p := coalesce(j->>'photo', '') <> '';
    when 'meter_readings' then t := 'Meter reading · ' || coalesce(j->>'meter', ''); d := j->>'reading'; p := coalesce(j->>'photo', '') <> '';
    when 'gas_logs' then t := 'Gas · ' || coalesce(j->>'event', ''); a := (j->>'amount')::numeric;
    when 'lost_found' then t := 'Lost & found · ' || coalesce(j->>'item', ''); p := coalesce(j->>'photo', '') <> '';
    when 'indents' then t := 'Store indent · ' || coalesce(j->>'department', '');
    when 'wastage' then t := 'Wastage · ' || coalesce(j->>'item', ''); a := (j->>'value')::numeric; p := coalesce(j->>'photo', '') <> '';
    when 'gate_entries' then t := 'Visitor in · ' || coalesce(j->>'visitor_name', ''); d := j->>'purpose';
    when 'vehicle_entries' then t := 'Vehicle in · ' || coalesce(j->>'vehicle_no', ''); d := j->>'purpose';
    when 'amenity_refills' then t := 'Room amenities refilled';
    when 'daily_reports' then t := 'Daily sales report'; a := (j->>'sales_total')::numeric;
    when 'shift_closes' then t := 'Evening shift closed'; a := (j->>'cash_in_hand')::numeric; p := coalesce(j->>'photos', '') not in ('', '[]');
    when 'dept_reports' then t := 'Department report · ' || coalesce(j->>'department', '');
    when 'night_audits' then t := 'Night audit closed · ' || coalesce(j->>'date', '');
    when 'customers' then t := 'New guest added · ' || coalesce(j->>'name', '');
    else t := tb;
  end case;
  if s is null then s := nullif(j->>'created_by', '')::uuid; end if;
  if s is not null and not exists (select 1 from jdone.staff x where x.id = s) then s := null; end if;
  staff_id := s; title := t; detail := nullif(d, ''); amount := a; photo := coalesce(p, false);
exception when others then
  title := coalesce(t, tb); staff_id := null; photo := false;
end $$;

create or replace function jdone.feed_entry() returns trigger
language plpgsql security definer set search_path = jdone, public as $$
declare j jsonb := to_jsonb(new); l record;
begin
  select * into l from jdone.feed_line(tg_table_name, j);
  perform jdone.feed_add(l.staff_id, 'entry', tg_table_name, (j->>'id')::uuid, l.title, l.detail, l.amount, l.photo, nullif(j->>'business_unit_id', '')::uuid);
  return new;
exception when others then
  return new;
end $$;

do $$
declare tb text;
begin
  foreach tb in array array['bookings','checkins','payments','petty_cash','vouchers','leads','activities','tickets','guest_requests',
    'housekeeping_reports','purchases','expenses','kots','sales_eod_reports','linen_logs','hygiene_checks','meter_readings','gas_logs',
    'lost_found','indents','wastage','gate_entries','vehicle_entries','amenity_refills','daily_reports','shift_closes','dept_reports',
    'night_audits','customers']
  loop
    execute format('drop trigger if exists feed_entry on jdone.%I', tb);
    execute format('create trigger feed_entry after insert on jdone.%I for each row execute function jdone.feed_entry()', tb);
  end loop;
end $$;

-- Live updates on the Team page.
do $$ begin
  alter publication supabase_realtime add table jdone.activity_feed;
exception when duplicate_object then null; end $$;

-- Fill in 1 Dec 2026 → today from what is already saved, so the page is not empty on day one.
do $$
declare tb text; r record; l record;
begin
  if exists (select 1 from jdone.activity_feed) then return; end if;
  foreach tb in array array['bookings','checkins','payments','petty_cash','vouchers','leads','activities','tickets','guest_requests',
    'housekeeping_reports','purchases','expenses','kots','sales_eod_reports','linen_logs','hygiene_checks','meter_readings','gas_logs',
    'lost_found','indents','wastage','gate_entries','vehicle_entries','amenity_refills','daily_reports','shift_closes','dept_reports',
    'night_audits','customers']
  loop
    for r in execute format('select to_jsonb(x) j, x.created_at from jdone.%I x where x.created_at >= %L', tb, '2026-12-01') loop
      select * into l from jdone.feed_line(tb, r.j);
      if l.staff_id is not null then
        insert into jdone.activity_feed (at, staff_id, kind, entity, record_id, title, detail, amount, photo, business_unit_id)
        values (r.created_at, l.staff_id, 'entry', tb, (r.j->>'id')::uuid, left(l.title, 200), left(l.detail, 300), l.amount, l.photo, nullif(r.j->>'business_unit_id', '')::uuid);
      end if;
    end loop;
  end loop;
  insert into jdone.activity_feed (at, staff_id, kind, entity, record_id, title, photo)
    select checked_in_at, staff_id, 'check_in', 'attendance', id, 'Checked in', selfie is not null from jdone.attendance where checked_in_at >= '2026-12-01';
  insert into jdone.activity_feed (at, staff_id, kind, entity, record_id, title, detail, photo)
    select checked_out_at, staff_id, 'check_out', 'attendance', id, 'Checked out',
      case when worked_minutes is not null then (worked_minutes::int / 60) || 'h ' || (worked_minutes::int % 60) || 'm worked' end, selfie_out is not null
    from jdone.attendance where checked_out_at >= '2026-12-01';
  insert into jdone.activity_feed (at, staff_id, kind, entity, record_id, title, detail, photo, business_unit_id)
    select completed_at, assigned_to, 'task_done', 'tasks', id, left(title, 200), null, completion_photo is not null, business_unit_id
    from jdone.tasks where status = 'Done' and completed_at >= '2026-12-01' and assigned_to is not null;
end $$;
