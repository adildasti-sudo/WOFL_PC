-- Data as the previous migrations leave it after the bugs have happened.
select t.fixtures();
insert into public.transactions(user_id, uid, type, amount, txn_date, notes, category, subcategory, vendor_id, vendor, invoice_number, vendor_trn)
  values (t.S(), t.uid(1), 'expense', 100, current_date, 'lunch', 'Food', 'Lunch', t.V(), 'Acme', 'INV-1', '100000000000003');
-- bug 1 leftover: an edit filed as a "new expense" although the entry exists
insert into public.change_requests(id, user_id, uid, old_row, new_row, status) overriding system value
  values (1, t.S(), t.uid(1), null,
          (select to_jsonb(x) || '{"amount":150}'::jsonb from public.transactions x where uid = t.uid(1)), 'pending');
-- bug 2 leftovers: a sent-back request that was resubmitted and approved, and one that was abandoned
insert into public.change_requests(id, user_id, uid, old_row, new_row, status) overriding system value values
  (2, t.S(), t.uid(2), null, '{"txn_date":"2026-01-05","type":"expense","amount":5}', 'needs_changes'),
  (3, t.S(), t.uid(2), null, '{"txn_date":"2026-01-05","type":"expense","amount":6}', 'approved'),
  (4, t.S(), t.uid(3), null, '{"txn_date":"2026-01-06","type":"expense","amount":7}', 'needs_changes');
-- bug 9 leftover
insert into public.change_requests(id, user_id, uid, old_row, new_row, status) overriding system value
  values (5, t.S(), t.uid(4), null, '{"txn_date":"2026-01-07","type":"expense","amount":8}', 'reject');
-- a month that was already closed (must not be touched)
insert into public.month_closures(closed_month, closing_balance, closed_by) values ('2026-01-01', 123.45, t.A());
