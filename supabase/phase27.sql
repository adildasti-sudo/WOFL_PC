-- Collapse permissive policies that apply to the same command.
-- Each replacement keeps the prior policies' OR conditions in one policy.

-- company_read exactly duplicated the SELECT access already granted by company_write (ALL).
drop policy if exists company_read on public.company;

drop policy if exists admin_all on public.item_requests;
drop policy if exists ask on public.item_requests;
drop policy if exists own on public.item_requests;
drop policy if exists item_requests_read on public.item_requests;
drop policy if exists item_requests_insert on public.item_requests;
drop policy if exists item_requests_update on public.item_requests;
drop policy if exists item_requests_delete on public.item_requests;
create policy item_requests_read on public.item_requests for select to authenticated
  using (public.is_admin() or created_by = (select auth.uid()));
create policy item_requests_insert on public.item_requests for insert to authenticated
  with check (public.is_admin() or (public.is_approved() and created_by = (select auth.uid()) and status = 'pending'));
create policy item_requests_update on public.item_requests for update to authenticated
  using (public.is_admin()) with check (public.is_admin());
create policy item_requests_delete on public.item_requests for delete to authenticated
  using (public.is_admin());

drop policy if exists admin_all on public.payslips;
drop policy if exists own_sent on public.payslips;
drop policy if exists payslips_read on public.payslips;
drop policy if exists payslips_insert on public.payslips;
drop policy if exists payslips_update on public.payslips;
drop policy if exists payslips_delete on public.payslips;
create policy payslips_read on public.payslips for select to authenticated
  using (public.is_admin() or (recipient = (select auth.uid()) and published_at is not null));
create policy payslips_insert on public.payslips for insert to authenticated
  with check (public.is_admin());
create policy payslips_update on public.payslips for update to authenticated
  using (public.is_admin()) with check (public.is_admin());
create policy payslips_delete on public.payslips for delete to authenticated
  using (public.is_admin());

drop policy if exists admin_all on public.user_categories;
drop policy if exists own on public.user_categories;
drop policy if exists user_categories_read on public.user_categories;
drop policy if exists user_categories_insert on public.user_categories;
drop policy if exists user_categories_update on public.user_categories;
drop policy if exists user_categories_delete on public.user_categories;
create policy user_categories_read on public.user_categories for select to authenticated
  using (public.is_admin() or user_id = (select auth.uid()));
create policy user_categories_insert on public.user_categories for insert to authenticated
  with check (public.is_admin());
create policy user_categories_update on public.user_categories for update to authenticated
  using (public.is_admin()) with check (public.is_admin());
create policy user_categories_delete on public.user_categories for delete to authenticated
  using (public.is_admin());

drop policy if exists vendors_admin_manage on public.vendors;
drop policy if exists vendors_read on public.vendors;
drop policy if exists vendors_select on public.vendors;
drop policy if exists vendors_insert on public.vendors;
drop policy if exists vendors_update on public.vendors;
drop policy if exists vendors_delete on public.vendors;
create policy vendors_select on public.vendors for select to authenticated
  using (public.is_admin() or (active and public.is_approved()));
create policy vendors_insert on public.vendors for insert to authenticated
  with check (public.is_admin());
create policy vendors_update on public.vendors for update to authenticated
  using (public.is_admin()) with check (public.is_admin());
create policy vendors_delete on public.vendors for delete to authenticated
  using (public.is_admin());

drop policy if exists admin_all on public.wofl_rules;
drop policy if exists read_all on public.wofl_rules;
drop policy if exists wofl_rules_select on public.wofl_rules;
drop policy if exists wofl_rules_insert on public.wofl_rules;
drop policy if exists wofl_rules_update on public.wofl_rules;
drop policy if exists wofl_rules_delete on public.wofl_rules;
create policy wofl_rules_select on public.wofl_rules for select to authenticated
  using (public.is_admin() or public.is_approved());
create policy wofl_rules_insert on public.wofl_rules for insert to authenticated
  with check (public.is_admin());
create policy wofl_rules_update on public.wofl_rules for update to authenticated
  using (public.is_admin()) with check (public.is_admin());
create policy wofl_rules_delete on public.wofl_rules for delete to authenticated
  using (public.is_admin());
