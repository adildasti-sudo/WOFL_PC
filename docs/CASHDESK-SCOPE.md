# WOFL Cash Desk: scope of work

## Goal
Replace `WOFL_Cashflow_Tracker.xlsx` with an app on its own Supabase tables. Excel is the specification for the logic and layout, not the engine.

## Principles
- Enter each fact once. Payments live only in the Bank Ledger; bills, cheques and suppliers read them from there.
- Fast forms on a phone and a PC, with no spreadsheet grid.
- Only Cash Desk admins can read or change data.
- Each stage is checked against Excel totals before it is relied on.

## Stages

| Stage | Covers (Excel sheets) | Status |
|---|---|---|
| 1. Daily work | Sales Input, Bank Ledger, cash deposits | In GitHub |
| 2. Payables | Bills, Supplier Ledger, Cheque Tracker | In GitHub |
| 3. Reconciliation | Aggregator Statements, Aggregator Recon, Supplier Statement, bank statement matching | In GitHub |
| 4. Accounting | Accruals, P&L, Balance Sheet, Cash Flow Statement, Branch Alloc | In GitHub (actuals) |
| 5. Management | Summary, Branch Report and branch P&Ls, 5-Minute Brief, monthly forecast and budget, Feasibility, Owner Contributions | Built, to install |
| 6. Switch off Excel | Settings screens, Excel/PDF export, backups, month-end lock, activity log | Planned |

## Stage 1: daily work
- Home: account balances, month's sales gross and net, cash not yet deposited.
- Sales: one entry per branch per day, by channel.
- Deposit: tick the cash sales banked, record the slip, see the difference.
- Bank: add, edit, delete; running balances.

## Stage 2: payables
- Suppliers: category, payment days, credit limit; billed, paid and balance.
- Bills: invoice register with Paid, Part paid, Unpaid, Overdue, Overpaid and No amount. "Pay" prefills the bank payment.
- Cheques: issued and post-dated; postpone, return, cancel. "Record as cleared" prefills the bank entry.
- Home: unpaid bills, overdue bills, cheques due in 30 days (including past-due ones).

## Stage 3: reconciliation
1. Aggregator statements: enter what each aggregator charged per day. File import comes once sample statements are received.
2. Commission check: agreed rate against actual, by aggregator and month, with differences flagged.
3. Settlements: match aggregator and card payouts in the bank to the sales they cover; show what is still owed to you.
4. Bank reconciliation: mark entries against the statement date; list unmatched items.
5. Supplier statement: invoices and payments for one supplier with running balance, ready to print.

Done when: commission differences and supplier balances agree with Excel for the same period.

## Stage 4: accounting
Actuals only: rent cheques spread over their service period, then monthly P&L, Balance Sheet, Cash Flow and profit by branch. The remaining-plan part of the Excel "Live" columns moves to stage 5. Depreciation, loans and release of opening prepayments are not yet handled.

## Stage 5: management
Summary with alerts, budget against actual, cash forecast and budget editing. Branch profit is under Accounts. Still to do: feasibility, owner contributions register, branch budgets.

## Not in scope unless you ask
Payroll processing, VAT filing, UAE e-invoicing, QuickBooks sync, and staff petty cash changes (that app already works).

## Needed from you for stage 3
- One recent statement from each aggregator (Talabat, Careem, Deliveroo, Noon, Keeta), as the file they send.
- One bank statement export (CSV or Excel).
