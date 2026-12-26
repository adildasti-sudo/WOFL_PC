-- Merge duplicate vendors. Run in the CASH DESK project, after app9.sql. Safe to re-run.
create or replace function public.cd_merge_vendor(p_keep text, p_drop text) returns void language plpgsql set search_path = '' as $$
begin
  if p_keep = p_drop or not exists (select 1 from public.cd_suppliers where name = p_keep) then raise exception 'Choose two different vendors'; end if;
  update public.cd_bills set supplier = p_keep where supplier = p_drop;
  update public.cd_cheques set payee = p_keep where lower(btrim(payee)) = lower(btrim(p_drop));
  update public.cd_bank set payee = p_keep where lower(btrim(payee)) = lower(btrim(p_drop));
  update public.cd_plan set payee = p_keep where lower(btrim(payee)) = lower(btrim(p_drop));
  update public.cd_owed set payee = p_keep where lower(btrim(payee)) = lower(btrim(p_drop));
  delete from public.cd_suppliers where name = p_drop;
end $$;
