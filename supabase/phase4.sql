-- Phase 4: vendor prices, price-jump flag, TRN rules, vendor contacts. Run after phase3c.sql; safe to run again.
alter table public.vendors alter column vendor_trn drop not null;
alter table public.vendors add column if not exists not_vat boolean not null default false;
alter table public.vendors add column if not exists contact_name text;
alter table public.vendors add column if not exists phone text;
alter table public.vendors add column if not exists address text;
alter table public.wofl_rules add column if not exists price_jump_pct numeric not null default 10 check(price_jump_pct>0);

-- Only a new or changed TRN is checked, so older vendors can still be edited.
create or replace function public.check_vendor_trn() returns trigger language plpgsql as $$
declare v text := regexp_replace(coalesce(new.vendor_trn,''),'\s','','g');
begin
  if new.not_vat then new.vendor_trn := null; return new; end if;
  if tg_op='UPDATE' and new.vendor_trn is not distinct from old.vendor_trn and new.not_vat=old.not_vat then return new; end if;
  if v !~ '^[0-9]{15}$' then raise exception 'The TRN must be 15 digits, or mark the vendor as not VAT registered'; end if;
  new.vendor_trn := v; return new;
end $$;
drop trigger if exists check_vendor_trn on public.vendors;
create trigger check_vendor_trn before insert or update on public.vendors for each row execute function public.check_vendor_trn();

create or replace function public.check_vendor_vat() returns trigger language plpgsql security definer set search_path=public as $$
begin
  if new.type<>'expense' or new.deleted_at is not null or coalesce(new.vat_amount,0)=0 then return new; end if;
  if exists(select 1 from transactions t where t.user_id=new.user_id and t.uid=new.uid
    and t.vendor_id is not distinct from new.vendor_id and t.vat_amount is not distinct from new.vat_amount) then return new; end if;
  if exists(select 1 from vendors v where v.id=new.vendor_id and v.not_vat)
  then raise exception 'This vendor is not VAT registered, so VAT must be empty'; end if;
  return new;
end $$;
drop trigger if exists c_check_vendor_vat on public.transactions;
create trigger c_check_vendor_vat before insert or update on public.transactions for each row execute function public.check_vendor_vat();

