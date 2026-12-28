-- Two admins for every new account and every new admin. Run in the PETTY CASH project. Safe to re-run.
-- With fewer than two approved admins, one approval is still enough (otherwise nobody could be added).
alter table public.profiles add column if not exists first_approved_by uuid;
alter table public.profiles add column if not exists admin_proposed_by uuid;

-- no invite code may approve an account by itself any more
update public.app_config set value = '' where key = 'invite_code';
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (user_id, email, approved, approval_status)
  values (new.id, new.email, false, 'pending') on conflict (user_id) do nothing;
  return new;
end $$;

create or replace function public.admin_count() returns int language sql stable security definer set search_path = public as
$$ select count(*)::int from public.profiles where approved and is_admin $$;
revoke all on function public.admin_count() from public, anon, authenticated;

-- access can only be given through the two functions below, never by editing the row
create or replace function public.guard_profile_access() returns trigger
language plpgsql security definer set search_path = public as $$
declare trusted boolean := auth.uid() is null or coalesce(current_setting('wofl.access', true), '') = 'ok';
begin
  if not trusted and ((new.approved and not old.approved) or (new.is_admin and not old.is_admin)
      or (new.first_approved_by is not null and new.first_approved_by is distinct from old.first_approved_by)
      or (new.admin_proposed_by is not null and new.admin_proposed_by is distinct from old.admin_proposed_by)) then
    raise exception 'Use Approve or Make admin: two admins are needed';
  end if;
  if auth.uid() is not null and old.approved and old.is_admin and not (new.approved and new.is_admin)
     and (select count(*) from public.profiles where approved and is_admin and user_id <> old.user_id) < 2 then
    raise exception 'This would leave fewer than two admins. It can only be done in Supabase';
  end if;
  if old.approved and not new.approved then new.first_approved_by := null; new.admin_proposed_by := null; new.is_admin := false; end if;
  return new;
end $$;
drop trigger if exists guard_profile_access on public.profiles;
create trigger guard_profile_access before update on public.profiles for each row execute function public.guard_profile_access();

create or replace function public.decide_user_access(p_user_id uuid, p_status text, p_reason text default null)
returns void language plpgsql security definer set search_path = public as $$
declare p public.profiles;
begin
  if not public.is_admin() then raise exception 'admin only'; end if;
  if p_status is null or p_status not in ('approved', 'rejected') then raise exception 'invalid account decision'; end if;
  if p_user_id = auth.uid() and p_status = 'rejected' then raise exception 'you cannot reject your own admin account'; end if;
  if p_status = 'rejected' and nullif(btrim(p_reason), '') is null then
    raise exception 'a reason is required when rejecting an account';
  end if;
  select * into p from public.profiles where user_id = p_user_id for update;
  if not found then raise exception 'account not found'; end if;
  perform set_config('wofl.access', 'ok', true);
  if p_status = 'rejected' then
    -- the guard still counts admins here, because auth.uid() is set and the row loses access
    update public.profiles set approval_status = 'rejected', approved = false, is_admin = false,
      first_approved_by = null, admin_proposed_by = null, approval_reason = btrim(p_reason) where user_id = p_user_id;
  elsif not p.approved then
    if public.admin_count() >= 2 and not exists (select 1 from public.profiles where user_id = p.first_approved_by and approved and is_admin) then
      update public.profiles set first_approved_by = auth.uid(), approval_status = 'pending', approval_reason = null where user_id = p_user_id;
    elsif public.admin_count() >= 2 and p.first_approved_by = auth.uid() then
      raise exception 'You gave the first approval. Another admin must confirm it';
    else
      update public.profiles set approval_status = 'approved', approved = true, approval_reason = null where user_id = p_user_id;
    end if;
  end if;
  perform set_config('wofl.access', '', true);
end $$;

create or replace function public.decide_admin(p_user_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare p public.profiles;
begin
  if not public.is_admin() then raise exception 'admin only'; end if;
  select * into p from public.profiles where user_id = p_user_id and approved for update;
  if not found then raise exception 'approve the account first'; end if;
  if p.is_admin then return; end if;
  perform set_config('wofl.access', 'ok', true);
  if public.admin_count() >= 2 and not exists (select 1 from public.profiles where user_id = p.admin_proposed_by and approved and is_admin) then
    update public.profiles set admin_proposed_by = auth.uid() where user_id = p_user_id;
  elsif public.admin_count() >= 2 and p.admin_proposed_by = auth.uid() then
    raise exception 'You proposed this. Another admin must confirm it';
  else
    update public.profiles set is_admin = true, admin_proposed_by = null where user_id = p_user_id;
  end if;
  perform set_config('wofl.access', '', true);
end $$;
revoke all on function public.decide_admin(uuid) from public, anon;
grant execute on function public.decide_admin(uuid) to authenticated;
