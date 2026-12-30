-- Loans, salary advances and one-time or recurring deductions. PETTY CASH project, after phase20.sql. Safe to re-run.
create table if not exists public.pay_schedules(
  id uuid primary key default gen_random_uuid(),
  employee_code text not null,
  kind text not null check(kind in ('Loan','Salary advance','One-time','Recurring')),
  category text not null default 'Other' check(category in ('Violation fine','Damage','Overpayment','Court order','Other')),
  title text not null check(btrim(title)<>''),
  total numeric(14,2) check(total>0),           -- empty only for a recurring deduction with no fixed total
  instalment numeric(14,2) not null check(instalment>0),
  issued_on date not null default current_date,
  first_month date not null check(extract(day from first_month)=1),
  last_month date check(extract(day from last_month)=1),
  status text not null default 'Active' check(status in ('Active','Paused','Closed')),
  resume_month date check(extract(day from resume_month)=1),
  consent boolean not null default false,       -- the employee agreed in writing
  post_to_accounts boolean not null default false,
  note text,
  check(total is not null or kind='Recurring'),
  check(last_month is null or last_month>=first_month));
-- a month in which the amount is changed, or skipped with 0
create table if not exists public.pay_skips(
  schedule_id uuid not null references public.pay_schedules(id) on delete cascade,
  period date not null, amount numeric(14,2) not null check(amount>=0),
  primary key(schedule_id,period));
-- money received outside payroll, or written off
create table if not exists public.pay_receipts(
  id uuid primary key default gen_random_uuid(),
  schedule_id uuid not null references public.pay_schedules(id) on delete restrict,
  day date not null, amount numeric(14,2) not null check(amount>0),
  kind text not null default 'Repaid' check(kind in ('Repaid','Written off')),
  note text);

