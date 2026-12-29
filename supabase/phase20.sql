-- Staff documents, leave salary and ticket payments. PETTY CASH project, after phase19.sql. Safe to re-run.
alter table public.pay_employees add column if not exists labour_card_no text;
alter table public.pay_employees add column if not exists labour_card_expiry date;
alter table public.pay_employees add column if not exists passport_no text;
alter table public.pay_employees add column if not exists passport_expiry date;
alter table public.pay_employees add column if not exists eid_no text;
alter table public.pay_employees add column if not exists eid_expiry date;
alter table public.pay_employees add column if not exists visa_expiry date;
alter table public.pay_employees add column if not exists ticket_amount numeric(14,2) not null default 0 check(ticket_amount>=0);

-- a month can have the salary run and one separate run
alter table public.payslips add column if not exists run text not null default 'Salary' check(run in ('Salary','Separate'));
alter table public.payslips drop constraint if exists payslips_employee_code_period_key;
create unique index if not exists payslips_employee_period_run on public.payslips(employee_code,period,run);

alter table public.pay_leave add column if not exists payslip_id uuid references public.payslips(id) on delete set null;
alter table public.pay_leave add column if not exists prev_status text;

-- as before, but unpaid days never reduce leave salary or a ticket
create or replace function public.total_payslip() returns trigger language plpgsql set search_path=public as $$
declare days int := extract(day from new.period + interval '1 month - 1 day'); salary numeric(14,2);
begin
  if new.lop_days>days then raise exception 'LOP days are more than the days in the month'; end if;
  select coalesce(sum(round((x->>'amount')::numeric,2)),0),
         coalesce(sum(round((x->>'amount')::numeric,2)) filter (where x->>'label' not in ('Leave salary','Air ticket')),0)
    into new.gross, salary from jsonb_array_elements(new.earnings) x;
  new.lop_amount := round(salary*new.lop_days/days,2);
  select new.lop_amount+coalesce(sum(round((x->>'amount')::numeric,2)),0) into new.total_deductions from jsonb_array_elements(new.deductions) x;
  new.net := new.gross-new.total_deductions;
  if new.net<0 then raise exception 'Deductions are more than earnings'; end if;
  if new.published_at is not null and new.recipient is null then raise exception 'Choose who receives this payslip'; end if;
  new.updated_at := now();
  return new;
end $$;

-- the leave or ticket record follows its payslip: Paid with it, back again if undone, free if the line is removed
create or replace function public.settle_leave() returns trigger language plpgsql set search_path=public as $$
begin
  if tg_op='DELETE' then
    update pay_leave set status=coalesce(prev_status,status), prev_status=null, payslip_id=null where payslip_id=old.id;
    return old;
  end if;
  update pay_leave l set status=coalesce(l.prev_status,l.status), prev_status=null, payslip_id=null
   where l.payslip_id=new.id and not exists(select 1 from jsonb_array_elements(new.earnings) x
     where x->>'label'=case l.kind when 'Ticket' then 'Air ticket' else 'Leave salary' end);
  if new.paid_at is null then
    update pay_leave set status=prev_status, prev_status=null where payslip_id=new.id and prev_status is not null;
  else
    update pay_leave set prev_status=status, status='Paid' where payslip_id=new.id and prev_status is null;
  end if;
  return new;
end $$;
drop trigger if exists settle_leave on public.payslips;
create trigger settle_leave after insert or update on public.payslips for each row execute function public.settle_leave();
drop trigger if exists settle_leave_delete on public.payslips;
create trigger settle_leave_delete before delete on public.payslips for each row execute function public.settle_leave();

-- puts one leave or ticket record on a payslip, in one step so it cannot be added twice
create or replace function public.pay_leave_add(p_leave uuid, p_period date, p_run text, p_amount numeric, p_pay_date date)
returns void language plpgsql set search_path=public as $$
declare l pay_leave; e pay_employees; s payslips; line jsonb;
begin
  select * into l from pay_leave where id=p_leave for update;
  if not found then raise exception 'Record not found'; end if;
  if l.payslip_id is not null then raise exception 'This record is already on a payslip'; end if;
  if l.status in ('Paid','Exit') then raise exception 'This record is already settled'; end if;
  if coalesce(p_amount,0)<=0 then raise exception 'Type the amount'; end if;
  select * into e from pay_employees where employee_code=l.employee_code;
  if not found then raise exception 'Employee not found'; end if;
  line := jsonb_build_object('label', case l.kind when 'Ticket' then 'Air ticket' else 'Leave salary' end, 'amount', round(p_amount,2));
  select * into s from payslips where employee_code=l.employee_code and period=p_period and run=p_run for update;
  if found then
    if s.paid_at is not null then raise exception 'That payslip is already paid. Choose another month or a separate run.'; end if;
    update payslips set earnings=earnings||line where id=s.id;
  elsif p_run='Salary' then
    raise exception 'Create the salary pay run for that month first';
  else
    insert into payslips(employee_name,employee_code,designation,period,pay_date,recipient,run,earnings)
      values(e.employee_name,e.employee_code,e.designation,p_period,p_pay_date,e.recipient,p_run,jsonb_build_array(line)) returning * into s;
  end if;
  update pay_leave set payslip_id=s.id, amount=round(p_amount,2) where id=l.id;
end $$;
revoke all on function public.pay_leave_add(uuid,date,text,numeric,date) from public, anon;
grant execute on function public.pay_leave_add(uuid,date,text,numeric,date) to authenticated;
