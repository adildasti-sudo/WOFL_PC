/* Item lines on expenses; staff request UOMs and items, admin approves. */
(function(){
const KEY='wofl-items', $=id=>document.getElementById(id);
let cat=JSON.parse(localStorage.getItem(KEY)||'{"items":[],"uoms":[]}'), lines=[];
const esc=s=>String(s).replace(/[&<>"]/g,c=>'&#'+c.charCodeAt(0)+';');
const label=i=>i.name+', '+Number(i.pack_size)+' '+((cat.uoms.find(u=>u.id===i.uom_id)||{}).name||'');
const unit=id=>cat.uoms.find(u=>u.id===id)||{};
function convert(l){ const i=cat.items.find(x=>x.id===l.itemId); if(!i||!(l.qty>0))return null;
 const u=unit(i.uom_id), factor=+(u.factor||1); return {factor,baseUom:unit(u.base_id||u.id).name,baseQty:Math.round(l.qty*i.pack_size*factor*1e6)/1e6}; }
const equals=l=>{const c=convert(l);return c?`Equals ${c.baseQty.toLocaleString('en',{maximumFractionDigits:6})} ${esc(c.baseUom)}`:'';};
const sb=()=>window.woflClient&&window.woflClient();
// Staff entries go to the admin for review, so only they can carry an item that does not exist yet.
const canType=()=>Cloud.enabled&&!Cloud.getStatus().isAdmin;
function missingRow(l,n){ const opt=(v,t,cur)=>`<option value="${v}"${v===cur?' selected':''}>${esc(t)}</option>`;
 return `<div class="item-line" data-n="${n}"><p class="field-hint"><b>New item</b>: the admin reviews it with this entry.</p>${fld('Item name',`<input data-k="name" value="${esc(l.name||'')}">`)}<div class="item-pair">${fld('Type',`<select data-k="itemType">${opt('goods','Goods',l.itemType)}${opt('service','Service',l.itemType)}</select>`)}${fld('UOM','<select data-k="uomId">'+opt('','Select UOM')+cat.uoms.map(u=>opt(u.id,u.name,l.uomId)).join('')+'</select>')}</div>${fld('Packing size',`<input data-k="packSize" type="number" inputmode="decimal" step="any" min="0" value="${esc(l.packSize||'')}">`)}<div class="item-pair">${fld('Quantity (packs)',`<input data-k="qty" type="number" inputmode="decimal" step="any" min="0" value="${esc(l.qty||'')}">`)}${fld('Price per pack, excl. VAT',`<input data-k="price" type="number" inputmode="decimal" step="0.01" min="0" value="${esc(l.price??'')}">`)}</div><p class="field-hint item-base"></p><button type="button" class="linkbtn" data-del="${n}">Remove item</button></div>`; }
async function pull(){ try{ const [u,i]=await Promise.all(['uoms','items'].map(t=>sb().from(t).select('*').eq('status','approved').order('name')));
 if(u.error||i.error)return; const [p,r]=await Promise.all([sb().rpc('last_vendor_prices'),sb().from('wofl_rules').select('*').maybeSingle()]);
 cat={uoms:u.data,items:i.data,prices:p.data||cat.prices||[],pct:+(r.data&&r.data.price_jump_pct)||cat.pct||10}; localStorage.setItem(KEY,JSON.stringify(cat)); draw(); }catch(e){} }
const fld=(label,ctl)=>`<div class="field"><label>${label}${ctl}</label></div>`;
const btn=(attr,text,kind='secondary')=>`<button type="button" class="btn btn-${kind} btn-small" ${attr}>${text}</button>`;
const allowed=i=>{const m=window.woflMine?window.woflMine():[];return !m.length||m.includes(i.category);};
const named=id=>{const i=cat.items.find(x=>x.id===id);return !i?'':i.item_type==='service'?i.name:label(i);};
// Recently used items come first, then by name.
function hits(q){ const recent=[...state.transactions].sort((a,b)=>String(b.createdAt||b.date).localeCompare(String(a.createdAt||a.date))).flatMap(t=>(t.lineItems||[]).map(l=>l.itemId));
 const rank=i=>{const n=recent.indexOf(i.id);return n<0?1e9:n;}, words=q.toLowerCase().split(/\s+/).filter(Boolean);
 return cat.items.filter(i=>i.active!==false&&allowed(i)&&words.every(w=>i.name.toLowerCase().includes(w))).sort((a,b)=>rank(a)-rank(b)||a.name.localeCompare(b.name)).slice(0,8); }
function suggest(input){ input.closest('[data-n]').querySelector('.item-hits').innerHTML=hits(input.value).map(i=>btn(`data-pick="${i.id}"`,esc(named(i.id)))).join('')||(canType()?btn('data-missing','Add as a new item on this entry'):'<p class="field-hint">No match. Use Request new item.</p>'); }
function pick(n,id){ const i=cat.items.find(x=>x.id===id), l=lines[n]; Object.assign(l,{itemId:id,price:lastPrice(i)??+i.price,typed:false}); if(i.item_type==='service'&&!l.qty)l.qty=1; draw(); fill(); }
document.addEventListener('focusin',e=>{ if('find' in e.target.dataset&&!lines[e.target.closest('[data-n]').dataset.n].itemId)suggest(e.target); });
document.addEventListener('input',e=>{ if(!('find' in e.target.dataset))return; delete lines[e.target.closest('[data-n]').dataset.n].itemId; suggest(e.target); });
document.addEventListener('keydown',e=>{ if(e.key!=='Enter'||!('find' in e.target.dataset))return; e.preventDefault();
 const first=hits(e.target.value)[0]; if(first)pick(e.target.closest('[data-n]').dataset.n,first.id); });
function vatButton(){ if($('vat5'))return; $('txnVat').closest('.field').insertAdjacentHTML('beforeend','<button type="button" class="btn btn-secondary btn-small" id="vat5">Add 5% VAT</button>'); }
// With items, prices exclude VAT; without items, the amount already includes it.
document.addEventListener('click',e=>{ if(e.target.id!=='vat5')return;
 const net=lines.reduce((n,l)=>n+Math.round((l.qty||0)*(l.price||0)*100)/100,0), total=+$('txnAmount').value||0;
 $('txnVat').value=(net>0?net*0.05:total*5/105).toFixed(2); if(lines.length)fill(); });
const vendor=()=>state.vendors.find(v=>v.id===$('txnVendor').value);
// Price per pack at which this vendor last sold the item, from approved entries.
function lastPrice(i){ const p=(cat.prices||[]).find(x=>x.item_id===i.id&&x.vendor_id===$('txnVendor').value); return p?Math.round(p.unit_price*i.pack_size*(unit(i.uom_id).factor||1)*100)/100:null; }
function rise(l){ const i=cat.items.find(x=>x.id===l.itemId), last=i&&i.item_type!=='service'?lastPrice(i):null;
 return last>0&&l.price>last*(1+(cat.pct||10)/100)?`<br><b>Price is ${Math.round((l.price/last-1)*100)}% above the last ${last.toFixed(2)}</b>`:''; }
function vatState(){ const off=!!(vendor()&&vendor().notVat); $('txnVat').disabled=off; if($('vat5'))$('vat5').hidden=off; return off; }
document.addEventListener('change',e=>{ if(e.target.id!=='txnVendor')return; if(vatState())$('txnVat').value='';
 for(const l of lines){ const i=cat.items.find(x=>x.id===l.itemId); if(i&&!l.typed)l.price=lastPrice(i)??+i.price; }
 if($('itemLines').childElementCount){draw();fill();} });
function draw(){ const box=$('itemLines'); if(!box)return;
 const open=box.querySelector('details')?.open;
 box.className='item-box';
 box.innerHTML='<div class="item-head"><h4 class="form-card-title">Items</h4>'+btn('data-add','+ Add item')+'</div>'+lines.map((l,n)=>l.newItem?missingRow(l,n):`<div class="item-line" data-n="${n}">${fld('Item',`<input data-find type="search" autocomplete="off" placeholder="Type to search" value="${esc(named(l.itemId))}">`)}<div class="item-hits"></div><div class="item-pair">${fld('Quantity (packs)',`<input data-k="qty" type="number" inputmode="decimal" step="any" min="0" value="${esc(l.qty||'')}">`)}${fld('Price per pack, excl. VAT',`<input data-k="price" type="number" inputmode="decimal" step="0.01" min="0" value="${esc(l.price??'')}">`)}</div><p class="field-hint item-base">${equals(l)}${rise(l)}</p><button type="button" class="linkbtn" data-del="${n}">Remove item</button></div>`).join('')+
 '<p class="field-hint">'+(lines.length?'Item totals plus VAT must equal the amount.':'Add what was bought and the amount adds up for you.')+'</p>'+
 `<details class="item-more"${open?' open':''}><summary>Missing an item or unit?</summary><div class="item-actions">`+(canType()?btn('data-typed','Type a missing item'):'')+btn('data-new="items"','Request new item')+btn('data-new="uoms"','Request new UOM')+'</div><div id="itemReq"></div></details>'; }
function fill(){ const picked=lines.map(l=>({l,i:cat.items.find(x=>x.id===l.itemId)||(l.newItem?{}:null)})).filter(x=>x.i);
 const top=picked.filter(x=>x.i.category).sort((a,b)=>(b.l.qty||0)*(b.l.price||0)-(a.l.qty||0)*(a.l.price||0))[0];
 if(top){ populateCategorySelect(top.i.category); populateSubcategories(top.i.category,top.i.subcategory); }
 ['txnCategory','txnSubcategory'].forEach(id=>$(id).disabled=!!top);
 const sum=picked.reduce((n,x)=>n+Math.round((x.l.qty||0)*(x.l.price||0)*100)/100,0);
 if(sum>0)$('txnAmount').value=(sum+(+$('txnVat').value||0)).toFixed(2); }
document.addEventListener('input',e=>{ if(e.target.id==='txnVat'&&lines.length)fill(); });
document.addEventListener('keydown',e=>{ if(e.target.id==='txnNotes'&&e.key==='Enter'&&!e.shiftKey){e.preventDefault();$('txnForm').requestSubmit();} });
document.addEventListener('input',e=>{ if(e.target.id==='rqType'&&e.target.value==='service')$('rqPack').value=1;
 if(e.target.id!=='rqName')return; const near=window.woflSimilar(e.target.value,[...cat.items,...cat.uoms]); $('rqNear').textContent=near.length?'Similar: '+near.join(', '):''; });
function reqForm(t){ $('itemReq').innerHTML=fld(t==='uoms'?'UOM (for example kg)':'Item name','<input id="rqName">')+(t==='uoms'?fld('Base unit','<select id="rqBase"><option value="">This is a base unit</option>'+cat.uoms.filter(u=>!u.base_id).map(u=>`<option value="${u.id}">${esc(u.name)}</option>`).join('')+'</select>')+fld('How many base units are in 1 of this unit?','<input id="rqFactor" type="number" inputmode="decimal" step="any" min="0" placeholder="For g with base kg: 0.001">'):'')+'<p class="field-hint" id="rqNear"></p>'+(t==='items'?fld('Type','<select id="rqType"><option value="goods">Goods</option><option value="service">Service (job, visa, trip)</option></select>')+fld('UOM','<select id="rqUom"><option value="">Select UOM</option>'+cat.uoms.map(u=>`<option value="${u.id}">${esc(u.name)}</option>`).join('')+'</select>')+'<div class="item-pair">'+fld('Packing size','<input id="rqPack" type="number" step="any">')+fld('Price per pack','<input id="rqPrice" type="number" step="0.01">')+'</div>':'')+btn(`data-send="${t}"`,'Send for approval','primary'); }
async function send(t){ const row={name:$('rqName').value.trim()};
 if(t==='items')Object.assign(row,{item_type:$('rqType').value,uom_id:$('rqUom').value,pack_size:+$('rqPack').value,price:+$('rqPrice').value});
 if(t==='uoms'&&$('rqBase').value){Object.assign(row,{base_id:$('rqBase').value,factor:+$('rqFactor').value});if(!(row.factor>0))return showToast('Enter the conversion factor');}
 if(!row.name||(t==='items'&&(!row.uom_id||!(row.pack_size>0)||!$('rqPrice').value)))return showToast('Fill in every field');
 if(!sb()||!navigator.onLine)return showToast('Connect to the internet to send a request');
 const close=window.woflSimilar(row.name,cat[t]);
 if(close.length&&!window.confirm('Similar already exists: '+close.join(', ')+'. Send anyway?'))return;
 const {error}=await sb().from(t).insert(row);
 if(error)return showToast(error.code==='23505'?'Already exists or is awaiting approval':error.message);
 $('itemReq').innerHTML=''; showToast('Sent to admin for approval'); }
document.addEventListener('click',e=>{ const b=e.target.closest('#itemLines button'); if(!b)return;
 if(b.dataset.pick)pick(b.closest('[data-n]').dataset.n,b.dataset.pick); else if('add' in b.dataset){lines.push({});draw();$('itemLines').querySelectorAll('[data-n]')[lines.length-1]?.querySelector('[data-find]')?.focus();} else if('typed' in b.dataset){lines.push({newItem:true,itemType:'goods',packSize:1});draw();} else if('missing' in b.dataset){const row=b.closest('[data-n]');lines[row.dataset.n]={newItem:true,itemType:'goods',packSize:1,name:row.querySelector('[data-find]').value.trim(),qty:lines[row.dataset.n].qty};draw();} else if(b.dataset.del){lines.splice(+b.dataset.del,1);draw();fill();} else if(b.dataset.new)reqForm(b.dataset.new); else if(b.dataset.send)send(b.dataset.send); });
document.addEventListener('input',e=>{ const k=e.target.dataset.k, row=e.target.closest('#itemLines [data-n]'); if(!k||!row)return;
 const l=lines[row.dataset.n]; l[k]=['itemId','name','uomId','itemType'].includes(k)?e.target.value:(e.target.value===''?undefined:+e.target.value);
 if(k==='itemType'&&l.itemType==='service'){l.packSize=1; row.querySelector('[data-k=packSize]').value=1;}
 if(k==='itemId'){const i=cat.items.find(x=>x.id===l.itemId); if(i){l.price=+i.price; row.querySelector('[data-k=price]').value=l.price;}}
 if(k==='price')l.typed=true; row.querySelector('.item-base').innerHTML=equals(l)+rise(l); fill(); });
window.WoflItems={
 open(t){ vatButton(); vatState(); lines=((t&&t.lineItems)||[]).map(l=>({...l,typed:true})); draw(); ['txnCategory','txnSubcategory'].forEach(id=>$(id).disabled=false); pull(); },
 collect(r){ const v=state.vendors.find(x=>x.id===r.vendorId); if(v&&v.notVat&&r.vatAmount>0){showToast('This vendor is not VAT registered, so VAT must be empty');return null;}
  if(!lines.length){ if(/kitchen/i.test(r.category)){showToast('Add at least one item line');return null;} return []; }
  const out=[]; let sum=0;
  for(const l of lines){ if(l.newItem){ const name=(l.name||'').trim(); if(!name||!l.uomId||!(l.packSize>0)||!(l.qty>0)||!(l.price>=0)){showToast('Complete every item line');return null;}
     const total=Math.round(l.qty*l.price*100)/100; sum+=total;
     out.push({newItem:true,name,itemType:l.itemType,uomId:l.uomId,uom:unit(l.uomId).name||l.uom,packSize:+l.packSize,qty:l.qty,price:l.price,total,category:r.category,subcategory:r.subcategory}); continue; }
   const i=cat.items.find(x=>x.id===l.itemId); if(!i||!(l.qty>0)||!(l.price>=0)){showToast('Complete every item line');return null;}
   const total=Math.round(l.qty*l.price*100)/100; sum+=total;
   out.push({itemId:i.id,name:i.name,uom:(cat.uoms.find(u=>u.id===i.uom_id)||{}).name,packSize:+i.pack_size,qty:l.qty,price:l.price,total,...(i.category&&{category:i.category,subcategory:i.subcategory}),...convert(l)}); }
  if(Math.abs(sum+(r.vatAmount||0)-r.amount)>0.01){showToast('Items + VAT = '+(sum+(r.vatAmount||0)).toFixed(2)+', amount = '+r.amount.toFixed(2));return null;}
  return out; }
};
})();

/* Company categories limited to the user's own, "item required" rule, and item requests. */
(function(){
const $=id=>document.getElementById(id), sb=()=>window.woflClient&&window.woflClient();
const esc=s=>String(s??'').replace(/[&<>"]/g,c=>'&#'+c.charCodeAt(0)+';');
const KEY='wofl-rules'; let rules=JSON.parse(localStorage.getItem(KEY)||'{}');
window.woflMine=()=>rules.mine||[];
function apply(){ if(!rules.categories||!rules.categories.length)return;
 state.categories=rules.categories.filter(c=>!c.inactive&&(!rules.mine.length||rules.mine.includes(c.name))); }
async function load(){ try{ const me=(await sb().auth.getSession()).data.session.user.id;
 const [c,m,r]=await Promise.all([sb().rpc('published_company_settings'),
  sb().from('user_categories').select('categories').eq('user_id',me).maybeSingle(), sb().from('wofl_rules').select('items_required').maybeSingle()]);
 if(c.error||m.error||r.error)return;
 rules={categories:(c.data&&c.data.categories)||[],mine:(m.data&&m.data.categories)||[],required:!!(r.data&&r.data.items_required)};
 localStorage.setItem(KEY,JSON.stringify(rules)); apply(); }catch(e){} }
const base=window.WoflItems, open=base.open, collect=base.collect;
base.open=t=>{ apply(); if(!t){populateCategorySelect(); populateSubcategories($('txnCategory').value);} open(t); load(); };
base.collect=r=>{ const out=collect(r); if(out&&!out.length&&rules.required&&!state.editingTxnId){showToast('Add at least one item');return null;} return out; };
setTimeout(load,3000);
const line=(name,kind,status,reason)=>`<p class="field-hint">${esc(name)}: ${esc(kind)}, ${esc(status)}${reason?' ('+esc(reason)+')':''}</p>`;
async function panel(){ if(!sb()||!navigator.onLine)return showToast('Connect to the internet and try again');
 const me=(await sb().auth.getSession()).data.session.user.id;
 const own=t=>sb().from(t).select('*').eq('created_by',me);
 const [i,q,ni,nu,u]=await Promise.all([sb().from('items').select('*').eq('status','approved').eq('active',true).order('name'),
  sb().from('item_requests').select('kind,status,reason,items(name)').eq('created_by',me).order('created_at',{ascending:false}), own('items'), own('uoms'),
  sb().from('uoms').select('id,name').eq('status','approved').order('name')]);
 if(i.error||q.error||ni.error||nu.error||u.error)return showToast('Could not load requests');
 const mine=window.woflMine(); items=i.data.filter(x=>!mine.length||mine.includes(x.category));
 const opt=(v,t)=>`<option value="${esc(v)}">${esc(t)}</option>`, f=(l,c)=>`<div class="field"><label>${l}${c}</label></div>`;
 const subs=(rules.categories||[]).filter(c=>!c.inactive&&(!mine.length||mine.includes(c.name))).flatMap(c=>(c.subcategories||[]).map(s=>opt(c.name+'|||'+s,c.name+' / '+s))).join('');
 $('itemReq').innerHTML=f('Item','<select id="chItem">'+items.map(x=>opt(x.id,x.name)).join('')+'</select>')+f('Request','<select id="chKind"><option value="edit">Edit</option><option value="inactive">Make inactive</option></select>')+
  '<div id="chNew">'+f('Name','<input id="chName">')+f('UOM','<select id="chUom">'+u.data.map(x=>opt(x.id,x.name)).join('')+'</select>')+f('Packing size','<input id="chPack" type="number" step="any">')+f('Price per pack','<input id="chPrice" type="number" step="0.01">')+f('Category','<select id="chCat">'+opt('','No change')+subs+'</select>')+'</div>'+
  f('Reason','<input id="chText">')+'<button type="button" class="btn btn-primary btn-small" id="chSend">Send request</button><p class="optional-details-title">My requests</p>'+
  q.data.map(x=>line(x.items&&x.items.name,x.kind,x.status,x.reason)).join('')+ni.data.map(x=>line(x.name,'new item',x.status,x.reason)).join('')+nu.data.map(x=>line(x.name,'new UOM',x.status,x.reason)).join('');
 prefill(); }
let items=[];
const current=()=>items.find(x=>x.id===$('chItem').value);
function prefill(){ const x=current(); if(!x)return; $('chName').value=x.name; $('chUom').value=x.uom_id; $('chPack').value=+x.pack_size; $('chPrice').value=+x.price; $('chCat').value=''; }
function changes(){ const x=current(), p={}, name=$('chName').value.trim(), pack=+$('chPack').value, price=+$('chPrice').value, [c,s]=$('chCat').value.split('|||');
 if(name&&name!==x.name)p.name=name; if($('chUom').value!==x.uom_id)p.uom_id=$('chUom').value;
 if(pack>0&&pack!==+x.pack_size)p.pack_size=pack; if($('chPrice').value!==''&&price>=0&&price!==+x.price)p.price=price;
 if(c&&(c!==x.category||s!==x.subcategory))Object.assign(p,{category:c,subcategory:s}); return p; }
document.addEventListener('change',e=>{ if(e.target.id==='chItem')prefill(); if(e.target.id==='chKind')$('chNew').hidden=e.target.value!=='edit'; });
document.addEventListener('click',async e=>{
 if(e.target.id==='chOpen')return panel();
 if(e.target.id!=='chSend')return;
 if(!current()||!$('chText').value.trim())return showToast('Choose an item and give a reason');
 const kind=$('chKind').value, proposed=kind==='edit'?changes():null;
 if(proposed&&!Object.keys(proposed).length)return showToast('Change at least one value');
 const {error}=await sb().from('item_requests').insert({item_id:current().id,kind,proposed,details:$('chText').value.trim()});
 if(error)return showToast(error.message); $('itemReq').innerHTML=''; showToast('Sent to admin'); });
new MutationObserver(()=>{ const a=document.querySelector('#itemLines .item-actions'); if(a&&!$('chOpen'))a.insertAdjacentHTML('beforeend','<button type="button" class="btn btn-secondary btn-small" id="chOpen">Item change / my requests</button>'); }).observe($('itemLines'),{childList:true});
})();
