\set ON_ERROR_STOP off
\pset pager off
set client_min_messages = notice;

\echo --- receipt archiving and kitchen item lines
begin;
delete from public.company;
do $$
declare kitchen text := $q$insert into public.transactions(user_id,uid,type,amount,txn_date,notes,category,subcategory,
  vendor_id,vendor,invoice_number,vendor_trn) values (t.S(),t.uid(%s),'expense',10,current_date,'x','%s','Lunch',
  t.V(),'Acme','P7-%s','100000000000003')$q$;
  receipt jsonb := '[{"id":"r1","path":"p/r1.jpg"}]';
begin
  perform t.fixtures();
  update public.company set categories = categories || '[{"name":"Kitchen","subcategories":["Lunch"]}]'::jsonb;
  perform t.approved_expense(t.S(), t.uid(701), 50, current_date, receipt);

  perform t.login(t.S());
  perform t.fails('staff cannot send a kitchen expense without items', format(kitchen, 702, 'Kitchen', 702), 'Kitchen expenses require item lines');
  perform t.works('other categories still need no items', format(kitchen, 703, 'Food', 703));
  perform t.fails('staff cannot run the archive function',
    $q$select public.archive_transaction_receipts(t.S(), t.uid(701), '["p/r1.jpg"]')$q$, 'admin only');

  -- Rules change after the expense was approved.
  perform t.su();
  update public.company set categories = '[{"name":"Other","subcategories":["x"]}]',
    policies = '{"category_monthly_limits":{"Food":1}}';
  perform t.login(t.A());
  perform t.fails('archiving refuses a receipt that is not on the entry',
    $q$select public.archive_transaction_receipts(t.S(), t.uid(701), '["p/nope.jpg"]')$q$, 'changed');
  perform t.works('archiving works after category and limit changes',
    $q$select public.archive_transaction_receipts(t.S(), t.uid(701), '["p/r1.jpg"]')$q$);
  perform t.fails('a real edit is still held to the current rules',
    $q$update public.transactions set amount = 51 where uid = t.uid(701)$q$, 'published company list');
  update public.transactions set attachments = receipt where uid = t.uid(701);
  perform t.su();
  perform t.ok('a stale copy cannot clear the archived flag',
    (select attachments->0->>'archived' = 'true' from public.transactions where uid = t.uid(701)));
end $$;
rollback;
