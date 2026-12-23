\set ON_ERROR_STOP off
\pset pager off
set client_min_messages = notice;
\echo --- phase 3b: assigned categories, item rule, item requests
do $$ declare u uuid; i uuid; r uuid; begin
  perform t.fixtures();
  insert into public.uoms(name,status) values('pc','approved') returning id into u;
  insert into public.items(name,uom_id,pack_size,price,status,category,subcategory) values('Bread',u,1,10,'approved','Food','Lunch') returning id into i;
  insert into public.user_categories values(t.S(),'{Other}');
  perform t.login(t.S());
  perform t.fails('unassigned category is refused', format('select t.upsert_expense(%L,%L,10,current_date)',t.S(),t.uid(1)), 'not assigned');
  perform t.su(); update public.user_categories set categories='{Food}'; perform t.login(t.S());
  perform t.works('assigned category is accepted', format('select t.upsert_expense(%L,%L,10,current_date)',t.S(),t.uid(2)));
  perform t.su(); update public.wofl_rules set items_required=true; perform t.login(t.S());
  perform t.fails('expense without an item is refused when the rule is on', format('select t.upsert_expense(%L,%L,10,current_date)',t.S(),t.uid(3)), 'at least one item');
  insert into public.item_requests(item_id,kind,details) values(i,'inactive','not sold') returning id into r;
  update public.item_requests set status='approved' where id=r;
  perform t.su();
  perform t.ok('staff cannot approve own request', (select status from public.item_requests where id=r)='pending');
  perform t.login(t.S2());
  perform t.ok('other staff cannot see the request', not exists(select 1 from public.item_requests));
  perform t.login(t.A()); update public.item_requests set status='approved' where id=r; perform t.su();
  perform t.ok('approval makes the item inactive', not (select active from public.items where id=i));
  perform t.ok('request is in the change history', exists(select 1 from public.master_history where table_name='item_requests' and action='update'));
  raise exception '__rollback__';
exception when others then if sqlerrm <> '__rollback__' then raise notice 'FAIL: unexpected error: %', sqlerrm; end if;
end $$;
\echo --- phase 3c: proposed edits, services, category merge
do $$ declare u uuid; i uuid; r uuid; begin
  perform t.fixtures();
  update public.company set categories='[{"name":"Food","subcategories":["Lunch"]},{"name":"Foods","subcategories":["Dinner"]}]', policies='{"category_monthly_limits":{"Foods":50}}';
  insert into public.uoms(name,status) values('pc','approved') returning id into u;
  insert into public.items(name,uom_id,pack_size,price,status,category,subcategory) values('Bread',u,1,10,'approved','Foods','Dinner') returning id into i;
  insert into public.user_categories values(t.S(),'{Foods,Food}');
  perform t.fails('a service must have packing 1', format('insert into public.items(name,uom_id,pack_size,price,item_type) values(''X'',%L,2,1,''service'')',u), 'service_packing');
  perform t.login(t.S());
  insert into public.item_requests(item_id,kind,details,proposed) values(i,'edit','new price','{"price":12,"name":"Brown bread"}') returning id into r;
  perform t.fails('staff cannot merge', 'select public.merge_categories(''Foods'',''Food'')', 'admin only');
  perform t.login(t.A()); update public.item_requests set status='approved' where id=r;
  perform public.merge_categories('Foods','Food'); perform t.su();
  perform t.ok('approved edit applies the proposed values', (select name='Brown bread' and price=12 and pack_size=1 from public.items where id=i));
  perform t.ok('merge moves items', (select category='Food' and subcategory='Dinner' from public.items where id=i));
  perform t.ok('merge keeps the old category, inactive', (select (categories->1->>'inactive')::boolean and jsonb_array_length(categories->0->'subcategories')=2 from public.company));
  perform t.ok('merge updates users', (select categories='{Food}' from public.user_categories where user_id=t.S()));
  perform t.ok('merge moves the monthly limit', (select policies->'category_monthly_limits'='{"Food":50}' from public.company));
  raise exception '__rollback__';
exception when others then if sqlerrm <> '__rollback__' then raise notice 'FAIL: unexpected error: %', sqlerrm; end if;
end $$;
\echo --- phase 4: TRN rules, VAT, vendor prices, price flag
do $$ declare u uuid; i uuid; n uuid; f jsonb;
  add text := 'insert into public.transactions(user_id,uid,type,amount,txn_date,category,subcategory,vendor_id,vendor_trn,invoice_number,vat_amount,line_items) values(%L,%L,''expense'',%s,current_date,''Food'',''Lunch'',%L,%L,%L,%s,%L)';
begin
  perform t.fixtures();
  insert into public.uoms(name,status) values('pc','approved') returning id into u;
  insert into public.items(name,uom_id,pack_size,price,status,category,subcategory) values('Bread',u,1,10,'approved','Food','Lunch') returning id into i;
  perform t.fails('short TRN is refused', 'insert into public.vendors(name,vendor_trn) values(''Short'',''123'')', '15 digits');
  insert into public.vendors(name,not_vat) values('Cash shop',true) returning id into n;
  perform t.ok('non-VAT vendor saves without a TRN', (select vendor_trn is null from public.vendors where id=n));
  perform t.fails('VAT is refused for a non-VAT vendor', format(add,t.S(),t.uid(9),11,n,null,'N1',1,'[]'), 'not VAT registered');
  perform t.fails('any TRN is refused for a non-VAT vendor', format(add,t.S(),t.uid(9),10,n,'100000000000003','N2',0,'[]'), 'TRN must match');
  execute format(add,t.S(),t.uid(1),10,t.V(),'100000000000003','A1',0,jsonb_build_array(jsonb_build_object('itemId',i,'qty',1,'price',10)));
  execute format(add,t.S(),t.uid(2),12,t.V(),'100000000000003','A2',0,jsonb_build_array(jsonb_build_object('itemId',i,'qty',1,'price',12,'priceRise',0)));
  select line_items->0 into f from public.transactions where uid=t.uid(2);
  perform t.ok('a 20% rise is flagged', (f->>'priceRise')::numeric=20 and (f->>'lastPrice')::numeric=10);
  perform t.login(t.S());
  perform t.ok('last price per vendor is available to staff', exists(select 1 from public.last_vendor_prices() where item_id=i));
  perform t.works('staff can request a non-VAT vendor', 'select public.submit_vendor_request(''Market stall'','''')');
  perform t.login(t.A());
  perform t.works('admin approves it', 'select public.decide_vendor_request((select id from public.vendor_requests),''approve'')');
  perform t.su();
  perform t.ok('approved request is non-VAT', (select not_vat from public.vendors where name='Market stall'));
  raise exception '__rollback__';
exception when others then if sqlerrm <> '__rollback__' then raise notice 'FAIL: unexpected error: %', sqlerrm; end if;
end $$;
\echo --- phase 5: audit trail
do $$ begin
  perform t.fixtures();
  perform t.login(t.S());
  perform public.submit_vendor_request('Stall','');
  perform t.ok('staff cannot read the history', not exists(select 1 from public.master_history));
  perform t.login(t.A());
  perform public.decide_vendor_request((select id from public.vendor_requests),'reject',null,null,'duplicate');
  perform t.ok('a rejected vendor request is in the history', exists(select 1 from public.master_history
    where table_name='vendor_requests' and action='update' and new_row->>'status'='rejected' and actor_user_id=t.A()));
  perform t.su();
  raise exception '__rollback__';
exception when others then if sqlerrm <> '__rollback__' then raise notice 'FAIL: unexpected error: %', sqlerrm; end if;
end $$;
