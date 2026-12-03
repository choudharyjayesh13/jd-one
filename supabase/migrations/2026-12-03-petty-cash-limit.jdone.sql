-- JD One (3 Dec 2026): petty cash is for spends up to ₹2,000. Anything bigger – cash or online – is a
-- voucher (PV), paid from the Chairman's main account. Applies to new entries and to amount/type
-- changes; older entries above the limit are left as they are. Safe to run again.
create or replace function jdone.petty_cash_limit() returns trigger
language plpgsql as $$
begin
  if new.kind = 'Cash out' and new.amount > 2000
     and (tg_op = 'INSERT' or new.amount is distinct from old.amount or new.kind is distinct from old.kind) then
    raise exception 'Petty cash is for spends up to ₹2,000. Make a voucher for ₹% (Accounts → Vouchers).', new.amount;
  end if;
  return new;
end $$;

drop trigger if exists aa_petty_cash_limit on jdone.petty_cash;
create trigger aa_petty_cash_limit before insert or update on jdone.petty_cash
  for each row execute function jdone.petty_cash_limit();
