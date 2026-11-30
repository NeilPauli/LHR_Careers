-- Partners can be limited to some of the three teams, and their access can end on a date.
--   No rows in partner_company_teams: the company sees all three teams (everyone's access before
--   this migration, so nothing changes at deploy).
--   access_expires_at set and passed: the company's recruiters are locked out like a paused company.
-- Students who apply to a company's job are still shared with it, whatever its teams: applying is
-- the student's own choice.

create table public.partner_company_teams (
  company_id uuid not null references public.partner_companies (id) on delete cascade,
  team text not null references public.teams (slug) on update cascade,
  primary key (company_id, team)
);

alter table public.partner_companies
  add column access_expires_at timestamptz;

alter table public.partner_company_teams enable row level security;
-- Recruiters read their own company's scope (the directory's team filter uses it); admins write it.
create policy "company teams read" on public.partner_company_teams for select
  using (company_id = public.partner_company_id() or public.is_admin());
create policy "company teams admin write" on public.partner_company_teams for all
  using (public.is_admin()) with check (public.is_admin());
revoke all on public.partner_company_teams from anon;

-- ─────────────────────────────────────────────────────────────
-- An expired company is treated like an inactive one everywhere access is checked.
-- ─────────────────────────────────────────────────────────────
create or replace function public.partner_company_id()
returns uuid
language sql stable security definer
set search_path = ''
as $$
  select m.company_id
  from public.partner_members m
  join public.profiles p on p.id = m.user_id
  join public.partner_companies c on c.id = m.company_id
  where m.user_id = auth.uid()
    and p.account_type = 'partner' and p.status = 'active'
    and c.active
    and (c.access_expires_at is null or c.access_expires_at > now());
$$;

-- Whether the caller's company may see a team's students. Admins see every team.
create function public.partner_can_see_team(p_team text)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select public.is_admin()
    or (
      public.partner_company_id() is not null
      and (
        not exists (select 1 from public.partner_company_teams t where t.company_id = public.partner_company_id())
        or exists (select 1 from public.partner_company_teams t where t.company_id = public.partner_company_id() and t.team = p_team)
      )
    );
$$;

revoke execute on function public.partner_can_see_team(text) from public, anon;
grant execute on function public.partner_can_see_team(text) to authenticated;

-- Only admins change a company's access dates (and, below, its kind and portfolio limit).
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
  ) then
    raise exception 'Only admins can change a partner''s name, tier, status or access' using errcode = '42501';
  end if;
  return new;
end;
$$;

-- ─────────────────────────────────────────────────────────────
-- The view: the directory lists only students on teams the company may see.
-- ─────────────────────────────────────────────────────────────
create or replace view public.resume_book
with (security_barrier = true)
as
select
  s.user_id,
  p.full_name,
  p.email,
  p.avatar_url,
  s.team,
  s.subsystem_id,
  sub.name as subsystem_name,
  s.position,
  s.major,
  s.grad_year,
  s.grad_semester,
  case when s.gpa_visible then s.gpa end as gpa,
  s.career_interest,
  s.technical_focus,
  s.project_experience,
  s.citizenship,
  s.linkedin_url,
  s.github_url,
  s.portfolio_url,
  s.resume_path is not null as has_resume,
  coalesce(
    (select array_agg(ss.skill_id) from public.student_skills ss where ss.student_id = s.user_id),
    '{}'
  ) as skill_ids,
  coalesce(
    (select array_agg(sk.name order by sk.name) from public.student_skills ss
      join public.skills sk on sk.id = ss.skill_id where ss.student_id = s.user_id),
    '{}'
  ) as skill_names,
  s.updated_at,
  s.photo_path is not null as has_photo,
  (public.is_listable(s.user_id) and public.partner_can_see_team(s.team)) as listed
from public.students s
join public.profiles p on p.id = s.user_id
left join public.subsystems sub on sub.id = s.subsystem_id
where p.account_type = 'member' and p.status = 'active'
  and (public.is_active_partner() or public.is_admin())
  and (
    (public.is_listable(s.user_id) and public.partner_can_see_team(s.team))
    or exists (
      select 1 from public.job_applications a
      join public.jobs j on j.id = a.job_id
      where a.student_id = s.user_id and j.company_id = public.partner_company_id()
    )
  );

-- ─────────────────────────────────────────────────────────────
-- Job posts can only target teams the company may see.
-- ─────────────────────────────────────────────────────────────
create function public.enforce_job_target_teams()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  if exists (select 1 from public.partner_company_teams t where t.company_id = new.company_id)
    and exists (
      select 1 from unnest(new.target_teams) as team
      where team not in (select t.team from public.partner_company_teams t where t.company_id = new.company_id)
    ) then
    raise exception 'Your company can only post to the teams it partners with' using errcode = 'check_violation';
  end if;
  return new;
end;
$$;
create trigger jobs_target_teams before insert or update of target_teams on public.jobs
  for each row execute function public.enforce_job_target_teams();

-- Admins set a company's teams and end date in one step. An empty list (or all three) means every team.
create function public.set_company_access(p_company uuid, p_teams text[], p_expires_at timestamptz)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  v_teams text[] := array(select distinct t from unnest(coalesce(p_teams, '{}')) t);
begin
  if not public.is_admin() then
    raise exception 'Only admins can change a Partner''s access' using errcode = '42501';
  end if;
  if not exists (select 1 from public.partner_companies where id = p_company) then
    raise exception 'Company not found' using errcode = 'P0002';
  end if;
  if exists (select 1 from unnest(v_teams) t where t not in (select slug from public.teams)) then
    raise exception 'Unknown team' using errcode = '22023';
  end if;

  delete from public.partner_company_teams where company_id = p_company;
  if cardinality(v_teams) between 1 and (select count(*) - 1 from public.teams) then
    insert into public.partner_company_teams (company_id, team) select p_company, t from unnest(v_teams) t;
  end if;
  update public.partner_companies set access_expires_at = p_expires_at where id = p_company;
end;
$$;

revoke execute on function public.set_company_access(uuid, text[], timestamptz) from public, anon;
grant execute on function public.set_company_access(uuid, text[], timestamptz) to authenticated;
