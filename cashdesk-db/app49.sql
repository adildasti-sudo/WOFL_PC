-- WOFL ERP editable vendor bills.
-- Run after app37.sql and app33.sql in the Finance Desk Supabase project.
-- Posted bills remain immutable; submitted/approved unposted bills can be
-- corrected from the Vendor Workspace with a full audit entry.

begin;

create or replace function procurement.update_vendor_bill(
  p_bill_id uuid,
  p_branch_id uuid default null,
  p_invoice_no text default null,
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
  b procurement.vendor_bills;
  o procurement.purchase_orders;
  l procurement.purchase_order_lines;
  x record;
  line_id uuid;
  n integer := 0;
  sub numeric(14,2) := 0;
  vat numeric(14,2) := 0;
  received numeric := 0;
  billed numeric := 0;
  v_item_label text;
begin
  if auth.uid() is null then raise exception 'Sign-in is required.' using errcode = '42501'; end if;
  if not core.has_permission('procurement.create') then raise exception 'You do not have permission to edit vendor bills.' using errcode = '42501'; end if;
  if nullif(btrim(p_invoice_no), '') is null then raise exception 'Vendor invoice number is required.' using errcode = '22023'; end if;
  if jsonb_typeof(coalesce(p_lines, '[]'::jsonb)) <> 'array' then raise exception 'Bill lines must be an array.' using errcode = '22023'; end if;
  select * into b from procurement.vendor_bills where id = p_bill_id for update;
  if not found then raise exception 'Vendor bill not found.' using errcode = 'P0002'; end if;
  if b.status not in ('submitted', 'approved') or b.posted_journal_id is not null then
    raise exception 'Posted, cancelled or void bills cannot be edited. Use a credit note or void workflow.' using errcode = '22023';
  end if;
  if exists (
    select 1 from procurement.vendor_bills
    where vendor_id = b.vendor_id and lower(invoice_no) = lower(btrim(p_invoice_no))
      and id <> b.id and status not in ('rejected','cancelled','void')
  ) then raise exception 'This invoice number already exists for the vendor.' using errcode = '23505'; end if;
  select * into o from procurement.purchase_orders where id = b.purchase_order_id for update;
  if not found then raise exception 'Source purchase order not found.' using errcode = 'P0002'; end if;
  if not exists (select 1 from jsonb_array_elements(coalesce(p_lines, '[]'::jsonb)) where coalesce((value->>'quantity')::numeric, 0) > 0) then
    raise exception 'Add at least one bill line.' using errcode = '22023';
  end if;

  delete from procurement.vendor_bill_lines where vendor_bill_id = b.id;
  for x in select * from jsonb_to_recordset(coalesce(p_lines, '[]'::jsonb)) as z(purchase_order_line_id uuid, item_label text, description text, quantity numeric, unit text, unit_price numeric, vat_rate numeric, account_id uuid) loop
    if nullif(btrim(x.item_label), '') is null or x.quantity is null or x.quantity <= 0 or x.unit_price is null or x.unit_price < 0 or x.vat_rate is null or x.vat_rate not between 0 and 100 then
      raise exception 'Every bill line needs an item, positive quantity, non-negative price and VAT between 0 and 100.' using errcode = '22023';
    end if;
    if x.account_id is not null and not exists (select 1 from acct.accounts a where a.id = x.account_id and a.active and a.account_type in ('expense','asset')) then
      raise exception 'A bill line has an inactive or non-cost account.' using errcode = '22023';
    end if;
    if x.purchase_order_line_id is not null then
      select * into l from procurement.purchase_order_lines where id = x.purchase_order_line_id and purchase_order_id = o.id for update;
      if not found then raise exception 'Every edited line must belong to the bill source purchase order.' using errcode = '22023'; end if;
      line_id := l.id;
      if o.status <> 'closed' then
        select coalesce(sum(grl.quantity_received), 0) into received
          from procurement.goods_receipt_lines grl join procurement.goods_receipts gr on gr.id = grl.receipt_id and gr.status = 'confirmed'
         where grl.purchase_order_line_id = l.id;
        select coalesce(sum(vbl.quantity), 0) into billed
          from procurement.vendor_bill_lines vbl join procurement.vendor_bills vb on vb.id = vbl.vendor_bill_id
         where vbl.purchase_order_line_id = l.id and vb.id <> b.id and vb.status not in ('rejected','cancelled','void');
        if x.quantity > received - billed then raise exception 'Edited bill quantity exceeds confirmed goods received quantity.' using errcode = '22023'; end if;
      end if;
    else
      if o.status <> 'closed' then raise exception 'New lines can only be added to a direct bill.' using errcode = '22023'; end if;
      insert into procurement.purchase_order_lines(purchase_order_id, line_no, item_label, description, quantity, unit, unit_price, vat_rate, net_amount, vat_amount, account_id)
      values (o.id, (select coalesce(max(line_no), 0) + 1 from procurement.purchase_order_lines where purchase_order_id = o.id), btrim(x.item_label), coalesce(x.description, ''), x.quantity, coalesce(nullif(btrim(x.unit), ''), 'each'), x.unit_price, x.vat_rate, round(x.quantity * x.unit_price, 2), round(round(x.quantity * x.unit_price, 2) * x.vat_rate / 100, 2), x.account_id)
      returning id into line_id;
    end if;
    v_item_label := case when nullif(btrim(x.item_label), '') is not null then btrim(x.item_label) else l.item_label end;
    if o.status = 'closed' then
      update procurement.purchase_order_lines set item_label = v_item_label, description = coalesce(x.description, ''), quantity = x.quantity, unit = coalesce(nullif(btrim(x.unit), ''), 'each'), unit_price = x.unit_price, vat_rate = x.vat_rate, net_amount = round(x.quantity * x.unit_price, 2), vat_amount = round(round(x.quantity * x.unit_price, 2) * x.vat_rate / 100, 2), account_id = x.account_id where id = line_id;
    end if;
    n := n + 1;
    sub := sub + round(x.quantity * x.unit_price, 2);
    vat := vat + round(round(x.quantity * x.unit_price, 2) * x.vat_rate / 100, 2);
    insert into procurement.vendor_bill_lines(vendor_bill_id, purchase_order_line_id, line_no, item_label, quantity, unit, unit_price, vat_rate, net_amount, vat_amount, account_id)
    values (b.id, line_id, n, v_item_label, x.quantity, coalesce(nullif(btrim(x.unit), ''), 'each'), x.unit_price, x.vat_rate, round(x.quantity * x.unit_price, 2), round(round(x.quantity * x.unit_price, 2) * x.vat_rate / 100, 2), x.account_id);
  end loop;
  if n = 0 then raise exception 'Add at least one bill line.' using errcode = '22023'; end if;
  update procurement.vendor_bills
     set branch_id = p_branch_id, invoice_no = btrim(p_invoice_no), invoice_date = coalesce(p_invoice_date, current_date), due_date = p_due_date,
         notes = coalesce(p_notes, ''), subtotal = round(sub, 2), vat_amount = round(vat, 2), total_amount = round(sub + vat, 2), updated_at = clock_timestamp()
   where id = b.id returning * into b;
  update core.approval_requests set amount = b.total_amount, branch_id = b.branch_id, updated_at = clock_timestamp() where document_type = 'bill' and document_id = b.id::text and status = 'pending';
  insert into core.audit_log(actor_user_id, action, entity_schema, entity_table, entity_id, after_data, metadata)
  values (auth.uid(), 'UPDATE', 'procurement', 'vendor_bills', b.id::text, to_jsonb(b), jsonb_build_object('invoice_no', b.invoice_no, 'total_amount', b.total_amount));
  return b;
end;
$$;

grant execute on function procurement.update_vendor_bill(uuid, uuid, text, date, date, text, jsonb) to authenticated;

commit;
