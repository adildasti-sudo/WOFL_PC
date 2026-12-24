-- Phase 9: company payments to a person. Run after phase8.sql and BEFORE releasing the matching app; safe to run again.
-- If you rerun an older file, rerun this one after it.
create table if not exists public.company_payments(
  id uuid primary key default gen_random_uuid(),
  uid uuid not null unique,
  recipient uuid not null,
  amount numeric(14,2) not null check(amount>0),
  paid_on date not null,
  method text not null check(method in('cash','bank','cheque')),
  reference text,
  created_by uuid not null default auth.uid(),
  created_at timestamptz not null default now(),
  accepted_at timestamptz,
  cancelled_at timestamptz,
  cancel_reason text);
alter table public.company_payments enable row level security;
revoke all on public.company_payments from public, anon, authenticated;
grant select on public.company_payments to authenticated;
drop policy if exists see on public.company_payments;
create policy see on public.company_payments for select to authenticated using(public.is_admin() or recipient=auth.uid());

-- One step: the payment and the person's receipt are saved together, so it counts at once.
create or replace function public.send_company_payment(p_uid uuid, p_recipient uuid, p_amount numeric, p_date date, p_method text, p_reference text default null)
returns jsonb language plpgsql security definer set search_path=public as $$
declare v_balance numeric; v_limit numeric;
begin
  if not public.is_admin() then raise exception 'admin only'; end if;
  if exists(select 1 from company_payments where uid=p_uid) then return '{"repeat":true}'; end if;
  if not exists(select 1 from profiles where user_id=p_recipient and approved) then raise exception 'Choose an approved account'; end if;
  if p_amount is null or round(p_amount,2)<=0 then raise exception 'Enter an amount above zero'; end if;
  if p_date is null or p_date>current_date+1 then raise exception 'Enter the date the money was paid'; end if;
  insert into company_payments(uid,recipient,amount,paid_on,method,reference)
    values(p_uid,p_recipient,round(p_amount,2),p_date,p_method,nullif(btrim(p_reference),''));
  insert into transactions(user_id,uid,type,amount,txn_date,notes,source,recorded_by)
    values(p_recipient,p_uid,'received',round(p_amount,2),p_date,
      'Payment from company ('||p_method||')'||coalesce(' · '||nullif(btrim(p_reference),''),''),'company','Company');
  select coalesce(sum(case when type='received' then amount else -amount end),0) - public.unconfirmed_expenses(p_recipient)
    into v_balance from transactions where user_id=p_recipient and deleted_at is null;
  select nullif(c.policies->'float_limits'->>(l.employee_uid::text),'')::numeric into v_limit
    from company c join employee_account_links l on l.linked_user_id=p_recipient where c.id=1 limit 1;
  return jsonb_build_object('balance',v_balance,'limit',v_limit,'over_limit',coalesce(v_balance>v_limit,false));
end $$;

-- Confirmation only: the money was already counted.
create or replace function public.accept_company_payment(p_id uuid) returns void language plpgsql security definer set search_path=public as $$
begin
  update company_payments set accepted_at=coalesce(accepted_at,now()) where id=p_id and recipient=auth.uid() and cancelled_at is null;
  if not found then raise exception 'This payment is no longer waiting for you'; end if;
end $$;

create or replace function public.cancel_company_payment(p_id uuid, p_reason text) returns void language plpgsql security definer set search_path=public as $$
declare p company_payments;
begin
  if not public.is_admin() then raise exception 'admin only'; end if;
  if nullif(btrim(p_reason),'') is null then raise exception 'Give a reason for cancelling'; end if;
  select * into p from company_payments where id=p_id and cancelled_at is null for update;
  if not found then raise exception 'This payment is already cancelled'; end if;
  update company_payments set cancelled_at=now(), cancel_reason=btrim(p_reason) where id=p_id;
  update transactions set deleted_at=now() where user_id=p.recipient and uid=p.uid;
end $$;
do $$ declare f text; begin foreach f in array array['send_company_payment(uuid,uuid,numeric,date,text,text)','accept_company_payment(uuid)','cancel_company_payment(uuid,text)'] loop
  execute format('revoke all on function public.%s from public, anon',f);
  execute format('grant execute on function public.%s to authenticated',f);
end loop; end $$;

-- The person cannot change or delete the entry; only the administrator can.
create or replace function public.lock_company_payment() returns trigger language plpgsql security definer set search_path=public as $$
begin
  if auth.uid() is not null and not public.is_admin()
    and exists(select 1 from company_payments p where p.recipient=old.user_id and p.uid=old.uid) then
    if tg_op='DELETE' then return null; end if;
    return old;
  end if;
  if tg_op='DELETE' then return old; end if;
  return new;
end $$;
drop trigger if exists a_0a_lock_company_payment on public.transactions;
create trigger a_0a_lock_company_payment before update or delete on public.transactions for each row execute function public.lock_company_payment();
drop trigger if exists log_master_change on public.company_payments;
create trigger log_master_change after insert or update or delete on public.company_payments for each row execute function public.log_master_change();

