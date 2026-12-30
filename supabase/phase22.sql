-- Several employer MOL IDs: each employee belongs to one, and each gets its own salary file (SIF).
-- PETTY CASH project, after phase21.sql. Safe to re-run.
create table if not exists public.pay_employers(
  id uuid primary key default gen_random_uuid(),
  name text not null check(btrim(name)<>''),
  employer_id text not null unique check(employer_id ~ '^[0-9]{13}$' and employer_id <> '0000000000000'),
  routing_code text check(routing_code ~ '^[0-9]{9}$'));
alter table public.pay_employers enable row level security;
revoke all on public.pay_employers from public, anon, authenticated;
grant select, insert, update, delete on public.pay_employers to authenticated;
drop policy if exists admin_all on public.pay_employers;
create policy admin_all on public.pay_employers for all to authenticated using(public.is_admin()) with check(public.is_admin());
drop trigger if exists log_change on public.pay_employers;
create trigger log_change after insert or update or delete on public.pay_employers for each row execute function public.log_master_change();

alter table public.pay_employees add column if not exists employer uuid references public.pay_employers(id) on delete restrict;
alter table public.payslips add column if not exists employer uuid references public.pay_employers(id) on delete restrict;

-- a paid payslip keeps the employer it was paid under, even if the employee moves later
create or replace function public.stamp_payslip_employer() returns trigger language plpgsql security definer set search_path=public as $$
begin
  if new.paid_at is null then new.employer := null;
  elsif tg_op='INSERT' or old.paid_at is null then
    new.employer := (select employer from public.pay_employees where employee_code=new.employee_code);
  end if;
  return new;
end $$;
revoke all on function public.stamp_payslip_employer() from public, anon, authenticated;
drop trigger if exists stamp_employer on public.payslips;
create trigger stamp_employer before insert or update on public.payslips for each row execute function public.stamp_payslip_employer();

-- keep the single employer typed before this update
insert into public.pay_employers(name, employer_id, routing_code)
  select 'Employer 1', lpad(e, 13, '0'), case when r ~ '^[0-9]{9}$' then r end
  from (select regexp_replace(coalesce(employer_id,''), '[\s-]', '', 'g') e, regexp_replace(coalesce(routing_code,''), '[\s-]', '', 'g') r from public.pay_company where id=1) c
  where e ~ '^[0-9]{1,13}$' and e ~ '[1-9]' and not exists(select 1 from public.pay_employers);
