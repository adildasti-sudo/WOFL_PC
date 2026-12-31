-- WOFL ERP vendor bills and three-way match.
-- Bills are captured against an approved PO and confirmed receipts. Existing
-- public.cd_bills rows remain intact and can be linked later by legacy_bill_id.

begin;

create table if not exists procurement.vendor_bills (
  id uuid primary key default gen_random_uuid(),
  legacy_bill_id bigint references public.cd_bills(id) on delete set null,
  purchase_order_id uuid not null references procurement.purchase_orders(id) on delete restrict,
  vendor_id bigint not null references public.cd_suppliers(id) on delete restrict,
  branch_id uuid references core.branches(id) on delete restrict,
  invoice_no text not null,
  invoice_date date not null default current_date,
  due_date date,
  status text not null default 'submitted' check (status in ('submitted','approved','rejected','cancelled','posted','void')),
  submitted_by uuid not null references auth.users(id) on delete restrict,
  notes text not null default '',
  subtotal numeric(14,2) not null default 0 check (subtotal >= 0),
  vat_amount numeric(14,2) not null default 0 check (vat_amount >= 0),
  total_amount numeric(14,2) not null default 0 check (total_amount >= 0),
  approved_at timestamptz,
  approved_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (vendor_id, invoice_no)
);

create table if not exists procurement.vendor_bill_lines (
  id uuid primary key default gen_random_uuid(),
  vendor_bill_id uuid not null references procurement.vendor_bills(id) on delete cascade,
  purchase_order_line_id uuid not null references procurement.purchase_order_lines(id) on delete restrict,
  line_no integer not null check (line_no > 0),
  item_label text not null,
  quantity numeric(14,3) not null check (quantity > 0),
  unit text not null default 'each',
  unit_price numeric(14,4) not null check (unit_price >= 0),
  vat_rate numeric(5,2) not null default 5 check (vat_rate between 0 and 100),
  net_amount numeric(14,2) not null check (net_amount >= 0),
  vat_amount numeric(14,2) not null check (vat_amount >= 0),
  account_id uuid references acct.accounts(id) on delete restrict,
  created_at timestamptz not null default now(),
  unique (vendor_bill_id, line_no)
);

create index if not exists procurement_vendor_bills_status_idx on procurement.vendor_bills(status, created_at desc);
create index if not exists procurement_vendor_bills_order_idx on procurement.vendor_bills(purchase_order_id);
create index if not exists procurement_vendor_bills_vendor_idx on procurement.vendor_bills(vendor_id, invoice_date desc);
create index if not exists procurement_vendor_bill_lines_bill_idx on procurement.vendor_bill_lines(vendor_bill_id, line_no);
create index if not exists procurement_vendor_bill_lines_po_idx on procurement.vendor_bill_lines(purchase_order_line_id);

create or replace function procurement.create_vendor_bill(
  p_purchase_order_id uuid,
  p_invoice_no text,
  p_invoice_date date default current_date,
  p_due_date date default null,
  p_notes text default null,
  p_lines jsonb default '[]'::jsonb
)
returns procurement.vendor_bills
language plpgsql
security definer
set search_path = procurement, core, acct, public
as $$
declare
  o procurement.purchase_orders;
  b procurement.vendor_bills;
  n integer := 0;
  x record;
  ordered numeric;
  received numeric;
  billed numeric;
  sub numeric(14,2) := 0;
  vat numeric(14,2) := 0;
