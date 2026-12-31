-- WOFL ERP: cashiers may attach bank and cheque evidence.
-- Additive permission-only migration; no transaction rows are changed.

begin;

insert into core.role_permissions (role_code, permission_code)
select 'cashier', 'attachments.manage'
where exists (select 1 from core.roles where code = 'cashier')
on conflict do nothing;

commit;
