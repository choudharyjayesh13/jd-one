-- Campaign sheets (14 Dec 2026): more than one Meta lead sheet can send leads into JD One.
-- Each sheet has its own key (jdone.sheet_links) and can be tied to an own sales campaign: its leads
-- land on that campaign's step board. First one: "The Glass House Meta Leads" → THE GLASS HOUSE-ARVIND.
-- The sheet functions now find the link by its key (before: only 'meta-leads').

alter table jdone.sheet_links add column if not exists campaign_id uuid references jdone.sales_campaigns(id) on delete set null;
alter table jdone.sheet_links add column if not exists label text;
alter table jdone.leads add column if not exists sheet_link text;
update jdone.leads set sheet_link = 'meta-leads' where sheet_link is null and sheet_tab is not null and sheet_tab <> 'The Glass House';

insert into jdone.sheet_links (id, business_unit_id, campaign_id, label, skip_tabs)
select 'glass-house', c.business_unit_id, c.id, 'The Glass House', '{}'
from jdone.sales_campaigns c where c.name = 'THE GLASS HOUSE-ARVIND'
on conflict (id) do update set campaign_id = excluded.campaign_id, label = excluded.label;
update jdone.sheet_links set label = 'Udaisarovar Meta Leads' where id = 'meta-leads' and label is null;

-- Agency stage words → JD stage ("Invalid" now counts as lost).
create or replace function jdone.sheet_stage_to_jd(p text) returns text
language sql immutable as $$
  select case
    when lower(trim(coalesce(p, ''))) in ('not answered', 'no answer', 'not picked', 'switched off') then 'Contact attempted'
    when lower(trim(coalesce(p, ''))) in ('callback scheduled', 'discussed', 'contacted', 'call back') then 'Contacted'
    when lower(trim(coalesce(p, ''))) like 'hot%' then 'Qualified'
    when lower(trim(coalesce(p, ''))) like 'quot%' then 'Quote shared'
    when lower(trim(coalesce(p, ''))) in ('booked', 'won', 'confirmed') then 'Won'
    when lower(trim(coalesce(p, ''))) in ('lost', 'not interested', 'junk', 'invalid', 'wrong number') then 'Lost'
    else 'New' end
$$;

-- JD stage → the step name on an own campaign's board (default steps: New enquiry, First call done,
-- Requirement taken, Quote sent …). Falls back to the first step.
create or replace function jdone.stage_to_campaign_step(p_campaign uuid, p_stage text) returns text
language sql stable security definer set search_path to jdone, public as $$
  select coalesce(
    c.steps -> (case p_stage when 'Contacted' then 1 when 'Qualified' then 2 when 'Quote shared' then 3 else 0 end) ->> 'name',
    c.steps -> 0 ->> 'name')
  from jdone.sales_campaigns c where c.id = p_campaign
$$;

create or replace function jdone.sheet_ingest_leads(p_key text, p_rows jsonb) returns jsonb
language plpgsql security definer set search_path to jdone, public as $$
declare
  link jdone.sheet_links;
  r jsonb;
  ph text; mid text; st text; who uuid; inc text;
  ex jdone.leads;
  sellers uuid[] := jdone.sales_staff_ids();
  ns int := coalesce(array_length(jdone.sales_staff_ids(), 1), 0);
  rr int;
  n_new int := 0; n_upd int := 0; n_skip int := 0;