begin
  if auth.uid() is null then raise exception 'Sign-in is required.' using errcode = '42501'; end if;
  if not core.has_permission('procurement.create') then raise exception 'You do not have permission to capture vendor bills.' using errcode = '42501'; end if;
  if nullif(btrim(p_invoice_no), '') is null then raise exception 'Vendor invoice number is required.' using errcode = '22023'; end if;
  if jsonb_typeof(coalesce(p_lines, '[]'::jsonb)) <> 'array' then raise exception 'Bill lines must be an array.' using errcode = '22023'; end if;
  select * into o from procurement.purchase_orders where id = p_purchase_order_id for update;
  if not found then raise exception 'Purchase order not found.' using errcode = 'P0002'; end if;
  if o.status <> 'approved' then raise exception 'Only an approved purchase order can be billed.' using errcode = '22023'; end if;
  if exists (select 1 from procurement.vendor_bills where vendor_id = o.vendor_id and lower(invoice_no) = lower(btrim(p_invoice_no)) and status not in ('rejected','cancelled','void')) then
    raise exception 'This invoice number already exists for the vendor.' using errcode = '23505';
  end if;
  if not exists (select 1 from jsonb_array_elements(coalesce(p_lines, '[]'::jsonb)) where coalesce((value->>'quantity')::numeric, 0) > 0) then
    raise exception 'Add at least one bill line.' using errcode = '22023';
  end if;
  for x in select * from jsonb_to_recordset(coalesce(p_lines, '[]'::jsonb)) as z(purchase_order_line_id uuid, quantity numeric, unit_price numeric, vat_rate numeric, account_id uuid) loop
    select l.quantity,
           coalesce((select sum(grl.quantity_received) from procurement.goods_receipt_lines grl join procurement.goods_receipts gr on gr.id = grl.receipt_id and gr.status = 'confirmed' where grl.purchase_order_line_id = l.id), 0),
           coalesce((select sum(vbl.quantity) from procurement.vendor_bill_lines vbl join procurement.vendor_bills vb on vb.id = vbl.vendor_bill_id and vb.status not in ('rejected','cancelled','void') where vbl.purchase_order_line_id = l.id), 0)
      into ordered, received, billed
    from procurement.purchase_order_lines l where l.id = x.purchase_order_line_id and l.purchase_order_id = o.id;
    if ordered is null or x.quantity is null or x.quantity <= 0 or x.unit_price is null or x.unit_price < 0 or x.vat_rate is null or x.vat_rate not between 0 and 100 then
      raise exception 'Every bill line must belong to the purchase order and have valid quantity, price and VAT.' using errcode = '22023';
    end if;
    if x.quantity > received - billed then raise exception 'Bill quantity exceeds confirmed goods received quantity.' using errcode = '22023'; end if;
    if x.account_id is not null and not exists (select 1 from acct.accounts a where a.id = x.account_id and a.active) then raise exception 'A bill account is not active.' using errcode = '22023'; end if;
    n := n + 1;
    sub := sub + round(x.quantity * x.unit_price, 2);
    vat := vat + round(round(x.quantity * x.unit_price, 2) * x.vat_rate / 100, 2);
  end loop;
  if n = 0 then raise exception 'Add at least one bill line.' using errcode = '22023'; end if;
  insert into procurement.vendor_bills(purchase_order_id, vendor_id, branch_id, invoice_no, invoice_date, due_date, submitted_by, notes, subtotal, vat_amount, total_amount)
  values (o.id, o.vendor_id, o.branch_id, btrim(p_invoice_no), coalesce(p_invoice_date, current_date), p_due_date, auth.uid(), coalesce(p_notes, ''), round(sub, 2), round(vat, 2), round(sub + vat, 2)) returning * into b;
  insert into procurement.vendor_bill_lines(vendor_bill_id, purchase_order_line_id, line_no, item_label, quantity, unit, unit_price, vat_rate, net_amount, vat_amount, account_id)
  select b.id, x.purchase_order_line_id, row_number() over (), l.item_label, x.quantity, l.unit, x.unit_price, x.vat_rate,
         round(x.quantity * x.unit_price, 2), round(round(x.quantity * x.unit_price, 2) * x.vat_rate / 100, 2), x.account_id
  from jsonb_to_recordset(coalesce(p_lines, '[]'::jsonb)) as x(purchase_order_line_id uuid, quantity numeric, unit_price numeric, vat_rate numeric, account_id uuid)
  join procurement.purchase_order_lines l on l.id = x.purchase_order_line_id;
  insert into core.approval_requests(document_type, document_id, amount, branch_id, requested_by, step_no)
  values ('bill', b.id::text, b.total_amount, b.branch_id, auth.uid(), 1)
  on conflict (document_type, document_id, step_no) do update set status = 'pending', submitted_at = clock_timestamp(), updated_at = clock_timestamp();
  insert into core.audit_log(actor_user_id, action, entity_schema, entity_table, entity_id, after_data)
  values (auth.uid(), 'SUBMIT', 'procurement', 'vendor_bills', b.id::text, to_jsonb(b));
  return b;
end;
$$;

create or replace view procurement.bill_match_status
with (security_invoker = true)
as
select b.id as vendor_bill_id, b.invoice_no, b.purchase_order_id, b.vendor_id, b.branch_id, b.status, b.subtotal, b.vat_amount, b.total_amount,
       coalesce(sum(bl.quantity), 0)::numeric(14,3) as billed_qty,
       coalesce(sum(bl.quantity * bl.unit_price), 0)::numeric(14,2) as billed_net,
       coalesce(sum(coalesce(received.received_qty, 0)), 0)::numeric(14,3) as received_qty,
       case when coalesce(sum(bl.quantity), 0) <= coalesce(sum(coalesce(received.received_qty, 0)), 0) then 'Matched to receipts' else 'Receipt variance' end as match_state
from procurement.vendor_bills b
left join procurement.vendor_bill_lines bl on bl.vendor_bill_id = b.id
left join (
  select grl.purchase_order_line_id, sum(grl.quantity_received) as received_qty
  from procurement.goods_receipt_lines grl
  join procurement.goods_receipts gr on gr.id = grl.receipt_id and gr.status = 'confirmed'
  group by grl.purchase_order_line_id
) received on received.purchase_order_line_id = bl.purchase_order_line_id
group by b.id;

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
  elsif new.document_type = 'bill' and new.status is distinct from old.status then
    update procurement.vendor_bills set status = case new.status when 'approved' then 'approved' when 'rejected' then 'rejected' when 'cancelled' then 'cancelled' else status end,
      approved_at = case when new.status = 'approved' then coalesce(new.decided_at, clock_timestamp()) else approved_at end,
      approved_by = case when new.status = 'approved' then new.decided_by else approved_by end, updated_at = clock_timestamp()
    where id::text = new.document_id;
  end if;
  return new;
end;
$$;

alter table procurement.vendor_bills enable row level security;
alter table procurement.vendor_bill_lines enable row level security;
grant select on procurement.vendor_bills, procurement.vendor_bill_lines, procurement.bill_match_status to authenticated;
grant execute on function procurement.create_vendor_bill(uuid, text, date, date, text, jsonb) to authenticated;

drop policy if exists vendor_bills_read on procurement.vendor_bills;
create policy vendor_bills_read on procurement.vendor_bills for select to authenticated using (submitted_by = auth.uid() or core.has_permission('procurement.view') or core.has_permission('procurement.approve') or core.has_permission('audit.view'));
drop policy if exists vendor_bill_lines_read on procurement.vendor_bill_lines;
create policy vendor_bill_lines_read on procurement.vendor_bill_lines for select to authenticated using (exists (select 1 from procurement.vendor_bills b where b.id = vendor_bill_id and (b.submitted_by = auth.uid() or core.has_permission('procurement.view') or core.has_permission('procurement.approve') or core.has_permission('audit.view'))));

commit;
