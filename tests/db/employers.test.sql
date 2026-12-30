\set ON_ERROR_STOP off
set client_min_messages = notice;
do $$
declare a uuid; b uuid; s public.payslips;
begin
  perform t.fixtures();
  perform t.login(t.A());
  insert into public.pay_employers(name,employer_id,routing_code) values('One','0000000111111','302620122') returning id into a;
  insert into public.pay_employers(name,employer_id) values('Two','0000000222222') returning id into b;
  perform t.fails('the same MOL ID cannot be added twice', $q$insert into public.pay_employers(name,employer_id) values('X','0000000111111')$q$, 'duplicate');
  perform t.fails('a MOL ID is stored as 13 digits', $q$insert into public.pay_employers(name,employer_id) values('X','111111')$q$, 'check');
  insert into public.pay_employees(employee_code,employee_name,basic,employer) values('M1','Mover',3000,a);
  insert into public.payslips(employee_name,employee_code,period,pay_date,earnings) values('Mover','M1','2026-11-01','2026-11-27','[{"label":"Basic salary","amount":3000}]') returning * into s;
  perform t.ok('a draft payslip follows the employee', s.employer is null);
  update public.payslips set paid_at='2026-11-27' where id=s.id returning * into s;
  perform t.ok('paying records the employer', s.employer=a);
  update public.pay_employees set employer=b where employee_code='M1';
  update public.payslips set pay_date='2026-11-28' where id=s.id returning * into s;
  perform t.ok('moving the employee leaves the paid month alone', s.employer=a);
  perform t.fails('an employer in use cannot be deleted', format('delete from public.pay_employers where id=%L', a), 'foreign key');
  update public.payslips set paid_at=null where id=s.id returning * into s;
  perform t.ok('undoing the payment clears it', s.employer is null);
  perform t.login(t.S());
  perform t.ok('staff see no employers', (select count(*) from public.pay_employers)=0);
  perform t.su();
  raise exception '__rollback__';
exception when others then if sqlerrm <> '__rollback__' then raise notice 'FAIL: unexpected error: %', sqlerrm; end if;
end $$;
