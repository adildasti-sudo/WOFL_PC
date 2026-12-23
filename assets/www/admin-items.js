/* Admin: approve UOMs and items; export item lines. */
(function(){
const sb=window.woflClient, main=document.getElementById('admView-approvals'); if(!sb||!main)return;
const box=document.createElement('section'); box.className='adm-card'; box.id='itemCard'; box.dataset.pane='items'; box.style.gridColumn='1 / -1'; main.append(box);
const esc=s=>String(s??'').replace(/[&<>"]/g,c=>'&#'+c.charCodeAt(0)+';');
async function load(){ const [u,i]=await Promise.all(['uoms','items'].map(t=>sb.from(t).select('*')));
 if(u.error||i.error){box.textContent='Items unavailable: run supabase/items.sql';return;}
 const uom=id=>(u.data.find(x=>x.id===id)||{}).name;
 const btn=(t,id,s,text,kind='secondary')=>`<button type="button" class="btn btn-${kind} btn-small" data-t="${t}" data-id="${id}" data-s="${s}">${text}</button>`;
 const decide=(t,id)=>`<div class="adm-inline adm-decide">${btn(t,id,'approved','Approve','primary')}${btn(t,id,'rejected','Reject','danger')}</div>`;
 const field=(label,ctl)=>`<div class="field"><label>${label}${ctl}</label></div>`;
 const num=(f,label,v)=>field(label,`<input data-f="${f}" type="number" step="any" value="${v}">`);
 const conv=x=>field('Base unit',`<select data-f="base_id"><option value="">This is a base unit</option>${u.data.filter(b=>b.status==='approved'&&!b.base_id&&b.id!==x.id).map(b=>`<option value="${b.id}"${b.id===x.base_id?' selected':''}>${esc(b.name)}</option>`).join('')}</select>`)+num('factor','Base units in 1',+(x.factor||1));
 const near=x=>{const n=window.woflSimilar(x.name,i.data.filter(y=>y.status==='approved'&&y.id!==x.id));return n.length?`<p class="adm-muted">Similar: ${esc(n.join(', '))}</p>`:'';};
 const typeSel=v=>field('Type',`<select data-f="item_type"><option value="goods">Goods</option><option value="service"${v==='service'?' selected':''}>Service</option></select>`);
 const co=await sb.from('company').select('categories').eq('id',1).maybeSingle();
 const cats=(co.data&&co.data.categories)||[];
 const catSel=x=>field('Category',`<select data-f="cat"><option value="">Choose category</option>${cats.map(c=>`<optgroup label="${esc(c.name)}">${(c.inactive&&x.category!==c.name?[]:c.subcategories||[]).map(s=>`<option value="${esc(c.name+'|||'+s)}"${x.category===c.name&&x.subcategory===s?' selected':''}>${esc(c.name+' › '+s)}</option>`).join('')}</optgroup>`).join('')}</select>`);
 const units=u.data.filter(x=>x.status==='approved').map(x=>`<div class="adm-row" data-row><strong>${esc(x.name)}</strong><div class="adm-fields">${conv(x)}</div>${btn('uoms',x.id,'approved','Save')}</div>`);
 const all=i.data.filter(x=>x.status==='approved').sort((a,b)=>a.name.localeCompare(b.name)).map(x=>`<div class="adm-row" data-row data-name="${esc(x.name.toLowerCase())}"><div class="adm-fields">${field('Name',`<input data-f="name" value="${esc(x.name)}">`)}${num('price','Price per pack',x.price)}${typeSel(x.item_type)}${catSel(x)}</div><div class="adm-inline adm-between"><label class="adm-check"><input type="checkbox" data-f="active"${x.active===false?'':' checked'}> Active</label>${btn('items',x.id,'approved','Save')}</div></div>`);
 const rows=u.data.filter(x=>x.status==='pending').map(x=>`<div class="adm-request" data-row><div class="adm-inline"><span class="adm-tag is-warn">New unit</span><strong>${esc(x.name)}</strong></div><div class="adm-fields">${conv(x)}</div>${decide('uoms',x.id)}</div>`)
 .concat(i.data.filter(x=>x.status==='pending').map(x=>`<div class="adm-request" data-row><div class="adm-inline"><span class="adm-tag is-warn">New ${x.item_type==='service'?'service':'item'}</span><strong>${esc(x.name)}</strong><span class="adm-muted">${esc(uom(x.uom_id))}</span></div>${near(x)}<div class="adm-fields">${catSel(x)}${num('pack_size','Packing size',x.pack_size)}${num('price','Price per pack',x.price)}</div>${decide('items',x.id)}</div>`));
 approved=i.data.filter(x=>x.status==='approved');
 const open=new Set([...box.querySelectorAll('details[open]')].map(d=>d.dataset.k));
 const fold=(k,title,body)=>`<details class="adm-fold" data-k="${k}"${open.has(k)?' open':''}><summary>${title}</summary>${body}</details>`;
 const add=`<div data-add><div class="adm-fields">${field('Name','<input data-f="name">')}${typeSel()}${field('UOM',`<select data-f="uom_id">${u.data.filter(x=>x.status==='approved').map(x=>`<option value="${x.id}">${esc(x.name)}</option>`).join('')}</select>`)}${num('pack_size','Packing size',1)}${num('price','Price per pack','')}${catSel({})}</div><button type="button" class="btn btn-primary btn-small" data-new>Add item</button></div>`;
 box.innerHTML='<h2>Item approvals</h2><p class="sub">New items and units requested by staff.</p>'+(rows.join('')||'<p class="adm-muted">Nothing waiting.</p>')+fold('add','Add an item',add)+(all.length?fold('items',`All items (${all.length})`,'<div class="field"><input type="search" data-search placeholder="Search items" aria-label="Search items"></div><p class="sub">Untick Active to stop an item being used.</p>'+all.join('')):'')+(units.length?fold('units',`Units of measure (${units.length})`,'<p class="sub">1 unit = the number entered × its base unit. Changes apply to new entries only.</p>'+units.join('')):'')+(cats.length?'':'<p class="adm-muted">No company categories found. Publish your categories first.</p>')+'<div class="item-actions"><button type="button" class="btn btn-secondary btn-small" data-x>Download item lines (Excel)</button><button type="button" class="btn btn-secondary btn-small" data-r>Refresh</button></div>'; }
let approved=[];
async function addItem(form){ const v=k=>form.querySelector(`[data-f="${k}"]`).value.trim(), [category,subcategory]=v('cat').split('|||');
 if(!v('name')||!v('uom_id')||!(+v('pack_size')>0)||v('price')===''||!subcategory)return alert('Fill in every field');
 const close=window.woflSimilar(v('name'),approved); if(close.length&&!confirm('Similar already exists: '+close.join(', ')+'. Add anyway?'))return;
 const {error}=await sb.from('items').insert({name:v('name'),item_type:v('item_type'),uom_id:v('uom_id'),pack_size:+v('pack_size'),price:+v('price'),category,subcategory,status:'approved'});
 if(error)return alert(error.message); load(); }
async function xl(){ const out=[]; for(let from=0;;from+=1000){ const {data,error}=await sb.from('transactions').select('txn_date,vendor,invoice_number,category,subcategory,recorded_by,line_items').is('deleted_at',null).order('txn_date').order('uid').range(from,from+999);
  if(error)return alert(error.message);
  data.forEach(t=>(t.line_items||[]).forEach(l=>out.push({Date:t.txn_date,Vendor:t.vendor,Invoice:t.invoice_number,Category:t.category,Subcategory:t.subcategory,Item:l.name,UOM:l.uom,Packing:l.packSize,Qty:l.qty,'Price excl. VAT':l.price,Total:l.total,'Recorded by':t.recorded_by})));
  if(data.length<1000)break; }
 const wb=XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb,XLSX.utils.json_to_sheet(out),'Item Lines'); XLSX.writeFile(wb,'item-lines.xlsx'); }
box.addEventListener('click',async e=>{ const b=e.target.closest('button'); if(!b)return;
 if('x' in b.dataset)return xl();
 if('new' in b.dataset)return addItem(b.closest('[data-add]'));
 if(b.dataset.t){ const patch={status:b.dataset.s}; b.closest('[data-row]').querySelectorAll('[data-f]').forEach(f=>{ const k=f.dataset.f; if(k==='cat'){const [c,s]=f.value.split('|||');patch.category=c||null;patch.subcategory=s||null;} else patch[k]=k==='active'?f.checked:k==='base_id'?f.value||null:['name','item_type','uom_id'].includes(k)?f.value.trim():+f.value; });
  if(b.dataset.s==='rejected'){patch.reason=prompt('Reason for rejecting');if(!patch.reason)return;}
  const {error}=await sb.from(b.dataset.t).update(patch).eq('id',b.dataset.id); if(error)alert(error.message); }
 load(); });
box.addEventListener('input',e=>{ if(!('search' in e.target.dataset))return; const q=e.target.value.trim().toLowerCase(); box.querySelectorAll('[data-name]').forEach(r=>{r.hidden=!r.dataset.name.includes(q);}); });
sb.auth.onAuthStateChange(()=>setTimeout(load,0));
})();
