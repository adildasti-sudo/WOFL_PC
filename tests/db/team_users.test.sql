\set ON_ERROR_STOP off
\pset pager off
set client_min_messages = warning;
\ir ../../supabase/all_users_team.sql
\ir ../../supabase/all_users_team.sql
set client_min_messages = notice;
\echo --- every approved account is on the team
do $$
declare n uuid := 'e2000000-0000-0000-0000-000000000009';
  listed int; approved int;
begin
  perform t.su();
  insert into auth.users(id, email) values ('e2000000-0000-0000-0000-000000000007', 'first@x.test'), ('e2000000-0000-0000-0000-000000000008', 'second@x.test');
  update public.profiles set approved = true where email in ('first@x.test', 'second@x.test');
  select count(*) into approved from public.profiles where profiles.approved;
  select count(*) into listed from public.employee_account_links l
    join public.company c on c.id = 1
    join jsonb_array_elements(c.team) m on m->>'uid' = l.employee_uid::text
    join public.profiles p on p.user_id = l.linked_user_id and p.approved;
  perform t.ok('existing approved accounts are all listed', listed = approved and approved > 0);

  insert into auth.users(id, email) values (n, 'newperson@x.test');
  perform t.ok('a waiting account is not listed', not exists(select 1 from public.company, jsonb_array_elements(team) m where m->>'uid' = n::text));
  update public.profiles set approved = true where user_id = n;
  perform t.ok('approving adds it', exists(select 1 from public.company, jsonb_array_elements(team) m where m->>'uid' = n::text and m->>'name' = 'newperson'));
  insert into public.user_settings(user_id, profile) values (n, '{"fullName":"New Person","designation":"Driver"}');
  perform t.ok('its name follows the profile', exists(select 1 from public.company, jsonb_array_elements(team) m where m->>'uid' = n::text and m->>'name' = 'New Person'));

  perform t.login(n);
  perform t.ok('you do not see yourself', not exists(select 1 from jsonb_array_elements(public.published_company_settings()->'team') m where m->>'uid' = n::text));
  perform t.ok('you see the others as registered', exists(select 1 from jsonb_array_elements(public.published_company_settings()->'team') m where (m->>'registered')::boolean));
  perform t.fails('staff cannot run the sync', 'select public.admin_sync_team()', 'admin only');
  perform t.su();

  update public.profiles set approved = false where user_id = n;
  perform t.ok('removing approval removes it', not exists(select 1 from public.company, jsonb_array_elements(team) m where m->>'uid' = n::text)
    and not exists(select 1 from public.employee_account_links where linked_user_id = n));
end $$;
