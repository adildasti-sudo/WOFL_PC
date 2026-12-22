\set ON_ERROR_STOP off
set client_min_messages = notice;
\echo --- upgrade: existing data after audit_fixes.sql (applied twice)
do $$ begin
  perform t.ok('resubmitted sent-back request is retired', (select status from public.change_requests where id = 2) = 'superseded');
  perform t.ok('the approved request is untouched', (select status from public.change_requests where id = 3) = 'approved');
  perform t.ok('an abandoned sent-back request stays open for the admin', (select status from public.change_requests where id = 4) = 'needs_changes');
  perform t.ok('old "reject" rows now read "rejected"', (select status from public.change_requests where id = 5) = 'rejected');
  perform t.ok('closed months keep their stored balance', (select closing_balance from public.month_closures where closed_month = '2026-01-01') = 123.45);
  perform t.ok('the stuck edit still has its amount', (select amount from public.transactions where uid = t.uid(1)) = 100);
  perform t.login(t.A());
  perform t.works('the leftover "new expense" edit can now be approved', $q$ select public.decide_change_request(1, 'approve', null, null) $q$);
  perform t.su();
  perform t.ok('and it updated the existing entry', (select amount from public.transactions where uid = t.uid(1)) = 150
    and (select count(*) from public.transactions where uid = t.uid(1)) = 1);
  perform t.login(t.A());
  perform t.works('admin can close the abandoned sent-back request', $q$ select public.decide_change_request(4, 'reject', 'abandoned', null) $q$);
end $$;
