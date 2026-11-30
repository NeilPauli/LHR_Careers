-- Booking time with students, without connecting anyone's calendar. A recruiter sets their hours in
-- the app (timezone, weekly windows, meeting length, buffer, a standing meeting link, time off) and
-- posts them as open times, for coffee chats or office hours: any active LHR member can book one.
-- A recruiter can also send one student a personal invitation to pick a time; it's an offer, not a
-- request, so an unused one just expires. Both get a calendar invite (.ics) by email;
-- every change sends an update with the same UID and a higher SEQUENCE, and a cancellation sends
-- METHOD:CANCEL. Calendar-side edits don't sync back, so each invite carries a link that cancels or
-- reschedules without signing in (an HMAC token the server checks).
--
-- Reads go through row-level security. Every change goes through the server: it checks who is asking
-- (the signed-in recruiter or student, or a valid link token) and then calls the functions below with
-- the secret key, so they're granted to service_role only.

create extension if not exists btree_gist with schema extensions;

-- ─────────────────────────────────────────────────────────────
-- A recruiter's hours
-- ─────────────────────────────────────────────────────────────
create table public.partner_calendar_settings (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  timezone text not null default 'America/Chicago' check (char_length(timezone) <= 64),
  slot_minutes int not null default 30 check (slot_minutes in (15, 20, 30, 45, 60, 90)),
  buffer_minutes int not null default 10 check (buffer_minutes between 0 and 60),
  min_notice_hours int not null default 12 check (min_notice_hours between 0 and 168),
  booking_window_days int not null default 21 check (booking_window_days between 1 and 60),
  meeting_url text check (meeting_url ~ '^https://' and char_length(meeting_url) <= 500),
  meeting_note text check (char_length(meeting_note) <= 300),
  -- What students see and book: "Coffee chat", "Office hours", "Resume review".
  meeting_title text not null default 'Coffee chat' check (char_length(btrim(meeting_title)) between 1 and 80),
  -- Off hides the recruiter's times from the student calendar; personal invitations still work.
  open_to_students boolean not null default true,
  updated_at timestamptz not null default now()
);
create trigger partner_calendar_settings_touch before update on public.partner_calendar_settings
  for each row execute function public.touch_updated_at();

-- An unknown zone name would break every slot; Postgres knows the IANA list.
create function public.check_calendar_timezone()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if not exists (select 1 from pg_catalog.pg_timezone_names where name = new.timezone) then
    raise exception 'Unknown timezone %', new.timezone using errcode = '22023';
  end if;
  return new;
end;
$$;
create trigger partner_calendar_settings_timezone before insert or update of timezone on public.partner_calendar_settings
  for each row execute function public.check_calendar_timezone();

-- Weekly windows, in the recruiter's timezone. 0 is Sunday, as extract(dow) counts.
create table public.partner_availability (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  weekday int not null check (weekday between 0 and 6),
  starts time not null,
  ends time not null,
  check (ends > starts)
);
create index partner_availability_user_idx on public.partner_availability (user_id, weekday);

create table public.partner_time_off (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  note text check (char_length(note) <= 120),
  check (ends_at > starts_at)
);
create index partner_time_off_user_idx on public.partner_time_off (user_id, ends_at);

-- ─────────────────────────────────────────────────────────────
-- Bookings: an invitation until the student picks a time, then a meeting.
-- ─────────────────────────────────────────────────────────────
create type public.booking_status as enum ('invited', 'confirmed', 'cancelled');

