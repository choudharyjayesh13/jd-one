-- JD One (3 Dec 2026): Full day / Half day from the hours actually worked.
-- Jayesh: 8 hours or more between shift in and shift out = Full day (P); less than 8 hours = Half day (H).
-- The "+2" of a full shift is extra time when work needs it, not a condition.
-- Safe to run again. Past attendance is not changed; the rule applies to entries saved from now on.

alter table jdone.attendance add column if not exists worked_minutes integer;

create or replace function jdone.attendance_day_status() returns trigger
language plpgsql as $$
declare
  worked numeric := 0;
  open_punch boolean;
begin
  -- Only when the punches change (selfie check-in page, HR attendance grid…).
  if tg_op = 'UPDATE'
     and new.checked_in_at is not distinct from old.checked_in_at
     and new.checked_out_at is not distinct from old.checked_out_at
     and new.shift2_in_at is not distinct from old.shift2_in_at
     and new.shift2_out_at is not distinct from old.shift2_out_at then
    return new;
  end if;

  if new.checked_in_at is not null and new.checked_out_at is not null and new.checked_out_at > new.checked_in_at then
    worked := worked + extract(epoch from (new.checked_out_at - new.checked_in_at)) / 60;
  end if;
  if new.shift2_in_at is not null and new.shift2_out_at is not null and new.shift2_out_at > new.shift2_in_at then
    worked := worked + extract(epoch from (new.shift2_out_at - new.shift2_in_at)) / 60;
  end if;
  new.worked_minutes := case when new.checked_in_at is null and new.shift2_in_at is null then null else floor(worked)::int end;

  -- Someone still inside a shift: keep Present until they punch out.
  open_punch := (new.checked_in_at is not null and new.checked_out_at is null)
             or (new.shift2_in_at is not null and new.shift2_out_at is null);

  -- Absent / Leave / Off set by HR are left alone.
  if new.status in ('P', 'H') and not open_punch and (new.checked_out_at is not null or new.shift2_out_at is not null) then
    new.status := case when worked >= 8 * 60 then 'P' else 'H' end;
  end if;
  return new;
end $$;

drop trigger if exists aa_attendance_day_status on jdone.attendance;
create trigger aa_attendance_day_status before insert or update on jdone.attendance
  for each row execute function jdone.attendance_day_status();
