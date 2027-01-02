-- WOFL procurement numbering fix.
-- app37/app52 used lpad(..., 4), which truncates values longer than four
-- characters. Once PO-2026-2026 existed, the next generated number became
-- PO-2026-2026 again and direct bills failed on the unique constraint.

begin;

create or replace function procurement.next_direct_po_no(p_day date)
returns text
language plpgsql
security definer
set search_path = procurement, public
as $$
declare
  v_year text := to_char(coalesce(p_day, current_date), 'YYYY');
  n bigint;
begin
  -- Serialize number allocation for a year so simultaneous bill/PO captures
  -- cannot select the same next suffix.
  perform pg_advisory_xact_lock(hashtext('wofl-direct-po-' || v_year));
  select coalesce(max((substring(po_no from '^PO-[0-9]{4}-([0-9]+)$'))::bigint), 0) + 1
    into n
    from procurement.purchase_orders
   where po_no ~ ('^PO-' || v_year || '-[0-9]+$');
  return 'PO-' || v_year || '-' || lpad(n::text, greatest(4, length(n::text)), '0');
end;
$$;

commit;
