\set ON_ERROR_STOP off
\pset pager off
set client_min_messages = notice;

\echo --- baseline: staff expense waits for approval, then is inserted
do $$ begin
  perform t.fixtures();
  perform t.login(t.S());
  perform t.upsert_expense(t.S(), t.uid(1), 100, current_date);
  perform t.su();
  perform t.ok('new expense is held, not inserted', (select count(*) from public.transactions) = 0
       and (select count(*) from public.change_requests where status = 'pending') = 1);
  perform t.login(t.A());
  perform public.decide_change_request((select id from public.change_requests), 'approve', null, null);
  perform t.su();
  perform t.ok('approval inserts the expense', (select amount from public.transactions where uid = t.uid(1)) = 100);
  raise exception '__rollback__';
exception when others then if sqlerrm <> '__rollback__' then raise notice 'FAIL: unexpected error: %', sqlerrm; end if;
end $$;

\echo --- 1: staff edit of an approved expense
do $$ begin
  perform t.fixtures();
  perform t.approved_expense(t.S(), t.uid(1), 100, current_date);
  perform t.login(t.S());
  perform t.upsert_expense(t.S(), t.uid(1), 150, current_date);
  perform t.su();
  perform t.ok('edit is queued as an edit (has the current row)',
    exists(select 1 from public.change_requests where status = 'pending' and old_row is not null and (new_row->>'amount')::numeric = 150));
  perform t.ok('approved amount is unchanged until approval', (select amount from public.transactions where uid = t.uid(1)) = 100);
  perform t.login(t.A());
  perform t.works('admin can approve the edit',
    $q$ select public.decide_change_request((select id from public.change_requests where status = 'pending'), 'approve', null, null) $q$);
  perform t.su();
  perform t.ok('approved edit updates the row', (select amount from public.transactions where uid = t.uid(1)) = 150);
  perform t.ok('still exactly one row', (select count(*) from public.transactions) = 1);
  raise exception '__rollback__';
exception when others then if sqlerrm <> '__rollback__' then raise notice 'FAIL: unexpected error: %', sqlerrm; end if;
end $$;

\echo --- 2: a sent-back request must not block month close once resubmitted
do $$ declare m date := t.last_month(); d date := t.last_month() + 10; begin
  perform t.fixtures();
  perform t.login(t.S());
  perform t.upsert_expense(t.S(), t.uid(1), 80, d);
  perform t.login(t.A());
  perform public.decide_change_request((select id from public.change_requests where status = 'pending'), 'send_back', 'wrong invoice', null);
  perform t.login(t.S());
  perform t.upsert_expense(t.S(), t.uid(1), 85, d);       -- staff corrects and resubmits
  perform t.login(t.A());
  perform public.decide_change_request((select id from public.change_requests where status = 'pending'), 'approve', null, null);
  perform t.works('month closes after the corrected request is approved', format('select public.close_month(%L)', m));
  raise exception '__rollback__';
exception when others then if sqlerrm <> '__rollback__' then raise notice 'FAIL: unexpected error: %', sqlerrm; end if;
end $$;

\echo --- 2b: an abandoned sent-back request can be closed by an admin
do $$ declare m date := t.last_month(); d date := t.last_month() + 10; begin
  perform t.fixtures();
  perform t.login(t.S());
  perform t.upsert_expense(t.S(), t.uid(1), 80, d);
  perform t.login(t.A());
  perform public.decide_change_request((select id from public.change_requests where status = 'pending'), 'send_back', 'wrong invoice', null);
  perform t.fails('month close is blocked while a request is sent back', format('select public.close_month(%L)', m), 'returned');
  perform t.works('admin can reject a sent-back request',
    $q$ select public.decide_change_request((select id from public.change_requests where status = 'needs_changes'), 'reject', 'abandoned', null) $q$);
  perform t.works('month then closes', format('select public.close_month(%L)', m));
  perform t.fails('admin cannot send back an already decided request',
    $q$ select public.decide_change_request((select id from public.change_requests limit 1), 'send_back', 'x', null) $q$, 'no longer');
  raise exception '__rollback__';
exception when others then if sqlerrm <> '__rollback__' then raise notice 'FAIL: unexpected error: %', sqlerrm; end if;
end $$;

\echo --- 3: reimbursement payment, and staff cannot abuse the same exemption
do $$ declare cid bigint; begin
  perform t.fixtures();
  perform t.login(t.S());
  perform public.submit_reimbursement_claim(t.uid(7), 60, current_date, 'Food', 'taxi', '[]');
  perform t.login(t.A());
  cid := (select id from public.reimbursement_claims);
  perform public.decide_reimbursement_claim(cid, true, null);
  perform t.works('admin can record the reimbursement payment', format('select public.record_reimbursement_payment(%s, %L)', cid, 'REF-1'));
  perform t.su();
  perform t.ok('claim is paid and one expense was recorded',
    (select status from public.reimbursement_claims) = 'paid'
    and (select count(*) from public.transactions where source = 'reimbursement' and amount = 60) = 1);
  raise exception '__rollback__';
