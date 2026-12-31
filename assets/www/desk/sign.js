/* Sign documents. Everything happens on this device; signed files go to a folder the user picks (e.g. OneDrive), never the database. */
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

  // the chosen folder is remembered on this computer
  const store = (mode, job) => new Promise((ok, no) => {
    const open = indexedDB.open('wofl-sign', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('kv');
    open.onerror = () => no(open.error);
    open.onsuccess = () => { const r = job(open.result.transaction('kv', mode).objectStore('kv')); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); };
  });
  const allow = async dir => await dir.queryPermission({ mode: 'readwrite' }) === 'granted' || await dir.requestPermission({ mode: 'readwrite' }) === 'granted';
  // writing as a picture keeps any language readable in the PDF
  function words(text, font = '400 64px Museo, sans-serif') {
    const c = document.createElement('canvas'), g = c.getContext('2d');
    g.font = font; c.width = Math.ceil(g.measureText(text).width) + 24; c.height = 96;
    g.font = font; g.fillStyle = '#14213d'; g.textBaseline = 'middle'; g.fillText(text, 12, 50);
    return c.toDataURL('image/png');
  }
  const CSS = `.sg{font-family:Museo,sans-serif;font-weight:300}.sg h3,.sg b{font-family:Museo,sans-serif;font-weight:700;margin:0 0 8px}
.sg-top{display:flex;flex-wrap:wrap;gap:8px;align-items:center}.sg-top input[type=text]{flex:1 1 220px}
.sg-work{display:grid;grid-template-columns:230px minmax(0,1fr);gap:12px;align-items:start}.sg-side{position:sticky;top:62px;max-height:calc(100vh - 74px);overflow:auto}
.sg-tool{display:flex;gap:4px;margin-bottom:6px}.sg-tool button:first-child{flex:1;text-align:left;cursor:grab}
.sg-view{background:var(--shade);border-radius:14px;padding:12px;overflow:auto;min-height:60vh}.sg-page{position:relative;margin:0 auto 14px;box-shadow:0 2px 10px #0003}
.sg-page canvas{display:block;width:100%;background:#fff}.sg-field{position:absolute;cursor:move;touch-action:none}.sg-field img{display:block;width:100%;pointer-events:none}
.sg-field.on{outline:2px solid #C9293B;background:#C9293B14}.sg-field.on i{position:absolute;right:-9px;bottom:-9px;width:18px;height:18px;border-radius:50%;background:#C9293B;cursor:nwse-resize}
.sg-drop{border:2px dashed var(--line);border-radius:14px;padding:48px 16px;text-align:center}.sg-pad{width:100%;background:#fff;border:1px solid var(--line);border-radius:10px;touch-action:none}
@media(max-width:700px){.sg-work{grid-template-columns:minmax(0,1fr)}.sg-side{position:static;max-height:none}}`;
  const TOOLS = { Signature: 0.24, Initials: 0.1, Stamp: 0.22, 'Date signed': 0.16, Name: 0.22, Text: 0.22, Tick: 0.035 };

  function build({ h }) {
    let bytes = null, pdf = null, items = [], chosen = null, armed = null, zoom = 100, folder = null, ticket = 0;
    const canFolder = !!window.showDirectoryPicker && !window.Android;
    const ink = Object.fromEntries(['Signature', 'Initials', 'Stamp'].map(k => [k, remembered(k)]));
    const msg = h('p', { className: 'msg', role: 'status' }), say = t => { msg.textContent = t; };
    const safe = job => async e => { try { await job(e); } catch (err) { if (err.name !== 'AbortError') say(err.message); } };
    const button = (text, onclick, className = '') => h('button', { type: 'button', textContent: text, onclick: safe(onclick), className });
    const view = h('div', { className: 'sg-view' }), tools = h('div', {}), pad = h('div', {}), selected = h('div', {}), saved = h('div', {}), place_ = h('span', {});
    const fileName = h('input', { type: 'text', ariaLabel: 'File name', placeholder: 'File name' });
    const person = h('input', { type: 'text', ariaLabel: 'Your name', placeholder: 'Your name', value: remembered('name') || '', onchange: () => remember('name', person.value) });

    const select = item => {
      chosen = item;
      for (const x of items) x.el.classList.toggle('on', x === item);
      selected.replaceChildren(item ? h('div', { className: 'bar' }, button('Duplicate', () => add(item, item.x + 0.03, item.y + 0.03)),
        button('All pages', () => { [...view.children].forEach((p, i) => { if (i !== item.page) add({ ...item, page: i }, item.x, item.y); }); }),
        button('Delete', () => remove(item))) : '');
    };
    const remove = item => { item.el.remove(); items = items.filter(x => x !== item); select(null); };
    function add(from, x, y) {
      const item = { ...from, x: Math.min(0.97, Math.max(0, x)), y: Math.min(0.97, Math.max(0, y)) };
      const el = h('div', { className: 'sg-field', tabIndex: 0 }, h('img', { src: item.src, alt: item.kind }), h('i', {}));
      const draw = () => Object.assign(el.style, { left: item.x * 100 + '%', top: item.y * 100 + '%', width: item.w * 100 + '%' });
      el.onpointerdown = e => {
        e.preventDefault(); e.stopPropagation(); el.setPointerCapture(e.pointerId); el.focus(); select(item);
        const box = el.parentElement.getBoundingClientRect(), from = { ...item }, sizing = e.target.tagName === 'I';
        el.onpointermove = m => {
          const dx = (m.clientX - e.clientX) / box.width, dy = (m.clientY - e.clientY) / box.height;
          if (sizing) item.w = Math.min(0.9, Math.max(0.02, from.w + dx));
          else { item.x = Math.min(0.97, Math.max(0, from.x + dx)); item.y = Math.min(0.97, Math.max(0, from.y + dy)); }
          draw();
        };
        el.onpointerup = () => { el.onpointermove = null; };
      };
      el.onkeydown = e => {
        const move = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
        if (e.key === 'Delete' || e.key === 'Backspace') remove(item);
        else if (move) { e.preventDefault(); item.x += move[0] * 0.003; item.y += move[1] * 0.003; draw(); }
      };
      item.el = el; draw(); items.push(item); view.children[item.page].append(el); select(item);
    }
    function source(kind) {
      if (kind === 'Tick') return words('✓', '700 72px sans-serif');
      if (kind === 'Date signed') return words(new Date().toLocaleDateString('en-GB'));
      if (kind === 'Name') { if (!person.value.trim()) throw new Error('Type your name in the box first.'); return words(person.value.trim()); }
      if (kind === 'Text') { const t = prompt('Text to place on the document'); return t ? words(t) : null; }
      if (!ink[kind]) { create(kind); return null; }
      return ink[kind];
    }
    function drop(kind, page, cx, cy) {
      const src = source(kind); if (!src) return;
      const box = view.children[page].getBoundingClientRect();
      add({ kind, page, src, w: TOOLS[kind] }, (cx - box.left) / box.width - TOOLS[kind] / 2, (cy - box.top) / box.height - 0.02);
    }
    const arm = kind => { if (!pdf) return say('Open a document first.'); if (!source_needed(kind)) return create(kind); armed = kind; say(`Click on the page where the ${kind.toLowerCase()} should go.`); };
    const source_needed = kind => !(kind in ink) || ink[kind];

    // draw, type or upload a signature, initials or stamp
    function create(kind) {
      const canvas = h('canvas', { width: 600, height: 200, className: 'sg-pad', ariaLabel: `Draw your ${kind.toLowerCase()}` }), g = canvas.getContext('2d');
      let drawn = false;
      const at = e => { const r = canvas.getBoundingClientRect(); return [(e.clientX - r.left) * 600 / r.width, (e.clientY - r.top) * 200 / r.height]; };
      canvas.onpointerdown = e => {
        canvas.setPointerCapture(e.pointerId); Object.assign(g, { lineWidth: 4, lineCap: 'round', lineJoin: 'round', strokeStyle: '#14213d' }); g.beginPath(); g.moveTo(...at(e));
        canvas.onpointermove = m => { g.lineTo(...at(m)); g.stroke(); drawn = true; };
        canvas.onpointerup = () => { canvas.onpointermove = null; };
      };
      const keep = src => { ink[kind] = src; remember(kind, src); pad.replaceChildren(); drawTools(); arm(kind); };
      const typed = h('input', { type: 'text', placeholder: 'Or type it', ariaLabel: 'Type it', value: kind === 'Signature' ? person.value : '' });
      const file = h('input', { type: 'file', accept: 'image/png,image/jpeg', ariaLabel: 'Upload a picture', onchange: safe(async () => file.files[0] && keep(await asInk(file.files[0]))) });
      pad.replaceChildren(h('div', { className: 'card' }, h('h3', {}, `Create ${kind.toLowerCase()}`), kind === 'Stamp' ? '' : canvas, kind === 'Stamp' ? '' : typed, h('label', {}, 'Or upload a picture', file),
        h('div', { className: 'bar' }, kind === 'Stamp' ? '' : button('Use', () => {
          if (drawn) keep(canvas.toDataURL('image/png'));
          else if (typed.value.trim()) keep(words(typed.value.trim(), 'italic 64px "Segoe Script","Brush Script MT",cursive'));
          else say('Draw, type or upload first.');
        }, 'main'), button('Cancel', () => pad.replaceChildren()))));
      pad.scrollIntoView({ block: 'nearest' });
    }
    function drawTools() {
      tools.replaceChildren(...Object.keys(TOOLS).map(kind => {
        const b = button(kind, () => arm(kind));
        b.draggable = true; b.ondragstart = e => e.dataTransfer.setData('text/sg', kind);
        return h('div', { className: 'sg-tool' }, b, kind in ink ? button('✎', () => create(kind)) : '');
      }));
    }

    async function open(file) {
      if (!file) return;
      if (items.length && !confirm('Discard the fields on the current document?')) return;
      const mine = ++ticket;
      say('Opening…'); pdf = null; items = []; select(null); view.replaceChildren();
      await load(['../lib/pdf-lib.min.js', 'PDFLib']); await load(['../lib/pdf.classic.min.js', 'pdfjsLib']);
      pdfjsLib.GlobalWorkerOptions.workerSrc = '../lib/pdf.classic.worker.min.js';
      const data = await asPdf(file), doc = await pdfjsLib.getDocument({ data: data.slice() }).promise;
      for (let n = 1; n <= doc.numPages; n++) {
        const page = await doc.getPage(n), port = page.getViewport({ scale: 1.6 });
        if (mine !== ticket) return;
        const canvas = h('canvas', { width: port.width, height: port.height }), wrap = h('div', { className: 'sg-page' }, canvas), i = n - 1;
        wrap.style.width = zoom + '%';
        wrap.onpointerdown = safe(e => { select(null); if (armed) { const kind = armed; armed = null; say(''); drop(kind, i, e.clientX, e.clientY); } });
        wrap.ondragover = e => e.preventDefault();
        wrap.ondrop = safe(e => { e.preventDefault(); const kind = e.dataTransfer.getData('text/sg'); if (kind) drop(kind, i, e.clientX, e.clientY); });
        view.append(wrap);
        await page.render({ canvasContext: canvas.getContext('2d'), viewport: port }).promise;
      }
      bytes = data; pdf = doc; fileName.value = file.name.replace(/\.[^.]+$/, '') + ' - signed';
      say(`${doc.numPages} page(s). Drag a field onto the page, or click a field and then the page.`);
    }

    async function signed() {
      const out = await PDFLib.PDFDocument.load(bytes).catch(() => { throw new Error('This PDF is password protected or locked and cannot be signed.'); });
      const pics = {};
      for (const item of items) {
        const port = (await pdf.getPage(item.page + 1)).getViewport({ scale: 1 });
        const pic = pics[item.src] ||= await out.embedPng(item.src);
        const width = item.w * port.width, height = width * pic.height / pic.width;
        const [x, y] = port.convertToPdfPoint(item.x * port.width, item.y * port.height + height);
        out.getPage(item.page).drawImage(pic, { x, y, width, height, rotate: PDFLib.degrees(port.rotation) });
      }
      return new Blob([await out.save()], { type: 'application/pdf' });
    }

    async function finish() {
      if (!pdf || !items.length) return say(pdf ? 'Add at least one field first.' : 'Open a document first.');
      const base = (fileName.value.trim() || 'Signed document').replace(/[\\/:*?"<>|]/g, '-').replace(/\.pdf$/i, '');
      if (canFolder && !folder) await chooseFolder();
      if (folder && !await allow(folder)) return say('Allow access to the folder to save.');
      say('Saving…');
      const blob = await signed();
      if (folder) {
        const month = new Date().toLocaleDateString('en-CA').slice(0, 7), dir = await folder.getDirectoryHandle(month, { create: true });
        let name = base + '.pdf';
        for (let n = 2; await dir.getFileHandle(name).then(() => true, () => false); n++) name = `${base} (${n}).pdf`;
        const w = await (await dir.getFileHandle(name, { create: true })).createWritable(); await w.write(blob); await w.close();
        say(`Saved to ${folder.name} › ${month} › ${name}`); await list();
        return;
      }
      const file = new File([blob], base + '.pdf', { type: blob.type });
      if (!window.Android && navigator.canShare?.({ files: [file] })) { await navigator.share({ files: [file] }); return say('Shared.'); }
      const url = URL.createObjectURL(blob), a = h('a', { href: url, download: file.name });
      document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 60000);
      say(window.Android ? 'Choose OneDrive in the save window.' : 'Downloaded.');
    }

    async function chooseFolder() {
      folder = await showDirectoryPicker({ id: 'wofl-signed', mode: 'readwrite' });
      await store('readwrite', s => s.put(folder, 'folder'));
      showFolder(); await list();
    }
    // signed files, newest first, read straight from the folder
    async function list() {
      if (!folder || !await allow(folder)) return;
      const files = [];
      const walk = async (dir, depth) => { for await (const x of dir.values()) {
        if (x.kind === 'file' && /\.pdf$/i.test(x.name)) files.push(await x.getFile());
        else if (x.kind === 'directory' && depth && /^\d{4}-\d\d$/.test(x.name)) await walk(x, depth - 1);
      } };
      await walk(folder, 1);
      files.sort((a, b) => b.lastModified - a.lastModified);
      const rows = h('div', {}), search = h('input', { type: 'text', placeholder: 'Search documents', ariaLabel: 'Search documents', oninput: () => show() });
      const show = () => rows.replaceChildren(...files.filter(f => f.name.toLowerCase().includes(search.value.toLowerCase())).slice(0, 50).map(f =>
        h('div', { className: 'bar' }, button('Open', () => window.open(URL.createObjectURL(f))), h('span', {}, `${f.name} · ${new Date(f.lastModified).toLocaleDateString('en-GB')}`))));
      show();
      saved.replaceChildren(h('div', { className: 'card' }, h('h3', {}, `Signed documents (${files.length})`), search, rows));
    }
    const showFolder = () => place_.replaceChildren(...(canFolder ? [button(folder ? `Folder: ${folder.name}` : 'Choose OneDrive folder', chooseFolder), folder ? button('Show documents', list) : ''] : []));

    const input = h('input', { type: 'file', accept: 'application/pdf,image/png,image/jpeg', hidden: true, onchange: safe(() => open(input.files[0])) });
    const dropZone = h('div', { className: 'card sg-drop', ondragover: e => e.preventDefault(), ondrop: safe(e => { e.preventDefault(); return open(e.dataTransfer.files[0]); }) },
      h('b', {}, 'Drop a PDF or picture here '), button('Choose document', () => input.click(), 'main'), input);
    const zoomBy = step => { zoom = Math.min(160, Math.max(50, zoom + step)); for (const p of view.children) p.style.width = zoom + '%'; };
    if (canFolder) store('readonly', s => s.get('folder')).then(d => { folder = d || null; showFolder(); }).catch(() => {});
    showFolder(); drawTools();
    return h('div', { className: 'sg' }, h('style', { textContent: CSS }), dropZone,
      h('div', { className: 'card sg-top' }, fileName, button('−', () => zoomBy(-10)), button('+', () => zoomBy(10)), place_, button('Finish and save', finish, 'main')),
      msg, h('div', { className: 'sg-work' }, h('div', { className: 'card sg-side' }, h('h3', {}, 'Fields'), person, h('p', {}), tools, selected, pad), view), saved);
  }

  return ui => [root ||= build(ui)];
})();
