/* One export for every report: Excel, PDF or JPEG.
   report = { title, name, head, rows, total?, print?: { head, rows } } — numbers stay numbers.
   counts = column indexes holding whole numbers. */
(() => {
  const money = (v) => (typeof v === 'number' ? v.toLocaleString('en', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : String(v ?? ''));
  const bytes = (dataUrl) => Uint8Array.from(atob(dataUrl.split(',')[1]), (c) => c.charCodeAt(0));
  const save = (data, type, filename) => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([data], { type }));
    a.download = filename;
    a.click();
  };

  function excel(r) {
    const sheet = XLSX.utils.aoa_to_sheet([r.head, ...r.rows, ...(r.total ? [r.total] : [])]);
    Object.entries(sheet).forEach(([at, cell]) => { if (cell && cell.t === 'n') cell.z = (r.counts || []).includes(XLSX.utils.decode_cell(at).c) ? '0' : '#,##0.00'; });
    sheet['!cols'] = r.head.map((h, i) => ({ wch: Math.min(48, Math.max(12, ...[h, ...r.rows.map((row) => row[i])].map((v) => money(v).length + 2))) }));
    const book = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(book, sheet, 'Report');
    save(XLSX.write(book, { bookType: 'xlsx', type: 'array' }), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', `${r.name}.xlsx`);
  }

  // A4 landscape pages with wrapped cells, so nothing is cut off.
  function pages(r) {
    const { head, rows } = r.print || r;
    const all = [...rows, ...(r.total && !r.print ? [r.total] : [])];
    const numeric = head.map((_, i) => all.some((row) => typeof row[i] === 'number') && all.every((row) => typeof row[i] === 'number' || !row[i]));
    const weights = head.map((_, i) => (numeric[i] ? 1 : i ? 1.3 : 2));
    const unit = 1634 / weights.reduce((a, b) => a + b, 0);
    const out = [];
    let ctx, y;
    const font = (bold) => { ctx.font = `${bold ? '700 ' : ''}21px Arial`; };
    const wrap = (text, width) => {
      const lines = [''];
      text.split(/\s+/).forEach((word) => {
        const at = lines.length - 1, joined = lines[at] ? `${lines[at]} ${word}` : word;
        if (ctx.measureText(joined).width <= width) { lines[at] = joined; return; }
        if (lines[at]) lines.push('');
        [...word].forEach((ch) => { if (ctx.measureText(lines[lines.length - 1] + ch).width > width) lines.push(''); lines[lines.length - 1] += ch; });
      });
      return lines;
    };
    const draw = (row, bold) => {
      font(bold);
      const cells = row.map((v, i) => wrap((r.counts || []).includes(i) && !r.print ? String(v ?? '') : money(v), weights[i] * unit - 16));
      const height = Math.max(...cells.map((c) => c.length)) * 27 + 16;
      if (y + height > 1180) return false;
      ctx.fillStyle = '#291C22';
      let x = 60;
      cells.forEach((lines, i) => {
        const width = weights[i] * unit;
        ctx.textAlign = numeric[i] ? 'right' : 'left';
        lines.forEach((text, n) => ctx.fillText(text, numeric[i] ? x + width - 8 : x + 8, y + 27 * (n + 1)));
        x += width;
      });
      y += height;
      ctx.fillStyle = '#e5dcd8'; ctx.fillRect(60, y, 1634, 1);
      return true;
    };
    const newPage = () => {
      const canvas = Object.assign(document.createElement('canvas'), { width: 1754, height: 1240 });
      ctx = canvas.getContext('2d');
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, 1754, 1240);
      ctx.fillStyle = '#C9293B'; font(true); ctx.textAlign = 'left'; ctx.fillText(`WOFL · ${r.title}`, 60, 60);
      y = 80; out.push(canvas); draw(head, true);
    };
    newPage();
    all.forEach((row, i) => {
      const bold = !!r.total && !r.print && i === all.length - 1;
      if (!draw(row, bold)) { newPage(); draw(row, bold); }
    });
    return out;
  }

  function pdf(r) {
    const images = pages(r), parts = [], offsets = [], text = new TextEncoder();
    let length = 0;
    const push = (d) => { const b = typeof d === 'string' ? text.encode(d) : d; parts.push(b); length += b.length; };
    const object = (id, body, stream) => {
      offsets[id] = length; push(`${id} 0 obj\n${body}\n`);
      if (stream) { push('stream\n'); push(stream); push('\nendstream\n'); }
      push('endobj\n');
    };
    push('%PDF-1.4\n');
    object(1, '<< /Type /Catalog /Pages 2 0 R >>');
    object(2, `<< /Type /Pages /Count ${images.length} /Kids [${images.map((_, i) => `${3 + i * 3} 0 R`).join(' ')}] >>`);
    images.forEach((canvas, i) => {
      const id = 3 + i * 3, jpg = bytes(canvas.toDataURL('image/jpeg', 0.92)), place = 'q 842 0 0 595 0 0 cm /I Do Q';
      object(id, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 842 595] /Resources << /XObject << /I ${id + 1} 0 R >> >> /Contents ${id + 2} 0 R >>`);
      object(id + 1, `<< /Type /XObject /Subtype /Image /Width 1754 /Height 1240 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpg.length} >>`, jpg);
      object(id + 2, `<< /Length ${place.length} >>`, place);
    });
    const start = length, size = offsets.length;
    push(`xref\n0 ${size}\n0000000000 65535 f \n${offsets.slice(1).map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${size} /Root 1 0 R >>\nstartxref\n${start}\n%%EOF`);
    save(new Blob(parts), 'application/pdf', `${r.name}.pdf`);
  }

  function jpeg(r) {
    const images = pages(r);
    // Phones cannot draw very tall images.
    if (images.length > 12) { alert('This report is too long for one picture. Please use PDF or Excel.'); return; }
    const canvas = Object.assign(document.createElement('canvas'), { width: 1754, height: 1240 * images.length });
    images.forEach((page, i) => canvas.getContext('2d').drawImage(page, 0, 1240 * i));
    save(bytes(canvas.toDataURL('image/jpeg', 0.92)), 'image/jpeg', `${r.name}.jpg`);
  }

  window.woflExportButtons = (parent, getReport, disabled) => {
    const row = document.createElement('div');
    row.className = 'export-row';
    [['Excel', excel], ['PDF', pdf], ['JPEG', jpeg]].forEach(([label, run]) => {
      const button = Object.assign(document.createElement('button'), { type: 'button', textContent: label, className: 'btn btn-secondary', disabled: !!disabled });
      button.setAttribute('aria-label', `Download as ${label}`);
      button.onclick = async () => {
        button.disabled = true;
        try { run(await getReport()); } catch (error) { alert(`Could not create the file: ${error.message || error}`); }
        button.disabled = false;
      };
      row.append(button);
    });
    parent.append(row);
    return row;
  };
})();
