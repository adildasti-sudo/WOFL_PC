-- Phase 3b: user categories, item change requests, optional "item required" rule. Run after phase3.sql; safe to run again.
create table if not exists public.user_categories(user_id uuid primary key, categories text[] not null default '{}');
create table if not exists public.item_requests(id uuid primary key default gen_random_uuid(),
  item_id uuid not null references public.items(id), kind text not null check(kind in('edit','inactive')),
  details text not null check(btrim(details)<>''), status text not null default 'pending' check(status in('pending','approved','rejected')),
  reason text, created_by uuid not null default auth.uid(), created_at timestamptz not null default now());
create table if not exists public.wofl_rules(id int primary key check(id=1), items_required boolean not null default false);
insert into public.wofl_rules(id) values(1) on conflict do nothing;
alter table public.items add column if not exists reason text;
alter table public.uoms add column if not exists reason text;
do $$ declare t text; begin foreach t in array array['user_categories','item_requests','wofl_rules'] loop
  execute format('alter table public.%I enable row level security',t);
  execute format('drop policy if exists admin_all on public.%I',t);
  execute format('create policy admin_all on public.%I for all to authenticated using(public.is_admin()) with check(public.is_admin())',t);
  execute format('grant select,insert,update on public.%I to authenticated',t);
end loop; end $$;
drop policy if exists own on public.user_categories;
create policy own on public.user_categories for select to authenticated using(user_id=auth.uid());
drop policy if exists own on public.item_requests;
create policy own on public.item_requests for select to authenticated using(created_by=auth.uid());
drop policy if exists ask on public.item_requests;
create policy ask on public.item_requests for insert to authenticated with check(public.is_approved() and created_by=auth.uid() and status='pending');
drop policy if exists read_all on public.wofl_rules;
create policy read_all on public.wofl_rules for select to authenticated using(public.is_approved());

create or replace function public.apply_item_request() returns trigger language plpgsql security definer set search_path=public as $$ begin
  if new.status='approved' and new.kind='inactive' then update items set active=false where id=new.item_id; end if; return new; end $$;
drop trigger if exists apply_item_request on public.item_requests;
create trigger apply_item_request after update on public.item_requests for each row execute function public.apply_item_request();

-- Triggers run by name: after a_compute_line_items (line categories) and before guard_transactions (approval queue).
create or replace function public.check_entry_rules() returns trigger language plpgsql security definer set search_path=public as $$
declare allowed text[];
begin
  if auth.uid() is null or public.is_admin() or new.type<>'expense' then return new; end if;
  if exists(select 1 from transactions t where t.user_id=new.user_id and t.uid=new.uid and t.line_items=new.line_items and t.category is not distinct from new.category) then return new; end if;
  if jsonb_array_length(new.line_items)=0 and (select items_required from wofl_rules where id=1)
     and not exists(select 1 from transactions t where t.user_id=new.user_id and t.uid=new.uid)
  then raise exception 'Add at least one item'; end if;
  select categories into allowed from user_categories where user_id=new.user_id;
  if coalesce(cardinality(allowed),0)>0 and (not coalesce(new.category=any(allowed),false)
     or exists(select 1 from jsonb_array_elements(new.line_items) l where not coalesce((l->>'category')=any(allowed),false)))
  then raise exception 'This category is not assigned to you'; end if;
  return new;
end $$;
drop trigger if exists check_entry_rules on public.transactions;
create trigger check_entry_rules before insert or update on public.transactions for each row execute function public.check_entry_rules();
do $$ declare t text; begin foreach t in array array['user_categories','wofl_rules','item_requests'] loop
  execute format('drop trigger if exists log_master_change on public.%I',t);
  execute format('create trigger log_master_change after insert or update or delete on public.%I for each row execute function public.log_master_change()',t);
end loop; end $$;
