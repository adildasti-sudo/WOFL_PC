-- WOFL Cash Desk duplicate bank-line guard.
-- Run after app42.sql in the Finance Desk project. Existing rows are not
-- rewritten; new/imported rows with the same bank reference are rejected.

begin;

create or replace function public.cd_block_duplicate_bank_line()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  -- A blank reference is not strong enough evidence for a duplicate: recurring
  -- rent, payroll and cash movements may legitimately share all other fields.
  if nullif(btrim(new.ref), '') is not null and exists (
    select 1
    from public.cd_bank b
    where b.id is distinct from new.id
      and coalesce(b.voided_at, null) is null
      and b.account = new.account
      and b.day = new.day
      and coalesce(b.money_in, 0) = coalesce(new.money_in, 0)
      and coalesce(b.money_out, 0) = coalesce(new.money_out, 0)
      and lower(btrim(b.ref)) = lower(btrim(new.ref))
  ) then
    raise exception 'This bank reference is already recorded for the same account, date and amount.'
      using errcode = '23505';
  end if;
  return new;
end;
$$;

drop trigger if exists cd_block_duplicate_bank_line on public.cd_bank;
create trigger cd_block_duplicate_bank_line
before insert or update on public.cd_bank
for each row execute function public.cd_block_duplicate_bank_line();

commit;
