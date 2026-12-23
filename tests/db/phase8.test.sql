\set ON_ERROR_STOP off
\pset pager off
set client_min_messages = notice;
\echo --- phase 8: pending expenses in balances, inactive categories
do $$ declare e uuid := gen_random_uuid();
  spend text := 'insert into public.transactions(user_id,uid,type,amount,txn_date,category,subcategory,vendor_id,vendor_trn,invoice_number) values(%L,%L,''expense'',60,current_date,%L,''Lunch'',%L,''100000000000003'',%L)';
  topup text := 'insert into public.transactions(user_id,uid,type,amount,txn_date,source) values(%L,%L,''received'',%s,current_date,''cash'')';
begin
  perform t.fixtures();
  insert into public.company(id) values(1) on conflict do nothing;
  insert into public.employee_account_links(employee_uid,linked_user_id) values(e,t.S());
  update public.company set categories=null, policies=jsonb_build_object('float_limits',jsonb_build_object(e::text,100)),
    team=jsonb_build_array(jsonb_build_object('uid',e,'name','S'));
  execute format(topup,t.S(),t.uid(1),100);
  perform t.login(t.S());
  execute format(spend,t.S(),t.uid(2),'Food',t.V(),'F1');
  perform t.works('top-up within the limit after a pending expense', format(topup,t.S(),t.uid(3),50));
  perform t.fails('top-up over the limit is still refused', format(topup,t.S(),t.uid(4),20), 'float limit');
  perform t.login(t.A());
  perform t.ok('company totals report the unconfirmed amount', (public.admin_ledger_totals()->>'unconfirmed')::numeric=60);
  perform t.su();
  update public.company set policies='{}', categories='[{"name":"Old","subcategories":["Lunch"],"inactive":true}]';
  perform t.login(t.S());
  perform t.fails('inactive category is refused', format(spend,t.S(),t.uid(5),'Old',t.V(),'F2'), 'no longer active');
  perform t.su();
  raise exception '__rollback__';
exception when others then if sqlerrm <> '__rollback__' then raise notice 'FAIL: unexpected error: %', sqlerrm; end if;
end $$;
