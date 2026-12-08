-- JD One (8 Dec 2026): several bill photos per petty cash entry (up to 8), as for vouchers.
-- photos is a list like vouchers.payment_proof; the old single receipt stays for older entries.
-- Photos can be added to a saved entry without approval (like the receipt). Safe to run again.
alter table jdone.petty_cash add column if not exists photos jsonb not null default '[]'::jsonb;

drop trigger if exists zz_guard_locked_edit on jdone.petty_cash;
create trigger zz_guard_locked_edit before update on jdone.petty_cash
  for each row execute function jdone.guard_locked_edit('receipt', 'notes', 'payment_id', 'photos');

create or replace function jdone.petty_cash_voucher_guard() returns trigger
language plpgsql as $$
begin
  if old.voucher_id is not null and coalesce(current_setting('jdone.voucher_sync', true), '') <> 'on' then
    if tg_op = 'DELETE' then raise exception 'This entry comes from a voucher – delete or change the voucher instead.'; end if;
    if (to_jsonb(new) - array['receipt', 'photos', 'updated_at']) is distinct from (to_jsonb(old) - array['receipt', 'photos', 'updated_at']) then
      raise exception 'This entry comes from a voucher – change the voucher instead.';
    end if;
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;

notify pgrst, 'reload schema';
