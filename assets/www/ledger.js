/* Cash statement: opening balance, In (Dr), Out (Cr) and running balance for the chosen period. */
(() => {
  window.woflLedger = () => {
    const range = getReportRange();
    const before = range.from ? state.transactions.filter((t) => t.date < range.from) : [];
    const opening = computeTotals(before).balance;
    let balance = opening, totalIn = 0, totalOut = 0;
    const rows = filterByRange(state.transactions, range).slice()
      .sort((a, b) => `${a.date}${a.createdAt || ''}`.localeCompare(`${b.date}${b.createdAt || ''}`))
      .map((t) => {
        // Uses the same approval rules as Cash in hand, so the closing balance agrees with it.
        const counted = balanceTransactions([t])[0];
        const moneyIn = counted && counted.type === 'received' ? Number(counted.amount) : 0;
        const moneyOut = counted && counted.type !== 'received' ? Number(counted.amount) : 0;
        totalIn += moneyIn; totalOut += moneyOut; balance = Math.round((balance + moneyIn - moneyOut) * 100) / 100;
        return { t, moneyIn, moneyOut, balance };
      });
    return { opening, closing: balance, totalIn, totalOut, rows };
  };

  // Statement pages added to the PDF and JPEG exports.
  window.woflStatementPages = () => {
    const s = woflLedger(), size = 36, pages = [];
    for (let at = 0; at === 0 || at < s.rows.length; at += size) {
      const c = Object.assign(document.createElement('canvas'), { width: 1440, height: 2036 });
      const x = c.getContext('2d');
      x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height);
      const write = (text, left, y, bold, right) => {
        x.fillStyle = '#291C22'; x.font = `${bold ? '700 ' : ''}24px Arial`; x.textAlign = right ? 'right' : 'left';
        x.fillText(text, left, y);
      };
      const row = (y, date, details, moneyIn, moneyOut, balance, bold) => {
        write(date, 60, y, bold);
        x.font = '24px Arial';
        let name = details;
        while (x.measureText(name).width > 420) name = `${name.slice(0, -2)}…`;
        write(name, 250, y, bold);
        [[moneyIn, 900], [moneyOut, 1130], [balance, 1380]].forEach(([v, left]) => write(v, left, y, bold, true));
        x.fillStyle = '#e5dcd8'; x.fillRect(60, y + 14, 1320, 1);
      };
      const n = (v) => (v ? formatMoney(v).replace('AED ', '') : '');
      write(`Cash statement (AED) · ${rangeLabel(getReportRange())}`, 60, 80, true);
      row(150, 'Date', 'Details', 'In (Dr)', 'Out (Cr)', 'Balance', true);
      let y = 200;
      if (!at) { row(y, '', 'Opening balance', '', '', formatMoney(s.opening).replace('AED ', '')); y += 46; }
      s.rows.slice(at, at + size).forEach((r) => { row(y, formatDate(r.t.date), entryTitle(r.t), n(r.moneyIn), n(r.moneyOut), formatMoney(r.balance).replace('AED ', '')); y += 46; });
      if (at + size >= s.rows.length) row(y, '', 'Totals and closing balance', n(s.totalIn), n(s.totalOut), formatMoney(s.closing).replace('AED ', ''), true);
      pages.push(c);
    }
    return pages;
  };
})();
