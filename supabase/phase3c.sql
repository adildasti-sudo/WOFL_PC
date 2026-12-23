-- Phase 3c: goods/service, proposed item edits, category merge. Run after phase3b.sql; safe to run again.
do $$ begin
  if not exists(select 1 from information_schema.columns where table_schema='public' and table_name='items' and column_name='item_type') then
    alter table public.items add column item_type text not null default 'goods' check(item_type in('goods','service'));
    update public.items set item_type='service' where pack_size=1 and name in('Visa fee','Visa typing','Labour contract typing','Medical test',
      'Labour card / work permit renewal','Emirates ID application','Trade licence renewal','Document attestation','Notary fee','Other government fee',
      'Salik recharge','Parking fee','Vehicle repair service','Repair and maintenance labour','Courier charge');
  end if;
end $$;
alter table public.items drop constraint if exists service_packing;
alter table public.items add constraint service_packing check(item_type<>'service' or pack_size=1);
alter table public.item_requests add column if not exists proposed jsonb;

create or replace function public.apply_item_request() returns trigger language plpgsql security definer set search_path=public as $$
declare p jsonb := coalesce(new.proposed,'{}');
begin
  if new.status<>'approved' or old.status='approved' then return new; end if;
  if new.kind='inactive' then update items set active=false where id=new.item_id;
  else update items set name=coalesce(p->>'name',name), uom_id=coalesce((p->>'uom_id')::uuid,uom_id),
    pack_size=coalesce((p->>'pack_size')::numeric,pack_size), price=coalesce((p->>'price')::numeric,price),
    category=coalesce(p->>'category',category), subcategory=coalesce(p->>'subcategory',subcategory) where id=new.item_id;
  end if;
  return new;
end $$;

-- Moves items, users and the monthly limit in one step. The old category stays, inactive.
create or replace function public.merge_categories(p_from text, p_into text) returns void language plpgsql security definer set search_path=public as $$
declare c jsonb; f jsonb; i jsonb; l jsonb; subs jsonb;
begin
  if not public.is_admin() then raise exception 'admin only'; end if;
  select categories, policies->'category_monthly_limits' into c,l from company where id=1 for update;
  select x into f from jsonb_array_elements(c) x where x->>'name'=p_from;
  select x into i from jsonb_array_elements(c) x where x->>'name'=p_into and not coalesce((x->>'inactive')::boolean,false);
  if f is null or i is null or p_from=p_into then raise exception 'Choose two different categories'; end if;
  select coalesce(jsonb_agg(s),'[]') into subs from (select distinct s from jsonb_array_elements_text(
    coalesce(i->'subcategories','[]')||coalesce(f->'subcategories','[]')) s) d;
  update company set updated_at=now(), categories=(select jsonb_agg(case
      when x->>'name'=p_into then x||jsonb_build_object('subcategories',subs)
      when x->>'name'=p_from then x||'{"inactive":true}' else x end order by n)
    from jsonb_array_elements(c) with ordinality y(x,n)) where id=1;
  if l ? p_from then
    if not l ? p_into then l := l||jsonb_build_object(p_into,l->p_from); end if;
    update company set policies=jsonb_set(policies,'{category_monthly_limits}',l-p_from) where id=1;
  end if;
  update items set category=p_into where category=p_from;
  update user_categories set categories=array(select distinct unnest(array_replace(categories,p_from,p_into))) where p_from=any(categories);
end $$;
revoke all on function public.merge_categories(text,text) from public, anon;
grant execute on function public.merge_categories(text,text) to authenticated;