exception when others then if sqlerrm <> '__rollback__' then raise notice 'FAIL: unexpected error: %', sqlerrm; end if;
end $$;

do $$ declare cid bigint; pay uuid; begin
  perform t.fixtures();
  perform t.login(t.S());
  perform public.submit_reimbursement_claim(t.uid(7), 60, current_date, 'Food', 'taxi', '[]');
  pay := (select payment_txn_uid from public.reimbursement_claims);
  perform t.fails('staff cannot skip the vendor rule by calling an expense "reimbursement"',
    format($q$ insert into public.transactions(user_id,uid,type,amount,txn_date,notes,category,subcategory,source)
      values (%L,%L,'expense',5,current_date,'x','Food','Lunch','reimbursement') $q$, t.S(), pay), 'vendor');
  perform t.fails('staff expense with no vendor is still refused',
    format($q$ insert into public.transactions(user_id,uid,type,amount,txn_date,notes,category,subcategory)
      values (%L,%L,'expense',5,current_date,'x','Food','Lunch') $q$, t.S(), t.uid(9)), 'vendor');
  raise exception '__rollback__';
exception when others then if sqlerrm <> '__rollback__' then raise notice 'FAIL: unexpected error: %', sqlerrm; end if;
end $$;

\echo --- 4: archiving receipts on old entries (closed month, entry predates vendors)
do $$ declare m date := t.last_month(); d date := t.last_month() + 10; begin
  perform t.fixtures();
  -- a legacy expense recorded before vendors existed
  alter table public.transactions disable trigger b_validate_transaction_vendor;
  insert into public.transactions(user_id, uid, type, amount, txn_date, notes, category, subcategory, attachments)
    values (t.S(), t.uid(1), 'expense', 40, d, 'old', 'Food', 'Lunch',
            '[{"id":"r1","path":"b0000000-0000-0000-0000-000000000002/11111111-0000-0000-0000-000000000001/r1.jpg"}]');
  alter table public.transactions enable trigger b_validate_transaction_vendor;
  perform t.login(t.A());
  perform public.close_month(m);
  perform t.works('admin can mark a receipt archived on a closed-month entry without a vendor',
    $q$ update public.transactions set attachments = '[{"id":"r1","path":"p","archived":true}]' where uid = '11111111-0000-0000-0000-000000000001' $q$);
  perform t.fails('amount of a closed-month entry is still locked',
    $q$ update public.transactions set amount = 41 where uid = '11111111-0000-0000-0000-000000000001' $q$, 'locked');
  raise exception '__rollback__';
exception when others then if sqlerrm <> '__rollback__' then raise notice 'FAIL: unexpected error: %', sqlerrm; end if;
end $$;

\echo --- 5: company balance must not count internal transfers twice
do $$ declare m date := t.last_month(); d date := t.last_month() + 10; req bigint; tot jsonb; bal numeric; begin
  perform t.fixtures();
  perform t.login(t.A());
  insert into public.transactions(user_id, uid, type, amount, txn_date, notes, source)
    values (t.A(), t.uid(1), 'received', 1000, d, 'bank', 'bank');
  insert into public.transactions(user_id, uid, type, amount, txn_date, notes, employee_uid, employee_name)
    values (t.A(), t.uid(2), 'transfer', 500, d, 'float', t.RE(), 'Recv');      -- to a linked account: waits for R
  perform t.login(t.R());
  req := (select id from public.cash_transfer_requests where status = 'pending');
  perform public.decide_cash_transfer(req, true, null);
  perform t.approved_expense(t.R(), t.uid(3), 200, d);                            -- R spends 200
  perform t.login(t.A());
  tot := public.admin_ledger_totals();
  perform t.ok('income excludes the internal receipt', (tot->>'received')::numeric = 1000);
  perform t.ok('expenses are 200', (tot->>'expenses')::numeric = 200);
  perform t.ok('a confirmed internal transfer is not an outflow', (tot->>'transferred')::numeric = 0);
  bal := (select closing_balance from public.close_month(m));
  perform t.ok('closing balance is 800 (1000 in, 200 spent)', bal = 800);
  raise exception '__rollback__';
exception when others then if sqlerrm <> '__rollback__' then raise notice 'FAIL: unexpected error: %', sqlerrm; end if;
end $$;