create table public.bookings (
  id uuid primary key default gen_random_uuid(),
  -- The calendar UID: the same for the booking's whole life, so updates replace the event.
  uid text not null unique default (gen_random_uuid()::text || '@careers.lhrsolar.org'),
  recruiter_id uuid not null references public.profiles (id) on delete cascade,
  company_id uuid not null references public.partner_companies (id) on delete cascade,
  student_id uuid not null references public.students (user_id) on delete cascade,
  job_id uuid references public.jobs (id) on delete set null,
  title text not null check (char_length(title) between 1 and 120),
  message text check (char_length(message) <= 1000),
  duration_minutes int not null check (duration_minutes between 15 and 90),
  status public.booking_status not null default 'invited',
  starts_at timestamptz,
  ends_at timestamptz,
  -- Bumped on every change after the first confirmation (reschedule, cancel), per RFC 5545.
  sequence int not null default 0,
  cancelled_by text check (cancelled_by in ('partner', 'student')),
  cancel_reason text check (char_length(cancel_reason) <= 300),
  expires_at timestamptz not null default now() + interval '21 days',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint confirmed_has_time check (status <> 'confirmed' or (starts_at is not null and ends_at > starts_at)),
  -- Nobody is double booked, however the requests race: one recruiter, one student, one time.
  constraint recruiter_not_double_booked exclude using gist (
    recruiter_id with =, tstzrange(starts_at, ends_at, '[)') with &&
  ) where (status = 'confirmed'),
  constraint student_not_double_booked exclude using gist (
    student_id with =, tstzrange(starts_at, ends_at, '[)') with &&
  ) where (status = 'confirmed')
);
create index bookings_recruiter_idx on public.bookings (recruiter_id, starts_at);
create index bookings_student_idx on public.bookings (student_id, starts_at);
-- One open invitation per recruiter and student.
create unique index bookings_one_open_invite on public.bookings (recruiter_id, student_id) where status = 'invited';
create trigger bookings_touch before update on public.bookings
  for each row execute function public.touch_updated_at();

-- ─────────────────────────────────────────────────────────────
-- Access rules
-- ─────────────────────────────────────────────────────────────
alter table public.partner_calendar_settings enable row level security;
alter table public.partner_availability enable row level security;
alter table public.partner_time_off enable row level security;
alter table public.bookings enable row level security;

create policy "calendar settings own" on public.partner_calendar_settings for all
  using (user_id = auth.uid() and public.is_active_partner())
  with check (user_id = auth.uid() and public.is_active_partner());
create policy "availability own" on public.partner_availability for all
  using (user_id = auth.uid() and public.is_active_partner())
  with check (user_id = auth.uid() and public.is_active_partner());
create policy "time off own" on public.partner_time_off for all
  using (user_id = auth.uid() and public.is_active_partner())
  with check (user_id = auth.uid() and public.is_active_partner());

create policy "bookings recruiter read" on public.bookings for select
  using (recruiter_id = auth.uid() and public.is_active_partner());
create policy "bookings student read" on public.bookings for select
  using (student_id = auth.uid() and public.is_active_member());
create policy "bookings admin read" on public.bookings for select
  using (public.is_admin());

revoke all on public.partner_calendar_settings, public.partner_availability, public.partner_time_off, public.bookings from anon;
-- Bookings change only through the functions below.
revoke insert, update, delete on public.bookings from authenticated;

