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
async function pull(){ try{ const [u,i]=await Promise.all(['uoms','items'].map(t=>sb().from(t).select('*').eq('status','approved').order('name')));
 if(u.error||i.error)return; cat={uoms:u.data,items:i.data}; localStorage.setItem(KEY,JSON.stringify(cat)); draw(); }catch(e){} }
const fld=(label,ctl)=>`<div class="field"><label>${label}${ctl}</label></div>`;
const btn=(attr,text,kind='secondary')=>`<button type="button" class="btn btn-${kind} btn-small" ${attr}>${text}</button>`;
const allowed=i=>{const m=window.woflMine?window.woflMine():[];return !m.length||m.includes(i.category);};
function draw(){ const box=$('itemLines'); if(!box)return;
 const opts=sel=>'<option value="">Select item</option>'+cat.items.filter(i=>i.id===sel||(i.active!==false&&allowed(i))).map(i=>`<option value="${i.id}"${i.id===sel?' selected':''}>${esc(label(i))}</option>`).join('');
 box.className='item-box';
 box.innerHTML='<p class="optional-details-title">Item details</p>'+lines.map((l,n)=>`<div class="item-line" data-n="${n}">${fld('Item',`<select data-k="itemId">${opts(l.itemId)}</select>`)}<div class="item-pair">${fld('Quantity (packs)',`<input data-k="qty" type="number" inputmode="decimal" step="any" min="0" value="${l.qty||''}">`)}${fld('Price per pack, excl. VAT',`<input data-k="price" type="number" inputmode="decimal" step="0.01" min="0" value="${l.price??''}">`)}</div><p class="field-hint item-base">${equals(l)}</p><button type="button" class="linkbtn" data-del="${n}">Remove item</button></div>`).join('')+
 '<p class="field-hint">Item totals plus VAT must equal the amount.</p><div class="item-actions">'+btn('data-add','Add item')+btn('data-new="items"','Request new item')+btn('data-new="uoms"','Request new UOM')+'</div><div id="itemReq"></div>'; }
function fill(){ const picked=lines.map(l=>({l,i:cat.items.find(x=>x.id===l.itemId)})).filter(x=>x.i);
 const top=picked.filter(x=>x.i.category).sort((a,b)=>(b.l.qty||0)*(b.l.price||0)-(a.l.qty||0)*(a.l.price||0))[0];
 if(top){ populateCategorySelect(top.i.category); populateSubcategories(top.i.category,top.i.subcategory); }
 ['txnCategory','txnSubcategory'].forEach(id=>$(id).disabled=!!top);
 const sum=picked.reduce((n,x)=>n+Math.round((x.l.qty||0)*(x.l.price||0)*100)/100,0);
 if(sum>0)$('txnAmount').value=(sum+(+$('txnVat').value||0)).toFixed(2); }
document.addEventListener('input',e=>{ if(e.target.id==='txnVat'&&lines.length)fill(); });
document.addEventListener('keydown',e=>{ if(e.target.id==='txnNotes'&&e.key==='Enter'&&!e.shiftKey){e.preventDefault();$('txnForm').requestSubmit();} });
function reqForm(t){ $('itemReq').innerHTML=fld(t==='uoms'?'UOM (for example kg)':'Item name','<input id="rqName">')+(t==='uoms'?fld('Base unit','<select id="rqBase"><option value="">This is a base unit</option>'+cat.uoms.filter(u=>!u.base_id).map(u=>`<option value="${u.id}">${esc(u.name)}</option>`).join('')+'</select>')+fld('How many base units are in 1 of this unit?','<input id="rqFactor" type="number" inputmode="decimal" step="any" min="0" placeholder="For g with base kg: 0.001">'):'')+(t==='items'?fld('UOM','<select id="rqUom"><option value="">Select UOM</option>'+cat.uoms.map(u=>`<option value="${u.id}">${esc(u.name)}</option>`).join('')+'</select>')+'<div class="item-pair">'+fld('Packing size','<input id="rqPack" type="number" step="any">')+fld('Price per pack','<input id="rqPrice" type="number" step="0.01">')+'</div>':'')+btn(`data-send="${t}"`,'Send for approval','primary'); }
async function send(t){ const row={name:$('rqName').value.trim()};
 if(t==='items')Object.assign(row,{uom_id:$('rqUom').value,pack_size:+$('rqPack').value,price:+$('rqPrice').value});
 if(t==='uoms'&&$('rqBase').value){Object.assign(row,{base_id:$('rqBase').value,factor:+$('rqFactor').value});if(!(row.factor>0))return showToast('Enter the conversion factor');}
 if(!row.name||(t==='items'&&(!row.uom_id||!(row.pack_size>0)||!$('rqPrice').value)))return showToast('Fill in every field');
 if(!sb()||!navigator.onLine)return showToast('Connect to the internet to send a request');
 const {error}=await sb().from(t).insert(row);
 if(error)return showToast(error.code==='23505'?'Already exists or is awaiting approval':error.message);
 $('itemReq').innerHTML=''; showToast('Sent to admin for approval'); }
