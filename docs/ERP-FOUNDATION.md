# WOFL ERP foundation

This phase establishes the control layer for Finance Desk without rewriting or deleting the existing Cash Desk transaction tables.

## Decisions applied

- Product: WOFL ERP, with Finance Desk as the finance module.
- Legal model: one legal company with multiple branches.
- Branches: seeded from the existing `cd_setup.branches` values; transactions may remain branch-neutral when the operation is company-wide.
- Procurement: no stock ledger. `procurement.vendor_price_history` records vendor/item pricing, units, dates and references so cost and price variation can be reviewed without carrying inventory quantities.
- Login: Finance Desk and Petty Cash keep separate sign-in experiences during migration.
- Free tier: no third Supabase project, no duplicate transaction warehouse, and no background sync worker. New control data is small, relational and queried only when needed.

## Migration

Run `cashdesk-db/app23.sql` through `cashdesk-db/app48.sql` in numeric order in the existing Finance Desk Supabase project after `cashdesk-db/app22.sql`.

The migration is additive and idempotent. It also adds append-only void controls for legacy Bank, Sales, Bills and Cheques records, retaining the original row and requiring a reason. It creates:

- `core.company`, `core.branches`, `core.departments`
- `core.roles`, `core.permissions`, `core.role_permissions`
- `core.user_roles`, `core.user_branches`
- `core.audit_log`, `core.document_sequences`, `core.attachments`
- `procurement.vendor_price_history`
- `core.approval_rules` for amount-band and role-based configuration. The rule editor is live in Administration; enforcement is intentionally enabled with the ledger posting phase.
- `acct.accounts`, `acct.fiscal_periods`, `acct.journal_entries`, `acct.journal_lines`, and `acct.posting_rules` for the double-entry migration path. Current Cash Desk reports remain unchanged until opening balances and posting date are approved.
- `fin.settlement_allocations` for explicit bank-receipt-to-aggregator-statement allocation, with no duplicate sales copy.
- `acct.create_simple_journal`, `acct.post_journal`, `acct.void_journal`, and `acct.trial_balance` for controlled balanced posting, immutable posted entries, void history, and a server-side trial balance.
- `core.approval_requests` plus submit/decide/cancel functions for a maker-checker inbox with self-approval prevention and central audit entries.
- `procurement.purchase_requests` and `procurement.purchase_request_lines` for branch-attributed, non-stock purchase requests with estimated VAT and account references.
- `procurement.submit_purchase_request` for atomic request creation plus approval submission, and an approval trigger that keeps the request status synchronized with the shared inbox.
- `acct.set_period_status` for audited open/lock/close/reopen transitions; closing is blocked while draft journals remain.
- `acct.create_opening_balance` for a branch-aware, balanced opening entry dated to the first day of an open fiscal period, with draft-or-post review control.
- Payroll batch planning now requires a cost branch for every employee placed in a batch, writes the assignment back to the Petty Cash employee profile, and shows planned payroll cost by branch before saving the forecast.
- Payroll evidence is now protected at the database boundary: once a payslip has a payment line or paid date it cannot be deleted; the Payroll screen explains that it must be reversed or corrected through the payment batch.
- Reports now has a People group with a payroll register and payroll cost by branch, using the branch assigned during payroll planning and keeping unassigned employees visible for cleanup.
- `procurement.purchase_orders` and `procurement.purchase_order_lines` convert approved requests into approval-controlled orders. `procurement.goods_receipts` and `procurement.goods_receipt_lines` capture partial or full deliveries without creating inventory quantities, and `procurement.order_match_status` exposes the ordered-versus-received control view.
- `procurement.vendor_bills` and `procurement.vendor_bill_lines` capture invoices with a stable vendor/invoice key, link them to approved orders and confirmed receipts, and submit them to the shared approval inbox. `procurement.bill_match_status` exposes the three-way receipt match before any future ledger posting.
- `acct.post_vendor_bill` posts an approved vendor bill once into a balanced Accounts Payable journal. It uses the selected expense/asset accounts, Input VAT Recoverable, and Trade Payables, carries the bill branch and source ID, and records the journal link and audit event on the bill.
- `fin.bill_payment_allocations` links existing bank outflows or cheques to posted bills, blocks over-allocation against both the bill and payment source, and supports audited voiding. `fin.bill_payment_status` exposes paid, part-paid and unpaid balances without duplicating the legacy bank or cheque records.
- `acct.post_bill_payment` posts each active allocation as a balanced AP journal, links the allocation to the journal, and uses separate bank and cheque clearing accounts. Voiding an allocation also voids its linked journal.
- `procurement.bill_match_status` includes `invoice_date` and `due_date`, keeping the bill register and procurement match view compatible with the UI sort and detail columns.
- `acct.tax_codes` stores explicit standard/zero-rated/exempt treatment with separate input and output VAT account mappings; the Accounting setup screen manages these codes without changing historical bill rates.
- `acct.fixed_assets` stores branch-aware asset cost, dates, useful life, residual value and mapped cost/depreciation accounts; `acct.fixed_asset_schedule` calculates monthly depreciation, accumulated depreciation and net book value without posting journals automatically.
- `core.attachments` plus the private `erp-documents` bucket provide append-only document evidence for procurement records. The Procurement screen can attach and open invoice, delivery-note and contract files while the JSON backup includes attachment metadata; private file bytes remain in Supabase Storage.

