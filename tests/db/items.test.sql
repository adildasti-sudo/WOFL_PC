\set ON_ERROR_STOP off
\pset pager off
set client_min_messages = notice;

\echo --- kitchen expense itemization is enforced by the database
do $$ begin
  perform t.fixtures();
  update public.company
    set categories = '[{"name":"Kitchen","subcategories":["Lunch"]}]'::jsonb
    where id = 1;
  insert into public.uoms(id, name, status, created_by)
    values (t.uid(8), 'Pack', 'approved', t.A());
  insert into public.items(id, name, uom_id, pack_size, price, status, created_by)
    values (t.uid(7), 'Test kitchen item', t.uid(8), 1, 100, 'approved', t.A());

  perform t.login(t.S());
  perform t.fails('staff cannot submit a kitchen expense without item lines',
    format($q$
      insert into public.transactions(user_id,uid,type,amount,txn_date,notes,category,subcategory,
        vendor_id,vendor,invoice_number,vendor_trn,line_items)
      values (%L,%L,'expense',100,current_date,'test','Kitchen','Lunch',
        %L,'Acme','INV-1','TRN1','[]'::jsonb)
    $q$, t.S(), t.uid(1), t.V()),
    'Kitchen expenses require item lines');

  perform t.works('staff can submit a kitchen expense with an approved item line',
    format($q$
      insert into public.transactions(user_id,uid,type,amount,txn_date,notes,category,subcategory,
        vendor_id,vendor,invoice_number,vendor_trn,line_items)
      values (%L,%L,'expense',100,current_date,'test','Kitchen','Lunch',
        %L,'Acme','INV-1','TRN1',
        jsonb_build_array(jsonb_build_object('itemId',%L,'qty',1,'price',100)))
    $q$, t.S(), t.uid(1), t.V(), t.uid(7)::text));

  perform t.su();
  perform t.ok('valid kitchen itemization is held for admin approval',
    exists(select 1 from public.change_requests
      where user_id=t.S() and uid=t.uid(1) and status='pending'
        and jsonb_array_length(new_row->'line_items')=1));

  insert into public.transactions(user_id,uid,type,amount,txn_date,notes,category,subcategory,
    vendor_id,vendor,invoice_number,vendor_trn,line_items)
  values (t.S(),t.uid(2),'expense',100,current_date,'test','Food','Lunch',
    t.V(),'Acme','INV-2','TRN1','[]'::jsonb);
  perform t.login(t.A());
  perform t.fails('changing a non-kitchen expense to kitchen requires item lines',
    format('update public.transactions set category=%L where user_id=%L and uid=%L',
      'Kitchen', t.S(), t.uid(2)),
    'Kitchen expenses require item lines');
  perform t.su();
  raise exception '__rollback__';
exception when others then
  if sqlerrm <> '__rollback__' then raise notice 'FAIL: unexpected error: %', sqlerrm; end if;
end $$;
