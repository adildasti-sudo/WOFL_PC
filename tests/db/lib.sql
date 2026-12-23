-- Shared helpers for the database tests. Runs as superuser; tests switch to
-- the Supabase "authenticated" role to behave like real app users.
drop schema if exists t cascade;
create schema t;
grant usage on schema t to public;

create function t.A()  returns uuid language sql as $$ select 'a0000000-0000-0000-0000-000000000001'::uuid $$;  -- admin
create function t.S()  returns uuid language sql as $$ select 'b0000000-0000-0000-0000-000000000002'::uuid $$;  -- staff
create function t.R()  returns uuid language sql as $$ select 'c0000000-0000-0000-0000-000000000003'::uuid $$;  -- staff, linked team member
create function t.S2() returns uuid language sql as $$ select 'e1000000-0000-0000-0000-000000000004'::uuid $$;  -- other staff
create function t.V()  returns uuid language sql as $$ select 'd0000000-0000-0000-0000-0000000000d1'::uuid $$;  -- vendor
create function t.RE() returns uuid language sql as $$ select 'f0000000-0000-0000-0000-0000000000c3'::uuid $$;  -- R's team-member uid
create function t.last_month() returns date language sql as $$ select date_trunc('month', current_date - interval '1 month')::date $$;
create function t.uid(n int) returns uuid language sql as $$ select ('11111111-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;

create function t.login(u uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', u::text, false);
  execute 'set role authenticated';
end $$;
create function t.su() returns void language plpgsql as $$
begin
  execute 'reset role';
  perform set_config('request.jwt.claim.sub', '', false);
end $$;

create function t.ok(name text, cond boolean) returns void language plpgsql as $$
begin
  if cond is true then raise notice 'PASS: %', name; else raise notice 'FAIL: %', name; end if;
end $$;

-- Expect a statement to fail; optionally the message must contain `pattern`.
create function t.fails(name text, stmt text, pattern text default '') returns void language plpgsql as $$
begin
  begin
    execute stmt;
  exception when others then
    if pattern = '' or sqlerrm ilike '%' || pattern || '%' then
      raise notice 'PASS: %', name;
    else
      raise notice 'FAIL: % (wrong error: %)', name, sqlerrm;
    end if;
    return;
  end;
  raise notice 'FAIL: % (statement succeeded)', name;
end $$;

create function t.works(name text, stmt text) returns void language plpgsql as $$
begin
  execute stmt;
  raise notice 'PASS: %', name;
exception when others then
  raise notice 'FAIL: % (error: %)', name, sqlerrm;
end $$;

-- Fixtures: one admin, three staff, a vendor, a published company list, and a
-- team member (R) linked to a real account so transfers need confirmation.
create function t.fixtures() returns void language plpgsql as $$
begin
  perform t.su();
  insert into auth.users(id, email) values
    (t.A(), 'admin@x.test'), (t.S(), 'staff@x.test'), (t.R(), 'recv@x.test'), (t.S2(), 'staff2@x.test');
  update public.profiles set approved = true, approval_status = 'approved';
  update public.profiles set is_admin = true where user_id = t.A();
  insert into public.vendors(id, name, vendor_trn) values (t.V(), 'Acme', '100000000000003');
  insert into public.company(id, team, categories) values
    (1, jsonb_build_array(jsonb_build_object('uid', t.RE(), 'name', 'Recv')),
     '[{"name":"Food","subcategories":["Lunch"]}]');
  insert into public.employee_account_links(employee_uid, linked_user_id) values (t.RE(), t.R());
end $$;

-- A staff expense exactly as the phone sends it (upsert on user_id,uid).
create function t.upsert_expense(p_user uuid, p_uid uuid, p_amount numeric, p_date date,
                                 p_attachments jsonb default '[]') returns void language plpgsql as $$
begin
  insert into public.transactions(user_id, uid, type, amount, txn_date, notes, category, subcategory,
      vendor_id, vendor, invoice_number, vat_amount, vendor_trn, recorded_by, attachments, deleted_at)
  values (p_user, p_uid, 'expense', p_amount, p_date, 'lunch', 'Food', 'Lunch',
      t.V(), 'Acme', 'INV-' || p_uid, null, '100000000000003', 'Tester', p_attachments, null)
  on conflict (user_id, uid) do update set
      type = excluded.type, amount = excluded.amount, txn_date = excluded.txn_date, notes = excluded.notes,
      category = excluded.category, subcategory = excluded.subcategory, vendor_id = excluded.vendor_id,
      vendor = excluded.vendor, invoice_number = excluded.invoice_number, vat_amount = excluded.vat_amount,
      vendor_trn = excluded.vendor_trn, recorded_by = excluded.recorded_by,
      attachments = excluded.attachments, deleted_at = excluded.deleted_at;
end $$;

-- Staff expense that an admin has already approved (as a real row).
create function t.approved_expense(p_user uuid, p_uid uuid, p_amount numeric, p_date date,
                                   p_attachments jsonb default '[]') returns void language plpgsql as $$
begin
  perform t.login(p_user);
  perform t.upsert_expense(p_user, p_uid, p_amount, p_date, p_attachments);
  perform t.login(t.A());
  perform public.decide_change_request(
    (select id from public.change_requests where user_id = p_user and uid = p_uid and status = 'pending'),
    'approve', null, null);
  perform t.su();
end $$;
