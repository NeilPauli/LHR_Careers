-- Students give their graduation month, not a semester. The semester stays, filled in from the
-- month by a trigger, so the directory's graduation filter and sort keep working unchanged.

alter table public.students
  add column grad_month int check (grad_month between 1 and 12);

-- Existing profiles get the usual commencement month for their semester.
update public.students
  set grad_month = case grad_semester when 'spring' then 5 when 'summer' then 8 when 'fall' then 12 end
  where grad_semester is not null and grad_month is null;

create function public.students_semester_from_month()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.grad_month is not null then
    new.grad_semester := case
      when new.grad_month <= 5 then 'spring'::public.grad_semester
      when new.grad_month <= 8 then 'summer'::public.grad_semester
      else 'fall'::public.grad_semester
    end;
  end if;
  return new;
end;
$$;
create trigger students_semester_from_month before insert or update of grad_month, grad_semester on public.students
  for each row execute function public.students_semester_from_month();

-- The directory view gains the month (new columns go at the end of a view).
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
  (public.is_listable(s.user_id) and public.partner_can_see_team(s.team)) as listed,
  s.grad_month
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
