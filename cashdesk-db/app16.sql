-- Deposits: split a slip into cash sales and other money, and link or correct a deposit already in Bank.
-- Run in the CASH DESK project, after app15.sql. Safe to re-run.
create or replace function public.cd_deposit_save(
  p_bank_id bigint, p_day date, p_account text, p_ref text, p_sales bigint[], p_sales_amount numeric,
  p_other numeric, p_other_type text, p_other_notes text, p_notes text)
returns void language plpgsql set search_path = '' as $$
declare n int; old public.cd_bank; v_ref text := nullif(trim(p_ref), ''); s numeric := coalesce(p_sales_amount, 0); o numeric := coalesce(p_other, 0);
begin
  if v_ref is null then raise exception 'Enter the deposit slip reference'; end if;
  if s < 0 or o < 0 or s + o <= 0 then raise exception 'Enter the amount banked'; end if;
  if o > 0 and (coalesce(trim(p_other_type), '') in ('', 'Cash deposit') or coalesce(trim(p_other_notes), '') = '') then
    raise exception 'Choose the type of the other money and say what it is'; end if;
  if s = 0 and coalesce(cardinality(p_sales), 0) > 0 then raise exception 'Cash sales are ticked but no amount is left for them'; end if;
  if p_bank_id is not null then
    select * into old from public.cd_bank where id = p_bank_id and type = 'Cash deposit' for update;
    if not found then raise exception 'This deposit has changed. Reload and try again'; end if;
    if old.money_in <> s + o then raise exception 'The parts must add up to the amount in Bank'; end if;
  end if;
  if exists (select 1 from public.cd_bank where ref = v_ref and type = 'Cash deposit' and id is distinct from p_bank_id) then
    raise exception 'This deposit reference is already recorded'; end if;
  -- the ticks replace whatever this deposit covered before
  if old.ref is not null then update public.cd_sales set deposit_ref = null where deposit_ref = old.ref; end if;
  if p_bank_id is null then
    if s > 0 then insert into public.cd_bank (day, account, type, category, money_in, ref, notes)
      values (p_day, p_account, 'Cash deposit', 'CASH', s, v_ref, p_notes); end if;
    if o > 0 then insert into public.cd_bank (day, account, type, money_in, ref, notes)
      values (p_day, p_account, p_other_type, o, v_ref, p_other_notes); end if;
  elsif s = 0 then
    update public.cd_bank set type = p_other_type, category = null, ref = v_ref, notes = p_other_notes where id = p_bank_id;
  else
    update public.cd_bank set money_in = s, ref = v_ref, notes = p_notes where id = p_bank_id;
    if o > 0 then insert into public.cd_bank (day, account, type, money_in, stmt_date, site, payee, ref, notes)
      values (old.day, old.account, p_other_type, o, old.stmt_date, old.site, old.payee, v_ref, p_other_notes); end if;
  end if;
  update public.cd_sales set deposit_ref = v_ref where id = any(p_sales) and deposit_ref is null;
  get diagnostics n = row_count;
  if n <> coalesce(cardinality(p_sales), 0) then raise exception 'Some sales were already deposited. Reload and try again'; end if;
end $$;
