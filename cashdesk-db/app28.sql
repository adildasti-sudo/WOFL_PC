-- WOFL ERP approval inbox and decision audit.
-- Rules remain configurable; source modules can submit requests when their
-- document workflow is enabled.

begin;

create table if not exists core.approval_requests (
  id uuid primary key default gen_random_uuid(),
  document_type text not null check (document_type in ('bill','payment','purchase_request','purchase_order','journal','payroll','petty_topup','petty_claim')),
  document_id text not null,
  amount numeric(14,2) not null default 0 check (amount >= 0),
  branch_id uuid references core.branches(id) on delete restrict,
  requested_by uuid not null references auth.users(id) on delete restrict,
  status text not null default 'pending' check (status in ('pending','approved','rejected','cancelled')),
  step_no integer not null default 1 check (step_no > 0),
  submitted_at timestamptz not null default now(),
  decided_at timestamptz,
  decided_by uuid references auth.users(id) on delete set null,
  decision_note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (document_type, document_id, step_no)
);
create index if not exists core_approval_requests_status_idx on core.approval_requests(status, submitted_at desc);
create index if not exists core_approval_requests_branch_idx on core.approval_requests(branch_id, status);

create or replace function core.submit_approval(
  p_document_type text,
  p_document_id text,
  p_amount numeric default 0,
  p_branch_id uuid default null,
  p_step_no integer default 1
)
returns core.approval_requests
language plpgsql
security definer
set search_path = core, public
as $$
declare r core.approval_requests;
begin
  if auth.uid() is null then raise exception 'Sign-in is required.' using errcode = '42501'; end if;
  if not core.has_permission('finance.post') then raise exception 'You do not have permission to submit approvals.' using errcode = '42501'; end if;
  if nullif(btrim(p_document_id), '') is null or coalesce(p_amount, 0) < 0 then raise exception 'Document and non-negative amount are required.' using errcode = '22023'; end if;
  insert into core.approval_requests(document_type, document_id, amount, branch_id, requested_by, step_no)
  values (p_document_type, btrim(p_document_id), round(coalesce(p_amount, 0), 2), p_branch_id, auth.uid(), greatest(1, coalesce(p_step_no, 1)))
  on conflict (document_type, document_id, step_no) do update
    set amount = excluded.amount, branch_id = excluded.branch_id, requested_by = excluded.requested_by,
        status = case when core.approval_requests.status = 'cancelled' then 'pending' else core.approval_requests.status end,
        submitted_at = case when core.approval_requests.status = 'cancelled' then clock_timestamp() else core.approval_requests.submitted_at end,
        updated_at = clock_timestamp()
  returning * into r;
  return r;
end;
$$;

create or replace function core.decide_approval(p_request_id uuid, p_decision text, p_note text default null)
returns core.approval_requests
language plpgsql
security definer
set search_path = core, public
as $$
declare r core.approval_requests; rule core.approval_rules; allowed boolean := false;
begin
  if auth.uid() is null then raise exception 'Sign-in is required.' using errcode = '42501'; end if;
  if p_decision not in ('approved','rejected') then raise exception 'Decision must be approved or rejected.' using errcode = '22023'; end if;
  select * into r from core.approval_requests where id = p_request_id for update;
  if not found then raise exception 'Approval request not found.' using errcode = 'P0002'; end if;
  if r.status <> 'pending' then raise exception 'This request has already been decided.' using errcode = '22023'; end if;
  if r.requested_by = auth.uid() then raise exception 'The maker cannot approve their own request.' using errcode = '42501'; end if;
  if exists (select 1 from public.cashdesk_admins a where a.user_id = auth.uid()) then
    allowed := true;
  else
    select ar.* into rule from core.approval_rules ar
    where ar.active and ar.document_type = r.document_type and r.amount >= ar.min_amount
      and (ar.max_amount is null or r.amount <= ar.max_amount)
      and (ar.branch_id is null or ar.branch_id = r.branch_id)
      and ar.sequence_no = r.step_no
    order by (ar.branch_id is not null) desc, ar.min_amount desc limit 1;
    allowed := rule.id is not null and exists (
      select 1 from core.user_roles ur where ur.user_id = auth.uid() and ur.role_code = rule.approver_role and ur.active
    );
  end if;
  if not allowed then raise exception 'You are not an approver for this request.' using errcode = '42501'; end if;
  update core.approval_requests
     set status = p_decision, decided_at = clock_timestamp(), decided_by = auth.uid(), decision_note = nullif(btrim(p_note), ''), updated_at = clock_timestamp()
   where id = r.id
   returning * into r;
  insert into core.audit_log(actor_user_id, action, entity_schema, entity_table, entity_id, after_data, metadata)
  values (auth.uid(), upper(p_decision), 'core', 'approval_requests', r.id::text, to_jsonb(r), jsonb_build_object('document_type', r.document_type, 'document_id', r.document_id));
  return r;
end;
$$;

create or replace function core.cancel_approval(p_request_id uuid, p_note text default null)
returns core.approval_requests
language plpgsql
security definer
set search_path = core, public
as $$
declare r core.approval_requests;
begin
  if auth.uid() is null then raise exception 'Sign-in is required.' using errcode = '42501'; end if;
  select * into r from core.approval_requests where id = p_request_id for update;
  if not found or r.requested_by <> auth.uid() then raise exception 'Only the maker can cancel this request.' using errcode = '42501'; end if;
  if r.status <> 'pending' then raise exception 'Only pending requests can be cancelled.' using errcode = '22023'; end if;
  update core.approval_requests set status = 'cancelled', decision_note = nullif(btrim(p_note), ''), updated_at = clock_timestamp() where id = r.id returning * into r;
  return r;
end;
$$;

create or replace function core.touch_approval_updated_at()
returns trigger language plpgsql as $$ begin new.updated_at = clock_timestamp(); return new; end; $$;
drop trigger if exists touch_approval_requests on core.approval_requests;
create trigger touch_approval_requests before update on core.approval_requests for each row execute function core.touch_approval_updated_at();

alter table core.approval_requests enable row level security;
grant usage on schema core to authenticated;
grant select on core.approval_requests to authenticated;
drop policy if exists approval_requests_read on core.approval_requests;
create policy approval_requests_read on core.approval_requests for select to authenticated
  using (requested_by = auth.uid() or core.has_permission('finance.approve') or core.has_permission('audit.view'));

grant execute on function core.submit_approval(text,text,numeric,uuid,integer), core.decide_approval(uuid,text,text), core.cancel_approval(uuid,text) to authenticated;
revoke all on function core.touch_approval_updated_at() from public, anon, authenticated;

commit;