create or replace function public.enforce_company_spending_policies()
returns trigger language plpgsql security definer set search_path=public as $$
declare
  v_policies jsonb;
  v_team jsonb;
  v_categories jsonb;
  v_limit numeric;
  v_balance numeric;
  v_spent numeric;
  v_member_uid uuid;
  v_category_match boolean;
  category_record jsonb;
  v_share record;
begin
  if auth.uid() is null or (public.is_admin() and new.user_id = auth.uid()) then return new; end if;
  -- The company has already paid this money, so no float limit or other policy can block it.
  if exists(select 1 from public.company_payments p where p.recipient=new.user_id and p.uid=new.uid) then return new; end if;

  select policies, team, categories into v_policies, v_team, v_categories
  from public.company where id = 1;
  if not found then return new; end if;

  if new.type = 'expense' and new.deleted_at is null then
    if coalesce((v_policies->>'receipt_required')::boolean, false) then
      if jsonb_typeof(coalesce(new.attachments, '[]'::jsonb)) is distinct from 'array'
        or jsonb_array_length(coalesce(new.attachments, '[]'::jsonb)) = 0 then
        raise exception 'A receipt is required by company policy';
      end if;
    end if;

    if v_categories is not null and jsonb_typeof(v_categories) = 'array' then
      v_category_match := false;
      for category_record in select value from jsonb_array_elements(v_categories)
      loop
        if category_record->>'name' = new.category then
          if jsonb_typeof(category_record->'subcategories') is distinct from 'array'
            or category_record->'subcategories' is null then
            v_category_match := true;
          elsif exists (
            select 1
            from jsonb_array_elements_text(category_record->'subcategories') sub(value)
            where sub.value = new.subcategory
          ) then
            v_category_match := true;
          end if;
        end if;
      end loop;
      if not v_category_match then
        raise exception 'This expense category or subcategory is not in the published company list';
      end if;
    end if;

    -- Monthly limits follow the item lines, with VAT shared by line value.
    for v_share in select * from public.category_shares(new.category, new.amount, new.line_items) loop
      v_limit := nullif(v_policies->'category_monthly_limits'->>v_share.category, '')::numeric;
      if v_limit is null then continue; end if;
      perform pg_advisory_xact_lock(hashtextextended(
        new.user_id::text || ':' || v_share.category || ':' || date_trunc('month', new.txn_date)::date::text, 0));
      select coalesce(sum(s.amount), 0) into v_spent
      from public.transactions t, lateral public.category_shares(t.category, t.amount, t.line_items) s
      where t.user_id = new.user_id and t.type = 'expense' and t.deleted_at is null and s.category = v_share.category
        and t.txn_date >= date_trunc('month', new.txn_date)::date
        and t.txn_date < (date_trunc('month', new.txn_date) + interval '1 month')::date
        and t.uid <> new.uid;
      if v_spent + v_share.amount > v_limit + 0.005 then
        raise exception 'This expense exceeds the monthly limit for category %', v_share.category;
      end if;
    end loop;
  end if;

  if new.type = 'transfer' and new.deleted_at is null
    and jsonb_typeof(v_team) = 'array'
    and not exists (
      select 1 from jsonb_array_elements(
        case when jsonb_typeof(v_team) = 'array' then v_team else '[]'::jsonb end
      ) member
      where member->>'uid' = new.employee_uid::text
    ) then
    raise exception 'Choose a team member from the published company list';
  end if;

  if new.type = 'received' and new.source = 'employee' and new.deleted_at is null
    and jsonb_typeof(v_team) = 'array'
    and not exists (
      select 1 from jsonb_array_elements(
        case when jsonb_typeof(v_team) = 'array' then v_team else '[]'::jsonb end
      ) member
      where member->>'uid' = new.source_employee_uid::text
    ) then
    raise exception 'Choose a team member from the published company list';
  end if;
  if new.type = 'received' and new.deleted_at is null then
    select l.employee_uid into v_member_uid
    from public.employee_account_links l where l.linked_user_id = new.user_id;
    if v_member_uid is not null then
      v_limit := nullif(v_policies->'float_limits'->>v_member_uid::text, '')::numeric;
      if v_limit is not null then
        perform pg_advisory_xact_lock(hashtextextended('float:' || new.user_id::text, 0));
        select coalesce(sum(case t.type when 'received' then t.amount
          when 'expense' then -t.amount when 'transfer' then -t.amount else 0 end), 0)
        into v_balance
        from public.transactions t
        where t.user_id = new.user_id and t.deleted_at is null and t.uid <> new.uid;
        -- Pending and returned expenses have already left the cash box, as on the phone.
        v_balance := v_balance - public.unconfirmed_expenses(new.user_id, new.uid);
        if v_balance + new.amount > v_limit then
          raise exception 'This receipt would exceed your assigned cash float limit';
        end if;
      end if;
    end if;
  end if;

  return new;
end $$;
