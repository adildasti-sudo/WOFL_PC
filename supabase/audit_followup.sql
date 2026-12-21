-- Run once in Supabase SQL Editor after security_hardening.sql.
-- Safe to re-run; no production records are changed by this migration.

alter table public.transactions add column if not exists vendor text;
alter table public.transactions add column if not exists invoice_number text;
alter table public.transactions add column if not exists vat_amount numeric(14,2) check (vat_amount is null or vat_amount >= 0);
alter table public.transactions add column if not exists vendor_trn text;
alter table public.profiles add column if not exists last_synced_at timestamptz;

alter table public.company add column if not exists policies jsonb not null
  default '{"receipt_required":false,"category_monthly_limits":{},"float_limits":{}}'::jsonb;

drop policy if exists company_read on public.company;
create policy company_read on public.company for select to authenticated using (public.is_admin());

create or replace function public.published_company_settings()
returns jsonb language sql stable security definer set search_path=public as $$
  select jsonb_build_object(
    'team', c.team,
    'categories', c.categories,
    'policies', coalesce(c.policies, '{}'::jsonb) - 'float_limits',
    'updated_at', c.updated_at
  )
  from public.company c
  where c.id = 1 and public.is_approved()
$$;
revoke all on function public.published_company_settings() from public, anon;
grant execute on function public.published_company_settings() to authenticated;

create or replace function public.current_user_float_limit()
returns numeric language sql stable security definer set search_path=public as $$
  select nullif(c.policies->'float_limits'->>l.employee_uid::text, '')::numeric
  from public.employee_account_links l
  cross join public.company c
  where l.linked_user_id = auth.uid()
    and nullif(c.policies->'float_limits'->>l.employee_uid::text, '') is not null
  limit 1
$$;
revoke all on function public.current_user_float_limit() from public, anon;
grant execute on function public.current_user_float_limit() to authenticated;

create or replace function public.mark_sync_complete()
returns timestamptz language plpgsql security definer set search_path=public as $$
declare recorded timestamptz;
begin
  update public.profiles set last_synced_at = clock_timestamp()
  where user_id = auth.uid() and approved
  returning last_synced_at into recorded;
  if recorded is null then raise exception 'An approved signed-in account is required to record sync status'; end if;
  return recorded;
end $$;
revoke all on function public.mark_sync_complete() from public, anon;
grant execute on function public.mark_sync_complete() to authenticated;

create or replace function public.admin_ledger_totals()
returns jsonb language plpgsql security definer set search_path=public as $$
declare result jsonb;
begin
  if not public.is_admin() then raise exception 'admin only'; end if;
  select jsonb_build_object(
    'received', coalesce(sum(amount) filter (where type='received' and source is distinct from 'transfer'), 0),
    'expenses', coalesce(sum(amount) filter (where type='expense'), 0),
    'transferred', coalesce(sum(amount) filter (where type='transfer'), 0)
  ) into result
  from public.transactions where deleted_at is null;
  return result;
end $$;
revoke all on function public.admin_ledger_totals() from public, anon;
grant execute on function public.admin_ledger_totals() to authenticated;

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

    v_limit := nullif(v_policies->'category_monthly_limits'->>new.category, '')::numeric;
    if v_limit is not null then
      perform pg_advisory_xact_lock(hashtextextended(
        new.user_id::text || ':' || coalesce(new.category, '') || ':' ||
        date_trunc('month', new.txn_date)::date::text, 0
      ));
      select coalesce(sum(t.amount), 0) into v_spent
      from public.transactions t
      where t.user_id = new.user_id and t.type = 'expense'
        and t.category = new.category and t.deleted_at is null
        and t.txn_date >= date_trunc('month', new.txn_date)::date
        and t.txn_date < (date_trunc('month', new.txn_date) + interval '1 month')::date
        and t.uid <> new.uid;
      if v_spent + new.amount > v_limit then
        raise exception 'This expense exceeds the monthly limit for category %', new.category;
      end if;
    end if;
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
        if v_balance + new.amount > v_limit then
          raise exception 'This receipt would exceed your assigned cash float limit';
        end if;
      end if;
    end if;
  end if;

  return new;
end $$;
revoke all on function public.enforce_company_spending_policies() from public, anon, authenticated;

drop trigger if exists a_enforce_company_spending_policies on public.transactions;
create trigger a_enforce_company_spending_policies before insert or update on public.transactions
  for each row execute function public.enforce_company_spending_policies();

