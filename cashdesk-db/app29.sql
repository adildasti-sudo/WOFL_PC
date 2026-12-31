-- WOFL ERP procurement request workflow.
-- This is the first normalized procurement document. It deliberately does not
-- create stock quantities: requests capture expected cost and price evidence,
-- while the existing Finance Desk bill remains the payable source of truth.

begin;

create table if not exists procurement.purchase_requests (
  id uuid primary key default gen_random_uuid(),
  request_no text not null unique,
  vendor_id bigint references public.cd_suppliers(id) on delete restrict,
  branch_id uuid references core.branches(id) on delete restrict,
  requested_by uuid not null references auth.users(id) on delete restrict,
  required_by date,
  status text not null default 'submitted' check (status in ('draft','submitted','approved','rejected','cancelled')),
  notes text not null default '',
  subtotal numeric(14,2) not null default 0 check (subtotal >= 0),
  vat_amount numeric(14,2) not null default 0 check (vat_amount >= 0),
  total_amount numeric(14,2) not null default 0 check (total_amount >= 0),
  approved_at timestamptz,
  approved_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists procurement.purchase_request_lines (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references procurement.purchase_requests(id) on delete cascade,
  line_no integer not null check (line_no > 0),
  item_label text not null,
  description text not null default '',
  quantity numeric(14,3) not null check (quantity > 0),
  unit text not null default 'each',
  estimated_unit_price numeric(14,4) not null check (estimated_unit_price >= 0),
  vat_rate numeric(5,2) not null default 5 check (vat_rate between 0 and 100),
  net_amount numeric(14,2) not null check (net_amount >= 0),
  vat_amount numeric(14,2) not null check (vat_amount >= 0),
  account_id uuid references acct.accounts(id) on delete restrict,
  created_at timestamptz not null default now(),
  unique (request_id, line_no)
);

create index if not exists procurement_purchase_requests_status_idx
  on procurement.purchase_requests(status, created_at desc);
create index if not exists procurement_purchase_requests_branch_idx
  on procurement.purchase_requests(branch_id, status, created_at desc);
create index if not exists procurement_purchase_requests_vendor_idx
  on procurement.purchase_requests(vendor_id, created_at desc);
create index if not exists procurement_purchase_request_lines_request_idx
  on procurement.purchase_request_lines(request_id, line_no);

create or replace function procurement.touch_purchase_request_updated_at()
returns trigger language plpgsql set search_path = procurement, public as $$
begin
  new.updated_at = clock_timestamp();
  return new;
end;
$$;

drop trigger if exists touch_purchase_requests on procurement.purchase_requests;
create trigger touch_purchase_requests before update on procurement.purchase_requests
for each row execute function procurement.touch_purchase_request_updated_at();

create or replace function procurement.submit_purchase_request(
  p_vendor_id bigint default null,
  p_branch_id uuid default null,
  p_required_by date default null,
  p_notes text default null,
  p_lines jsonb default '[]'::jsonb
)
returns procurement.purchase_requests
language plpgsql
security definer
set search_path = procurement, core, public
as $$
declare
  r procurement.purchase_requests;
  n bigint;
  line_count integer;
  sub numeric(14,2);
  vat numeric(14,2);
begin
  if auth.uid() is null then raise exception 'Sign-in is required.' using errcode = '42501'; end if;
  if not core.has_permission('procurement.create') then
    raise exception 'You do not have permission to create procurement requests.' using errcode = '42501';
  end if;
  if jsonb_typeof(coalesce(p_lines, '[]'::jsonb)) <> 'array' then
    raise exception 'Request lines must be an array.' using errcode = '22023';
  end if;
  select count(*) into line_count
  from jsonb_to_recordset(coalesce(p_lines, '[]'::jsonb)) as x(item_label text, description text, quantity numeric, unit text, unit_price numeric, vat_rate numeric, account_id uuid)
  where nullif(btrim(coalesce(x.item_label, '')), '') is not null;
  if line_count = 0 then raise exception 'Add at least one request line.' using errcode = '22023'; end if;
  if p_branch_id is not null and not exists (select 1 from core.branches where id = p_branch_id and active) then
    raise exception 'Choose an active branch.' using errcode = '22023';
  end if;
  if p_vendor_id is not null and not exists (select 1 from public.cd_suppliers where id = p_vendor_id and coalesce(active, true)) then
    raise exception 'Choose an active vendor.' using errcode = '22023';
  end if;
  if exists (
    select 1 from jsonb_to_recordset(coalesce(p_lines, '[]'::jsonb)) as x(item_label text, description text, quantity numeric, unit text, unit_price numeric, vat_rate numeric, account_id uuid)
    where nullif(btrim(coalesce(x.item_label, '')), '') is null or coalesce(x.quantity, 0) <= 0
       or coalesce(x.unit_price, -1) < 0 or coalesce(x.vat_rate, 5) not between 0 and 100
  ) then raise exception 'Every line needs an item, positive quantity, non-negative price and VAT from 0 to 100.' using errcode = '22023'; end if;
  if exists (
    select 1 from jsonb_to_recordset(coalesce(p_lines, '[]'::jsonb)) as x(item_label text, description text, quantity numeric, unit text, unit_price numeric, vat_rate numeric, account_id uuid)
    where x.account_id is not null and not exists (select 1 from acct.accounts a where a.id = x.account_id and a.active)
  ) then raise exception 'One or more accounts are not active.' using errcode = '22023'; end if;

  select coalesce(max(nullif(regexp_replace(request_no, '\D', '', 'g'), '')::bigint), 0) + 1 into n
  from procurement.purchase_requests
  where request_no like 'PR-' || to_char(current_date, 'YYYY') || '-%';
  sub := round(coalesce((select sum(round(x.quantity * x.unit_price, 2)) from jsonb_to_recordset(coalesce(p_lines, '[]'::jsonb)) as x(item_label text, description text, quantity numeric, unit text, unit_price numeric, vat_rate numeric, account_id uuid)), 0), 2);
  vat := round(coalesce((select sum(round(round(x.quantity * x.unit_price, 2) * coalesce(x.vat_rate, 5) / 100, 2)) from jsonb_to_recordset(coalesce(p_lines, '[]'::jsonb)) as x(item_label text, description text, quantity numeric, unit text, unit_price numeric, vat_rate numeric, account_id uuid)), 0), 2);
  insert into procurement.purchase_requests(request_no, vendor_id, branch_id, requested_by, required_by, notes, subtotal, vat_amount, total_amount)
  values ('PR-' || to_char(current_date, 'YYYY') || '-' || lpad(n::text, 4, '0'), p_vendor_id, p_branch_id, auth.uid(), p_required_by, coalesce(p_notes, ''), sub, vat, sub + vat)
  returning * into r;

  insert into procurement.purchase_request_lines(request_id, line_no, item_label, description, quantity, unit, estimated_unit_price, vat_rate, net_amount, vat_amount, account_id)
  select r.id, row_number() over (), btrim(x.item_label), coalesce(x.description, ''), x.quantity, coalesce(nullif(btrim(x.unit), ''), 'each'), x.unit_price, coalesce(x.vat_rate, 5),
         round(x.quantity * x.unit_price, 2), round(round(x.quantity * x.unit_price, 2) * coalesce(x.vat_rate, 5) / 100, 2), x.account_id
  from jsonb_to_recordset(coalesce(p_lines, '[]'::jsonb)) as x(item_label text, description text, quantity numeric, unit text, unit_price numeric, vat_rate numeric, account_id uuid);

  insert into core.approval_requests(document_type, document_id, amount, branch_id, requested_by, step_no)
  values ('purchase_request', r.id::text, r.total_amount, r.branch_id, r.requested_by, 1)
  on conflict (document_type, document_id, step_no) do update
    set amount = excluded.amount, branch_id = excluded.branch_id, requested_by = excluded.requested_by,
        status = case when core.approval_requests.status = 'cancelled' then 'pending' else core.approval_requests.status end,
        submitted_at = case when core.approval_requests.status = 'cancelled' then clock_timestamp() else core.approval_requests.submitted_at end,
        updated_at = clock_timestamp();
  insert into core.audit_log(actor_user_id, action, entity_schema, entity_table, entity_id, after_data)
  values (auth.uid(), 'SUBMIT', 'procurement', 'purchase_requests', r.id::text, to_jsonb(r));
  return r;
end;
$$;

create or replace function procurement.sync_purchase_request_approval()
returns trigger language plpgsql set search_path = procurement, core, public as $$
begin
  if new.document_type = 'purchase_request' and new.status is distinct from old.status then
    update procurement.purchase_requests
    set status = case new.status when 'approved' then 'approved' when 'rejected' then 'rejected' when 'cancelled' then 'cancelled' else status end,
        approved_at = case when new.status = 'approved' then coalesce(new.decided_at, clock_timestamp()) else approved_at end,
        approved_by = case when new.status = 'approved' then new.decided_by else approved_by end,
        updated_at = clock_timestamp()
    where id::text = new.document_id;
  end if;
  return new;
end;
$$;

drop trigger if exists sync_purchase_request_approval on core.approval_requests;
create trigger sync_purchase_request_approval after update on core.approval_requests
for each row execute function procurement.sync_purchase_request_approval();

alter table procurement.purchase_requests enable row level security;
alter table procurement.purchase_request_lines enable row level security;
grant select on procurement.purchase_requests, procurement.purchase_request_lines to authenticated;
grant execute on function procurement.submit_purchase_request(bigint, uuid, date, text, jsonb) to authenticated;

-- Procurement approvers need to see their own inbox even when they are not a
-- Finance Desk approver. Keep the existing maker, finance and auditor access.
drop policy if exists approval_requests_read on core.approval_requests;
create policy approval_requests_read on core.approval_requests for select to authenticated
  using (requested_by = auth.uid() or core.has_permission('finance.approve') or core.has_permission('procurement.approve') or core.has_permission('audit.view'));

drop policy if exists purchase_requests_read on procurement.purchase_requests;
create policy purchase_requests_read on procurement.purchase_requests for select to authenticated
  using (requested_by = auth.uid() or core.has_permission('procurement.view') or core.has_permission('procurement.approve') or core.has_permission('audit.view'));
drop policy if exists purchase_request_lines_read on procurement.purchase_request_lines;
create policy purchase_request_lines_read on procurement.purchase_request_lines for select to authenticated
  using (exists (select 1 from procurement.purchase_requests r where r.id = request_id and (r.requested_by = auth.uid() or core.has_permission('procurement.view') or core.has_permission('procurement.approve') or core.has_permission('audit.view'))));

revoke all on function procurement.touch_purchase_request_updated_at(), procurement.sync_purchase_request_approval() from public, anon, authenticated;

commit;
