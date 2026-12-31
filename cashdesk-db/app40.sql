-- WOFL ERP private document evidence storage.
-- The metadata remains in core.attachments; files live in a private bucket.

begin;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'erp-documents',
  'erp-documents',
  false,
  15728640,
  array['application/pdf', 'image/png', 'image/jpeg', 'image/webp', 'text/csv',
        'application/vnd.ms-excel', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document']
)
on conflict (id) do update set
  name = excluded.name,
  public = false,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

insert into core.role_permissions (role_code, permission_code)
select r.code, 'attachments.manage'
from core.roles r
where r.code in ('finance_manager', 'accountant', 'procurement_officer', 'branch_manager')
on conflict do nothing;

drop policy if exists erp_documents_read on storage.objects;
create policy erp_documents_read on storage.objects for select to authenticated
  using (bucket_id = 'erp-documents' and core.has_permission('attachments.manage'));

drop policy if exists erp_documents_insert on storage.objects;
create policy erp_documents_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'erp-documents' and core.has_permission('attachments.manage'));

-- Evidence is append-only. There is intentionally no update or delete policy.

commit;
