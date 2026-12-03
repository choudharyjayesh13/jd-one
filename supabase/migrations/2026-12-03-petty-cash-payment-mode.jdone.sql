-- JD One (3 Dec 2026): how a petty-cash spend was paid – Cash, UPI, Card, Bank transfer or Cheque.
-- Chosen per bill in Bulk cash out; the rest of petty cash works as before (cash in hand unchanged).
-- ('Online' is accepted for the few entries saved on 3 Dec before the full list.) Safe to run again.
alter table jdone.petty_cash add column if not exists payment_mode text not null default 'Cash';
alter table jdone.petty_cash drop constraint if exists petty_cash_payment_mode_check;
alter table jdone.petty_cash add constraint petty_cash_payment_mode_check check (payment_mode in ('Cash', 'UPI', 'Card', 'Bank transfer', 'Cheque', 'Online'));
notify pgrst, 'reload schema';