do $$ declare t text; begin
  foreach t in array array['pay_schedules','pay_skips','pay_receipts'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format('drop policy if exists admin_all on public.%I', t);
    execute format('create policy admin_all on public.%I for all to authenticated using(public.is_admin()) with check(public.is_admin())', t);
  end loop;
end $$;

-- what has been taken for a schedule: payslip lines (paid or not) plus receipts
create or replace function public.pay_taken(p_schedule uuid, p_except uuid default null) returns numeric
language sql stable set search_path=public as $$
  select coalesce((select sum((x->>'amount')::numeric) from payslips s, jsonb_array_elements(s.deductions) x
                   where x->>'schedule_id'=p_schedule::text and s.id is distinct from p_except),0)
       + coalesce((select sum(amount) from pay_receipts where schedule_id=p_schedule),0)
$$;

-- nothing can be taken twice over, or from the wrong person
create or replace function public.check_payslip_schedules() returns trigger language plpgsql set search_path=public as $$
declare x record; s pay_schedules;
begin
  for x in select e->>'schedule_id' id from jsonb_array_elements(new.deductions) e where e->>'schedule_id' is not null group by 1 loop
    select * into s from pay_schedules where id=x.id::uuid for update;
    if not found then raise exception 'A deduction on this payslip no longer exists'; end if;
    if s.employee_code<>new.employee_code then raise exception 'That deduction belongs to another employee'; end if;
    if s.total is not null and pay_taken(s.id)>s.total then raise exception '% would take more than is owed', s.title; end if;
  end loop;
  return new;
end $$;
drop trigger if exists check_schedules on public.payslips;
create trigger check_schedules after insert or update of deductions on public.payslips for each row execute function public.check_payslip_schedules();

create or replace function public.check_schedule() returns trigger language plpgsql set search_path=public as $$
begin
  if new.total is not null and pay_taken(new.id)>new.total then raise exception 'More than this has already been taken'; end if;
  if tg_op='UPDATE' and new.employee_code<>old.employee_code and pay_taken(old.id)>0 then raise exception 'It already has repayments, so the employee cannot be changed'; end if;
  return new;
end $$;
drop trigger if exists check_schedule on public.pay_schedules;
create trigger check_schedule before insert or update on public.pay_schedules for each row execute function public.check_schedule();
create or replace function public.keep_schedule() returns trigger language plpgsql set search_path=public as $$
begin
  if pay_taken(old.id)>0 then raise exception 'It has repayments or payslips. Close it instead of deleting it.'; end if;
  return old;
end $$;
drop trigger if exists keep_schedule on public.pay_schedules;
create trigger keep_schedule before delete on public.pay_schedules for each row execute function public.keep_schedule();
create or replace function public.check_receipt() returns trigger language plpgsql set search_path=public as $$
declare s pay_schedules;
begin
  select * into s from pay_schedules where id=new.schedule_id for update;
  if s.total is null then raise exception 'A recurring deduction has no balance to repay'; end if;
  if pay_taken(s.id)>s.total then raise exception 'That is more than is still owed. Lower it, or take it off a draft payslip first.'; end if;
  return new;
end $$;
drop trigger if exists check_receipt on public.pay_receipts;
create trigger check_receipt after insert or update on public.pay_receipts for each row execute function public.check_receipt();
do $$ declare t text; begin
  foreach t in array array['pay_schedules','pay_receipts'] loop
    execute format('drop trigger if exists log_master_change on public.%I', t);
    execute format('create trigger log_master_change after insert or update or delete on public.%I for each row execute function public.log_master_change()', t);
  end loop;
end $$;

/* Rewrites the scheduled lines of unpaid salary payslips. Without p_slip, payslips already sent to staff are left alone.
   UAE Federal Decree-Law 33/2021 Art. 25: all deductions together at most half the wage, with lower limits by reason.
   Whatever does not fit stays in the balance and is taken later. Returns the number of payslips changed. */
create or replace function public.pay_apply(p_slip uuid default null) returns int language plpgsql set search_path=public as $$
declare s payslips; d pay_schedules; kept jsonb; added jsonb; wage numeric; room numeric; want numeric; cap numeric; days int; n int := 0; o numeric;
begin
  for s in select * from payslips where run='Salary' and paid_at is null
      and (case when p_slip is null then published_at is null else id=p_slip end) order by period, employee_code for update loop
    select coalesce(jsonb_agg(x order by i),'[]') into kept from jsonb_array_elements(s.deductions) with ordinality t(x,i) where x->>'schedule_id' is null;
    days := extract(day from s.period + interval '1 month - 1 day');
    select coalesce(sum(round((x->>'amount')::numeric,2)),0) into wage from jsonb_array_elements(s.earnings) x where x->>'label' not in ('Leave salary','Air ticket');
    wage := wage - round(wage*s.lop_days/days,2);
    select trunc(wage*0.5,2) - coalesce(sum(round((x->>'amount')::numeric,2)),0) into room from jsonb_array_elements(kept) x;
    added := '[]';
    for d in select * from pay_schedules p where p.employee_code=s.employee_code and p.first_month<=s.period
        and (p.last_month is null or p.last_month>=s.period)
        and (p.status='Active' or (p.status='Paused' and p.resume_month<=s.period))
        order by (p.category<>'Court order'), (p.kind not in ('Loan','Salary advance')), p.issued_on, p.id loop
      select amount into o from pay_skips where schedule_id=d.id and period=s.period;
      want := coalesce(o, d.instalment);
      if d.total is not null then want := least(want, d.total - pay_taken(d.id, s.id)); end if;
      cap := case when d.kind='Salary advance' or d.category='Overpayment' then trunc(wage*0.2,2)
                  when d.category='Violation fine' then trunc(wage*0.05,2)
                  when d.category='Damage' then trunc(wage*5/30,2)
                  when d.category='Court order' then trunc(wage*0.25,2) else want end;
      want := least(want, cap, room);
      if want>0 then
        added := added || jsonb_build_object('label', d.title, 'amount', want, 'schedule_id', d.id);
        room := room - want;
      end if;
    end loop;
    if kept||added is distinct from s.deductions then
      update payslips set deductions=kept||added where id=s.id;
      n := n+1;
    end if;
  end loop;
  return n;
end $$;
revoke all on function public.pay_apply(uuid) from public, anon;
grant execute on function public.pay_apply(uuid) to authenticated;

-- move the old "advances given" figures into salary advances, once
do $$
declare e pay_employees; used numeric; new_id uuid;
begin
  for e in select * from pay_employees where advance_total>0 loop
    select coalesce(sum((x->>'amount')::numeric),0) into used from payslips s, jsonb_array_elements(s.deductions) x
      where s.employee_code=e.employee_code and x->>'label'='Advance recovery' and x->>'schedule_id' is null;
    insert into pay_schedules(employee_code,kind,title,total,instalment,first_month,status,note)
      values(e.employee_code,'Salary advance','Advance recovery',greatest(e.advance_total,used),
        coalesce(nullif(e.advance_monthly,0),e.advance_total), date_trunc('month',current_date)::date,
        case when e.advance_monthly>0 then 'Active' else 'Paused' end, 'Moved from the earlier advance fields')
      returning id into new_id;
    update payslips s set deductions=(select jsonb_agg(case when x->>'label'='Advance recovery' and x->>'schedule_id' is null
          then x||jsonb_build_object('schedule_id',new_id) else x end order by i)
        from jsonb_array_elements(s.deductions) with ordinality t(x,i))
      where s.employee_code=e.employee_code and s.deductions @> '[{"label":"Advance recovery"}]';
    update pay_employees set advance_total=0, advance_monthly=0 where id=e.id;
  end loop;
end $$;
