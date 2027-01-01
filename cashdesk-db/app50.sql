-- Controlled edits for direct purchase orders.
-- A PO that has been received, billed, or created from the historical request
-- workflow is evidence and must not be rewritten in place.

begin;

create or replace function procurement.update_purchase_order_direct(
  p_order_id uuid,
  p_branch_id uuid default null,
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
  before_data jsonb;
  x record;
  n integer := 0;
  sub numeric(14,2) := 0;
  vat numeric(14,2) := 0;
begin
  if auth.uid() is null then raise exception 'Sign-in is required.' using errcode = '42501'; end if;
  if not core.has_permission('procurement.create') then raise exception 'You do not have permission to edit purchase orders.' using errcode = '42501'; end if;
  select * into o from procurement.purchase_orders where id = p_order_id for update;
  if not found then raise exception 'Purchase order not found.' using errcode = 'P0002'; end if;
  if o.request_id is not null then raise exception 'Purchase orders created from a request must be changed through the approval workflow.' using errcode = '22023'; end if;
  if o.status <> 'approved' then raise exception 'Only approved direct purchase orders can be edited.' using errcode = '22023'; end if;
  if exists (select 1 from procurement.goods_receipts where purchase_order_id = o.id and status <> 'cancelled') then
    raise exception 'This purchase order has receiving evidence and cannot be edited.' using errcode = '22023';
  end if;
  if exists (select 1 from procurement.vendor_bills where purchase_order_id = o.id and status not in ('rejected','cancelled','void')) then
    raise exception 'This purchase order has an active vendor bill and cannot be edited.' using errcode = '22023';
  end if;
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

  before_data := to_jsonb(o);
  delete from procurement.purchase_order_lines where purchase_order_id = o.id;
  insert into procurement.purchase_order_lines(purchase_order_id, line_no, item_label, description, quantity, unit, unit_price, vat_rate, net_amount, vat_amount, account_id)
  select o.id, row_number() over (), btrim(x.item_label), coalesce(x.description, ''), x.quantity, coalesce(nullif(btrim(x.unit), ''), 'each'), x.unit_price, x.vat_rate,
         round(x.quantity * x.unit_price, 2), round(round(x.quantity * x.unit_price, 2) * x.vat_rate / 100, 2), x.account_id
    from jsonb_to_recordset(coalesce(p_lines, '[]'::jsonb)) as x(item_label text, description text, quantity numeric, unit text, unit_price numeric, vat_rate numeric, account_id uuid);
  update procurement.purchase_orders
     set branch_id = p_branch_id,
         required_by = p_required_by,
         notes = coalesce(p_notes, ''),
         subtotal = round(sub, 2),
         vat_amount = round(vat, 2),
         total_amount = round(sub + vat, 2)
   where id = o.id
  returning * into o;
  insert into core.audit_log(actor_user_id, action, entity_schema, entity_table, entity_id, before_data, after_data, metadata)
  values (auth.uid(), 'UPDATE', 'procurement', 'purchase_orders', o.id::text, before_data, to_jsonb(o), jsonb_build_object('direct', true, 'line_count', n));
  return o;
end;
$$;

grant execute on function procurement.update_purchase_order_direct(uuid, uuid, date, text, jsonb) to authenticated;

commit;
