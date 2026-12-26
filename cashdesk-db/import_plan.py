#!/usr/bin/env python3
"""Planned payments, other inflows and weekday weights:  import_plan.py tracker.xlsx > import_plan.sql
The output holds private figures: run it in Supabase, never commit it."""
import sys, json, re, datetime as dt, openpyxl, warnings
warnings.filterwarnings('ignore')
book = openpyxl.load_workbook(sys.argv[1], data_only=True)
q = lambda v: 'null' if v in (None, '') else "'" + str(v).replace("'", "''") + "'"
rows, total = [], 0
def add(day, kind, payee, cat, site, amount, status, ref, notes):
    rows.append(f"({q(day.date())},{q(kind)},{q(payee)},{q(cat)},{q(site)},{round(float(amount), 2)},{q(status)},{q(ref)},{q(notes)})")
for s in book.worksheets:
    if not re.match(r'[A-Z]{3} 20\d\d$', s.title): continue
    for r in range(27, 107):
        c = lambda col: s[f'{col}{r}'].value
        if isinstance(c('R'), dt.datetime) and c('U'):
            st = c('V') if c('V') in ('Postponed', 'Cancelled') else 'Scheduled'
            add(c('R'), 'out', c('S') or 'Payment', c('T'), c('AF'), c('U'), st, c('AH'), c('AE'))
    for r in range(27, 58):
        if isinstance(s[f'A{r}'].value, dt.datetime) and s[f'D{r}'].value:
            add(s[f'A{r}'].value, 'in', 'Other inflow', None, None, s[f'D{r}'].value, 'Scheduled', None, s[f'O{r}'].value)
w = [book['Settings'].cell(33, i).value for i in range(2, 9)]
print("begin;\ndo $$ begin if exists (select 1 from public.cd_plan) then raise exception 'Already imported'; end if; end $$;")
print(f"insert into public.cd_setup values ('weights',{q(json.dumps(w))}) on conflict (key) do update set value = excluded.value;")
if rows: print('insert into public.cd_plan (day,kind,payee,category,site,amount,status,ref,notes) values\n' + ',\n'.join(rows) + ';')
print('commit;')
print(len(rows), 'entries', file=sys.stderr)
