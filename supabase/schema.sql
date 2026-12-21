-- =============================================================================
-- WOFL Petty Cash — Supabase schema (run once in: Dashboard -> SQL Editor)
-- Safe to re-run: every statement is idempotent.
--
-- What this creates
--   * profiles        one row per login; "approved" and "is_admin" are set by you
--   * user_settings   each person's saved details + expense categories
--   * employees       each person's employee list
--   * transactions    every entry (photos are NOT stored here, only their paths)
--   * receipts bucket private file storage, capped at 512 KB per file
--   * admin helpers   storage meter, monthly usage view, keep-alive ping
--
-- Access rules (Row Level Security — enforced by the database, not the app)
--   * Signed-in AND approved users: read/write only their own rows and files
--   * Admins: read everything, correct anything, delete files when archiving
--   * Nobody can hard-delete an entry (entries are soft-deleted = audit trail)
-- =============================================================================

-- ---------- 1. Private settings (not reachable through the API) -------------
create table if not exists public.app_config (
  key   text primary key,
  value text not null
);
alter table public.app_config enable row level security;   -- no policies = no API access

-- CHANGE THIS CODE. Staff type it when creating their account; a correct code
-- approves them automatically. Anyone else stays "unapproved" until you approve.
insert into public.app_config (key, value) values ('invite_code', 'CHANGE-ME-1234')
on conflict (key) do nothing;

-- ---------- 2. Profiles ------------------------------------------------------
create table if not exists public.profiles (
  user_id    uuid primary key references auth.users(id) on delete cascade,
  email      text,
  approved   boolean not null default false,
  is_admin   boolean not null default false,
  created_at timestamptz not null default now()
);
alter table public.profiles enable row level security;

create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare code text;
begin
  select value into code from public.app_config where key = 'invite_code';
  insert into public.profiles (user_id, email, approved)
  values (
    new.id, new.email,
    coalesce(code is not null and code <> ''
             and lower(trim(new.raw_user_meta_data ->> 'invite_code')) = lower(trim(code)), false)
  )
  on conflict (user_id) do nothing;
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- Backfill for users created before this script ran
insert into public.profiles (user_id, email)
select id, email from auth.users on conflict (user_id) do nothing;

create or replace function public.is_approved() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select approved from public.profiles where user_id = auth.uid()), false)
$$;

create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select approved and is_admin from public.profiles where user_id = auth.uid()), false)
$$;

drop policy if exists profiles_select on public.profiles;
create policy profiles_select on public.profiles for select to authenticated
  using (user_id = auth.uid() or public.is_admin());
drop policy if exists profiles_admin_update on public.profiles;
create policy profiles_admin_update on public.profiles for update to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- ---------- 3. Data tables ---------------------------------------------------
create or replace function public.touch_updated_at() returns trigger
language plpgsql as $$ begin new.updated_at := clock_timestamp(); return new; end $$;

create table if not exists public.user_settings (
  user_id    uuid primary key references auth.users(id) on delete cascade,
  profile    jsonb,
  categories jsonb,
  updated_at timestamptz not null default clock_timestamp()
);

create table if not exists public.employees (
  user_id    uuid not null references auth.users(id) on delete cascade,
  uid        uuid not null,
  name       text not null,
  role       text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default clock_timestamp(),
  deleted_at timestamptz,
  primary key (user_id, uid)
);

create table if not exists public.transactions (
  user_id             uuid not null references auth.users(id) on delete cascade,
  uid                 uuid not null,
  type                text not null check (type in ('received', 'expense', 'transfer')),
  amount              numeric(14, 2) not null check (amount > 0),
  txn_date            date not null,
  notes               text not null default '',
  category            text,
  subcategory         text,
  employee_uid        uuid,
  employee_name       text,
  source              text,
  source_employee_uid uuid,
  source_employee_name text,
  recorded_by         text,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default clock_timestamp(),
  deleted_at          timestamptz,
  -- [{id,name,mime,size,path,archived?}] — paths into the "receipts" bucket
  attachments         jsonb not null default '[]'::jsonb,
  primary key (user_id, uid)
);
create index if not exists transactions_sync_idx on public.transactions (user_id, updated_at);
create index if not exists transactions_date_idx on public.transactions (txn_date);
create index if not exists employees_sync_idx    on public.employees (user_id, updated_at);

do $$ declare t text; begin
  foreach t in array array['user_settings', 'employees', 'transactions'] loop
    execute format('drop trigger if exists touch_%1$s on public.%1$s', t);
    execute format('create trigger touch_%1$s before insert or update on public.%1$s for each row execute function public.touch_updated_at()', t);
    execute format('alter table public.%1$s enable row level security', t);
  end loop;
