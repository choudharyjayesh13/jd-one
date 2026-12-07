-- JD One (7 Dec 2026): a payment voucher says where the money came from – "Admin team (direct)" or
-- "Petty cash". A Paid PV from petty cash is written into petty cash as a Cash out (with its voucher
-- number) so the cash in hand stays right; it changes or goes away with the voucher, and cannot be
-- edited in petty cash itself. The ₹2,000 petty cash limit does not apply to these (they are vouchers).
-- Safe to run again.

alter table jdone.vouchers add column if not exists paid_from text not null default 'Admin team (direct)';
alter table jdone.vouchers drop constraint if exists vouchers_paid_from_check;
alter table jdone.vouchers add constraint vouchers_paid_from_check check (paid_from in ('Admin team (direct)', 'Petty cash'));

alter table jdone.petty_cash add column if not exists voucher_id uuid references jdone.vouchers(id) on delete set null;
create unique index if not exists petty_cash_voucher_id_key on jdone.petty_cash (voucher_id) where voucher_id is not null;

-- Keep the petty cash line in step with its voucher.
create or replace function jdone.voucher_to_petty_cash() returns trigger
language plpgsql security definer set search_path = jdone, public as $$
declare
  m text;
begin
  perform set_config('jdone.voucher_sync', 'on', true);
  if tg_op = 'DELETE' then
    delete from jdone.petty_cash where voucher_id = old.id;
    perform set_config('jdone.voucher_sync', 'off', true);
    return old;
  end if;
  if new.vtype = 'PV' and new.paid_from = 'Petty cash' and new.status = 'Paid' and coalesce(new.amount, 0) > 0 and new.business_unit_id is not null then
    m := case new.mode when 'UPI' then 'UPI' when 'UPI QR' then 'UPI' when 'Card' then 'Card' when 'Bank' then 'Bank transfer' else 'Cash' end;
    if exists (select 1 from jdone.petty_cash where voucher_id = new.id) then
      update jdone.petty_cash
         set date = coalesce(new.paid_on, new.date), business_unit_id = new.business_unit_id, kind = 'Cash out', amount = new.amount,
             purpose = concat_ws(' · ', coalesce(nullif(trim(new.against), ''), 'Voucher payment'), new.voucher_no),
             paid_to = new.party, payment_mode = m, category = 'Voucher payment', notes = new.voucher_no
       where voucher_id = new.id;
    else
      insert into jdone.petty_cash (date, business_unit_id, kind, amount, purpose, category, paid_to, payment_mode, notes, voucher_id, created_by)
      values (coalesce(new.paid_on, new.date), new.business_unit_id, 'Cash out', new.amount,
              concat_ws(' · ', coalesce(nullif(trim(new.against), ''), 'Voucher payment'), new.voucher_no),
              'Voucher payment', new.party, m, new.voucher_no, new.id, new.created_by);
    end if;
  else
    delete from jdone.petty_cash where voucher_id = new.id;
  end if;
  perform set_config('jdone.voucher_sync', 'off', true);
  return new;
end $$;

drop trigger if exists zz_voucher_to_petty_cash on jdone.vouchers;
create trigger zz_voucher_to_petty_cash after insert or update on jdone.vouchers
  for each row execute function jdone.voucher_to_petty_cash();
drop trigger if exists aa_voucher_to_petty_cash_delete on jdone.vouchers;
create trigger aa_voucher_to_petty_cash_delete before delete on jdone.vouchers
  for each row execute function jdone.voucher_to_petty_cash();

-- A voucher line in petty cash changes only through its voucher.
create or replace function jdone.petty_cash_voucher_guard() returns trigger
language plpgsql as $$
begin
  if old.voucher_id is not null and coalesce(current_setting('jdone.voucher_sync', true), '') <> 'on' then
    if tg_op = 'DELETE' then raise exception 'This entry comes from a voucher – delete or change the voucher instead.'; end if;
    if (to_jsonb(new) - array['receipt', 'updated_at']) is distinct from (to_jsonb(old) - array['receipt', 'updated_at']) then
      raise exception 'This entry comes from a voucher – change the voucher instead.';
    end if;
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;
drop trigger if exists aa_petty_cash_voucher_guard on jdone.petty_cash;
create trigger aa_petty_cash_voucher_guard before update or delete on jdone.petty_cash
  for each row execute function jdone.petty_cash_voucher_guard();

-- The ₹2,000 limit is for petty cash spends, not for vouchers paid from petty cash.
create or replace function jdone.petty_cash_limit() returns trigger
language plpgsql as $$
begin
  if new.kind = 'Cash out' and new.amount > 2000 and new.voucher_id is null
     and (tg_op = 'INSERT' or new.amount is distinct from old.amount or new.kind is distinct from old.kind) then
    raise exception 'Petty cash is for spends up to ₹2,000. Make a voucher for ₹% (Accounts → Vouchers).', new.amount;
  end if;
  return new;
end $$;

-- The voucher sync may update its own petty cash line whoever saves the voucher.
create or replace function jdone.guard_locked_edit() returns trigger
language plpgsql security definer set search_path = jdone, public as $$
declare
  o jsonb := to_jsonb(old);
  n jsonb := to_jsonb(new);
  k text;
begin
  if auth.uid() is null or jdone.is_access_admin() then return new; end if;
  if tg_table_name = 'petty_cash' and coalesce(current_setting('jdone.voucher_sync', true), '') = 'on' then return new; end if;
  o := o - 'updated_at'; n := n - 'updated_at';
  if tg_nargs > 0 then
    foreach k in array tg_argv loop o := o - k; n := n - k; end loop;
  end if;
  if o is distinct from n then
    raise exception 'LOCKED: This entry is final. Send the change to the Director or Chairman for approval.';
  end if;
  return new;
end $$;

notify pgrst, 'reload schema';