Existing Finance Desk admins are backfilled as `owner` in `core.user_roles`, and `core.has_permission` also recognises `public.cashdesk_admins` as super-admins, so current access is not cut off. The existing `public.cashdesk_admins` table remains the compatibility gate until role-aware screens are enabled.

## Deployment record

On 2026-12-31 the ordered SQL files through `app26.sql` were applied successfully through the Supabase CLI to the linked Finance Desk production project (`acckztsuuhgecmmwqqqg`, `wofl-cashdesk`). The journal workflow in `app27.sql` and approval inbox in `app28.sql` were then applied and verified: the posting, voiding, simple-journal, submit/decide/cancel functions exist, the trial-balance view exists, and both registers start empty without changing legacy transactions. A read-only preflight confirmed the legacy `cd_*` tables before deployment, and post-deployment checks confirmed all four schemas, row-level security on every new table, five seeded branches, nine roles, 92 mapped accounts, and one open fiscal period. The Petty Cash payroll extension `supabase/phase28.sql` was applied separately to project `lnlfvkoqgtpqlbsdspwr` after confirming `pay_employees` and `payslips` existed; both now contain the `branch` column.

There was no separate staging project available in the authenticated Supabase account, so this was an additive production rollout after the read-only preflight. No existing Cash Desk or Petty Cash transaction rows were rewritten. `app25.sql` was corrected before its successful retry so duplicate legacy category labels cannot abort account seeding. On 2026-12-31, `app30.sql` was applied successfully and the two ledger-control RPCs were verified in the production schema; the existing 2026 period remains open.

On 2026-12-31, the Finance Desk Supabase Data API was configured to expose `core`, `acct`, `fin`, and `procurement` and to include those schemas in the request search path. A production permission preflight using an existing owner identity confirmed authenticated reads across the five seeded branches, 92 accounts, the open fiscal period, and the empty procurement and settlement registers. This exposure is required for the compartmentalized ERP screens; it does not grant unauthenticated table access.

On 2026-12-31, `app31.sql` was applied to the same project. The new procurement order, goods-receipt, approval trigger, matching view and RPCs were verified under an existing owner identity; the order register is currently empty and no legacy transaction rows were changed.

On 2026-12-31, `app32.sql` was applied to the same project. Vendor-bill tables, the bill approval trigger, receipt-match view and capture RPC were verified under an existing owner identity; the bill register is currently empty and legacy `public.cd_bills` rows were not rewritten.

On 2026-12-31, `app33.sql` was applied to the same project. The ERP Trade Payables, Input VAT Recoverable and Procurement Expense accounts were seeded, the vendor-bill posting RPC was permission-checked, and the bill register remains empty; no legacy bills or journals were changed.

On 2026-12-31, `app34.sql` was applied to the same project. Bank/cheque payment allocation tables, over-allocation guards, void controls and the bill payment status view were verified under an existing owner identity; no payment allocations were created and no legacy bank or cheque rows were changed.

On 2026-12-31, `app35.sql` was applied to the same project. Vendor payment posting and linked-journal columns were verified; no payment allocations or ledger journals were created during verification.

On 2026-12-31, `app36.sql` was applied to the same project. The procurement bill-match view was rebuilt with invoice and due dates; no procurement or legacy transaction rows were changed.

## Safe rollout

### Operations follow-up

`cashdesk-db/app44.sql` adds `core.client_error_events` and the `core.log_client_error` RPC. The web shell reports uncaught browser errors without sensitive payloads, and the Administration screen provides a review/resolve list for the latest events.

