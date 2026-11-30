-- Shortlists: a recruiter collects students into named lists their company shares, with a note on
-- each, and can send a list to a colleague (a hiring manager without an LHR Careers account) as a
-- private link. The link is tied to one email address at the sharer's own company domain, expires
-- after 30 days, can be revoked, and only ever shows students the company can still see. Opening a
-- resume or file from it is logged like any other Partner access, against the share.

create table public.shortlists (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.partner_companies (id) on delete cascade,
  created_by uuid references public.profiles (id) on delete set null,
  name text not null check (char_length(btrim(name)) between 1 and 80),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index shortlists_company_idx on public.shortlists (company_id, updated_at desc);
create trigger shortlists_touch before update on public.shortlists
  for each row execute function public.touch_updated_at();

create table public.shortlist_entries (
  shortlist_id uuid not null references public.shortlists (id) on delete cascade,
  student_id uuid not null references public.students (user_id) on delete cascade,
  note text check (char_length(note) <= 500),
  added_by uuid references public.profiles (id) on delete set null,
  added_at timestamptz not null default now(),
  primary key (shortlist_id, student_id)
);
create index shortlist_entries_student_idx on public.shortlist_entries (student_id);

create table public.shortlist_shares (
  id uuid primary key default gen_random_uuid(),
  shortlist_id uuid not null references public.shortlists (id) on delete cascade,
  email text not null check (email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  -- SHA-256 of the link's secret; the secret itself is only ever in the email.
  token_hash text not null,
  note text check (char_length(note) <= 500),
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '30 days',
  revoked_at timestamptz,
  last_viewed_at timestamptz,
  view_count int not null default 0
);
create index shortlist_shares_list_idx on public.shortlist_shares (shortlist_id, created_at desc);

alter table public.resume_access_log
  add column shortlist_share_id uuid references public.shortlist_shares (id) on delete set null;

-- ─────────────────────────────────────────────────────────────
-- Access rules: a company's recruiters share its lists.
-- ─────────────────────────────────────────────────────────────
alter table public.shortlists enable row level security;
alter table public.shortlist_entries enable row level security;
alter table public.shortlist_shares enable row level security;

create policy "shortlists company" on public.shortlists for all
  using (company_id = public.partner_company_id())
  with check (company_id = public.partner_company_id());

create policy "shortlist entries company" on public.shortlist_entries for all
  using (exists (select 1 from public.shortlists l where l.id = shortlist_id and l.company_id = public.partner_company_id()))
  with check (
    exists (select 1 from public.shortlists l where l.id = shortlist_id and l.company_id = public.partner_company_id())
    -- Only students the recruiter can see right now.
    and exists (select 1 from public.resume_book b where b.user_id = student_id)
  );

-- Shares are read and revoked by the company; they're created by the server, which hashes the secret.
create policy "shortlist shares company read" on public.shortlist_shares for select
  using (exists (select 1 from public.shortlists l where l.id = shortlist_id and l.company_id = public.partner_company_id()));

create policy "shortlists admin read" on public.shortlists for select using (public.is_admin());
create policy "shortlist entries admin read" on public.shortlist_entries for select using (public.is_admin());
create policy "shortlist shares admin read" on public.shortlist_shares for select using (public.is_admin());

revoke all on public.shortlists, public.shortlist_entries, public.shortlist_shares from anon;
revoke insert, update, delete on public.shortlist_shares from authenticated;

-- ─────────────────────────────────────────────────────────────
-- What a shared link may show: the same rule as the Student directory, for the sharing company
-- rather than the signed-in user. A student who hid their profile or dropped out of the directory
-- drops off every shared list too.
-- ─────────────────────────────────────────────────────────────
create function public.company_can_see_student(p_company uuid, p_student uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.partner_companies c, public.students s
    join public.profiles p on p.id = s.user_id
    where c.id = p_company and s.user_id = p_student
      and c.active and (c.access_expires_at is null or c.access_expires_at > now())
      and p.account_type = 'member' and p.status = 'active'
      and (
        (
          public.is_listable(s.user_id)
          and (
            not exists (select 1 from public.partner_company_teams t where t.company_id = c.id)
            or exists (select 1 from public.partner_company_teams t where t.company_id = c.id and t.team = s.team)
          )
        )
        or exists (
          select 1 from public.job_applications a
          join public.jobs j on j.id = a.job_id
          where a.student_id = s.user_id and j.company_id = c.id
        )
      )
  );
$$;

revoke execute on function public.company_can_see_student(uuid, uuid) from public, anon, authenticated;
grant execute on function public.company_can_see_student(uuid, uuid) to service_role;
