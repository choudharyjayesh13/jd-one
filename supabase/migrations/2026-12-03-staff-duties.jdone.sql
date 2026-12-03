-- JD One (3 Dec 2026): Staff duties (HR → Staff duties).
-- Checklists move out of the roster into their own HR page. The Chairman / Director (or anyone with
-- "Staff duties" at Edit in Team access) decide which checklists each person has and switch duties on
-- or off per person. A person's My Day shows their duties for today's shift (Day / Night / Any),
-- each job closed with a stamped photo.
-- Safe to run again.

alter table jdone.staff add column if not exists duties_on boolean not null default true;

create table if not exists jdone.staff_duties (
  id uuid primary key default gen_random_uuid(),
  staff_id uuid not null references jdone.staff(id) on delete cascade,
  checklist_id uuid not null references jdone.shift_checklists(id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  unique (staff_id, checklist_id)
);
alter table jdone.staff_duties enable row level security;
grant select, insert, update, delete on jdone.staff_duties to authenticated;

create or replace function jdone.can_edit_duties() returns boolean
language sql stable security definer set search_path = jdone, public as $$
  select jdone.is_staff() and (
    jdone.is_access_admin()
    or exists (
      select 1 from jdone.staff_access a join jdone.staff s on s.id = a.staff_id
      where s.auth_user_id = auth.uid() and s.active and a.module = 'duties' and a.level >= 2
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
grant execute on function jdone.can_edit_duties() to authenticated;

drop policy if exists "staff read" on jdone.staff_duties;
drop policy if exists "duty editors insert" on jdone.staff_duties;
drop policy if exists "duty editors update" on jdone.staff_duties;
drop policy if exists "duty editors delete" on jdone.staff_duties;
create policy "staff read" on jdone.staff_duties for select to authenticated using (jdone.is_staff());
create policy "duty editors insert" on jdone.staff_duties for insert to authenticated with check (jdone.can_edit_duties());
create policy "duty editors update" on jdone.staff_duties for update to authenticated using (jdone.can_edit_duties()) with check (jdone.can_edit_duties());
create policy "duty editors delete" on jdone.staff_duties for delete to authenticated using (jdone.can_edit_duties());

-- Checklists are now written from Staff duties.
drop policy if exists "roster editors insert" on jdone.shift_checklists;
drop policy if exists "roster editors update" on jdone.shift_checklists;
drop policy if exists "roster editors delete" on jdone.shift_checklists;
drop policy if exists "duty editors insert" on jdone.shift_checklists;
drop policy if exists "duty editors update" on jdone.shift_checklists;
drop policy if exists "duty editors delete" on jdone.shift_checklists;
create policy "duty editors insert" on jdone.shift_checklists for insert to authenticated with check (jdone.can_edit_duties());
create policy "duty editors update" on jdone.shift_checklists for update to authenticated using (jdone.can_edit_duties()) with check (jdone.can_edit_duties());
create policy "duty editors delete" on jdone.shift_checklists for delete to authenticated using (jdone.can_edit_duties());

drop trigger if exists zz_log_director_change on jdone.staff_duties;
create trigger zz_log_director_change after insert or update or delete on jdone.staff_duties
  for each row execute function jdone.log_director_change();

-- Anyone who could already edit the roster can edit duties too (Team access → HR → Staff duties).
insert into jdone.staff_access (staff_id, module, level)
select r.staff_id, 'duties', r.level from jdone.staff_access r
where r.module = 'roster' and r.level >= 1
  and not exists (select 1 from jdone.staff_access d where d.staff_id = r.staff_id and d.module = 'duties');

-- shift_roster.checklist_id is no longer used by the app (kept so nothing breaks).
