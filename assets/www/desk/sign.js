/* Sign documents: put a stamp and signature on a PDF or picture. All of it happens on this device; nothing is uploaded or stored in the database. */
window.WoflSign = (() => {
  let root; // kept between redraws, so a half-signed document is not lost
  const KEY = 'wofl-sign-', load = src => window[src[1]] ? Promise.resolve() : new Promise((ok, no) => document.head.append(Object.assign(document.createElement('script'), { src: src[0], onload: ok, onerror: () => no(new Error('Could not load ' + src[0])) })));
  const remembered = k => { try { return localStorage.getItem(KEY + k); } catch { return null; } };
  const remember = (k, v) => { try { v ? localStorage.setItem(KEY + k, v) : localStorage.removeItem(KEY + k); } catch { /* kept for this visit only */ } };

  // a stamp or signature as a small PNG, with white paper made see-through
  async function asInk(file) {
    const img = await createImageBitmap(file), s = Math.min(1, 700 / Math.max(img.width, img.height));
    const c = Object.assign(document.createElement('canvas'), { width: Math.round(img.width * s), height: Math.round(img.height * s) }), g = c.getContext('2d');
    g.drawImage(img, 0, 0, c.width, c.height);
    const d = g.getImageData(0, 0, c.width, c.height), p = d.data;
    for (let i = 0; i < p.length; i += 4) { const low = Math.min(p[i], p[i + 1], p[i + 2]); if (low > 200) p[i + 3] = Math.min(p[i + 3], Math.max(0, (235 - low) * 7)); }
    g.putImageData(d, 0, 0);
    return c.toDataURL('image/png');
  }

  async function asPdf(file) {
    if (file.type === 'application/pdf' || /\.pdf$/i.test(file.name)) return new Uint8Array(await file.arrayBuffer());
    const img = await createImageBitmap(file), c = Object.assign(document.createElement('canvas'), { width: img.width, height: img.height });
    c.getContext('2d').drawImage(img, 0, 0);
    const doc = await PDFLib.PDFDocument.create(), pic = await doc.embedJpg(c.toDataURL('image/jpeg', 0.92));
    const w = img.width > img.height ? 842 : 595, hgt = w * img.height / img.width;
    doc.addPage([w, hgt]).drawImage(pic, { x: 0, y: 0, width: w, height: hgt });
    return doc.save();
  }

  function build({ h }) {
    let bytes = null, pdf = null, name = '', items = [], chosen = null, ticket = 0;
    const ink = { Stamp: remembered('Stamp'), Signature: remembered('Signature') };
    const msg = h('p', { className: 'msg', role: 'status' }), pages = h('div', {}), inkBox = h('div', { className: 'grid' });
    const say = text => { msg.textContent = text; };
    const safe = job => async e => { try { await job(e); } catch (err) { say(err.message); } };

    const size = h('input', { type: 'range', min: 5, max: 80, ariaLabel: 'Size of the selected stamp or signature', oninput: () => { if (chosen) { chosen.w = +size.value / 100; chosen.el.style.width = size.value + '%'; } } });
    const select = item => {
      chosen = item;
      for (const x of items) x.el.style.outline = x === item ? '2px dashed #c8102e' : 'none';
      tools.hidden = !item; if (item) size.value = item.w * 100;
    };
    const place = (kind, page, x = 0.55, y = 0.75, w = kind === 'Stamp' ? 0.22 : 0.25, src = ink[kind]) => {
      const item = { kind, page, x, y, w, src };
      const el = h('img', { src, alt: kind, draggable: false });
      el.style.cssText = `position:absolute;left:${x * 100}%;top:${y * 100}%;width:${w * 100}%;cursor:move;touch-action:none`;
      el.onpointerdown = e => {
        e.preventDefault(); el.setPointerCapture(e.pointerId); select(item);
        const box = el.parentElement.getBoundingClientRect(), sx = e.clientX, sy = e.clientY, ox = item.x, oy = item.y;
        el.onpointermove = m => {
          item.x = Math.min(0.97, Math.max(0, ox + (m.clientX - sx) / box.width)); item.y = Math.min(0.97, Math.max(0, oy + (m.clientY - sy) / box.height));
          el.style.left = item.x * 100 + '%'; el.style.top = item.y * 100 + '%';
        };
        el.onpointerup = () => { el.onpointermove = null; };
      };
      item.el = el; items.push(item); pages.children[page].lastChild.append(el); select(item);
    };
    const tools = h('div', { className: 'bar', hidden: true }, h('label', {}, 'Size', size),
      h('button', { type: 'button', onclick: () => { for (let i = 0; i < pages.children.length; i++) if (!items.some(x => x.page === i && x.src === chosen.src)) place(chosen.kind, i, chosen.x, chosen.y, chosen.w, chosen.src); } }, 'Copy to all pages'),
      h('button', { type: 'button', onclick: () => { chosen.el.remove(); items = items.filter(x => x !== chosen); select(null); } }, 'Remove'));

    const drawInk = () => inkBox.replaceChildren(...['Stamp', 'Signature'].map(kind => {
      const file = h('input', { type: 'file', accept: 'image/png,image/jpeg', onchange: safe(async () => { if (!file.files[0]) return; ink[kind] = await asInk(file.files[0]); remember(kind, ink[kind]); drawInk(); }) });
      const preview = h('img', { src: ink[kind] || '', alt: '', hidden: !ink[kind] });
      preview.style.cssText = 'max-height:70px;max-width:180px;background:#fff';
      // put it on the page that is on screen
      const add = () => {
        if (!pdf) return say('Choose a document first.');
        const list = [...pages.children], seen = list.findIndex(p => p.getBoundingClientRect().bottom > innerHeight / 2);
        place(kind, seen < 0 ? list.length - 1 : seen);
      };
      return h('div', { className: 'card' }, h('label', {}, `${kind} picture`, file), preview,
        ink[kind] ? h('div', { className: 'bar' }, h('button', { type: 'button', className: 'main', onclick: add }, `Add ${kind.toLowerCase()}`),
          h('button', { type: 'button', onclick: () => { ink[kind] = null; remember(kind, null); drawInk(); } }, 'Forget')) : '');
    }));

    const open = safe(async e => {
      const file = e.target.files[0]; if (!file) return;
      const mine = ++ticket;
      say('Opening…'); pdf = null; items = []; select(null); pages.replaceChildren();
      await load(['../lib/pdf-lib.min.js', 'PDFLib']); await load(['../lib/pdf.classic.min.js', 'pdfjsLib']);
      pdfjsLib.GlobalWorkerOptions.workerSrc = '../lib/pdf.classic.worker.min.js';
      const data = await asPdf(file), doc = await pdfjsLib.getDocument({ data: data.slice() }).promise;
      for (let n = 1; n <= doc.numPages; n++) {
        const page = await doc.getPage(n), view = page.getViewport({ scale: 1.5 });
        if (mine !== ticket) return;
        const canvas = h('canvas', { width: view.width, height: view.height });
        canvas.style.cssText = 'width:100%;display:block;background:#fff';
        const layer = h('div', {}); layer.style.cssText = 'position:absolute;inset:0;overflow:hidden';
        const wrap = h('div', {}, canvas, layer); wrap.style.cssText = 'position:relative;max-width:800px;margin:12px auto;box-shadow:0 0 6px #0004';
        pages.append(wrap);
        await page.render({ canvasContext: canvas.getContext('2d'), viewport: view }).promise;
      }
      bytes = data; pdf = doc; name = file.name.replace(/\.[^.]+$/, '') + '-signed.pdf';
      say(`${doc.numPages} page(s). Add a stamp or signature, then drag it into place.`);
    });

    async function signed() {
      const out = await PDFLib.PDFDocument.load(bytes).catch(() => { throw new Error('This PDF is password protected or locked and cannot be signed.'); });
      const pics = {};
      for (const item of items) {
        const view = (await pdf.getPage(item.page + 1)).getViewport({ scale: 1 });
        const pic = pics[item.src] ||= await out.embedPng(item.src);
        const width = item.w * view.width, height = width * pic.height / pic.width;
        const [x, y] = view.convertToPdfPoint(item.x * view.width, item.y * view.height + height);
        out.getPage(item.page).drawImage(pic, { x, y, width, height, rotate: PDFLib.degrees(view.rotation) });
      }
      return out.save();
    }

    const save = safe(async () => {
      if (!pdf) return say('Choose a document first.');
      if (!items.length) return say('Add a stamp or signature first.');
      let target = null;
      // on a computer the save window can point at the OneDrive folder; the phone app opens its own save window
      if (window.showSaveFilePicker && !window.Android) {
        try { target = await showSaveFilePicker({ suggestedName: name, types: [{ description: 'PDF', accept: { 'application/pdf': ['.pdf'] } }] }); }
        catch (e) { if (e.name === 'AbortError') return; throw e; }
      }
      say('Saving…');
      const blob = new Blob([await signed()], { type: 'application/pdf' });
      if (target) { const w = await target.createWritable(); await w.write(blob); await w.close(); say('Saved.'); }
      else {
        const url = URL.createObjectURL(blob), a = h('a', { href: url, download: name });
        document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 60000);
        say(window.Android ? 'Choose where to save it.' : 'Downloaded. Move it to your OneDrive folder to keep it there.');
      }
    });

    drawInk();
    return h('div', {}, h('div', { className: 'card' }, h('p', {}, 'The document stays on this device and is not stored in the database. To keep it in OneDrive, pick your OneDrive folder when saving.'),
      h('label', {}, 'Document (PDF, JPG or PNG)', h('input', { type: 'file', accept: 'application/pdf,image/png,image/jpeg', onchange: open })),
      h('p', {}, 'Your stamp and signature pictures are remembered in this browser. On a shared computer, press Forget when you finish.')),
      inkBox, h('div', { className: 'bar' }, h('button', { type: 'button', className: 'main', onclick: save }, 'Save signed PDF')), tools, msg, pages);
  }

  return ui => [root ||= build(ui)];
})();
