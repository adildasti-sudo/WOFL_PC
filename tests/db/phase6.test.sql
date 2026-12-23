\set ON_ERROR_STOP off
\pset pager off
set client_min_messages = notice;
\echo --- phase 6: corrections need a reason, typed missing items, limits by line
do $$ declare u uuid; i uuid; r bigint; line jsonb; ins text; begin
  perform t.fixtures();
  insert into public.uoms(name,status) values('pc','approved') returning id into u;
  insert into public.items(name,uom_id,pack_size,price,status,category,subcategory) values('Bread',u,1,10,'approved','Food','Lunch') returning id into i;

  perform t.login(t.S()); perform t.upsert_expense(t.S(),t.uid(1),10,current_date);
  perform t.login(t.A()); select id into r from public.change_requests where uid=t.uid(1);
  perform t.fails('a correction without a reason is refused', format('select public.decide_change_request(%s,''approve'',null,(select new_row||''{"amount":8}'' from public.change_requests where id=%s))',r,r), 'reason for the correction');
  perform t.works('a correction with a reason is accepted', format('select public.decide_change_request(%s,''approve'',''wrong total'',(select new_row||''{"amount":8}'' from public.change_requests where id=%s))',r,r));
  perform t.ok('staff can see what changed', (select corrections->0->>'field' from public.change_requests where id=r)='Amount');

  perform t.login(t.S()); perform t.upsert_expense(t.S(),t.uid(2),10,current_date);
  perform t.login(t.A()); select id into r from public.change_requests where uid=t.uid(2);
  perform t.works('an unchanged entry needs no reason', format('select public.decide_change_request(%s,''approve'')',r));
  perform t.ok('and records no correction', (select corrections is null from public.change_requests where id=r));

  line := jsonb_build_array(jsonb_build_object('newItem',true,'name','Saffron','qty',1,'price',10,'total',10,'category','Food','subcategory','Lunch'));
  perform t.login(t.S());
  ins := format('insert into public.transactions(user_id,uid,type,amount,txn_date,notes,category,subcategory,vendor_id,vendor,invoice_number,vendor_trn,line_items) values(%L,%L,''expense'',10,current_date,'''',''Food'',''Lunch'',%L,''Acme'',''N-3'',''100000000000003'',%L)',t.S(),t.uid(3),t.V(),line);
  perform t.works('staff can submit a typed item', ins);
  perform t.su();
  perform t.ok('it waits for approval', not exists(select 1 from public.transactions where uid=t.uid(3)));
  perform t.login(t.A()); select id into r from public.change_requests where uid=t.uid(3);
  perform t.fails('it cannot be approved until the item exists', format('select public.decide_change_request(%s,''approve'')',r), 'approved item');
  perform t.works('it can be approved once linked to an item', format('select public.decide_change_request(%s,''approve'',''existing item used'',(select jsonb_set(new_row,''{line_items}'',%L::jsonb) from public.change_requests where id=%s))', r, jsonb_build_array(jsonb_build_object('itemId',i,'name','Bread','qty',1,'price',10,'total',10))::text, r));

  perform t.ok('a mixed invoice is shared by line value', (select round(sum(amount),2)=105 and round(sum(amount) filter (where category='PRO'),2)=35
    from public.category_shares('Food',105,'[{"category":"Food","total":66.666},{"category":"PRO","total":33.333}]'::jsonb)));
  raise exception '__rollback__';
exception when others then if sqlerrm <> '__rollback__' then raise notice 'FAIL: unexpected error: %', sqlerrm; end if;
end $$;
