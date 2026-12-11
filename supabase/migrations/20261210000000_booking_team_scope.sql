-- Open times only checked that a recruiter's company was active. A company limited to some teams
-- (rows in partner_company_teams) still appeared on every student's Meetings page and could be
-- booked by the other teams. Same rule as the Student directory in 20261130000000_team_scope.sql:
--   No rows in partner_company_teams: the company sees every team.
--   Rows present: only a student on one of those teams. The team is students.team, which follows
--   profiles.team; a member who has not filled in a profile yet still has profiles.team.
-- A booking outside that scope fails like a recruiter who isn't taking times, so the app can say
-- so without naming the company's teams. Personal invitations are unchanged: a recruiter who can
-- already see a student may still invite them.

create or replace function public.open_time_recruiters(p_student uuid)
returns table (recruiter_id uuid, name text, company_name text, title text, minutes int, timezone text, meeting_note text, next_slot timestamptz, open_count int)
language sql stable security definer
set search_path = ''
as $$
  with student_team as (
    select coalesce(
      (select s.team from public.students s where s.user_id = p_student),
      (select pr.team from public.profiles pr where pr.id = p_student)
    ) as team
  )
  select c.user_id, coalesce(nullif(btrim(p.full_name), ''), p.email), pc.name, c.meeting_title, c.slot_minutes, c.timezone, c.meeting_note,
         x.next_slot, x.open_count
  from public.partner_calendar_settings c
  cross join student_team st
  join public.profiles p on p.id = c.user_id
  join public.partner_companies pc on pc.id = public.active_recruiter_company(c.user_id)
  cross join lateral (
    select min(s) as next_slot, count(*)::int as open_count from public.recruiter_slots(c.user_id, p_student, c.slot_minutes) s
  ) x
  where c.open_to_students
    and exists (select 1 from public.partner_availability a where a.user_id = c.user_id)
    and (
      not exists (select 1 from public.partner_company_teams t where t.company_id = pc.id)
      or exists (select 1 from public.partner_company_teams t where t.company_id = pc.id and t.team = st.team)
    )
  order by x.open_count = 0, pc.name, 2;
$$;

create or replace function public.book_open_time(p_recruiter uuid, p_student uuid, p_starts_at timestamptz)
returns uuid
language plpgsql security definer
set search_path = ''
as $$
declare
  v_company uuid := public.active_recruiter_company(p_recruiter);
  v_settings public.partner_calendar_settings;
  v_team text;
  v_id uuid;
begin
  select * into v_settings from public.partner_calendar_settings where user_id = p_recruiter;
  if v_company is null or not found or not v_settings.open_to_students then
    raise exception 'This recruiter isn''t taking bookings right now' using errcode = '55000';
  end if;
  if not exists (
    select 1 from public.students s join public.profiles p on p.id = s.user_id
    where s.user_id = p_student and p.account_type = 'member' and p.status = 'active'
  ) then
    raise exception 'Only active LHR members can book' using errcode = '42501';
  end if;
  select coalesce(
    (select s.team from public.students s where s.user_id = p_student),
    (select pr.team from public.profiles pr where pr.id = p_student)
  ) into v_team;
  -- Same shape as partner_can_see_team: no team rows means every team.
  if exists (select 1 from public.partner_company_teams t where t.company_id = v_company)
    and not exists (
      select 1 from public.partner_company_teams t
      where t.company_id = v_company and t.team = v_team
    ) then
    raise exception 'This recruiter isn''t taking bookings right now' using errcode = '55000';
  end if;
  if exists (
    select 1 from public.bookings
    where recruiter_id = p_recruiter and student_id = p_student and status = 'confirmed' and ends_at > now()
  ) then
    raise exception 'You already have a time with this recruiter' using errcode = '23505';
  end if;
  if not exists (select 1 from public.recruiter_slots(p_recruiter, p_student, v_settings.slot_minutes) s where s = p_starts_at) then
    raise exception 'That time isn''t open any more' using errcode = '55000';
  end if;

  select id into v_id from public.bookings
    where recruiter_id = p_recruiter and student_id = p_student and status = 'invited' and expires_at > now()
    for update;
  if v_id is not null then
    update public.bookings
      set status = 'confirmed', starts_at = p_starts_at, ends_at = p_starts_at + make_interval(mins => duration_minutes)
      where id = v_id;
    return v_id;
  end if;
  -- An invitation left to expire is closed, so the one-open-invitation rule stays tidy.
  update public.bookings set status = 'cancelled', cancel_reason = 'The invitation expired'
    where recruiter_id = p_recruiter and student_id = p_student and status = 'invited';
  insert into public.bookings (recruiter_id, company_id, student_id, title, duration_minutes, status, starts_at, ends_at, expires_at)
    values (p_recruiter, v_company, p_student, btrim(v_settings.meeting_title), v_settings.slot_minutes, 'confirmed',
            p_starts_at, p_starts_at + make_interval(mins => v_settings.slot_minutes), now())
    returning id into v_id;
  return v_id;
end;
$$;

revoke execute on function public.open_time_recruiters(uuid) from public, anon, authenticated;
revoke execute on function public.book_open_time(uuid, uuid, timestamptz) from public, anon, authenticated;
grant execute on function public.open_time_recruiters(uuid) to service_role;
grant execute on function public.book_open_time(uuid, uuid, timestamptz) to service_role;
