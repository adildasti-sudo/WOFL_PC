-- WOFL ERP fix: direct vendor-bill JSON row alias must not collide with the
-- PL/pgSQL loop record.  The previous app37 function raised
-- "column reference x.item_label is ambiguous" on valid direct bills.

begin;

create or replace function procurement.create_vendor_bill_direct(
  p_vendor_id bigint,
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
  purchase_order procurement.purchase_orders;
  bill procurement.vendor_bills;
  bill_line record;
  line_no integer := 0;
  subtotal numeric(14,2) := 0;
  vat_total numeric(14,2) := 0;
  order_no text;
begin
  if auth.uid() is null then raise exception 'Sign-in is required.' using errcode = '42501'; end if;
  if not core.has_permission('procurement.create') then raise exception 'You do not have permission to capture vendor bills.' using errcode = '42501'; end if;
  if nullif(btrim(p_invoice_no), '') is null then raise exception 'Vendor invoice number is required.' using errcode = '22023'; end if;
  if not exists (select 1 from public.cd_suppliers where id = p_vendor_id and active is distinct from false) then raise exception 'Choose an active vendor.' using errcode = '22023'; end if;
  if exists (select 1 from procurement.vendor_bills where vendor_id = p_vendor_id and lower(invoice_no) = lower(btrim(p_invoice_no)) and status not in ('rejected','cancelled','void')) then raise exception 'This invoice number already exists for the vendor.' using errcode = '23505'; end if;
  if jsonb_typeof(coalesce(p_lines, '[]'::jsonb)) <> 'array' then raise exception 'Bill lines must be an array.' using errcode = '22023'; end if;

  for bill_line in
    select * from jsonb_to_recordset(coalesce(p_lines, '[]'::jsonb)) as line_data(item_label text, description text, quantity numeric, unit text, unit_price numeric, vat_rate numeric, account_id uuid)
  loop
    if nullif(btrim(bill_line.item_label), '') is null or bill_line.quantity is null or bill_line.quantity <= 0 or bill_line.unit_price is null or bill_line.unit_price < 0 or bill_line.vat_rate is null or bill_line.vat_rate not between 0 and 100 then
      raise exception 'Every bill line needs an item, positive quantity, non-negative price and VAT between 0 and 100.' using errcode = '22023';
    end if;
    if bill_line.account_id is not null and not exists (select 1 from acct.accounts a where a.id = bill_line.account_id and a.active and a.account_type in ('expense','asset')) then raise exception 'A bill line has an inactive or non-cost account.' using errcode = '22023'; end if;
    line_no := line_no + 1;
    subtotal := subtotal + round(bill_line.quantity * bill_line.unit_price, 2);
    vat_total := vat_total + round(round(bill_line.quantity * bill_line.unit_price, 2) * bill_line.vat_rate / 100, 2);
  end loop;
  if line_no = 0 then raise exception 'Add at least one bill line.' using errcode = '22023'; end if;

  order_no := procurement.next_direct_po_no(p_invoice_date);
  insert into procurement.purchase_orders(po_no, vendor_id, branch_id, ordered_by, ordered_on, status, notes, subtotal, vat_amount, total_amount)
  values (order_no, p_vendor_id, p_branch_id, auth.uid(), coalesce(p_invoice_date, current_date), 'closed', 'Direct bill source' || case when nullif(btrim(p_notes), '') is null then '' else ' · ' || btrim(p_notes) end, round(subtotal, 2), round(vat_total, 2), round(subtotal + vat_total, 2))
  returning * into purchase_order;

  insert into procurement.purchase_order_lines(purchase_order_id, line_no, item_label, description, quantity, unit, unit_price, vat_rate, net_amount, vat_amount, account_id)
  select purchase_order.id, row_number() over (), btrim(line_data.item_label), coalesce(line_data.description, ''), line_data.quantity, coalesce(nullif(btrim(line_data.unit), ''), 'each'), line_data.unit_price, line_data.vat_rate,
         round(line_data.quantity * line_data.unit_price, 2), round(round(line_data.quantity * line_data.unit_price, 2) * line_data.vat_rate / 100, 2), line_data.account_id
    from jsonb_to_recordset(coalesce(p_lines, '[]'::jsonb)) as line_data(item_label text, description text, quantity numeric, unit text, unit_price numeric, vat_rate numeric, account_id uuid);

  insert into procurement.vendor_bills(purchase_order_id, vendor_id, branch_id, invoice_no, invoice_date, due_date, submitted_by, notes, subtotal, vat_amount, total_amount, status)
  values (purchase_order.id, p_vendor_id, p_branch_id, btrim(p_invoice_no), coalesce(p_invoice_date, current_date), p_due_date, auth.uid(), coalesce(p_notes, ''), round(subtotal, 2), round(vat_total, 2), round(subtotal + vat_total, 2), 'approved')
  returning * into bill;

  insert into procurement.vendor_bill_lines(vendor_bill_id, purchase_order_line_id, line_no, item_label, quantity, unit, unit_price, vat_rate, net_amount, vat_amount, account_id)
  select bill.id, pol.id, pol.line_no, pol.item_label, pol.quantity, pol.unit, pol.unit_price, pol.vat_rate, pol.net_amount, pol.vat_amount, pol.account_id
    from procurement.purchase_order_lines pol where pol.purchase_order_id = purchase_order.id order by pol.line_no;
  insert into core.audit_log(actor_user_id, action, entity_schema, entity_table, entity_id, after_data, metadata)
  values (auth.uid(), 'CREATE_DIRECT', 'procurement', 'vendor_bills', bill.id::text, to_jsonb(bill), jsonb_build_object('direct', true, 'source_po', purchase_order.po_no));
  return bill;
end;
$$;

grant execute on function procurement.create_vendor_bill_direct(bigint, uuid, text, date, date, text, jsonb) to authenticated;

commit;
