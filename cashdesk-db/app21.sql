-- Cash Desk read-path indexes and function grants.
-- Safe to apply more than once.

create index if not exists cd_sales_day_id_idx on public.cd_sales (day, id);
create index if not exists cd_bank_day_id_idx on public.cd_bank (day, id);
create index if not exists cd_suppliers_day_id_idx on public.cd_suppliers (day, id);
create index if not exists cd_bills_day_id_idx on public.cd_bills (day, id);
create index if not exists cd_cheques_day_id_idx on public.cd_cheques (day, id);
create index if not exists cd_pos_day_id_idx on public.cd_pos (day, id);
create index if not exists cd_budget_day_id_idx on public.cd_budget (day, id);
create index if not exists cd_plan_day_id_idx on public.cd_plan (day, id);
create index if not exists cd_owed_day_id_idx on public.cd_owed (day, id);
create index if not exists cd_statements_day_id_idx on public.cd_statements (day, id);
create index if not exists cd_bank_plan_id_idx on public.cd_bank (plan_id);
create index if not exists cd_bills_credit_of_idx on public.cd_bills (credit_of);
create index if not exists cd_bills_po_no_idx on public.cd_bills (po_no);
create index if not exists cd_bills_supplier_idx on public.cd_bills (supplier);
create index if not exists cd_pos_supplier_idx on public.cd_pos (supplier);
create index if not exists cd_history_unreviewed_id_idx
  on public.cd_history (id desc) where reviewed_at is null;

-- This helper reads only the caller's own cashdesk_admins row, which is already
-- protected by the own_row policy. Invoker rights preserve that policy boundary.
create or replace function public.is_cashdesk_admin() returns boolean
language sql stable security invoker set search_path = '' as
$$ select exists (select 1 from public.cashdesk_admins where user_id = auth.uid()) $$;
revoke all on function public.is_cashdesk_admin() from public, anon;
grant execute on function public.is_cashdesk_admin() to authenticated;

-- Audit logging is trigger-only and has no direct client RPC use.
revoke all on function public.cd_log() from public, anon;

-- Apply the Supabase RLS init-plan pattern to this project's own-row policy.
alter policy own_row on public.cashdesk_admins
  using (user_id = (select auth.uid()));
