-- Phase 25: salary payment batches and part payments. Run after phase24.sql and BEFORE releasing the matching app; safe to run again.
create table if not exists public.pay_lines(
  id uuid primary key default gen_random_uuid(),
  payslip_id uuid not null references public.payslips(id) on delete restrict,
  period date, run text,
  batch int not null check(batch>0),
  method text not null check(method in ('WPS','Cash','Bank transfer')),
  amount numeric(14,2) not null check(amount>0),
  paid_at date,
  created_at timestamptz not null default now(),
  unique(payslip_id,batch));
alter table public.pay_lines enable row level security;
drop policy if exists admin_all on public.pay_lines;
create policy admin_all on public.pay_lines for all to authenticated using(public.is_admin()) with check(public.is_admin());
grant select,insert,update,delete on public.pay_lines to authenticated;

-- a line never takes a payslip past its net pay, and a paid line is only changed by undoing it
create or replace function public.check_pay_line() returns trigger language plpgsql set search_path=public as $$
declare s public.payslips; used numeric;
begin
  if tg_op<>'INSERT' and old.paid_at is not null then
    if tg_op='DELETE' or (new.amount,new.method,new.payslip_id,new.batch) is distinct from (old.amount,old.method,old.payslip_id,old.batch) then
      raise exception 'Undo the payment before changing it'; end if;
  end if;
  if tg_op='DELETE' then return old; end if;
  select * into s from payslips where id=new.payslip_id for update;
  if tg_op='INSERT' and s.paid_at is not null then raise exception '% is already paid', s.employee_name; end if;
  if new.method='WPS' and s.employee_code ilike 'CASH-%' then raise exception '% is paid in cash, not WPS', s.employee_name; end if;
  select coalesce(sum(amount),0) into used from pay_lines where payslip_id=s.id and id<>new.id;
  if used+new.amount>s.net then raise exception '%: only % is left to pay', s.employee_name, s.net-used; end if;
  new.period:=s.period; new.run:=s.run;
  return new;
end $$;
drop trigger if exists check_pay_line on public.pay_lines;
create trigger check_pay_line before insert or update or delete on public.pay_lines for each row execute function public.check_pay_line();

-- the payslip is Paid only when its paid lines cover the net pay
create or replace function public.settle_pay_line() returns trigger language plpgsql set search_path=public as $$
declare slip uuid := case when tg_op='DELETE' then old.payslip_id else new.payslip_id end;
begin
  update payslips s set paid_at=(select case when sum(amount)>=s.net then max(paid_at) end from pay_lines where payslip_id=s.id and paid_at is not null)
  where s.id=slip;
  return null;
end $$;
drop trigger if exists settle_pay_line on public.pay_lines;
create trigger settle_pay_line after insert or update or delete on public.pay_lines for each row execute function public.settle_pay_line();

create or replace function public.check_payslip_lines() returns trigger language plpgsql set search_path=public as $$
declare used numeric; paid numeric;
begin
  select sum(amount), coalesce(sum(amount) filter (where paid_at is not null),0) into used,paid from pay_lines where payslip_id=new.id;
  if used is null then return null; end if;
  if new.net<used then raise exception '%: % is already in payment batches. Cancel the unpaid batch first.', new.employee_name, used; end if;
  if (new.paid_at is not null) <> (paid>=new.net) then raise exception '%: payments are recorded by batch', new.employee_name; end if;
  return null;
end $$;
drop trigger if exists check_payslip_lines on public.payslips;
create trigger check_payslip_lines after update on public.payslips for each row execute function public.check_payslip_lines();

-- p_lines: [{"payslip_id":..,"method":..,"amount":..}]. Returns the batch number within that month and run.
create or replace function public.pay_batch_create(p_period date, p_run text, p_lines jsonb) returns int language plpgsql set search_path=public as $$
declare n int; made int;
begin
  perform pg_advisory_xact_lock(hashtext('pay_batch'||p_period||p_run));
  select coalesce(max(batch),0)+1 into n from pay_lines where period=p_period and run=p_run;
  insert into pay_lines(payslip_id,batch,method,amount)
    select s.id,n,x.method,x.amount from jsonb_to_recordset(p_lines) as x(payslip_id uuid, method text, amount numeric)
    join payslips s on s.id=x.payslip_id and s.period=p_period and s.run=p_run;
  get diagnostics made = row_count;
  if made=0 or made<>jsonb_array_length(p_lines) then raise exception 'Choose payslips from this pay run'; end if;
  return n;
end $$;
revoke all on function public.pay_batch_create(date,text,jsonb) from public, anon;
grant execute on function public.pay_batch_create(date,text,jsonb) to authenticated;
