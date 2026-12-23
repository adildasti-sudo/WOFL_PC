/* Admin: approve UOMs and items; export item lines. */
(function(){
const sb=window.woflClient, main=document.getElementById('admView-approvals'); if(!sb||!main)return;
const box=document.createElement('section'); box.className='adm-card'; box.id='itemCard'; box.style.gridColumn='1 / -1'; main.append(box);
const esc=s=>String(s??'').replace(/[&<>"]/g,c=>'&#'+c.charCodeAt(0)+';');
async function load(){ const [u,i]=await Promise.all(['uoms','items'].map(t=>sb.from(t).select('*')));
 if(u.error||i.error){box.textContent='Items unavailable: run supabase/items.sql';return;}
 const uom=id=>(u.data.find(x=>x.id===id)||{}).name;
 const btn=(t,id)=>`<button class="btn btn-primary btn-small" data-t="${t}" data-id="${id}" data-s="approved">Approve</button> <button class="btn btn-secondary btn-small" data-t="${t}" data-id="${id}" data-s="rejected">Reject</button>`;
 const conv=x=>`<div class="item-decide field field-inline"><select data-f="base_id" aria-label="Base unit"><option value="">Base unit</option>${u.data.filter(b=>b.status==='approved'&&!b.base_id&&b.id!==x.id).map(b=>`<option value="${b.id}"${b.id===x.base_id?' selected':''}>${esc(b.name)}</option>`).join('')}</select><input data-f="factor" aria-label="Base units in 1" type="number" step="any" min="0" value="${+(x.factor||1)}"></div>`;
 const num=(f,v)=>`<div class="field field-inline"><input data-f="${f}" aria-label="${f.replace('_',' ')}" type="number" step="any" value="${v}"></div>`;
 const near=x=>{const n=window.woflSimilar(x.name,i.data.filter(y=>y.status==='approved'&&y.id!==x.id));return n.length?`<p class="field-hint">Similar: ${esc(n.join(', '))}</p>`:'';};
 const typeSel=v=>`<div class="field field-inline"><select data-f="item_type" aria-label="Type"><option value="goods">Goods</option><option value="service"${v==='service'?' selected':''}>Service</option></select></div>`;
 const units=u.data.filter(x=>x.status==='approved').map(x=>`<tr><td>${esc(x.name)}</td><td>${conv(x)}</td><td><button class="btn btn-secondary btn-small" data-t="uoms" data-id="${x.id}" data-s="approved">Save</button></td></tr>`);
 const co=await sb.from('company').select('categories').eq('id',1).maybeSingle();
 const cats=(co.data&&co.data.categories)||[];
 const catSel=x=>`<div class="field field-inline"><select data-f="cat" aria-label="Category"><option value="">Choose category</option>${cats.map(c=>`<optgroup label="${esc(c.name)}">${(c.inactive&&x.category!==c.name?[]:c.subcategories||[]).map(s=>`<option value="${esc(c.name+'|||'+s)}"${x.category===c.name&&x.subcategory===s?' selected':''}>${esc(c.name+' › '+s)}</option>`).join('')}</optgroup>`).join('')}</select></div>`;
 const all=i.data.filter(x=>x.status==='approved').sort((a,b)=>a.name.localeCompare(b.name)).map(x=>`<tr><td><div class="field field-inline"><input data-f="name" aria-label="Name" value="${esc(x.name)}"></div>${num('price',x.price)}${typeSel(x.item_type)}</td><td>${catSel(x)}</td><td><input type="checkbox" data-f="active" aria-label="Active"${x.active===false?'':' checked'}></td><td><button class="btn btn-secondary btn-small" data-t="items" data-id="${x.id}" data-s="approved">Save</button></td></tr>`);
 const rows=u.data.filter(x=>x.status==='pending').map(x=>`<tr><td>UOM</td><td>${esc(x.name)}</td><td>${conv(x)}</td><td></td><td></td><td><div class="item-decide">${btn('uoms',x.id)}</div></td></tr>`)
 .concat(i.data.filter(x=>x.status==='pending').map(x=>`<tr><td>${x.item_type==='service'?'Service':'Item'}</td><td>${esc(x.name)}${near(x)}</td><td>${esc(uom(x.uom_id))}${catSel(x)}</td><td>${num('pack_size',x.pack_size)}</td><td>${num('price',x.price)}</td><td><div class="item-decide">${btn('items',x.id)}</div></td></tr>`));
 const table=(heads,body)=>`<div class="adm-table-wrap"><table class="adm-table"><thead><tr>${heads.map(h=>`<th>${h}</th>`).join('')}</tr></thead><tbody>${body}</tbody></table></div>`;
 const q=await sb.from('change_requests').select('new_row').eq('status','pending');
 const pend=(q.data||[]).map(r=>r.new_row).filter(r=>r&&r.line_items).flatMap(r=>r.line_items.map(l=>`<tr>${[r.txn_date,r.vendor,l.name,l.packSize+' '+l.uom,l.qty,l.price,l.total,l.priceRise?`▲ ${l.priceRise}% (last ${l.lastPrice})`:''].map(v=>`<td>${esc(v)}</td>`).join('')}</tr>`));
 approved=i.data.filter(x=>x.status==='approved');
 const add='<h2>Add item</h2><div data-add><div class="field"><label>Name<input data-f="name"></label></div>'+typeSel()+'<div class="field"><label>UOM<select data-f="uom_id">'+u.data.filter(x=>x.status==='approved').map(x=>`<option value="${x.id}">${esc(x.name)}</option>`).join('')+'</select></label></div><div class="field"><label>Packing size'+num('pack_size',1)+'</label></div><div class="field"><label>Price per pack'+num('price','')+'</label></div>'+catSel({})+'<button type="button" class="btn btn-primary btn-small" data-new>Add item</button></div>';
 box.innerHTML=add+'<h2>Item approvals</h2><p class="sub">New items and UOMs requested by staff.</p>'+(rows.length?table(['Type','Name','UOM / conversion','Packing','Price','Decision'],rows.join('')):'<p class="sub">Nothing waiting.</p>')+(pend.length?'<h2>Items on entries awaiting approval</h2>'+table(['Date','Vendor','Item','Packing','Qty','Price','Total','Price check'],pend.join('')):'')+(units.length?'<h2>Units of measure</h2><p class="sub">1 unit = the number entered × its base unit. Changes apply to new entries only.</p>'+table(['UOM','Conversion',''],units.join('')):'')+(all.length?'<h2>Items</h2><p class="sub">Set each item’s category. Untick to make it inactive.</p>'+table(['Item','Category','Active',''],all.join('')):'')+(cats.length?'':'<p class="sub">No company categories found. Publish your categories first.</p>')+'<div class="item-actions"><button class="btn btn-secondary btn-small" data-x>Download item lines (Excel)</button><button class="btn btn-secondary btn-small" data-r>Refresh</button></div>'; }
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
 if(b.dataset.t){ const patch={status:b.dataset.s}; b.closest('tr').querySelectorAll('[data-f]').forEach(f=>{ const k=f.dataset.f; if(k==='cat'){const [c,s]=f.value.split('|||');patch.category=c||null;patch.subcategory=s||null;} else patch[k]=k==='active'?f.checked:k==='base_id'?f.value||null:['name','item_type','uom_id'].includes(k)?f.value.trim():+f.value; });
  if(b.dataset.s==='rejected'){patch.reason=prompt('Reason for rejecting');if(!patch.reason)return;}
  const {error}=await sb.from(b.dataset.t).update(patch).eq('id',b.dataset.id); if(error)alert(error.message); }
 load(); });
sb.auth.onAuthStateChange(()=>setTimeout(load,0));
})();
