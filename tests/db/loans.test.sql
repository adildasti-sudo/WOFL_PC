\set ON_ERROR_STOP off
set client_min_messages = notice;
do $$
declare s public.payslips; a uuid; b uuid; f uuid; denied boolean;
begin
  perform t.fixtures();
  perform t.login(t.A());
  insert into public.pay_employees(employee_code,employee_name,basic) values('N1','Loan',3000);
  insert into public.pay_schedules(employee_code,kind,title,total,instalment,first_month,issued_on) values('N1','Loan','Loan repayment',2500,1000,'2026-11-01','2026-10-01') returning id into a;
  insert into public.pay_schedules(employee_code,kind,title,total,instalment,first_month,category) values('N1','One-time','Fine',400,400,'2026-11-01','Violation fine') returning id into f;
  insert into public.payslips(employee_name,employee_code,period,pay_date,earnings) values('Loan','N1','2026-11-01','2026-11-27','[{"label":"Basic salary","amount":3000}]') returning * into s;
  perform public.pay_apply();
  select * into s from public.payslips where id=s.id;
  perform t.ok('instalment and fine are taken, the fine only up to 5% of wage', s.total_deductions=1150 and s.net=1850);
  perform t.ok('running it again changes nothing', public.pay_apply()=0);
  insert into public.pay_skips values(a,'2026-11-01',0);
  perform public.pay_apply();
  select * into s from public.payslips where id=s.id;
  perform t.ok('a skipped month takes no instalment', s.total_deductions=150);
  delete from public.pay_skips where schedule_id=a;
  update public.pay_schedules set instalment=2000 where id=a;
  perform public.pay_apply();
  select * into s from public.payslips where id=s.id;
  perform t.ok('all deductions stop at half the wage', s.total_deductions=1500);
  update public.payslips set paid_at='2026-11-27' where id=s.id;
  insert into public.payslips(employee_name,employee_code,period,pay_date,earnings) values('Loan','N1','2026-12-01','2026-12-27','[{"label":"Basic salary","amount":3000}]');
  perform public.pay_apply();
  select * into s from public.payslips where employee_code='N1' and period='2026-12-01';
  perform t.ok('what did not fit is carried to the next month, never more than owed',
    (select sum((x->>'amount')::numeric) from jsonb_array_elements(s.deductions) x where x->>'schedule_id'=a::text)=1000
    and public.pay_taken(a)=2500);
  perform t.ok('the unfinished fine continues', public.pay_taken(f)=150);
  denied := false;
  begin insert into public.pay_receipts(schedule_id,day,amount) values(a,'2026-12-01',1); exception when others then denied := true; end;
  perform t.ok('a cash repayment cannot exceed what is left', denied);
  denied := false;
  begin update public.pay_schedules set total=100 where id=a; exception when others then denied := true; end;
  perform t.ok('the total cannot drop below what was taken', denied);
  denied := false;
  begin delete from public.pay_schedules where id=a; exception when others then denied := true; end;
  perform t.ok('a loan with history cannot be deleted', denied);
  delete from public.payslips where id=s.id;
  perform t.ok('deleting a draft gives the balance back', public.pay_taken(a)=1500);
  insert into public.pay_employees(employee_code,employee_name,basic) values('N2','Other',1000);
  denied := false;
  begin insert into public.payslips(employee_name,employee_code,period,pay_date,earnings,deductions)
    values('Other','N2','2026-12-01','2026-12-27','[{"label":"Basic salary","amount":1000}]',jsonb_build_array(jsonb_build_object('label','x','amount',10,'schedule_id',a)));
  exception when others then denied := true; end;
  perform t.ok('one person''s loan cannot be taken from another', denied);
  perform t.su(); perform t.login(t.S());
  perform t.ok('staff cannot read loans', (select count(*) from public.pay_schedules)=0);
  perform t.su();
  raise exception '__rollback__';
exception when others then if sqlerrm <> '__rollback__' then raise notice 'FAIL: unexpected error: %', sqlerrm; end if;
end $$;
do $$
declare s public.payslips; a uuid;
begin
  perform t.fixtures();
  perform t.login(t.A());
  insert into public.pay_employees(employee_code,employee_name,basic) values('N3','Full',3000);
  insert into public.pay_schedules(employee_code,kind,title,total,instalment,first_month) values('N3','Loan','Loan',900,300,'2026-11-01') returning id into a;
  insert into public.payslips(employee_name,employee_code,period,pay_date,earnings) values('Full','N3','2026-11-01','2026-11-27','[{"label":"Basic salary","amount":3000}]') returning * into s;
  perform public.pay_apply();
  -- what the app does when the whole month is unpaid
  update public.payslips set lop_days=30, deductions='[]' where id=s.id;
  perform public.pay_apply(s.id);
  select * into s from public.payslips where id=s.id;
  perform t.ok('a month with no pay takes no instalment and keeps the balance', s.net=0 and public.pay_taken(a)=0);
  perform t.su();
  raise exception '__rollback__';
exception when others then if sqlerrm <> '__rollback__' then raise notice 'FAIL: unexpected error: %', sqlerrm; end if;
end $$;
