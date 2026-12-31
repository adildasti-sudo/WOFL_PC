-- WOFL ERP vendor payment allocation.
-- Existing bank and cheque rows are used as payment evidence; this table adds
-- stable bill links and over-allocation controls without copying the payment.

begin;

create table if not exists fin.bill_payment_allocations (
  id uuid primary key default gen_random_uuid(),
  vendor_bill_id uuid not null references procurement.vendor_bills(id) on delete restrict,
  bank_id bigint references public.cd_bank(id) on delete restrict,
  cheque_id bigint references public.cd_cheques(id) on delete restrict,
  paid_on date not null default current_date,
  amount numeric(14,2) not null check (amount > 0),
  status text not null default 'allocated' check (status in ('allocated','void')),
  notes text not null default '',
  created_by uuid not null references auth.users(id) on delete restrict,
  voided_at timestamptz,
  voided_by uuid references auth.users(id) on delete set null,
  void_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (num_nonnulls(bank_id, cheque_id) = 1)
);

create index if not exists fin_bill_payment_alloc_bill_idx on fin.bill_payment_allocations(vendor_bill_id, status, paid_on desc);
create index if not exists fin_bill_payment_alloc_bank_idx on fin.bill_payment_allocations(bank_id, status);
create index if not exists fin_bill_payment_alloc_cheque_idx on fin.bill_payment_allocations(cheque_id, status);

create or replace function fin.touch_bill_payment_updated_at()
returns trigger language plpgsql set search_path = fin, public as $$
begin new.updated_at = clock_timestamp(); return new; end;
$$;
drop trigger if exists touch_bill_payment_allocations on fin.bill_payment_allocations;
create trigger touch_bill_payment_allocations before update on fin.bill_payment_allocations
for each row execute function fin.touch_bill_payment_updated_at();

create or replace function fin.allocate_bill_payment(
  p_vendor_bill_id uuid,
  p_bank_id bigint default null,
  p_cheque_id bigint default null,
  p_paid_on date default current_date,
  p_amount numeric default null,
  p_notes text default null
)
returns fin.bill_payment_allocations
language plpgsql
security definer
set search_path = fin, procurement, core, public
as $$
declare
  b procurement.vendor_bills;
  a fin.bill_payment_allocations;
  instrument numeric(14,2);
  used numeric(14,2);
  bill_used numeric(14,2);
begin
  if auth.uid() is null then raise exception 'Sign-in is required.' using errcode = '42501'; end if;
  if not core.has_permission('finance.post') then raise exception 'You do not have permission to allocate vendor payments.' using errcode = '42501'; end if;
  if num_nonnulls(p_bank_id, p_cheque_id) <> 1 or p_amount is null or p_amount <= 0 then raise exception 'Choose exactly one bank or cheque payment and enter a positive amount.' using errcode = '22023'; end if;
  select * into b from procurement.vendor_bills where id = p_vendor_bill_id for update;
  if not found then raise exception 'Vendor bill not found.' using errcode = 'P0002'; end if;
  if b.status <> 'posted' then raise exception 'Only a posted vendor bill can receive a payment allocation.' using errcode = '22023'; end if;
  select coalesce(sum(amount), 0) into bill_used from fin.bill_payment_allocations where vendor_bill_id = b.id and status = 'allocated';
  if bill_used + p_amount > b.total_amount + 0.005 then raise exception 'Payment exceeds the vendor bill outstanding balance.' using errcode = '22023'; end if;
  if p_bank_id is not null then
    select coalesce(money_out, 0) into instrument from public.cd_bank where id = p_bank_id;
    if instrument is null then raise exception 'Bank transaction not found.' using errcode = 'P0002'; end if;
    if instrument <= 0 then raise exception 'Choose a bank transaction with money out.' using errcode = '22023'; end if;
    select coalesce(sum(amount), 0) into used from fin.bill_payment_allocations where bank_id = p_bank_id and status = 'allocated';
  else
    select amount into instrument from public.cd_cheques where id = p_cheque_id and status not in ('Returned', 'Cancelled');
    if instrument is null then raise exception 'Cheque not found or it is returned/cancelled.' using errcode = 'P0002'; end if;
    select coalesce(sum(amount), 0) into used from fin.bill_payment_allocations where cheque_id = p_cheque_id and status = 'allocated';
  end if;
  if used + p_amount > instrument + 0.005 then raise exception 'Payment exceeds the source bank or cheque amount.' using errcode = '22023'; end if;
  insert into fin.bill_payment_allocations(vendor_bill_id, bank_id, cheque_id, paid_on, amount, notes, created_by)
  values (b.id, p_bank_id, p_cheque_id, coalesce(p_paid_on, current_date), round(p_amount, 2), coalesce(p_notes, ''), auth.uid()) returning * into a;
  insert into core.audit_log(actor_user_id, action, entity_schema, entity_table, entity_id, after_data)
  values (auth.uid(), 'ALLOCATE', 'fin', 'bill_payment_allocations', a.id::text, to_jsonb(a));
  return a;
