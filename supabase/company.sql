-- One company-wide team and category list. Admins write, approved users read.
create table if not exists public.company(
 id int primary key default 1 check(id=1), team jsonb not null default '[]',
 categories jsonb, updated_at timestamptz not null default now());
alter table public.company enable row level security;
grant select, insert, update on public.company to authenticated;
drop policy if exists company_read on public.company;
create policy company_read on public.company for select to authenticated using (public.is_approved());
drop policy if exists company_write on public.company;
create policy company_write on public.company for all to authenticated using (public.is_admin()) with check (public.is_admin());
