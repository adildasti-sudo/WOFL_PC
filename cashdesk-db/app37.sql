-- WOFL ERP direct procurement workflow.
-- Purchase requests remain historical records, but new work can start with a
-- directly approved PO or a directly captured vendor bill.

begin;

create or replace function procurement.next_direct_po_no(p_day date)
returns text
language plpgsql
security definer
set search_path = procurement, public
as $$
declare n bigint;
begin
  select coalesce(max(nullif(regexp_replace(po_no, '\D', '', 'g'), '')::bigint), 0) + 1
    into n from procurement.purchase_orders
   where po_no like 'PO-' || to_char(coalesce(p_day, current_date), 'YYYY') || '-%';
  return 'PO-' || to_char(coalesce(p_day, current_date), 'YYYY') || '-' || lpad(n::text, 4, '0');
end;
$$;

create or replace function procurement.create_purchase_order_direct(
  p_vendor_id bigint,
  p_branch_id uuid default null,
  p_ordered_on date default current_date,
  p_required_by date default null,
  p_notes text default null,
  p_lines jsonb default '[]'::jsonb
)
returns procurement.purchase_orders
language plpgsql
security definer
set search_path = procurement, core, acct, public
as $$
declare
  o procurement.purchase_orders;
  x record;
  n integer := 0;
  sub numeric(14,2) := 0;
  vat numeric(14,2) := 0;
begin
  if auth.uid() is null then raise exception 'Sign-in is required.' using errcode = '42501'; end if;
  if not core.has_permission('procurement.create') then raise exception 'You do not have permission to create purchase orders.' using errcode = '42501'; end if;
  if not exists (select 1 from public.cd_suppliers where id = p_vendor_id and active is distinct from false) then raise exception 'Choose an active vendor.' using errcode = '22023'; end if;
  if jsonb_typeof(coalesce(p_lines, '[]'::jsonb)) <> 'array' then raise exception 'Purchase-order lines must be an array.' using errcode = '22023'; end if;
  for x in select * from jsonb_to_recordset(coalesce(p_lines, '[]'::jsonb)) as z(item_label text, description text, quantity numeric, unit text, unit_price numeric, vat_rate numeric, account_id uuid) loop
    if nullif(btrim(x.item_label), '') is null or x.quantity is null or x.quantity <= 0 or x.unit_price is null or x.unit_price < 0 or x.vat_rate is null or x.vat_rate not between 0 and 100 then
      raise exception 'Every purchase-order line needs an item, positive quantity, non-negative price and VAT between 0 and 100.' using errcode = '22023';
    end if;
    if x.account_id is not null and not exists (select 1 from acct.accounts a where a.id = x.account_id and a.active and a.account_type in ('expense','asset')) then raise exception 'A purchase-order line has an inactive or non-cost account.' using errcode = '22023'; end if;
    n := n + 1;
    sub := sub + round(x.quantity * x.unit_price, 2);
    vat := vat + round(round(x.quantity * x.unit_price, 2) * x.vat_rate / 100, 2);
  end loop;
  if n = 0 then raise exception 'Add at least one purchase-order line.' using errcode = '22023'; end if;
  insert into procurement.purchase_orders(po_no, vendor_id, branch_id, ordered_by, ordered_on, required_by, status, notes, subtotal, vat_amount, total_amount)
  values (procurement.next_direct_po_no(p_ordered_on), p_vendor_id, p_branch_id, auth.uid(), coalesce(p_ordered_on, current_date), p_required_by, 'approved', coalesce(p_notes, ''), round(sub, 2), round(vat, 2), round(sub + vat, 2))
  returning * into o;
  insert into procurement.purchase_order_lines(purchase_order_id, line_no, item_label, description, quantity, unit, unit_price, vat_rate, net_amount, vat_amount, account_id)
  select o.id, row_number() over (), btrim(x.item_label), coalesce(x.description, ''), x.quantity, coalesce(nullif(btrim(x.unit), ''), 'each'), x.unit_price, x.vat_rate,
         round(x.quantity * x.unit_price, 2), round(round(x.quantity * x.unit_price, 2) * x.vat_rate / 100, 2), x.account_id
    from jsonb_to_recordset(coalesce(p_lines, '[]'::jsonb)) as x(item_label text, description text, quantity numeric, unit text, unit_price numeric, vat_rate numeric, account_id uuid);
  insert into core.audit_log(actor_user_id, action, entity_schema, entity_table, entity_id, after_data, metadata)
  values (auth.uid(), 'CREATE_DIRECT', 'procurement', 'purchase_orders', o.id::text, to_jsonb(o), jsonb_build_object('direct', true));
  return o;
end;
$$;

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
  o procurement.purchase_orders;
  b procurement.vendor_bills;
  x record;
  n integer := 0;
  sub numeric(14,2) := 0;
  vat numeric(14,2) := 0;
  order_no text;
