-- Phase 2: duplicate invoice block and server-calculated item figures. Run after history.sql; safe to run again.
create or replace function public.block_duplicate_invoice() returns trigger
language plpgsql security definer set search_path=public as $$
declare k text := lower(regexp_replace(coalesce(new.invoice_number,''),'\s','','g'));
begin
  if new.type<>'expense' or new.deleted_at is not null or new.vendor_id is null or k='' then return new; end if;
  -- An entry that already has this vendor and invoice may be re-sent or edited.
  if exists(select 1 from transactions t where t.user_id=new.user_id and t.uid=new.uid and t.deleted_at is null
    and t.vendor_id=new.vendor_id and lower(regexp_replace(coalesce(t.invoice_number,''),'\s','','g'))=k) then return new; end if;
  perform pg_advisory_xact_lock(hashtext(new.vendor_id::text||k));
  if exists(select 1 from transactions t where (t.user_id,t.uid) is distinct from (new.user_id,new.uid)
      and t.type='expense' and t.deleted_at is null and t.vendor_id=new.vendor_id
      and lower(regexp_replace(coalesce(t.invoice_number,''),'\s','','g'))=k)
    or exists(select 1 from change_requests c where (c.user_id,c.uid) is distinct from (new.user_id,new.uid)
      and c.status in('pending','needs_changes') and c.new_row->>'vendor_id'=new.vendor_id::text
      and lower(regexp_replace(coalesce(c.new_row->>'invoice_number',''),'\s','','g'))=k)
  then raise exception 'Invoice % from this vendor is already entered', new.invoice_number; end if;
  return new;
end $$;
drop trigger if exists a_block_duplicate_invoice on public.transactions;
create trigger a_block_duplicate_invoice before insert or update on public.transactions
  for each row execute function public.block_duplicate_invoice();

create or replace function public.compute_line_items() returns trigger
language plpgsql security definer set search_path=public as $$
begin
  if jsonb_array_length(new.line_items)=0 then return new; end if;
  -- Unchanged lines keep the figures saved at the time.
  if exists(select 1 from transactions t where t.user_id=new.user_id and t.uid=new.uid and t.line_items=new.line_items) then return new; end if;
  select jsonb_agg(case when i.id is null then l else l || jsonb_build_object(
      'name',i.name,'uom',u.name,'packSize',i.pack_size,'factor',u.factor,'baseUom',coalesce(b.name,u.name),
      'total',round((l->>'qty')::numeric*(l->>'price')::numeric,2),
      'baseQty',round((l->>'qty')::numeric*i.pack_size*u.factor,6)) end order by n)
    into new.line_items
  from jsonb_array_elements(new.line_items) with ordinality x(l,n)
  left join items i on i.id=(l->>'itemId')::uuid
  left join uoms u on u.id=i.uom_id
  left join uoms b on b.id=u.base_id;
  return new;
end $$;
drop trigger if exists a_compute_line_items on public.transactions;
create trigger a_compute_line_items before insert or update on public.transactions
  for each row execute function public.compute_line_items();
