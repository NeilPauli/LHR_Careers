-- Quotes from real Partner recruiters for the landing page. The page's testimonials section only
-- renders when at least one is visible, so nothing is ever invented to fill it.

create table public.landing_testimonials (
  id uuid primary key default gen_random_uuid(),
  quote text not null check (char_length(quote) between 1 and 400),
  name text not null check (char_length(name) between 1 and 80),
  role text check (char_length(role) <= 80),
  company text check (char_length(company) <= 80),
  visible boolean not null default false,
  sort int not null default 0,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger landing_testimonials_touch before update on public.landing_testimonials
  for each row execute function public.touch_updated_at();

alter table public.landing_testimonials enable row level security;

create policy "visible testimonials are public" on public.landing_testimonials
  for select to anon, authenticated using (visible or public.is_admin());
create policy "admins add testimonials" on public.landing_testimonials
  for insert to authenticated with check (public.is_admin());
create policy "admins edit testimonials" on public.landing_testimonials
  for update to authenticated using (public.is_admin()) with check (public.is_admin());
create policy "admins remove testimonials" on public.landing_testimonials
  for delete to authenticated using (public.is_admin());

grant select on public.landing_testimonials to anon, authenticated;
grant insert, update, delete on public.landing_testimonials to authenticated;
