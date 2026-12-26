-- Usage figures for the Admin Home page. Run in the CASH DESK project, after app13.sql. Safe to re-run.
create or replace function public.cashdesk_stats() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_cashdesk_admin() then raise exception 'Cash Desk admin only'; end if;
  return jsonb_build_object(
    'storage_bytes', coalesce((select sum((metadata ->> 'size')::bigint) from storage.objects), 0),
    'storage_files', (select count(*) from storage.objects),
    'db_bytes',      pg_database_size(current_database()),
    'entries',       (select count(*) from public.cd_sales) + (select count(*) from public.cd_bank)
                   + (select count(*) from public.cd_bills) + (select count(*) from public.cd_cheques),
    'users',         (select count(*) from public.cashdesk_admins)
  );
end $$;
revoke all on function public.cashdesk_stats() from public, anon;
grant execute on function public.cashdesk_stats() to authenticated;
