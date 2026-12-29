-- Leave salary status as confirmed on 29 Dec 2026. Run ONCE in the PETTY CASH project.
begin;
create temp table fix(code text, year_no int, due date, status text, note text) on commit drop;
insert into fix values
  ('30415058306561',9,date '2025-06-24','Paid',null),
  ('30415058306561',10,date '2026-06-24','Pending',null),
  ('20016068547876',9,date '2026-07-31','Paid',null),
  ('20004049089747',6,date '2025-12-02','Paid',null),
  ('20004049089747',7,date '2026-12-02','Paid',null),
  ('20004049089747',8,date '2027-12-02','Paid',null),
  ('31209078108342',5,date '2026-02-20','Paid',null),
  ('31209078108342',6,date '2027-02-20','Part paid','15 days paid Aug 2026, 15 pending'),
  ('10024049102459',6,date '2025-11-26','Paid',null),
  ('10024049102459',7,date '2026-11-26','Pending',null),
  ('50601117477013',8,date '2026-01-31','Paid',null),
  ('50601117477013',9,date '2027-01-31','Pending',null),
  ('31618089627085',4,date '2025-12-29','Paid',null),
  ('31618089627085',5,date '2026-12-29','Pending',null),
  ('31828050111656',1,date '2026-09-26','Pending',null),
  ('31810109890424',1,date '2026-09-26','Pending',null),
  ('31812050097455',1,date '2025-11-10','Pending','To be checked'),
  ('31812050097455',2,date '2026-11-10','Paid',null),
  ('31629079842306',4,date '2026-10-24','Paid',null),
  ('30321129918874',2,date '2026-10-10','Paid',null),
  ('40713019438489',1,date '2025-09-07','Paid',null),
  ('40713019438489',2,date '2026-09-07','Pending',null),
  ('31810127950190',1,date '2025-12-15','Paid','Local leave 2026; to be checked'),
  ('31810127950190',2,date '2026-12-15','Paid','Local leave 2026; to be checked'),
  ('31831050301573',1,date '2025-12-21','Pending',null),
  ('31831050301573',2,date '2026-12-21','Pending',null);
delete from public.pay_leave p using fix f where p.kind='Leave salary' and p.employee_code=f.code
  and extract(year from p.due_date)=extract(year from f.due);
insert into public.pay_leave(employee_code,kind,year_no,due_date,status,note)
  select code,'Leave salary',year_no,due,status,note from fix
  on conflict (employee_code,kind,year_no) do update set due_date=excluded.due_date,status=excluded.status,note=excluded.note;
update public.pay_employees set active=false where split_part(lower(btrim(employee_name)),' ',1) in ('shobha','dian','ronald','kayla','ali');
commit;

-- check: these should all show active = false
select employee_code, employee_name, active from public.pay_employees
 where split_part(lower(btrim(employee_name)),' ',1) in ('shobha','dian','ronald','kayla','ali');
