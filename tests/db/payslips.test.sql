\set ON_ERROR_STOP off
set client_min_messages = notice;
do $$
declare p public.payslips; n int; denied boolean := false;
begin
  perform t.fixtures();
  perform t.login(t.A());
  insert into public.payslips(employee_name,employee_code,period,pay_date,lop_days,earnings,deductions,recipient)
    values('Test','E1','2026-07-01','2026-07-27',1,'[{"label":"Basic","amount":3100}]','[{"label":"Advance","amount":200}]',t.S()) returning * into p;
  perform t.ok('payslip totals are worked out by the database', p.gross=3100 and p.lop_amount=100 and p.total_deductions=300 and p.net=2800);
  perform t.su(); perform t.login(t.S());
  select count(*) into n from public.payslips;
  perform t.ok('a draft is hidden from the recipient', n=0);
  perform t.su(); perform t.login(t.A()); update public.payslips set published_at=now();
  perform t.su(); perform t.login(t.S());
  select count(*) into n from public.payslips;
  perform t.ok('a sent payslip is visible to the recipient', n=1);
  update public.payslips set employee_name='Changed'; get diagnostics n = row_count;
  perform t.ok('the recipient cannot change it', n=0);
  begin
    insert into public.payslips(employee_name,employee_code,period,pay_date) values('X','E2','2026-07-01','2026-07-27');
  exception when others then denied := true; end;
  perform t.ok('staff cannot create payslips', denied);
  perform t.su(); perform t.login(t.S2());
  select count(*) into n from public.payslips;
  perform t.ok('other staff cannot see it', n=0);
  perform t.su();
  raise exception '__rollback__';
exception when others then if sqlerrm <> '__rollback__' then raise notice 'FAIL: unexpected error: %', sqlerrm; end if;
end $$;
