-- WOFL ERP procurement order and goods-received workflow.
-- This adds purchasing evidence and a three-way-match foundation without
-- introducing stock quantities or changing existing Cash Desk bills.

begin;

create table if not exists procurement.purchase_orders (
  id uuid primary key default gen_random_uuid(),
  po_no text not null unique,
  request_id uuid references procurement.purchase_requests(id) on delete restrict,
  vendor_id bigint references public.cd_suppliers(id) on delete restrict,
  branch_id uuid references core.branches(id) on delete restrict,
  ordered_by uuid not null references auth.users(id) on delete restrict,
  ordered_on date not null default current_date,
  required_by date,
  status text not null default 'submitted' check (status in ('draft','submitted','approved','rejected','cancelled','closed')),
  notes text not null default '',
  subtotal numeric(14,2) not null default 0 check (subtotal >= 0),
  vat_amount numeric(14,2) not null default 0 check (vat_amount >= 0),
  total_amount numeric(14,2) not null default 0 check (total_amount >= 0),
  approved_at timestamptz,
  approved_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists procurement.purchase_order_lines (
  id uuid primary key default gen_random_uuid(),
  purchase_order_id uuid not null references procurement.purchase_orders(id) on delete cascade,
  request_line_id uuid references procurement.purchase_request_lines(id) on delete restrict,
  line_no integer not null check (line_no > 0),
  item_label text not null,
  description text not null default '',
  quantity numeric(14,3) not null check (quantity > 0),
  unit text not null default 'each',
  unit_price numeric(14,4) not null check (unit_price >= 0),
  vat_rate numeric(5,2) not null default 5 check (vat_rate between 0 and 100),
  net_amount numeric(14,2) not null check (net_amount >= 0),
  vat_amount numeric(14,2) not null check (vat_amount >= 0),
  account_id uuid references acct.accounts(id) on delete restrict,
  created_at timestamptz not null default now(),
  unique (purchase_order_id, line_no)
);

create table if not exists procurement.goods_receipts (
  id uuid primary key default gen_random_uuid(),
  receipt_no text not null unique,
  purchase_order_id uuid not null references procurement.purchase_orders(id) on delete restrict,
  received_on date not null default current_date,
  received_by uuid not null references auth.users(id) on delete restrict,
  status text not null default 'confirmed' check (status in ('draft','confirmed','cancelled')),
  notes text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists procurement.goods_receipt_lines (
  id uuid primary key default gen_random_uuid(),
  receipt_id uuid not null references procurement.goods_receipts(id) on delete cascade,
  purchase_order_line_id uuid not null references procurement.purchase_order_lines(id) on delete restrict,
  quantity_received numeric(14,3) not null check (quantity_received > 0),
  created_at timestamptz not null default now(),
  unique (receipt_id, purchase_order_line_id)
);

create index if not exists procurement_purchase_orders_status_idx on procurement.purchase_orders(status, created_at desc);
create index if not exists procurement_purchase_orders_request_idx on procurement.purchase_orders(request_id);
create index if not exists procurement_purchase_orders_vendor_idx on procurement.purchase_orders(vendor_id, ordered_on desc);
create index if not exists procurement_purchase_order_lines_order_idx on procurement.purchase_order_lines(purchase_order_id, line_no);
create index if not exists procurement_goods_receipts_order_idx on procurement.goods_receipts(purchase_order_id, received_on desc);
create index if not exists procurement_goods_receipt_lines_receipt_idx on procurement.goods_receipt_lines(receipt_id);

create or replace function procurement.touch_procurement_updated_at()
returns trigger language plpgsql set search_path = procurement, public as $$
begin new.updated_at = clock_timestamp(); return new; end;
$$;

drop trigger if exists touch_purchase_orders on procurement.purchase_orders;
create trigger touch_purchase_orders before update on procurement.purchase_orders
for each row execute function procurement.touch_procurement_updated_at();
drop trigger if exists touch_goods_receipts on procurement.goods_receipts;
create trigger touch_goods_receipts before update on procurement.goods_receipts
for each row execute function procurement.touch_procurement_updated_at();

create or replace function procurement.create_purchase_order_from_request(
  p_request_id uuid,
  p_ordered_on date default current_date,
  p_notes text default null
)
returns procurement.purchase_orders
language plpgsql
security definer
set search_path = procurement, core, acct, public
as $$
declare
  r procurement.purchase_requests;
  o procurement.purchase_orders;
  n bigint;
begin
  if auth.uid() is null then raise exception 'Sign-in is required.' using errcode = '42501'; end if;
  if not core.has_permission('procurement.create') then raise exception 'You do not have permission to create purchase orders.' using errcode = '42501'; end if;
  select * into r from procurement.purchase_requests where id = p_request_id for update;
  if not found then raise exception 'Purchase request not found.' using errcode = 'P0002'; end if;
  if r.status <> 'approved' then raise exception 'Only an approved purchase request can become an order.' using errcode = '22023'; end if;
  if exists (select 1 from procurement.purchase_orders where request_id = r.id and status not in ('cancelled','rejected')) then
    raise exception 'This request already has an active purchase order.' using errcode = '23505';
  end if;
  select coalesce(max(nullif(regexp_replace(po_no, '\D', '', 'g'), '')::bigint), 0) + 1 into n
  from procurement.purchase_orders where po_no like 'PO-' || to_char(coalesce(p_ordered_on, current_date), 'YYYY') || '-%';
  insert into procurement.purchase_orders(po_no, request_id, vendor_id, branch_id, ordered_by, ordered_on, required_by, status, notes, subtotal, vat_amount, total_amount)
  values ('PO-' || to_char(coalesce(p_ordered_on, current_date), 'YYYY') || '-' || lpad(n::text, 4, '0'), r.id, r.vendor_id, r.branch_id, auth.uid(), coalesce(p_ordered_on, current_date), r.required_by, 'submitted', coalesce(nullif(btrim(p_notes), ''), r.notes), r.subtotal, r.vat_amount, r.total_amount)
  returning * into o;
  insert into procurement.purchase_order_lines(purchase_order_id, request_line_id, line_no, item_label, description, quantity, unit, unit_price, vat_rate, net_amount, vat_amount, account_id)
  select o.id, l.id, l.line_no, l.item_label, l.description, l.quantity, l.unit, l.estimated_unit_price, l.vat_rate, l.net_amount, l.vat_amount, l.account_id
  from procurement.purchase_request_lines l where l.request_id = r.id order by l.line_no;
  insert into core.approval_requests(document_type, document_id, amount, branch_id, requested_by, step_no)
  values ('purchase_order', o.id::text, o.total_amount, o.branch_id, auth.uid(), 1)
  on conflict (document_type, document_id, step_no) do update set status = 'pending', submitted_at = clock_timestamp(), updated_at = clock_timestamp();
  insert into core.audit_log(actor_user_id, action, entity_schema, entity_table, entity_id, after_data)
  values (auth.uid(), 'SUBMIT', 'procurement', 'purchase_orders', o.id::text, to_jsonb(o));
  return o;
end;
$$;

create or replace function procurement.create_goods_receipt(
  p_purchase_order_id uuid,
  p_received_on date default current_date,
  p_notes text default null,
  p_lines jsonb default '[]'::jsonb
)
returns procurement.goods_receipts
language plpgsql
security definer
set search_path = procurement, core, public
as $$
declare
  o procurement.purchase_orders;
  g procurement.goods_receipts;
  n bigint;
  x record;
  ordered numeric;
  received numeric;
begin
  if auth.uid() is null then raise exception 'Sign-in is required.' using errcode = '42501'; end if;
  if not core.has_permission('procurement.create') then raise exception 'You do not have permission to record goods received.' using errcode = '42501'; end if;
  if jsonb_typeof(coalesce(p_lines, '[]'::jsonb)) <> 'array' then raise exception 'Receipt lines must be an array.' using errcode = '22023'; end if;
  select * into o from procurement.purchase_orders where id = p_purchase_order_id for update;
  if not found then raise exception 'Purchase order not found.' using errcode = 'P0002'; end if;
  if o.status <> 'approved' then raise exception 'Only an approved purchase order can receive goods.' using errcode = '22023'; end if;
  if not exists (select 1 from jsonb_array_elements(coalesce(p_lines, '[]'::jsonb)) where coalesce((value->>'quantity_received')::numeric, 0) > 0) then
    raise exception 'Add at least one received line.' using errcode = '22023';
  end if;
  for x in select * from jsonb_to_recordset(coalesce(p_lines, '[]'::jsonb)) as z(purchase_order_line_id uuid, quantity_received numeric) loop
    select l.quantity, coalesce(sum(grl.quantity_received), 0) into ordered, received
    from procurement.purchase_order_lines l
    left join procurement.goods_receipt_lines grl on grl.purchase_order_line_id = l.id
    where l.id = x.purchase_order_line_id and l.purchase_order_id = o.id
    group by l.quantity;
    if ordered is null or x.quantity_received is null or x.quantity_received <= 0 or received + x.quantity_received > ordered then
      raise exception 'Received quantity exceeds the outstanding order quantity.' using errcode = '22023';
    end if;
  end loop;
  select coalesce(max(nullif(regexp_replace(receipt_no, '\D', '', 'g'), '')::bigint), 0) + 1 into n
  from procurement.goods_receipts where receipt_no like 'GRN-' || to_char(coalesce(p_received_on, current_date), 'YYYY') || '-%';
  insert into procurement.goods_receipts(receipt_no, purchase_order_id, received_on, received_by, status, notes)
  values ('GRN-' || to_char(coalesce(p_received_on, current_date), 'YYYY') || '-' || lpad(n::text, 4, '0'), o.id, coalesce(p_received_on, current_date), auth.uid(), 'confirmed', coalesce(p_notes, '')) returning * into g;
  insert into procurement.goods_receipt_lines(receipt_id, purchase_order_line_id, quantity_received)
  select g.id, (value->>'purchase_order_line_id')::uuid, (value->>'quantity_received')::numeric
  from jsonb_array_elements(coalesce(p_lines, '[]'::jsonb)) where coalesce((value->>'quantity_received')::numeric, 0) > 0;
  insert into core.audit_log(actor_user_id, action, entity_schema, entity_table, entity_id, after_data)
  values (auth.uid(), 'RECEIVE', 'procurement', 'goods_receipts', g.id::text, to_jsonb(g));
  return g;
end;
$$;

create or replace view procurement.order_match_status
with (security_invoker = true)
as
select o.id as purchase_order_id, o.po_no, o.request_id, o.vendor_id, o.branch_id, o.status, o.total_amount,
       coalesce(sum(l.quantity), 0)::numeric(14,3) as ordered_qty,
       coalesce(sum(coalesce(received.received_qty, 0)), 0)::numeric(14,3) as received_qty,
       coalesce(sum(l.quantity - coalesce(received.received_qty, 0)), 0)::numeric(14,3) as outstanding_qty,
       case when coalesce(sum(l.quantity), 0) = 0 then 'No lines'
            when sum(l.quantity - coalesce(received.received_qty, 0)) <= 0 then 'Fully received'
            when sum(coalesce(received.received_qty, 0)) > 0 then 'Part received'
            else 'Not received' end as receipt_state
from procurement.purchase_orders o
left join procurement.purchase_order_lines l on l.purchase_order_id = o.id
left join (
  select grl.purchase_order_line_id, sum(grl.quantity_received) as received_qty
  from procurement.goods_receipt_lines grl
  join procurement.goods_receipts gr on gr.id = grl.receipt_id and gr.status = 'confirmed'
  group by grl.purchase_order_line_id
) received on received.purchase_order_line_id = l.id
group by o.id;

create or replace function procurement.sync_purchase_request_approval()
returns trigger language plpgsql set search_path = procurement, core, public as $$
begin
  if new.document_type = 'purchase_request' and new.status is distinct from old.status then
    update procurement.purchase_requests set status = case new.status when 'approved' then 'approved' when 'rejected' then 'rejected' when 'cancelled' then 'cancelled' else status end,
      approved_at = case when new.status = 'approved' then coalesce(new.decided_at, clock_timestamp()) else approved_at end,
      approved_by = case when new.status = 'approved' then new.decided_by else approved_by end, updated_at = clock_timestamp()
    where id::text = new.document_id;
  elsif new.document_type = 'purchase_order' and new.status is distinct from old.status then
    update procurement.purchase_orders set status = case new.status when 'approved' then 'approved' when 'rejected' then 'rejected' when 'cancelled' then 'cancelled' else status end,
      approved_at = case when new.status = 'approved' then coalesce(new.decided_at, clock_timestamp()) else approved_at end,
      approved_by = case when new.status = 'approved' then new.decided_by else approved_by end, updated_at = clock_timestamp()
    where id::text = new.document_id;
  end if;
  return new;
end;
$$;

alter table procurement.purchase_orders enable row level security;
alter table procurement.purchase_order_lines enable row level security;
alter table procurement.goods_receipts enable row level security;
alter table procurement.goods_receipt_lines enable row level security;
grant select on procurement.purchase_orders, procurement.purchase_order_lines, procurement.goods_receipts, procurement.goods_receipt_lines, procurement.order_match_status to authenticated;
grant execute on function procurement.create_purchase_order_from_request(uuid, date, text), procurement.create_goods_receipt(uuid, date, text, jsonb) to authenticated;

drop policy if exists purchase_orders_read on procurement.purchase_orders;
create policy purchase_orders_read on procurement.purchase_orders for select to authenticated using (ordered_by = auth.uid() or core.has_permission('procurement.view') or core.has_permission('procurement.approve') or core.has_permission('audit.view'));
drop policy if exists purchase_order_lines_read on procurement.purchase_order_lines;
create policy purchase_order_lines_read on procurement.purchase_order_lines for select to authenticated using (exists (select 1 from procurement.purchase_orders o where o.id = purchase_order_id and (o.ordered_by = auth.uid() or core.has_permission('procurement.view') or core.has_permission('procurement.approve') or core.has_permission('audit.view'))));
drop policy if exists goods_receipts_read on procurement.goods_receipts;
create policy goods_receipts_read on procurement.goods_receipts for select to authenticated using (received_by = auth.uid() or core.has_permission('procurement.view') or core.has_permission('procurement.approve') or core.has_permission('audit.view'));
drop policy if exists goods_receipt_lines_read on procurement.goods_receipt_lines;
create policy goods_receipt_lines_read on procurement.goods_receipt_lines for select to authenticated using (exists (select 1 from procurement.goods_receipts g where g.id = receipt_id and (g.received_by = auth.uid() or core.has_permission('procurement.view') or core.has_permission('procurement.approve') or core.has_permission('audit.view'))));

commit;
