// Editing, saving and recalculation
(()=>{let M,UI,E,edits={},loading;
WOFL.setEdits=x=>{edits=x};
const unzip=async s=>JSON.parse(await new Response(new Blob([Uint8Array.from(atob(s),c=>c.charCodeAt(0))]).stream().pipeThrough(new DecompressionStream('gzip'))).text());
const now=new Date(),AS_OF=Date.UTC(now.getFullYear(),now.getMonth(),now.getDate())/864e5+25569; // today
const L=n=>n>26?L((n-1)/26|0)+String.fromCharCode(65+(n-1)%26):String.fromCharCode(64+n),addr=(r,c)=>L(+c)+r;
const date=n=>new Date(Math.round((n-25569)*864e5)),MON='Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' '),DAY='Sun Mon Tue Wed Thu Fri Sat'.split(' ');
const isDate=f=>/[dmy]/i.test(f.replace(/\[[^\]]*\]|"[^"]*"/g,''))&&!/[#0]/.test(f);
function fmt(v,f='General'){if(v===null||v===undefined)return'';if(v.x)return v.x;if(typeof v=='boolean')return v?'TRUE':'FALSE';if(typeof v!='number')return String(v);
if(isDate(f)){const d=date(v),m=d.getUTCMonth();return f.split(';')[0].replace(/\\|\[[^\]]*\]|"/g,'').replace(/yyyy|yy|mmmm|mmm|mm|m|dddd|ddd|dd|d/gi,t=>({yyyy:d.getUTCFullYear(),yy:String(d.getUTCFullYear()).slice(2),mmmm:MON[m],mmm:MON[m],mm:String(m+1).padStart(2,'0'),m:m+1,dddd:DAY[d.getUTCDay()],ddd:DAY[d.getUTCDay()],dd:String(d.getUTCDate()).padStart(2,'0'),d:d.getUTCDate()})[t.toLowerCase()])}
if(f=='General'||f=='@')return String(+v.toFixed(8));const p=f.split(';');let s=v<0&&p[1]!==undefined?p[1]:v===0&&p[2]!==undefined?p[2]:p[0];s=s.replace(/\[[^\]]*\]|_.|\*./g,'').replace(/["\\]/g,'');const m=s.match(/[#0][#0,]*(\.[0#]+)?/);if(!m)return s.trim();
const d=m[1]?m[1].length-1:0,n=(Math.abs(v)*(s.includes('%')?100:1)).toLocaleString('en-US',{minimumFractionDigits:d,maximumFractionDigits:d,useGrouping:m[0].includes(',')});return(v<0&&p.length<2?'-':'')+(s.slice(0,m.index)+n+s.slice(m.index+m[0].length)).trim()}
// Running totals (each row adds to the row above) are calculated top-down first, so long chains cannot overflow
let chain;
const reset=()=>{E=Engine(M,edits,AS_OF);if(!Object.keys(edits).length)return;
if(!chain){chain=Object.entries(M.cells).flatMap(([s,cs])=>Object.entries(cs).filter(([a,f])=>{if(typeof f!='string'||f[0]!='=')return false;const[,c,r]=a.match(/([A-Z]+)(\d+)/);return new RegExp('(^|[^A-Z!$:])'+c+(r-1)+'(?![\\d:])').test(f)}).map(([a])=>[s,a]));
// longest running columns first, each from the top
const g={};for(const x of chain)(g[x[0]+x[1].replace(/\d+/,'')]||=[]).push(x);chain=Object.values(g).sort((x,y)=>y.length-x.length).flatMap(x=>x.sort((p,q)=>p[1].match(/\d+/)-q[1].match(/\d+/)))}
for(const[s,a]of chain)E.value(s,a)};
WOFL.ready=()=>loading||=(async()=>{M=await unzip(WOFL.packed.model);UI=await unzip(WOFL.packed.ui);M.fmt=fmt;
// Entry columns of the two input sheets (the workbook's cream cells); formula cells stay locked
for(const[n,end,cols,dates]of[['Sales Input',507,[1,2,3,4,5,6,7,8,9,10,11,12,13,14],[1]],['Bank Ledger',1507,[1,2,3,4,5,6,7,8,10,12,14],[1,10]]])
for(let r=7;r<=end;r++)for(const c of cols){const v=M.cells[n][addr(r,c)];if(typeof v=='string'&&v[0]=='=')continue;const k=r+'_'+c;UI[n].e[k]=1;if(dates.includes(c))UI[n].fm[k]='dd-mmm-yy'}
reset()})();
WOFL.canEdit=(S,r,c)=>!!UI&&(r+'_'+c) in UI[S.n].e;
// untouched workbook shows Excel's saved values; after any edit, formulas are recalculated
WOFL.text=(S,r,c)=>{const saved=S.d[r]?.[c]?.[0]??'';if(!UI||!Object.keys(edits).length)return saved;const a=addr(r,c),k=S.n+'!'+a,f=UI[S.n].fm[r+'_'+c];if(k in edits)return fmt(edits[k],f);const raw=M.cells[S.n][a];return typeof raw=='string'&&raw[0]=='='?fmt(E.value(S.n,a),f):saved};
const redraw=()=>{for(const b of document.querySelectorAll('main .xg')){const el=b.parentNode,x=b.scrollLeft,y=b.scrollTop;WOFL.grid(el,el.S,el.o);const n=el.querySelector('.xg');n.scrollLeft=x;n.scrollTop=y}};
// Saves to the shared database first; the screen changes only if the save worked. changes=null clears all.
// On the input sheets a save does not recalculate (it takes several seconds); totals update on request or sheet change
const ENTRY=['Sales Input','Bank Ledger'];
WOFL.refresh=()=>{WOFL.stale=false;reset()};
const save=async(changes,later)=>{try{await WOFL.persist(changes);if(changes)Object.assign(edits,changes);else edits={}}catch(e){alert('Not saved: '+e.message);later?.(false);return}
if(later){WOFL.stale=true;later(true)}else{reset();redraw()}};
WOFL.edit=(td,S,el,o)=>{if(td.querySelector('input'))return;const{r,c}=td.dataset,a=addr(r,c),k=S.n+'!'+a,f=UI[S.n].fm[r+'_'+c]||'General',cur=k in edits?edits[k]:M.cells[S.n][a]??'',i=document.createElement('input');
i.type=isDate(f)?'date':'text';i.value=cur===''||cur===null?'':isDate(f)?date(cur).toISOString().slice(0,10):cur;
const dv=UI[S.n].dv[r+'_'+c];if(dv){const list=dv[0]=='"'?dv.slice(1,-1).split(','):E.list(dv.replace(/^=/,''),S.n);i.setAttribute('list','dv');document.getElementById('dv')?.remove();const d=document.createElement('datalist');d.id='dv';for(const x of list)d.append(new Option(x));document.body.append(d)}
if(!dv&&!isDate(f)&&S.n in{'Sales Input':1,'Bank Ledger':1}){const used=new Set;for(let n=7;n<=S.rows.at(-1);n++){const k2=S.n+'!'+addr(n,c),v=k2 in edits?edits[k2]:M.cells[S.n][addr(n,c)];if(typeof v=='string'&&v&&v[0]!='=')used.add(v)}
if(used.size&&used.size<80){i.setAttribute('list','dv');document.getElementById('dv')?.remove();const d=document.createElement('datalist');d.id='dv';for(const x of used)d.append(new Option(x));document.body.append(d)}}
const before=i.value;td.textContent='';td.append(i);i.focus();let done=false;
const commit=keep=>{if(done)return;done=true;const t=i.value.trim();if(!keep||t===before){td.textContent=WOFL.text(S,r,c);return}const n=t.replace(/,/g,'');const val=t===''?null:isDate(f)?Date.parse(t)/864e5+25569:/^-?\d+(\.\d+)?$/.test(n)?+n:t;td.textContent='…';save({[k]:val},ENTRY.includes(S.n)&&(ok=>{td.textContent=ok?fmt(val,f):WOFL.text(S,r,c)}))};
i.onblur=()=>commit(true);i.onkeydown=e=>{if(e.key=='Enter')commit(true);if(e.key=='Escape')commit(false)}};
WOFL.tools=nav=>{const add=(t,fn)=>{const b=document.createElement('a');b.textContent=t;b.href='#';b.onclick=e=>{e.preventDefault();fn()};nav.prepend(b)};
add('Reset edits',()=>{if(confirm('Discard ALL edits for every admin?'))save(null)});
add('Import edits',()=>{const i=document.createElement('input');i.type='file';i.accept='.json';i.onchange=async()=>{try{const x=JSON.parse(await i.files[0].text());await WOFL.ready();await save(x)}catch(e){alert('Not a valid edits file')}};i.click()});
add('Export edits',()=>{const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([JSON.stringify(edits,null,1)]));a.download='wofl-edits.json';a.click()})};
})();
