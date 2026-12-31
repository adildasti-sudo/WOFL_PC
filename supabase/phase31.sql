-- Phase 31: protect payroll evidence after a payslip is paid or batched.
-- Run after phase30.sql in the Petty Cash project. This is deliberately
-- additive: unpaid, unbatched draft payslips can still be removed, while any
-- payslip that has a payment line becomes an immutable payroll record.

begin;

create or replace function public.prevent_paid_payslip_delete()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if old.paid_at is not null
     or exists (select 1 from public.pay_lines l where l.payslip_id = old.id) then
    raise exception 'This payslip has payment evidence and cannot be deleted. Reverse or correct the payment batch instead.'
      using errcode = '23514';
  end if;
  return old;
end;
$$;

drop trigger if exists prevent_paid_payslip_delete on public.payslips;
create trigger prevent_paid_payslip_delete
before delete on public.payslips
for each row execute function public.prevent_paid_payslip_delete();

commit;
