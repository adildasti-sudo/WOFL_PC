/* Admin: audit trail of master data changes, one line per changed field. */
(function(){
const sb=window.woflClient, main=document.getElementById('admView-reports'); if(!sb||!main)return;
const box=document.createElement('section'); box.id='auditBox'; box.className='adm-audit'; box.hidden=true; main.append(box);
const esc=s=>String(s??'').replace(/[&<>"]/g,c=>'&#'+c.charCodeAt(0)+';');
const TYPES={company_payments:'Company payment',vendors:'Vendor',vendor_requests:'Vendor request',items:'Item',uoms:'Unit',item_requests:'Item request',company:'Company settings',profiles:'User account',user_categories:'User categories',wofl_rules:'Rules'};
const SKIP=['id','updated_at','last_synced_at','created_at','created_by','decided_at','decided_by'];
const HEAD=['Date and time','Changed by','Record type','Record','Action','Field','Old value','New value'];
const day=d=>`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
const field=(l,c)=>`<div class="field"><label>${l}${c}</label></div>`;
const options=o=>'<option value="">All</option>'+Object.entries(o).map(([v,t])=>`<option value="${esc(v)}">${esc(t)}</option>`).join('');
box.innerHTML='<div class="adm-toolbar">'+field('From',`<input type="date" data-f="from" value="${day(new Date(Date.now()-30*864e5))}">`)+field('To',`<input type="date" data-f="to" value="${day(new Date())}">`)+
 field('Record type',`<select data-f="type">${options(TYPES)}</select>`)+
 field('Action',`<select data-f="action">${options({Created:'Created',Edited:'Edited',Approved:'Approved',Rejected:'Rejected',Deleted:'Deleted','Starting record':'Starting record'})}</select>`)+
 field('Changed by','<select data-f="who"></select>')+field('Search','<input type="search" data-f="q" placeholder="Name, field or value">')+
 '<button type="button" class="btn btn-secondary btn-small" data-go>Refresh</button></div><div data-export></div><p class="sub" data-status></p><div class="adm-table-wrap" data-out></div>';
const $=s=>box.querySelector(s), val=k=>$(`[data-f="${k}"]`).value;
let all=[], shown=[], capped=false, turn=0;

/* Turns a stored record into {field: text}. Lists of named things are compared by name. */
function flat(value,path,out,names){
 if(Array.isArray(value)&&value.some(x=>x&&typeof x==='object')) value.forEach((x,n)=>{const {name,...rest}=x||{}; const at=[...path,name||n+1]; out[at.join(' › ')+' ']='listed'; flat(rest,at,out,names);});
 else if(value&&typeof value==='object'&&!Array.isArray(value)) Object.entries(value).forEach(([k,v])=>{if(!SKIP.includes(k))flat(v,[...path,k],out,names);});
 else if(value!==null&&value!==undefined&&value!==''){const text=Array.isArray(value)?value.join(', '):typeof value==='boolean'?(value?'Yes':'No'):String(value); if(text)out[path.join(' › ')]=names[text]||text;}
 return out;
}
const actionOf=h=>{ if(h.action==='baseline')return 'Starting record'; if(h.action==='delete')return 'Deleted';
 const o=h.old_row||{}, n=h.new_row||{}, s=n.status??n.approval_status, was=o.status??o.approval_status;
 if(h.action==='update'&&s!==was&&(s==='approved'||s==='rejected'))return s==='approved'?'Approved':'Rejected';
 return h.action==='insert'?'Created':'Edited'; };
function lines(history,names){ return history.flatMap(h=>{
 const o=flat(h.old_row,[],{},names), n=flat(h.new_row,[],{},names), r=h.new_row||h.old_row||{};
 const record=r.name||r.requested_name||r.email||names[r.item_id]||names[r.user_id]||(h.table_name==='company'?'Company':h.table_name==='wofl_rules'?'Rules':h.record_id);
 const head=[new Date(h.recorded_at).toLocaleString('en-GB'),h.actor_user_id?names[h.actor_user_id]||'Unknown user':'System',TYPES[h.table_name]||h.table_name,record,actionOf(h)];
 return [...new Set([...Object.keys(o),...Object.keys(n)])].filter(k=>o[k]!==n[k]).map(k=>[...head,k.trim().replace(/_/g,' '),o[k]??'',n[k]??'']);
});}
function draw(){
 const q=val('q').trim().toLowerCase(), action=val('action');
 shown=all.filter(r=>(!action||r[4]===action)&&(action==='Starting record'||r[4]!=='Starting record')&&(!q||r.join(' ').toLowerCase().includes(q)));
 $('[data-status]').textContent=(shown.length?`${shown.length} changed field(s).`:'No changes match.')+(shown.length>200?' The first 200 are on screen; downloads include all.':'')+(capped?' Only the newest 5,000 records were loaded. Narrow the dates to see older ones.':'');
 $('[data-out]').innerHTML=shown.length?`<table class="adm-table adm-grid-table"><thead><tr>${HEAD.map(h=>`<th>${h}</th>`).join('')}</tr></thead><tbody>${shown.slice(0,200).map((r,n)=>`<tr tabindex="0" role="button" data-row="${n}">${r.map((c,n)=>`<td data-label="${HEAD[n]}">${esc(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>`:'';
}
async function load(){
 const mine=++turn, status=$('[data-status]'); status.textContent='Loading…';
 const [p,i,u]=await Promise.all([sb.from('profiles').select('user_id,email'),sb.from('items').select('id,name'),sb.from('uoms').select('id,name')]);
 const history=[]; let error=p.error||i.error||u.error; capped=false;
 for(let from=0;!error;from+=1000){
  let q=sb.from('master_history').select('*').order('recorded_at',{ascending:false}).order('id',{ascending:false}).range(from,from+999);
  if(val('from'))q=q.gte('recorded_at',new Date(val('from')+'T00:00:00').toISOString());
  if(val('to'))q=q.lte('recorded_at',new Date(val('to')+'T23:59:59.999').toISOString());
  if(val('type'))q=q.eq('table_name',val('type'));
  if(val('who'))q=q.eq('actor_user_id',val('who'));
  const res=await q; error=res.error; if(error)break;
  history.push(...res.data); if(res.data.length<1000)break; if(history.length>=5000){capped=true;break;} }
 if(mine!==turn)return;
 if(error){all=[];draw();status.textContent=`Could not load the audit trail: ${error.message}`;return;}
 const names={}; p.data.forEach(x=>names[x.user_id]=x.email); i.data.forEach(x=>names[x.id]=x.name); u.data.forEach(x=>names[x.id]=x.name);
 const who=val('who'); $('[data-f="who"]').innerHTML=options(Object.fromEntries(p.data.map(x=>[x.user_id,x.email]))); $('[data-f="who"]').value=who;
 all=lines(history,names); draw();
}
if(window.woflExportButtons)window.woflExportButtons($('[data-export]'),()=>{ if(!shown.length)throw new Error('Nothing to download');
 return {title:`Audit trail ${val('from')} to ${val('to')}`,name:`audit-trail-${val('from')}-to-${val('to')}`,head:HEAD,rows:shown}; });
const openRow=e=>{ const tr=e.target.closest('tr[data-row]'); if(!tr||!window.woflOpenFacts)return false; const r=shown[+tr.dataset.row]; window.woflOpenFacts(`${r[2]} · ${r[3]}`,HEAD.map((h,i)=>[h,r[i]])); return true; };
box.addEventListener('click',openRow);
box.addEventListener('keydown',e=>{ if((e.key==='Enter'||e.key===' ')&&openRow(e))e.preventDefault(); });
box.addEventListener('input',e=>{ if(e.target.dataset.f==='q')draw(); });
box.addEventListener('change',e=>{ const k=e.target.dataset.f; if(k==='action')draw(); else if(k&&k!=='q')load(); });
$('[data-go]').onclick=load;
sb.auth.onAuthStateChange((e,session)=>setTimeout(()=>session&&load(),0));
})();