-- A missing TRN must still be compared (null would otherwise let any TRN through).
do $$ declare src text := pg_get_functiondef('public.validate_transaction_vendor()'::regprocedure); begin
  if position('btrim(registered.vendor_trn)' in src)>0 then
    execute replace(src,'btrim(registered.vendor_trn)','btrim(coalesce(registered.vendor_trn, ''''))');
  end if;
end $$;

-- Latest price per base unit for each vendor and item, from approved entries.
create or replace function public.last_vendor_prices(p_skip_user uuid default null, p_skip_uid uuid default null)
returns table(vendor_id uuid, item_id uuid, unit_price numeric) language sql stable security definer set search_path=public as $$
  select distinct on (t.vendor_id, l->>'itemId') t.vendor_id, (l->>'itemId')::uuid,
    (l->>'price')::numeric*(l->>'qty')::numeric/(l->>'baseQty')::numeric
  from transactions t, jsonb_array_elements(t.line_items) l
  where (public.is_approved() or pg_trigger_depth()>0) and t.type='expense' and t.deleted_at is null and t.vendor_id is not null
    and (l->>'baseQty')::numeric>0 and (t.user_id,t.uid) is distinct from (p_skip_user,p_skip_uid)
  order by t.vendor_id, l->>'itemId', t.txn_date desc, t.created_at desc
$$;
revoke all on function public.last_vendor_prices(uuid,uuid) from public, anon;
grant execute on function public.last_vendor_prices(uuid,uuid) to authenticated;

create or replace function public.flag_price() returns trigger language plpgsql security definer set search_path=public as $$
declare pct numeric;
begin
  if new.type<>'expense' or jsonb_array_length(new.line_items)=0 then return new; end if;
  if exists(select 1 from transactions t where t.user_id=new.user_id and t.uid=new.uid and t.line_items=new.line_items) then return new; end if;
  select price_jump_pct into pct from wofl_rules where id=1;
  select jsonb_agg((x.l - 'lastPrice' - 'priceRise') || case when i.item_type='goods' and p.unit_price>0 and u.now > p.unit_price*(1+pct/100)
      then jsonb_build_object('lastPrice', round(p.unit_price*(x.l->>'baseQty')::numeric/(x.l->>'qty')::numeric,2),
        'priceRise', round((u.now/p.unit_price-1)*100,1)) else '{}'::jsonb end order by x.n)
    into new.line_items
  from jsonb_array_elements(new.line_items) with ordinality x(l,n)
  left join items i on i.id=(x.l->>'itemId')::uuid
  cross join lateral (select (x.l->>'price')::numeric*(x.l->>'qty')::numeric/nullif((x.l->>'baseQty')::numeric,0) as now) u
  left join last_vendor_prices(new.user_id,new.uid) p on p.vendor_id=new.vendor_id and p.item_id=i.id;
  return new;
end $$;
drop trigger if exists b_flag_price on public.transactions;
create trigger b_flag_price before insert or update on public.transactions for each row execute function public.flag_price();

-- Vendor requests: an empty TRN means "not VAT registered".
alter table public.vendor_requests drop constraint if exists vendor_requests_requested_trn_check;
drop index if exists public.vendor_requests_pending_trn_unique;
create unique index vendor_requests_pending_trn_unique on public.vendor_requests
  (upper(regexp_replace(btrim(requested_trn), '\s+', '', 'g'))) where status='pending' and requested_trn<>'';

create or replace function public.submit_vendor_request(p_name text, p_vendor_trn text)
returns bigint language plpgsql security definer set search_path=public, pg_temp as $$
declare
  normalized_name text;
  normalized_trn text;
  request_id bigint;
begin
  if auth.uid() is null or not public.is_approved() or public.is_admin() then
    raise exception 'An approved staff account is required to request a vendor';
  end if;

  normalized_name := btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g'));
  normalized_trn := btrim(coalesce(p_vendor_trn, ''));
  if length(normalized_name) not between 1 and 160 then
    raise exception 'Vendor name must be between 1 and 160 characters';
  end if;
  if normalized_trn<>'' and regexp_replace(normalized_trn,'\s+','','g') !~ '^[0-9]{15}$' then
    raise exception 'The TRN must be 15 digits';
  end if;

  if exists (
    select 1 from public.vendors v
    where lower(regexp_replace(btrim(v.name), '\s+', ' ', 'g')) = lower(normalized_name)
       or upper(regexp_replace(btrim(v.vendor_trn), '\s+', '', 'g'))
          = upper(regexp_replace(normalized_trn, '\s+', '', 'g'))
  ) then
    raise exception 'A vendor with that name or TRN already exists';
  end if;

  insert into public.vendor_requests (user_id, requested_name, requested_trn)
  values (auth.uid(), normalized_name, normalized_trn)
  returning id into request_id;
  return request_id;
exception
  when unique_violation then
    raise exception 'A request for that vendor name or TRN is already awaiting review';
end $$;

create or replace function public.decide_vendor_request(
  p_request_id bigint,
  p_action text,
  p_name text default null,
  p_vendor_trn text default null,
  p_reason text default null
)
returns uuid language plpgsql security definer set search_path=public, pg_temp as $$
declare
  request public.vendor_requests;
  final_name text;
  final_trn text;
  created_vendor_id uuid;
begin
  if not public.is_admin() then raise exception 'admin only'; end if;
  if p_action is null or p_action not in ('approve', 'approve_modified', 'reject') then
    raise exception 'invalid vendor request decision';
  end if;
  if p_action = 'reject' and nullif(btrim(p_reason), '') is null then
    raise exception 'a reason is required when rejecting a vendor';
  end if;

  select * into request
  from public.vendor_requests
  where id = p_request_id and status = 'pending'
  for update;
  if not found then raise exception 'vendor request not found or already decided'; end if;

  if p_action = 'reject' then
    update public.vendor_requests
    set status = 'rejected', decision_action = p_action, decision_reason = btrim(p_reason),
        decided_at = now(), decided_by = auth.uid()
    where id = p_request_id;
    return null;
  end if;

  final_name := case when p_action = 'approve' then request.requested_name
    else btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g')) end;
  final_trn := case when p_action = 'approve' then request.requested_trn
    else btrim(coalesce(p_vendor_trn, '')) end;
  if length(final_name) not between 1 and 160 then
    raise exception 'Vendor name must be between 1 and 160 characters';
  end if;
  

  begin
    insert into public.vendors (name, vendor_trn, not_vat)
    values (final_name, nullif(final_trn,''), final_trn='')
    returning id into created_vendor_id;
  exception
    when unique_violation then
      raise exception 'A vendor with that name or TRN already exists; modify the proposal or reject it';
  end;

  update public.vendor_requests
  set status = 'approved', decision_action = p_action,
      approved_vendor_id = created_vendor_id, approved_name = final_name, approved_trn = final_trn,
      decided_at = now(), decided_by = auth.uid()
  where id = p_request_id;
  return created_vendor_id;
end $$;
