/* Admin: record a payment from the company to a person, and see whether it was accepted. */
(function(){
const sb=window.woflClient, main=document.getElementById('admView-people'); if(!sb||!main)return;
const box=document.createElement('section'); box.className='adm-card'; box.style.gridColumn='1 / -1'; const intro=main.querySelector('.adm-view-title'); intro?intro.after(box):main.prepend(box);
const esc=s=>String(s??'').replace(/[&<>"]/g,c=>'&#'+c.charCodeAt(0)+';');
const day=d=>`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
const field=(l,c)=>`<div class="field"><label>${l}${c}</label></div>`;
box.id='coPay';
box.innerHTML='<div class="pay-head"><div><h2>Company payments</h2><p class="sub" data-summary></p></div><button type="button" class="btn btn-primary btn-small" data-new>Record payment</button></div>'+
 '<p class="adm-log" role="status" data-status></p><ul class="pay-list" data-list></ul><button type="button" class="linkbtn" data-more hidden></button>';
const dlg=document.createElement('dialog'); dlg.className='pay-dialog'; dlg.setAttribute('aria-labelledby','payTitle');
dlg.innerHTML='<form novalidate><h2 id="payTitle">Record payment</h2><p class="sub">It is added to their balance at once. They are reminded until they accept it.</p><div class="pay-grid">'+
 '<div class="pay-wide">'+field('Paid to','<select data-f="who"></select>')+'</div>'+field('Amount (AED)','<input data-f="amount" type="number" inputmode="decimal" min="0.01" step="0.01" placeholder="0.00">')+field('Date paid','<input data-f="date" type="date">')+
 field('Method','<select data-f="method"><option value="cash">Cash</option><option value="bank">Bank transfer</option><option value="cheque">Cheque</option></select>')+field('Reference (optional)','<input data-f="ref" maxlength="200">')+
 '</div><p class="pay-error" role="alert" data-error></p><div class="pay-actions"><button type="button" class="btn btn-secondary" data-close>Close</button><button type="submit" class="btn btn-primary" data-send>Record payment</button></div></form>';
document.body.append(dlg);
const $=s=>box.querySelector(s)||dlg.querySelector(s), f=k=>dlg.querySelector(`[data-f="${k}"]`), say=t=>$('[data-status]').textContent=t;
let names={}, uid=null, rows=[], all=false, cancelling=null;
const money=n=>(+n).toLocaleString('en-AE',{minimumFractionDigits:2,maximumFractionDigits:2});
const date=d=>new Date(d.length===10?d+'T00:00:00':d).toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric'});
const METHOD={cash:'Cash',bank:'Bank transfer',cheque:'Cheque'};
function row(x){
 const state=x.cancelled_at?['','Cancelled']:x.accepted_at?['is-good','Accepted']:['is-warn','Waiting'];
 const note=x.cancelled_at?'Cancelled: '+x.cancel_reason:x.accepted_at?'Accepted on '+date(x.accepted_at):'';
 return `<li class="${x.cancelled_at?'is-off':''}"><div class="pay-who"><strong>${esc(names[x.recipient]||'Unknown')}</strong><span>${esc(date(x.paid_on))}, ${esc(METHOD[x.method]||x.method)}${x.reference?', '+esc(x.reference):''}</span>${note?`<span>${esc(note)}</span>`:''}</div>`+
  `<div class="pay-sum"><strong>AED ${money(x.amount)}</strong><span class="adm-tag ${state[0]}">${state[1]}</span></div>`+
  `<div class="pay-do">${x.cancelled_at||cancelling===x.id?'':`<button type="button" class="linkbtn" data-ask="${esc(x.id)}">Cancel</button>`}</div>`+
  (cancelling===x.id?`<div class="pay-cancel"><input data-reason placeholder="Reason for cancelling" aria-label="Reason for cancelling" maxlength="200"><button type="button" class="btn btn-danger btn-small" data-cancel="${esc(x.id)}">Cancel payment</button><button type="button" class="btn btn-secondary btn-small" data-keep>Keep it</button></div>`:'')+'</li>';
}
function draw(){
 const open=rows.filter(x=>!x.accepted_at&&!x.cancelled_at);
 $('[data-summary]').textContent=open.length?`${open.length} waiting to be accepted, AED ${money(open.reduce((n,x)=>n+ +x.amount,0))}`:'Nothing is waiting to be accepted.';
 $('[data-list]').innerHTML=rows.length?(all?rows:rows.slice(0,5)).map(row).join(''):'<li class="pay-none">No payments recorded yet.</li>';
 const more=$('[data-more]'); more.hidden=rows.length<=5; more.textContent=all?'Show fewer':`Show all ${rows.length}`;
}
async function load(){
 const [p,q]=await Promise.all([sb.from('profiles').select('user_id,email,approved').order('email'), sb.from('company_payments').select('*').order('created_at',{ascending:false}).limit(100)]);
 if(p.error||q.error)return say('Company payments are unavailable. Check your connection and that supabase/phase9.sql has been run.');
 names={}; p.data.forEach(x=>names[x.user_id]=x.email);
 const who=f('who').value; f('who').innerHTML='<option value="">Choose a person</option>'+p.data.filter(x=>x.approved).map(x=>`<option value="${esc(x.user_id)}">${esc(x.email)}</option>`).join(''); f('who').value=who;
 rows=q.data; draw();
}
const label=()=>{ const n=+f('amount').value; $('[data-send]').textContent=n>0?`Record AED ${money(n)}`:'Record payment'; };
box.addEventListener('click',async e=>{ const b=e.target.closest('button'); if(!b)return;
 if('new' in b.dataset){ if(!f('date').value)f('date').value=day(new Date()); $('[data-error]').textContent=''; label(); return dlg.showModal(); }
 if('more' in b.dataset){ all=!all; return draw(); }
 if(b.dataset.ask){ cancelling=b.dataset.ask; draw(); return $('[data-reason]').focus(); }
 if('keep' in b.dataset){ cancelling=null; return draw(); }
 if(b.dataset.cancel){ const reason=$('[data-reason]').value.trim(); if(!reason){ say('Give a reason, then cancel the payment.'); return $('[data-reason]').focus(); }
  b.disabled=true; const {error}=await sb.rpc('cancel_company_payment',{p_id:b.dataset.cancel,p_reason:reason});
  say(error?error.message:'Payment cancelled. The amount was removed from their balance.'); if(!error)cancelling=null; load(); } });
dlg.addEventListener('input',()=>{ uid=null; $('[data-error]').textContent=''; label(); });
dlg.querySelector('[data-close]').onclick=()=>dlg.close();
dlg.querySelector('form').addEventListener('submit',async e=>{ e.preventDefault();
 const who=f('who').value, amount=+f('amount').value, fail=t=>$('[data-error]').textContent=t, b=$('[data-send]');
 if(!who)return fail('Choose who was paid.'); if(!(amount>0))return fail('Enter an amount above zero.'); if(!f('date').value)return fail('Enter the date paid.');
 /* The same number is reused on a retry, so a lost connection cannot pay twice. */
 uid=uid||crypto.randomUUID(); b.disabled=true; fail('');
 const {data,error}=await sb.rpc('send_company_payment',{p_uid:uid,p_recipient:who,p_amount:amount,p_date:f('date').value,p_method:f('method').value,p_reference:f('ref').value}).then(r=>r,x=>({error:x}));
 b.disabled=false; if(error)return fail('Not recorded: '+error.message);
 uid=null; f('amount').value=''; f('ref').value=''; f('who').value=''; dlg.close();
 say(data&&data.over_limit?`Payment recorded. Their balance of AED ${money(data.balance)} is above their float limit of AED ${money(data.limit)}.`:'Payment recorded.'); load(); });
document.querySelector('[data-adm-view="people"]')?.addEventListener('click',load);
sb.auth.onAuthStateChange((e,s)=>setTimeout(()=>s&&load(),0));
})();