do $$ declare tot jsonb; begin
  perform t.fixtures();
  perform t.login(t.A());
  insert into public.transactions(user_id, uid, type, amount, txn_date, notes, source)
    values (t.A(), t.uid(1), 'received', 1000, current_date, 'bank', 'bank');
  insert into public.transactions(user_id, uid, type, amount, txn_date, notes, employee_uid, employee_name)
    values (t.A(), t.uid(2), 'transfer', 300, current_date, 'to outside person', gen_random_uuid(), 'Outside');
  tot := public.admin_ledger_totals();
  perform t.ok('a transfer to someone with no account still leaves the company', (tot->>'transferred')::numeric = 300);
  perform t.login(t.A());
  insert into public.transactions(user_id, uid, type, amount, txn_date, notes, employee_uid, employee_name)
    values (t.A(), t.uid(3), 'transfer', 100, current_date, 'pending', t.RE(), 'Recv');
  tot := public.admin_ledger_totals();
  perform t.ok('an unconfirmed transfer is not recorded yet', (tot->>'transferred')::numeric = 300);
  raise exception '__rollback__';
exception when others then if sqlerrm <> '__rollback__' then raise notice 'FAIL: unexpected error: %', sqlerrm; end if;
end $$;

\echo --- 9: a rejection is stored as the status the app understands
do $$ begin
  perform t.fixtures();
  perform t.login(t.S());
  perform t.upsert_expense(t.S(), t.uid(1), 100, current_date);
  perform t.login(t.A());
  perform public.decide_change_request((select id from public.change_requests), 'reject', 'no receipt', null);
  perform t.su();
  perform t.ok('status is "rejected" with the reason', (select status from public.change_requests) = 'rejected'
    and (select decision_reason from public.change_requests) = 'no receipt');
  raise exception '__rollback__';
exception when others then if sqlerrm <> '__rollback__' then raise notice 'FAIL: unexpected error: %', sqlerrm; end if;
end $$;

\echo --- 6: withdrawing a never-approved expense
do $$ begin
  perform t.fixtures();
  perform t.login(t.S());
  perform t.upsert_expense(t.S(), t.uid(1), 100, current_date);
  perform t.works('staff can withdraw their pending new expense', format('select public.withdraw_change_request(%L)', t.uid(1)));
  perform t.su();
  perform t.ok('request is withdrawn and dismissed',
    (select status from public.change_requests) = 'withdrawn' and (select dismissed_at from public.change_requests) is not null);
  perform t.login(t.A());
  perform t.fails('admin can no longer approve it',
    $q$ select public.decide_change_request((select id from public.change_requests), 'approve', null, null) $q$, 'no longer');
  raise exception '__rollback__';
exception when others then if sqlerrm <> '__rollback__' then raise notice 'FAIL: unexpected error: %', sqlerrm; end if;
end $$;

do $$ begin
  perform t.fixtures();
  perform t.login(t.S());
  perform t.upsert_expense(t.S(), t.uid(1), 100, current_date);
  perform t.login(t.A());
  perform public.decide_change_request((select id from public.change_requests), 'reject', 'no receipt', null);
  perform t.login(t.S());
  perform public.withdraw_change_request(t.uid(1));
  perform t.su();
  perform t.ok('a rejected request keeps its status but is dismissed so it stops coming back',
    (select status from public.change_requests) = 'rejected' and (select dismissed_at from public.change_requests) is not null);
  raise exception '__rollback__';
exception when others then if sqlerrm <> '__rollback__' then raise notice 'FAIL: unexpected error: %', sqlerrm; end if;
end $$;

do $$ begin
  perform t.fixtures();
  perform t.approved_expense(t.S(), t.uid(1), 100, current_date);
  perform t.login(t.S());
  perform t.upsert_expense(t.S(), t.uid(1), 120, current_date);           -- edit of an approved entry
  perform public.withdraw_change_request(t.uid(1));
  perform t.su();
  perform t.ok('withdraw never touches an edit of an approved entry',
    (select status from public.change_requests where old_row is not null) = 'pending');
  perform t.login(t.S2());
  perform public.withdraw_change_request(t.uid(1));
  perform t.su();
  perform t.ok('another user cannot withdraw it', (select status from public.change_requests where old_row is not null) = 'pending');
  raise exception '__rollback__';
exception when others then if sqlerrm <> '__rollback__' then raise notice 'FAIL: unexpected error: %', sqlerrm; end if;
end $$;