begin
  if auth.uid() is null then raise exception 'Sign-in is required.' using errcode = '42501'; end if;
  if not core.has_permission('procurement.create') then raise exception 'You do not have permission to capture vendor bills.' using errcode = '42501'; end if;
  if nullif(btrim(p_invoice_no), '') is null then raise exception 'Vendor invoice number is required.' using errcode = '22023'; end if;
  if not exists (select 1 from public.cd_suppliers where id = p_vendor_id and active is distinct from false) then raise exception 'Choose an active vendor.' using errcode = '22023'; end if;
  if exists (select 1 from procurement.vendor_bills where vendor_id = p_vendor_id and lower(invoice_no) = lower(btrim(p_invoice_no)) and status not in ('rejected','cancelled','void')) then raise exception 'This invoice number already exists for the vendor.' using errcode = '23505'; end if;
  if jsonb_typeof(coalesce(p_lines, '[]'::jsonb)) <> 'array' then raise exception 'Bill lines must be an array.' using errcode = '22023'; end if;
  for x in select * from jsonb_to_recordset(coalesce(p_lines, '[]'::jsonb)) as z(item_label text, description text, quantity numeric, unit text, unit_price numeric, vat_rate numeric, account_id uuid) loop
    if nullif(btrim(x.item_label), '') is null or x.quantity is null or x.quantity <= 0 or x.unit_price is null or x.unit_price < 0 or x.vat_rate is null or x.vat_rate not between 0 and 100 then
      raise exception 'Every bill line needs an item, positive quantity, non-negative price and VAT between 0 and 100.' using errcode = '22023';
    end if;
    if x.account_id is not null and not exists (select 1 from acct.accounts a where a.id = x.account_id and a.active and a.account_type in ('expense','asset')) then raise exception 'A bill line has an inactive or non-cost account.' using errcode = '22023'; end if;
    n := n + 1;
    sub := sub + round(x.quantity * x.unit_price, 2);
    vat := vat + round(round(x.quantity * x.unit_price, 2) * x.vat_rate / 100, 2);
  end loop;
  if n = 0 then raise exception 'Add at least one bill line.' using errcode = '22023'; end if;
  order_no := procurement.next_direct_po_no(p_invoice_date);
  insert into procurement.purchase_orders(po_no, vendor_id, branch_id, ordered_by, ordered_on, status, notes, subtotal, vat_amount, total_amount)
  values (order_no, p_vendor_id, p_branch_id, auth.uid(), coalesce(p_invoice_date, current_date), 'closed', 'Direct bill source' || case when nullif(btrim(p_notes), '') is null then '' else ' · ' || btrim(p_notes) end, round(sub, 2), round(vat, 2), round(sub + vat, 2))
  returning * into o;
  insert into procurement.purchase_order_lines(purchase_order_id, line_no, item_label, description, quantity, unit, unit_price, vat_rate, net_amount, vat_amount, account_id)
  select o.id, row_number() over (), btrim(x.item_label), coalesce(x.description, ''), x.quantity, coalesce(nullif(btrim(x.unit), ''), 'each'), x.unit_price, x.vat_rate,
         round(x.quantity * x.unit_price, 2), round(round(x.quantity * x.unit_price, 2) * x.vat_rate / 100, 2), x.account_id
    from jsonb_to_recordset(coalesce(p_lines, '[]'::jsonb)) as x(item_label text, description text, quantity numeric, unit text, unit_price numeric, vat_rate numeric, account_id uuid);
  insert into procurement.vendor_bills(purchase_order_id, vendor_id, branch_id, invoice_no, invoice_date, due_date, submitted_by, notes, subtotal, vat_amount, total_amount, status)
  values (o.id, p_vendor_id, p_branch_id, btrim(p_invoice_no), coalesce(p_invoice_date, current_date), p_due_date, auth.uid(), coalesce(p_notes, ''), round(sub, 2), round(vat, 2), round(sub + vat, 2), 'approved')
  returning * into b;
  insert into procurement.vendor_bill_lines(vendor_bill_id, purchase_order_line_id, line_no, item_label, quantity, unit, unit_price, vat_rate, net_amount, vat_amount, account_id)
  select b.id, l.id, l.line_no, l.item_label, l.quantity, l.unit, l.unit_price, l.vat_rate, l.net_amount, l.vat_amount, l.account_id
    from procurement.purchase_order_lines l where l.purchase_order_id = o.id order by l.line_no;
  insert into core.audit_log(actor_user_id, action, entity_schema, entity_table, entity_id, after_data, metadata)
  values (auth.uid(), 'CREATE_DIRECT', 'procurement', 'vendor_bills', b.id::text, to_jsonb(b), jsonb_build_object('direct', true, 'source_po', o.po_no));
  return b;
end;
$$;

grant execute on function procurement.create_purchase_order_direct(bigint, uuid, date, date, text, jsonb), procurement.create_vendor_bill_direct(bigint, uuid, text, date, date, text, jsonb) to authenticated;

commit;
