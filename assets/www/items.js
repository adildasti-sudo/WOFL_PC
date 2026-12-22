/* Item lines on expenses; staff request UOMs and items, admin approves. */
(function(){
const KEY='wofl-items', $=id=>document.getElementById(id);
let cat=JSON.parse(localStorage.getItem(KEY)||'{"items":[],"uoms":[]}'), lines=[];
const esc=s=>String(s).replace(/[&<>"]/g,c=>'&#'+c.charCodeAt(0)+';');
const label=i=>i.name+', '+Number(i.pack_size)+' '+((cat.uoms.find(u=>u.id===i.uom_id)||{}).name||'');
const sb=()=>window.woflClient&&window.woflClient();
async function pull(){ try{ const [u,i]=await Promise.all(['uoms','items'].map(t=>sb().from(t).select('*').eq('status','approved').order('name')));
 if(u.error||i.error)return; cat={uoms:u.data,items:i.data}; localStorage.setItem(KEY,JSON.stringify(cat)); draw(); }catch(e){} }
const fld=(label,ctl)=>`<div class="field"><label>${label}${ctl}</label></div>`;
const btn=(attr,text,kind='secondary')=>`<button type="button" class="btn btn-${kind} btn-small" ${attr}>${text}</button>`;
function draw(){ const box=$('itemLines'); if(!box)return;
 const opts=sel=>'<option value="">Select item</option>'+cat.items.map(i=>`<option value="${i.id}"${i.id===sel?' selected':''}>${esc(label(i))}</option>`).join('');
 box.className='item-box';
 box.innerHTML='<p class="optional-details-title">Item details</p>'+lines.map((l,n)=>`<div class="item-line" data-n="${n}">${fld('Item',`<select data-k="itemId">${opts(l.itemId)}</select>`)}<div class="item-pair">${fld('Quantity (packs)',`<input data-k="qty" type="number" inputmode="decimal" step="any" min="0" value="${l.qty||''}">`)}${fld('Price per pack, excl. VAT',`<input data-k="price" type="number" inputmode="decimal" step="0.01" min="0" value="${l.price??''}">`)}</div><button type="button" class="linkbtn" data-del="${n}">Remove item</button></div>`).join('')+
 '<p class="field-hint">Item totals plus VAT must equal the amount.</p><div class="item-actions">'+btn('data-add','Add item')+btn('data-new="items"','Request new item')+btn('data-new="uoms"','Request new UOM')+'</div><div id="itemReq"></div>'; }
function reqForm(t){ $('itemReq').innerHTML=fld(t==='uoms'?'UOM (for example kg)':'Item name','<input id="rqName">')+(t==='items'?fld('UOM','<select id="rqUom"><option value="">Select UOM</option>'+cat.uoms.map(u=>`<option value="${u.id}">${esc(u.name)}</option>`).join('')+'</select>')+'<div class="item-pair">'+fld('Packing size','<input id="rqPack" type="number" step="any">')+fld('Price per pack','<input id="rqPrice" type="number" step="0.01">')+'</div>':'')+btn(`data-send="${t}"`,'Send for approval','primary'); }
async function send(t){ const row={name:$('rqName').value.trim()};
 if(t==='items')Object.assign(row,{uom_id:$('rqUom').value,pack_size:+$('rqPack').value,price:+$('rqPrice').value});
 if(!row.name||(t==='items'&&(!row.uom_id||!(row.pack_size>0)||!$('rqPrice').value)))return showToast('Fill in every field');
 if(!sb()||!navigator.onLine)return showToast('Connect to the internet to send a request');
 const {error}=await sb().from(t).insert(row);
 if(error)return showToast(error.code==='23505'?'Already exists or is awaiting approval':error.message);
 $('itemReq').innerHTML=''; showToast('Sent to admin for approval'); }
document.addEventListener('click',e=>{ const b=e.target.closest('#itemLines button'); if(!b)return;
 if('add' in b.dataset){lines.push({});draw();} else if(b.dataset.del){lines.splice(+b.dataset.del,1);draw();} else if(b.dataset.new)reqForm(b.dataset.new); else if(b.dataset.send)send(b.dataset.send); });
document.addEventListener('input',e=>{ const k=e.target.dataset.k, row=e.target.closest('#itemLines [data-n]'); if(!k||!row)return;
 const l=lines[row.dataset.n]; l[k]=k==='itemId'?e.target.value:(e.target.value===''?undefined:+e.target.value);
 if(k==='itemId'){const i=cat.items.find(x=>x.id===l.itemId); if(i){l.price=+i.price; row.querySelector('[data-k=price]').value=l.price;}} });
window.WoflItems={
 open(t){ lines=((t&&t.lineItems)||[]).map(l=>({...l})); draw(); pull(); },
 collect(r){ if(!lines.length){ if(/kitchen/i.test(r.category)){showToast('Add at least one item line');return null;} return []; }
  const out=[]; let sum=0;
  for(const l of lines){ const i=cat.items.find(x=>x.id===l.itemId); if(!i||!(l.qty>0)||!(l.price>=0)){showToast('Complete every item line');return null;}
   const total=Math.round(l.qty*l.price*100)/100; sum+=total;
   out.push({itemId:i.id,name:i.name,uom:(cat.uoms.find(u=>u.id===i.uom_id)||{}).name,packSize:+i.pack_size,qty:l.qty,price:l.price,total}); }
  if(Math.abs(sum+(r.vatAmount||0)-r.amount)>0.01){showToast('Items + VAT = '+(sum+(r.vatAmount||0)).toFixed(2)+', amount = '+r.amount.toFixed(2));return null;}
  return out; }
};
})();
