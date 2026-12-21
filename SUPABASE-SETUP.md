# Supabase setup after this change

The app deployment and the database changes are separate. Merging the pull request publishes the web app, but it does **not** run SQL in your Supabase project.

## For your existing Supabase project

Your current schema and approvals scripts are already installed. This migration adds new-expense approvals, rejection reasons, month closing, linked transfers, and reimbursement claims. If you already ran an earlier version of `security_hardening.sql`, run the updated full file again when this PR is ready to deploy; it is safe to re-run. Do not use the new app workflows until both the updated migration and matching app version are in place. Since the pull request is still a draft, do not run this updated SQL in production yet.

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

## For a brand-new Supabase project

Run these files in **SQL Editor**, one at a time and in this order:

1. `supabase/schema.sql`
2. `supabase/approvals.sql`
3. `supabase/company.sql`
4. `supabase/security_hardening.sql`

Then create your first account through the app. In Supabase SQL Editor, replace the example email below with the email you used and run:

```sql
update public.profiles
set approved = true, is_admin = true
where lower(email) = lower('you@example.com')
returning user_id, email, approved, is_admin;
```

Confirm the returned row shows `approved = true` and `is_admin = true`, then sign in to the Admin page.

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
