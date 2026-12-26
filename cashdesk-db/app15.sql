-- Remove the old workbook view's data. Run in the CASH DESK project, after app14.sql. Safe to re-run.
-- This cannot be undone: export anything you want to keep first.
drop policy if exists cashdesk_read on storage.objects;
drop table if exists public.cashdesk_edits, public.cashdesk_edit_log;
drop function if exists public.log_cashdesk_edit();
