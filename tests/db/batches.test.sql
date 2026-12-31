\set ON_ERROR_STOP off
set client_min_messages = notice;
do $$
declare s public.payslips; n int; l uuid;
begin
  perform t.fixtures();
  perform t.login(t.A());
  insert into public.pay_employees(employee_code,employee_name,basic) values('B1','Batch',3000);
  insert into public.payslips(employee_name,employee_code,period,pay_date,earnings) values('Batch','B1','2026-11-01','2026-11-27','[{"label":"Basic salary","amount":3000}]') returning * into s;
  n := public.pay_batch_create('2026-11-01','Salary', jsonb_build_array(jsonb_build_object('payslip_id',s.id,'method','WPS','amount',1000)));
  perform t.ok('first batch is number 1', n=1);
  update public.pay_lines set paid_at='2026-11-27' where payslip_id=s.id;
  perform t.ok('a part payment leaves the payslip unpaid', (select paid_at is null from public.payslips where id=s.id));
  perform t.fails('more than the balance is refused', format($q$select public.pay_batch_create('2026-11-01','Salary','[{"payslip_id":"%s","method":"Cash","amount":2001}]')$q$, s.id), 'left to pay');
  perform t.fails('a part paid payslip cannot be marked paid directly', format('update public.payslips set paid_at=%L where id=%L','2026-11-28',s.id), 'by batch');
  perform t.fails('net cannot drop below what is batched', format($q$update public.payslips set earnings='[{"label":"Basic salary","amount":500}]' where id=%L$q$, s.id), 'already in payment batches');
  perform t.fails('a paid line cannot be removed', format('delete from public.pay_lines where payslip_id=%L', s.id), 'Undo');
  n := public.pay_batch_create('2026-11-01','Salary', jsonb_build_array(jsonb_build_object('payslip_id',s.id,'method','Cash','amount',2000)));
  update public.pay_lines set paid_at='2026-11-29' where payslip_id=s.id and batch=n;
  perform t.ok('paying the balance marks it paid', (select paid_at='2026-11-29' from public.payslips where id=s.id));
  update public.pay_lines set paid_at=null where payslip_id=s.id and batch=n;
  perform t.ok('undoing a batch makes it unpaid again', (select paid_at is null from public.payslips where id=s.id));
  perform t.fails('a payslip in a batch cannot be deleted', format('delete from public.payslips where id=%L', s.id), 'payment evidence');
  perform t.login(t.S());
  perform t.ok('staff see no batches', (select count(*) from public.pay_lines)=0);
  perform t.su();
  raise exception '__rollback__';
exception when others then if sqlerrm <> '__rollback__' then raise notice 'FAIL: unexpected error: %', sqlerrm; end if;
end $$;
