-- Startup query indexes and API privilege cleanup.
-- Safe to apply more than once.

create index if not exists pay_employees_employee_name_id_idx
  on public.pay_employees (employee_name, id);
create index if not exists payslips_period_id_idx
  on public.payslips (period, id);
create index if not exists pay_leave_year_no_id_idx
  on public.pay_leave (year_no, id);
create index if not exists pay_lines_created_at_id_idx
  on public.pay_lines (created_at, id);

-- Trigger functions are invoked by their triggers, never through PostgREST RPC.
-- Remove inherited execution from browser roles while preserving trigger execution.
revoke all on function public.apply_item_request() from public, anon;
revoke all on function public.block_duplicate_invoice() from public, anon;
revoke all on function public.check_active_category() from public, anon;
revoke all on function public.check_entry_rules() from public, anon;
revoke all on function public.check_line_items() from public, anon;
revoke all on function public.check_vendor_vat() from public, anon;
revoke all on function public.compute_line_items() from public, anon;
revoke all on function public.flag_price() from public, anon;
revoke all on function public.guard_profile_access() from public, anon;
revoke all on function public.guard_txn() from public, anon;
revoke all on function public.handle_new_user() from public, anon;
revoke all on function public.lock_company_payment() from public, anon;
revoke all on function public.log_master_change() from public, anon;
revoke all on function public.prevent_closed_period_changes() from public, anon;
revoke all on function public.record_corrections() from public, anon;

-- These two helpers are required by authenticated RLS policies.
revoke all on function public.is_admin() from public, anon;
grant execute on function public.is_admin() to authenticated;
revoke all on function public.is_approved() from public, anon;
grant execute on function public.is_approved() to authenticated;

-- Fix the mutable search paths reported by the database linter. Built-ins remain
-- available through pg_catalog; these functions do not need a writable schema path.
alter function public.check_vendor_trn() set search_path = '';
alter function public.history_is_permanent() set search_path = '';
alter function public.item_needs_category() set search_path = '';
alter function public.ping() set search_path = '';
alter function public.touch_updated_at() set search_path = '';

-- Evaluate auth helpers once per policy statement instead of once per row.
do $$
declare
  p record;
  using_expr text;
  check_expr text;
  command text;
begin
  for p in
    select schemaname, tablename, policyname, qual, with_check
    from pg_policies
    where schemaname = 'public'
      and (coalesce(qual, '') ~* 'auth\.(uid|jwt|role)\(\)'
        or coalesce(with_check, '') ~* 'auth\.(uid|jwt|role)\(\)')
  loop
    using_expr := p.qual;
    check_expr := p.with_check;
    if using_expr is not null then
      if using_expr !~* '\([[:space:]]*select[[:space:]]+auth.uid\(' then using_expr := replace(using_expr, 'auth.uid()', '(select auth.uid())'); end if;
      if using_expr !~* '\([[:space:]]*select[[:space:]]+auth.jwt\(' then using_expr := replace(using_expr, 'auth.jwt()', '(select auth.jwt())'); end if;
      if using_expr !~* '\([[:space:]]*select[[:space:]]+auth.role\(' then using_expr := replace(using_expr, 'auth.role()', '(select auth.role())'); end if;
    end if;
    if check_expr is not null then
      if check_expr !~* '\([[:space:]]*select[[:space:]]+auth.uid\(' then check_expr := replace(check_expr, 'auth.uid()', '(select auth.uid())'); end if;
      if check_expr !~* '\([[:space:]]*select[[:space:]]+auth.jwt\(' then check_expr := replace(check_expr, 'auth.jwt()', '(select auth.jwt())'); end if;
      if check_expr !~* '\([[:space:]]*select[[:space:]]+auth.role\(' then check_expr := replace(check_expr, 'auth.role()', '(select auth.role())'); end if;
    end if;
    command := format('alter policy %I on %I.%I', p.policyname, p.schemaname, p.tablename);
    if using_expr is not null then command := command || format(' using (%s)', using_expr); end if;
    if check_expr is not null then command := command || format(' with check (%s)', check_expr); end if;
    execute command;
  end loop;
end $$;