`cashdesk-db/app45.sql` adds the controlled payroll handoff: Finance Desk Payroll can create a balanced, branch-attributed draft accrual for a month, with separate net-salary and deductions payable credits. The draft is duplicate-safe by period and branch and remains reviewable in Journal before posting.

`cashdesk-db/app46.sql` adds payroll payment linking: after the accrual is posted, Payroll can select the exact bank outflow or cheque and post the payable-to-clearing journal. The `acct.payroll_payment_links` register and source uniqueness guard prevent duplicate settlement.

`cashdesk-db/app47.sql` adds the repeat-safe legacy migration control plane. `fin.migrate_legacy_batch` posts legacy bank, sales, bill and cheque evidence to balanced ERP journals, registers source hashes and target journal IDs, and records summary-only aggregator statements as skipped. Administration shows the reconciliation status and exceptions. The Journal and ERP P&L reports now load the complete ledger history, including migrated legacy rows.

`cashdesk-db/app48.sql` closes the write-path gap: new Sales and Banking inserts now post immediately to the mapped ERP accounts used by the migration. Editing a newly created row voids and reposts its journal with the same source ID; voiding the source row voids the journal. Historical `source_schema='legacy'` journals are never rewritten or duplicated.

`cashdesk-db/app49.sql` adds controlled editing for submitted or approved, unposted vendor bills. `cashdesk-db/app50.sql` adds controlled editing for direct purchase orders before receiving or billing. `cashdesk-db/app51.sql` adds the Output VAT Payable account, backfills VAT split journals for posted `cd_sales`, and attaches a deferred trigger for future sales journals. Apply these three files in numeric order after `app48.sql`; the existing `app49.sql` vendor-bill RPC must not be replaced by an older VAT-only script.

`cashdesk-db/app52.sql` fixes the direct vendor-bill RPC alias collision that caused valid PDF/direct bills to fail with `column reference "x.item_label" is ambiguous`. Apply it after `app51.sql`.

`cashdesk-db/app53.sql` classifies the 30-Dec-2026 AED 7,300 ADCB transfer to IRFAN Petty Cash as an inter-account funding movement. The corresponding AED 7,300 cash salary lines remain in Cash on Hand, so Cash Calendar no longer counts the funding transfer as a second payroll expense; payroll Bank match also excludes the transfer.

`cashdesk-db/app54.sql` updates automatic ERP posting for inter-account transfers and repairs the historical journal for the December petty-cash funding transfer so it moves between Cash on Hand and ADCB asset accounts rather than payroll expense.

`cashdesk-db/app55.sql` fixes direct purchase-order numbering so values longer than four digits are not truncated and duplicate `purchase_orders.po_no` errors cannot recur.

On 2026-12-31, `app47.sql` was applied to production and run under an existing Finance Desk owner identity. 471 bank rows, 263 sales rows, 10 non-zero bill rows and 23 cheque rows were posted as 767 balanced legacy journals (AED 4,373,446.35 debit and credit totals). 27 zero-value bills, one zero-value sales row and 277 summary-only aggregator statements were explicitly marked skipped; no migration exceptions or pending rows remain. Original `public.cd_*` rows were retained unchanged.

On 2026-12-31, `app48.sql` was applied to `wofl-cashdesk`. The automatic `cd_sales` and `cd_bank` posting triggers and `fin.auto_post_cashdesk_row` were verified in the production schema. `supabase/phase33.sql` was also applied to the Petty Cash project (`lnlfvkoqgtpqlbsdspwr`), adding `payment_kind` and `transfer_ref` to `public.pay_lines`.

On 2027-01-01, the linked Supabase CLI read-only preflight confirmed that the follow-up Finance Desk migrations are also present in production: `app49.sql` (`procurement.update_vendor_bill`), `app50.sql` (`procurement.update_purchase_order_direct`), and `app51.sql` (`fin.split_sales_vat`, `ERP-220000` Output VAT Payable, and both sales VAT triggers). The VAT backfill currently contains 269 posted `vat_split` journals with no voided splits.

1. Export a Finance Desk JSON/data backup and confirm it can be read before applying SQL.
2. Apply `app23.sql` to a staging project first.
3. Confirm the migration creates the schemas/tables and that an existing admin can still open Finance Desk.
4. Add users and branch assignments in the future Administration screen.
5. Only after that test passes should the migration be applied to production.

Historical Cash Desk records remain intact. From `app48.sql` onward, new Sales and Banking rows are posted automatically; payroll transfer lines are handled separately by the Petty Cash `supabase/phase33.sql` migration. Purchase requests remain approval-controlled evidence; vendor bills and ledger posting remain controlled workflows.