-- ─────────────────────────────────────────────────────────────
-- Open slots with a recruiter for one student: the recruiter's weekly windows, from the minimum
-- notice to the end of the booking window, minus their time off, minus their meetings (with the
-- buffer either side), minus the student's meetings. p_skip is a booking being moved, whose own time
-- stays open so rescheduling can land back on it.
-- ─────────────────────────────────────────────────────────────
create function public.recruiter_slots(p_recruiter uuid, p_student uuid, p_minutes int, p_skip uuid default null)
returns setof timestamptz
language sql stable security definer
set search_path = ''
as $$
  with c as (
    select * from public.partner_calendar_settings where user_id = p_recruiter
  ),
  days as (
    select c.*, d::date as day
    from c, generate_series(
      (now() at time zone c.timezone)::date,
      (now() at time zone c.timezone)::date + c.booking_window_days,
      interval '1 day'
    ) d
  ),
  slots as (
    select days.*, (local at time zone days.timezone) as slot
    from days
    join public.partner_availability a on a.user_id = days.user_id and a.weekday = extract(dow from days.day)
    cross join lateral generate_series(
      days.day + a.starts,
      days.day + a.ends - make_interval(mins => p_minutes),
      make_interval(mins => days.slot_minutes)
    ) local
  )
  -- Distinct: two overlapping windows on one day would otherwise offer the same time twice.
  select distinct s.slot from slots s
  where s.slot >= now() + make_interval(hours => s.min_notice_hours)
    and not exists (
      select 1 from public.partner_time_off t
      where t.user_id = p_recruiter
        and tstzrange(t.starts_at, t.ends_at) && tstzrange(s.slot, s.slot + make_interval(mins => p_minutes))
    )
    and not exists (
      select 1 from public.bookings o
      where o.recruiter_id = p_recruiter and o.status = 'confirmed' and o.id is distinct from p_skip
        and tstzrange(o.starts_at - make_interval(mins => s.buffer_minutes), o.ends_at + make_interval(mins => s.buffer_minutes))
          && tstzrange(s.slot, s.slot + make_interval(mins => p_minutes))
    )
    and not exists (
      select 1 from public.bookings o
      where o.student_id = p_student and o.status = 'confirmed' and o.id is distinct from p_skip
        and tstzrange(o.starts_at, o.ends_at) && tstzrange(s.slot, s.slot + make_interval(mins => p_minutes))
    )
  order by s.slot;
$$;

-- Open slots for an existing booking (an invitation, or a meeting being moved).
create function public.booking_slots(p_booking uuid)
returns setof timestamptz
language sql stable security definer
set search_path = ''
as $$
  select s from public.bookings b
  cross join lateral public.recruiter_slots(b.recruiter_id, b.student_id, b.duration_minutes, b.id) s
  where b.id = p_booking and b.status in ('invited', 'confirmed');
$$;

-- A recruiter whose company is active and unexpired. Returns their company, or null.
create function public.active_recruiter_company(p_recruiter uuid)
returns uuid
language sql stable security definer
set search_path = ''
as $$
  select m.company_id
  from public.partner_members m
  join public.profiles p on p.id = m.user_id
  join public.partner_companies c on c.id = m.company_id
  where m.user_id = p_recruiter and p.account_type = 'partner' and p.status = 'active'
    and c.active and (c.access_expires_at is null or c.access_expires_at > now());
$$;

-- The recruiters a student can book with, and how soon.
create function public.open_time_recruiters(p_student uuid)
returns table (recruiter_id uuid, name text, company_name text, title text, minutes int, timezone text, meeting_note text, next_slot timestamptz, open_count int)
language sql stable security definer
set search_path = ''
as $$
  select c.user_id, coalesce(nullif(btrim(p.full_name), ''), p.email), pc.name, c.meeting_title, c.slot_minutes, c.timezone, c.meeting_note,
         x.next_slot, x.open_count
  from public.partner_calendar_settings c
  join public.profiles p on p.id = c.user_id
  join public.partner_companies pc on pc.id = public.active_recruiter_company(c.user_id)
  cross join lateral (
    select min(s) as next_slot, count(*)::int as open_count from public.recruiter_slots(c.user_id, p_student, c.slot_minutes) s
  ) x
  where c.open_to_students and exists (select 1 from public.partner_availability a where a.user_id = c.user_id)
  order by x.open_count = 0, pc.name, 2;
$$;

-- A student books one of a recruiter's open times directly. If the recruiter had already invited
-- them, that invitation becomes the meeting. Returns the booking.
create function public.book_open_time(p_recruiter uuid, p_student uuid, p_starts_at timestamptz)
returns uuid
language plpgsql security definer
set search_path = ''
as $$
declare
  v_company uuid := public.active_recruiter_company(p_recruiter);
  v_settings public.partner_calendar_settings;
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

