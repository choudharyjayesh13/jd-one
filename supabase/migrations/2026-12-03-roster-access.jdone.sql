-- JD One (3 Dec 2026): Shift roster – who is on it, and who may change it.
-- Safe to run again.
--
-- 1. staff.on_roster: the Chairman/Director switch a person on or off the roster.
--    People off the roster just follow their usual shifts (staff record).
-- 2. Changing the roster needs the "Shift roster" module at Edit (Team access),
--    or the Chairman/Director. People without Team access set keep the old rule
--    (owner, manager, hr). Before this, any signed-in staff member could write it.
-- 3. Anyone who could edit the roster through Attendance keeps it: their Attendance
--    level is copied to the new "roster" module once.
-- 4. Admin Director (Deepshikha): her changes go to the Chairman like the Director's
--    (change_review_watch, applied 3 Dec 2026 – kept here so a fresh database gets it).

alter table jdone.staff add column if not exists on_roster boolean not null default true;

create table if not exists jdone.change_review_watch (
  email text primary key,
  holder_name text,
  created_at timestamptz not null default now()
);
alter table jdone.change_review_watch enable row level security;
revoke all on jdone.change_review_watch from anon, authenticated;

create or replace function jdone.log_director_change()
 returns trigger
 language plpgsql
 security definer
 set search_path to 'jdone', 'public'
as $function$
declare
  o jsonb := case when tg_op <> 'INSERT' then to_jsonb(old) end;
  n jsonb := case when tg_op <> 'DELETE' then to_jsonb(new) end;
begin
  if not (jdone.is_director()
          or exists (select 1 from jdone.change_review_watch w
                     where lower(w.email) = jdone.current_email() and jdone.current_email() <> '')) then
    return null;
  end if;
  if tg_op = 'UPDATE' and (o - 'updated_at') = (n - 'updated_at') then return null; end if;
  insert into jdone.change_log (actor_email, actor_post, table_name, record_id, action, before, after)
  values (jdone.current_email(), 'director', tg_table_name, coalesce(n ->> 'id', o ->> 'id'), tg_op, o, n);
  return null;
end $function$;

create or replace function jdone.can_edit_roster() returns boolean
language sql stable security definer set search_path = jdone, public as $$
  select jdone.is_staff() and (
    jdone.is_access_admin()
    or exists (
      select 1 from jdone.staff_access a join jdone.staff s on s.id = a.staff_id
      where s.auth_user_id = auth.uid() and s.active and a.module = 'roster' and a.level >= 2
    )
    or (
      not exists (
        select 1 from jdone.staff_access a join jdone.staff s on s.id = a.staff_id
        where s.auth_user_id = auth.uid() and s.active
      )
      and coalesce(jdone.current_staff_role(), '') in ('owner', 'manager', 'hr')
    )
  )
$$;
grant execute on function jdone.can_edit_roster() to authenticated;

drop policy if exists "staff insert" on jdone.shift_roster;
drop policy if exists "staff update" on jdone.shift_roster;
drop policy if exists "staff delete" on jdone.shift_roster;
drop policy if exists "roster editors insert" on jdone.shift_roster;
drop policy if exists "roster editors update" on jdone.shift_roster;
drop policy if exists "roster editors delete" on jdone.shift_roster;
create policy "roster editors insert" on jdone.shift_roster for insert to authenticated with check (jdone.can_edit_roster());
create policy "roster editors update" on jdone.shift_roster for update to authenticated using (jdone.can_edit_roster()) with check (jdone.can_edit_roster());
create policy "roster editors delete" on jdone.shift_roster for delete to authenticated using (jdone.can_edit_roster());

-- Keep today's roster editors: copy Attendance → Shift roster for people set up in Team access.
insert into jdone.staff_access (staff_id, module, level)
select a.staff_id, 'roster', least(a.level, 2)
from jdone.staff_access a
where a.module = 'attendance' and a.level >= 1
  and not exists (select 1 from jdone.staff_access r where r.staff_id = a.staff_id and r.module = 'roster');