begin
  if coalesce(p_key, '') = '' then raise exception 'Wrong key' using errcode = '28000'; end if;
  select * into link from jdone.sheet_links where secret = p_key for update;
  if link.id is null then raise exception 'Wrong key' using errcode = '28000'; end if;
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 500 then
    raise exception 'Send a list of up to 500 rows';
  end if;
  rr := link.rr_next;

  for r in select value from jsonb_array_elements(p_rows) loop
    ph := jdone.norm_phone(r ->> 'phone');
    mid := nullif(trim(coalesce(r ->> 'meta_id', '')), '');
    if ph = '' or (r ->> 'tab') = any (link.skip_tabs) then n_skip := n_skip + 1; continue; end if;

    ex := null;
    if mid is not null then select * into ex from jdone.leads where external_id = mid limit 1; end if;
    -- Same phone: only a lead that is not already on another campaign's board (that one stays where it is).
    if ex.id is null then
      select * into ex from jdone.leads where phone = ph
        and (link.campaign_id is null or campaign_id is null or campaign_id = link.campaign_id)
        order by (campaign_id is not distinct from link.campaign_id) desc, created_at desc limit 1;
    end if;

    st := jdone.sheet_stage_to_jd(r ->> 'stage');
    inc := r ->> 'incharge';
    who := null;
    if ns > 0 and coalesce(trim(inc), '') <> '' then
      select s.id into who from jdone.staff s where s.id = any (sellers) and jdone.name_key(s.name) = jdone.name_key(inc) limit 1;
    end if;

    if ex.id is null then
      if who is null and ns > 0 then who := sellers[(rr % ns) + 1]; rr := rr + 1; end if;
      insert into jdone.leads (
        name, phone, email, business_unit_id, source, campaign, ad_name, sheet_tab, lead_type,
        form_with, form_occasion, form_when, form_package, requirement, guests,
        stage, qualification, assigned_to, next_follow_up, call_attempts, last_contact, notes, lost_reason,
        external_source, external_id, created_at, campaign_id, campaign_step, sheet_link)
      values (
        coalesce(nullif(trim(r ->> 'name'), ''), 'Meta lead'), ph, nullif(trim(r ->> 'email'), ''), link.business_unit_id,
        case when lower(coalesce(r ->> 'platform', '')) in ('ig', 'instagram') then 'Instagram' else 'Meta Ads' end,
        coalesce(nullif(trim(r ->> 'campaign'), ''), r ->> 'tab'), nullif(trim(r ->> 'ad_name'), ''), case when link.campaign_id is not null then coalesce(link.label, r ->> 'tab') else r ->> 'tab' end, 'Stay',
        nullif(trim(r ->> 'with'), ''), nullif(trim(r ->> 'occasion'), ''), nullif(trim(r ->> 'when'), ''), nullif(trim(r ->> 'package'), ''),
        nullif(concat_ws(' · ',
          nullif(trim(r ->> 'with'), ''), nullif(trim(r ->> 'occasion'), ''),
          case when nullif(trim(r ->> 'guests'), '') is not null then trim(r ->> 'guests') || ' guests' end,
          nullif(trim(r ->> 'when'), ''), nullif(trim(r ->> 'package'), '')), ''),
        nullif(substring(coalesce(r ->> 'guests', '') from '(\d+)\D*$'), '')::int,
        st, case when lower(coalesce(r ->> 'stage', '')) like 'hot%' then 'Hot' end, who,
        jdone.try_date(r ->> 'follow_up'),
        coalesce(nullif(substring(coalesce(r ->> 'calls', '') from '(\d+)'), '')::int, 0),
        jdone.try_date(r ->> 'last_contacted'),
        case when nullif(trim(r ->> 'remark'), '') is not null then 'Sheet remark: ' || trim(r ->> 'remark') end,
        case when st = 'Lost' then coalesce(nullif(trim(r ->> 'remark'), ''), nullif(trim(r ->> 'stage'), ''), 'Lost') end,
        'Meta sheet' || case when link.campaign_id is not null then coalesce(' (' || link.label || ')', '') else '' end,
        case when mid is not null and not exists (select 1 from jdone.leads where external_id = mid) then mid end,
        coalesce(jdone.try_ts(r ->> 'created'), now()),
        link.campaign_id, case when link.campaign_id is not null then jdone.stage_to_campaign_step(link.campaign_id, st) end, link.id);
      n_new := n_new + 1;
    else
      if ex.assigned_to is null and who is null and ns > 0 then who := sellers[(rr % ns) + 1]; rr := rr + 1; end if;
      update jdone.leads set
        sheet_tab = coalesce(sheet_tab, case when link.campaign_id is not null then link.label end, r ->> 'tab'),
        sheet_link = coalesce(sheet_link, link.id),
        campaign_id = coalesce(campaign_id, link.campaign_id),
        campaign_step = case when campaign_id is null and link.campaign_id is not null then jdone.stage_to_campaign_step(link.campaign_id, case when stage = 'New' then st else stage end) else campaign_step end,
        campaign = coalesce(campaign, nullif(trim(r ->> 'campaign'), ''), r ->> 'tab'),
        ad_name = coalesce(ad_name, nullif(trim(r ->> 'ad_name'), '')),
        form_with = coalesce(form_with, nullif(trim(r ->> 'with'), '')),
        form_occasion = coalesce(form_occasion, nullif(trim(r ->> 'occasion'), '')),
        form_when = coalesce(form_when, nullif(trim(r ->> 'when'), '')),
        form_package = coalesce(form_package, nullif(trim(r ->> 'package'), '')),
        email = coalesce(email, nullif(trim(r ->> 'email'), '')),
        external_id = coalesce(external_id, case when mid is not null and not exists (select 1 from jdone.leads where external_id = mid) then mid end),
        assigned_to = coalesce(assigned_to, who),
        stage = case when stage = 'New' and coalesce(call_attempts, 0) = 0 and st <> 'New' then st else stage end,
        lost_reason = case when stage = 'New' and coalesce(call_attempts, 0) = 0 and st = 'Lost' then coalesce(lost_reason, nullif(trim(r ->> 'remark'), ''), nullif(trim(r ->> 'stage'), '')) else lost_reason end,
        qualification = case when stage = 'New' and coalesce(call_attempts, 0) = 0 and lower(coalesce(r ->> 'stage', '')) like 'hot%' then 'Hot' else qualification end,
        next_follow_up = coalesce(next_follow_up, jdone.try_date(r ->> 'follow_up')),
        call_attempts = greatest(coalesce(call_attempts, 0), coalesce(nullif(substring(coalesce(r ->> 'calls', '') from '(\d+)'), '')::int, 0)),
        last_contact = coalesce(last_contact, jdone.try_date(r ->> 'last_contacted')),
        notes = case when nullif(trim(r ->> 'remark'), '') is not null and position(trim(r ->> 'remark') in coalesce(notes, '')) = 0
                     then concat_ws(E'\n', notes, 'Sheet remark: ' || trim(r ->> 'remark')) else notes end
      where id = ex.id;
      n_upd := n_upd + 1;
    end if;
  end loop;

  update jdone.sheet_links set rr_next = rr, last_in_at = now(), last_in_count = n_new, total_in = total_in + n_new where id = link.id;
  return jsonb_build_object('new', n_new, 'matched', n_upd, 'skipped', n_skip);
