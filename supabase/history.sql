-- Phase 1: change history for master data. Run once after items.sql; safe to run again.
create table if not exists public.master_history(
  id bigint generated always as identity primary key,
  table_name text not null, record_id text not null,
  action text not null check(action in('baseline','insert','update','delete')),
  actor_user_id uuid, old_row jsonb, new_row jsonb,
  recorded_at timestamptz not null default now());
create index if not exists master_history_record on public.master_history(table_name,record_id,recorded_at);
alter table public.master_history enable row level security;
revoke all on public.master_history from anon, authenticated;
grant select on public.master_history to authenticated;
drop policy if exists admin_read on public.master_history;
create policy admin_read on public.master_history for select to authenticated using(public.is_admin());

create or replace function public.log_master_change() returns trigger
language plpgsql security definer set search_path=public as $$
declare o jsonb; n jsonb; r jsonb; noise text[] := array['updated_at','last_synced_at'];
begin
  if tg_op<>'INSERT' then o := to_jsonb(old); end if;
  if tg_op<>'DELETE' then n := to_jsonb(new); end if;
  if tg_op='UPDATE' and (o - noise) = (n - noise) then return null; end if;
  r := coalesce(n,o);
  insert into master_history(table_name,record_id,action,actor_user_id,old_row,new_row)
  values(tg_table_name, coalesce(r->>'id',r->>'user_id'), lower(tg_op), auth.uid(), o, n);
  return null;
end $$;

create or replace function public.history_is_permanent() returns trigger
language plpgsql as $$ begin raise exception 'Change history cannot be edited or deleted'; end $$;
drop trigger if exists history_is_permanent on public.master_history;
create trigger history_is_permanent before update or delete on public.master_history
  for each row execute function public.history_is_permanent();

do $$ declare t text; begin
  foreach t in array array['vendors','items','uoms','company','profiles'] loop
    execute format('drop trigger if exists log_master_change on public.%I', t);
    execute format('create trigger log_master_change after insert or update or delete on public.%I for each row execute function public.log_master_change()', t);
    -- Starting snapshot of records that existed before history began.
    execute format($q$insert into public.master_history(table_name,record_id,action,new_row)
      select %L, coalesce(to_jsonb(x)->>'id', to_jsonb(x)->>'user_id'), 'baseline', to_jsonb(x) from public.%I x
      where not exists(select 1 from public.master_history h where h.table_name=%L
        and h.record_id=coalesce(to_jsonb(x)->>'id', to_jsonb(x)->>'user_id'))$q$, t, t, t);
  end loop;
end $$;