end $$;

do $$ declare t text; begin
  foreach t in array array['user_settings', 'employees', 'transactions'] loop
    execute format('drop policy if exists %1$s_select on public.%1$s', t);
    execute format('create policy %1$s_select on public.%1$s for select to authenticated using ((user_id = auth.uid() and public.is_approved()) or public.is_admin())', t);
    execute format('drop policy if exists %1$s_insert on public.%1$s', t);
    execute format('create policy %1$s_insert on public.%1$s for insert to authenticated with check (user_id = auth.uid() and public.is_approved())', t);
    execute format('drop policy if exists %1$s_update on public.%1$s', t);
    execute format('create policy %1$s_update on public.%1$s for update to authenticated using ((user_id = auth.uid() and public.is_approved()) or public.is_admin()) with check ((user_id = auth.uid() and public.is_approved()) or public.is_admin())', t);
    execute format('drop policy if exists %1$s_admin_delete on public.%1$s', t);
    execute format('create policy %1$s_admin_delete on public.%1$s for delete to authenticated using (public.is_admin())', t);
  end loop;
end $$;

-- ---------- 4. Receipt photo storage ----------------------------------------
-- Hard cap per file: even a buggy or old app version cannot eat your quota.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('receipts', 'receipts', false, 524288, array['image/webp', 'image/jpeg', 'application/pdf'])
on conflict (id) do update
  set public = false, file_size_limit = 524288,
      allowed_mime_types = array['image/webp', 'image/jpeg', 'application/pdf'];

-- Files live at  <user id>/<entry id>/<photo id>.webp  so the first folder is the owner.
drop policy if exists receipts_insert on storage.objects;
create policy receipts_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'receipts' and (storage.foldername(name))[1] = auth.uid()::text and public.is_approved());

drop policy if exists receipts_select on storage.objects;
create policy receipts_select on storage.objects for select to authenticated
  using (bucket_id = 'receipts' and ((storage.foldername(name))[1] = auth.uid()::text or public.is_admin()));

drop policy if exists receipts_update on storage.objects;
create policy receipts_update on storage.objects for update to authenticated
  using (bucket_id = 'receipts' and (storage.foldername(name))[1] = auth.uid()::text and public.is_approved())
  with check (bucket_id = 'receipts' and (storage.foldername(name))[1] = auth.uid()::text and public.is_approved());

drop policy if exists receipts_delete on storage.objects;
create policy receipts_delete on storage.objects for delete to authenticated
  using (bucket_id = 'receipts' and ((storage.foldername(name))[1] = auth.uid()::text or public.is_admin()));

-- ---------- 5. Admin helpers -------------------------------------------------
-- Receipt storage used by month (RLS applies: admin sees all, staff see their own)
create or replace view public.receipt_usage with (security_invoker = true) as
select t.user_id,
       date_trunc('month', t.txn_date)::date as month,
       count(*)                                            as files,
       sum(coalesce((a ->> 'size')::bigint, 0))            as bytes
from public.transactions t
cross join lateral jsonb_array_elements(t.attachments) a
where t.deleted_at is null
  and a ? 'path'
  and coalesce((a ->> 'archived')::boolean, false) = false
group by 1, 2;

-- Real numbers behind the "free tier" meter
create or replace function public.admin_stats() returns jsonb
language plpgsql security definer set search_path = public, storage as $$
begin
  if not public.is_admin() then raise exception 'admin only'; end if;
  return jsonb_build_object(
    'storage_bytes', coalesce((select sum((metadata ->> 'size')::bigint) from storage.objects where bucket_id = 'receipts'), 0),
    'storage_files', (select count(*) from storage.objects where bucket_id = 'receipts'),
    'db_bytes',      pg_database_size(current_database()),
    'entries',       (select count(*) from public.transactions where deleted_at is null),
    'users',         (select count(*) from public.profiles where approved)
  );
end $$;
revoke all on function public.admin_stats() from public, anon;
grant execute on function public.admin_stats() to authenticated;

-- Keep-alive: free projects pause after 7 quiet days. Ping this from a free
-- scheduler (see SETUP-CLOUD.md) if the app might sit unused for a week.
create or replace function public.ping() returns timestamptz
language sql stable as $$ select now() $$;
grant execute on function public.ping() to anon, authenticated;

-- =============================================================================
-- AFTER the first account exists, make yourself admin (replace the email):
--   update public.profiles set approved = true, is_admin = true where email = 'you@example.com';
-- Approve everyone waiting:
--   update public.profiles set approved = true where approved = false;
-- =============================================================================
