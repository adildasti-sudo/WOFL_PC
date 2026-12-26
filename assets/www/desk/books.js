// Actuals accounting. books(data, date) = everything from the start up to that date; a month is the difference of two dates.
(root => {
const DAY = 864e5, n = v => +v || 0, low = v => String(v || '').trim().toLowerCase();
function books({ setup, sales, bank, bills, cheques, statements }, to) {
  const start = setup.opening?.start || '2026-10-01', prepaidOpening = n(setup.opening?.prepayments);
  const t = { revenue: 0, commission: 0, costs: {}, sites: {}, receipts: 0, funding: 0, tax: 0, paid: 0, capexPaid: 0, assets: 0, prepaid: 0, payables: 0, preStart: 0, transfers: 0 };
  const site = s => t.sites[s || 'Shared'] ||= { revenue: 0, commission: 0, costs: 0 };
  const cost = (cat, where, amount) => {
    if (!amount) return;
    if (/^capex/i.test(cat)) { t.assets += amount; return; }
    if (low(cat) === 'expo tor') { t.commission += amount; t.expoFees = n(t.expoFees) + amount; site(where).commission += amount; return; }
    cat ||= 'Petty Cash & Misc'; t.costs[cat] = n(t.costs[cat]) + amount; site(where).costs += amount;
  };
  const stmt = new Map((statements || []).map(s => [s.day + s.branch + s.channel, s]));
  const rate = Object.fromEntries(setup.channels.map(c => [c.name, n(c.rate)]));
  for (const s of sales) if (s.day <= to) for (const [channel, v] of Object.entries(s.amounts)) {
    const st = stmt.get(s.day + s.branch + channel), fee = st ? n(st.commission) + n(st.other) : v * n(rate[channel]);
    t.revenue += v; t.commission += fee; site(s.branch).revenue += v; site(s.branch).commission += fee;
  }
  const moves = bank.filter(b => b.day <= to);
  const invoices = new Map(bills.map(b => [b.invoice_no, b])), chq = new Map(cheques.filter(c => c.cheque_no).map(c => [c.cheque_no, c]));
  const linked = new Map();
  for (const b of moves) {
    const out = n(b.money_out), into = n(b.money_in), type = low(b.type);
    if (type === 'inter-account transfer') { t.transfers += into - out; continue; }
    if (into) {
      if (/settlement$|^cash deposit$/.test(type)) t.receipts += into;
      else if (type.startsWith('petty cash')) { cost(b.category === 'CASH' ? 'Petty Cash & Misc' : b.category, b.site, -into); t.paid -= into; }
      else t.funding += into;
      continue;
    }
    const target = (b.ref && invoices.get(b.ref)) || (b.ref && type === 'cheque cleared' && chq.get(b.ref));
    if (target) { linked.set(target, n(linked.get(target)) + out); continue; }
    if (low(b.category) === 'vat & taxes') { t.tax += out; continue; }
    const cat = type === 'cheque cleared' ? 'Rent & Lease' : b.category === 'CASH' ? 'Petty Cash & Misc' : b.category;
    if (/^capex/i.test(cat)) t.capexPaid += out; else t.paid += out;
    cost(cat, b.site, out);
  }
  const settle = (item, recognised) => {
    const paid = n(linked.get(item));
    t.paid += paid; t.prepaid += Math.max(0, paid - recognised); t.payables += Math.max(0, recognised - paid);
  };
  const supplierCategory = Object.fromEntries((setup.suppliers || []).map(s => [s.name, s.category]));
  for (const b of bills) {
    const r = b.day <= to ? n(b.amount) : 0;
    cost(supplierCategory[b.supplier], b.branch, r); settle(b, r);
  }
  for (const c of cheques) {
    const amount = n(c.amount), deposit = c.lease_type === 'Security Deposit' || (!c.lease_type && /deposit/i.test(c.notes || ''));
    let r = 0;
    if (!deposit && c.status !== 'Cancelled') {
      if (c.expense_from && c.expense_to >= c.expense_from) {
        // spread evenly by day over the service period; the part before the start belongs to opening balances
        const from = Date.parse(c.expense_from), days = (Date.parse(c.expense_to) - from) / DAY + 1;
        const upto = d => amount * Math.min(days, Math.max(0, (d - from) / DAY + 1)) / days;
        r = upto(Date.parse(to));
        const before = Math.min(r, upto(Date.parse(start) - DAY));
        t.preStart += before; cost(c.category || 'Rent & Lease', c.site, r - before);
      } else { r = (c.revised || c.day) <= to ? amount : 0; cost(c.category || 'Rent & Lease', c.site, r); }
    }
    settle(c, r);
  }
  const openingCash = setup.accounts.reduce((a, x) => a + n(x.opening), 0);
  t.costTotal = Object.values(t.costs).reduce((a, v) => a + v, 0);
  t.profit = t.revenue - t.commission - t.costTotal;
  t.cash = openingCash + moves.reduce((a, b) => a + n(b.money_in) - n(b.money_out), 0);
  t.receivables = t.revenue - t.commission - t.receipts + (t.expoFees || 0);
  t.prepayments = prepaidOpening + t.prepaid;
  t.vat = -t.tax;
  t.capital = openingCash + prepaidOpening - t.preStart + t.funding + t.transfers;
  t.totalAssets = t.cash + t.receivables + t.prepayments + t.assets;
  t.totalFunds = t.payables + t.vat + t.capital + t.profit;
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
    const cheques = due.reduce((a, c) => a + n(c.amount), 0), bills = current ? t.payables : 0;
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
root.books = books;
if (typeof module !== 'undefined') module.exports = books;
})(typeof window === 'undefined' ? {} : window);
