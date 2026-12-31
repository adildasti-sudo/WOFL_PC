-- WOFL Finance Desk client-error journal.
-- Keeps a small, privacy-safe operational trail on the existing free-tier
-- project. It stores messages and technical context only; no receipts, tokens
-- or request payloads are accepted.

begin;

create table if not exists core.client_error_events (
  id bigint generated always as identity primary key,
  occurred_at timestamptz not null default clock_timestamp(),
  user_id uuid not null default auth.uid(),
  route text not null default '',
  message text not null,
  stack text,
  context jsonb not null default '{}'::jsonb,
  resolved_at timestamptz,
  resolved_by uuid
);

create index if not exists client_error_events_occurred_idx
  on core.client_error_events (occurred_at desc);
create index if not exists client_error_events_unresolved_idx
  on core.client_error_events (resolved_at, occurred_at desc);

alter table core.client_error_events enable row level security;

create or replace function core.log_client_error(
  p_message text,
  p_stack text default null,
  p_route text default '',
  p_context jsonb default '{}'::jsonb
) returns bigint
language plpgsql
security definer
set search_path = core, public
as $$
declare v_id bigint;
begin
  if auth.uid() is null then
    raise exception 'Sign-in is required.' using errcode = '42501';
  end if;
  if nullif(btrim(coalesce(p_message, '')), '') is null then
    raise exception 'An error message is required.' using errcode = '22023';
  end if;
  insert into core.client_error_events(user_id, route, message, stack, context)
  values (
    auth.uid(),
    left(coalesce(p_route, ''), 240),
    left(btrim(p_message), 1000),
    left(nullif(p_stack, ''), 6000),
    case when jsonb_typeof(coalesce(p_context, '{}'::jsonb)) = 'object'
      then p_context else '{}'::jsonb end
  ) returning id into v_id;
  return v_id;
end;
$$;

grant usage on schema core to authenticated;
grant select, update on core.client_error_events to authenticated;
grant usage, select on sequence core.client_error_events_id_seq to authenticated;
grant execute on function core.log_client_error(text, text, text, jsonb) to authenticated;

drop policy if exists client_error_read on core.client_error_events;
create policy client_error_read on core.client_error_events for select to authenticated
  using (public.is_cashdesk_admin() or core.has_permission('audit.view'));

drop policy if exists client_error_update on core.client_error_events;
create policy client_error_update on core.client_error_events for update to authenticated
  using (public.is_cashdesk_admin() or core.has_permission('audit.view'))
  with check (public.is_cashdesk_admin() or core.has_permission('audit.view'));

commit;
