-- JD One (7 Dec 2026): own sales campaigns (Sales → Campaign pipelines → New campaign).
-- Besides the Meta sheet campaigns, the sales team can make their own campaign with their own steps
-- (Step 1 … Step n, each with what to do and when to follow up), add leads to it by hand and move each
-- lead through those steps. Leads keep their normal stage (New … Won / Lost) for reports.
-- Safe to run again.

create table if not exists jdone.sales_campaigns (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  description text,
  business_unit_id uuid references jdone.business_units(id) on delete set null,
  steps jsonb not null default '[]'::jsonb,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid
);
alter table jdone.sales_campaigns enable row level security;
grant select, insert, update, delete on jdone.sales_campaigns to authenticated;

drop policy if exists "sales read" on jdone.sales_campaigns;
drop policy if exists "sales insert" on jdone.sales_campaigns;
drop policy if exists "sales update" on jdone.sales_campaigns;
drop policy if exists "sales delete" on jdone.sales_campaigns;
create policy "sales read" on jdone.sales_campaigns for select to authenticated using (jdone.can_see_leads());
create policy "sales insert" on jdone.sales_campaigns for insert to authenticated with check (jdone.can_edit_leads());
create policy "sales update" on jdone.sales_campaigns for update to authenticated using (jdone.can_edit_leads()) with check (jdone.can_edit_leads());
create policy "sales delete" on jdone.sales_campaigns for delete to authenticated using (jdone.can_edit_leads());

alter table jdone.leads add column if not exists campaign_id uuid references jdone.sales_campaigns(id) on delete set null;
alter table jdone.leads add column if not exists campaign_step text;
create index if not exists leads_campaign_id_idx on jdone.leads (campaign_id);

drop trigger if exists zz_log_director_change on jdone.sales_campaigns;
create trigger zz_log_director_change after insert or update or delete on jdone.sales_campaigns
  for each row execute function jdone.log_director_change();
drop trigger if exists set_updated_at on jdone.sales_campaigns;
create trigger set_updated_at before update on jdone.sales_campaigns
  for each row execute function jdone.set_updated_at();

notify pgrst, 'reload schema';
