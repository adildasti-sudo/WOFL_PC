-- Step 1 items. Run once, after audit_fixes.sql.
create table if not exists public.uoms(id uuid primary key default gen_random_uuid(), name text not null check(btrim(name)<>''),
 status text not null default 'pending' check(status in('pending','approved','rejected')), created_by uuid default auth.uid());
create unique index if not exists uoms_name on public.uoms(lower(btrim(name))) where status<>'rejected';
create table if not exists public.items(id uuid primary key default gen_random_uuid(), name text not null check(btrim(name)<>''),
 uom_id uuid not null references public.uoms(id), pack_size numeric(12,3) not null check(pack_size>0),
 price numeric(14,2) not null check(price>=0),
 status text not null default 'pending' check(status in('pending','approved','rejected')), created_by uuid default auth.uid());
create unique index if not exists items_pack on public.items(lower(btrim(name)),uom_id,pack_size) where status<>'rejected';
do $$ declare t text; begin foreach t in array array['uoms','items'] loop
 execute format('alter table public.%I enable row level security',t);
 execute format('drop policy if exists r on public.%I',t); execute format('drop policy if exists i on public.%I',t); execute format('drop policy if exists u on public.%I',t);
 execute format('create policy r on public.%I for select to authenticated using(status=''approved'' or created_by=auth.uid() or public.is_admin())',t);
 execute format('create policy i on public.%I for insert to authenticated with check(public.is_admin() or (status=''pending'' and created_by=auth.uid() and exists(select 1 from public.profiles p where p.user_id=auth.uid() and p.approved)))',t);
 execute format('create policy u on public.%I for update to authenticated using(public.is_admin())',t);
 execute format('grant select,insert,update on public.%I to authenticated',t);
end loop; end $$;
create or replace function public.item_uom_check() returns trigger language plpgsql set search_path=public as $$ begin
 if new.status='approved' and not exists(select 1 from uoms where id=new.uom_id and status='approved') then raise exception 'Approve the UOM first'; end if; return new; end $$;
drop trigger if exists item_uom_check on public.items;
create trigger item_uom_check before insert or update on public.items for each row execute function public.item_uom_check();
alter table public.transactions add column if not exists line_items jsonb not null default '[]';
create or replace function public.check_line_items() returns trigger language plpgsql security definer set search_path=public as $$
declare line_count integer;
begin
 -- Existing entries may predate itemization. An update that leaves all
 -- itemization-driving fields unchanged must not block unrelated admin edits.
 if tg_op='UPDATE' and (new.type,new.category,new.line_items,new.amount,new.vat_amount)
    is not distinct from (old.type,old.category,old.line_items,old.amount,old.vat_amount) then
   return new;
 end if;
 if jsonb_typeof(coalesce(new.line_items, '[]'::jsonb)) is distinct from 'array' then
   raise exception 'Item lines must be an array';
 end if;
 line_count := jsonb_array_length(coalesce(new.line_items, '[]'::jsonb));
 -- The client also enforces this rule, but the database must enforce it because
 -- staff can submit directly through the authenticated API.
 if new.type = 'expense' and new.deleted_at is null
    and coalesce(new.category, '') ilike '%kitchen%' and line_count = 0 then
   raise exception 'Kitchen expenses require item lines';
 end if;
 if line_count = 0 then return new; end if;
 if exists(select 1 from jsonb_array_elements(new.line_items) l where coalesce((l->>'qty')::numeric,0)<=0 or coalesce((l->>'price')::numeric,-1)<0
   or not exists(select 1 from items i where i.id=(l->>'itemId')::uuid and i.status='approved')) then raise exception 'Item lines need an approved item, quantity and price'; end if;
 if abs((select sum(round((l->>'qty')::numeric*(l->>'price')::numeric,2)) from jsonb_array_elements(new.line_items) l)+coalesce(new.vat_amount,0)-new.amount)>0.01 then
   raise exception 'Item lines plus VAT must equal the amount'; end if;
 return new;
