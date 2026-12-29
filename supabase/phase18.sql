-- Leave salary and ticket records. PETTY CASH project. Safe to re-run.
create table if not exists public.pay_leave(
  id uuid primary key default gen_random_uuid(),
  employee_code text not null,
  kind text not null default 'Leave salary' check(kind in ('Leave salary','Ticket')),
  year_no int not null check(year_no>0),
  due_date date, amount numeric(14,2) check(amount>=0),
  status text not null default 'Pending' check(status in ('Paid','Part paid','Pending','Upcoming','Exit','Not recorded')),
  note text,
  unique(employee_code,kind,year_no));
alter table public.pay_leave enable row level security;
revoke all on public.pay_leave from public, anon, authenticated;
grant select, insert, update, delete on public.pay_leave to authenticated;
drop policy if exists admin_all on public.pay_leave;
create policy admin_all on public.pay_leave for all to authenticated using(public.is_admin()) with check(public.is_admin());
drop trigger if exists log_master_change on public.pay_leave;
create trigger log_master_change after insert or update or delete on public.pay_leave for each row execute function public.log_master_change();
