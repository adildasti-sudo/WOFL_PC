/* Admin: categories, user categories, item change requests, item rule. */
(function(){
const sb=window.woflClient, main=document.getElementById('admView-approvals'); if(!sb||!main)return;
const box=document.createElement('section'); box.className='adm-card'; box.style.gridColumn='1 / -1'; box.dataset.pane='categories'; main.append(box);
const asks=document.createElement('section'); asks.className='adm-card'; asks.style.gridColumn='1 / -1'; asks.dataset.pane='items'; main.insertBefore(asks,document.getElementById('itemCard'));
const esc=s=>String(s??'').replace(/[&<>"]/g,c=>'&#'+c.charCodeAt(0)+';');
const btn=(a,t)=>`<button class="btn btn-secondary btn-small" ${a}>${t}</button>`;
let cats=[], limits=null, extra=[];
async function load(){ const [c,p,u,q,r,s]=await Promise.all([sb.from('company').select('categories,policies').eq('id',1).maybeSingle(),
 sb.from('profiles').select('user_id,email,approved,is_admin').order('email'), sb.from('user_categories').select('*'),
 sb.from('item_requests').select('id,kind,details,proposed,items(name,pack_size,price,category,subcategory,uoms(name))').eq('status','pending'), sb.from('wofl_rules').select('*').maybeSingle(),
 sb.auth.getSession()]);
 if(c.error||p.error||u.error||q.error){box.textContent='Categories unavailable. Check your connection and that supabase/phase3b.sql has been run.';return;}
 cats=(c.data&&c.data.categories)||[]; limits=c.data&&c.data.policies;
 /* Nothing published yet: start from the admin's own list. */
 if(!cats.length&&s.data.session){const own=await sb.from('user_settings').select('categories').eq('user_id',s.data.session.user.id).maybeSingle(); cats=(own.data&&own.data.categories)||[];}
 const units=(await sb.from('uoms').select('id,name')).data||[], mineSets=(await sb.from('user_settings').select('categories')).data||[];
 const have=new Set(cats.map(k=>k.name.toLowerCase())); extra=[];
 for(const k of mineSets.flatMap(x=>x.categories||[]))if(k&&k.name&&!have.has(k.name.toLowerCase())){have.add(k.name.toLowerCase());extra.push(k);}
 const diff=x=>{const o=x.items||{}, p=x.proposed||{}, rows=[['Name',o.name,p.name],['UOM',o.uoms&&o.uoms.name,(units.find(y=>y.id===p.uom_id)||{}).name],['Packing',o.pack_size,p.pack_size],['Price',o.price,p.price],['Category',o.category&&o.category+' / '+o.subcategory,p.category&&p.category+' / '+p.subcategory]];
  return rows.filter(r=>r[2]!==undefined&&r[2]!=='').map(r=>`<dt>${r[0]}</dt><dd><s>${esc(r[1])}</s> → <b>${esc(r[2])}</b></dd>`).join('');};
 const live=cats.filter(k=>!k.inactive), opts=live.map(k=>`<option>${esc(k.name)}</option>`).join('');
 const open=new Set([...box.querySelectorAll('details[open]')].map(d=>d.dataset.k));
 const fold=(k,title,body)=>`<details class="adm-fold" data-k="${k}"${open.has(k)?' open':''}><summary>${title}</summary>${body}</details>`;
 asks.innerHTML='<h2>Item change requests</h2>'+((q.data||[]).map(x=>`<div class="adm-request"><div class="adm-inline"><span class="adm-tag is-warn">${x.kind==='edit'?'Edit':'Make inactive'}</span><strong>${esc(x.items&&x.items.name)}</strong></div><p class="adm-muted">${esc(x.details)}</p><dl class="adm-facts">${diff(x)}</dl><div class="adm-inline adm-decide"><button type="button" class="btn btn-primary btn-small" data-req="${x.id}" data-s="approved">${x.kind==='edit'?'Approve':'Make inactive'}</button><button type="button" class="btn btn-danger btn-small" data-req="${x.id}" data-s="rejected">Reject</button></div></div>`).join('')||'<p class="adm-muted">Nothing waiting.</p>');
 box.innerHTML='<h2>Categories</h2><p class="sub">One subcategory per line. Untick to make a category inactive; past entries keep it.</p><div class="adm-cat-grid">'+cats.concat({name:'',subcategories:[]}).map((x,n)=>`<div class="adm-row field" data-cat="${n}"><input aria-label="Category name" placeholder="New category" value="${esc(x.name)}"><textarea aria-label="Subcategories" rows="4">${esc((x.subcategories||[]).join('\n'))}</textarea><label class="adm-check"><input type="checkbox"${x.inactive?'':' checked'}> Active</label></div>`).join('')+'</div>'+btn('data-savecats','Save categories')+
 (extra.length?`<p class="sub">Created by users, not in the company list: ${esc(extra.map(k=>k.name).join(', '))}</p>`+btn('data-import','Add them'):'')+
 fold('merge','Merge duplicate categories',`<div class="adm-fields"><div class="field"><label>Merge<select id="mFrom">${cats.map(k=>`<option>${esc(k.name)}</option>`).join('')}</select></label></div><div class="field"><label>Into<select id="mInto">${opts}</select></label></div></div>`+btn('data-merge','Merge'))+
 fold('users','Categories per user','<p class="sub">No tick means all categories. For admins, ticks only shorten the lists on their phone.</p>'+(p.data||[]).map(x=>{const has=((u.data.find(y=>y.user_id===x.user_id))||{}).categories||[];return `<div class="adm-row" data-user="${x.user_id}"><strong>${esc(x.email)}${x.is_admin?' (admin)':x.approved?'':' (not approved yet)'}</strong><div class="adm-inline">${live.map(k=>`<label class="adm-check"><input type="checkbox" value="${esc(k.name)}"${has.includes(k.name)?' checked':''}> ${esc(k.name)}</label>`).join('')}</div>${btn('data-saveuser','Save')}</div>`;}).join(''))+
 fold('rules','Rules',`<label class="adm-check"><input type="checkbox" data-rule${r.data&&r.data.items_required?' checked':''}> Every new expense needs an item</label><div class="field"><label>Flag a price rise above (%)<input data-pct type="number" min="1" step="any" value="${r.data&&r.data.price_jump_pct||10}"></label></div>`); }
const must=async q=>{const {error}=await q; if(error){alert(error.message);throw error;}};
async function saveCats(){ const next=[], renames=[];
 const {data:items,error}=await sb.from('items').select('category,subcategory').eq('active',true).neq('status','rejected');
 if(error)return alert(error.message);
 for(const d of box.querySelectorAll('[data-cat]')){ const n=+d.dataset.cat, name=d.querySelector('input').value.trim(), old=cats[n]&&cats[n].name;
  const subs=d.querySelector('textarea').value.split('\n').map(s=>s.trim()).filter(Boolean);
  const linked=items.filter(i=>old&&i.category===old);
  if(!name){ if(old)return alert(`Keep the name of ${old} and untick Active instead`); continue; }
  const inactive=!d.querySelector('input[type=checkbox]').checked;
  if(inactive&&linked.length)return alert(`Move the ${linked.length} items in ${old} first`);
  const lost=linked.find(i=>i.subcategory&&!subs.includes(i.subcategory));
  if(lost)return alert(`Items still use the subcategory "${lost.subcategory}". Add the new name, move the items, then remove the old one.`);
  if(next.some(x=>x.name.toLowerCase()===name.toLowerCase()))return alert('Duplicate category: '+name);
  if(old&&old!==name)renames.push([old,name]); next.push({name,subcategories:subs,...(inactive&&{inactive})}); }
 const patch={id:1,categories:next,updated_at:new Date().toISOString()};
 if(limits&&limits.category_monthly_limits){const m={...limits.category_monthly_limits};
  for(const [a,b] of renames)if(a in m){m[b]=m[a];delete m[a];}
  patch.policies={...limits,category_monthly_limits:m};}
 await must(sb.from('company').upsert(patch));
 for(const [a,b] of renames){ await must(sb.from('items').update({category:b}).eq('category',a));
  const {data}=await sb.from('user_categories').select('*').contains('categories',[a]);
  for(const x of data||[])await must(sb.from('user_categories').update({categories:x.categories.map(k=>k===a?b:k)}).eq('user_id',x.user_id)); } }
const onClick=async e=>{ const b=e.target.closest('button'); if(!b)return;
 if(b.dataset.req){ const reason=b.dataset.s==='rejected'?prompt('Reason for rejecting'):null; if(b.dataset.s==='rejected'&&!reason)return;
  await must(sb.from('item_requests').update({status:b.dataset.s,reason}).eq('id',b.dataset.req)); }
 else if('savecats' in b.dataset)await saveCats();
 else if('import' in b.dataset)await must(sb.from('company').upsert({id:1,categories:[...cats,...extra],updated_at:new Date().toISOString()}));
 else if('merge' in b.dataset){const a=box.querySelector('#mFrom').value, z=box.querySelector('#mInto').value;
  if(!confirm(`Merge ${a} into ${z}?`))return; await must(sb.rpc('merge_categories',{p_from:a,p_into:z}));}
 else if('saveuser' in b.dataset){const p=b.closest('[data-user]'); await must(sb.from('user_categories').upsert({user_id:p.dataset.user,categories:[...p.querySelectorAll('input:checked')].map(i=>i.value)}));}
 load(); };
box.addEventListener('click',onClick); asks.addEventListener('click',onClick);
box.addEventListener('change',e=>{ if('pct' in e.target.dataset&&+e.target.value>0)must(sb.from('wofl_rules').update({price_jump_pct:+e.target.value}).eq('id',1));
 if('rule' in e.target.dataset)must(sb.from('wofl_rules').update({items_required:e.target.checked}).eq('id',1)); });
sb.auth.onAuthStateChange(()=>setTimeout(load,0));
window.addEventListener('wofl-published',load);
})();