end $$;

create or replace function jdone.sheet_config(p_key text, p_tabs jsonb) returns jsonb
language plpgsql security definer set search_path to jdone, public as $$
declare link jdone.sheet_links;
begin
  if coalesce(p_key, '') = '' then raise exception 'Wrong key' using errcode = '28000'; end if;
  select * into link from jdone.sheet_links where secret = p_key;
  if link.id is null then raise exception 'Wrong key' using errcode = '28000'; end if;
  if jsonb_typeof(p_tabs) = 'object' then
    update jdone.sheet_links set tabs_seen = p_tabs where id = link.id;
  end if;
  return jsonb_build_object('skip', to_jsonb(link.skip_tabs));
end $$;

create or replace function jdone.sheet_lead_status(p_key text) returns jsonb
language plpgsql security definer set search_path to jdone, public as $$
declare
  link jdone.sheet_links;
  sellers uuid[] := jdone.sales_staff_ids();
  ns int := coalesce(array_length(jdone.sales_staff_ids(), 1), 0);
  rr int;
  l record;
begin
  if coalesce(p_key, '') = '' then raise exception 'Wrong key' using errcode = '28000'; end if;
  select * into link from jdone.sheet_links where secret = p_key for update;
  if link.id is null then raise exception 'Wrong key' using errcode = '28000'; end if;
  rr := link.rr_next;
  if ns > 0 then
    for l in select id from jdone.leads where sheet_tab is not null and coalesce(sheet_link, 'meta-leads') = link.id and assigned_to is null and stage not in ('Won', 'Lost') order by created_at loop
      update jdone.leads set assigned_to = sellers[(rr % ns) + 1] where id = l.id;
      rr := rr + 1;
    end loop;
  end if;
  update jdone.sheet_links set rr_next = rr, last_out_at = now() where id = link.id;

  return (
    select coalesce(jsonb_agg(jsonb_build_object(
      'id', le.external_id,
      'phone', le.phone,
      'stage', jdone.jd_stage_to_sheet(le.stage),
      'jd_stage', le.stage,
      'incharge', s.name,
      'calls', coalesce(le.call_attempts, 0),
      'last', le.last_contact,
      'next', le.next_follow_up,
      'remark', concat_ws(' · ', nullif(le.next_action, ''), case when le.stage = 'Lost' then le.lost_reason end),
      'value', coalesce(le.booking_value, le.package_proposed)
    )), '[]'::jsonb)
    from jdone.leads le left join jdone.staff s on s.id = le.assigned_to
    where le.sheet_tab is not null and coalesce(le.sheet_link, 'meta-leads') = link.id);
end $$;

-- The 9 Glass House leads already in JD One (from 30 Nov – 1 Dec) join the campaign.
update jdone.leads l set
  sheet_link = 'glass-house', sheet_tab = 'The Glass House',
  campaign_id = (select campaign_id from jdone.sheet_links where id = 'glass-house'),
  campaign_step = coalesce(l.campaign_step, jdone.stage_to_campaign_step((select campaign_id from jdone.sheet_links where id = 'glass-house'), l.stage))
where l.sheet_tab = 'The Glass House' or l.external_source = 'Meta sheet (The Glass House)';
