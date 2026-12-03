-- JD One (3 Dec 2026): how a petty-cash spend was paid – Cash or Online (UPI / card / bank).
-- Cash in hand counts only Cash; Online spends are still listed and counted as spent.
-- Safe to run again.
alter table jdone.petty_cash add column if not exists payment_mode text not null default 'Cash';
alter table jdone.petty_cash drop constraint if exists petty_cash_payment_mode_check;
alter table jdone.petty_cash add constraint petty_cash_payment_mode_check check (payment_mode in ('Cash', 'Online'));
notify pgrst, 'reload schema';
