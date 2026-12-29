/* Payslip totals and the A4 PDF, shared by the admin panel and the staff app. */
(() => {
  const money = (n) => Number(n || 0).toLocaleString('en', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const month = (p) => new Date(`${p}T00:00:00`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
  const days = (p) => new Date(+p.slice(0, 4), +p.slice(5, 7), 0).getDate();
  const add = (list) => list.reduce((n, x) => n + Math.round((+x.amount || 0) * 100), 0);
  function totals(s) {
    const gross = add(s.earnings), lop = Math.round(add(s.earnings.filter((l) => !['Leave salary', 'Air ticket'].includes(l.label))) * (+s.lop_days || 0) / days(s.period));
    const cut = lop + add(s.deductions);
    return { gross: gross / 100, lop: lop / 100, cut: cut / 100, net: (gross - cut) / 100 };
  }
  const ONES = 'Zero One Two Three Four Five Six Seven Eight Nine Ten Eleven Twelve Thirteen Fourteen Fifteen Sixteen Seventeen Eighteen Nineteen'.split(' ');
  const TENS = 'x x Twenty Thirty Forty Fifty Sixty Seventy Eighty Ninety'.split(' ');
  function say(n) {
    if (n < 20) return ONES[n];
    if (n < 100) return TENS[Math.floor(n / 10)] + (n % 10 ? `-${ONES[n % 10]}` : '');
    for (const [size, name] of [[1e9, 'billion'], [1e6, 'million'], [1000, 'thousand'], [100, 'hundred']]) {
      if (n >= size) return `${say(Math.floor(n / size))} ${name}${n % size ? ` ${say(n % size)}` : ''}`;
    }
  }
  const words = (v) => {
    const c = Math.round(v * 100), w = `${say(Math.floor(c / 100))}${c % 100 ? ` and ${say(c % 100)} fils` : ''}`.toLowerCase();
    return `AED ${w[0].toUpperCase()}${w.slice(1)} only`;
  };

  // Museo 300, 500 and 700 from ./fonts (licensed files); Arial is used if they are missing.
  let museo;
  const fonts = () => museo || (museo = Promise.all([300, 500, 700].map(async (w) => {
    const face = new FontFace('Museo', `url(./fonts/Museo-${w}.otf)`, { weight: String(w) });
    document.fonts.add(await face.load());
  })).catch(() => { museo = null; }));

  async function draw(s) {
    await fonts();
    const c = Object.assign(document.createElement('canvas'), { width: 1240, height: 1754 }), g = c.getContext('2d'), t = totals(s);
    const RED = '#C9293B', INK = '#291C22', SOFT = '#69545C', LINE = '#EADFDB', CREAM = '#FFF6F0';
    const box = (x, y, w, h, color, r = 0) => { g.fillStyle = color; g.beginPath(); g.roundRect ? g.roundRect(x, y, w, h, r) : g.rect(x, y, w, h); g.fill(); };
    // Text shrinks to fit its space, so long names are never cut off.
    const text = (v, x, y, size = 22, color = INK, weight = 300, align = 'left', max = 1080) => {
      do g.font = `${weight} ${size}px Museo, Arial`; while (g.measureText(v).width > max && --size > 10);
      g.fillStyle = color; g.textAlign = align; g.fillText(v, x, y);
    };
    box(0, 0, 1240, 1754, '#fff'); box(0, 0, 1240, 14, RED);
    let mark = null;
    try { mark = new Image(); mark.src = window.WOFL_EXPORT_LOGO_DATA_URL; await mark.decode(); } catch (_) { mark = null; }
    if (mark) g.drawImage(mark, 80, 64, 170, 170 * mark.height / mark.width);
    text('WOFL BAKERY AND RESTAURANT LLC', 1160, 92, 28, INK, 700, 'right', 820);
    text('WOFL HEAD OFFICE, FIRST FLOOR FF-121DHM,', 1160, 128, 20, SOFT, 300, 'right', 820);
    text('DUBAI HILLS MALL, DUBAI', 1160, 156, 20, SOFT, 300, 'right', 820);
    text(`Payslip for ${month(s.period)}`, 1160, 212, 36, RED, 700, 'right');
    box(80, 240, 1080, 2, LINE);

    [['Employee name', s.employee_name], ['Employee ID', s.employee_code], ['Designation', s.designation || '-'], ['Pay date', new Date(`${s.pay_date}T00:00:00`).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })]]
      .forEach(([k, v], i) => { text(k, 80, 305 + i * 56, 21, SOFT, 500); text(v, 300, 305 + i * 56, 23, INK, 700, 'left', 370); });
    box(720, 272, 440, 232, INK, 24);
    text('Net pay', 752, 320, 22, '#D7C6CC', 500);
    text(`AED ${money(t.net)}`, 752, 388, 52, '#FFF7F2', 700, 'left', 376);
    box(752, 418, 376, 1, '#69545C');
    text(`Paid days  ${days(s.period) - s.lop_days}`, 752, 468, 22, '#FFF7F2');
    text(`LOP days  ${+s.lop_days}`, 1128, 468, 22, '#FFF7F2', 300, 'right');

    const cuts = [...s.deductions, ...(t.lop ? [{ label: `Loss of pay (${+s.lop_days} days)`, amount: t.lop }] : [])];
    const rows = Math.max(4, s.earnings.length, cuts.length), step = Math.min(52, 520 / rows);
    const column = (x, title, list, sumName, sum) => {
      box(x, 560, 525, 58, CREAM, 12); text(title, x + 20, 598, 23, RED, 700); text('AED', x + 505, 598, 20, SOFT, 300, 'right');
      list.forEach((l, i) => { const y = 660 + i * step; text(l.label, x + 20, y, 21, INK, 300, 'left', 330); text(money(l.amount), x + 505, y, 21, INK, 300, 'right'); box(x, y + 15, 525, 1, LINE); });
      const end = 650 + rows * step;
      box(x, end, 525, 62, CREAM, 12); text(sumName, x + 20, end + 40, 22, INK, 700); text(money(sum), x + 505, end + 40, 24, INK, 700, 'right');
      return end + 62;
    };
    column(80, 'Earnings', s.earnings, 'Gross earnings', t.gross);
    let y = column(635, 'Deductions', cuts, 'Total deductions', t.cut) + 36;
    box(80, y, 1080, 130, '#FFE7E8', 18); box(80, y, 10, 130, RED);
    text('Total net payable', 120, y + 52, 27, INK, 700);
    text(words(t.net), 120, y + 96, 20, SOFT, 300, 'left', 700);
    text(`AED ${money(t.net)}`, 1130, y + 82, 44, RED, 700, 'right', 300);
    if (s.note) text(`Note: ${s.note}`, 80, y + 182, 21, SOFT);

    [['Employee', s.employee_name, 80], ['Company representative', '', 660]].forEach(([role, name, x]) => {
      text(role, x, 1480, 22, INK, 700);
      [['Name', name, 1535], ['Signature', '', 1590], ['Date', '', 1645]].forEach(([k, v, at]) => {
        text(k, x, at, 19, SOFT); box(x + 110, at + 6, 390, 1, '#BCAAB0'); if (v) text(v, x + 120, at, 20, INK, 300, 'left', 370);
      });
    });
    text(`Reference PS-${s.period.slice(0, 7).replace('-', '')}-${s.employee_code}`, 620, 1718, 17, SOFT, 300, 'center');
    return c;
  }

  async function blob(s) {
    const jpg = Uint8Array.from(atob((await draw(s)).toDataURL('image/jpeg', 0.94).split(',')[1]), (ch) => ch.charCodeAt(0));
    const enc = new TextEncoder(), parts = [], at = [];
    let size = 0;
    const push = (d) => { const b = typeof d === 'string' ? enc.encode(d) : d; parts.push(b); size += b.length; };
    const object = (body, stream) => { at.push(size); push(`${at.length} 0 obj\n${body}\n`); if (stream) { push('stream\n'); push(stream); push('\nendstream\n'); } push('endobj\n'); };
    const place = 'q 595 0 0 842 0 0 cm /I Do Q';
    push('%PDF-1.4\n');
    object('<< /Type /Catalog /Pages 2 0 R >>');
    object('<< /Type /Pages /Count 1 /Kids [3 0 R] >>');
    object('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /XObject << /I 4 0 R >> >> /Contents 5 0 R >>');
    object(`<< /Type /XObject /Subtype /Image /Width 1240 /Height 1754 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpg.length} >>`, jpg);
    object(`<< /Length ${place.length} >>`, place);
    const start = size;
    push(`xref\n0 6\n0000000000 65535 f \n${at.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${start}\n%%EOF`);
    return new Blob(parts, { type: 'application/pdf' });
  }
  const filename = (s) => `Payslip-${s.employee_name}-${s.period.slice(0, 7)}.pdf`.replace(/[\\/:*?"<>|\s]+/g, '-');
  async function download(s) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(await blob(s)); a.download = filename(s); a.click();
  }
  async function share(s) {
    const file = new File([await blob(s)], filename(s), { type: 'application/pdf' });
    if (navigator.canShare && navigator.canShare({ files: [file] })) await navigator.share({ files: [file] }).catch(() => {});
    else await download(s);
  }
  window.WoflPayslip = { money, month, days, totals, words, blob, download, share };
})();
