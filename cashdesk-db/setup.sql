-- Run ONCE in the SQL Editor of the NEW Cash Desk project (never the Petty Cash one).
create table public.cashdesk_admins (user_id uuid primary key references auth.users on delete cascade);
create function public.is_cashdesk_admin() returns boolean
language sql stable security definer set search_path = '' as
$$ select exists (select 1 from public.cashdesk_admins where user_id = auth.uid()) $$;

alter table public.cashdesk_admins enable row level security;
create policy own_row on public.cashdesk_admins for select to authenticated using (user_id = auth.uid());
grant select on public.cashdesk_admins to authenticated;
