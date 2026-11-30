-- VC Partners. A venture firm is a Partner company of kind 'vc' with a portfolio limit set by an
-- admin. Its recruiters invite portfolio companies themselves, up to that limit; each one becomes an
-- ordinary Partner company (parent_company_id = the firm) with its own recruiters, jobs and access
-- log. The firm and its portfolio companies can't see each other's data: every access rule is keyed
-- to the caller's own company, and nothing here changes that.
-- A portfolio company starts with the firm's team scope and end date; later changes to the firm
-- don't flow down (an admin changes each company on its own page).

alter table public.partner_companies
  add column kind text not null default 'company' check (kind in ('company', 'vc')),
  add column portfolio_limit int not null default 0 check (portfolio_limit between 0 and 200),
  add constraint vc_has_no_parent check (kind = 'company' or parent_company_id is null);
create index partner_companies_parent_idx on public.partner_companies (parent_company_id) where parent_company_id is not null;

-- Kind and limit are admin-only, like tier and status.
create or replace function public.guard_partner_company_update()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if not public.is_admin() and (
    new.tier_id is distinct from old.tier_id
    or new.active is distinct from old.active
    or new.parent_company_id is distinct from old.parent_company_id
    or new.name is distinct from old.name
    or new.access_expires_at is distinct from old.access_expires_at
    or new.kind is distinct from old.kind
    or new.portfolio_limit is distinct from old.portfolio_limit
  ) then
    raise exception 'Only admins can change a partner''s name, tier, status or access' using errcode = '42501';
  end if;
  return new;
end;
$$;

-- The caller's firm, when they are an active recruiter at an active VC Partner.
create function public.partner_vc_id()
returns uuid
language sql stable security definer
set search_path = ''
as $$
  select c.id from public.partner_companies c
  where c.id = public.partner_company_id() and c.kind = 'vc';
$$;

-- ─────────────────────────────────────────────────────────────
-- A firm's portfolio, as its recruiters see it: names, when they joined, and whether the invited
-- recruiter has signed in. Nothing from inside the portfolio company.
-- ─────────────────────────────────────────────────────────────
create function public.my_portfolio()
returns table (company_id uuid, name text, active boolean, created_at timestamptz, invite_email text, joined boolean)
language sql stable security definer
set search_path = ''
as $$
  select c.id, c.name, c.active, c.created_at,
    (select i.email from public.partner_invites i where i.company_id = c.id order by i.created_at limit 1),
    exists (select 1 from public.partner_members m where m.company_id = c.id)
  from public.partner_companies c
  where public.partner_vc_id() is not null and c.parent_company_id = public.partner_vc_id()
  order by c.created_at;
$$;

-- ─────────────────────────────────────────────────────────────
-- Inviting a portfolio company: makes the company and invites its first recruiter, who joins on
-- their first sign-in (claim_account accepts the invite) or right away if they already asked for
-- Partner access. Every portfolio company the firm has counts toward its limit.
-- ─────────────────────────────────────────────────────────────
create function public.invite_portfolio_company(p_name text, p_email text)
returns uuid
language plpgsql security definer
set search_path = ''
as $$
declare
  v_vc public.partner_companies;
  v_name text := btrim(p_name);
  v_email text := lower(btrim(p_email));
  v_profile public.profiles;
  v_company uuid;
  v_has_profile boolean;
