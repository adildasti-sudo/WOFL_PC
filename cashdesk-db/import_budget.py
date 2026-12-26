#!/usr/bin/env python3
"""Monthly budget from the Excel tracker:  import_budget.py tracker.xlsx > budget.sql
The output holds private figures: run it in Supabase, never commit it."""
import sys, datetime as dt, openpyxl, warnings
warnings.filterwarnings('ignore')
book = openpyxl.load_workbook(sys.argv[1], data_only=True)
P, C = book['P&L'], book['Cash Flow Stmt']
months = [(c, P.cell(6, c).value) for c in range(2, 30) if isinstance(P.cell(6, c).value, dt.datetime)]
rows = []
for c, month in months:
    p = lambda r: float(P.cell(r, c).value or 0)
    f = lambda r: float(C.cell(r, c).value or 0)
    lines = {'Sales': p(7) + p(8), 'Commission': p(13), 'Operations (Suppliers)': p(10)}
    lines.update({str(P.cell(r, 1).value): p(r) for r in range(14, 22)})
    lines.update({'Project costs': p(22), 'Capex': -(f(15) + f(16)), 'Owner funding': f(20), 'Loans (net in)': f(18) + f(19)})
    rows += [f"('{month:%Y-%m-01}','{k.replace(chr(39), chr(39) * 2)}',{round(v, 2)})" for k, v in lines.items()]
print('insert into public.cd_budget (day, line, amount) values\n' + ',\n'.join(rows) + '\non conflict (day, line) do nothing;')
print(f'{len(months)} months, {len(rows)} rows', file=sys.stderr)
