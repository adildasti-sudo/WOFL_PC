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
root.books = books;
if (typeof module !== 'undefined') module.exports = books;
})(typeof window === 'undefined' ? {} : window);