end;
$$;

create or replace function fin.void_bill_payment(p_allocation_id uuid, p_reason text)
returns fin.bill_payment_allocations
language plpgsql
security definer
set search_path = fin, core, public
as $$
declare a fin.bill_payment_allocations;
begin
  if auth.uid() is null then raise exception 'Sign-in is required.' using errcode = '42501'; end if;
  if not core.has_permission('finance.post') then raise exception 'You do not have permission to void payment allocations.' using errcode = '42501'; end if;
  if nullif(btrim(p_reason), '') is null then raise exception 'Enter a reason for voiding this allocation.' using errcode = '22023'; end if;
  select * into a from fin.bill_payment_allocations where id = p_allocation_id for update;
  if not found then raise exception 'Payment allocation not found.' using errcode = 'P0002'; end if;
  if a.status <> 'allocated' then raise exception 'Only an active allocation can be voided.' using errcode = '22023'; end if;
  update fin.bill_payment_allocations set status = 'void', voided_at = clock_timestamp(), voided_by = auth.uid(), void_reason = btrim(p_reason), updated_at = clock_timestamp() where id = a.id returning * into a;
  insert into core.audit_log(actor_user_id, action, entity_schema, entity_table, entity_id, after_data, metadata)
  values (auth.uid(), 'VOID', 'fin', 'bill_payment_allocations', a.id::text, to_jsonb(a), jsonb_build_object('reason', a.void_reason));
  return a;
end;
$$;

create or replace view fin.bill_payment_status
with (security_invoker = true)
as
select b.id as vendor_bill_id, b.invoice_no, b.vendor_id, b.branch_id, b.status,
       b.total_amount, coalesce(sum(case when a.status = 'allocated' then a.amount else 0 end), 0)::numeric(14,2) as paid_amount,
       (b.total_amount - coalesce(sum(case when a.status = 'allocated' then a.amount else 0 end), 0))::numeric(14,2) as outstanding_amount,
       case when coalesce(sum(case when a.status = 'allocated' then a.amount else 0 end), 0) >= b.total_amount then 'Paid'
            when coalesce(sum(case when a.status = 'allocated' then a.amount else 0 end), 0) > 0 then 'Part paid'
            else 'Unpaid' end as payment_state
from procurement.vendor_bills b
left join fin.bill_payment_allocations a on a.vendor_bill_id = b.id
group by b.id;

alter table fin.bill_payment_allocations enable row level security;
grant usage on schema fin to authenticated;
grant select on fin.bill_payment_allocations, fin.bill_payment_status to authenticated;
grant execute on function fin.allocate_bill_payment(uuid, bigint, bigint, date, numeric, text), fin.void_bill_payment(uuid, text) to authenticated;

drop policy if exists bill_payment_allocations_read on fin.bill_payment_allocations;
create policy bill_payment_allocations_read on fin.bill_payment_allocations for select to authenticated using (created_by = auth.uid() or core.has_permission('finance.view') or core.has_permission('audit.view'));

commit;
