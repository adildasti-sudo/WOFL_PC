-- Phase 6: limits by item line, reasons for corrections, typed missing items.
-- Run after phase5.sql and BEFORE releasing the matching app; safe to run again.

create or replace function public.category_shares(p_category text, p_amount numeric, p_lines jsonb)
returns table(category text, amount numeric) language sql immutable set search_path=public as $$
  with l as (
    select coalesce(x->>'category', p_category, 'Other') as category,
      coalesce((x->>'total')::numeric, (x->>'qty')::numeric * (x->>'price')::numeric, 0) as value
    from jsonb_array_elements(coalesce(p_lines, '[]'::jsonb)) x),
  g as (select l.category, sum(l.value) as value from l group by l.category)
  select g.category, p_amount * g.value / (select sum(value) from g) from g where (select sum(value) from g) > 0
  union all
  select coalesce(p_category, 'Other'), p_amount where coalesce((select sum(value) from g), 0) <= 0
$$;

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
        if v_balance + new.amount > v_limit then
          raise exception 'This receipt would exceed your assigned cash float limit';
        end if;
      end if;
    end if;
  end if;

  return new;
end $$;

-- A staff expense may carry a typed item that does not exist yet. It always waits in the approval
-- queue, and the admin's approval is refused until every line points to an approved item.
create or replace function public.check_line_items() returns trigger language plpgsql security definer set search_path=public as $$
declare typed_ok boolean := auth.uid() is not null and not public.is_admin() and new.type='expense';
begin
  if jsonb_array_length(new.line_items)=0 then return new; end if;
  if tg_op='UPDATE' and (new.line_items,new.amount,new.vat_amount) is not distinct from (old.line_items,old.amount,old.vat_amount) then return new; end if;
  if exists(select 1 from jsonb_array_elements(new.line_items) l where coalesce((l->>'qty')::numeric,0)<=0 or coalesce((l->>'price')::numeric,-1)<0
    or not (exists(select 1 from items i where i.id=(l->>'itemId')::uuid and i.status='approved')
      or (typed_ok and l->>'itemId' is null and btrim(coalesce(l->>'name',''))<>'')))
  then raise exception 'Item lines need an approved item, quantity and price'; end if;
  if abs((select sum(round((l->>'qty')::numeric*(l->>'price')::numeric,2)) from jsonb_array_elements(new.line_items) l)+coalesce(new.vat_amount,0)-new.amount)>0.01 then
    raise exception 'Item lines plus VAT must equal the amount'; end if;
  return new;
end $$;

-- Correct and accept: record what the admin changed, and require a reason for it.
alter table public.change_requests add column if not exists corrections jsonb;

create or replace function public.record_corrections() returns trigger language plpgsql security definer set search_path=public as $$
declare a jsonb := old.new_row; b jsonb := new.new_row; out jsonb := '[]'; f record; x text; y text;
begin
  if new.status<>'approved' or old.status='approved' or a->>'type'<>'expense' or a->>'deleted_at' is not null then return new; end if;
  for f in select * from (values ('amount','Amount',true),('txn_date','Date',false),('notes','Notes',false),('category','Category',false),
    ('subcategory','Subcategory',false),('vendor_id','Vendor',false),('invoice_number','Invoice number',false),('vat_amount','VAT',true)) v(key,label,num) loop
    x := coalesce(a->>f.key,''); y := coalesce(b->>f.key,'');
    if f.num then x := round(coalesce(nullif(x,''),'0')::numeric,2)::text; y := round(coalesce(nullif(y,''),'0')::numeric,2)::text; end if;
    if x is distinct from y then
      if f.key='vendor_id' then
        x := coalesce((select name from vendors where id=nullif(x,'')::uuid),x); y := coalesce((select name from vendors where id=nullif(y,'')::uuid),y);
      end if;
      out := out || jsonb_build_object('field',f.label,'from',x,'to',y);
    end if;
  end loop;
  select string_agg(format('%s × %s at %s', l->>'name', (l->>'qty')::numeric::float8, round((l->>'price')::numeric,2)), '; ' order by n) into x
    from jsonb_array_elements(coalesce(a->'line_items','[]')) with ordinality z(l,n);
  select string_agg(format('%s × %s at %s', l->>'name', (l->>'qty')::numeric::float8, round((l->>'price')::numeric,2)), '; ' order by n) into y
    from jsonb_array_elements(coalesce(b->'line_items','[]')) with ordinality z(l,n);
  if x is distinct from y then out := out || jsonb_build_object('field','Items','from',x,'to',y); end if;
  if jsonb_array_length(out)>0 then
    if nullif(btrim(new.decision_reason),'') is null then raise exception 'Give a reason for the correction'; end if;
    new.corrections := out;
  end if;
  return new;
end $$;
drop trigger if exists record_corrections on public.change_requests;
create trigger record_corrections before update on public.change_requests for each row execute function public.record_corrections();