document.addEventListener('click',e=>{ const b=e.target.closest('#itemLines button'); if(!b)return;
 if('add' in b.dataset){lines.push({});draw();} else if(b.dataset.del){lines.splice(+b.dataset.del,1);draw();fill();} else if(b.dataset.new)reqForm(b.dataset.new); else if(b.dataset.send)send(b.dataset.send); });
document.addEventListener('input',e=>{ const k=e.target.dataset.k, row=e.target.closest('#itemLines [data-n]'); if(!k||!row)return;
 const l=lines[row.dataset.n]; l[k]=k==='itemId'?e.target.value:(e.target.value===''?undefined:+e.target.value);
 if(k==='itemId'){const i=cat.items.find(x=>x.id===l.itemId); if(i){l.price=+i.price; row.querySelector('[data-k=price]').value=l.price;}}
 row.querySelector('.item-base').innerHTML=equals(l); fill(); });
window.WoflItems={
 open(t){ lines=((t&&t.lineItems)||[]).map(l=>({...l})); draw(); ['txnCategory','txnSubcategory'].forEach(id=>$(id).disabled=false); pull(); },
 collect(r){ if(!lines.length){ if(/kitchen/i.test(r.category)){showToast('Add at least one item line');return null;} return []; }
  const out=[]; let sum=0;
  for(const l of lines){ const i=cat.items.find(x=>x.id===l.itemId); if(!i||!(l.qty>0)||!(l.price>=0)){showToast('Complete every item line');return null;}
   const total=Math.round(l.qty*l.price*100)/100; sum+=total;
   out.push({itemId:i.id,name:i.name,uom:(cat.uoms.find(u=>u.id===i.uom_id)||{}).name,packSize:+i.pack_size,qty:l.qty,price:l.price,total,...convert(l)}); }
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
 state.categories=rules.categories.filter(c=>!rules.mine.length||rules.mine.includes(c.name)); }
async function load(){ try{ const me=(await sb().auth.getSession()).data.session.user.id;
 const [c,m,r]=await Promise.all([sb().from('company').select('categories').eq('id',1).maybeSingle(),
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
 const [i,q,ni,nu]=await Promise.all([sb().from('items').select('id,name,category').eq('status','approved').eq('active',true).order('name'),
  sb().from('item_requests').select('kind,status,reason,items(name)').eq('created_by',me).order('created_at',{ascending:false}), own('items'), own('uoms')]);
 if(i.error||q.error||ni.error||nu.error)return showToast('Could not load requests');
 const mine=window.woflMine();
 $('itemReq').innerHTML='<div class="field"><label>Item<select id="chItem">'+i.data.filter(x=>!mine.length||mine.includes(x.category)).map(x=>`<option value="${x.id}">${esc(x.name)}</option>`).join('')+'</select></label></div><div class="field"><label>Request<select id="chKind"><option value="edit">Edit</option><option value="inactive">Make inactive</option></select></label></div><div class="field"><label>What should change, and why<input id="chText"></label></div><button type="button" class="btn btn-primary btn-small" id="chSend">Send request</button><p class="optional-details-title">My requests</p>'+
  q.data.map(x=>line(x.items&&x.items.name,x.kind,x.status,x.reason)).join('')+ni.data.map(x=>line(x.name,'new item',x.status,x.reason)).join('')+nu.data.map(x=>line(x.name,'new UOM',x.status,x.reason)).join(''); }
document.addEventListener('click',async e=>{
 if(e.target.id==='chOpen')return panel();
 if(e.target.id!=='chSend')return;
 if(!$('chItem').value||!$('chText').value.trim())return showToast('Choose an item and say what should change');
 const {error}=await sb().from('item_requests').insert({item_id:$('chItem').value,kind:$('chKind').value,details:$('chText').value.trim()});
 if(error)return showToast(error.message); $('itemReq').innerHTML=''; showToast('Sent to admin'); });
new MutationObserver(()=>{ const a=document.querySelector('#itemLines .item-actions'); if(a&&!$('chOpen'))a.insertAdjacentHTML('beforeend','<button type="button" class="btn btn-secondary btn-small" id="chOpen">Item change / my requests</button>'); }).observe($('itemLines'),{childList:true});
})();