create or replace function public.guard_txn()
returns trigger language plpgsql security definer set search_path=public as $$
declare
  v_receiver uuid;
begin
  if tg_op='INSERT' and new.type='transfer' then
    if exists(select 1 from public.cash_transfer_requests r
      where r.sender_user_id=new.user_id and r.sender_uid=new.uid and r.status='processing') then
      return new;
    end if;
    select l.linked_user_id into v_receiver
    from public.employee_account_links l where l.employee_uid=new.employee_uid;
    if found then
      if v_receiver=new.user_id then raise exception 'Choose a different account to receive this transfer'; end if;
      if not exists(select 1 from public.profiles p where p.user_id=v_receiver and p.approved) then
        raise exception 'The linked account is not approved to receive transfers';
      end if;
      insert into public.cash_transfer_requests as pending_request(sender_user_id,sender_uid,receiver_user_id,details)
      values(new.user_id,new.uid,v_receiver,to_jsonb(new))
      on conflict(sender_user_id,sender_uid) do update
        set details=excluded.details,created_at=now()
        where pending_request.status='pending';
      return null;
    end if;
  end if;
  if auth.uid() is null or public.is_admin() then return new; end if;
  if tg_op = 'INSERT' then
    if new.type = 'expense' then
      insert into public.change_requests(user_id,uid,old_row,new_row)
      values(new.user_id,new.uid,null,to_jsonb(new))
      on conflict(user_id,uid) where status='pending'
      do update set new_row=excluded.new_row, created_at=now();
      return null;
    end if;
    return new;
  end if;
  if (new.type,new.amount,new.txn_date,new.notes,new.category,new.subcategory,
      new.employee_uid,new.employee_name,new.source,new.source_employee_uid,
      new.source_employee_name,new.vendor,new.invoice_number,new.vat_amount,new.vendor_trn,
      new.recorded_by,new.deleted_at is null)
     is not distinct from
     (old.type,old.amount,old.txn_date,old.notes,old.category,old.subcategory,
      old.employee_uid,old.employee_name,old.source,old.source_employee_uid,
      old.source_employee_name,old.vendor,old.invoice_number,old.vat_amount,old.vendor_trn,
      old.recorded_by,old.deleted_at is null)
     and not exists (
       select 1 from jsonb_array_elements(old.attachments) o
       where not exists (
         select 1 from jsonb_array_elements(new.attachments) n where n->>'id'=o->>'id'
       )
     ) then return new; end if;
  insert into public.change_requests(user_id,uid,old_row,new_row)
  values(old.user_id,old.uid,to_jsonb(old),to_jsonb(new))
  on conflict(user_id,uid) where status='pending'
  do update set new_row=excluded.new_row, created_at=now();
  return old;
end $$;

create or replace function public.decide_change(req bigint, ok boolean, p_reason text default null)
returns void language plpgsql security definer set search_path=public as $$
declare c change_requests; n transactions;
begin
  if not public.is_admin() then raise exception 'admin only'; end if;
  if not ok and nullif(btrim(p_reason),'') is null then raise exception 'rejection reason required'; end if;
  select * into c from change_requests where id=req and status='pending' for update;
  if not found then raise exception 'already decided'; end if;
  if ok then
    n:=jsonb_populate_record(null::transactions,c.new_row);
    if c.old_row is null then
      insert into public.transactions select n.*;
    else
      update public.transactions set type=n.type,amount=n.amount,txn_date=n.txn_date,notes=n.notes,
        category=n.category,subcategory=n.subcategory,employee_uid=n.employee_uid,employee_name=n.employee_name,
        source=n.source,source_employee_uid=n.source_employee_uid,source_employee_name=n.source_employee_name,
        vendor=n.vendor,invoice_number=n.invoice_number,vat_amount=n.vat_amount,vendor_trn=n.vendor_trn,
        recorded_by=n.recorded_by,attachments=n.attachments,deleted_at=n.deleted_at
      where user_id=c.user_id and uid=c.uid;
    end if;
  end if;
  update public.change_requests set status=case when ok then 'approved' else 'rejected' end,
    decided_at=now(),decided_by=auth.uid(),decision_reason=nullif(btrim(p_reason),'') where id=req;
end $$;
revoke all on function public.decide_change(bigint,boolean,text) from public,anon;
grant execute on function public.decide_change(bigint,boolean,text) to authenticated;
