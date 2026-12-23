/* Admin: categories, user categories, item change requests, item rule. */
(function(){
const sb=window.woflClient, main=document.getElementById('admView-approvals'); if(!sb||!main)return;
const box=document.createElement('section'); box.className='adm-card'; box.style.gridColumn='1 / -1'; main.append(box);
const esc=s=>String(s??'').replace(/[&<>"]/g,c=>'&#'+c.charCodeAt(0)+';');
const btn=(a,t)=>`<button class="btn btn-secondary btn-small" ${a}>${t}</button>`;
let cats=[], limits=null;
async function load(){ const [c,p,u,q,r,s]=await Promise.all([sb.from('company').select('categories,policies').eq('id',1).maybeSingle(),
 sb.from('profiles').select('user_id,email').eq('approved',true).eq('is_admin',false), sb.from('user_categories').select('*'),
 sb.from('item_requests').select('id,kind,details,items(name)').eq('status','pending'), sb.from('wofl_rules').select('*').maybeSingle(),
 sb.auth.getSession()]);
 if(c.error||p.error||u.error||q.error){box.textContent='Categories unavailable. Check your connection and that supabase/phase3b.sql has been run.';return;}
 cats=(c.data&&c.data.categories)||[]; limits=c.data&&c.data.policies;
 /* Nothing published yet: start from the admin's own list. */
 if(!cats.length&&s.data.session){const own=await sb.from('user_settings').select('categories').eq('user_id',s.data.session.user.id).maybeSingle(); cats=(own.data&&own.data.categories)||[];}
 box.innerHTML='<h2>Item change requests</h2>'+((q.data||[]).map(x=>`<p><b>${esc(x.items&&x.items.name)}</b>: ${esc(x.kind)}. ${esc(x.details)} ${btn(`data-req="${x.id}" data-s="approved"`,x.kind==='edit'?'Mark done':'Make inactive')} ${btn(`data-req="${x.id}" data-s="rejected"`,'Reject')}</p>`).join('')||'<p class="sub">Nothing waiting.</p>')+
 '<h2>Categories</h2><p class="sub">One subcategory per line. To remove a category, clear its name.</p>'+cats.concat({name:'',subcategories:[]}).map((x,n)=>`<div class="field" data-cat="${n}"><input aria-label="Category name" placeholder="New category" value="${esc(x.name)}"><textarea aria-label="Subcategories" rows="3">${esc((x.subcategories||[]).join('\n'))}</textarea></div>`).join('')+btn('data-savecats','Save categories')+
 '<h2>Categories per user</h2><p class="sub">No tick means all categories.</p>'+(p.data||[]).map(x=>{const has=((u.data.find(y=>y.user_id===x.user_id))||{}).categories||[];return `<p data-user="${x.user_id}"><b>${esc(x.email)}</b> ${cats.map(k=>`<label><input type="checkbox" value="${esc(k.name)}"${has.includes(k.name)?' checked':''}> ${esc(k.name)}</label> `).join('')}${btn('data-saveuser','Save')}</p>`;}).join('')+
 `<h2>Rules</h2><p><label><input type="checkbox" data-rule${r.data&&r.data.items_required?' checked':''}> Every new expense needs an item</label></p>`; }
const must=async q=>{const {error}=await q; if(error){alert(error.message);throw error;}};
async function saveCats(){ const next=[], renames=[];
 const {data:items,error}=await sb.from('items').select('category,subcategory').eq('active',true).neq('status','rejected');
 if(error)return alert(error.message);
 for(const d of box.querySelectorAll('[data-cat]')){ const n=+d.dataset.cat, name=d.querySelector('input').value.trim(), old=cats[n]&&cats[n].name;
  const subs=d.querySelector('textarea').value.split('\n').map(s=>s.trim()).filter(Boolean);
  const linked=items.filter(i=>old&&i.category===old);
  if(!name){ if(linked.length)return alert(`Move the ${linked.length} items in ${old} first`); continue; }
  const lost=linked.find(i=>i.subcategory&&!subs.includes(i.subcategory));
  if(lost)return alert(`Items still use the subcategory "${lost.subcategory}". Add the new name, move the items, then remove the old one.`);
  if(next.some(x=>x.name.toLowerCase()===name.toLowerCase()))return alert('Duplicate category: '+name);
  if(old&&old!==name)renames.push([old,name]); next.push({name,subcategories:subs}); }
 const patch={id:1,categories:next,updated_at:new Date().toISOString()};
 if(limits&&limits.category_monthly_limits){const m={...limits.category_monthly_limits};
  for(const [a,b] of renames)if(a in m){m[b]=m[a];delete m[a];}
  patch.policies={...limits,category_monthly_limits:m};}
 await must(sb.from('company').upsert(patch));
 for(const [a,b] of renames){ await must(sb.from('items').update({category:b}).eq('category',a));
  const {data}=await sb.from('user_categories').select('*').contains('categories',[a]);
  for(const x of data||[])await must(sb.from('user_categories').update({categories:x.categories.map(k=>k===a?b:k)}).eq('user_id',x.user_id)); } }
box.addEventListener('click',async e=>{ const b=e.target.closest('button'); if(!b)return;
 if(b.dataset.req){ const reason=b.dataset.s==='rejected'?prompt('Reason for rejecting'):null; if(b.dataset.s==='rejected'&&!reason)return;
  await must(sb.from('item_requests').update({status:b.dataset.s,reason}).eq('id',b.dataset.req)); }
 else if('savecats' in b.dataset)await saveCats();
 else if('saveuser' in b.dataset){const p=b.closest('[data-user]'); await must(sb.from('user_categories').upsert({user_id:p.dataset.user,categories:[...p.querySelectorAll('input:checked')].map(i=>i.value)}));}
 load(); });
box.addEventListener('change',e=>{ if('rule' in e.target.dataset)must(sb.from('wofl_rules').update({items_required:e.target.checked}).eq('id',1)); });
sb.auth.onAuthStateChange(()=>setTimeout(load,0));
})();
