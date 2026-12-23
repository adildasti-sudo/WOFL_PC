-- Every approved account is a team member automatically, so it shows on the Team tab.
-- Run once in the Supabase SQL Editor after team_registered.sql (and phase6.sql). Safe to run again.
-- Running team_registered.sql or audit_followup.sql later would undo part of this: run this file again.

-- Adds approved accounts to the published team, keeps their names current and removes
-- accounts that are no longer approved. A member added here uses the account id as its id.
create or replace function public.sync_team_users() returns void
language plpgsql security definer set search_path = public as $$
declare
  v_old jsonb; v_team jsonb := '[]'::jsonb; m jsonb; u record;
begin
  insert into public.company(id) values (1) on conflict (id) do nothing;
  select team into v_old from public.company where id = 1 for update;

  -- Keep existing members; refresh or drop the ones added here earlier.
  for m in select value from jsonb_array_elements(coalesce(v_old, '[]'::jsonb)) loop
    select p.approved,
      coalesce(nullif(btrim(s.profile->>'fullName'), ''), split_part(p.email, '@', 1)) as name,
      coalesce(s.profile->>'designation', '') as role
    into u
    from public.profiles p left join public.user_settings s on s.user_id = p.user_id
    where p.user_id::text = m->>'uid';
    if not found then
      v_team := v_team || jsonb_build_array(m);
    elsif u.approved then
      v_team := v_team || jsonb_build_array(m || jsonb_build_object('name', u.name, 'role', u.role));
    else
      delete from public.employee_account_links where employee_uid::text = m->>'uid';
    end if;
  end loop;

  -- Add approved accounts that no team member is linked to.
  for u in
    select p.user_id,
      coalesce(nullif(btrim(s.profile->>'fullName'), ''), split_part(p.email, '@', 1)) as name,
      coalesce(s.profile->>'designation', '') as role
    from public.profiles p left join public.user_settings s on s.user_id = p.user_id
    where p.approved and not exists (
      select 1 from public.employee_account_links l
      join jsonb_array_elements(v_team) x on x->>'uid' = l.employee_uid::text
      where l.linked_user_id = p.user_id)
    order by p.created_at
  loop
    delete from public.employee_account_links where linked_user_id = u.user_id;
    if not exists (select 1 from jsonb_array_elements(v_team) x where x->>'uid' = u.user_id::text) then
      v_team := v_team || jsonb_build_array(jsonb_build_object('uid', u.user_id, 'name', u.name, 'role', u.role));
    end if;
    insert into public.employee_account_links(employee_uid, linked_user_id) values (u.user_id, u.user_id)
      on conflict (employee_uid) do update set linked_user_id = excluded.linked_user_id;
  end loop;

  if v_team is distinct from v_old then
    update public.company set team = v_team, updated_at = clock_timestamp() where id = 1;
  end if;
end $$;
revoke all on function public.sync_team_users() from public, anon, authenticated;

-- The admin publish screen calls this after changing links.
create or replace function public.admin_sync_team() returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'admin only'; end if;
  perform public.sync_team_users();
end $$;
revoke all on function public.admin_sync_team() from public, anon;
grant execute on function public.admin_sync_team() to authenticated;

create or replace function public.sync_team_on_change() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform public.sync_team_users();
  return null;
end $$;
revoke all on function public.sync_team_on_change() from public, anon, authenticated;

drop trigger if exists sync_team_on_account on public.profiles;
create trigger sync_team_on_account after insert or update of approved on public.profiles
  for each row execute function public.sync_team_on_change();
drop trigger if exists sync_team_on_name_insert on public.user_settings;
create trigger sync_team_on_name_insert after insert on public.user_settings
  for each row execute function public.sync_team_on_change();
drop trigger if exists sync_team_on_name_update on public.user_settings;
create trigger sync_team_on_name_update after update of profile on public.user_settings
  for each row when (old.profile is distinct from new.profile) execute function public.sync_team_on_change();

-- Same as before, but the person asking is left out: nobody sends cash to themselves.
create or replace function public.published_company_settings()
returns jsonb language sql stable security definer set search_path=public as $$
  select jsonb_build_object(
    'team', coalesce((
      select jsonb_agg(
        m || jsonb_build_object('registered', exists(
          select 1 from public.employee_account_links l
          join public.profiles p on p.user_id = l.linked_user_id and p.approved
          where l.employee_uid::text = m->>'uid')))
      from jsonb_array_elements(c.team) m
      where not exists (select 1 from public.employee_account_links l
        where l.employee_uid::text = m->>'uid' and l.linked_user_id = auth.uid())
    ), '[]'::jsonb),
    'categories', c.categories,
    'policies', coalesce(c.policies, '{}'::jsonb) - 'float_limits',
    'updated_at', c.updated_at)
  from public.company c
  where c.id = 1 and public.is_approved()
$$;
revoke all on function public.published_company_settings() from public, anon;
grant execute on function public.published_company_settings() to authenticated;

select public.sync_team_users();
