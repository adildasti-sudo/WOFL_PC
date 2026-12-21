-- Run after audit_workflow.sql.
-- Lets approved staff propose vendors without granting them direct vendor-directory writes.

create table if not exists public.vendor_requests (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  requested_name text not null check (length(btrim(requested_name)) between 1 and 160),
  requested_trn text not null check (length(btrim(requested_trn)) between 1 and 40),
  status text not null default 'pending'
    check (status in ('pending', 'approved', 'rejected')),
  decision_action text
    check (decision_action is null or decision_action in ('approve', 'approve_modified', 'reject')),
  decision_reason text,
  approved_vendor_id uuid references public.vendors(id) on delete set null,
  approved_name text,
  approved_trn text,
  created_at timestamptz not null default now(),
  decided_at timestamptz,
  decided_by uuid references auth.users(id)
);

create unique index if not exists vendor_requests_pending_name_unique
  on public.vendor_requests (lower(regexp_replace(btrim(requested_name), '\s+', ' ', 'g')))
  where status = 'pending';
create unique index if not exists vendor_requests_pending_trn_unique
  on public.vendor_requests (upper(regexp_replace(btrim(requested_trn), '\s+', '', 'g')))
  where status = 'pending';

alter table public.vendor_requests enable row level security;
revoke all on public.vendor_requests from public, anon;
grant select on public.vendor_requests to authenticated;
drop policy if exists vendor_requests_read on public.vendor_requests;
create policy vendor_requests_read on public.vendor_requests for select to authenticated
  using (user_id = auth.uid() or public.is_admin());

create or replace function public.submit_vendor_request(p_name text, p_vendor_trn text)
returns bigint language plpgsql security definer set search_path=public, pg_temp as $$
declare
  normalized_name text;
  normalized_trn text;
  request_id bigint;
begin
  if auth.uid() is null or not public.is_approved() or public.is_admin() then
    raise exception 'An approved staff account is required to request a vendor';
  end if;

  normalized_name := btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g'));
  normalized_trn := btrim(coalesce(p_vendor_trn, ''));
  if length(normalized_name) not between 1 and 160 then
    raise exception 'Vendor name must be between 1 and 160 characters';
  end if;
  if length(normalized_trn) not between 1 and 40 then
    raise exception 'Vendor TRN must be between 1 and 40 characters';
  end if;

  if exists (
    select 1 from public.vendors v
    where lower(regexp_replace(btrim(v.name), '\s+', ' ', 'g')) = lower(normalized_name)
       or upper(regexp_replace(btrim(v.vendor_trn), '\s+', '', 'g'))
          = upper(regexp_replace(normalized_trn, '\s+', '', 'g'))
  ) then
    raise exception 'A vendor with that name or TRN already exists';
  end if;

  insert into public.vendor_requests (user_id, requested_name, requested_trn)
  values (auth.uid(), normalized_name, normalized_trn)
  returning id into request_id;
  return request_id;
exception
  when unique_violation then
    raise exception 'A request for that vendor name or TRN is already awaiting review';
end $$;
revoke all on function public.submit_vendor_request(text, text) from public, anon;
grant execute on function public.submit_vendor_request(text, text) to authenticated;

create or replace function public.decide_vendor_request(
  p_request_id bigint,
  p_action text,
  p_name text default null,
  p_vendor_trn text default null,
  p_reason text default null
)
returns uuid language plpgsql security definer set search_path=public, pg_temp as $$
declare
  request public.vendor_requests;
  final_name text;
  final_trn text;
  created_vendor_id uuid;
begin
  if not public.is_admin() then raise exception 'admin only'; end if;
  if p_action is null or p_action not in ('approve', 'approve_modified', 'reject') then
    raise exception 'invalid vendor request decision';
  end if;
  if p_action = 'reject' and nullif(btrim(p_reason), '') is null then
    raise exception 'a reason is required when rejecting a vendor';
  end if;

  select * into request
  from public.vendor_requests
  where id = p_request_id and status = 'pending'
  for update;
  if not found then raise exception 'vendor request not found or already decided'; end if;

  if p_action = 'reject' then
    update public.vendor_requests
    set status = 'rejected', decision_action = p_action, decision_reason = btrim(p_reason),
        decided_at = now(), decided_by = auth.uid()
    where id = p_request_id;
    return null;
  end if;

  final_name := case when p_action = 'approve' then request.requested_name
    else btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g')) end;
  final_trn := case when p_action = 'approve' then request.requested_trn
    else btrim(coalesce(p_vendor_trn, '')) end;
  if length(final_name) not between 1 and 160 then
    raise exception 'Vendor name must be between 1 and 160 characters';
  end if;
  if length(final_trn) not between 1 and 40 then
    raise exception 'Vendor TRN must be between 1 and 40 characters';
  end if;

  begin
    insert into public.vendors (name, vendor_trn)
    values (final_name, final_trn)
    returning id into created_vendor_id;
  exception
    when unique_violation then
      raise exception 'A vendor with that name or TRN already exists; modify the proposal or reject it';
  end;

  update public.vendor_requests
  set status = 'approved', decision_action = p_action,
      approved_vendor_id = created_vendor_id, approved_name = final_name, approved_trn = final_trn,
      decided_at = now(), decided_by = auth.uid()
  where id = p_request_id;
  return created_vendor_id;
end $$;
revoke all on function public.decide_vendor_request(bigint, text, text, text, text) from public, anon;
grant execute on function public.decide_vendor_request(bigint, text, text, text, text) to authenticated;
