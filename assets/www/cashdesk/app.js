const WOFL={data:{},mods:[],months:[],sheet:{},
module(name,draw){this.mods.push({name,draw})},
async load(n){if(!this.sheet[n]){const b=Uint8Array.from(atob(this.data[n]),c=>c.charCodeAt(0));this.sheet[n]=JSON.parse(await new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('gzip'))).text())}return this.sheet[n]},
// run one piece of UI; an error stays inside its own box and names the module
async safe(el,label,fn){try{await fn(el)}catch(e){console.error('['+label+']',e);el.innerHTML='<p class=err></p>';el.firstChild.textContent='Error in module "'+label+'": '+e.message}},
open(name){const m=this.mods.find(x=>x.name==name)||this.mods[0],main=document.getElementById('main');location.hash=encodeURIComponent(m.name);main.innerHTML='<h2></h2><div></div>';main.firstChild.textContent=m.name;
document.querySelectorAll('nav button').forEach(b=>b.classList.toggle('on',b.textContent==m.name));
return this.safe(main.lastChild,m.name,async el=>m.draw(el,this.data[m.name]?await this.load(m.name):null))},
start(){const nav=document.querySelector('nav');this.tools(nav);for(const m of this.mods){const b=document.createElement('button');b.textContent=m.name;b.onclick=()=>this.open(m.name);nav.append(b)}this.open(decodeURIComponent(location.hash.slice(1))||this.months[2])}};
