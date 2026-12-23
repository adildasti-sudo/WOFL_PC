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
