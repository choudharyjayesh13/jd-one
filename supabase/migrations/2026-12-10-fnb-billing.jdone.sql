-- F&B billing (10 Dec 2026): the date the food was served (can be an earlier day, e.g. 11 Nov),
-- and how the bill was settled: "Room" (in-room dining, on the guest's bill) or "Paid" (on the spot).
alter table jdone.kots add column if not exists served_on date;
alter table jdone.kots add column if not exists bill_to text;
alter table jdone.kots add column if not exists paid_mode text;
update jdone.kots set served_on = (created_at at time zone 'Asia/Kolkata')::date where served_on is null;
update jdone.kots set bill_to = 'Room' where bill_to is null and booking_id is not null and status = 'Billed';
create index if not exists kots_served_on on jdone.kots (served_on);

-- A KOT is locked only once it is billed (before 10 Dec the lock started at save, so staff got
-- "LOCKED" when they billed an order). After billing: only status, served_at, printed_at,
-- stock_deducted, special_notes change; anything else goes to the Director / Chairman.
create or replace function jdone.guard_kot_edit() returns trigger
language plpgsql security definer set search_path = jdone, public as $$
declare o jsonb; n jsonb; k text;
begin
  if auth.uid() is null or jdone.is_access_admin() then return new; end if;
  if old.status is distinct from 'Billed' then return new; end if;
  o := to_jsonb(old) - 'updated_at'; n := to_jsonb(new) - 'updated_at';
  foreach k in array array['status', 'served_at', 'printed_at', 'stock_deducted', 'special_notes'] loop o := o - k; n := n - k; end loop;
  if o is distinct from n then
    raise exception 'LOCKED: This bill is final. Send the change to the Director or Chairman for approval.';
  end if;
  return new;
end $$;
drop trigger if exists zz_guard_locked_edit on jdone.kots;
create trigger zz_guard_locked_edit before update on jdone.kots for each row execute function jdone.guard_kot_edit();
