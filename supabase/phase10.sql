-- Phase 10: payslips. Run after phase9.sql and BEFORE releasing the matching app; safe to run again.
create table if not exists public.payslips(
  id uuid primary key default gen_random_uuid(),
  employee_name text not null check(btrim(employee_name)<>''),
  employee_code text not null check(btrim(employee_code)<>''),
  designation text,
  period date not null check(extract(day from period)=1),
  pay_date date not null,
  lop_days numeric(4,1) not null default 0 check(lop_days>=0),
  earnings jsonb not null default '[]' check(jsonb_typeof(earnings)='array'),
  deductions jsonb not null default '[]' check(jsonb_typeof(deductions)='array'),
  note text,
  recipient uuid,
  published_at timestamptz,
  gross numeric(14,2), lop_amount numeric(14,2), total_deductions numeric(14,2), net numeric(14,2),
  updated_at timestamptz not null default now(),
  unique(employee_code,period));

-- Totals are worked out here, so a stored payslip always adds up.
create or replace function public.total_payslip() returns trigger language plpgsql set search_path=public as $$
declare days int := extract(day from new.period + interval '1 month - 1 day');
begin
  if new.lop_days>days then raise exception 'LOP days are more than the days in the month'; end if;
  select coalesce(sum(round((x->>'amount')::numeric,2)),0) into new.gross from jsonb_array_elements(new.earnings) x;
  new.lop_amount := round(new.gross*new.lop_days/days,2);
  select new.lop_amount+coalesce(sum(round((x->>'amount')::numeric,2)),0) into new.total_deductions from jsonb_array_elements(new.deductions) x;
  new.net := new.gross-new.total_deductions;
  if new.net<0 then raise exception 'Deductions are more than earnings'; end if;
  if new.published_at is not null and new.recipient is null then raise exception 'Choose who receives this payslip'; end if;
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists total_payslip on public.payslips;
create trigger total_payslip before insert or update on public.payslips for each row execute function public.total_payslip();

alter table public.payslips enable row level security;
revoke all on public.payslips from public, anon, authenticated;
grant select, insert, update, delete on public.payslips to authenticated;
drop policy if exists admin_all on public.payslips;
create policy admin_all on public.payslips for all to authenticated using(public.is_admin()) with check(public.is_admin());
drop policy if exists own_sent on public.payslips;
create policy own_sent on public.payslips for select to authenticated using(recipient=auth.uid() and published_at is not null);
drop trigger if exists log_master_change on public.payslips;
create trigger log_master_change after insert or update or delete on public.payslips for each row execute function public.log_master_change();
