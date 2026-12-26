-- Petty Cash holds vendor details. Run in the CASH DESK project, after app12.sql. Safe to re-run.
alter table public.cd_suppliers add column if not exists single boolean not null default false;
create or replace function public.cd_rename_vendor(p_old text, p_new text) returns void language plpgsql set search_path = '' as $$
begin
  update public.cd_suppliers set name = p_new where name = p_old;
  update public.cd_cheques set payee = p_new where lower(btrim(payee)) = lower(btrim(p_old));
  update public.cd_bank set payee = p_new where lower(btrim(payee)) = lower(btrim(p_old));
  update public.cd_plan set payee = p_new where lower(btrim(payee)) = lower(btrim(p_old));
  update public.cd_owed set payee = p_new where lower(btrim(payee)) = lower(btrim(p_old));
end $$;
