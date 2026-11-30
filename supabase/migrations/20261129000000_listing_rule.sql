-- A profile is listed in the Student directory once it has a resume, a major, a graduation date and
-- at least one piece of work Partners can look at: a 3D model (STEP or STL), a photo, or a video
-- (uploaded or linked). Before this, a resume alone was enough.

-- ─────────────────────────────────────────────────────────────
-- The showcase check. Security definer so the view and landing_stats can call it whoever asks;
-- it only answers yes or no.
-- ─────────────────────────────────────────────────────────────
create function public.has_showcase(p_student uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.student_files f
    where f.student_id = p_student
      and (
        f.kind <> 'file'
        or f.preview_path is not null
        or f.path ~* '\.(step|stp|stl|png|jpe?g|webp|gif|heic|heif)$'
      )
  );
$$;

revoke execute on function public.has_showcase(uuid) from public, anon;
grant execute on function public.has_showcase(uuid) to authenticated;

-- One place for the whole rule, so the view, the stats and the reminder query can't drift apart.
create function public.is_listable(p_student uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.students s
    where s.user_id = p_student
      and s.visible and s.resume_path is not null and s.major is not null and s.grad_year is not null
      and public.has_showcase(s.user_id)
  );
$$;

revoke execute on function public.is_listable(uuid) from public, anon;
grant execute on function public.is_listable(uuid) to authenticated;

-- ─────────────────────────────────────────────────────────────
-- The view, with the new rule in `listed` and the gate.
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
  public.is_listable(s.user_id) as listed
from public.students s
join public.profiles p on p.id = s.user_id
left join public.subsystems sub on sub.id = s.subsystem_id
where p.account_type = 'member' and p.status = 'active'
  and (public.is_active_partner() or public.is_admin())
  and (
    public.is_listable(s.user_id)
    or exists (
      select 1 from public.job_applications a
      join public.jobs j on j.id = a.job_id
      where a.student_id = s.user_id and j.company_id = public.partner_company_id()
    )
  );

-- ─────────────────────────────────────────────────────────────
-- Landing numbers count the same students.
-- ─────────────────────────────────────────────────────────────
create or replace function public.landing_stats()
returns jsonb
language sql stable security definer
set search_path = ''
as $$
  with listed as (
    select s.team from public.students s
    join public.profiles p on p.id = s.user_id
    where p.account_type = 'member' and p.status = 'active' and public.is_listable(s.user_id)
  )
  select jsonb_build_object(
    'students', (select count(*) from listed),
    'by_team', coalesce((select jsonb_object_agg(team, n) from (select team, count(*) as n from listed group by team) t), '{}'::jsonb),
    'jobs', (
      select count(*) from public.jobs
      where status = 'open' and (deadline is null or deadline >= (now() at time zone 'America/Chicago')::date)
    ),
    'partners', (select count(*) from public.partner_companies where active)
  );
$$;

-- ─────────────────────────────────────────────────────────────
-- Who the new rule takes out of the directory: visible students with a resume, major and
-- graduation date but nothing to show yet. Admins email them once before this ships
-- (Admin → Members → "Remind students without work").
-- ─────────────────────────────────────────────────────────────
create table public.showcase_reminders (
  student_id uuid primary key references public.students (user_id) on delete cascade,
  sent_at timestamptz not null default now()
);
alter table public.showcase_reminders enable row level security;
create policy "showcase reminders admin read" on public.showcase_reminders for select
  using (public.is_admin());
revoke all on public.showcase_reminders from anon;

-- The students the reminder goes to, for admins: listed under the old rule, missing work under the
-- new one, and not reminded yet.
create function public.students_missing_showcase()
returns table (user_id uuid, email text, full_name text, team text, reminded_at timestamptz)
language sql stable security definer
set search_path = ''
as $$
  select s.user_id, p.email, p.full_name, s.team, r.sent_at
  from public.students s
  join public.profiles p on p.id = s.user_id
  left join public.showcase_reminders r on r.student_id = s.user_id
  where public.is_admin()
    and p.account_type = 'member' and p.status = 'active'
    and s.visible and s.resume_path is not null and s.major is not null and s.grad_year is not null
    and not public.has_showcase(s.user_id)
  order by p.full_name nulls last, p.email;
$$;

revoke execute on function public.students_missing_showcase() from public, anon;
grant execute on function public.students_missing_showcase() to authenticated;
