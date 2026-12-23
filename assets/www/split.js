/* Category shares of an expense: one per category and subcategory on its item lines.
   VAT is shared in proportion to line value, so the shares always add up to the entry. */
(function () {
  const cents = (n) => Math.round(Number(n || 0) * 100);
  window.woflSplit = (t) => {
    const whole = { category: t.category || 'Other', subcategory: t.subcategory || '', amount: Number(t.amount || 0), vat: Number(t.vatAmount ?? t.vat_amount ?? 0) };
    const lines = t.lineItems || t.line_items || [];
    const groups = new Map();
    let value = 0;
    lines.forEach((l) => {
      const category = l.category || whole.category, subcategory = l.category ? l.subcategory || '' : whole.subcategory;
      const key = `${category}|${subcategory}`, total = Number(l.total ?? l.qty * l.price) || 0;
      if (!groups.has(key)) groups.set(key, { category, subcategory, value: 0 });
      groups.get(key).value += total;
      value += total;
    });
    if (!(value > 0)) return [whole];
    const out = [...groups.values()].sort((a, b) => b.value - a.value);
    let amountLeft = cents(whole.amount), vatLeft = cents(whole.vat);
    return out.map((g, i) => {
      const last = i === out.length - 1;
      const amount = last ? amountLeft : Math.round(cents(whole.amount) * g.value / value);
      const vat = last ? vatLeft : Math.round(cents(whole.vat) * g.value / value);
      amountLeft -= amount; vatLeft -= vat;
      return { category: g.category, subcategory: g.subcategory, amount: amount / 100, vat: vat / 100 };
    });
  };
  window.woflMixed = (t) => new Set(window.woflSplit(t).map((s) => s.category)).size > 1;
  window.woflSplitText = (t) => window.woflSplit(t).map((s) => `${[s.category, s.subcategory].filter(Boolean).join(' / ')} ${s.amount.toFixed(2)}`).join(' · ');
})();
