\set ON_ERROR_STOP off
\pset pager off
set client_min_messages = notice;
\echo --- phase 9: company payments
do $$ declare e uuid := gen_random_uuid(); k uuid := gen_random_uuid(); p uuid; r jsonb; begin
  perform t.fixtures();
  insert into public.company(id) values(1) on conflict do nothing;
  insert into public.employee_account_links(employee_uid,linked_user_id) values(e,t.S());
  update public.company set policies=jsonb_build_object('float_limits',jsonb_build_object(e::text,100)), team=jsonb_build_array(jsonb_build_object('uid',e,'name','S'));
  perform t.login(t.S());
  perform t.fails('staff cannot send a company payment', format('select public.send_company_payment(%L,%L,5,current_date,''cash'')',gen_random_uuid(),t.S()), 'admin only');
  perform t.login(t.A());
  r := public.send_company_payment(k,t.S(),150,current_date,'bank','TT1');
  perform public.send_company_payment(k,t.S(),150,current_date,'bank','TT1');
  perform t.su(); select id into p from public.company_payments where uid=k;
  perform t.ok('paid over the float limit, with a warning', (r->>'over_limit')::boolean);
  perform t.ok('counted once, before acceptance', (select count(*)=1 and sum(amount)=150 from public.transactions where user_id=t.S() and uid=k and type='received'));
  perform t.login(t.S2());
  perform t.ok('others cannot see it', not exists(select 1 from public.company_payments));
  perform t.fails('others cannot accept it', format('select public.accept_company_payment(%L)',p), 'no longer waiting');
  perform t.login(t.S());
  update public.transactions set deleted_at=now(), amount=1 where uid=k;
  perform t.works('the phone can re-send the unchanged entry', format('insert into public.transactions(user_id,uid,type,amount,txn_date,source) values(%L,%L,''received'',150,current_date,''company'') on conflict(user_id,uid) do update set amount=excluded.amount',t.S(),k));
  perform public.accept_company_payment(p);
  perform t.su();
  perform t.ok('staff cannot change or delete it', (select amount=150 and deleted_at is null from public.transactions where uid=k));
  perform t.ok('acceptance is recorded and adds no money', (select accepted_at is not null from public.company_payments where id=p)
    and (select sum(amount)=150 from public.transactions where user_id=t.S() and type='received'));
  perform t.login(t.A()); perform public.cancel_company_payment(p,'entered twice'); perform t.su();
  perform t.ok('cancelling removes the money', (select deleted_at is not null from public.transactions where uid=k));
  raise exception '__rollback__';
exception when others then if sqlerrm <> '__rollback__' then raise notice 'FAIL: unexpected error: %', sqlerrm; end if;
end $$;
