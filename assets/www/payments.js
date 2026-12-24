/* Staff: company payments waiting to be accepted. Shown until accepted. */
(function(){
const sb=()=>window.woflClient&&window.woflClient();
const esc=s=>String(s??'').replace(/[&<>"]/g,c=>'&#'+c.charCodeAt(0)+';');
const money=n=>(+n).toLocaleString('en-AE',{minimumFractionDigits:2,maximumFractionDigits:2});
const date=d=>new Date(d+'T00:00:00').toLocaleDateString('en-GB',{day:'numeric',month:'short'});
const METHOD={cash:'Cash',bank:'Bank transfer',cheque:'Cheque'};
// One slim bar on every screen; the details open in a sheet.
const bar=document.createElement('button'); bar.type='button'; bar.className='pay-bar'; bar.hidden=true;
const dlg=document.createElement('dialog'); dlg.className='pay-dialog'; dlg.setAttribute('aria-labelledby','payMineTitle');
(document.getElementById('viewport')||document.body).prepend(bar); document.body.append(dlg);
let key='', waiting=[], seen='', opened=false;
function draw(){ bar.hidden=!waiting.length;
 if(!waiting.length){ if(dlg.open)dlg.close(); return; }
 const total=waiting.reduce((n,p)=>n+ +p.amount,0);
 bar.innerHTML=`<span><strong>AED ${money(total)}</strong> from the company to accept</span><b>Review</b>`;
 dlg.innerHTML='<h2 id="payMineTitle">Payments to accept</h2><p class="sub">Already added to your balance. Accept to confirm you received the money.</p><ul class="pay-list">'+
  waiting.map(p=>`<li><div class="pay-who"><strong>AED ${money(p.amount)}</strong><span>${esc(date(p.paid_on))}, ${esc(METHOD[p.method]||p.method)}${p.reference?', '+esc(p.reference):''}</span></div><button type="button" class="btn btn-primary btn-small" data-accept="${esc(p.id)}">Accept</button></li>`).join('')+
  '</ul><div class="pay-actions"><button type="button" class="btn btn-secondary btn-block" data-later>Later</button></div>';
 // Open by itself once each time the app is started.
 if(!opened&&!document.querySelector('dialog[open]')){ opened=true; dlg.showModal(); } }
bar.onclick=()=>dlg.showModal();
async function load(){ try{
 const session=sb()&&(await sb().auth.getSession()).data.session;
 if(!session){ waiting=[]; key=''; return draw(); }
 key='wofl-payments-'+session.user.id;
 const {data,error}=await sb().from('company_payments').select('id,amount,paid_on,method,reference').eq('recipient',session.user.id).is('accepted_at',null).is('cancelled_at',null).order('created_at');
 if(error){ waiting=JSON.parse(localStorage.getItem(key)||'[]'); return draw(); }
 waiting=data; localStorage.setItem(key,JSON.stringify(data)); draw();
 const ids=data.map(p=>p.id).join(); if(ids&&ids!==seen&&window.Cloud)window.Cloud.syncNow(); seen=ids;
}catch(e){ if(key){ waiting=JSON.parse(localStorage.getItem(key)||'[]'); draw(); } } }
dlg.addEventListener('click',async e=>{ if(e.target.closest('[data-later]'))return dlg.close();
 const b=e.target.closest('[data-accept]'); if(!b)return;
 if(!navigator.onLine)return showToast('Connect to the internet to accept');
 b.disabled=true; const {error}=await sb().rpc('accept_company_payment',{p_id:b.dataset.accept});
 if(error)showToast(error.message); else showToast('Receipt accepted'); load(); });
document.addEventListener('visibilitychange',()=>{ if(!document.hidden)load(); });
window.addEventListener('online',load);
if(window.Cloud&&window.Cloud.onStatus){let was=false;window.Cloud.onStatus(s=>{ if(!!s.signedIn!==was){was=!!s.signedIn;setTimeout(load,0);} });}
setInterval(()=>{ if(!document.hidden)load(); },60000);
setTimeout(load,1500);
})();
