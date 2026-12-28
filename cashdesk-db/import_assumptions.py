#!/usr/bin/env python3
"""Plan settings from the Excel tracker:  import_assumptions.py tracker.xlsx > assumptions.sql
The output holds private figures: run it in Supabase, never commit it."""
import sys, json, re, datetime as dt, warnings, openpyxl
warnings.filterwarnings('ignore')
X = sys.argv[1]
F = openpyxl.load_workbook(X)['Settings']
S = openpyxl.load_workbook(X, data_only=True)['Settings']
v = lambda a: S[a].value
num = lambda a: float(v(a)) if isinstance(v(a), (int, float)) else 0.0
branches = [v(f'A{r}') for r in range(20, 24)]
HO = v('E41') or 'Head Office'
cols = [openpyxl.utils.get_column_letter(c) for c in range(6, 21)]          # F..T, Oct-26 to Dec-27
start = v('B7')
months = [f'{start.year + (start.month - 1 + i) // 12}-{(start.month - 1 + i) % 12 + 1:02d}' for i in range(15)]

lines = []
for r in range(53, 68):
    name, method = v(f'A{r}'), v(f'C{r}')
    if not name or name == 'Rent & Lease' or method == 'Branch %':
        continue                                  # rent follows the cheques, commission follows the branch %
    values = [round(num(f'{c}{r}'), 2) for c in cols]
    chained = all(str(F[f'{c}{r}'].value).startswith('=+') for c in cols[1:])
    role = 'sales' if r <= 56 else 'other' if r == 57 else 'cost'
    line = {'name': name, 'role': role, 'method': 'Same every month' if method == 'Monthly' and chained else method,
            'annual': num(f'D{r}'), 'rate': num(f'E{r}'), 'values': values}
    if role == 'sales':
        line['branch'] = branches[r - 53]
    lines.append(line)

# cost build-ups: which branch each item belongs to follows the workbook's own branch formulas
both = f'{branches[1]} + {branches[2]}'
def items(rows, amount_col, branch_of):
    return [{'name': v(f'A{r}'), 'amount': round(num(f'{amount_col}{r}'), 2), 'branch': branch_of.get(r, HO)}
            for r in rows if v(f'A{r}') and num(f'{amount_col}{r}')]
def owners(table):
    out = {}
    for branch, row in table.items():
        formula = str(F[f'E{row}'].value or '')
        halves = re.search(r'\(\(([A-Z0-9+]+)\)/2\)', formula)
        if halves:
            for ref in re.findall(r'B(\d+)', halves[1]):
                out[int(ref)] = both
            formula = formula.replace(halves[0], '')
        for ref in re.findall(r'B(\d+)', formula):
            out[int(ref)] = branch
    return out
def extras(table, out):
    """amounts typed straight into a branch formula, such as =+B170+615"""
    for branch, row in table.items():
        formula = str(F[f'E{row}'].value or '')
        typed = sum(float(x) for x in re.findall(r'(?:^=\+?|\+)(\d+(?:\.\d+)?)(?=\+|$)', formula))
        if not formula.startswith('='):
            typed = num(f'E{row}')
        if typed:
            out.append({'name': f'{branch} other', 'amount': typed, 'branch': branch})
    return out
util = {branches[1]: 169, branches[2]: 170, branches[3]: 171, HO: 172}
amc = {branches[1]: 183, branches[2]: 184, branches[3]: 185, HO: 186}
lic = {branches[1]: 208, branches[2]: 209, branches[3]: 210}
def utilities():
    """an item no branch formula names (the DU bill) is what the typed branch amounts add up to, so it takes their place"""
    listed, owner = items(range(168, 176), 'B', {}), owners(util)
    rows = dict(zip([v(f'A{r}') for r in range(168, 176)], range(168, 176)))
    named = [{**i, 'branch': owner[rows[i['name']]]} for i in listed if rows[i['name']] in owner]
    loose = [i for i in listed if rows[i['name']] not in owner]
    typed = extras(util, [])
    if loose and abs(sum(i['amount'] for i in loose) - sum(i['amount'] for i in typed)) < 0.01:
        for i in typed:
            i['name'] = f"{' + '.join(x['name'] for x in loose)} ({i['branch']} part)"
        return named + typed
    return named + [{**i, 'branch': HO} for i in loose] + typed
