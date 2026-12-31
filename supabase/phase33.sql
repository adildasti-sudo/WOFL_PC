-- Phase 33: split payroll transfers by component.
-- A positive Bonus / adjustment is a separate payable transfer line with its
-- own reference, while the base salary remains a separate line. Existing
-- payment evidence is retained and defaults to Salary.

begin;

alter table public.pay_lines
  add column if not exists payment_kind text not null default 'Salary',
  add column if not exists transfer_ref text;

do $$
begin
  alter table public.pay_lines drop constraint if exists pay_lines_payment_kind_check;
  alter table public.pay_lines add constraint pay_lines_payment_kind_check
    check (payment_kind in ('Salary', 'Bonus / adjustment', 'Other'));
  alter table public.pay_lines drop constraint if exists pay_lines_bonus_transfer_check;
  alter table public.pay_lines add constraint pay_lines_bonus_transfer_check
    check (payment_kind <> 'Bonus / adjustment' or method = 'Bank transfer');
  alter table public.pay_lines drop constraint if exists pay_lines_payslip_id_batch_key;
exception when undefined_object then null;
end $$;

create unique index if not exists pay_lines_slip_batch_kind_uq
  on public.pay_lines(payslip_id, batch, payment_kind);
create index if not exists pay_lines_transfer_ref_idx
  on public.pay_lines(transfer_ref)
  where transfer_ref is not null;

-- p_lines accepts one or more component lines for the same payslip. The
-- client sends Salary and Bonus / adjustment separately when a bonus exists;
-- the function supplies deterministic bank references when one is omitted.
create or replace function public.pay_batch_create(p_period date, p_run text, p_lines jsonb) returns int
language plpgsql set search_path=public as $$
declare
  n int;
  made int;
begin
  perform pg_advisory_xact_lock(hashtext('pay_batch'||p_period||p_run));
  select coalesce(max(batch),0)+1 into n from pay_lines where period=p_period and run=p_run;

  insert into pay_lines(payslip_id,batch,method,amount,payment_kind,transfer_ref)
  select s.id,
         n,
         x.method,
         x.amount,
         coalesce(nullif(x.payment_kind, ''), 'Salary'),
         coalesce(nullif(x.transfer_ref, ''),
           'PAY-' || to_char(p_period, 'YYMM') || '-B' || n || '-' ||
           regexp_replace(s.employee_code, '[^A-Za-z0-9]+', '', 'g') || '-' ||
           case coalesce(nullif(x.payment_kind, ''), 'Salary')
             when 'Bonus / adjustment' then 'BONUS'
             when 'Other' then 'OTHER'
             else 'SAL'
           end)
    from jsonb_to_recordset(p_lines) as x(
      payslip_id uuid,
      method text,
      amount numeric,
      payment_kind text,
      transfer_ref text
    )
    join payslips s on s.id=x.payslip_id and s.period=p_period and s.run=p_run;
  get diagnostics made = row_count;
  if made=0 or made<>jsonb_array_length(p_lines) then
    raise exception 'Choose payslips from this pay run';
  end if;
  return n;
end;
$$;

revoke all on function public.pay_batch_create(date,text,jsonb) from public, anon;
grant execute on function public.pay_batch_create(date,text,jsonb) to authenticated;

commit;
