-- Phase 3a: items carry category and subcategory. Run after controls.sql; safe to run again.
alter table public.items add column if not exists category text;
alter table public.items add column if not exists subcategory text;
alter table public.items add column if not exists active boolean not null default true;

update public.items i set category=m.c, subcategory=m.s from (values
 ('Visa fee','PRO','Visa Processing Fees'),('Visa typing','PRO','Medical Test / Typing Fees'),
 ('Labour contract typing','PRO','Medical Test / Typing Fees'),('Medical test','PRO','Medical Test / Typing Fees'),
 ('Labour card / work permit renewal','PRO','Labour Card / Work Permit Renewal'),
 ('Emirates ID application','PRO','Emirates ID Processing'),('Trade licence renewal','PRO','Trade License Renewal'),
 ('Document attestation','PRO','Document Attestation / Notary'),('Notary fee','PRO','Document Attestation / Notary'),
 ('Other government fee','PRO','Other Government Fee'),('Salik recharge','Drivers','Salik / Toll Charges'),
 ('Parking fee','Drivers','Parking Fees'),('Vehicle repair service','Drivers','Vehicle Maintenance & Repairs'),
 ('Repair and maintenance labour','General Expenses','Repair & Maintenance'),('Courier charge','General Expenses','Courier & Postage')
) m(n,c,s) where i.name=m.n and i.category is null;

create or replace function public.item_needs_category() returns trigger language plpgsql as $$ begin
  if new.status='approved' and old.status<>'approved' and (new.category is null or new.subcategory is null)
  then raise exception 'Choose a category and subcategory before approving'; end if; return new; end $$;
drop trigger if exists item_needs_category on public.items;
create trigger item_needs_category before update on public.items for each row execute function public.item_needs_category();

create or replace function public.compute_line_items() returns trigger
language plpgsql security definer set search_path=public as $$
begin
  if jsonb_array_length(new.line_items)=0 then return new; end if;
  if exists(select 1 from transactions t where t.user_id=new.user_id and t.uid=new.uid and t.line_items=new.line_items) then return new; end if;
  -- An inactive item cannot be added, but lines already saved may still be corrected.
  if exists(select 1 from jsonb_array_elements(new.line_items) l join items i on i.id=(l->>'itemId')::uuid and not i.active
    where not exists(select 1 from transactions t, jsonb_array_elements(t.line_items) o
      where t.user_id=new.user_id and t.uid=new.uid and o->>'itemId'=l->>'itemId'))
  then raise exception 'This item is inactive'; end if;
  select jsonb_agg(case when i.id is null then l else l || jsonb_build_object(
      'name',i.name,'uom',u.name,'packSize',i.pack_size,'factor',u.factor,'baseUom',coalesce(b.name,u.name),
      'category',i.category,'subcategory',i.subcategory,
      'total',round((l->>'qty')::numeric*(l->>'price')::numeric,2),
      'baseQty',round((l->>'qty')::numeric*i.pack_size*u.factor,6)) end order by n)
    into new.line_items
  from jsonb_array_elements(new.line_items) with ordinality x(l,n)
  left join items i on i.id=(l->>'itemId')::uuid
  left join uoms u on u.id=i.uom_id
  left join uoms b on b.id=u.base_id;
  return new;
end $$;
