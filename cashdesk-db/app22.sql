-- Remove direct client access to the audit trigger function.
-- Trigger execution continues to work after the trigger has been created.
revoke all on function public.cd_log() from public, anon, authenticated;