lists = {
    'Utilities': {'per': 'month', 'items': utilities()},
    'AMC & Maintenance': {'per': 'month', 'items': items(range(182, 195), 'B', owners(amc))},
    'Payroll & Staff': {'per': 'month', 'items': [{'name': f'{v(f"D{r}")} staff', 'amount': num(f'E{r}'), 'branch': v(f'D{r}')}
                                                 for r in range(199, 204) if num(f'E{r}')]},
    'Licenses & Permits': {'per': 'year', 'items': items(range(207, 221), 'B', owners(lic))},
}
for line in lines:
    if line['name'] == 'Licenses & Permits' and 'B221' in str(F['F64'].value):
        line['method'] = 'Cost list'

# where the typed monthly amount is the list's own total, the list drives the line, so editing an item changes the budget
for line in lines:
    group = lists.get(line['name'])
    if group and line['method'] == 'Same every month' and abs(sum(i['amount'] for i in group['items']) - line['values'][0]) < 1:
        line['method'] = 'Cost list'

split = {}
for r in range(122, 135):
    name, basis = v(f'A{r}'), v(f'B{r}')
    if not name:
        continue
    pct = {b: round(num(f'{c}{r}'), 10) for b, c in zip(branches + [HO], 'CDEFG')}
    split[name] = {'basis': 'list' if basis == 'Fixed %' and name in lists else 'sales' if basis == 'Sales share' else 'fixed', 'pct': pct}

expo = {'mode': v('Y147'), 'start': v('Y148').strftime('%Y-%m'), 'tenure': int(num('Y149')), 'rules': {}}
for r in range(155, 163):
    expo['rules'][v(f'X{r}')] = {'treatment': v(f'Y{r}'), 'monthly': v(f'Z{r}'), 'total': v(f'AB{r}'), 'months': int(num(f'AD{r}') or 1)}

funding = {key: [round(num(f'{openpyxl.utils.get_column_letter(c)}{r}'), 2) for c in range(2, 14)] + [0, 0, 0]
           for key, r in [('vatAccrued', 85), ('vatPaid', 86), ('loanRepay', 87), ('owner', 88), ('capex', 89)]}

def table(title, names, rows):
    return {'title': title, 'cols': names, 'rows': [['' if x is None else x for x in row] for row in rows]}
cell = lambda a: round(v(a), 6) if isinstance(v(a), float) else v(a)
ref = [
    table('Refundable security deposits', ['Deposit', 'AED'], [[v(f'A{r}'), cell(f'B{r}')] for r in range(45, 49)]),
    table('Balance sheet drivers', ['Item', 'Method', 'Value'], [[v(f'A{r}'), v(f'C{r}'), cell(f'D{r}')] for r in (75, 76, 77, 79)]),
    table('Opening balance sheet by branch', ['Item'] + branches + [HO],
          [[v(f'A{r}')] + [cell(f'{c}{r}') for c in 'BCDEF'] for r in range(138, 146)]),
    table('Card terminal and machine IDs', ['Channel', 'Branch', 'Terminal ID', 'Machine ID', 'Active'],
          [[v(f'X{r}'), v(f'Y{r}'), v(f'Z{r}'), v(f'AA{r}'), v(f'AB{r}')] for r in range(88, 143) if v(f'Z{r}') or v(f'AA{r}')]),
    table('Payroll by type', ['Type', 'AED a month'], [[v(f'A{r}'), cell(f'B{r}')] for r in range(198, 204)]),
    table('Depreciation, interest and tax', ['Item', 'Method', 'Annual', 'Rate'], [[v(f'A{r}'), v(f'C{r}'), cell(f'D{r}'), cell(f'E{r}')] for r in range(68, 71)]),
]
a = {'months': months, 'branches': branches, 'headOffice': HO, 'lines': lines, 'split': split, 'lists': lists, 'expo': expo, 'funding': funding,
     'commission': {b: num(f'B{r}') for b, r in zip(branches, range(20, 24))},
     'general': {'minCash': num('B10'), 'dueSoon': num('B11'), 'daysBasis': num('B12'), 'discount': num('B14'), 'hurdle': num('B15'), 'payback': num('B16'), 'commTol': num('B17')},
     'ref': ref}
q = "'" + json.dumps(a, default=str).replace("'", "''") + "'"
print(f"insert into public.cd_setup values ('assumptions',{q}) on conflict (key) do update set value = excluded.value;")
print(f'{len(lines)} budget lines, {len(months)} months', file=sys.stderr)
