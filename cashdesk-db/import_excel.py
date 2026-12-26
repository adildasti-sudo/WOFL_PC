#!/usr/bin/env python3
"""Turns the Excel tracker into a one-time SQL import:  import_excel.py tracker.xlsx [wofl-edits.json] > import.sql
The output holds private figures: run it in Supabase, never commit it."""
import sys, json, re, datetime as dt, openpyxl

book = openpyxl.load_workbook(sys.argv[1], data_only=True)
if len(sys.argv) > 2:  # entries typed into the old Cash Desk ("Export edits")
    for key, val in json.load(open(sys.argv[2])).items():
        sheet, cell = key.split('!')
        if isinstance(val, (int, float)) and re.match(r'(A|J|AB)\d', cell):
            val = dt.datetime(1899, 12, 30) + dt.timedelta(days=val)
        book[sheet][cell].value = val
S, B, X = book['Settings'], book['Bank Ledger'], book['Sales Input']
q = lambda v: 'null' if v in (None, '') else "'" + str(v).replace("'", "''") + "'"
day = lambda v: q(v.date().isoformat()) if isinstance(v, dt.datetime) else 'null'
num = lambda v: str(round(float(v), 2)) if isinstance(v, (int, float)) and v else 'null'

channels = [(S.cell(r, 1).value, float(S.cell(r, 3).value or 0)) for r in range(153, 165)]
setup = {
    'channels': [{'name': n, 'rate': c} for n, c in channels if n],
    'branches': [S.cell(r, 1).value for r in range(20, 24)],
    'accounts': [{'name': B.cell(r, 15).value, 'opening': B.cell(r, 16).value or 0} for r in range(25, 29) if B.cell(r, 15).value],
    'types': [{'name': B.cell(r, 28).value, 'dir': B.cell(r, 29).value} for r in range(7, 19)],
    'categories': sorted({str(B.cell(r, 4).value) for r in range(7, 1508) if B.cell(r, 4).value}),
    'sites': [S.cell(r, 5).value for r in range(37, 43) if S.cell(r, 5).value],
}
sales, skipped = {}, []
for r in range(7, X.max_row + 1):
    d, branch = X.cell(r, 1).value, X.cell(r, 14).value
    amounts = {n: X.cell(r, i + 2).value for i, (n, _) in enumerate(channels) if isinstance(X.cell(r, i + 2).value, (int, float)) and X.cell(r, i + 2).value}
    if not d and not amounts:
        continue
    if not isinstance(d, dt.datetime) or not branch:
        skipped.append(f'Sales Input row {r}: no date or branch'); continue
    row = sales.setdefault((d, branch), {'amounts': {}, 'notes': X.cell(r, 15).value, 'ref': None})
    for n, v in amounts.items():
        row['amounts'][n] = round(row['amounts'].get(n, 0) + v, 2)
    row['ref'] = row['ref'] or X.cell(r + 1, 27).value  # the tracker sits one row below (column AA)
bank = []
for r in range(7, 1508):
    c = [B.cell(r, i).value for i in range(1, 15)]
    d, acc, typ, cat, site, payee, i, o, _, stmt, _, notes, _, ref = c
    if not i and not o:
        continue
    if not isinstance(d, dt.datetime) or not acc or not typ or (bool(i) and bool(o)):
        skipped.append(f'Bank Ledger row {r}: incomplete, or has money in and out'); continue
    bank.append(f"({day(d)},{q(acc)},{q(typ)},{q(cat)},{q(site)},{q(payee)},{num(i)},{num(o)},{day(stmt)},{q(ref)},{q(notes)})")

print('begin;\ndo $$ begin if exists (select 1 from public.cd_bank) or exists (select 1 from public.cd_sales) then raise exception \'Already imported\'; end if; end $$;')
for k, v in setup.items():
    print(f"insert into public.cd_setup values ({q(k)},{q(json.dumps(v))});")
print('insert into public.cd_sales (day,branch,amounts,notes,deposit_ref) values')
print(',\n'.join(f"({day(d)},{q(b)},{q(json.dumps(v['amounts']))},{q(v['notes'])},{q(v['ref'])})" for (d, b), v in sales.items()) + ';')
print('insert into public.cd_bank (day,account,type,category,site,payee,money_in,money_out,stmt_date,ref,notes) values')
print(',\n'.join(bank) + ';\ncommit;')
print(f'{len(sales)} sales days, {len(bank)} bank entries, skipped {len(skipped)}', *skipped, sep='\n', file=sys.stderr)
