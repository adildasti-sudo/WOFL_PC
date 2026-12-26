const WOFL={data:{},mods:[],months:[],sheet:{},
module(name,draw){this.mods.push({name,draw})},
async load(n){if(!this.sheet[n]){const b=Uint8Array.from(atob(this.data[n]),c=>c.charCodeAt(0));this.sheet[n]=JSON.parse(await new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('gzip'))).text())}return this.sheet[n]},
// run one piece of UI; an error stays inside its own box and names the module
async safe(el,label,fn){try{await fn(el)}catch(e){console.error('['+label+']',e);el.innerHTML='<p class=err></p>';el.firstChild.textContent='Error in module "'+label+'": '+e.message}},
open(name){const m=this.mods.find(x=>x.name==name)||this.mods[0],main=document.getElementById('main');location.hash=encodeURIComponent(m.name);main.innerHTML='<div></div>';main.scrollTop=0;
this.pick.value=m.name;
return this.safe(main.lastChild,m.name,async el=>{if(this.stale){el.textContent='Updating totals…';await new Promise(r=>setTimeout(r,50));this.refresh();el.textContent=''}await m.draw(el,this.data[m.name]?await this.load(m.name):null)})},
start(){const nav=document.querySelector('nav'),el=(tag,text,to)=>{const e=document.createElement(tag);e.textContent=text;to.append(e);return e};
const back=el('button','Admin',nav);back.onclick=()=>{location.href='../admin.html'};
const pick=this.pick=el('select','',nav);pick.setAttribute('aria-label','Choose a sheet');
const group=n=>this.months.includes(n)?'Months':n.startsWith('Br')?'Branches':'Reports and data',groups={};
for(const m of this.mods){const g=group(m.name);if(!groups[g]){groups[g]=el('optgroup','',pick);groups[g].label=g}el('option',m.name,groups[g])}
const step=d=>{const i=pick.selectedIndex+d;if(i>=0&&i<this.mods.length)this.open(pick.options[i].value)};
for(const[t,d,label]of[['‹',-1,'Previous sheet'],['›',1,'Next sheet']]){const b=el('button',t,nav);b.setAttribute('aria-label',label);b.onclick=()=>step(d)}
pick.onchange=()=>this.open(pick.value);
const menu=el('details','',nav);menu.className='menu';el('summary','More',menu).className='more';const list=el('div','',menu);this.tools(list);
const raw=el('a','Show spreadsheet view',list);raw.href='#';raw.onclick=e=>{e.preventDefault();this.raw=!this.raw;document.body.classList.toggle('raw',this.raw);raw.textContent=this.raw?'Hide spreadsheet view':'Show spreadsheet view';this.open(pick.value)};
list.onclick=()=>{menu.open=false};
this.open(decodeURIComponent(location.hash.slice(1))||this.months[2])}};
