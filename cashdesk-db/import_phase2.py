#!/usr/bin/env python3
"""Suppliers, bills and cheques from the Excel tracker:  import_phase2.py tracker.xlsx > import2.sql
The output holds private figures: run it in Supabase, never commit it."""
import sys, datetime as dt, openpyxl, warnings
warnings.filterwarnings('ignore')
book = openpyxl.load_workbook(sys.argv[1], data_only=True)
L, B, C = book['Supplier Ledger'], book['Bills'], book['Cheque Tracker']
q = lambda v: 'null' if v in (None, '') else "'" + str(v).replace("'", "''") + "'"
d = lambda v: q(v.date().isoformat()) if isinstance(v, dt.datetime) else 'null'
n = lambda v: str(round(float(v), 2)) if isinstance(v, (int, float)) else 'null'
sup, bills, cheques, skipped = {}, [], [], []
for r in range(7, 207):
    name = L.cell(r, 1).value
    if name:
        sup[name] = f"({q(name)},{q(L.cell(r, 17).value)},{int(L.cell(r, 2).value or 0)},{n(L.cell(r, 3).value)})"
for r in range(6, 1506):
    v = [B.cell(r, i).value for i in range(1, 11)]
    day, inv, name, _, branch, amount, due = v[:7]
    if not any((inv, name, amount)):
        continue
    if not (isinstance(day, dt.datetime) and inv and name):
        skipped.append(f'Bills row {r}'); continue
    sup.setdefault(name, f"({q(name)},null,0,null)")
    bills.append(f"({d(day)},{q(inv)},{q(name)},{q(branch)},{n(amount) if isinstance(amount, (int, float)) else 0},{d(due)},{q(v[9])})")
for r in range(6, 306):
    c = lambda i: C.cell(r, i).value
    if not (c(3) or c(7)):
        continue
    if not (isinstance(c(2), dt.datetime) and c(3) and c(7)):
        skipped.append(f'Cheque Tracker row {r}'); continue
    status = c(8) if c(8) in ('Returned', 'Cancelled') else 'Pending'
    cheques.append(f"({d(c(2))},{q(c(1))},{q(c(3))},{q(c(4))},{q(c(5))},{q(c(6))},{n(c(7))},{q(status)},{d(c(9))},{q(c(11))},{q(c(27))},{d(c(28))},{d(c(29))},{d(c(31))},{d(c(32))})")
print("begin;\ndo $$ begin if exists (select 1 from public.cd_suppliers) then raise exception 'Already imported'; end if; end $$;")
for table, cols, rows in (('cd_suppliers', 'name,category,terms_days,credit_limit', list(sup.values())),
                          ('cd_bills', 'day,invoice_no,supplier,branch,amount,due,notes', bills),
                          ('cd_cheques', 'day,cheque_no,payee,category,site,account,amount,status,revised,notes,lease_type,lease_start,lease_end,expense_from,expense_to', cheques)):
    if rows:
        print(f'insert into public.{table} ({cols}) values\n' + ',\n'.join(rows) + ';')
print('commit;')
print(f'{len(sup)} suppliers, {len(bills)} bills, {len(cheques)} cheques, skipped {len(skipped)}', *skipped, sep='\n', file=sys.stderr)
