-- Run ONCE in the SQL Editor of the NEW Cash Desk project (never the Petty Cash one).
create table public.cashdesk_admins (user_id uuid primary key references auth.users on delete cascade);
create table public.cashdesk_edits (
  key text primary key, value jsonb,
  updated_by uuid default auth.uid(), updated_at timestamptz not null default now());
create table public.cashdesk_edit_log (
  id bigint generated always as identity primary key,
  action text, key text, old_value jsonb, new_value jsonb,
  changed_by uuid, changed_at timestamptz not null default now());

create function public.is_cashdesk_admin() returns boolean
language sql stable security definer set search_path = '' as
$$ select exists (select 1 from public.cashdesk_admins where user_id = auth.uid()) $$;

create function public.log_cashdesk_edit() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op <> 'DELETE' then new.updated_by := auth.uid(); new.updated_at := now(); end if;
  insert into public.cashdesk_edit_log (action, key, old_value, new_value, changed_by)
  values (tg_op, case when tg_op = 'DELETE' then old.key else new.key end,
          case when tg_op <> 'INSERT' then old.value end,
          case when tg_op <> 'DELETE' then new.value end, auth.uid());
  if tg_op = 'DELETE' then return old; end if;
  return new;
end $$;
create trigger cashdesk_edit_audit before insert or update or delete on public.cashdesk_edits
  for each row execute function public.log_cashdesk_edit();

alter table public.cashdesk_admins enable row level security;
alter table public.cashdesk_edits enable row level security;
alter table public.cashdesk_edit_log enable row level security;
create policy own_row on public.cashdesk_admins for select to authenticated using (user_id = auth.uid());
create policy admin_edits on public.cashdesk_edits for all to authenticated
  using (public.is_cashdesk_admin()) with check (public.is_cashdesk_admin());
create policy admin_log on public.cashdesk_edit_log for select to authenticated using (public.is_cashdesk_admin());
grant select on public.cashdesk_admins, public.cashdesk_edit_log to authenticated;
grant select, insert, update, delete on public.cashdesk_edits to authenticated;

insert into storage.buckets (id, name, public) values ('cashdesk', 'cashdesk', false);
create policy cashdesk_read on storage.objects for select to authenticated
  using (bucket_id = 'cashdesk' and public.is_cashdesk_admin());
