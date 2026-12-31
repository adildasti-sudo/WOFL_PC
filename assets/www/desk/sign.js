/* Sign documents. Everything happens on this device; signed files go straight to Google Drive, never the database. */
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

  // writing as a picture keeps any language readable in the PDF
  function words(text, font = '400 64px Museo, sans-serif') {
    const c = document.createElement('canvas'), g = c.getContext('2d');
    g.font = font; c.width = Math.ceil(g.measureText(text).width) + 24; c.height = 96;
    g.font = font; g.fillStyle = '#14213d'; g.textBaseline = 'middle'; g.fillText(text, 12, 50);
    return c.toDataURL('image/png');
  }
  const CSS = `.sg{font-family:Museo,sans-serif;font-weight:300}.sg h3,.sg b{font-weight:700;margin:0}.sg h3{font-size:15px}.sg [hidden]{display:none!important}
.sg-row{display:flex;flex-wrap:wrap;gap:8px;align-items:center}.sg-grow{flex:1 1 200px;min-width:0}.sg small{color:var(--soft);font-size:12px}
.sg-tabs{border-bottom:1px solid var(--line);margin-bottom:14px}.sg-tabs button,.sg-tabs button.on{color:var(--ink);background:none;border:0;border-bottom:3px solid transparent;border-radius:0}.sg-tabs button.on{border-bottom-color:#C9293B;font-weight:700}
.sg-box{background:var(--card);border:1px solid var(--line);border-radius:14px;padding:14px;margin-bottom:12px}
.sg-work{display:grid;grid-template-columns:260px minmax(0,1fr);gap:14px;align-items:start}.sg-side{position:sticky;top:62px;max-height:calc(100vh - 74px);overflow:auto}
.sg-ink{display:flex;gap:6px;align-items:center;margin-top:8px}.sg-ink .sg-use{flex:1;min-width:0;height:54px;display:flex;align-items:center;justify-content:center;gap:8px;cursor:grab}.sg-use img{max-width:100%;max-height:42px;background:#fff;border-radius:4px}
.sg-side input[type=text]{display:block;width:100%;box-sizing:border-box;margin-top:8px}.sg-box>.sg-row:not(:empty)+.sg-row:not(:empty){margin-top:8px}
.sg-chips{display:grid;grid-template-columns:1fr 1fr;gap:6px;margin-top:8px}
.sg-view{min-width:0}.sg-pages{background:var(--shade);border-radius:14px;padding:12px;overflow:auto}.sg-page{position:relative;margin:0 auto 14px;box-shadow:0 2px 10px #0003}
.sg-page canvas{display:block;width:100%;background:#fff}.sg-field{position:absolute;cursor:move;touch-action:none}.sg-field img{display:block;width:100%;pointer-events:none}
.sg-field.on{outline:2px solid #C9293B;background:#C9293B14}.sg-field.on i{position:absolute;right:-10px;bottom:-10px;width:20px;height:20px;border-radius:50%;background:#C9293B;cursor:nwse-resize}
.sg-drop{border:2px dashed var(--line);border-radius:14px;padding:56px 16px;text-align:center}.sg-drop p{margin:6px 0 14px}.sg-pad{width:100%;background:#fff;border:1px solid var(--line);border-radius:10px;touch-action:none}
.sg-doc{display:flex;flex-wrap:wrap;gap:8px;align-items:center;padding:12px 2px;border-bottom:1px solid var(--line)}.sg-doc:last-child{border:0}.sg-doc b{display:block;overflow-wrap:anywhere}
.sg-status{font-size:12px;font-weight:700;padding:3px 10px;border-radius:99px;background:var(--shade)}.sg-status.due{background:#C9293B;color:#fff}.sg-tabs button.due::after{content:'';display:inline-block;width:8px;height:8px;border-radius:50%;background:#C9293B;margin-left:6px}.sg select{min-height:40px;flex:1 1 200px}
.sg-shade{position:fixed;inset:0;background:#0007;z-index:50;display:flex;align-items:center;justify-content:center;padding:12px}.sg-modal{background:var(--card);border-radius:16px;padding:16px;width:min(760px,100%);max-height:92vh;overflow:auto}
@media(max-width:760px){.sg-work{grid-template-columns:minmax(0,1fr)}.sg-side{position:static;max-height:none}}`;
  const TOOLS = { 'Their signature': 0.24, 'Their date': 0.16, Signature: 0.24, Initials: 0.1, Stamp: 0.22, 'Date signed': 0.16, Name: 0.22, Text: 0.22, Tick: 0.035 };
  const OWN = ['Signature', 'Initials', 'Stamp'], SIGNED = / \(signed by ([^()]+)\)(?: \(\d+\))?(?=\.pdf$|$)/i;

  function build({ h, sb }) {
    let bytes = null, pdf = null, items = [], chosen = null, armed = null, zoom = 100, ticket = 0, me = 'device', files = [], who = 'All', signers = [], dirty = false;
    const ink = {};
    const msg = h('p', { className: 'msg', role: 'status' }), say = t => { msg.textContent = t; };
    const safe = job => async e => { try { await job(e); } catch (err) { if (err.name !== 'AbortError') say(err.message); } };
    const button = (text, onclick, className = '') => h('button', { type: 'button', textContent: text, onclick: safe(onclick), className });
    const box = (...kids) => h('div', { className: 'sg-box' }, ...kids);
    const pages = h('div', { className: 'sg-pages' }), mine = h('div', {}), chips = h('div', { className: 'sg-chips' }), selected = h('div', { className: 'sg-row' });
    const fileName = h('input', { type: 'text', className: 'sg-grow', ariaLabel: 'File name', placeholder: 'File name' });
    const person = h('input', { type: 'text', ariaLabel: 'Your name', placeholder: 'Your name', onchange: () => { remember(me + 'name', person.value.trim()); show(); } });
    const note = h('input', { type: 'text', ariaLabel: 'Text to place', placeholder: 'Text to place' });
    const myName = () => person.value.trim().replace(/[\\/:*?"<>|()]/g, '');

    function overlay(title, ...kids) {
      const close = () => shade.remove();
      const shade = h('div', { className: 'sg-shade', onclick: e => { if (e.target === shade) close(); } },
        h('div', { className: 'sg-modal', role: 'dialog', ariaLabel: title }, h('div', { className: 'sg-row' }, h('h3', { className: 'sg-grow' }, title), button('Close', close)), ...kids));
      root.append(shade); return close;
    }

    const select = item => {
      chosen = item;
      for (const x of items) x.el.classList.toggle('on', x === item);
      selected.replaceChildren(...(item ? [button('Copy', () => add(item, item.x + 0.03, item.y + 0.03)),
        button('Copy to all pages', () => { [...pages.children].forEach((p, i) => { if (i !== item.page) add({ ...item, page: i }, item.x, item.y); }); }), button('Remove', () => remove(item))] : []));
    };
    const remove = item => { item.el.remove(); items = items.filter(x => x !== item); select(null); };
    function add(from, x, y) {
      const item = { ...from, x: Math.min(0.97, Math.max(0, x)), y: Math.min(0.97, Math.max(0, y)) };
      const el = h('div', { className: 'sg-field', tabIndex: 0 }, h('img', { src: item.src, alt: item.kind }), h('i', {}));
      const draw = () => Object.assign(el.style, { left: item.x * 100 + '%', top: item.y * 100 + '%', width: item.w * 100 + '%' });
      el.onpointerdown = e => {
        e.preventDefault(); e.stopPropagation(); el.setPointerCapture(e.pointerId); el.focus(); select(item);
        const r = el.parentElement.getBoundingClientRect(), start = { ...item }, sizing = e.target.tagName === 'I';
        el.onpointermove = m => {
          const dx = (m.clientX - e.clientX) / r.width, dy = (m.clientY - e.clientY) / r.height;
          if (sizing) item.w = Math.min(0.9, Math.max(0.02, start.w + dx));
          else { item.x = Math.min(0.97, Math.max(0, start.x + dx)); item.y = Math.min(0.97, Math.max(0, start.y + dy)); }
          draw();
        };
        el.onpointerup = () => { el.onpointermove = null; };
      };
      el.onkeydown = e => {
        const move = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
        if (e.key === 'Delete' || e.key === 'Backspace') remove(item);
        else if (move) { e.preventDefault(); item.x += move[0] * 0.003; item.y += move[1] * 0.003; draw(); }
      };
      item.el = el; draw(); items.push(item); dirty = true; pages.children[item.page].append(el); select(item);
    }
    function source(kind) {
      if (kind.startsWith('Their')) return words(kind === 'Their date' ? 'Date: their signature' : 'Sign here');
      if (OWN.includes(kind)) return ink[kind];
      if (kind === 'Tick') return words('✓', '700 72px sans-serif');
      if (kind === 'Date signed') return words(new Date().toLocaleDateString('en-GB'));
      const text = (kind === 'Name' ? person : note).value.trim();
      if (!text) throw new Error(kind === 'Name' ? 'Type your name first.' : 'Type the text first.');
      return words(text);
    }
    function drop(kind, page, cx, cy) {
      const src = source(kind); if (!src) return;
      const r = pages.children[page].getBoundingClientRect();
      add({ kind, page, src, w: TOOLS[kind] }, (cx - r.left) / r.width - TOOLS[kind] / 2, (cy - r.top) / r.height - 0.02);
    }
    const arm = kind => { source(kind); if (!pdf) return say('Open a document first.'); armed = kind; say(`Now click the page where the ${kind.toLowerCase()} goes.`); };
    const draggable = (el, kind) => Object.assign(el, { draggable: true, ondragstart: e => e.dataTransfer.setData('text/sg', kind) });

    // draw, type or upload your own signature, initials or stamp
    function create(kind) {
      const canvas = h('canvas', { width: 600, height: 200, className: 'sg-pad', ariaLabel: `Draw your ${kind.toLowerCase()}` }), g = canvas.getContext('2d'), problem = h('small', { role: 'alert' });
      let drawn = false, close;
      const at = e => { const r = canvas.getBoundingClientRect(); return [(e.clientX - r.left) * 600 / r.width, (e.clientY - r.top) * 200 / r.height]; };
      canvas.onpointerdown = e => {
        canvas.setPointerCapture(e.pointerId); Object.assign(g, { lineWidth: 4, lineCap: 'round', lineJoin: 'round', strokeStyle: '#14213d' }); g.beginPath(); g.moveTo(...at(e));
        canvas.onpointermove = m => { g.lineTo(...at(m)); g.stroke(); drawn = true; };
        canvas.onpointerup = () => { canvas.onpointermove = null; };
      };
      const keep = src => { ink[kind] = src; remember(me + kind, src); close(); drawMine(); };
      const typed = h('input', { type: 'text', placeholder: 'Or type it', ariaLabel: 'Type it' });
      const file = h('input', { type: 'file', accept: 'image/png,image/jpeg', ariaLabel: 'Upload a picture', onchange: safe(async () => file.files[0] && keep(await asInk(file.files[0]))) });
      const stamp = kind === 'Stamp';
      close = overlay(`Your ${kind.toLowerCase()}`, ...(stamp ? [] : [h('p', {}, 'Draw it in the box.'), canvas, typed]), h('label', {}, 'Or upload a picture', file), problem,
        h('div', { className: 'sg-row' }, ...(stamp ? [] : [button('Save', () => {
          if (drawn) keep(canvas.toDataURL('image/png'));
          else if (typed.value.trim()) keep(words(typed.value.trim(), 'italic 64px "Segoe Script","Brush Script MT",cursive'));
          else problem.textContent = 'Draw, type or upload first.';
        }, 'main'), button('Clear', () => { g.clearRect(0, 0, 600, 200); drawn = false; })])));
    }
    function drawMine() {
      mine.replaceChildren(...OWN.map(kind => {
        if (!ink[kind]) return h('div', { className: 'sg-ink' }, button(`+ Add your ${kind.toLowerCase()}`, () => create(kind), 'sg-use'));
        const use = draggable(button('', () => arm(kind), 'sg-use'), kind);
        use.ariaLabel = `Place ${kind.toLowerCase()}`; use.append(h('img', { src: ink[kind], alt: kind }));
        return h('div', { className: 'sg-ink' }, use, button('Change', () => create(kind)));
      }));
    }
    chips.append(...Object.keys(TOOLS).filter(k => !OWN.includes(k)).map(k => draggable(button(k, () => arm(k)), k)));

    async function libraries() {
      await load(['../lib/pdf-lib.min.js', 'PDFLib']); await load(['../lib/pdf.classic.min.js', 'pdfjsLib']);
      pdfjsLib.GlobalWorkerOptions.workerSrc = '../lib/pdf.classic.worker.min.js';
    }
    async function render(doc, holder, each) {
      for (let n = 1; n <= doc.numPages; n++) {
        const page = await doc.getPage(n), port = page.getViewport({ scale: 1.6 });
        const canvas = h('canvas', { width: port.width, height: port.height }), wrap = h('div', { className: 'sg-page' }, canvas);
        each?.(wrap, n - 1); holder.append(wrap);
        await page.render({ canvasContext: canvas.getContext('2d'), viewport: port }).promise;
      }
    }
    const discard = () => !dirty || !items.length || confirm('Discard the fields on the current document?');
    function reset() { request = null; mode(); ticket++; pdf = bytes = null; items = []; dirty = false; signers = []; select(null); pages.replaceChildren(); start.hidden = false; work.hidden = true; say(''); }
    async function open(file) {
      if (!file || !discard()) return;
      reset(); const turn = ticket;
      say('Opening…'); await libraries();
      const data = await asPdf(file), doc = await pdfjsLib.getDocument({ data: data.slice() }).promise;
      if (turn !== ticket) return;
      start.hidden = true; work.hidden = false; tab(0);
      await render(doc, pages, (wrap, i) => {
        wrap.style.width = zoom + '%';
        wrap.onpointerdown = safe(e => { select(null); if (armed) { const kind = armed; armed = null; say(''); drop(kind, i, e.clientX, e.clientY); } });
        wrap.ondragover = e => e.preventDefault();
        wrap.ondrop = safe(e => { e.preventDefault(); const kind = e.dataTransfer.getData('text/sg'); if (kind) drop(kind, i, e.clientX, e.clientY); });
      });
      bytes = data; pdf = doc;
      signers = file.name.match(SIGNED)?.[1].split(' & ') || [];
      fileName.value = file.name.replace(/\.[^.]+$/, '').replace(SIGNED, '');
      say(`${doc.numPages} page(s). Choose your signature, then click the page.`);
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

    let request = null, requests = [], people = [];
    const hash = async blob => [...new Uint8Array(await crypto.subtle.digest('SHA-256', await blob.arrayBuffer()))].map(b => b.toString(16).padStart(2, '0')).join('');
    const rpc = async (name, args) => { const { data, error } = await sb.rpc(name, args); if (error) throw new Error(error.message); return data; };
    const safeName = t => (t.trim() || 'Document').replace(/[\\/:*?"<>|()]/g, '-').replace(/\.pdf$/i, '');
    const store = async (name, blob) => (await cloud('save=' + encodeURIComponent(`${new Date().toLocaleDateString('en-CA').slice(0, 7)}/${name}.pdf`), blob)).name;
    const emailOf = id => people.find(x => x.user_id === id)?.email || 'Cash Desk user';
    const theirs = item => item.kind.startsWith('Their');
    const to = h('select', { ariaLabel: 'Send to' });
    let busy = false;
    const once = job => async () => { if (busy) return; busy = true; try { await job(); } finally { busy = false; } };

    async function send() {
      if (!pdf) return say('Open a document first.');
      if (!to.value) return say('Choose who should sign.');
      if (!items.some(i => i.kind === 'Their signature')) return say('Place “Their signature” where they should sign.');
      say('Sending…');
      const fields = items.filter(theirs).map(({ kind, page, x, y, w }) => ({ kind, page, x, y, w }));
      const all = items; items = all.filter(i => !theirs(i));
      let blob; try { blob = await signed(); } finally { items = all; }
      const title = safeName(fileName.value), file = await store(`${title} - to sign ${Date.now()}`, blob);
      await rpc('cd_sign_send', { p_title: title, p_file: file, p_fields: fields, p_to: to.value, p_hash: await hash(blob) });
      reset(); await list(); tab(1); say(`Sent to ${emailOf(to.value)}. They will see it under Signed documents.`);
    }

    // last page of a completed document: who did what, when, and the fingerprint of each version
    async function certificate(blob, r, fingerprint) {
      const doc = await PDFLib.PDFDocument.load(await blob.arrayBuffer()), page = doc.addPage([595, 842]);
      const lines = ['Signing record', r.title, `Reference ${r.id}`, '',
        ...r.log.flatMap(e => [`${e.what} by ${e.by}`, `${new Date(e.at).toISOString()}  ${e.detail}`, '']),
        `Signed by ${emailOf(r.to_user)}`, new Date().toISOString(), `SHA-256 before this page ${fingerprint}`];
      let y = 790;
      for (const line of lines) {
        if (line) { const pic = await doc.embedPng(words(line, '400 40px sans-serif')); const k = Math.min(0.22, 520 / pic.width); page.drawImage(pic, { x: 36, y, width: pic.width * k, height: pic.height * k }); }
        y -= 22;
      }
      return new Blob([await doc.save()], { type: 'application/pdf' });
    }

    async function signRequest() {
      const open = items.filter(theirs);
      if (open.length || !items.some(i => i.kind === 'Signature')) return say('Add your signature first.');
      say('Signing…');
      const blob = await signed(), fingerprint = await hash(blob), r = request;
      const file = await store(`${r.title} - completed ${Date.now()}`, await certificate(blob, r, fingerprint));
      await rpc('cd_sign_act', { p_id: r.id, p_action: 'sign', p_file: file, p_detail: 'SHA-256 ' + fingerprint });
      reset(); await list(); tab(1); say('Signed and completed.');
    }

    const fileNamed = async name => { const f = files.find(x => x.name === name); if (!f) throw new Error('The file is not in Google Drive any more.'); return f; };
    async function openRequest(r) {
      const blob = await fetchFile(await fileNamed(r.file));
      // refuse a file that was swapped or edited after it was sent
      if (!r.log[0].detail.endsWith(await hash(blob))) throw new Error('This file changed after it was sent. Do not sign it; ask for a new request.');
      await open(new File([blob], r.title + '.pdf', { type: 'application/pdf' }));
      request = r; mode();
      for (const f of r.fields) {
        const kind = f.kind === 'Their date' ? 'Date signed' : 'Signature';
        if (ink.Signature || kind !== 'Signature') add({ kind, page: f.page, w: f.w, src: source(kind) }, f.x, f.y);
      }
      say(ink.Signature ? 'Check the document, move your signature if needed, then press Finish signing.' : 'Add your signature on the left, place it, then press Finish signing.');
    }

    const inbox = h('div', {});
    function showRequests() {
      const uid = me.slice(0, -1);
      inbox.replaceChildren(...requests.map(r => {
        const mine = r.to_user === uid, pending = r.status === 'pending';
        const status = !pending ? r.status[0].toUpperCase() + r.status.slice(1) : mine ? 'Needs your signature' : `Waiting for ${emailOf(r.to_user)}`;
        const act = action => once(async () => { await rpc('cd_sign_act', { p_id: r.id, p_action: action }); await list(); });
        return h('div', { className: 'sg-doc' }, h('div', { className: 'sg-grow' }, h('b', {}, r.title), h('small', {}, `From ${emailOf(r.created_by)}, ${new Date(r.created_at).toLocaleDateString('en-GB')}`)),
          h('span', { className: 'sg-status' + (pending && mine ? ' due' : '') }, status),
          button('History', () => { overlay(r.title, ...r.log.map(e => h('p', {}, `${new Date(e.at).toLocaleString('en-GB')}: ${e.what} by ${e.by}`))); }),
          button('View', async () => preview(await fileNamed(r.file))),
          ...(pending && mine ? [button('Sign', once(() => openRequest(r)), 'main'), button('Decline', act('decline'))] : []),
          ...(pending && r.created_by === uid ? [button('Cancel request', act('cancel'))] : []));
      }));
      tabs[1].classList.toggle('due', requests.some(r => r.status === 'pending' && r.to_user === uid));
    }
    async function loadRequests() {
      people = await rpc('cd_sign_people');
      const { data, error } = await sb.from('cd_sign').select('*').order('created_at', { ascending: false }).limit(100);
      if (error) throw new Error(error.message);
      requests = data;
      to.replaceChildren(new Option('Send to…', ''), ...people.filter(x => x.user_id + '-' !== me).map(x => new Option(x.email, x.user_id)));
      showRequests();
    }

    async function finish() {
      if (request) return signRequest();
      if (items.some(theirs)) return say('This has fields for someone else. Use “Send for signature”.');
      if (!pdf || !items.length) return say(pdf ? 'Add your signature or another field first.' : 'Open a document first.');
      if (!myName()) { person.focus(); return say('Type your name, so others can see who signed.'); }
      const base = (fileName.value.trim() || 'Document').replace(/[\\/:*?"<>|]/g, '-').replace(/\.pdf$/i, '');
      const name = `${base} (signed by ${[...new Set([...signers, myName()])].join(' & ')})`;
      say('Saving…');
      const blob = await signed(), month = new Date().toLocaleDateString('en-CA').slice(0, 7);
      try {
        const done = await cloud('save=' + encodeURIComponent(`${month}/${name}.pdf`), blob);
        reset(); await list(); tab(1); say(`Saved: ${done.name}`);
      } catch (err) {
        // never lose the signed work: keep a copy on this device
        download(blob, name + '.pdf'); say(`Not saved to Google Drive (${err.message}). A copy was saved on this device instead.`);
      }
    }

    async function cloud(query, body) {
      const { data, error } = await sb.functions.invoke('gdrive?' + query, body ? { body } : { method: 'GET' });
      if (error) throw new Error((await error.context?.json?.().catch(() => null))?.error || error.message);
      return data;
    }
    function download(blob, name) {
      const url = URL.createObjectURL(blob), a = h('a', { href: url, download: name });
      document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 60000);
    }
    const fetchFile = async f => new Blob([await cloud('get=' + encodeURIComponent(f.id))], { type: 'application/pdf' });
    async function preview(f) {
      say('Opening…'); await libraries();
      const doc = await pdfjsLib.getDocument({ data: new Uint8Array(await (await fetchFile(f)).arrayBuffer()) }).promise, holder = h('div', { className: 'sg-pages' });
      overlay(f.name, holder); say(''); await render(doc, holder);
    }

    const rows = h('div', {}), count = h('span', {});
    const search = h('input', { type: 'search', className: 'sg-grow', placeholder: 'Search documents', ariaLabel: 'Search documents', oninput: () => show() });
    const filters = ['All', 'Signed by me', 'Signed by others'].map(f => button(f, () => { who = f; show(); }));
    function show() {
      const me2 = myName().toLowerCase(), names = f => f.name.match(SIGNED)?.[1].split(' & ') || [], isMine = f => names(f).some(n => n.toLowerCase() === me2);
      filters.forEach(b => { b.className = b.textContent === who ? 'main' : ''; });
      const found = files.filter(f => !/ - to sign \d+/.test(f.name) && f.name.toLowerCase().includes(search.value.toLowerCase()) && (who === 'All' || (who === 'Signed by me' ? isMine(f) : names(f).length && !isMine(f))));
      rows.replaceChildren(...(found.length ? found.slice(0, 50).map(f => h('div', { className: 'sg-doc' },
        h('div', { className: 'sg-grow' }, h('b', {}, f.name.replace(SIGNED, '').replace(/( - completed \d+)?\.pdf$/i, '')),
          h('small', {}, `${/ - completed \d+/.test(f.name) ? 'Completed request, see its signing record' : names(f).length ? 'Signed by ' + names(f).join(' and ') : 'Signer not recorded'}, ${new Date(f.day).toLocaleDateString('en-GB')}`)),
        button('View', () => preview(f)), button('Add my signature', async () => open(new File([await fetchFile(f)], f.name, { type: 'application/pdf' }))),
        button('Download', async () => download(await fetchFile(f), f.name)))) : [h('p', {}, files.length ? 'No documents match.' : 'No signed documents yet.')]));
    }
    async function list() { ({ files } = await cloud('list=1')); count.textContent = ` (${files.length})`; show(); await loadRequests().catch(() => say('Signature requests need cashdesk-db/sign.sql to be run once.')); }

    const input = h('input', { type: 'file', accept: 'application/pdf,image/png,image/jpeg', hidden: true, onchange: safe(async () => { await open(input.files[0]); input.value = ''; }) });
    const start = h('div', { className: 'sg-drop', ondragover: e => e.preventDefault(), ondrop: safe(e => { e.preventDefault(); return open(e.dataTransfer.files[0]); }) },
      h('h3', {}, 'Sign a document'), h('p', {}, 'Drop a PDF or picture here, or choose one.'), button('Choose document', () => input.click(), 'main'), input);
    const zoomBy = step => { zoom = Math.min(160, Math.max(50, zoom + step)); for (const p of pages.children) p.style.width = zoom + '%'; };
    const finishButton = button('Sign and save', once(finish), 'main');
    const sendRow = h('div', { className: 'sg-row' }, to, button('Send for signature', once(send)));
    function mode() {
      finishButton.textContent = request ? 'Finish signing' : 'Sign and save'; sendRow.hidden = !!request; fileName.readOnly = !!request;
      for (const b of chips.children) if (b.textContent.startsWith('Their')) b.hidden = !!request;
    }
    const work = h('div', { className: 'sg-view', hidden: true }, box(h('div', { className: 'sg-row' }, fileName, button('−', () => zoomBy(-10)), button('+', () => zoomBy(10)),
      button('Close document', () => { if (discard()) reset(); }), finishButton), sendRow, selected), pages);
    const signView = h('div', { className: 'sg-work' }, h('aside', { className: 'sg-side' },
      box(h('h3', {}, 'Your signature'), h('small', {}, 'Private to your login on this device.'), mine), box(h('h3', {}, 'Other fields'), person, chips, note)), h('div', { className: 'sg-view' }, start, work));
    const docs = h('div', {}, box(h('h3', {}, 'Signature requests'), inbox), box(h('h3', {}, 'All saved files'), h('div', { className: 'sg-row' }, search, ...filters, button('Refresh', list)), rows));
    const tabs = [button('Sign', () => tab(0)), h('button', { type: 'button', onclick: () => tab(1) }, 'Signed documents', count)];
    function tab(n) { signView.hidden = n !== 0; docs.hidden = n !== 1; tabs.forEach((b, i) => b.classList.toggle('on', i === n)); }

    // each login has its own signature; the one saved before this change goes to whoever opens first
    safe(async () => {
      const user = (await sb.auth.getSession()).data.session?.user;
      me = (user?.id || 'device') + '-';
      for (const k of [...OWN, 'name']) {
        if (!remembered(me + k) && remembered(k)) remember(me + k, remembered(k));
        remember(k, null); ink[k] = remembered(me + k);
      }
      person.value = ink.name || (user?.email || '').split('@')[0];
      drawMine();
    })().then(list).catch(err => say(`Google Drive is not connected: ${err.message}`));
    drawMine(); tab(0);
    return h('div', { className: 'sg' }, h('style', { textContent: CSS }), h('div', { className: 'sg-row sg-tabs' }, ...tabs), msg, signView, docs);
  }

  return ui => [root ||= build(ui)];
})();