\echo --- 7: confirmed transfers cannot be silently edited
do $$ declare req bigint; begin
  perform t.fixtures();
  perform t.login(t.S());
  insert into public.transactions(user_id, uid, type, amount, txn_date, notes, employee_uid, employee_name)
    values (t.S(), t.uid(1), 'transfer', 50, current_date, 'float', t.RE(), 'Recv');
  perform t.login(t.R());
  req := (select id from public.cash_transfer_requests);
  perform public.decide_cash_transfer(req, true, null);
  perform t.login(t.S());
  perform t.fails('editing the amount of a confirmed transfer is refused',
    format($q$ insert into public.transactions(user_id,uid,type,amount,txn_date,notes,employee_uid,employee_name)
      values (%L,%L,'transfer',999,current_date,'float',%L,'Recv')
      on conflict (user_id,uid) do update set amount = excluded.amount $q$, t.S(), t.uid(1), t.RE()), 'confirmed');
  perform t.works('re-sending the identical confirmed transfer is harmless',
    format($q$ insert into public.transactions(user_id,uid,type,amount,txn_date,notes,employee_uid,employee_name)
      values (%L,%L,'transfer',50,current_date,'float',%L,'Recv')
      on conflict (user_id,uid) do update set amount = excluded.amount $q$, t.S(), t.uid(1), t.RE()));
  perform t.su();
  perform t.ok('server amount is unchanged', (select amount from public.transactions where uid = t.uid(1) and type = 'transfer') = 50);
  raise exception '__rollback__';
exception when others then if sqlerrm <> '__rollback__' then raise notice 'FAIL: unexpected error: %', sqlerrm; end if;
end $$;

\echo --- 8: receipt files
do $$ declare n int; begin
  perform t.fixtures();
  insert into storage.objects(bucket_id, name) values
    ('receipts', t.S()::text || '/' || t.uid(7) || '/claim.jpg'),
    ('receipts', t.S()::text || '/' || t.uid(8) || '/spare.jpg');
  perform t.login(t.S());
  perform public.submit_reimbursement_claim(t.uid(7), 60, current_date, 'Food', 'taxi',
    jsonb_build_array(jsonb_build_object('id', 'c1', 'path', t.S()::text || '/' || t.uid(7) || '/claim.jpg')));
  delete from storage.objects where name = t.S()::text || '/' || t.uid(7) || '/claim.jpg';
  get diagnostics n = row_count;
  perform t.ok('staff cannot delete a receipt that belongs to their claim', n = 0);
  delete from storage.objects where name = t.S()::text || '/' || t.uid(8) || '/spare.jpg';
  get diagnostics n = row_count;
  perform t.ok('staff can still delete an unused file of their own', n = 1);
  raise exception '__rollback__';
exception when others then if sqlerrm <> '__rollback__' then raise notice 'FAIL: unexpected error: %', sqlerrm; end if;
end $$;

do $$ declare att jsonb := jsonb_build_array(jsonb_build_object('id', 'a1', 'name', 'r', 'mime', 'image/jpeg', 'size', 1, 'path', 'p/original.jpg')); begin
  perform t.fixtures();
  perform t.approved_expense(t.S(), t.uid(1), 100, current_date, att);
  perform t.login(t.S());
  update public.transactions set attachments = jsonb_build_array(jsonb_build_object('id', 'a1', 'name', 'r', 'mime', 'image/jpeg', 'size', 1, 'path', 'p/swapped.jpg'))
    where uid = t.uid(1);
  perform t.su();
  perform t.ok('swapping the file behind an approved receipt is held for approval',
    (select attachments->0->>'path' from public.transactions where uid = t.uid(1)) = 'p/original.jpg'
    and exists(select 1 from public.change_requests where status = 'pending' and old_row is not null));
  raise exception '__rollback__';
exception when others then if sqlerrm <> '__rollback__' then raise notice 'FAIL: unexpected error: %', sqlerrm; end if;
end $$;

do $$ declare att jsonb := jsonb_build_array(jsonb_build_object('id', 'a1', 'path', 'p/original.jpg')); begin
  perform t.fixtures();
  perform t.approved_expense(t.S(), t.uid(1), 100, current_date, att);
  perform t.login(t.S());
  update public.transactions set attachments = att || jsonb_build_array(jsonb_build_object('id', 'a2', 'path', 'p/extra.jpg'))
    where uid = t.uid(1);
  perform t.su();
  perform t.ok('adding another receipt needs no approval',
    jsonb_array_length((select attachments from public.transactions where uid = t.uid(1))) = 2
    and not exists(select 1 from public.change_requests where status = 'pending'));
  perform t.login(t.S());
  update public.transactions set amount = 1 where uid = t.uid(1);
  perform t.su();
  perform t.ok('changing the amount directly is still held for approval',
    (select amount from public.transactions where uid = t.uid(1)) = 100
    and exists(select 1 from public.change_requests where status = 'pending'));
  raise exception '__rollback__';
exception when others then if sqlerrm <> '__rollback__' then raise notice 'FAIL: unexpected error: %', sqlerrm; end if;
end $$;
