# Supabase setup after this change

The app deployment and the database changes are separate. Merging the pull request publishes the web app, but it does **not** run SQL in your Supabase project.

## Current ERP/payroll additions

Before using the new payroll batch split, run `supabase/phase33.sql` in the Petty Cash Supabase project after `phase32.sql`. It adds component-aware payment lines and deterministic transfer references. A positive **Bonus / adjustment** is then represented as its own transfer line and can be matched to a bank row by reference and amount; existing pay lines remain valid and are treated as Salary.

For automatic Finance Desk posting, run `cashdesk-db/app48.sql` after `app47.sql` in the Finance Desk project. It posts new `cd_sales` and `cd_bank` rows to the mapped ERP accounts, while retaining historical legacy journals unchanged. Test both migrations in a non-production project first and keep a backup.

## Earlier migrations (skip if already installed)

These steps document the earlier app migrations. You have confirmed that your staging Supabase project already has `schema.sql`, `approvals.sql`, `company.sql`, `security_hardening.sql`, and `audit_followup.sql`, so you can skip this section. Do not rerun those files for vendor workflows. The already-tested vendor directory migration and the new staff proposal migration are documented separately below.

1. **Save a backup first.** In the app, open **Admin → Settings** and download **Full data — JSON**; it now includes reimbursement claim records. Receipt photos are separate: archive each needed month and save the ZIP somewhere safe. Monthly receipt ZIPs include both transaction and reimbursement receipts; the JSON file does not contain the photos.
2. Open [Supabase](https://supabase.com/dashboard), select the WOFL project, then open **SQL Editor**.
3. In this repository, open `supabase/security_hardening.sql`. Copy the whole file.
4. In Supabase SQL Editor, choose **New query**, paste the SQL, and click **Run**. Wait for the success result. If Supabase shows an error, stop and keep the error text; do not try to repair the SQL by guessing.
5. Confirm the migration ran by executing these read-only checks in a new SQL query:

   ```sql
   select value = '' as manual_approval_only
   from public.app_config
   where key = 'invite_code';

   select policyname, cmd
   from pg_policies
   where schemaname = 'storage'
     and tablename = 'objects'
     and policyname = 'receipts_update';

   select policyname, cmd
   from pg_policies
   where schemaname = 'public'
     and tablename in ('transactions', 'employees')
     and policyname in ('transactions_admin_delete', 'employees_admin_delete');

   select count(*) as recorded_changes
   from public.transaction_audit;

   select column_name, is_nullable
   from information_schema.columns
   where table_schema = 'public'
     and table_name = 'change_requests'
     and column_name in ('old_row', 'decided_by', 'decision_reason')
   order by column_name;

   select pg_get_function_identity_arguments(p.oid) as function_arguments
   from pg_proc p
   join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname = 'decide_change';

   select pg_get_triggerdef(t.oid) as trigger_definition
   from pg_trigger t
   join pg_class c on c.oid = t.tgrelid
   join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public' and c.relname = 'transactions'
     and t.tgname = 'guard_transactions';

   select to_regclass('public.month_closures') as month_close_table;

   select pg_get_function_identity_arguments(p.oid) as function_arguments
   from pg_proc p
   join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname = 'close_month';

   select pg_get_triggerdef(t.oid) as trigger_definition
   from pg_trigger t
   join pg_class c on c.oid = t.tgrelid
   join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public' and c.relname = 'transactions'
     and t.tgname = 'a_guard_closed_month';

   select to_regclass('public.cash_transfer_requests') as transfer_request_table;

   select to_regclass('public.employee_account_links') as private_team_link_table;

   select c.relrowsecurity as row_level_security_enabled
   from pg_class c
   where c.oid = 'public.employee_account_links'::regclass;

   select policyname, cmd
   from pg_policies
   where schemaname = 'public'
     and tablename = 'employee_account_links';

   select p.proname, pg_get_function_identity_arguments(p.oid) as function_arguments
   from pg_proc p
   join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public'
     and p.proname in ('decide_cash_transfer', 'cancel_cash_transfer')
   order by p.proname;

   select to_regclass('public.reimbursement_claims') as reimbursement_claims_table;

   select c.relrowsecurity as row_level_security_enabled
   from pg_class c
   where c.oid = 'public.reimbursement_claims'::regclass;

   select policyname, cmd
   from pg_policies
   where schemaname = 'public' and tablename = 'reimbursement_claims';

   select p.proname, pg_get_function_identity_arguments(p.oid) as function_arguments
   from pg_proc p
   join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public'
     and p.proname in ('submit_reimbursement_claim', 'decide_reimbursement_claim',
                       'record_reimbursement_payment', 'cancel_reimbursement_claim',
                       'archive_reimbursement_receipts')
   order by p.proname;
   ```

   `manual_approval_only` should be `true` when the example invite code was still installed. The old-delete and receipt-update policy queries should return no rows. The audit count can be zero until a transaction is created or changed. `old_row` should say `YES` under `is_nullable`; `decide_change` should include `p_reason text`; the month close and private team-link checks should return their table names; row-level security should be `true` for the private team-link table with an admin policy; `cash_transfer_requests` and `reimbursement_claims` should return their table names; and the transfer and reimbursement functions should be listed with their arguments. Reimbursement claims should have row-level security enabled and a participant-read policy.
6. Merge the pull request to `main` only after the remaining work is complete and reviewed. GitHub Actions runs the automated tests before publishing the web app; check the **Actions** tab for both the test and Pages deployment results. To prevent merging before tests pass, open the repository's **Settings → Branches** (or **Rulesets**), add a rule for `main`, enable **Require status checks to pass**, and select the `test` check.
7. Test with a separate non-production Supabase project and test staff/admin accounts. As admin, link a team member to their approved app account under **Admin → People**, then publish the team. Enter a small transfer to that team member as the sender; it should wait for confirmation. On the linked account, confirm receipt and check that both ledgers show their side of the transfer while the company total counts it only once. Also decline a separate test transfer and verify it no longer reduces the sender's balance. Test staff-expense approvals, rejection reasons, month closing, receipt viewing, and reimbursements there too:
   - On the staff test account, submit a small claim with a receipt. It should appear under **Home → My reimbursements** as waiting for an admin.
   - On the admin test account, approve the claim. Confirm it changes to approved for staff, then make the test payment outside WOFL (for example, use the test cash record) and enter that payment's reference under **Admin → Approvals → Reimbursement claims**. WOFL does not transfer money.
   - Confirm the staff claim shows paid and its payment reference, and that the admin/company ledger contains one expense for the claim amount. Test a separate claim rejection and confirm the rejection reason reaches the staff screen.
   - Try to close a month with a submitted or approved claim dated in that month; the database should refuse until the claim is paid, rejected, or cancelled.

   Do not test by editing production financial records or by recording a payment you have not actually made.

The migration leaves a custom invite code unchanged. If you had set the code to a different value and want manual approval for every new account, open **SQL Editor** and run:

```sql
update public.app_config set value = '' where key = 'invite_code';
```

With an empty invite code, new accounts wait for an admin to approve them under **Admin → Approvals**. Existing approved accounts are not changed.

## Follow-up audit migration

The follow-up app changes require one additional database migration. It is separate from the earlier `security_hardening.sql` migration and is **not run by GitHub Actions or by the app**. Do not run it against production before a backup and a successful non-production test.

1. Create or select a separate non-production Supabase project with test accounts and disposable data.
2. In that project's **SQL Editor**, open `supabase/audit_followup.sql` from this repository, copy the complete file into a new query, and run it after the earlier migrations. It adds optional supplier fields, policy enforcement, a private per-person float-limit lookup, sanitized staff access to published company settings, and a successful-sync timestamp. Staff cannot read other employees' float limits. It does not update existing financial records.
3. If the editor reports an error, stop and retain the full error. Do not continue to the app test until the migration is corrected.
4. Verify the schema with this read-only query:

   ```sql
   select table_name, column_name
   from information_schema.columns
   where table_schema = 'public'
     and ((table_name = 'transactions' and column_name in ('vendor', 'invoice_number', 'vat_amount', 'vendor_trn'))
       or (table_name = 'profiles' and column_name = 'last_synced_at')
       or (table_name = 'company' and column_name = 'policies'))
   order by table_name, column_name;

   select p.proname, pg_get_function_identity_arguments(p.oid) as arguments
   from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public'
     and p.proname in ('published_company_settings', 'current_user_float_limit',
                       'mark_sync_complete', 'admin_ledger_totals');

   select policyname, cmd, qual
   from pg_policies
   where schemaname = 'public' and tablename = 'company' and policyname = 'company_read';

   select tgname
   from pg_trigger
   where tgrelid = 'public.transactions'::regclass and not tgisinternal
     and tgname = 'a_enforce_company_spending_policies';
   ```

   The first query should return six columns, the second four functions, the company policy should limit direct reads to admins, and the trigger query should return one trigger.
5. Before testing sign-in or password recovery, add the non-production app URL to **Authentication → URL Configuration → Redirect URLs**, including the `?password_recovery=1` query parameter (or a narrowly scoped redirect pattern that allows it). Test a password reset using a test account only.
6. In the non-production app, test with one admin and at least two staff accounts:
   - Leave every cap blank and receipt-required off. Existing expense and receipt behavior should remain unchanged.
   - Set one category's monthly limit and one person's float limit under **Admin → People → Spending policies and cash floats**. Confirm that a staff expense over the category limit and a cash receipt over the float limit are refused by the database as well as by the app. A staff account must not be able to submit an unpublished category/subcategory or transfer to a team member outside the published company list.
   - Verify each staff account sees only its own cash float in the app; the published settings RPC omits the per-person float-limit map.
   - Turn on required receipts and confirm a new expense without an attachment is rejected. Turn it off again and confirm receipts are optional.
   - Add vendor, invoice number, VAT amount, and TRN values to a test expense. Verify they survive sync, reload, and exports. WOFL stores the VAT amount as entered and performs no tax calculation.
   - Verify the admin **Changes waiting for approval** filter shows pending, approved, rejected, and all-history records. Confirm a successful sync changes the user's admin status to **Synced today**.
   - Test system, light, and dark appearance; inspect the app at a narrow phone width and check keyboard focus and touch controls.
   - Queue an item offline, reconnect, then use **Profile → Cloud backup → Show sync details** to inspect its state. Test an error only with a deliberate non-production setup; never change production policies to manufacture an error.
7. After non-production checks and code review, use your normal change approval to run `supabase/audit_followup.sql` against production before releasing the corresponding app version. Keep the migration and app versions together.

## Vendor and review workflow migration

The vendor directory, vendor/invoice/TRN enforcement, rejected-account status, and send-back/edit-before-approval actions require `supabase/audit_workflow.sql`. This migration depends on `audit_followup.sql`. It does not modify existing transaction amounts or other financial records. Do not run it in production before it has passed in a separate staging Supabase project.

For the staging project that already has the earlier migrations:

1. Download a fresh app JSON backup and archive any receipt months you need to keep.
2. In the repository, open `supabase/audit_workflow.sql` and copy the entire file.
3. In the staging project's **Supabase Dashboard → SQL Editor**, create a new query, paste the file, and click **Run**. Run it once after `audit_followup.sql`; do not combine it with app deployment automation.
4. If the editor shows an error, stop and save the complete error output. Do not try partial statements.
5. In SQL Editor, run these read-only checks:

   ```sql
   select table_name, column_name
   from information_schema.columns
   where table_schema = 'public'
     and ((table_name = 'transactions' and column_name = 'vendor_id')
       or (table_name = 'profiles' and column_name in ('approval_status', 'approval_reason')))
   order by table_name, column_name;

   select indexname
   from pg_indexes
   where schemaname = 'public' and tablename = 'vendors'
     and indexname in ('vendors_name_normalized_unique', 'vendors_trn_normalized_unique');

   select p.proname, pg_get_function_identity_arguments(p.oid) as arguments
   from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public'
     and p.proname in ('decide_user_access', 'decide_change_request', 'validate_transaction_vendor')
   order by p.proname;

   select tgname
   from pg_trigger
   where tgrelid = 'public.transactions'::regclass
     and not tgisinternal and tgname = 'b_validate_transaction_vendor';
   ```

   Confirm the vendor table is readable in Supabase's table editor as an administrator, both unique indexes and all three functions are present, and the vendor trigger query returns one row. The profile query should return `approval_status` and `approval_reason`.
6. Safely preview the matching app build against staging before publishing anything:
   - The Pages workflow deploys only `main` (and a manual run deploys to the same Pages site). Do **not** run it on this feature branch for staging; that would replace the live site. A pull request run tests the code but does not deploy it.
   - In PowerShell, from the repository root on the matching feature branch, make a copy of the web app outside the repository. This keeps the staging credentials out of Git:

     ```powershell
     $source = Join-Path (Get-Location) 'assets\www'
     $stage = Join-Path $env:TEMP 'wofl-pr3-staging'
     if (Test-Path $stage) { throw "Choose a new staging folder name; this folder already exists: $stage" }
     New-Item -ItemType Directory -Path $stage | Out-Null
     Copy-Item -Path (Join-Path $source '*') -Destination $stage -Recurse
     notepad (Join-Path $stage 'config.js')
     ```

   - In the copied `config.js`, replace only `url` and `anonKey` with the **staging** Supabase Project URL and anon/public key from **Project Settings → API**. Never use a production URL/key here and never use the `service_role` key. Save the copy; do not copy it back into the repository or commit it.
   - Start a local web server in PowerShell:

     ```powershell
     py -m http.server 8001 --bind 127.0.0.1 --directory $stage
     ```

     If `py` is not recognized, use `python` instead. On the same computer, open `http://localhost:8001/` for the staff app and `http://localhost:8001/admin.html` for the admin screen. Keep the PowerShell window open while testing; press **Ctrl+C** to stop the server. This preview is local and is not a public staging website.
   - If testing password-reset or email-confirmation links from this local preview, add `http://localhost:8001/**` under **Supabase Authentication → URL Configuration → Redirect URLs** in the staging project only. This is not needed for ordinary sign-in and expense workflow tests.
7. Test with disposable staging admin/staff accounts and data:
   - As admin, add a vendor. Try adding the same name with different capitalization/extra spaces, then the same TRN with a different name. Both duplicates must be rejected. Archive and reactivate a vendor.
   - As staff, submit an expense with a registered vendor. Confirm the form requires vendor and invoice number, the vendor's TRN is carried through, VAT can be left blank, and the details persist after sync/reload. Attempt to submit without a vendor or invoice number; the app must refuse it. To verify server-side TRN enforcement, in the **staging** SQL Editor run a deliberately invalid insert using a disposable staff `user_id` from `public.profiles` and the test vendor `id` from `public.vendors`; set `vendor_trn` to a value different from that vendor's TRN. The insert must fail with the vendor-TRN validation error. Do not test this in production.
   - Submit a test expense, then as admin edit its amount/date/category/vendor/invoice details and approve it. Confirm the corrected values appear for staff and in totals. Record the starting balance: a new unapproved expense must not reduce it; after approval, only the admin-approved amount should reduce it.
   - Try another request and send it back with a correction comment. Verify staff sees the comment, can edit and resubmit, and its pending amount does not change the balance until approved. Confirm month close is blocked while a request is pending or sent back. Reject a third request with a comment and verify the reason reaches staff.
   - Create a new disposable sign-up. As admin approve one account and reject another with a reason. Confirm the rejected user sees the reason and cannot sync or submit claims; confirm an approved user can sign in and sync.
   - Test month-close last, using a staging month you are willing to leave closed. Confirm it remains blocked while a request is pending or sent back; after all requests are resolved, close the test month and confirm the closed-month state and balance/report totals. Do not close a production month as part of testing.
8. Only after the staging checks pass, arrange a production backup, then run `audit_workflow.sql` and `audit_vendor_requests.sql` manually in production SQL Editor, in that order, before deploying the matching app. Do not run the migrations against a live project as a test.

For a brand-new Supabase project, run `supabase/audit_workflow.sql` after `supabase/audit_followup.sql` as the sixth migration, then `supabase/audit_vendor_requests.sql` as the seventh, `supabase/team_registered.sql` as the eighth (without it the staff **Team** tab stays empty) and `supabase/audit_fixes.sql` as the ninth. A project that was set up before `team_registered.sql` existed needs it once, after `audit_followup.sql`. When setting up the first administrator, also set its approval status:

```sql
update public.profiles
set approved = true, approval_status = 'approved', approval_reason = null, is_admin = true
where lower(email) = lower('you@example.com')
returning user_id, email, approved, approval_status, is_admin;
```

## Staff vendor proposals

The expense form's **Vendor not listed? Request a new vendor** flow requires `supabase/audit_vendor_requests.sql` after `audit_workflow.sql`. The migration creates a staff-readable request history and admin-only decisions; staff cannot write directly to the managed vendor directory. Do not deploy the matching app before applying this migration to its target Supabase project.

For the staging project that already has `audit_workflow.sql`:

1. Make a fresh JSON backup and use the local preview instructions above to run the matching app against the **staging** Supabase URL/key.
2. Open `supabase/audit_vendor_requests.sql`, copy the entire file, paste it into a new query in the staging project's **Supabase Dashboard → SQL Editor**, and click **Run**. Do not combine it with a deployment workflow. If it errors, stop and retain the complete error output.
3. Confirm the schema and RPCs are present with this read-only check:

   ```sql
   select table_name
   from information_schema.tables
   where table_schema = 'public' and table_name = 'vendor_requests';

   select p.proname, pg_get_function_identity_arguments(p.oid) as arguments
   from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public'
     and p.proname in ('submit_vendor_request', 'decide_vendor_request')
   order by p.proname;
   ```

   Confirm one table and both functions are returned. The table editor should allow admins to view requests; staff should see only their own request history.
4. With disposable staging users, open a new expense and request a vendor name/TRN. Confirm the request appears in the admin **Vendor requests** queue and the expense remains saved as a local draft, not submitted. Try a duplicate existing vendor name/TRN and confirm the server rejects it.
5. As admin, test **Approve as submitted**, **Approve with changes** (change both name and TRN), and **Reject request** with a reason. Confirm the new/modified vendor appears in the managed directory; rejected requests show the reason to staff. An unapproved or rejected vendor must not be selectable for a submitted expense.
6. As staff, sync/refresh after an admin decision. For approval, confirm the vendor becomes available, the saved expense details and receipts can be resumed, and the expense submits with the approved vendor/TRN. For rejection, correct the proposal or choose an existing vendor and confirm the local expense draft remains available. Reload the app before resuming to confirm the draft persists on that device.
7. Keep this migration and the matching app version together for any later production release. Never test by applying SQL or using real financial records in production.

## Audit fixes migration

`supabase/audit_fixes.sql` fixes problems found in a code audit of the approval, transfer, reimbursement and month-close rules. It depends on every migration above (including `team_registered.sql`) and must be installed **together with** the matching app version: the new app calls `withdraw_change_request`, and the old app would not know about the changes below. It is safe to run more than once. It replaces database functions and policies and adds one column (`change_requests.dismissed_at`). The only existing rows it changes are approval requests: sent-back ones that were already resubmitted become `superseded`, and rejections stored as `reject` become `rejected`. No amounts, dates, balances, receipts or closed months are changed.

What it fixes:

- A staff edit of an already-approved expense was filed as a second "new expense" and failed on approval with a duplicate-key error. It is now filed as an edit.
- A resubmitted sent-back request no longer blocks month close, and an administrator can close a sent-back request that was abandoned (**Admin → Approvals**, filter **Sent back**).
- Rejections are stored as `rejected`. Since `audit_workflow.sql`, they were stored as `reject`, so staff never saw them and the entry kept counting toward their balance.
- Recording a reimbursement payment no longer fails on the vendor rule. Only an administrator recording the payment of an approved claim is exempt; staff cannot use this to skip the vendor rule.
- Marking receipts as archived works on closed months and on entries from before vendors existed. Everything else on a closed-month entry stays locked.
- A transfer that the recipient confirmed is no longer subtracted from the company balance (the receiving account still holds that cash). This changes `admin_ledger_totals()`, the month-close balance, the admin home totals and the company reports. Transfers to people without an app account, and transfers not yet confirmed, behave as before.
- Deleting an entry on the phone that the administrator never approved now closes its approval request, so it no longer comes back on the next sync and cannot be approved afterwards.
- Changing a transfer after the recipient confirmed it is refused instead of being silently ignored. The app no longer opens confirmed transfers for editing.
- Staff cannot delete the receipt files of their own reimbursement claims, and cannot point an approved receipt at a different file without approval.

**Closed months are not recalculated.** If you already closed a month while a confirmed transfer between two app accounts existed, that month's stored closing balance still includes the old double count. Check your closed months under **Admin → Month close** against a cash count before relying on them.

Staging steps (same approach as the earlier migrations):

1. Make a fresh JSON backup. In the **staging** project's SQL Editor, paste `supabase/audit_fixes.sql` and run it. If it errors, stop and keep the full error text.
2. Check it was installed:

   ```sql
   select column_name from information_schema.columns
   where table_schema = 'public' and table_name = 'change_requests' and column_name = 'dismissed_at';

   select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname in ('queue_change_request', 'withdraw_change_request')
   order by p.proname;

   select status, count(*) from public.change_requests group by status order by status;
   ```

   The first query returns one row, the second two rows, and the third must not list a `reject` status.
3. Run the matching app against staging (see the local preview steps above) and test with disposable accounts:
   - Staff edits the amount of an approved expense. The admin sees it as an **EDIT** with the current and requested values; approving updates the entry.
   - Staff sends back and resubmits an expense; after approval, month close is no longer blocked. Send back another one and close it from the admin **Sent back** filter.
   - Reject a staff expense. The staff phone shows **Rejected** with the reason after syncing, and the amount no longer counts toward their balance.
   - Staff deletes an entry that is still waiting for approval, then syncs: it stays deleted and disappears from the admin queue.
   - Transfer cash between two linked accounts and confirm it. The company balance does not change; spending by the recipient reduces it once.
   - Pay an approved reimbursement claim, and archive a closed month's receipts from **Admin**.
4. Run it in production only after those checks, with a production backup, and release the matching app version at the same time.

Password reset from the Android app: the emailed link opens in a browser, so the app uses `webAppUrl` from `config.js` (the public address of the web app, currently `https://wofl-pettycash.pages.dev/`). Make sure it opens your web app, and that the same address (with `**` at the end) is listed under **Authentication → URL Configuration → Redirect URLs**. The Android build now runs the automated tests first, and the web workflow also applies every migration to a temporary Postgres and runs `tests/db` before it deploys. You can run those database tests yourself with `bash tests/db/run.sh` when a local Postgres is available.

## Backup, restore, MFA, and operational prerequisites

- Supabase backup schedules, point-in-time recovery, retention, and storage restore options depend on the project's current plan and region. Check **Project → Database → Backups** and the current plan limits in the Supabase dashboard; do not assume the free tier provides scheduled backups or point-in-time recovery. This repository does not create a scheduled backup job or send company data to a third-party service.
- Before enabling production use, document the actual backup cadence and owner. To test recovery, restore a recent Supabase database backup into a **separate non-production project**, restore its corresponding receipt storage backup, then sign in with test accounts and verify balances, approvals, transfers, claims, and receipt readability. Do not test restoration by overwriting production. The Admin JSON export contains database records but not receipt photos; monthly receipt ZIPs are an archive, not a complete Supabase restore.
- Password reset uses Supabase's email delivery. Configure and test the project's sender/domain and redirect allow-list before relying on it.
- Admin MFA remains optional. An owner can enable and require TOTP/MFA using Supabase Auth settings and their account policy; this app does not force enrollment or claim to enforce MFA on a project whose Auth configuration does not require it.
- For operational investigation, start with the GitHub Actions test/deploy result, the app's per-item sync error, and Supabase Auth/Database/Storage logs. No centralized crash-reporting service is configured; adding one would require a separate privacy and vendor decision. Avoid copying receipts, tokens, or personal data into issue reports.

## Not included in this follow-up

- Top-up request and approval workflow, and recorded cash-count history/differences, still need a separately designed workflow and database migration. Until then, record physical counts and approved cash replenishments in the existing authorized business process; do not treat an unrecorded top-up as ledger cash.
- Receipt OCR is not included. No OCR engine or external processing provider is configured, and no receipt value should be entered automatically without a user review/confirmation step.
- The Android wrapper targets API 35 and the build installs the Android 35 platform jar. Verify the signed APK on a current Android device before release; edge-case Android behavior may still require a manual review. No native iOS app is planned; continue with the web app unless testing shows it is insufficient.
- Splitting the large app modules and adding automated cloud crash reporting remain follow-up engineering work. The workflow currently runs the repository's Node tests before web deployment; use a separate staging project for database integration and release checks.

## For a brand-new Supabase project

Run these files in **SQL Editor**, one at a time and in this order:

1. `supabase/schema.sql`
2. `supabase/approvals.sql`
3. `supabase/company.sql`
4. `supabase/security_hardening.sql`
5. `supabase/audit_followup.sql`
6. `supabase/audit_workflow.sql`
7. `supabase/audit_vendor_requests.sql`
8. `supabase/team_registered.sql`
9. `supabase/audit_fixes.sql`
10. `supabase/items.sql`
11. `supabase/history.sql`
12. `supabase/controls.sql`
13. `supabase/phase3.sql`
14. `supabase/phase3b.sql`
15. `supabase/phase3c.sql`
16. `supabase/phase4.sql`
17. `supabase/phase5.sql`
18. `supabase/phase6.sql`
19. `supabase/phase7.sql`
20. `supabase/phase8.sql`
21. `supabase/all_users_team.sql` (every approved account joins the team; run it again if you rerun `team_registered.sql` or `audit_followup.sql`)
22. `supabase/phase9.sql` (company payments; run before publishing the matching app)

If you rerun an older file, rerun every file after it too. Older files put back older triggers and functions.

Then create your first account through the app. In Supabase SQL Editor, replace the example email below with the email you used and run:

```sql
update public.profiles
set approved = true, is_admin = true
where lower(email) = lower('you@example.com')
returning user_id, email, approved, is_admin;
```

Confirm the returned row shows `approved = true` and `is_admin = true`, then sign in to the Admin page.

## Phase 6 migration (run before releasing this version)

Back up first, then run `supabase/phase6.sql` in the **SQL Editor**, after `phase5.sql`. It is safe to run again and changes no existing entries. It makes monthly limits follow item lines, requires a reason when an admin corrects an entry, and lets staff submit a typed missing item for approval. Pushing to `main` publishes the app, so run the SQL first.

## Phase 7 migration (run before releasing this version)

For an existing project: back up, run `supabase/phase7.sql` in the **SQL Editor** after `phase6.sql`, then publish the app. It changes no existing entries. It lets receipts be archived after spending rules change, keeps archived receipts marked, and requires item lines on staff kitchen expenses.

## What this migration changes

- Removes the published example sign-up code, if it is still the active code.
- Stops clients from overwriting uploaded receipt files.
- Requires admin approval for staff expenses and changes to existing transaction details.
- Requires admins to enter a reason when rejecting a request; the decision and reason are saved.
- Lets admins close a completed month with a locked company balance; dates through the latest closed month cannot be changed, and pending approvals or transfer confirmations must be resolved first.
- Routes transfers to linked app accounts for recipient confirmation and avoids counting the internal receipt as new company income.
- Lets staff submit reimbursement claims with receipts, lets any admin approve or reject with a reason, and records manual payment references. Recording a payment adds one expense to the admin/company ledger; WOFL does not initiate a bank payout. Month close waits for claims in the period to be resolved.
- Stores team-to-account links in a table visible only to admins rather than publishing account identifiers to every staff member.
- Removes database policies that allowed hard deletion of transactions or employees.
- Records transaction inserts, edits, and deletes in an admin-readable audit table.

This migration does not create float limits, top-up requests, cash counts, or spending-policy workflows. Those remain separate work.

## Phase 8

Back up, run `supabase/phase8.sql` in the **SQL Editor** after `phase7.sql`, then publish the app. It changes no existing entries. Pending and returned expenses now count in the float limit and the company balance, and staff cannot use an inactive category.

## Payslips

Run `supabase/phase10.sql` once, after `phase9.sql`, before releasing the app with Admin > Payslips.

## WPS salary file (SIF)

Run `supabase/phase19.sql` in the petty cash project, after `phase18.sql`, before releasing the matching app. Then fill in each employee's MOHRE person ID, routing code and IBAN, and the employer ID and routing code on the **WPS SIF file** panel.

## Leave salary, tickets and staff documents

Run `supabase/phase20.sql` in the petty cash project, after `phase19.sql`, before releasing the matching app.

## Several employer MOL IDs

Run `supabase/phase22.sql` in the petty cash project, after `phase21.sql`, before releasing the matching app. Then open **Payroll > Employees > Employers (MOL IDs)**, add each company with its MOL ID and bank routing code, and tick its employees. **WPS SIF file** then makes one file per MOL ID. An employee with no employer is left out and listed. A paid payslip keeps the employer it was paid under.

## Company IBAN on the salary file

Run `supabase/phase23.sql` in the petty cash project, after `phase22.sql`, before releasing the matching app. Then open **Payroll > Employees > Employers (MOL IDs)** and type each company's IBAN. No salary file is offered for a company without one.

## Organisation chart

Run `supabase/phase24.sql` in the petty cash project, after `phase23.sql`. Then set job titles and managers under **Payroll > Employees > Titles and managers**; the chart is on **Payroll > Org chart**.

## Startup performance and database security follow-up

For the existing Petty Cash project, apply `supabase/phase26.sql` after `phase25.sql`, then apply `supabase/phase27.sql`, `supabase/phase28.sql`, `supabase/phase29.sql`, `supabase/phase30.sql`, `supabase/phase31.sql` and `supabase/phase32.sql`. Phase 26 adds indexes for Payroll's ordered reads, removes browser RPC execution from trigger-only functions, fixes the flagged function search paths, and applies Supabase's init-plan pattern to policies that call auth helpers. Phase 27 combines overlapping RLS rules while preserving their read and write conditions. Phase 28 adds payroll branch attribution and lets administrators delete unused UOM master rows; item rows remain deactivation-only for history safety. Phase 29 adds the ERP posting-account code to each item so item lines can post without a second account choice. Phase 30 adds controlled petty-cash top-up requests and cash-count sign-off. Phase 31 prevents deletion of any payslip with a payment line or paid date, including direct database calls. Phase 32 separates payroll access from general Petty Cash administration with `payroll_access` and `is_payroll_admin`, while preserving super-admin access and adding canonical ERP branch IDs. Neither migration alters ledger rows.

Apply `supabase/phase30.sql` after `phase29.sql` in the Petty Cash project. It adds maker-checker top-up requests, controlled top-up payment into the existing transaction ledger, physical cash-count records with independent sign-off, and a small audit table. Existing transactions are not rewritten.

Apply `supabase/phase31.sql` after `phase30.sql` in the Petty Cash project. It blocks deletion of a payslip once it has a payment line or paid date, including direct database calls. Correct the payment batch or reverse it instead; unbatched draft payslips remain removable.

For the separate Cash Desk project, apply `cashdesk-db/app21.sql` after `cashdesk-db/app20.sql`, then apply `cashdesk-db/app22.sql`. These migrations add read-path and foreign-key indexes, restrict the audit trigger function to trigger use, and make the admin check obey the caller's row policy. They do not alter Cash Desk records.

For the ERP control plane in the existing Cash Desk project, apply `cashdesk-db/app23.sql`, `cashdesk-db/app24.sql`, `cashdesk-db/app25.sql`, `cashdesk-db/app26.sql`, `cashdesk-db/app27.sql`, `cashdesk-db/app28.sql`, `cashdesk-db/app29.sql`, `cashdesk-db/app30.sql`, `cashdesk-db/app31.sql`, `cashdesk-db/app32.sql`, `cashdesk-db/app33.sql`, `cashdesk-db/app34.sql`, `cashdesk-db/app35.sql`, `cashdesk-db/app36.sql`, `cashdesk-db/app37.sql`, `cashdesk-db/app38.sql`, `cashdesk-db/app39.sql`, `cashdesk-db/app40.sql`, and `cashdesk-db/app41.sql` after `app22.sql`. This adds the `core`, `procurement`, `acct`, and `fin` schemas, company/branch/role master data, audit and attachment controls, private document evidence storage, vendor price history, configurable approval rules and maker-checker inbox, mapped chart of accounts, fiscal periods, controlled balanced journal posting/voiding, a trial balance, explicit aggregator settlement allocations, historical purchase-request support, partial/full goods receipts, vendor bills, three-way receipt matching, controlled Accounts Payable journal posting, bank/cheque bill-payment allocation, linked vendor-payment ledger posting, bill-match date compatibility, direct purchase-order/direct-bill creation without a purchase-request approval step, explicit VAT tax-code master data with input/output account mapping, a branch-aware fixed-asset register with a server-side straight-line depreciation schedule, and cashier document-evidence permissions. Existing `public.cashdesk_admins` users remain super admins. Apply `supabase/phase28.sql` separately in the Petty Cash project after `phase27.sql`, then `supabase/phase29.sql`, to add employee and payslip branch attribution for payroll forecasting and item-to-ERP account links.
The follow-up `cashdesk-db/app43.sql` adds a database-side duplicate bank-line guard. It rejects a new or edited line when the same account, date, direction, amount and non-empty bank reference already exists (including imports from another client). Reference-less entries remain allowed because they are not a reliable duplicate key. Existing records are untouched.

`cashdesk-db/app44.sql` adds a small, privacy-safe client-error journal in `core.client_error_events`. Finance Desk records unexpected browser errors with the route and technical context only; receipts, passwords, tokens and request payloads are not captured. Administrators can review and resolve the last 200 events under Finance Desk > Administration > Operations & error journal. Apply it after `app43.sql`.

`cashdesk-db/app45.sql` adds `acct.create_payroll_accrual`. Payroll can create one duplicate-safe, branch-attributed draft journal per month; the draft debits gross payroll cost and credits net salaries plus deductions payable. Review and post it from Journal after checking the selected chart-of-accounts mappings.

`cashdesk-db/app46.sql` adds `acct.post_payroll_payment` and the `acct.payroll_payment_links` register. After an accrual is posted, Payroll can link one exact bank outflow or cheque and post the payable-to-clearing journal. A source payment cannot be linked twice.

`cashdesk-db/app47.sql` is the controlled legacy migration. It adds the `fin.legacy_migration_items` and `fin.legacy_migration_runs` registers, deterministic legacy account/branch/period mapping, and `fin.migrate_legacy_batch`. From Administration, run the migration in batches. Legacy `cd_bank`, `cd_sales`, `cd_bills` and `cd_cheques` rows are posted once as balanced ERP journals; `cd_statements` are retained as explicitly skipped summaries so they cannot double-count sales. Original rows are never deleted. The migration summary shows pending rows, migrated amounts and exceptions, and the ERP Journal/Reports screens now load the complete journal history rather than a 250-row browser sample.

Operations workflows are included in `.github/workflows/nightly-backup.yml` and `.github/workflows/uptime.yml`. Configure repository secrets `SUPABASE_DB_URL` and `SUPABASE_SERVICE_ROLE_KEY` for the backup job. The nightly job produces a PostgreSQL custom-format database dump, a `pg_restore --list` restore manifest, and a complete `receipts` Storage download with a manifest, retained for 30 days. The restore manifest is a structural check; perform a full restore rehearsal into a disposable Supabase project before a production recovery. The uptime workflow checks both the published app and Finance Desk Auth API every 15 minutes; failed runs use GitHub Actions notifications as the alert channel.

`cashdesk-db/app42.sql` adds append-only void controls for legacy Bank, Sales, Bills and Cheques records. Voiding retains the original row, requires a reason, writes the central audit log, and releases a cash-deposit link only after the deposit is voided.

The web app also loads spreadsheet and image-export libraries only when an export first needs them. The service worker caches each library after that first request, so it remains available offline afterward.

In each project's **Authentication → Attack Protection → Sign In / Providers → Email** settings, enable **Prevent use of leaked passwords**. Supabase makes this setting available on Pro and above; on the current Free plan, it stays unavailable until the project is upgraded. This is an Auth dashboard setting and is not changed by the SQL migrations.
