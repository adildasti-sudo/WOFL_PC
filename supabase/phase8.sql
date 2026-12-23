-- Phase 8: pending expenses count in the float limit and company balance; inactive categories refused.
-- Run after phase7.sql and BEFORE releasing the matching app; safe to run again.
-- If you rerun an older file, rerun this one after it.

-- New expenses still waiting for a decision (pending or sent back), for one user or everyone.
create or replace function public.unconfirmed_expenses(p_user uuid default null, p_skip uuid default null)
returns numeric language sql stable security definer set search_path=public as $$
  select coalesce(sum((r.new_row->>'amount')::numeric), 0)
  from public.change_requests r
  where r.status in ('pending','needs_changes') and r.old_row is null and r.dismissed_at is null
    and r.new_row->>'type' = 'expense' and r.new_row->>'deleted_at' is null
    and (p_user is null or r.user_id = p_user) and r.uid is distinct from p_skip
    and not exists (select 1 from public.transactions t where t.user_id = r.user_id and t.uid = r.uid)
$$;
revoke all on function public.unconfirmed_expenses(uuid,uuid) from public, anon, authenticated;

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

create or replace function public.admin_ledger_totals()
returns jsonb language plpgsql security definer set search_path=public as $$
declare result jsonb;
begin
  if not public.is_admin() then raise exception 'admin only'; end if;
  select jsonb_build_object(
    'received', coalesce(sum(t.amount) filter (where t.type = 'received' and t.source is distinct from 'transfer'), 0),
    'expenses', coalesce(sum(t.amount) filter (where t.type = 'expense'), 0),
    'transferred', coalesce(sum(t.amount) filter (where t.type = 'transfer' and not exists(
       select 1 from public.cash_transfer_requests r
       where r.status = 'confirmed' and r.sender_user_id = t.user_id and r.sender_uid = t.uid)), 0),
    'unconfirmed', public.unconfirmed_expenses()
  ) into result
  from public.transactions t where t.deleted_at is null;
  return result;
end $$;

-- Staff cannot put a new or changed expense into an inactive category.
create or replace function public.check_active_category() returns trigger language plpgsql security definer set search_path=public as $$
begin
  if auth.uid() is null or public.is_admin() or new.type<>'expense' or new.deleted_at is not null then return new; end if;
  if exists(select 1 from transactions t where t.user_id=new.user_id and t.uid=new.uid
    and t.category is not distinct from new.category and t.line_items=new.line_items) then return new; end if;
  if exists(select 1 from company c, jsonb_array_elements(coalesce(c.categories,'[]'::jsonb)) x
    where c.id=1 and x->>'name'=new.category and coalesce((x->>'inactive')::boolean,false))
  then raise exception 'This category is no longer active'; end if;
  return new;
end $$;
drop trigger if exists check_active_category on public.transactions;
create trigger check_active_category before insert or update on public.transactions for each row execute function public.check_active_category();
