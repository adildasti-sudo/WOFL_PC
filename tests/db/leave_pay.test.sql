\set ON_ERROR_STOP off
set client_min_messages = notice;
do $$
declare s public.payslips; l public.pay_leave; a uuid; b uuid; denied boolean := false;
begin
  perform t.fixtures();
  perform t.login(t.A());
  insert into public.pay_employees(employee_code,employee_name,basic,housing) values('L1','Test',3000,1000);
  insert into public.pay_leave(employee_code,kind,year_no,status) values('L1','Leave salary',1,'Part paid') returning id into a;
  insert into public.pay_leave(employee_code,kind,year_no) values('L1','Ticket',1) returning id into b;
  begin perform public.pay_leave_add(a,'2026-12-01','Salary',2000,'2026-12-27'); exception when others then denied := true; end;
  perform t.ok('leave cannot make up a salary payslip on its own', denied);
  perform public.pay_leave_add(a,'2026-12-01','Separate',2000,'2026-12-27');
  perform public.pay_leave_add(b,'2026-12-01','Separate',1500,'2026-12-27');
  update public.payslips set lop_days=10 where employee_code='L1' returning * into s;
  perform t.ok('leave and ticket are on one separate payslip, untouched by unpaid days', s.net=3500);
  denied := false;
  begin perform public.pay_leave_add(a,'2027-01-01','Separate',2000,'2027-01-27'); exception when others then denied := true; end;
  perform t.ok('a record cannot be paid twice', denied);
  update public.payslips set paid_at='2026-12-29' where id=s.id;
  perform t.ok('paying the payslip marks both records paid', (select count(*) from public.pay_leave where payslip_id=s.id and status='Paid')=2);
  update public.payslips set paid_at=null where id=s.id;
  select * into l from public.pay_leave where id=a;
  perform t.ok('undo puts the earlier status back', l.status='Part paid' and l.payslip_id=s.id);
  update public.payslips set earnings='[{"label":"Leave salary","amount":2000}]' where id=s.id;
  perform t.ok('removing the ticket line frees the ticket record', (select payslip_id is null from public.pay_leave where id=b));
  delete from public.payslips where id=s.id;
  select * into l from public.pay_leave where id=a;
  perform t.ok('deleting the payslip frees the leave record', l.payslip_id is null and l.status='Part paid');
  perform t.su();
  raise exception '__rollback__';
exception when others then if sqlerrm <> '__rollback__' then raise notice 'FAIL: unexpected error: %', sqlerrm; end if;
end $$;