end $$;
drop trigger if exists check_line_items on public.transactions;
create trigger check_line_items before insert or update on public.transactions for each row execute function public.check_line_items();

create or replace function public.guard_txn()
returns trigger language plpgsql security definer set search_path=public as $$
declare
  v_receiver uuid;
  v_existing public.transactions;
begin
  if tg_op = 'INSERT' and new.type = 'transfer' then
    if exists(select 1 from public.cash_transfer_requests r
      where r.sender_user_id = new.user_id and r.sender_uid = new.uid and r.status = 'processing') then
      return new;
    end if;
    select l.linked_user_id into v_receiver
    from public.employee_account_links l where l.employee_uid = new.employee_uid;
    if found then
      if v_receiver = new.user_id then raise exception 'Choose a different account to receive this transfer'; end if;
      if not exists(select 1 from public.profiles p where p.user_id = v_receiver and p.approved) then
        raise exception 'The linked account is not approved to receive transfers';
      end if;
      select * into v_existing from public.transactions t where t.user_id = new.user_id and t.uid = new.uid;
      if found then
        -- Already confirmed by the recipient. Re-sending the same transfer is harmless;
        -- changing it must not look successful while the server keeps the old amount.
        if (new.amount, new.txn_date, new.notes, new.employee_uid)
           is not distinct from (v_existing.amount, v_existing.txn_date, v_existing.notes, v_existing.employee_uid) then
          return null;
        end if;
        raise exception 'This transfer was already confirmed and cannot be changed. Ask an administrator to correct it.';
      end if;
      insert into public.cash_transfer_requests as pending_request(sender_user_id, sender_uid, receiver_user_id, details)
      values (new.user_id, new.uid, v_receiver, to_jsonb(new))
      on conflict (sender_user_id, sender_uid) do update
        set details = excluded.details, created_at = now()
        where pending_request.status = 'pending';
      return null;
    end if;
  end if;
  if auth.uid() is null or public.is_admin() then return new; end if;
  if tg_op = 'INSERT' then
    -- A new expense waits for approval. Sending an expense that already exists (the
    -- phone upserts) falls through so the ON CONFLICT update below files an edit.
    if new.type = 'expense'
       and not exists(select 1 from public.transactions t where t.user_id = new.user_id and t.uid = new.uid) then
      perform public.queue_change_request(new.user_id, new.uid, null, to_jsonb(new));
      return null;
    end if;
    return new;
  end if;
  if (new.type, new.amount, new.txn_date, new.notes, new.category, new.subcategory,
      new.employee_uid, new.employee_name, new.source, new.source_employee_uid,
      new.source_employee_name, new.vendor_id, new.vendor, new.invoice_number, new.vat_amount, new.vendor_trn, new.line_items,
      new.recorded_by, new.deleted_at is null)
     is not distinct from
     (old.type, old.amount, old.txn_date, old.notes, old.category, old.subcategory,
      old.employee_uid, old.employee_name, old.source, old.source_employee_uid,
      old.source_employee_name, old.vendor_id, old.vendor, old.invoice_number, old.vat_amount, old.vendor_trn, old.line_items,
      old.recorded_by, old.deleted_at is null)
     -- Adding receipts is free. Removing one, or pointing it at a different file, is a change.
     and not exists (
       select 1 from jsonb_array_elements(old.attachments) o
       where not exists (
         select 1 from jsonb_array_elements(new.attachments) n
         where n->>'id' = o->>'id' and n->>'path' is not distinct from o->>'path'
       )
     ) then return new; end if;
  perform public.queue_change_request(old.user_id, old.uid, to_jsonb(old), to_jsonb(new));
  return old;
end $$;

create or replace function public.decide_change_request(
  p_request_id bigint,
  p_action text,
  p_reason text default null,
  p_new_row jsonb default null
)
returns void language plpgsql security definer set search_path=public as $$
declare
  c public.change_requests;
  n public.transactions;
  source_row jsonb;
