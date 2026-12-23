-- Phase 5: audit trail screen. Run after phase4.sql; safe to run again.
create index if not exists master_history_time on public.master_history(recorded_at desc);
-- Vendor requests join the history, so a rejected vendor shows too.
drop trigger if exists log_master_change on public.vendor_requests;
create trigger log_master_change after insert or update or delete on public.vendor_requests
  for each row execute function public.log_master_change();