-- A recruiter invites a student they can see. Returns the booking.
create function public.create_booking_invite(p_recruiter uuid, p_student uuid, p_title text, p_message text, p_job uuid)
returns uuid
language plpgsql security definer
set search_path = ''
as $$
declare
  v_company uuid;
  v_settings public.partner_calendar_settings;
  v_id uuid;
begin
  select m.company_id into v_company
  from public.partner_members m
  join public.profiles p on p.id = m.user_id
  join public.partner_companies c on c.id = m.company_id
  where m.user_id = p_recruiter and p.account_type = 'partner' and p.status = 'active'
    and c.active and (c.access_expires_at is null or c.access_expires_at > now());
  if v_company is null then
    raise exception 'Only active Partner recruiters can invite students' using errcode = '42501';
  end if;
  select * into v_settings from public.partner_calendar_settings where user_id = p_recruiter;
  if not found or not exists (select 1 from public.partner_availability where user_id = p_recruiter) then
    raise exception 'Set your hours on the Calendar page first' using errcode = '55000';
  end if;
  if p_job is not null and not exists (select 1 from public.jobs where id = p_job and company_id = v_company) then
    raise exception 'Job not found' using errcode = 'P0002';
  end if;
  -- An invitation the student let expire is closed here, so it doesn't block a fresh one.
  update public.bookings set status = 'cancelled', cancel_reason = 'The invitation expired'
    where recruiter_id = p_recruiter and student_id = p_student and status = 'invited' and expires_at < now();
  if exists (select 1 from public.bookings where recruiter_id = p_recruiter and student_id = p_student and status = 'invited') then
    raise exception 'You''ve already invited this student; they haven''t picked a time yet' using errcode = '23505';
  end if;

  insert into public.bookings (recruiter_id, company_id, student_id, job_id, title, message, duration_minutes, expires_at)
    values (p_recruiter, v_company, p_student, p_job, btrim(p_title), nullif(btrim(p_message), ''), v_settings.slot_minutes,
            now() + make_interval(days => greatest(v_settings.booking_window_days, 7)))
    returning id into v_id;
  return v_id;
end;
$$;

-- The student picks (or changes) the time. Returns the new sequence. The exclusion constraints are
-- the last word when two people take the same slot at once.
create function public.confirm_booking(p_booking uuid, p_starts_at timestamptz)
returns int
language plpgsql security definer
set search_path = ''
as $$
declare
  v_booking public.bookings;
begin
  select * into v_booking from public.bookings where id = p_booking for update;
  if not found then
    raise exception 'Booking not found' using errcode = 'P0002';
  end if;
  if v_booking.status = 'cancelled' then
    raise exception 'This meeting was cancelled' using errcode = '55000';
  end if;
  if v_booking.status = 'invited' and v_booking.expires_at < now() then
    raise exception 'This invitation has expired' using errcode = '55000';
  end if;
  if v_booking.status = 'confirmed' and v_booking.starts_at = p_starts_at then
    return v_booking.sequence;
  end if;
  -- A meeting that has started can't be moved; the link stays a record, not a way to rebook.
  if v_booking.status = 'confirmed' and v_booking.starts_at <= now() then
    raise exception 'This meeting has already happened' using errcode = '55000';
  end if;
  -- A Partner whose access ended or was paused can't take new times.
  if not exists (
    select 1 from public.partner_companies c
    join public.partner_members m on m.company_id = c.id and m.user_id = v_booking.recruiter_id
    join public.profiles p on p.id = m.user_id and p.status = 'active'
    where c.id = v_booking.company_id and c.active and (c.access_expires_at is null or c.access_expires_at > now())
  ) then
    raise exception 'This invitation is no longer open' using errcode = '55000';
  end if;
  if not exists (select 1 from public.booking_slots(p_booking) s where s = p_starts_at) then
    raise exception 'That time isn''t open any more' using errcode = '55000';
  end if;

  update public.bookings
    set status = 'confirmed',
        starts_at = p_starts_at,
        ends_at = p_starts_at + make_interval(mins => duration_minutes),
        sequence = case when v_booking.status = 'confirmed' then sequence + 1 else sequence end
    where id = p_booking
    returning sequence into v_booking.sequence;
  return v_booking.sequence;