begin
  if not public.is_admin() then raise exception 'admin only'; end if;
  if p_action not in ('approve', 'reject', 'send_back') then raise exception 'invalid request decision'; end if;
  if p_action in ('reject', 'send_back') and nullif(btrim(p_reason), '') is null then
    raise exception 'a comment is required for this decision';
  end if;
  select * into c from public.change_requests
  where id = p_request_id and status in ('pending', 'needs_changes')
  for update;
  if not found then raise exception 'request is no longer pending'; end if;
  -- A request that was sent back is waiting for the staff member; an admin can only close it.
  if c.status = 'needs_changes' and p_action <> 'reject' then
    raise exception 'request is no longer pending';
  end if;

  if p_action = 'send_back' then
    update public.change_requests set status = 'needs_changes', decided_at = now(),
      decided_by = auth.uid(), decision_reason = btrim(p_reason)
    where id = p_request_id;
    return;
  end if;

  if p_action = 'approve' then
    source_row := c.new_row;
    if p_new_row is not null then
      source_row := source_row || jsonb_build_object(
        'amount', p_new_row->'amount',
        'txn_date', p_new_row->'txn_date',
        'notes', p_new_row->'notes',
        'category', p_new_row->'category',
        'subcategory', p_new_row->'subcategory',
        'vendor_id', p_new_row->'vendor_id',
        'invoice_number', p_new_row->'invoice_number',
        'vat_amount', p_new_row->'vat_amount',
        'vendor_trn', p_new_row->'vendor_trn',
        'line_items', coalesce(p_new_row->'line_items', c.new_row->'line_items', '[]'::jsonb)
      );
    end if;
    n := jsonb_populate_record(null::public.transactions, source_row);
    n.user_id := c.user_id;
    n.line_items := coalesce(n.line_items, '[]'::jsonb);
    n.uid := c.uid;
    n.created_at := coalesce(n.created_at, now());
    n.updated_at := now();
    -- Also covers a "new expense" request that was filed for an entry which already exists.
    if c.old_row is null
       and not exists(select 1 from public.transactions t where t.user_id = c.user_id and t.uid = c.uid) then
      insert into public.transactions select n.*;
    else
      update public.transactions set type=n.type, amount=n.amount, txn_date=n.txn_date, notes=n.notes,
        category=n.category, subcategory=n.subcategory, employee_uid=n.employee_uid, employee_name=n.employee_name,
        source=n.source, source_employee_uid=n.source_employee_uid, source_employee_name=n.source_employee_name,
        vendor_id=n.vendor_id, vendor=n.vendor, invoice_number=n.invoice_number,
        vat_amount=n.vat_amount, vendor_trn=n.vendor_trn, recorded_by=n.recorded_by,
        attachments=n.attachments, line_items=n.line_items, deleted_at=n.deleted_at
      where user_id = c.user_id and uid = c.uid;
    end if;
  end if;
  update public.change_requests set status = case when p_action = 'approve' then 'approved' else 'rejected' end,
    decided_at = now(), decided_by = auth.uid(),
    decision_reason = nullif(btrim(p_reason), ''),
    new_row = case when p_action = 'approve' then to_jsonb(n) else new_row end
  where id = p_request_id;
end $$;

-- UOM conversion: 1 unit = factor x base unit. No base_id means it is a base unit.
alter table public.uoms add column if not exists base_id uuid references public.uoms(id);
alter table public.uoms add column if not exists factor numeric(18,6) not null default 1 check(factor>0);
create or replace function public.uom_base_check() returns trigger language plpgsql set search_path=public as $$ begin
 if new.base_id is null then new.factor := 1; return new; end if;
 if new.status='rejected' then return new; end if;
 if new.base_id=new.id or not exists(select 1 from uoms where id=new.base_id and status='approved' and base_id is null) then raise exception 'Choose an approved base unit'; end if;
 if exists(select 1 from uoms where base_id=new.id and status<>'rejected') then raise exception 'Other units convert to this one, so it must stay a base unit'; end if;
 return new; end $$;
drop trigger if exists uom_base_check on public.uoms;
create trigger uom_base_check before insert or update on public.uoms for each row execute function public.uom_base_check();
