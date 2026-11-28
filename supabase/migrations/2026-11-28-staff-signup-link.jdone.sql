-- JD One (28 Nov 2026): adding staff can't go wrong any more.
-- * Approving a sign-up – from the Sign-up approvals screen OR by just setting the request to "Approved" –
--   always ends with one staff record linked to that login: an existing record with the same email/phone
--   is linked, otherwise one is made.
-- * A staff record whose email belongs to an existing login is linked to it on save.
-- * Adding a second active record for the same email or phone is stopped with a clear message.
-- Safe to run again.

-- 1. Link or make the staff record for a sign-up ------------------------------------------------
create or replace function jdone.link_signup(p_req uuid, p_role text default null, p_unit uuid default null, p_designation text default null)
returns uuid language plpgsql security definer set search_path to jdone, public as $$
declare
  r jdone.signup_requests;
  sid uuid;
begin
  select * into r from jdone.signup_requests where id = p_req;
  if r.id is null then raise exception 'Sign-up request not found'; end if;
  if r.auth_user_id is not null then
    select id into sid from jdone.staff where auth_user_id = r.auth_user_id order by active desc, created_at desc limit 1;
  end if;
  if sid is null then
    select id into sid from jdone.staff
     where auth_user_id is null and active
       and ((r.email is not null and lower(email) = lower(r.email))
         or (coalesce(jdone.norm_phone(r.phone), '') <> '' and jdone.norm_phone(phone) = jdone.norm_phone(r.phone)))
     order by created_at desc limit 1;
  end if;
  if sid is not null then
    update jdone.staff set
      auth_user_id = coalesce(auth_user_id, r.auth_user_id),
      email = coalesce(email, r.email),
      phone = coalesce(phone, r.phone),
      active = true, left_on = null, exit_status = null,
      role = coalesce(p_role, role),
      business_unit_id = coalesce(p_unit, business_unit_id, r.business_unit_id),
      designation = coalesce(nullif(p_designation, ''), designation, r.designation),
      joined_on = coalesce(joined_on, (now() at time zone 'Asia/Kolkata')::date)
    where id = sid;
  else
    insert into jdone.staff (name, phone, email, role, business_unit_id, designation, active, joined_on, auth_user_id, notes)
    values (r.name, r.phone, r.email, coalesce(p_role, 'staff'), coalesce(p_unit, r.business_unit_id), coalesce(nullif(p_designation, ''), r.designation),
            true, (now() at time zone 'Asia/Kolkata')::date, r.auth_user_id, 'Self sign-up approved ' || to_char(now() at time zone 'Asia/Kolkata', 'YYYY-MM-DD'))
    returning id into sid;
  end if;
  return sid;
end $$;
revoke all on function jdone.link_signup(uuid, text, uuid, text) from public;

-- The Approve button calls this.
create or replace function jdone.approve_signup(p_req uuid, p_role text, p_unit uuid, p_designation text) returns uuid
language plpgsql security definer set search_path to jdone, public as $$
declare sid uuid; me uuid;
begin
  if not jdone.is_hr_admin() then raise exception 'Only HR, a manager, the Director or the Chairman can approve sign-ups'; end if;
  if p_unit is null then raise exception 'Choose a business unit'; end if;
  sid := jdone.link_signup(p_req, coalesce(nullif(p_role, ''), 'staff'), p_unit, p_designation);
  select id into me from jdone.staff where auth_user_id = auth.uid() limit 1;
  update jdone.signup_requests set status = 'Approved', decided_by = me, decided_at = now(), business_unit_id = p_unit,
         designation = coalesce(nullif(p_designation, ''), designation)
   where id = p_req;
  return sid;
end $$;
revoke all on function jdone.approve_signup(uuid, text, uuid, text) from public;
grant execute on function jdone.approve_signup(uuid, text, uuid, text) to authenticated;

-- Approved some other way (status changed by hand)? Still link it.
create or replace function jdone.signup_approved() returns trigger
language plpgsql security definer set search_path to jdone, public as $$
begin
  if new.status = 'Approved' and old.status is distinct from 'Approved' then
    perform jdone.link_signup(new.id, null, new.business_unit_id, new.designation);
    if new.decided_at is null then new.decided_at := now(); end if;
  end if;
  return new;
end $$;
drop trigger if exists signup_approved on jdone.signup_requests;
create trigger signup_approved before update of status on jdone.signup_requests
  for each row execute function jdone.signup_approved();

-- 2. Staff records: link by email, stop duplicates ----------------------------------------------
create or replace function jdone.staff_link_and_dedupe() returns trigger
language plpgsql security definer set search_path to jdone, public, auth as $$
declare uid uuid; other text;
begin
  if tg_op = 'INSERT' and new.active then
    select name into other from jdone.staff
     where active
       and ((new.email is not null and lower(email) = lower(new.email))
         or (coalesce(jdone.norm_phone(new.phone), '') <> '' and jdone.norm_phone(phone) = jdone.norm_phone(new.phone)))
     limit 1;
    if other is not null then
      raise exception 'DUPLICATE: % is already in Employees with this phone or email. Open that record instead of adding a new one.', other;
    end if;
  end if;
  if new.auth_user_id is null and new.email is not null then
    select u.id into uid from auth.users u where lower(u.email) = lower(new.email) limit 1;
    if uid is not null and not exists (select 1 from jdone.staff s where s.auth_user_id = uid and s.id <> new.id and s.active) then
      new.auth_user_id := uid;
    end if;
  end if;
  return new;
end $$;
drop trigger if exists staff_link_and_dedupe on jdone.staff;
create trigger staff_link_and_dedupe before insert or update of email, auth_user_id, active on jdone.staff
  for each row execute function jdone.staff_link_and_dedupe();