end;
$$;

-- Either side cancels. An invitation the student never answered can be withdrawn the same way.
create function public.cancel_booking(p_booking uuid, p_by text, p_reason text default null)
returns int
language plpgsql security definer
set search_path = ''
as $$
declare
  v_booking public.bookings;
begin
  if p_by not in ('partner', 'student') then
    raise exception 'Unknown side' using errcode = '22023';
  end if;
  select * into v_booking from public.bookings where id = p_booking for update;
  if not found then
    raise exception 'Booking not found' using errcode = 'P0002';
  end if;
  if v_booking.status = 'cancelled' then
    return v_booking.sequence;
  end if;
  if v_booking.status = 'confirmed' and v_booking.starts_at <= now() then
    raise exception 'This meeting has already happened' using errcode = '55000';
  end if;
  update public.bookings
    set status = 'cancelled', cancelled_by = p_by, cancel_reason = nullif(btrim(p_reason), ''),
        sequence = case when v_booking.status = 'confirmed' then sequence + 1 else sequence end
    where id = p_booking
    returning sequence into v_booking.sequence;
  return v_booking.sequence;
end;
$$;

revoke execute on function public.recruiter_slots(uuid, uuid, int, uuid) from public, anon, authenticated;
revoke execute on function public.active_recruiter_company(uuid) from public, anon, authenticated;
revoke execute on function public.open_time_recruiters(uuid) from public, anon, authenticated;
revoke execute on function public.book_open_time(uuid, uuid, timestamptz) from public, anon, authenticated;
grant execute on function public.recruiter_slots(uuid, uuid, int, uuid) to service_role;
grant execute on function public.active_recruiter_company(uuid) to service_role;
grant execute on function public.open_time_recruiters(uuid) to service_role;
grant execute on function public.book_open_time(uuid, uuid, timestamptz) to service_role;
revoke execute on function public.booking_slots(uuid) from public, anon, authenticated;
revoke execute on function public.create_booking_invite(uuid, uuid, text, text, uuid) from public, anon, authenticated;
revoke execute on function public.confirm_booking(uuid, timestamptz) from public, anon, authenticated;
revoke execute on function public.cancel_booking(uuid, text, text) from public, anon, authenticated;
revoke execute on function public.check_calendar_timezone() from public, anon, authenticated;
grant execute on function public.booking_slots(uuid) to service_role;
grant execute on function public.create_booking_invite(uuid, uuid, text, text, uuid) to service_role;
grant execute on function public.confirm_booking(uuid, timestamptz) to service_role;
grant execute on function public.cancel_booking(uuid, text, text) to service_role;

-- Time off is entered as whole days in the recruiter's own timezone. Runs as the caller, so the
-- row-level security above still decides.
create function public.add_time_off(p_first date, p_last date, p_note text default null)
returns uuid
language plpgsql
set search_path = ''
as $$
declare
  v_tz text := coalesce((select timezone from public.partner_calendar_settings where user_id = auth.uid()), 'America/Chicago');
  v_id uuid;
begin
  if p_last < p_first then
    raise exception 'The last day comes before the first' using errcode = '22023';
  end if;
  insert into public.partner_time_off (user_id, starts_at, ends_at, note)
    values (auth.uid(), p_first::timestamp at time zone v_tz, (p_last + 1)::timestamp at time zone v_tz, nullif(btrim(p_note), ''))
    returning id into v_id;
  return v_id;
end;
$$;

revoke execute on function public.add_time_off(date, date, text) from public, anon;
grant execute on function public.add_time_off(date, date, text) to authenticated;
