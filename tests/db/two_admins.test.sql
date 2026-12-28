\set ON_ERROR_STOP off
set client_min_messages = notice;
\echo --- phase 15: two admins for access
do $$ begin
  perform t.su();
  insert into auth.users(id, email) values (t.A(), 'admin@x.test') on conflict (id) do nothing;
  insert into auth.users(id, email) values (t.uid(150), 'second@x.test'), (t.uid(151), 'new@x.test');
  update public.profiles set approved = false, is_admin = false;
  update public.profiles set approved = true, approval_status = 'approved', is_admin = true where user_id in (t.A(), t.uid(150));
  perform t.login(t.A());
  perform public.decide_user_access(t.uid(151), 'approved');
  perform t.su(); perform t.ok('one admin is not enough', (select not approved and first_approved_by = t.A() from public.profiles where user_id = t.uid(151)));
  perform t.login(t.A());
  perform t.fails('the same admin cannot confirm', format('select public.decide_user_access(%L,''approved'')', t.uid(151)), 'Another admin');
  perform t.fails('the row cannot be edited directly', format('update public.profiles set approved = true where user_id = %L', t.uid(151)), 'two admins');
  perform t.fails('one admin cannot remove the other', format('update public.profiles set is_admin = false where user_id = %L', t.uid(150)), 'fewer than two');
  perform t.login(t.uid(150)); perform public.decide_user_access(t.uid(151), 'approved');
  perform t.su(); perform t.ok('second admin completes it', (select approved from public.profiles where user_id = t.uid(151)));
  perform t.login(t.A()); perform public.decide_admin(t.uid(151));
  perform t.fails('nor make an admin alone', format('select public.decide_admin(%L)', t.uid(151)), 'Another admin');
  perform t.login(t.uid(150)); perform public.decide_admin(t.uid(151));
  perform t.su(); perform t.ok('second admin confirms the new admin', (select is_admin from public.profiles where user_id = t.uid(151)));
  update public.profiles set approved = false, is_admin = false where user_id = t.uid(151);
end $$;
