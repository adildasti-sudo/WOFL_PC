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
