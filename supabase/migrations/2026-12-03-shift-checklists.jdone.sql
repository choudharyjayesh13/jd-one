-- JD One (3 Dec 2026): Shift checklists.
-- A checklist is a list of jobs for a kind of shift (Day / Night / Any), e.g. "Night shift – Front office".
-- The roster puts a checklist on a person's day (shift_roster.checklist_id); that day the jobs appear in
-- their My Day and each one is closed with a stamped photo (as tasks, like the daily routine).
-- Safe to run again.

create table if not exists jdone.shift_checklists (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  shift_kind text not null default 'Any' check (shift_kind in ('Day', 'Night', 'Any')),
  items text not null default '',
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid
);
alter table jdone.shift_checklists enable row level security;
grant select, insert, update, delete on jdone.shift_checklists to authenticated;

drop policy if exists "staff read" on jdone.shift_checklists;
drop policy if exists "roster editors insert" on jdone.shift_checklists;
drop policy if exists "roster editors update" on jdone.shift_checklists;
drop policy if exists "roster editors delete" on jdone.shift_checklists;
create policy "staff read" on jdone.shift_checklists for select to authenticated using (jdone.is_staff());
create policy "roster editors insert" on jdone.shift_checklists for insert to authenticated with check (jdone.can_edit_roster());
create policy "roster editors update" on jdone.shift_checklists for update to authenticated using (jdone.can_edit_roster()) with check (jdone.can_edit_roster());
create policy "roster editors delete" on jdone.shift_checklists for delete to authenticated using (jdone.can_edit_roster());

alter table jdone.shift_roster add column if not exists checklist_id uuid references jdone.shift_checklists(id) on delete set null;

-- Starter checklists – edit or delete them in HR → Shift roster → Checklists.
insert into jdone.shift_checklists (name, shift_kind, items)
select * from (values
  ('Day shift – Front office', 'Day', E'07:00 Take handover from night shift\n07:30 Check today''s arrivals and room status\n09:00 Lobby and reception clean and ready\n12:00 Check-outs settled and rooms released\n14:00 Arrival rooms checked before check-in\n18:00 Handover notes for the evening team'),
  ('Night shift – Front office', 'Night', E'21:00 Take handover from day shift\n22:00 Lock main gate and check CCTV\n23:00 Night audit – day''s bookings and payments\n01:00 Round of the property – lights, water, pool\n05:30 Wake-up calls and early check-outs ready\n06:30 Handover notes for the morning team')
) v(name, shift_kind, items)
where not exists (select 1 from jdone.shift_checklists);

-- The Director's changes go to the Chairman, like the roster itself.
drop trigger if exists zz_log_director_change on jdone.shift_checklists;
create trigger zz_log_director_change after insert or update or delete on jdone.shift_checklists
  for each row execute function jdone.log_director_change();
