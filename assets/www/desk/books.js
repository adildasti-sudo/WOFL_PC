// Actuals accounting. books(data, date) = everything from the start up to that date; a month is the difference of two dates.
(root => {
const DAY = 864e5, n = v => +v || 0, low = v => String(v || '').trim().toLowerCase();
// one rule for what each payment settles, shared by screens and accounts
const refs = v => String(v || '').split(',').map(low).filter(Boolean);
function allocate(bank, bills, cheques, suppliers) {
  const paid = new Map(), by = new Map(), add = (item, amt, line) => { paid.set(item, n(paid.get(item)) + amt); (by.get(line) || by.set(line, []).get(line)).push(item); };
  const open = b => Math.max(0, n(b.amount) - n(paid.get(b)));
  const spread = (list, line, amt) => { for (const b of list) { const x = Math.min(amt, open(b)); if (x > 0) { add(b, x, line); amt -= x; } } return amt; };
  const known = new Set((suppliers || []).map(s => low(s.name))), advance = new Map();
  for (const line of [...bank].sort((a, b) => a.day.localeCompare(b.day))) {
    const out = n(line.money_out), type = low(line.type);
    if (!out || type === 'inter-account transfer') continue;
    let list, cheque;
    if (type === 'cheque cleared') {
      // here the reference is always a cheque number, never an invoice number
      cheque = line.ref && cheques.find(c => low(c.cheque_no) === low(line.ref));
      if (!cheque) continue;
      list = refs(cheque.bill_refs).map(r => bills.find(b => low(b.invoice_no) === r)).filter(Boolean);
      if (!list.length) { add(cheque, out, line); continue; }
    } else list = refs(line.ref).map(r => bills.find(b => low(b.invoice_no) === r)).filter(Boolean);
    const who = low(list[0]?.supplier || line.payee);
    let left = spread(list, line, out);
    const own = bills.filter(b => low(b.supplier) === who).sort((a, b) => a.day.localeCompare(b.day));
    if (!list.length && !(type === 'supplier payment' && known.has(who) && own.length)) continue;
    if (!list.length) left = spread(own, line, left);
    if (left > 0.005) { if (list.length) add(list.at(-1), left, line); else advance.set(line, left); by.has(line) || by.set(line, []); }
    else by.has(line) || by.set(line, []);
  }
  return { paid, by, advance };
}
const balanceSheetOnly = b => /loan|drawing|dividend|security deposit/i.test(b.type + ' ' + (b.category || '')) && !/interest|charge|fee/i.test(b.type + ' ' + (b.category || ''));
// where the chart of accounts puts an entry; no type, or an expense type, is a cost
const CLASS = { 'fixed asset': 'assets', 'other current asset': 'holdings', 'other asset': 'holdings', bank: 'holdings', 'accounts payable': 'liabilities', 'other current liability': 'liabilities', equity: 'equity', income: 'income' };
// log (optional) collects [total, entry, amount] for every change, so a report can list what is behind a figure
// sales are entered VAT inclusive: this is the 5% VAT inside an amount
const vatPart = gross => Math.round((Math.round(gross * 100) * 5) / 105) / 100;
// POS "Transaction Report" sheet (rows of cells) to transactions
const plainName = x => String(x || '').toUpperCase().replace(/\(.*?\)/g, '').replace(/WOFL/g, '').replace(/[^\p{L}\p{N}]/gu, '');
// only an exact name is matched, or (for branches) the single name that contains it
function matchName(value, names, loose) {
  const v = plainName(value), exact = names.find(x => plainName(x) === v);
  if (exact || !loose || !v) return exact || '';
  const near = names.filter(x => plainName(x) && (plainName(x).includes(v) || v.includes(plainName(x))));
  return near.length === 1 ? near[0] : '';
}
// a bank "Customer Account Statement" sheet (rows of cells) to lines
function bankStatement(rows) {
  const text = c => String(c ?? '').trim(), num = c => +text(c).replace(/[,\s]/g, '') || 0;
  const months = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
  const date = c => { const m = /^(\d{1,2})[- /]([A-Za-z]{3})[- /](\d{4})/.exec(text(c)), n = m ? months.indexOf(m[2].toLowerCase()) + 1 : 0; return n ? `${m[3]}-${String(n).padStart(2, '0')}-${m[1].padStart(2, '0')}` : ''; };
  const at = rows.findIndex(r => r.map(text).includes('Transaction Date') && r.map(text).includes('Debit Amount'));
  if (at < 0) throw new Error('This is not a bank account statement: no "Transaction Date" and "Debit Amount" columns.');
  const head = rows[at].map(text), col = name => head.indexOf(name);
  const found = label => { for (const r of rows.slice(0, at)) { const c = r.map(text).filter(Boolean), i = c.indexOf(label); if (i >= 0) return c[i + 1] || ''; } return ''; };
  const lines = rows.slice(at + 1).filter(r => date(r[col('Transaction Date')])).map(r => ({
    day: date(r[col('Transaction Date')]), ref: text(r[col('Bank Reference No')]), custRef: text(r[col('Customer Reference No')]).replace(/^\.$/, ''),
    desc: text(r[col('Description')]).replace(/\s+/g, ' '), out: num(r[col('Debit Amount')]), into: num(r[col('Credit Amount')]), balance: num(r[col('Running Balance')]) }));
  if (!lines.length) throw new Error('The statement has no transactions.');
  return { number: found('Account No:'), opening: num(found('Opening Balance:')), closing: num(found('Ledger Balance:')), lines };
}

// pairs statement lines with entries already in the portal, each entry used once
function matchStatement(lines, entries) {
  const used = new Set(), found = new Map();
  const ref = x => String(x || '').trim().toUpperCase().replace(/^0+/, '').slice(0, 15);
  const cents = x => Math.round(x * 100), days = (a, b) => Math.abs(Date.parse(a) - Date.parse(b)) / 864e5;
  const way = (l, e) => l.into ? +e.money_in > 0 : +e.money_out > 0, amount = e => +e.money_in || +e.money_out || 0;
  const refs = new Set(lines.map(l => ref(l.ref)));
  const pass = (fits, status) => lines.forEach(l => {
    if (found.has(l)) return;
    const best = entries.filter(e => !used.has(e) && way(l, e) && fits(l, e)).sort((a, b) => days(a.day, l.day) - days(b.day, l.day))[0];
    if (best) { used.add(best); found.set(l, { entry: best, status }); }
  });
  const same = (l, e) => cents(amount(e)) === cents(l.into || l.out);
  pass((l, e) => ref(l.ref) && ref(e.ref) === ref(l.ref) && same(l, e), 'matched');
  // typed by hand: no reference, or one that is not a bank reference on this statement
  pass((l, e) => same(l, e) && !refs.has(ref(e.ref)) && days(e.day, l.day) <= 3, 'likely');
  pass((l, e) => ref(l.ref) && ref(e.ref) === ref(l.ref) && cents(amount(e)) !== 0, 'differs');
  pass((l, e) => !e.ref && days(e.day, l.day) <= 1 && Math.abs(amount(e) - (l.into || l.out)) <= 1, 'differs');
  return { rows: lines.map(l => ({ line: l, entry: found.get(l)?.entry || null, status: found.get(l)?.status || 'new' })), used };
}

// type, account, payee and site for a new line: from an earlier entry with the same wording, else from the wording itself
function suggestEntry(line, history, vendors, channels) {
  const notes = [line.desc, line.custRef].filter(Boolean).join(' ');
  const shape = t => { let x = String(t || '').toUpperCase(); if (!/CMS BILL/.test(x)) x = x.replace(/\d+/g, ' ').replace(/\b(JAN|FEB|MAR|APR|MAY|JUN|JUNE|JUL|JULY|AUG|SEP|OCT|NOV|DEC)\b|(JAN|FEB|MAR|APR|MAY|JUNE|JUN|JULY|JUL|AUG|SEP|OCT|NOV|DEC)(?=\s|WOFL)/g, ' '); return x.replace(/[^A-Z0-9]/g, ''); };
  const key = shape(notes), generic = key.replace(/OWTRF|TRF|WOFL|PAYMENT/g, '').length < 4;
  const way = e => line.into ? +e.money_in > 0 : +e.money_out > 0;
  const before = generic ? null : [...history].filter(e => way(e) && shape(e.notes) === key).sort((a, b) => b.day.localeCompare(a.day))[0];
  const base = { day: line.day, ref: line.ref, notes, money_in: line.into || null, money_out: line.out || null, site: '', payee: '', category: '' };
  if (/CHEQUE/i.test(line.desc) && line.out) return { ...base, type: 'Cheque cleared', ref: line.ref.replace(/^0+/, ''), category: 'Rent & Lease' };
  if (before) return { ...base, type: before.type, category: before.category || '', payee: before.payee || '', site: before.site || '' };
  if (line.into) {
    const squash = x => String(x).toUpperCase().replace(/[^A-Z]/g, ''), d = squash(line.desc);
    if (/CASHDEPOSIT/.test(d)) return { ...base, type: 'Cash deposit', category: 'CASH' };
    if (/NETWORKIN|MAGNATI/.test(d)) return { ...base, type: 'Card settlement', category: channels.find(c => /card/i.test(c)) || '' };
    const word = [['CAREEM', /CAREEM/], ['DELIVEROO', /DELIVEROO/], ['KEETA', /KEETA/], ['NOON', /NOONFOOD/], ['ZOMATO', /ZOMATO/], ['TALABAT', /TALABAT|DELIVERYHERO|DELIVERYH/]].find(([, re]) => re.test(d))?.[0];
    if (word) return { ...base, type: 'Aggregator settlement', category: channels.find(c => squash(c).includes(word)) || '' };
    return { ...base, type: 'Other receipt (funding / refund)' };
  }
  if (/CHRG|CHGS|FEE\b/i.test(line.ref + ' ' + line.desc)) return { ...base, type: 'Bank charges / fees', category: 'Bank Service Charges' };
  if (/\.SIF_/i.test(line.desc)) return { ...base, type: 'Payroll / WPS', category: 'Payroll & Staff' };
  if (/^FTA|\bVAT\b/i.test(line.custRef)) return { ...base, type: 'VAT / Govt / Licences', category: 'VAT & Taxes', payee: 'FTA' };
  const hay = (line.custRef + line.desc).toUpperCase().replace(/[^A-Z]/g, '');
  const hits = vendors.map(v => {
    const w = v.name.toUpperCase().replace(/[^A-Z ]/g, '').split(/\s+/).filter(x => x && x !== 'THE'), two = w.slice(0, 2).join(''), one = w[0] || '';
    return { v, n: two.length >= 5 && hay.includes(two) ? two.length : one.length >= 4 && hay.includes(one) ? one.length : 0 };
  }).filter(x => x.n).sort((a, b) => b.n - a.n);
  const v = hits.length && (hits.length === 1 || hits[0].n > hits[1].n) ? hits[0].v : null;
  return { ...base, type: 'Supplier payment', payee: v?.name || '', category: v?.category || '' };
}

function salesReport(rows) {
  const text = c => String(c ?? '').trim(), amount = c => Math.round((+text(c).replace(/AED|,|\s/gi, '') || 0) * 100) / 100;
  const two = x => String(x).padStart(2, '0'), months = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
  const when = c => {
    if (typeof c === 'number') { const d = new Date(Math.round((c - 25569) * 864e5)).toISOString(); return [d.slice(0, 10), d.slice(11, 16)]; }
    const m = /^(\d{1,2}) ([A-Za-z]{3})[a-z]* (\d{4}),? (\d{1,2}:\d{2})/.exec(text(c)), month = m ? months.indexOf(m[2].toLowerCase()) + 1 : 0;
    return month ? [`${m[3]}-${two(month)}-${two(m[1])}`, m[4].padStart(5, '0')] : null;
  };
  const head = rows.findIndex(r => r && text(r[0]) === 'Transaction #');
  if (head < 0) throw new Error('Not a Transaction Report: no "Transaction #" heading.');
  const top = rows.slice(0, head), cell = label => text(top.find(r => r && text(r[0]).toUpperCase().startsWith(label))?.[1]);
  const location = text(top.find(r => r && /^Location:/i.test(text(r[0])))?.[0]).replace(/^Location:\s*/i, '');
  if (!location) throw new Error('The report has no Location line.');
  const col = Object.fromEntries(rows[head].map((c, n) => [text(c), n]));
  for (const c of ['Date & Time', 'Payment Method', 'Total Amount', 'Status']) if (!(c in col)) throw new Error(`The report has no "${c}" column.`);
  const txns = rows.slice(head + 1).filter(r => r && text(r[0])).map(r => {
    const at = when(r[col['Date & Time']]), txn_no = text(r[0]), method = text(r[col['Payment Method']]).toUpperCase();
    if (!at || !method) throw new Error(`Row ${txn_no}: the date or payment method cannot be read.`);
    return { txn_no, day: at[0], time: at[1], method, subtotal: amount(r[col.Subtotal]), discount: amount(r[col.Discount]), tax: amount(r[col.Tax]),
      total: amount(r[col['Total Amount']]), paid: amount(r[col['Amount Paid']]), status: text(r[col.Status]).toUpperCase(), cashier: text(r[col.Cashier]) };
  });
  if (!txns.length) throw new Error('The report has no transactions.');
  if (new Set(txns.map(t => t.txn_no)).size !== txns.length) throw new Error('The report repeats a transaction number.');
  const counted = txns.filter(t => t.status === 'PAID'), total = Math.round(counted.reduce((a, t) => a + t.total, 0) * 100) / 100;
  const shown = cell('TOTAL REVENUE'), other = txns.length - counted.length;
  // a file that was cut or edited must not be saved
  if (shown && !other && (Math.abs(amount(shown) - total) > 0.005 || +(cell('TOTAL TRANSACTIONS') || txns.length) !== txns.length))
    throw new Error(`The rows add to AED ${total} (${txns.length}), but the report says ${shown} (${cell('TOTAL TRANSACTIONS')}).`);
  return { location, txns, total, other };
}

// a "CASH + CARD" bill has one total in the report: the cash part is kept as its own line
function splitBill(t, cash, cardChannel, cashChannel) {
  const c = v => Math.round(v * 100) / 100;
  if (!cash) return [{ ...t, channel: cardChannel }];
  if (cash >= t.total) return [{ ...t, channel: cashChannel }];
  return [{ ...t, channel: cardChannel, subtotal: c(t.subtotal - cash), total: c(t.total - cash), paid: c(t.paid - cash) },
    { ...t, txn_no: `${t.txn_no} (cash)`, channel: cashChannel, subtotal: cash, discount: 0, tax: 0, total: cash, paid: cash }];
}
// are these exactly the transactions already saved?
function sameTxns(now, saved) {
  const key = t => [t.txn_no, t.channel, (+t.total).toFixed(2), t.status].join('|');
  return now.length === saved.length && now.map(key).sort().join() === saved.map(key).sort().join();
}

// Talabat's order report (CSV), one row per order
function talabatReport(rows) {
  const head = (rows[0] || []).map(c => String(c ?? '').replace(/^\uFEFF/, '').trim()), col = Object.fromEntries(head.map((c, i) => [c, i]));
  for (const c of ['Restaurant name', 'Order ID', 'Order status', 'Order received at', 'Subtotal', 'Commission', 'Estimated earnings'])
    if (!(c in col)) throw new Error(`Not a Talabat order report: no "${c}" column.`);
  const orders = rows.slice(1).filter(r => r && r[col['Order ID']]).map(r => {
    const get = k => String(r[col[k]] ?? '').trim(), num = k => +get(k).replace(/,/g, '') || 0;
    // some orders (dine out) have only a delivered time
    const at = /^(\d{4}-\d\d-\d\d) (\d\d:\d\d)/.exec(['Order received at', 'Accepted at', 'Delivered at', 'Cancelled at'].map(k => col[k] === undefined ? '' : get(k)).find(Boolean) || '');
    if (!at) throw new Error(`Order ${get('Order ID')}: the date cannot be read.`);
    const cancelled = /cancel/i.test(get('Order status'));
    return { id: get('Order ID'), restaurant: get('Restaurant name'), day: at[1], time: at[2], payment: get('Payment type'), cancelled,
      subtotal: num('Subtotal'), less: num('Discount Funded by you') + num('Voucher Funded by you'), commission: num('Commission'), net: num('Estimated earnings'),
      // Talabat leaves a new order's money blank or zero until it has worked it out
      pending: !cancelled && !num('Commission') && !num('Estimated earnings') };
  });
  if (!orders.length) throw new Error('The report has no orders.');
  if (new Set(orders.map(o => o.id)).size !== orders.length) throw new Error('The report repeats an order.');
  return orders;
}
// Careem's food order report (CSV). Its times are UTC; Dubai is four hours ahead.
function careemReport(rows) {
  const head = (rows[0] || []).map(c => String(c ?? '').replace(/^\uFEFF/, '').trim()), col = Object.fromEntries(head.map((c, i) => [c, i]));
  for (const c of ['REFERENCE_ID', 'TRANSACTION_DATE', 'FOOD_GROSS_BASKET_AMOUNT', 'TOTAL_PAYOUT_AMOUNT', 'BILLING_PLATFORM_FEE', 'BILLING_PLATFORM_FEE_TAX', 'MERCHANT_AREA', 'STATUS'])
    if (!(c in col)) throw new Error(`Not a Careem order report: no "${c}" column.`);
  const orders = rows.slice(1).filter(r => r && r[col.REFERENCE_ID]).map(r => {
    const get = k => String(r[col[k]] ?? '').trim(), num = k => +get(k).replace(/,/g, '') || 0;
    const utc = Date.parse(get('TRANSACTION_DATE').slice(0, 19).replace(' ', 'T') + 'Z');
    if (Number.isNaN(utc)) throw new Error(`Order ${get('REFERENCE_ID')}: the date cannot be read.`);
    const local = new Date(utc + 4 * 3600000).toISOString(), stopped = /cancel/i.test(get('STATUS')), net = num('TOTAL_PAYOUT_AMOUNT');
    // a cancelled order that Careem still pays for counts as a sale
    return { id: get('REFERENCE_ID'), restaurant: get('MERCHANT_AREA'), day: local.slice(0, 10), time: local.slice(11, 16), payment: get('PAYMENT_MODE'),
      cancelled: stopped && !(net > 0), paidCancel: stopped && net > 0, subtotal: num('FOOD_GROSS_BASKET_AMOUNT'), less: 0,
      commission: Math.round(-(num('BILLING_PLATFORM_FEE') + num('BILLING_PLATFORM_FEE_TAX')) * 1e6) / 1e6, net, pending: false };
  });
  if (!orders.length) throw new Error('The report has no orders.');
  if (new Set(orders.map(o => o.id)).size !== orders.length) throw new Error('The report repeats an order.');
  return orders;
}

// Noon's statement_orders CSV. It gives the order date but no time.
function noonReport(rows) {
  const head = (rows[0] || []).map(c => String(c ?? '').replace(/^\uFEFF/, '').trim()), col = Object.fromEntries(head.map((c, i) => [c, i]));
  for (const c of ['outlet_name', 'order_nr', 'order_date', 'order_status', 'item_value', 'fees_inc_vat', 'net_payable'])
    if (!(c in col)) throw new Error(`Not a Noon order report: no "${c}" column.`);
  const orders = rows.slice(1).filter(r => r && r[col.order_nr]).map(r => {
    const get = k => String(r[col[k]] ?? '').replace(/"/g, '').trim(), num = k => +get(k).replace(/,/g, '') || 0;
    if (!/^\d{4}-\d\d-\d\d$/.test(get('order_date'))) throw new Error(`Order ${get('order_nr')}: the date cannot be read.`);
    const stopped = /cancel/i.test(get('order_status')), net = num('net_payable');
    return { id: get('order_nr'), restaurant: get('outlet_name'), day: get('order_date'), time: '', payment: get('payment_method_code'),
      cancelled: stopped && !(net > 0), paidCancel: stopped && net > 0, subtotal: num('item_value'),
      less: Math.abs(num('outlet_discount')) + Math.abs(num('order_discount_outlet_cart')),
      commission: Math.round(-num('fees_inc_vat') * 100) / 100, net, pending: false };
  });
  if (!orders.length) throw new Error('The report has no orders.');
  if (new Set(orders.map(o => o.id)).size !== orders.length) throw new Error('The report repeats an order.');
  return orders;
}

// Deliveroo's orders report (CSV). Order numbers are short and come round again, so date and time tell orders apart.
function deliverooReport(rows) {
  const head = (rows[0] || []).map(c => String(c ?? '').replace(/^\uFEFF/, '').trim()), col = Object.fromEntries(head.map((c, i) => [c, i]));
  for (const c of ['Restaurant name', 'Order number', 'Order status', 'Date submitted', 'Time submitted', 'Subtotal', 'Deliveroo commission', 'VAT on Deliveroo commission'])
    if (!(c in col)) throw new Error(`Not a Deliveroo order report: no "${c}" column.`);
  const orders = rows.slice(1).filter(r => r && r[col['Order number']]).map(r => {
    const get = k => String(r[col[k]] ?? '').trim(), num = k => +get(k).replace(/,/g, '') || 0;
    if (!/^\d{4}-\d\d-\d\d$/.test(get('Date submitted'))) throw new Error(`Order ${get('Order number')}: the date cannot be read.`);
    const cancelled = /cancel|reject/i.test(get('Order status')), subtotal = num('Subtotal'), commission = Math.round((num('Deliveroo commission') + num('VAT on Deliveroo commission')) * 100) / 100;
    return { id: get('Order number'), restaurant: get('Restaurant name'), day: get('Date submitted'), time: get('Time submitted').slice(0, 5), payment: '', cancelled,
      subtotal, less: 0, commission, net: Math.round((subtotal - commission) * 100) / 100, pending: false };
  });
  if (!orders.length) throw new Error('The report has no orders.');
  return orders;
}

// The bank's card transaction report: tab-separated text named .xls. It gives the date of each sale but no time.
function cardReport(rows) {
  const head = (rows[0] || []).map(c => String(c ?? '').trim().replace(/\s+/g, ' ')), col = Object.fromEntries(head.map((c, i) => [c, i]));
  for (const c of ['Terminal', 'Txn Date', 'Voucher Nbr / RRN', 'Card Type', 'Bill Amount', 'Comm Amount', 'VAT Amount', 'Net Amount'])
    if (!(c in col)) throw new Error(`Not a card transaction report: no "${c}" column.`);
  // total lines have no date
  const orders = rows.slice(1).filter(r => /^\d\d\/\d\d\/\d{4}$/.test(String(r[col['Txn Date']] ?? '').trim())).map(r => {
    // numbers that must stay text arrive as =CONCATENATE("123", " ")
    const get = k => String(r[col[k]] ?? '').trim().replace(/^=CONCATENATE\("([^"]*)".*\)$/i, '$1'), num = k => +get(k).replace(/,/g, '') || 0;
    const [d, m, y] = get('Txn Date').split('/');
    // one merchant has several machines in different places, so the branch goes by the terminal
    return { id: get('Voucher Nbr / RRN'), restaurant: `Terminal ${get('Terminal').replace(/^0+/, '')}`, day: `${y}-${m}-${d}`, time: '', payment: get('Card Type'), cancelled: false,
      subtotal: num('Bill Amount'), less: 0, commission: Math.round((num('Comm Amount') + num('VAT Amount')) * 100) / 100, net: num('Net Amount'), pending: false };
  });
  if (!orders.length) throw new Error('The report has no transactions.');
  // a day's batch can hold a few sales made after midnight: they belong to the batch's day
  const [first, next, more] = [...new Set(orders.map(o => o.day))].sort();
  if (next && !more && Date.parse(next) - Date.parse(first) === 864e5) {
    const late = orders.filter(o => o.day === next);
    if (late.length < orders.length / 10) for (const o of late) o.day = first;
  }
  return orders;
}

// the branch the workbook's "Card terminal and machine IDs" table gives for a terminal
function terminalBranch(assumptions, name) {
  const id = v => String(v ?? '').trim().replace(/\.0+$/, '').replace(/^0+/, ''), terminal = /^Terminal (\d+)$/.exec(name)?.[1];
  const table = assumptions?.ref?.find(t => t.title === 'Card terminal and machine IDs');
  const row = terminal && table?.rows.find(r => id(r[2]) === terminal && !/^(no|false|0)$/i.test(String(r[4]).trim()));
  return row ? String(row[1]) : '';
}

// pairs each order (with its branch) to one POS transaction: same branch, day and amount, nearest time
function matchOrders(orders, txns, channel) {
  const mins = x => +x.slice(0, 2) * 60 + +x.slice(3, 5), stamp = (day, time) => Date.parse(day + 'T00:00Z') / 60000 + mins(time), cents = v => Math.round(v * 100), pairs = [];
  for (const o of orders) if (!o.cancelled) for (const x of txns) {
    if (x.branch !== o.branch || x.status !== 'PAID') continue;
    if (cents(x.total) !== cents(o.subtotal) && cents(x.total) !== cents(o.subtotal - o.less)) continue;
    // the till can date a sale just after midnight a day early; its transaction number has the true date
    const n = /(\d{4})(\d\d)(\d\d)/.exec(x.txn_no || ''), time = x.time || '00:00';
    const day = n && time < '04:00' && `${n[1]}-${n[2]}-${n[3]}` > x.day ? `${n[1]}-${n[2]}-${n[3]}` : x.day;
    const other = x.channel !== channel;
    // with no order time, only this channel's sales count: the same day first, then next to midnight
    if (!o.time) {
      const apart = Math.abs(stamp(day, '00:00') - stamp(o.day, '00:00')) / 1440;
      if (!other && (!apart || (apart === 1 && (time < '03:00' || time >= '22:00')))) pairs.push({ o, x, rank: apart });
      continue;
    }
    const gap = Math.abs(stamp(day, time) - stamp(o.day, o.time));
    // another date counts only when the two times are close, which covers orders around midnight
    if (x.day !== o.day && gap > 90) continue;
    // a sale keyed under another channel counts only when it is close in time
    if (!other || gap <= 90) pairs.push({ o, x, rank: (other ? 10000 : 0) + gap });
  }
  const found = new Map(), used = new Set();
  for (const p of pairs.sort((a, b) => a.rank - b.rank)) if (!found.has(p.o) && !used.has(p.x)) { found.set(p.o, p.x); used.add(p.x); }
  if (/card/i.test(channel)) matchParts(orders, txns, channel, found, used);
  return { found, used };
}

// Card only, after the one-to-one pass: a bill split over two or three charges, or two or three sales paid in one charge.
// Same branch and day, exact to the fils; the fewest parts first, then the sales closest in time.
function matchParts(orders, txns, channel, found, used) {
  const cents = v => Math.round(v * 100), mins = x => +String(x.time || '00:00').slice(0, 2) * 60 + +String(x.time || '00:00').slice(3, 5);
  const freeOrders = o => orders.filter(a => !a.cancelled && !found.has(a) && a.branch === o.branch && a.day === o.day);
  const freeSales = k => txns.filter(x => !used.has(x) && x.status === 'PAID' && x.channel === channel && x.branch === k.branch && x.day === k.day);
  // every set of n items whose amounts add to the target; the one with the lowest score wins
  const pick = (items, n, target, value, score) => {
    let best = null, low = Infinity;
    const walk = (from, chosen, left) => {
      if (chosen.length === n) { if (!left && score(chosen) < low) { low = score(chosen); best = chosen; } return; }
      for (let i = from; i < items.length; i++) if (cents(value(items[i])) <= left) walk(i + 1, [...chosen, items[i]], left - cents(value(items[i])));
    };
    walk(0, [], target);
    return best;
  };
  const spread = list => Math.max(...list.map(mins)) - Math.min(...list.map(mins));
  for (const n of [2, 3]) {
    // one POS sale, several charges
    for (const x of txns) {
      if (used.has(x) || x.status !== 'PAID' || x.channel !== channel || !(x.total > 0)) continue;
      const parts = pick(freeOrders(x), n, cents(x.total), o => o.subtotal, () => 0);
      if (!parts) continue;
      for (const o of parts) found.set(o, { ...x, total: o.subtotal, note: `${x.txn_no} (${(+x.total).toFixed(2)}) paid in ${n} card charges` });
      used.add(x);
    }
    // one charge, several POS sales
    for (const o of orders) {
      if (o.cancelled || found.has(o)) continue;
      const sales = pick(freeSales(o), n, cents(o.subtotal), x => +x.total, spread);
      if (!sales) continue;
      // equal amounts are interchangeable: take the one nearest the other parts
      for (let i = 0; i < sales.length; i++) for (const [p, x] of found) {
        const swapped = sales.map((s, j) => j === i ? x : s);
        if (x.note || p.branch !== o.branch || x.day !== o.day || sales.includes(x) || !used.has(x) || cents(+x.total) !== cents(+sales[i].total) || spread(swapped) >= spread(sales)) continue;
        found.set(p, sales[i]); used.add(sales[i]); sales[i] = x;
      }
      sales.sort((a, b) => mins(a) - mins(b));
      found.set(o, { ...sales[0], txn_no: sales.map(x => x.txn_no).join(' + '), total: cents(o.subtotal) / 100,
        note: `One card charge for ${n} sales: ${sales.map(x => `${x.time} ${(+x.total).toFixed(2)}`).join(', ')}` });
      for (const x of sales) used.add(x);
    }
  }
}

// Split and combined matches are only suggestions until accepted. A rejected one is taken out, so it is saved as a difference.
function reviewMatches(found, used, answers = {}) {
  const groups = new Map();
  for (const [o, x] of found) if (x.note) {
    const key = `${x.branch}|${x.txn_no}`, g = groups.get(key) || { key, sale: x, note: x.note, orders: [], answer: answers[key] };
    g.orders.push(o); groups.set(key, g);
  }
  for (const g of groups.values()) if (g.answer === false) {
    for (const o of g.orders) found.delete(o);
    const ids = String(g.sale.txn_no).split(' + ');
    for (const x of used) if (x.branch === g.sale.branch && ids.includes(x.txn_no)) used.delete(x);
  }
  return [...groups.values()];
}

// one card sale paid with 2 to 4 swipes: same branch and day, adding up to the sale (1 fils for rounding).
// When several sets add up, the fewest swipes win, then the order IDs closest together.
function splitSwipes(loose, spare) {
  const cents = v => Math.round(v * 100), taken = new Set(), groups = [], open = new Set(spare.filter(x => +x.total > 0));
  const spread = set => { const ids = set.map(o => +o.id); return Math.max(...ids) - Math.min(...ids) || 0; };
  for (let size = 2; size <= 4; size++) for (const x of open) {
    const pool = loose.filter(o => !taken.has(o) && o.subtotal > 0 && o.day === x.day && o.branch === x.branch);
    let best = null;
    const pick = (from, set, total) => {
      if (set.length === size) { if (Math.abs(total - cents(x.total)) <= 1 && (!best || spread(set) < spread(best))) best = set; return; }
      for (let i = from; i < pool.length; i++) if (total + cents(pool[i].subtotal) <= cents(x.total) + 1) pick(i + 1, [...set, pool[i]], total + cents(pool[i].subtotal));
    };
    pick(0, [], 0);
    if (best) { best.forEach(o => taken.add(o)); open.delete(x); groups.push({ x, orders: best }); }
  }
  return groups;
}

// Card only, last pass: what is still open at a branch on one day, when the charges and the sales add to the same
// total to the fils. It cannot say which charge paid which sale, so it is only a suggestion for review.
function groupLeftovers(loose, spare) {
  const cents = v => Math.round(v * 100), sum = (list, f) => list.reduce((a, v) => a + cents(f(v)), 0), groups = [];
  for (const k of new Set(loose.map(o => `${o.day}|${o.branch}`))) {
    const mine = v => `${v.day}|${v.branch}` === k, orders = loose.filter(mine), sales = spare.filter(mine);
    const total = sum(sales, x => +x.total);
    if (!sales.length || !(total > 0) || sum(orders, o => o.subtotal) !== total) continue;
    const txn_no = sales.map(x => x.txn_no).join(' + ');
    groups.push({ key: `group|${k}|${txn_no}|${orders.map(o => o.id).join()}`, orders, sales,
      x: { day: sales[0].day, branch: sales[0].branch, time: '', txn_no, total: total / 100 } });
  }
  return groups;
}

// unmatched pairs of the same branch and day that are at most AED 1 apart, closest first
function nearAmounts(loose, spare) {
  const pairs = [], near = new Map(), used = new Set();
  for (const o of loose) for (const x of spare) {
    const gap = Math.abs(Math.round(o.subtotal * 100) - Math.round(x.total * 100));
    if (+x.total > 0 && o.day === x.day && o.branch === x.branch && gap <= 100) pairs.push({ o, x, gap });
  }
  for (const p of pairs.sort((a, b) => a.gap - b.gap)) if (!near.has(p.o) && !used.has(p.x)) { near.set(p.o, p.x); used.add(p.x); }
  return near;
}

// Aggregators export: totals by date and branch, then the orders behind them. missing = [order, reason] pairs.
function matchReport(name, orders, found, missing, extra, date, split = []) {
  const cents = v => Math.round(v * 100) / 100, add = (list, f) => cents(list.reduce((a, x) => a + (+f(x) || 0), 0));
  const total = (head, rows, from, to = head.length) => ['Total', ...head.slice(1).map((_, i) => i + 1 >= from && i + 1 < to ? add(rows, r => r[i + 1]) : '')];
  const byDay = (a, b) => a.day.localeCompare(b.day) || String(a.branch).localeCompare(String(b.branch)) || String(a.time).localeCompare(String(b.time));
  const sheet = (title, head, rows, from, to, counts) => ({ name: title, head, rows, total: total(head, rows, from, to), counts });
  const matched = orders.filter(o => found.has(o)).sort(byDay);
  const loose = [...missing].sort((a, b) => byDay(a[0], b[0])), spare = [...extra].sort(byDay);
  const parts = [...split].sort((a, b) => byDay(a.x, b.x)), swipes = parts.flatMap(g => g.orders);
  const keys = new Map([...matched, ...swipes, ...loose.map(m => m[0]), ...spare].map(x => [x.day + '|' + x.branch, x]));
  const summary = [...keys.values()].sort((a, b) => a.day.localeCompare(b.day) || String(a.branch).localeCompare(String(b.branch))).map(k => {
    const mine = x => x.day === k.day && x.branch === k.branch;
    const m = [...matched, ...swipes].filter(mine), l = loose.map(x => x[0]).filter(mine), s = spare.filter(mine);
    const missed = add(l, o => o.subtotal), over = add(s, x => x.total), gap = cents(missed - over);
    const status = !l.length && !s.length ? 'All matched' : Math.abs(gap) <= 1 ? 'Totals balance' : 'Check';
    return [date(k.day), k.branch, m.length, add(m, o => o.subtotal), l.length, missed, s.length, over, gap, status];
  });
  const sheets = [
    sheet('Matched', ['Date', 'Time', 'Branch', 'Order ID', `${name} amount`, 'POS transaction', 'POS time', 'POS channel', 'POS amount', 'Difference'],
      matched.map(o => { const x = found.get(o); return [date(o.day), o.time, o.branch, o.id, o.subtotal, x.txn_no, x.time, x.channel, +x.total, cents(x.total - o.subtotal)]; }), 4),
    sheet('Not found in POS', ['Date', 'Time', 'Branch', 'Order ID', 'Amount', 'Why'], loose.map(([o, why]) => [date(o.day), o.time, o.branch, o.id, o.subtotal, why]), 4, 5),
    sheet('POS not in report', ['Date', 'Time', 'Branch', 'Transaction', 'Amount'], spare.map(x => [date(x.day), x.time, x.branch, x.txn_no, +x.total]), 4)];
  if (parts.length) sheets.splice(1, 0, sheet('Split payments', ['Date', 'Branch', 'POS transaction', 'Order IDs', 'Swipes', 'Swipe total', 'POS amount'],
    parts.map(g => [date(g.x.day), g.x.branch, g.x.txn_no, g.orders.map(o => o.id).join(', '), g.orders.length, add(g.orders, o => o.subtotal), +g.x.total]), 4));
  // the text columns between the amounts are not added up
  sheets[0].total = sheets[0].total.map((v, i) => [5, 6, 7].includes(i) ? '' : v);
  const head = ['Date', 'Branch', 'Matched', 'Matched amount', 'Not found in POS', 'Not found amount', 'POS not in report', 'POS only amount', 'Difference', 'Status'];
  return { ...sheet('Summary', head, summary, 2, head.length - 1, [2, 4, 6]), sheets };
}

// the chart of accounts line a petty cash expense belongs to: the chosen link, else an account of the same name
function pettyAccount(links, category, subcategory, accounts) {
  const cat = category || 'Other', both = subcategory ? `${cat} / ${subcategory}` : cat;
  const named = x => x && (accounts || []).find(a => low(a) === low(x));
  return links?.[both] || links?.[cat] || named(subcategory) || named(cat) || `Petty cash: ${cat}`;
}
books.pettyAccount = pettyAccount;

// petty (optional) = petty cash expenses [{ day, amount, account }]. Without it, the bank money sent to petty cash is the cost.
function books({ setup, sales, bank, bills, cheques, statements, petty, wages, exVat }, to, log) {
  const note = (key, item, v) => { if (log && v) log.push([key, item, v]); };
  const start = setup.opening?.start || '2026-10-01', prepaidOpening = n(setup.opening?.prepayments);
  const t = { revenue: 0, commission: 0, costs: {}, sites: {}, receipts: 0, funding: 0, tax: 0, paid: 0, capexPaid: 0, assets: 0, prepaid: 0, payables: 0, preStart: 0, transfers: 0, other: 0, billsDue: 0, holdings: 0, liabilities: 0, equity: 0, income: {}, otherReceipts: 0, moved: 0, pettyDue: 0, wagesDue: 0, unbilled: [], outputVat: 0, inputVat: 0 };
  const kind = cat => /^capex/i.test(cat) ? 'assets' : CLASS[low(setup.account_info?.[cat]?.type)];
  // which cash flow line a payment (or, when negative, a receipt) belongs to
  const flow = (cat, amount, item) => { const k = kind(cat), key = k === 'assets' ? 'capexPaid' : k && k !== 'income' ? 'moved' : 'paid'; t[key] += amount; note(key, item, amount); };
  const site = s => t.sites[s || 'Shared'] ||= { revenue: 0, commission: 0, costs: 0 };
  const cost = (cat, where, amount, item) => {
    if (!amount) return;
    const k = kind(cat), at = 'site:' + (where || 'Shared') + ':';
    if (k === 'assets' || k === 'holdings') { t[k] += amount; note(k, item, amount); return; }
    if (k === 'liabilities' || k === 'equity') { t[k] -= amount; note(k, item, -amount); return; }
    if (k === 'income') { t.income[cat] = n(t.income[cat]) - amount; site(where).costs += amount; note('income:' + cat, item, -amount); note(at + 'costs', item, amount); return; }
    if (low(cat) === 'expo tor') { t.commission += amount; t.expoFees = n(t.expoFees) + amount; site(where).commission += amount; note('commission', item, amount); note('expoFees', item, amount); note(at + 'commission', item, amount); return; }
    cat ||= 'Petty Cash & Misc'; t.costs[cat] = n(t.costs[cat]) + amount; site(where).costs += amount; note('cost:' + cat, item, amount); note(at + 'costs', item, amount);
  };
  const stmt = new Map((statements || []).map(s => [s.day + s.branch + s.channel, s]));
  const rate = Object.fromEntries(setup.channels.map(c => [c.name, n(c.rate)]));
  for (const s of sales) if (s.day <= to) for (const [channel, v] of Object.entries(s.amounts)) {
    const st = stmt.get(s.day + s.branch + channel), fee = st ? n(st.commission) + n(st.other) : v * n(rate[channel]);
    t.revenue += v; t.commission += fee; site(s.branch).revenue += v; site(s.branch).commission += fee;
    note('revenue', s, v); note('commission', s, fee); note('site:' + (s.branch || 'Shared') + ':revenue', s, v); note('site:' + (s.branch || 'Shared') + ':commission', s, fee);
  }
  const moves = bank.filter(b => b.day <= to);
  const forPetty = b => !!petty && b.day >= start && (b.category === 'CASH' || b.category === 'Petty Cash & Misc') && !kind('Petty Cash & Misc');
  const owePetty = (item, amount) => { t.pettyDue += amount; note('pettyDue', item, amount); };
  // salaries from the chosen pay month are a cost and a debt until paid; bank money matched to them is not a second cost
  const from = wages && setup.salary_books_from, matched = new Map(), bankById = new Map(bank.map(b => [String(b.id), b])), parts = new Map();
  if (from) {
    const known = new Set(wages.slips.map(s => s.id));
    for (const m of setup.salary_matches || []) for (const p of m.parts || []) {
      const b = bankById.get(String(m.bank));
      if (!b || !known.has(p.slip)) continue;
      (parts.get(p.slip) || parts.set(p.slip, []).get(p.slip)).push({ amount: n(p.amount), b });
    }
    for (const s of wages.slips) if (s.period.slice(0, 7) >= from && s.period >= start) for (const p of parts.get(s.id) || []) matched.set(p.b, n(matched.get(p.b)) + p.amount);
  }
  const alloc = allocate(moves, bills, cheques, setup.suppliers), linked = alloc.paid;
  for (const b of moves) {
    const out = n(b.money_out), into = n(b.money_in), type = low(b.type);
    note('cash', b, into - out);
    if (type === 'inter-account transfer') { t.transfers += into - out; note('transfers', b, into - out); continue; }
    if (into) {
      if (/settlement$|^cash deposit$/.test(type)) { t.receipts += into; note('receipts', b, into); }
      else if (type.startsWith('petty cash') && forPetty(b)) { owePetty(b, into); t.paid -= into; note('paid', b, -into); }
      else if (type.startsWith('petty cash')) { cost(b.category === 'CASH' ? 'Petty Cash & Misc' : b.category, b.site, -into, b); t.paid -= into; note('paid', b, -into); }
      else if (kind(b.category)) { cost(b.category, b.site, -into, b); if (kind(b.category) === 'income') { t.otherReceipts += into; note('otherReceipts', b, into); } else flow(b.category, -into, b); }
      else if (balanceSheetOnly(b) && !/loan/i.test(type + b.category)) { t.other -= into; note('other', b, -into); }
      else { t.funding += into; note('funding', b, into); }
      continue;
    }
    if (matched.has(b)) { flow('Payroll & Staff', out, b); cost('Payroll & Staff', b.site, out - matched.get(b), b); continue; }
    if (alloc.by.has(b)) { const a = n(alloc.advance.get(b)); t.paid += a; t.prepaid += a; note('paid', b, a); note('prepaid', b, a); continue; }
    if (!kind(b.category) && balanceSheetOnly(b)) { t.other += out; note('other', b, out); continue; }
    if (low(b.category) === 'vat & taxes') { t.tax += out; note('tax', b, out); continue; }
    const cat = type === 'cheque cleared' ? 'Rent & Lease' : b.category === 'CASH' ? 'Petty Cash & Misc' : b.category;
    flow(cat, out, b);
    if (type !== 'cheque cleared' && forPetty(b)) { owePetty(b, -out); continue; }
    cost(cat, b.site, out, b);
    if (type !== 'cheque cleared' && !['liabilities', 'equity', 'holdings', 'income'].includes(kind(cat)) && !/payroll|salar/i.test(cat)) t.unbilled.push({ b, cat, amount: out });
  }
  const settle = (item, recognised, cat, parts) => {
    const paid = n(linked.get(item));
    // a split bill shares its payment across its accounts
    if (parts && recognised) for (const [c, v] of parts) flow(c, paid * v / recognised, item);
    else flow(cat, paid, item); t.prepaid += Math.max(0, paid - recognised); t.payables += Math.max(0, recognised - paid);
    note('prepaid', item, Math.max(0, paid - recognised)); note('payables', item, Math.max(0, recognised - paid));
  };
  const supplierCategory = Object.fromEntries((setup.suppliers || []).map(s => [s.name, s.category]));
  for (const b of bills) {
    const r = b.day <= to ? n(b.amount) : 0;
    // bills dated before the start are opening payables, not this period's cost
    // account lines go to their own accounts; items and anything left go to the vendor's account
    const main = supplierCategory[b.supplier], own = (b.account_lines || []).map(l => [l.account, l.gross != null ? n(l.gross) : Math.round(n(l.amount) * (100 + n(l.vat_rate))) / 100]);
    const parts = own.length ? [...own, [main, n(b.amount) - own.reduce((a, x) => a + x[1], 0)]] : [[main, r]];
    if (b.day < start) { t.preStart += r; note('preStart', b, r); } else if (r) {
      for (const [c, v] of parts) cost(c, b.branch, v, b);
      const full = n(b.gross ?? b.amount), recorded = exVat && full ? books.billVat({ ...b, amount: full }) : 0, vat = n(recorded) * r / (full || 1);
      if (vat) { t.inputVat += vat; for (const [c, v] of parts) cost(c, b.branch, -vat * v / r, { day: b.day, notes: `VAT on ${b.invoice_no}` }); }
    }
    t.billsDue += Math.max(0, r - n(linked.get(b))); settle(b, r, main, own.length && parts);
  }
  for (const c of cheques) {
    const amount = n(c.amount), deposit = c.lease_type === 'Security Deposit' || (!c.lease_type && /deposit/i.test(c.notes || ''));
    let r = 0;
    // a cheque that pays bills adds no cost of its own; a returned one is replaced by another
    if (!deposit && !refs(c.bill_refs).length && c.status !== 'Cancelled' && c.status !== 'Returned') {
      if (c.expense_from && c.expense_to >= c.expense_from) {
        // spread evenly by day over the service period; the part before the start belongs to opening balances
        const from = Date.parse(c.expense_from), days = (Date.parse(c.expense_to) - from) / DAY + 1;
        const upto = d => amount * Math.min(days, Math.max(0, (d - from) / DAY + 1)) / days;
        r = upto(Date.parse(to));
        const before = Math.min(r, upto(Date.parse(start) - DAY));
        t.preStart += before; note('preStart', c, before); cost(c.category || 'Rent & Lease', c.site, r - before, c);
      } else if ((c.revised || c.day) < start) { r = amount; t.preStart += r; note('preStart', c, r); }
      else { r = (c.revised || c.day) <= to ? amount : 0; cost(c.category || 'Rent & Lease', c.site, r, c); }
    }
    settle(c, r, c.category || 'Rent & Lease');
  }
  // leave salary and air ticket provisions, posted from Payroll
  const pv = setup.provisions;
  if (pv) {
    const owe = (item, amount) => { t.liabilities += amount; note('liabilities', item, amount); };
    const entry = (p, text) => ({ day: p.day, notes: text, amount: n(p.leave) + n(p.ticket) });
    if (pv.opening && pv.opening.day <= to) {
      const item = entry(pv.opening, 'Leave and ticket provision brought forward');
      t.preStart += item.amount; note('preStart', item, item.amount); owe(item, item.amount);
    }
    for (const m of pv.months || []) if (m.day <= to) for (const [name, value] of [['Leave salary', n(m.leave)], ['Air ticket', n(m.ticket)]]) {
      const item = { day: m.day, notes: `${name} provision ${m.month}`, amount: value };
      cost(name + ' expense', '', value, item); owe(item, value);
    }
    // paid out of the provision: the bank entry sits under Payroll & Staff, so take it back off the salary cost
    for (const p of pv.paid || []) if (p.day <= to) {
      const item = entry(p, `Leave salary and ticket paid, ${p.name}`);
      cost('Payroll & Staff', '', -item.amount, item); owe(item, -item.amount);
    }
  }
  // salary is paid net of loan repayments: put the cost back and clear it from what employees owe
  for (const r of setup.loan_recoveries || []) if (r.day <= to) {
    const item = { day: r.day, notes: `Loan recovered, ${r.name}`, amount: n(r.amount) };
    cost('Payroll & Staff', '', n(r.amount), item); cost('Employee loans', '', -n(r.amount), item);
  }
  if (from) for (const s of wages.slips) {
    if (s.period.slice(0, 7) < from || s.period < start) continue;
    const end = new Date(Date.UTC(+s.period.slice(0, 4), +s.period.slice(5, 7), 0)).toISOString().slice(0, 10);
    const mine = (parts.get(s.id) || []).filter(p => p.b.day <= to), viaBank = mine.reduce((a, p) => a + p.amount, 0);
    const lines = wages.lines.filter(l => l.payslip_id === s.id);
    const paid = lines.length ? lines.filter(l => l.paid_at && l.paid_at <= to).reduce((a, l) => a + n(l.amount), 0) : s.paid_at && s.paid_at <= to ? n(s.net) : 0;
    const byHand = Math.max(0, paid - viaBank), item = { wage: true, day: end, notes: `Salary ${s.employee_name} ${s.period.slice(0, 7)}` };
    for (const p of mine) cost('Payroll & Staff', p.b.site, p.amount, item);
    if (end > to) continue;
    const owed = Math.round((n(s.net) - byHand - viaBank) * 100) / 100;
    cost('Payroll & Staff', '', owed, item);
    t.wagesDue += owed; note('wagesDue', item, owed);
  }
  for (const e of petty || []) if (e.day >= start && e.day <= to) {
    cost(e.account, e.branch || '', n(e.amount), e); owePetty(e, n(e.amount));
    if (exVat && n(e.vat)) { t.inputVat += n(e.vat); cost(e.account, e.branch || '', -n(e.vat), { day: e.day, notes: 'VAT on petty cash' }); }
  }
  const openingCash = setup.accounts.reduce((a, x) => a + n(x.opening), 0);
  t.costTotal = Object.values(t.costs).reduce((a, v) => a + v, 0);
  t.incomeTotal = Object.values(t.income).reduce((a, v) => a + v, 0);
  t.profit = t.revenue - t.commission - t.costTotal + t.incomeTotal;
  t.cash = openingCash + moves.reduce((a, b) => a + n(b.money_in) - n(b.money_out), 0);
  const openingDue = n(setup.opening?.receivables);
  t.receivables = openingDue + t.revenue - t.commission - t.receipts + (t.expoFees || 0);
  t.prepayments = prepaidOpening + t.prepaid;
  // statements ask for figures without VAT: receivables above keep the full amounts, the VAT moves to the VAT line
  if (exVat) for (const s of sales) if (s.day <= to) {
    const vat = Object.values(s.amounts).reduce((a, v) => a + vatPart(n(v)), 0), item = { day: s.day, notes: `VAT on sales, ${s.branch || ''}`, amount: -vat };
    t.outputVat += vat; t.revenue -= vat; site(s.branch).revenue -= vat;
    note('revenue', item, -vat); note('site:' + (s.branch || 'Shared') + ':revenue', item, -vat);
  }
  t.profit -= t.outputVat;
  t.vat = t.outputVat - t.inputVat - t.tax;
  t.capital = openingCash + openingDue + prepaidOpening - t.preStart + t.funding + t.transfers;
  t.totalAssets = t.cash + t.receivables + t.prepayments + t.assets + t.other + t.holdings;
  t.totalFunds = t.payables + t.vat + t.capital + t.profit + t.liabilities + t.equity + t.pettyDue + t.wagesDue;
  return t;
}
// month-by-month cash forecast: cash today, then dated cheques and bills plus the budget for everything else
books.forecast = (data, budget, today) => {
  const now = today.slice(0, 7), t = books(data, today);
  const before = books(data, new Date(Date.parse(now + '-01') - DAY).toISOString().slice(0, 10));
  const cleared = new Set(data.bank.filter(b => low(b.type) === 'cheque cleared' && n(b.money_out) && b.ref).map(b => b.ref));
  const pending = data.cheques.filter(c => c.status === 'Pending' && !cleared.has(c.cheque_no));
  let cash = t.cash;
  return [...new Set(budget.map(b => b.day.slice(0, 7)))].filter(m => m >= now).sort().map(m => {
    const current = m === now, plan = Object.fromEntries(budget.filter(b => b.day.startsWith(m)).map(b => [b.line, n(b.amount)]));
    // in the current month only the part of the budget not yet used is still to come
    const left = (line, done) => Math.max(0, n(plan[line]) - (current ? done : 0));
    const sold = left('Sales', t.revenue - before.revenue), fees = plan.Sales ? sold * n(plan.Commission) / plan.Sales : 0;
    const sales = sold - fees + (current ? Math.max(0, t.receivables) : 0);
    const due = pending.filter(c => { const d = (c.revised || c.day).slice(0, 7); return d === m || (current && d < m); });
    const cheques = due.reduce((a, c) => a + n(c.amount), 0);
    // unpaid bills not already covered by a pending cheque
    const covered = pending.filter(c => refs(c.bill_refs).length).reduce((a, c) => a + n(c.amount), 0), bills = current ? Math.max(0, t.billsDue - covered) : 0;
    let other = 0;
    for (const line of Object.keys(plan)) {
      if (['Sales', 'Commission', 'Rent & Lease', 'Capex', 'Owner funding', 'Loans (net in)'].includes(line)) continue;
      const onCheque = due.filter(c => c.category === line).reduce((a, c) => a + n(c.amount), 0);
      other += Math.max(0, left(line, n(t.costs[line]) - n(before.costs[line])) - onCheque);
    }
    const funding = left('Owner funding', t.funding - before.funding) + n(plan['Loans (net in)']), capex = left('Capex', t.assets - before.assets);
    const opening = cash;
    cash = opening + sales + funding - cheques - bills - other - capex;
    return { month: m, opening, sales, funding, cheques, bills, other: other + capex, closing: cash };
  });
};
// what is still unpaid on each entry; entries sharing a reference are filled oldest first
books.remaining = (items, bank, key) => {
  const pot = new Map(), out = new Map();
  // a bank entry matched by hand counts for that entry only
  const linked = new Map();
  for (const b of bank) if (b.plan_id) linked.set(b.plan_id, n(linked.get(b.plan_id)) + n(b.money_out));
  // a line can name several entries ("P4, P7"): it fills what each still needs, in the order written
  const shared = [], need = new Map();
  // salary money that names no scheduled entry: it settles the planned salaries around its date
  const named = new Set(items.map(p => low(key(p)))), wages = [];
  const isWage = b => /payroll|wps|salar/.test(low(b.type));
  const isWagePlan = p => p.kind === 'out' && low(p.category) === 'payroll & staff' && /salar|payroll|wps/.test(low(p.payee));
  for (const p of items) need.set(low(key(p)), n(need.get(low(key(p)))) + Math.max(0, n(p.amount) - (p.kind ? n(linked.get(p.id)) : 0)));
  for (const b of bank) if (!b.plan_id && n(b.money_out) && b.ref && !['cheque cleared', 'inter-account transfer'].includes(low(b.type))) {
    if (isWage(b) && !refs(b.ref).some(k => named.has(k))) continue;
    if (refs(b.ref).length > 1) shared.push(b); else pot.set(low(b.ref), n(pot.get(low(b.ref))) + n(b.money_out));
  }
  for (const b of shared) {
    let amount = n(b.money_out);
    for (const k of refs(b.ref)) { const x = Math.min(amount, Math.max(0, n(need.get(k)) - n(pot.get(k)))); pot.set(k, n(pot.get(k)) + x); amount -= x; }
  }
  for (const p of [...items].sort((a, b) => a.day.localeCompare(b.day) || a.id - b.id)) {
    // typed balances have no kind, so hand matches apply to planned entries only
    const k = low(key(p)), own = p.kind ? n(linked.get(p.id)) : 0, rest = Math.max(0, n(p.amount) - own), x = Math.min(n(pot.get(k)), rest); pot.set(k, n(pot.get(k)) - x); out.set(p, Math.round((rest - x) * 100) / 100);
  }
  for (const b of bank) if (!b.plan_id && n(b.money_out) && isWage(b) && !refs(b.ref).some(k => named.has(k))) wages.push({ day: b.day, amount: n(b.money_out) });
  // same month, or within a week across a month end; oldest planned entry first
  const around = (a, b) => a.slice(0, 7) === b.slice(0, 7) || Math.abs(Date.parse(a) - Date.parse(b)) <= 7 * DAY;
  for (const p of [...items].filter(isWagePlan).sort((a, b) => a.day.localeCompare(b.day) || a.id - b.id))
    for (const w of wages) {
      const x = around(w.day, p.day) ? Math.min(w.amount, out.get(p)) : 0;
      w.amount -= x; out.set(p, Math.round((out.get(p) - x) * 100) / 100);
    }
  return out;
};
// expected receipts: what is still to come after matched or referenced money in
books.awaited = (items, bank) => books.remaining(items, bank.filter(b => n(b.money_in)).map(b => ({ ...b, money_out: b.money_in })), p => p.ref || 'P' + p.id);
// the part of each scheduled payment that a cheque for the same invoice already pays
books.covered = (due, cheques, left) => {
  const pot = cheques.filter(c => c.status !== 'Cancelled' && c.status !== 'Returned').map(c => ({ refs: refs(c.bill_refs), amount: n(c.amount) })), out = new Map();
  for (const p of [...due].sort((a, b) => a.day.localeCompare(b.day))) {
    let rest = left.get(p);
    for (const c of pot) if (p.ref && c.refs.includes(low(p.ref))) { const x = Math.min(rest, c.amount); c.amount -= x; rest -= x; }
    out.set(p, left.get(p) - rest);
  }
  return out;
};
// same payee when the names match, or one holds the other ("Rent" and "Rent December")
books.samePayee = (a, b) => {
  const words = v => ' ' + low(v).replace(/[^\p{L}\p{N}]+/gu, ' ').trim() + ' ', x = words(a), y = words(b);
  return x.trim().length > 1 && y.trim().length > 1 && (x.includes(y) || y.includes(x));
};
// the most likely bank line for each unpaid entry; a line is suggested only once
books.suggest = (items, lines) => {
  const pairs = [];
  for (const p of items) for (const b of lines) {
    const gap = Math.abs(n(b.money_out) - p.left), days = Math.abs(Date.parse(b.day) - Date.parse(p.day)) / DAY;
    const exact = gap < 0.005, who = books.samePayee(p.payee, b.payee);
    if (days > 45 || !(exact || (who && gap <= p.left * 0.02))) continue;
    pairs.push({ p, b, days, exact, who, score: (exact ? 200 : 0) + (who ? 100 : 0) - days });
  }
  const out = new Map(), used = new Set();
  for (const x of pairs.sort((a, b) => b.score - a.score)) {
    if (out.has(x.p.id) || used.has(x.b)) continue;
    // sure: same amount and payee, close in date, and no other line that fits as well
    const sure = x.exact && x.who && x.days <= 10 && pairs.filter(y => y.p === x.p && y.exact && y.who && y.days <= 10).length === 1;
    out.set(x.p.id, { line: x.b, sure }); used.add(x.b);
  }
  return out;
};
// two or three bank lines that add up to one entry, or one line that pays two or three entries; same payee, exact total
books.suggestGroups = (items, lines) => {
  const cents = v => Math.round(n(v) * 100), near = (a, b) => Math.abs(Date.parse(a) - Date.parse(b)) <= 45 * DAY;
  const sets = list => {
    const out = [];
    for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
      out.push([list[i], list[j]]);
      for (let k = j + 1; k < list.length; k++) out.push([list[i], list[j], list[k]]);
    }
    return out.sort((a, b) => a.length - b.length);
  };
  const out = [], usedP = new Set(), usedB = new Set();
  const look = (one, many, total, value, fits, make) => {
    const list = many.filter(x => fits(x) && cents(value(x)) < total).slice(0, 20);
    const found = sets(list).find(s => s.reduce((t, x) => t + cents(value(x)), 0) === total);
    if (found) { const g = make(one, found); out.push(g); g.items.forEach(p => usedP.add(p.id)); g.lines.forEach(b => usedB.add(b)); }
  };
  const match = (p, b) => books.samePayee(p.payee, b.payee) && near(p.day, b.day);
  for (const p of items) if (!usedP.has(p.id)) look(p, lines.filter(b => !usedB.has(b)), cents(p.left), b => b.money_out, b => match(p, b), (one, found) => ({ items: [one], lines: found }));
  for (const b of lines) if (!usedB.has(b)) look(b, items.filter(p => !usedP.has(p.id)), cents(b.money_out), p => p.left, p => match(p, b), (one, found) => ({ items: found, lines: [one] }));
  return out;
};
// Monthly Cashflow: daily forecast (plan), actual (bank) and live (actual to today, then what is still due)
books.monthly = (data, plan, budget, month, today) => {
  const { setup, bank, cheques } = data, weights = setup.weights || [1, 1, 1, 1, 1, 1, 1];
  const sum = a => a.reduce((t, x) => t + n(x), 0);
  const moves = bank.filter(b => low(b.type) !== 'inter-account transfer');
  const cleared = new Set(bank.filter(b => low(b.type) === 'cheque cleared' && b.ref).map(b => low(b.ref)));
  const live = cheques.filter(c => c.status !== 'Cancelled' && c.status !== 'Returned');
  const open = live.filter(c => c.status === 'Pending' && !cleared.has(low(c.cheque_no || '-')));
  const due = plan.filter(p => p.status === 'Scheduled' && p.kind !== 'in');
  const left = books.remaining(due, bank, p => p.ref || 'P' + p.id);
  // a bill paid by cheque is deducted once, as the cheque
  const paidByCheque = books.covered(due, cheques, new Map(due.map(p => [p, n(p.amount)])));
  const stillByCheque = books.covered(due, cheques, left);
  for (const p of due) left.set(p, left.get(p) - stillByCheque.get(p));
  const coming = plan.filter(p => p.status === 'Scheduled' && p.kind === 'in'), awaited = books.awaited(coming, bank);
  // lapsed: the date has passed unpaid; it stays out of the cash until someone moves it
  const lapsed = due.filter(p => p.day < today && left.get(p) > 0).map(p => ({ ...p, left: left.get(p) }));
  const overdue = coming.filter(p => p.day < today && awaited.get(p) > 0).map(p => ({ ...p, left: awaited.get(p) }));
  let carry = sum(setup.accounts.map(a => a.opening)), m = (setup.opening?.start || '2026-10-01').slice(0, 7), out;
  let planned_ = carry;
  for (; m <= month;) {
    // as in the workbook: up to this month the forecast restarts from the real opening, later months follow the forecast
    const open_ = m <= today.slice(0, 7) ? carry : planned_;
    const [y, mo] = m.split('-').map(Number), count = new Date(Date.UTC(y, mo, 0)).getUTCDate();
    const dates = Array.from({ length: count }, (_, i) => m + '-' + String(i + 1).padStart(2, '0'));
    const w = dates.map(d => n(weights[(new Date(d).getUTCDay() + 6) % 7])), total = sum(w) || 1;
    const line = l => sum(budget.filter(b => b.day.startsWith(m) && b.line === l).map(b => b.amount));
    const sales = line('Sales'), rate = sales ? line('Commission') / sales : 0;
    let f = open_, l = carry, a = carry;
    const days = dates.map((d, i) => {
      const on = x => x.day === d, chq = list => list.filter(c => (c.revised || c.day) === d);
      const planned = plan.filter(on), bankDay = moves.filter(on), ahead = d > today;
      const r = { day: d, planned, cheques: chq(live), sales: sales * w[i] / total };
      r.other = sum(planned.filter(p => p.kind === 'in' && p.status === 'Scheduled').map(p => p.amount));
      r.sched = sum(due.filter(on).map(p => n(p.amount) - paidByCheque.get(p)));
      r.chq = sum(r.cheques.map(c => c.amount)); r.fee = r.sales * rate;
      r.forecast = f += r.sales + r.other - r.sched - r.chq - r.fee;
      r.receipts = sum(bankDay.filter(b => /settlement$|^cash deposit$/.test(low(b.type))).map(b => b.money_in));
      r.otherIn = sum(bankDay.map(b => b.money_in)) - r.receipts;
      r.paidChq = sum(bankDay.filter(b => low(b.type) === 'cheque cleared').map(b => b.money_out));
      r.paid = sum(bankDay.map(b => b.money_out)) - r.paidChq;
      r.actual = d > today ? null : (a += r.receipts + r.otherIn - r.paid - r.paidChq);
      // as in the workbook: up to today the live balance is what the bank shows, after today it is what is expected
      r.expSales = ahead ? r.sales : 0; r.expFee = r.expSales * rate;
      r.expIn = ahead ? sum(coming.filter(on).map(p => awaited.get(p))) : 0;
      r.dueSched = ahead ? sum(due.filter(on).map(p => left.get(p))) : 0;
      r.dueChq = ahead ? sum(chq(open).map(c => c.amount)) : 0;
      r.live = l += r.receipts + r.otherIn - r.paid - r.paidChq + r.expSales + r.expIn - r.expFee - r.dueSched - r.dueChq;
      return r;
    });
    const past = days.filter(d => d.day <= today), next = days.filter(d => d.day > today), s = (list, k) => sum(list.map(d => d[k]));
    const col = (opening, receipts, other, pay, chq, fee) => ({ opening, receipts, other, inflows: receipts + other, pay, chq, fee, outflows: pay + chq + fee, closing: opening + receipts + other - pay - chq - fee });
    out = { days, lapsed, overdue, forecast: col(open_, s(days, 'sales'), s(days, 'other'), s(days, 'sched'), s(days, 'chq'), s(days, 'fee')),
      actual: col(carry, s(past, 'receipts'), s(past, 'otherIn'), s(past, 'paid'), s(past, 'paidChq'), 0),
      live: col(carry, s(past, 'receipts') + s(next, 'expSales'), s(past, 'otherIn') + s(next, 'expIn'), s(past, 'paid') + s(next, 'dueSched'), s(past, 'paidChq') + s(next, 'dueChq'), s(next, 'expFee')) };
    carry = out.live.closing; planned_ = out.forecast.closing;
    m = new Date(Date.UTC(y, mo, 1)).toISOString().slice(0, 7);
  }
  return out;
};
// rows copied from Excel (tab separated) into bank entries, each with its own list of problems
const HEADS = { date: 'day', account: 'account', bank: 'account', type: 'type', payee: 'payee', description: 'payee', ref: 'ref', reference: 'ref', invoice: 'ref', 'cheque no': 'ref', 'invoice / cheque / ref': 'ref',
  in: 'in', 'money in': 'in', credit: 'in', out: 'out', 'money out': 'out', debit: 'out', amount: 'amount', direction: 'way', channel: 'category', category: 'category', 'channel / account': 'category',
  site: 'site', branch: 'site', 'statement date': 'stmt', 'bank statement date': 'stmt', notes: 'notes' };
const ORDER = ['day', 'type', 'payee', 'ref', 'in', 'out', 'category', 'site', 'notes'];
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
// day comes before month, as written in the UAE
function isoDate(v) {
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(v), y, mo, d;
  if (m) [, y, mo, d] = m;
  else if ((m = /^(\d{1,2})[\/. -](\d{1,2}|[a-z]{3,9})[\/. -](\d{4}|\d{2})$/i.exec(v))) {
    [, d, mo, y] = m;
    if (isNaN(mo)) mo = MONTHS.indexOf(mo.slice(0, 3).toLowerCase()) + 1;
    if (y.length === 2) y = '20' + y;
  } else return null;
  const iso = `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`, t = new Date(iso + 'T00:00:00Z');
  return !isNaN(t) && t.toISOString().slice(0, 10) === iso ? iso : null;
}
function amountOf(v) {
  const t = String(v || '').replace(/aed|,|\s/gi, '').replace(/^\((.*)\)$/, '-$1');
  if (!t || t === '-') return 0;
  return /^-?(\d+(\.\d*)?|\.\d+)$/.test(t) ? Math.round(t * 100) / 100 : NaN;
}
function pasted(text, { accounts, types, categories, sites, account, type, codes = {}, channels = [] }) {
  const grid = String(text).split(/\r?\n/).map(l => l.split('\t').map(c => c.trim())).filter(c => c.some(Boolean));
  if (!grid.length) return [];
  const head = grid[0].map(c => HEADS[low(c).replace(/\.$/, '')]), titled = head.includes('day') && !isoDate(grid[0][head.indexOf('day')]);
  const cols = titled ? head : ORDER;
  const find = (list, v) => list.find(x => low(x) === low(v));
  return grid.slice(titled ? 1 : 0).map(cells => {
    const c = {}, errors = [];
    cols.forEach((k, i) => { if (k) c[k] = cells[i] || ''; });
    const day = isoDate(c.day || ''), stmt = c.stmt ? isoDate(c.stmt) : null;
    if (!day) errors.push(`date "${c.day || ''}" not read`);
    if (c.stmt && !stmt) errors.push('statement date not read');
    const acc = find(accounts, c.account || account);
    if (!acc) errors.push(`unknown account "${c.account || ''}"`);
    const kind = types.find(t => low(t.name) === low(c.type || type));
    if (!kind) errors.push(c.type ? `unknown type "${c.type}"` : 'no type');
    const category = c.category ? categories.find(x => low(x) === low(c.category) || low(`${codes[x] || ''} ${x}`) === low(c.category)) : null;
    if (c.category && !category) errors.push(`unknown channel / account "${c.category}"`);
    // a settlement needs its channel: take it from the payee when the channel cell is empty
    const channel = !c.category && /settlement$/i.test(kind?.name || '') ? find(channels, c.payee || '') : null;
    const site = c.site ? find(sites, c.site) : null;
    if (c.site && !site) errors.push(`unknown site "${c.site}"`);
    let into = amountOf(c.in), out = amountOf(c.out);
    const one = amountOf(c.amount);
    if (one && !into && !out) {
      const way = find(['In', 'Out'], c.way) || (one < 0 ? 'Out' : kind && kind.dir !== 'Either' ? kind.dir : null);
      if (!way) errors.push('direction In or Out not known');
      else if (way === 'In') into = one; else out = Math.abs(one);
    }
    if (Number.isNaN(into) || Number.isNaN(out) || Number.isNaN(one)) errors.push('amount is not a number');
    else if (into < 0 || out < 0) errors.push('amounts in the In and Out columns must not be negative');
    else if (into && out) errors.push('both In and Out filled');
    else if (!into && !out) { if (!one) errors.push('no amount'); }
    else if (kind && kind.dir !== 'Either' && kind.dir !== (into ? 'In' : 'Out')) errors.push(`${kind.name} is money ${kind.dir.toLowerCase()} only`);
    return { errors, row: { day, account: acc || null, type: kind?.name || null, category: category || channel || null, site: site || null, payee: c.payee || null,
      money_in: into || null, money_out: out || null, stmt_date: stmt, ref: c.ref || null, notes: c.notes || null } };
  });
}
// which waiting cash amounts (oldest first) make up a deposit: exact within the limit if possible
books.depositDays = (amounts, target, limit = 0) => {
  let run = 0;
  for (let i = 0; i < amounts.length; i++) { run += amounts[i]; if (Math.abs(run - target) <= limit + 0.005) return amounts.slice(0, i + 1).map((_, n) => n); }
  // otherwise the closest total not above the deposit, keeping the older entry when two combinations tie
  const sums = new Map([[0, []]]), top = Math.round((target + limit) * 100);
  amounts.forEach((v, i) => {
    for (const [total, used] of [...sums]) {
      const next = total + Math.round(v * 100);
      if (next <= top && !sums.has(next) && sums.size < 100000) sums.set(next, [...used, i]);
    }
  });
  const want = Math.round(target * 100);
  return [...sums].reduce((best, x) => Math.abs(x[0] - want) < Math.abs(best[0] - want) ? x : best)[1];
};
// The budget from the Plan settings, following the workbook: monthly base amounts, then the branch split, then the Expo rules.
books.listShares = (a, name) => {
  const out = {};
  for (const i of a.lists[name]?.items || []) {
    const to = String(i.branch).split('+').map(s => s.trim());
    for (const b of to) out[b] = n(out[b]) + n(i.amount) / to.length;
  }
  return out;
};
books.budget = a => {
  const [, , , expoName] = a.branches, sales = a.lines.filter(l => l.role === 'sales'), rows = [], made = new Map(), expoMonths = new Map();
  const listTotal = name => (a.lists[name]?.items || []).reduce((t, i) => t + n(i.amount), 0) / (a.lists[name]?.per === 'year' ? 12 : 1);
  const value = (l, i, gross) => {
    if (l.method === 'Monthly') return n(l.values[i]);
    if (l.method === 'Same every month') return n(l.values[0]);
    if (l.method === 'Annual') return n(l.annual) / 12;
    if (l.method === '% of sales') return n(l.rate) * gross;
    if (l.method === 'Cost list') return listTotal(l.name);
    if (l.method === 'Growth % m/m') return i ? n(made.get(l)) * (1 + n(l.rate)) : n(l.values[0]);
    return 0;
  };
  let positive = 0, inTenure = 0;
  a.months.forEach((month, i) => {
    const day = month + '-01', put = (line, amount) => rows.push({ day, line, amount: Math.round(amount * 100) / 100 });
    const by = Object.fromEntries(sales.map(l => { const v = value(l, i, 0); made.set(l, v); return [l.branch, v]; }));
    const gross = sales.reduce((t, l) => t + by[l.branch], 0), expoSales = n(by[expoName]);
    put('Sales', gross + a.lines.filter(l => l.role === 'other').reduce((t, l) => t + value(l, i, gross), 0));
    put('Commission', sales.reduce((t, l) => t + by[l.branch] * n(a.commission[l.branch]), 0));
    const end = new Date(Date.UTC(+a.expo.start.slice(0, 4), +a.expo.start.slice(5) - 1 + n(a.expo.tenure) - 1, 1)).toISOString().slice(0, 7);
    const byTenure = a.expo.mode === 'Fixed tenure', running = byTenure ? month >= a.expo.start && month <= end : expoSales > 0;
    if (expoSales > 0) positive++;
    if (month >= a.expo.start) inTenure++;
    for (const l of a.lines.filter(x => x.role === 'cost')) {
      const base = value(l, i, gross); made.set(l, base);
      const split = a.split[l.name] || { basis: 'sales', pct: {} }, list = split.basis === 'list' ? books.listShares(a, l.name) : null;
      const total = list ? Object.values(list).reduce((t, v) => t + v, 0) : 0;
      const share = b => split.basis === 'sales' ? (gross ? n(by[b]) / gross : 0) : list ? (total ? n(list[b]) / total : 0) : n(split.pct[b]);
      let amount = [...a.branches.filter(b => b !== expoName), a.headOffice].reduce((t, b) => t + base * share(b), 0);
      const rule = a.expo.rules[l.name];
      // as in the workbook, the Expo rules use Expo's own fixed share (the list's share for list splits), never its sales share
      const expoShare = list ? share(expoName) : n(split.pct[expoName]);
      if (!rule) amount += expoSales > 0 ? base * share(expoName) : 0;
      else {
        const has = v => v !== null && v !== '' && v !== undefined, months = Math.max(1, n(rule.months));
        if (rule.treatment === 'Monthly while running' && running) amount += has(rule.monthly) ? n(rule.monthly) : base * expoShare;
        if (rule.treatment === 'Allocate over tenure' && (byTenure ? running && inTenure <= months : expoSales > 0 && positive <= months)) {
          // the Expo permit is a fixed total of its own, other costs are the monthly share for each month
          const permit = l.name === 'Licenses & Permits' && a.lists[l.name] ? books.listShares(a, l.name)[expoName] : null;
          amount += (has(rule.total) ? n(rule.total) : permit ?? base * expoShare * months) / months;
        }
      }
      put(l.name, amount);
    }
    put('Capex', n(a.funding.capex[i]));
    put('Owner funding', n(a.funding.owner[i]));
    put('Loans (net in)', -n(a.funding.loanRepay[i]));
  });
  return rows;
};
// problems in the Plan settings, one plain sentence each
books.checkSettings = (a, channels = [], weights = []) => {
  const out = [], pct = (v, what) => { if (n(v) < 0 || n(v) > 1) out.push(`${what} must be between 0% and 100%.`); };
  channels.forEach(c => pct(c.rate, `${c.name} commission`));
  if (weights.length && (weights.some(w => n(w) < 0) || !weights.some(w => n(w) > 0))) out.push('Day weights cannot be negative or all zero.');
  if (!a) return out;
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(a.expo.start)) out.push('Expo start month must be written as yyyy-mm.');
  for (const [b, v] of Object.entries(a.commission)) pct(v, `${b} budget commission`);
  for (const l of a.lines) if ([l.annual, l.rate, ...(l.values || [])].some(v => n(v) < 0)) out.push(`Budget line ${l.name} has a negative figure.`);
  for (const [name, list] of Object.entries(a.lists)) if (list.items.some(i => n(i.amount) < 0)) out.push(`Cost list ${name} has a negative amount.`);
  for (const [name, s] of Object.entries(a.split)) {
    const total = Object.values(s.pct || {}).reduce((t, v) => t + n(v), 0);
    if (s.basis === 'fixed' && Math.abs(total - 1) > 0.001) out.push(`Split of ${name} totals ${(total * 100).toFixed(1)}%, not 100%.`);
  }
  return out;
};
// everything that is not linked or not valid; each item says where to fix it
books.health = ({ setup, suppliers, plan, budget }) => {
  const out = [], accounts = new Set((setup.categories || []).map(low)), names = (suppliers || []).map(s => String(s.name).trim().toLowerCase()).filter(Boolean);
  const add = (area, name, problem, row) => out.push({ area, name, problem, row });
  for (const s of suppliers || []) if (s.active !== false) {
    if (!s.category) add('Vendor', s.name, 'No account linked', s);
    else if (!accounts.has(low(s.category))) add('Vendor', s.name, `Account "${s.category}" is not in the chart`, s);
  }
  for (const p of plan || []) if (p.status === 'Scheduled' && p.kind !== 'in') {
    const what = `${p.day} · ${p.payee}`;
    if (p.category && !accounts.has(low(p.category))) add('Planned payment', what, `Account "${p.category}" is not in the chart`, p);
    else if (!p.category) add('Planned payment', what, 'No account', p);
    // a payee may carry a note after the vendor name, such as "Landlord - Nov 2026"
    const payee = String(p.payee || '').trim().toLowerCase();
    if (!names.some(v => payee === v || payee.startsWith(v + ' - '))) add('Planned payment', what, 'Payee is not a vendor', p);
  }
  const own = ['sales', 'commission', 'capex', 'owner funding', 'loans (net in)', 'rent & lease'];
  for (const line of new Set((budget || []).map(b => b.line))) if (!own.includes(low(line)) && !accounts.has(low(line))) add('Budget line', line, 'No account with this name, so actuals will not match it');
  for (const b of setup.branches || []) if (setup.assumptions && !(setup.inactive || []).includes(b) && !setup.assumptions.branches.includes(b)) add('Branch', b, 'Not part of the budget settings');
  for (const text of books.checkSettings(setup.assumptions, setup.channels, setup.weights)) add('Setting', '', text);
  return out;
};
// a copy of every Monthly figure, to prove later that nothing moved
books.snapshot = (data, plan, budget, today) => {
  const start = (data.setup.opening?.start || '2026-10-01').slice(0, 7);
  const months = [...new Set([...budget, ...plan].map(x => x.day.slice(0, 7)))].filter(m => m >= start).sort();
  const c = v => Math.round(n(v) * 100) / 100;
  return { today, days: Object.fromEntries(months.flatMap(m => books.monthly(data, plan, budget, m, today).days.map(d => [d.day, [c(d.forecast), d.actual === null ? null : c(d.actual), c(d.live)]]))) };
};
// month by month: how many days differ, and by how much the closing figures moved
books.compare = (was, now) => {
  const out = new Map();
  for (const day of [...new Set([...Object.keys(was.days), ...Object.keys(now.days)])].sort()) {
    const a = was.days[day] || [], b = now.days[day] || [];
    if (a.length && b.length && a.every((v, i) => v === b[i])) continue;
    const m = out.get(day.slice(0, 7)) || { month: day.slice(0, 7), days: 0 };
    m.days++; m.forecast = n(b[0]) - n(a[0]); m.live = n(b[2]) - n(a[2]); out.set(m.month, m);
  }
  return [...out.values()];
};
books.pasted = pasted;
books.allocate = allocate;
books.salesReport = salesReport;
books.splitBill = splitBill;
books.sameTxns = sameTxns;
books.talabatReport = talabatReport;
books.careemReport = careemReport;
books.noonReport = noonReport;
books.cardReport = cardReport;
books.terminalBranch = terminalBranch;
books.matchReport = matchReport;
books.deliverooReport = deliverooReport;
books.matchOrders = matchOrders;
books.splitSwipes = splitSwipes;
books.nearAmounts = nearAmounts;
books.groupLeftovers = groupLeftovers;
books.reviewMatches = reviewMatches;
books.matchName = matchName;
books.bankStatement = bankStatement;
books.matchStatement = matchStatement;
books.suggestEntry = suggestEntry;
books.vatPart = vatPart;
// VAT inside a Cash Desk bill (amounts include VAT): from its lines, else from its VAT rate; null when none was recorded
books.billVat = bill => {
  const lines = [...(bill.lines || []), ...(bill.account_lines || [])], c = v => Math.round(v * 100) / 100;
  if (lines.length && lines.every(l => l.vat != null)) return c(lines.reduce((a, l) => a + +l.vat, 0));
  const rate = +bill.vat_rate || 0;
  return rate ? c(+bill.amount * rate / (100 + rate)) : null;
};
root.books = books;
// DEWA Green Bill text. Values can come before or after their labels. Only this month's charges are billed,
// never "Total Due", which can include an earlier unpaid balance already entered.
books.dewaBill = text => {
  const t = String(text || '').replace(/\s+/g, ' ');
  if (!/Dubai Electricity (&|and) Water Authority/i.test(t) || !/Green Bill/i.test(t)) return null;
  const num = label => { const m = t.match(new RegExp(label + '[^0-9]{0,8}([0-9][0-9,]*\\.[0-9]{2})', 'i')); return m ? +m[1].replace(/,/g, '') : 0; };
  const near = (value, label) => (t.match(new RegExp('(' + value + ')\\s*' + label, 'i')) || t.match(new RegExp(label + '\\s*(' + value + ')(?![0-9])', 'i')) || [])[1] || '';
  const iso = d => d ? d.split('/').reverse().join('-') : '';
  const date = '\\d{2}/\\d{2}/\\d{4}', period = t.match(/Period:\s*(\d{2}\/\d{2}\/\d{4})\s*to\s*(\d{2}\/\d{2}\/\d{4})/i);
  const use = { Electricity: (t.match(/Electricity ([0-9,]+) Kilowatt/i) || [])[1], Water: (t.match(/Water ([0-9.]+) Cubic/i) || [])[1] };
  const lines = [['Electricity', 'Electricity', 5, 'kWh'], ['Water', 'Water', 5, 'm³'], ['Sewerage', 'Sewerage', 0], ['Housing', 'Housing', 0], ['Additional charges', 'Additional charges:', 0]].map(([kind, label, rate, unit]) => {
    const gross = num(label), net = Math.round(gross * 100 / (1 + rate / 100)) / 100;
    return { kind, gross, item: `DEWA · ${kind}`, unitPrice: net, vatRate: rate, description: [use[kind] && `${use[kind]} ${unit}`, period && `${period[1]} to ${period[2]}`].filter(Boolean).join(' · ') };
  }).filter(l => l.gross > 0);
  return { invoice: near('\\d{12}', 'Invoice:'), accountNumber: near('\\b\\d{10}\\b', 'Account Number'), vendorTrn: (t.match(/\b1000276202\d{5}\b/) || [''])[0],
    issueDate: iso(near(date, 'Issue Date:?')), dueDate: iso(near(date, 'Due before')), billPeriod: period ? `${period[1]} to ${period[2]}` : '',
    total: num('Current month total:'), vat: num('Current Month VAT:'), lines };
};
// Account for a DEWA line: what this line was coded to last time, then an account named for it,
// then the vendor's own category, then a general utilities account. Blank means the user must choose.
books.dewaAccount = (kind, accounts, history, category) => {
  const usable = (accounts || []).filter(a => a.active && a.account_type === 'expense');
  const past = [...(history || [])].reverse().find(l => l.item_label === `DEWA · ${kind}` && usable.some(a => a.id === l.account_id));
  if (past) return past.account_id;
  const named = { Electricity: /electric/i, Water: /^(?!.*(drinking|environment)).*\bwater\b/i, Sewerage: /sewer|drainage/i, Housing: /housing/i }[kind];
  const find = test => test && usable.find(a => test(a.name));
  return (find(named && (name => named.test(name))) || find(category && (name => name.toLowerCase() === String(category).toLowerCase())) || find(name => /\bdewa\b|utilit/i.test(name)))?.id || '';
};
if (typeof module !== 'undefined') module.exports = books;
})(typeof window === 'undefined' ? {} : window);
