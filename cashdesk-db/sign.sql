-- Signature requests and their audit trail. CASH DESK project. Safe to re-run.
-- Nobody writes the table directly: actor and time are stamped here, so the trail cannot be edited from the app.
create table if not exists public.cd_sign(
  id uuid primary key default gen_random_uuid(), title text not null, file text not null,
  fields jsonb not null default '[]', created_by uuid not null, to_user uuid not null,
  status text not null default 'pending' check (status in ('pending','completed','declined','cancelled')),
  log jsonb not null default '[]', created_at timestamptz not null default now());
alter table public.cd_sign enable row level security;
drop policy if exists admins_read on public.cd_sign;
create policy admins_read on public.cd_sign for select to authenticated using (public.is_cashdesk_admin());
revoke all on public.cd_sign from anon, authenticated;
grant select on public.cd_sign to authenticated;

create or replace function public.cd_sign_people() returns table(user_id uuid, email text)
language sql security definer set search_path = '' as $$
  select u.id, u.email::text from public.cashdesk_admins a join auth.users u on u.id = a.user_id
  where public.is_cashdesk_admin() $$;

create or replace function public.cd_sign_entry(what text, detail text) returns jsonb
language sql security definer set search_path = '' as $$
  select jsonb_build_object('at', now(), 'by', (select email from auth.users where id = auth.uid()), 'what', what, 'detail', detail) $$;

create or replace function public.cd_sign_send(p_title text, p_file text, p_fields jsonb, p_to uuid, p_hash text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare new_id uuid;
begin
  if not public.is_cashdesk_admin() or not exists(select 1 from public.cashdesk_admins where user_id = p_to) or p_to = auth.uid()
    then raise exception 'Choose another Cash Desk user.'; end if;
  insert into public.cd_sign(title,file,fields,created_by,to_user,log)
    values(p_title,p_file,p_fields,auth.uid(),p_to,jsonb_build_array(public.cd_sign_entry('Sent for signature','SHA-256 '||p_hash)))
    returning id into new_id;
  return new_id;
end $$;

-- the person asked may sign or decline; the sender may cancel; only while pending
create or replace function public.cd_sign_act(p_id uuid, p_action text, p_file text default null, p_detail text default '') returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.cd_sign set
    status = case p_action when 'sign' then 'completed' when 'decline' then 'declined' else 'cancelled' end,
    file = coalesce(p_file, file),
    log = log || public.cd_sign_entry(case p_action when 'sign' then 'Signed' when 'decline' then 'Declined' else 'Cancelled' end, p_detail)
  where id = p_id and status = 'pending' and public.is_cashdesk_admin()
    and ((p_action in ('sign','decline') and to_user = auth.uid()) or (p_action = 'cancel' and created_by = auth.uid()));
  if not found then raise exception 'This request is closed or is not yours to act on.'; end if;
end $$;
revoke execute on function public.cd_sign_entry(text,text) from public, anon, authenticated;
revoke execute on function public.cd_sign_people(), public.cd_sign_send(text,text,jsonb,uuid,text), public.cd_sign_act(uuid,text,text,text) from public, anon;
grant execute on function public.cd_sign_people(), public.cd_sign_send(text,text,jsonb,uuid,text), public.cd_sign_act(uuid,text,text,text) to authenticated;
