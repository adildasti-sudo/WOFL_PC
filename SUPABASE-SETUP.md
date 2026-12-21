# Supabase setup after this change

The app deployment and the database changes are separate. Merging the pull request publishes the web app, but it does **not** run SQL in your Supabase project.

## For your existing Supabase project

Your current schema and approvals scripts are already installed, so apply only the new hardening migration:

1. **Save a backup first.** In the app, open **Admin → Settings** and download **Full data — JSON**. Receipt photos are separate: archive each needed month and save the ZIP somewhere safe. The JSON file does not contain those photos.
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
   ```

   `manual_approval_only` should be `true` when the example invite code was still installed. The two policy queries should return no rows. The audit count can be zero until a transaction is created or changed.
6. Merge the pull request to `main`. GitHub Actions publishes the web app; check the **Actions** tab for the Pages deployment result.
7. Test with a non-production account: sign in as an admin, approve a test account from **Admin → Approvals**, create and sync a receipt, then verify the receipt opens. Do not test by editing production financial records.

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
- Requires approval for staff edits to transaction identity fields.
- Removes database policies that allowed hard deletion of transactions or employees.
- Records transaction inserts, edits, and deletes in an admin-readable audit table.

It does not create reimbursement, linked-transfer, month-close, or new-expense approval workflows. Those are separate app/database work and are not enabled by running this migration.