begin
  select * into v_vc from public.partner_companies where id = public.partner_vc_id() for update;
  if not found then
    raise exception 'Only recruiters at a VC Partner can invite portfolio companies' using errcode = '42501';
  end if;
  if char_length(v_name) not between 1 and 160 then
    raise exception 'Enter the company''s name' using errcode = '22023';
  end if;
  if v_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' or char_length(v_email) > 254 then
    raise exception 'That isn''t an email address' using errcode = '22023';
  end if;
  if (select count(*) from public.partner_companies where parent_company_id = v_vc.id) >= v_vc.portfolio_limit then
    raise exception 'You''ve used all % of your portfolio places', v_vc.portfolio_limit using errcode = '53400';
  end if;
  if exists (select 1 from public.partner_companies where lower(btrim(name)) = lower(v_name)) then
    raise exception 'A company with that name is already on LHR Careers' using errcode = '23505';
  end if;

  select * into v_profile from public.profiles where lower(email) = v_email for update;
  v_has_profile := found;
  if v_has_profile and (
    v_profile.account_type = 'member'
    or (v_profile.account_type = 'partner' and v_profile.status in ('active', 'suspended'))
  ) then
    raise exception 'That email already has an LHR Careers account; ask Longhorn Racing to move it' using errcode = '23505';
  end if;
  if exists (select 1 from public.partner_invites where email = v_email and accepted_at is null) then
    raise exception 'That email already has an invitation waiting' using errcode = '23505';
  end if;

  insert into public.partner_companies (name, parent_company_id, access_expires_at, tier_id)
    values (v_name, v_vc.id, v_vc.access_expires_at, v_vc.tier_id)
    returning id into v_company;
  insert into public.partner_company_teams (company_id, team)
    select v_company, team from public.partner_company_teams where company_id = v_vc.id;

  if v_has_profile then
    -- Someone who already signed in through the Partner door (and is waiting) joins now.
    update public.profiles set account_type = 'partner', status = 'active' where id = v_profile.id;
    insert into public.partner_members (user_id, company_id) values (v_profile.id, v_company)
      on conflict (user_id) do update set company_id = excluded.company_id;
    update public.partner_access_requests
      set status = 'approved', company_id = v_company, reviewed_at = now()
      where email = v_email and status = 'pending';
  else
    insert into public.partner_invites (email, company_id, invited_by) values (v_email, v_company, auth.uid());
  end if;
  return v_company;
end;
$$;

-- Cancelling frees the place, as long as no one has signed in for the company yet.
create function public.cancel_portfolio_invite(p_company uuid)
returns void
language plpgsql security definer
set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.partner_companies
    where id = p_company and parent_company_id = public.partner_vc_id()
  ) then
    raise exception 'Company not found' using errcode = 'P0002';
  end if;
  if exists (select 1 from public.partner_members where company_id = p_company) then
    raise exception 'Someone has already signed in for that company; ask Longhorn Racing to remove it' using errcode = '55000';
  end if;
  delete from public.partner_companies where id = p_company;
end;
$$;

-- Admins set a company's kind and limit. A firm can't become a plain company while it has a portfolio.
create function public.set_company_kind(p_company uuid, p_kind text, p_limit int)
returns void
language plpgsql security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'Only admins can change a Partner''s kind' using errcode = '42501';
  end if;
  if p_kind not in ('company', 'vc') or p_limit not between 0 and 200 then
    raise exception 'Unknown kind or limit' using errcode = '22023';
  end if;
  if p_kind = 'company' and exists (select 1 from public.partner_companies where parent_company_id = p_company) then
    raise exception 'That firm still has portfolio companies' using errcode = '55000';
  end if;
  if p_kind = 'vc' and exists (select 1 from public.partner_companies where id = p_company and parent_company_id is not null) then
    raise exception 'A portfolio company can''t also be a VC Partner' using errcode = '55000';
  end if;
  update public.partner_companies
    set kind = p_kind, portfolio_limit = case when p_kind = 'vc' then p_limit else 0 end
    where id = p_company;
  if not found then
    raise exception 'Company not found' using errcode = 'P0002';
  end if;
end;
$$;

revoke execute on function public.partner_vc_id() from public, anon;
revoke execute on function public.my_portfolio() from public, anon;
revoke execute on function public.invite_portfolio_company(text, text) from public, anon;
revoke execute on function public.cancel_portfolio_invite(uuid) from public, anon;
revoke execute on function public.set_company_kind(uuid, text, int) from public, anon;
grant execute on function public.partner_vc_id() to authenticated;
grant execute on function public.my_portfolio() to authenticated;
grant execute on function public.invite_portfolio_company(text, text) to authenticated;
grant execute on function public.cancel_portfolio_invite(uuid) to authenticated;
grant execute on function public.set_company_kind(uuid, text, int) to authenticated;
