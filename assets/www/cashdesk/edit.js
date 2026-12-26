// Editing, saving and recalculation
(()=>{let M,UI,E,edits={},loading;
WOFL.setEdits=x=>{edits=x};
const unzip=async s=>JSON.parse(await new Response(new Blob([Uint8Array.from(atob(s),c=>c.charCodeAt(0))]).stream().pipeThrough(new DecompressionStream('gzip'))).text());
const AS_OF=46381; // 25-Dec-2026, the date of the workbook snapshot
const L=n=>n>26?L((n-1)/26|0)+String.fromCharCode(65+(n-1)%26):String.fromCharCode(64+n),addr=(r,c)=>L(+c)+r;
const date=n=>new Date(Math.round((n-25569)*864e5)),MON='Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' '),DAY='Sun Mon Tue Wed Thu Fri Sat'.split(' ');
const isDate=f=>/[dmy]/i.test(f.replace(/\[[^\]]*\]|"[^"]*"/g,''))&&!/[#0]/.test(f);
function fmt(v,f='General'){if(v===null||v===undefined)return'';if(v.x)return v.x;if(typeof v=='boolean')return v?'TRUE':'FALSE';if(typeof v!='number')return String(v);
if(isDate(f)){const d=date(v),m=d.getUTCMonth();return f.split(';')[0].replace(/\\|\[[^\]]*\]|"/g,'').replace(/yyyy|yy|mmmm|mmm|mm|m|dddd|ddd|dd|d/gi,t=>({yyyy:d.getUTCFullYear(),yy:String(d.getUTCFullYear()).slice(2),mmmm:MON[m],mmm:MON[m],mm:String(m+1).padStart(2,'0'),m:m+1,dddd:DAY[d.getUTCDay()],ddd:DAY[d.getUTCDay()],dd:String(d.getUTCDate()).padStart(2,'0'),d:d.getUTCDate()})[t.toLowerCase()])}
if(f=='General'||f=='@')return String(+v.toFixed(8));const p=f.split(';');let s=v<0&&p[1]!==undefined?p[1]:v===0&&p[2]!==undefined?p[2]:p[0];s=s.replace(/\[[^\]]*\]|_.|\*./g,'').replace(/["\\]/g,'');const m=s.match(/[#0][#0,]*(\.[0#]+)?/);if(!m)return s.trim();
const d=m[1]?m[1].length-1:0,n=(Math.abs(v)*(s.includes('%')?100:1)).toLocaleString('en-US',{minimumFractionDigits:d,maximumFractionDigits:d,useGrouping:m[0].includes(',')});return(v<0&&p.length<2?'-':'')+(s.slice(0,m.index)+n+s.slice(m.index+m[0].length)).trim()}
const reset=()=>{E=Engine(M,edits,AS_OF)};
WOFL.ready=()=>loading||=(async()=>{M=await unzip(WOFL.packed.model);UI=await unzip(WOFL.packed.ui);M.fmt=fmt;reset()})();
WOFL.canEdit=(S,r,c)=>!!UI&&(r+'_'+c) in UI[S.n].e;
// untouched workbook shows Excel's saved values; after any edit, formulas are recalculated
WOFL.text=(S,r,c)=>{const saved=S.d[r]?.[c]?.[0]??'';if(!UI||!Object.keys(edits).length)return saved;const a=addr(r,c),k=S.n+'!'+a,f=UI[S.n].fm[r+'_'+c];if(k in edits)return fmt(edits[k],f);const raw=M.cells[S.n][a];return typeof raw=='string'&&raw[0]=='='?fmt(E.value(S.n,a),f):saved};
const redraw=()=>{for(const b of document.querySelectorAll('main .xg')){const el=b.parentNode,x=b.scrollLeft,y=b.scrollTop;WOFL.grid(el,el.S,el.o);const n=el.querySelector('.xg');n.scrollLeft=x;n.scrollTop=y}};
// Saves to the shared database first; the screen changes only if the save worked. changes=null clears all.
const save=async changes=>{try{await WOFL.persist(changes);if(changes)Object.assign(edits,changes);else edits={}}catch(e){alert('Not saved: '+e.message)}reset();redraw()};
WOFL.edit=(td,S,el,o)=>{if(td.querySelector('input'))return;const{r,c}=td.dataset,a=addr(r,c),k=S.n+'!'+a,f=UI[S.n].fm[r+'_'+c]||'General',cur=k in edits?edits[k]:M.cells[S.n][a]??'',i=document.createElement('input');
i.type=isDate(f)?'date':'text';i.value=cur===''||cur===null?'':isDate(f)?date(cur).toISOString().slice(0,10):cur;
const dv=UI[S.n].dv[r+'_'+c];if(dv){const list=dv[0]=='"'?dv.slice(1,-1).split(','):E.list(dv.replace(/^=/,''),S.n);i.setAttribute('list','dv');document.getElementById('dv')?.remove();const d=document.createElement('datalist');d.id='dv';for(const x of list)d.append(new Option(x));document.body.append(d)}
const before=i.value;td.textContent='';td.append(i);i.focus();let done=false;
const commit=keep=>{if(done)return;done=true;const t=i.value.trim();if(!keep||t===before){td.textContent=WOFL.text(S,r,c);return}const n=t.replace(/,/g,'');const val=t===''?null:isDate(f)?Date.parse(t)/864e5+25569:/^-?\d+(\.\d+)?$/.test(n)?+n:t;td.textContent='…';save({[k]:val})};
i.onblur=()=>commit(true);i.onkeydown=e=>{if(e.key=='Enter')commit(true);if(e.key=='Escape')commit(false)}};
WOFL.tools=nav=>{const add=(t,fn)=>{const b=document.createElement('a');b.textContent=t;b.href='#';b.onclick=e=>{e.preventDefault();fn()};nav.prepend(b)};
add('Reset edits',()=>{if(confirm('Discard ALL edits for every admin?'))save(null)});
add('Import edits',()=>{const i=document.createElement('input');i.type='file';i.accept='.json';i.onchange=async()=>{try{const x=JSON.parse(await i.files[0].text());await WOFL.ready();await save(x)}catch(e){alert('Not a valid edits file')}};i.click()});
add('Export edits',()=>{const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([JSON.stringify(edits,null,1)]));a.download='wofl-edits.json';a.click()})};
})();
