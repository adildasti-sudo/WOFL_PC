-- WOFL ERP procurement view compatibility fix.
-- The Finance Desk UI sorts bill-match rows by invoice date; expose the source
-- bill dates without changing any bill or receipt records.

begin;

drop view if exists procurement.bill_match_status;

create view procurement.bill_match_status
with (security_invoker = true)
as
select b.id as vendor_bill_id, b.invoice_no, b.invoice_date, b.due_date,
       b.purchase_order_id, b.vendor_id, b.branch_id, b.status,
       b.subtotal, b.vat_amount, b.total_amount,
       coalesce(sum(bl.quantity), 0)::numeric(14,3) as billed_qty,
       coalesce(sum(bl.quantity * bl.unit_price), 0)::numeric(14,2) as billed_net,
       coalesce(sum(coalesce(received.received_qty, 0)), 0)::numeric(14,3) as received_qty,
       case when coalesce(sum(bl.quantity), 0) <= coalesce(sum(coalesce(received.received_qty, 0)), 0)
            then 'Matched to receipts' else 'Receipt variance' end as match_state
from procurement.vendor_bills b
left join procurement.vendor_bill_lines bl on bl.vendor_bill_id = b.id
left join (
  select grl.purchase_order_line_id, sum(grl.quantity_received) as received_qty
  from procurement.goods_receipt_lines grl
  join procurement.goods_receipts gr on gr.id = grl.receipt_id and gr.status = 'confirmed'
  group by grl.purchase_order_line_id
) received on received.purchase_order_line_id = bl.purchase_order_line_id
group by b.id, b.invoice_date, b.due_date;

grant select on procurement.bill_match_status to authenticated;

commit;
