// Input sheets: a button jumps to the first empty row and opens its date cell
WOFL.entrySheet=async(el,S)=>{await WOFL.ready();el.innerHTML='<button type="button" class="add">Add entry</button> <button type="button" class="add">Update totals</button><div></div>';el.children[1].onclick=()=>WOFL.open(S.n);const box=el.lastChild;WOFL.grid(box,S,{freeze:0});
el.firstChild.onclick=()=>{const cell=(r,c)=>box.querySelector(`td[data-r="${r}"][data-c="${c}"]`);let last=6;for(const r of S.rows)if(r>6&&cell(r,1)?.textContent)last=r;const td=cell(last+1,1);if(!td)return alert('No empty rows left on this sheet.');td.scrollIntoView({block:'center',inline:'start'});WOFL.edit(td,S,box,box.o)}};
WOFL.months=["OCT 2026", "NOV 2026", "DEC 2026", "JAN 2027", "FEB 2027", "MAR 2027", "APR 2027", "MAY 2027", "JUN 2027", "JUL 2027", "AUG 2027", "SEP 2027", "OCT 2027", "NOV 2027", "DEC 2027"];WOFL.sections=[];
for(const n of WOFL.months)WOFL.module(n,async(el,S)=>{el.innerHTML='';await WOFL.ready();for(const s of WOFL.sections){const d=document.createElement('details');d.open=['glance','ledger'].includes(s.id);d.innerHTML='<summary>'+s.title+'</summary><div></div>';el.append(d);const draw=()=>WOFL.safe(d.lastChild,n+' / month/'+s.id+'.js',b=>s.draw(b,S));if(d.open)await draw();else d.ontoggle=()=>{if(d.open&&!d.lastChild.innerHTML)draw()}}});

// Month section: Month at a glance: Forecast vs Actual vs Live
WOFL.sections.push({id:"glance",title:"Month at a glance: Forecast vs Actual vs Live",draw:(el,S)=>WOFL.grid(el,S,{r1:S.sec[1]+1,r2:S.sec[2]-1,c1:2,c2:6})});

// Month section: Alerts and data checks
WOFL.sections.push({id:"alerts",title:"Alerts and data checks",draw:(el,S)=>WOFL.grid(el,S,{r1:S.sec[1]+1,r2:S.sec[2]-1,c1:8,c2:12})});

// Month section: Daily ledger: Forecast, Actual, Live closing
WOFL.sections.push({id:"ledger",title:"Daily ledger: Forecast, Actual, Live closing",draw:(el,S)=>WOFL.grid(el,S,{r1:S.sec[2]+1,r2:S.tot,c1:1,c2:16,freeze:2})});

// Month section: Payment schedule
WOFL.sections.push({id:"schedule",title:"Payment schedule",draw:(el,S)=>WOFL.grid(el,S,{r1:S.sec[2]+1,r2:S.sec[3]-1,c1:18,c2:34,extra:[51,52],freeze:1})});

// Month section: Cheques due this month
WOFL.sections.push({id:"cheques",title:"Cheques due this month",draw:(el,S)=>WOFL.grid(el,S,{r1:S.chq,r2:S.sec[3]-1,c1:1,c2:12})});

// Month section: Sales forecast and commission by branch
WOFL.sections.push({id:"branch-sales",title:"Sales forecast and commission by branch",draw:(el,S)=>WOFL.grid(el,S,{r1:S.sec[3],r2:S.sec[4]-1,c1:1,c2:16})});

// Month section: Category summary
WOFL.sections.push({id:"category",title:"Category summary",draw:(el,S)=>WOFL.grid(el,S,{r1:S.sec[4],r2:S.sec[5]-1,c1:1,c2:16})});

// Month section: Direct cost by site
WOFL.sections.push({id:"site-cost",title:"Direct cost by site",draw:(el,S)=>WOFL.grid(el,S,{r1:S.sec[5],c1:1,c2:16})});

// Sheet: Guide
WOFL.module("Guide",(el,S)=>WOFL.grid(el,S));

// Sheet: Summary
WOFL.module("Summary",(el,S)=>WOFL.grid(el,S));

// Sheet: Branch Report
WOFL.module("Branch Report",(el,S)=>WOFL.grid(el,S));

// Sheet: P&L
WOFL.module("P&L",(el,S)=>WOFL.grid(el,S));

// Sheet: Balance Sheet
WOFL.module("Balance Sheet",(el,S)=>WOFL.grid(el,S));

// Sheet: Cash Flow Stmt
WOFL.module("Cash Flow Stmt",(el,S)=>WOFL.grid(el,S));

// Sheet: Accruals
WOFL.module("Accruals",(el,S)=>WOFL.grid(el,S));

// Sheet: Branch Data
WOFL.module("Branch Data",(el,S)=>WOFL.grid(el,S));

// Sheet: Branch Summary
WOFL.module("Branch Summary",(el,S)=>WOFL.grid(el,S));

// Sheet: Br JBR
WOFL.module("Br JBR",(el,S)=>WOFL.grid(el,S));

// Sheet: Br Mudon
WOFL.module("Br Mudon",(el,S)=>WOFL.grid(el,S));

// Sheet: Br DHM
WOFL.module("Br DHM",(el,S)=>WOFL.grid(el,S));

// Sheet: Br Expo
WOFL.module("Br Expo",(el,S)=>WOFL.grid(el,S));

// Sheet: Br Head Office
WOFL.module("Br Head Office",(el,S)=>WOFL.grid(el,S));

// Sheet: Settings
WOFL.module("Settings",(el,S)=>WOFL.grid(el,S));

// Sheet: Bank Ledger
WOFL.module("Bank Ledger",(el,S)=>WOFL.entrySheet(el,S));

// Sheet: Sales Input
WOFL.module("Sales Input",(el,S)=>WOFL.entrySheet(el,S));

// Sheet: Feasibility
WOFL.module("Feasibility",(el,S)=>WOFL.grid(el,S));

// Sheet: Aggregator Statements
WOFL.module("Aggregator Statements",(el,S)=>WOFL.grid(el,S));

// Sheet: Cheque Tracker
WOFL.module("Cheque Tracker",(el,S)=>WOFL.grid(el,S));

// Sheet: Aggregator Recon
WOFL.module("Aggregator Recon",(el,S)=>WOFL.grid(el,S));

// Sheet: Supplier Statement
WOFL.module("Supplier Statement",(el,S)=>WOFL.grid(el,S));

// Sheet: Bills
WOFL.module("Bills",(el,S)=>WOFL.grid(el,S));

// Sheet: Supplier Ledger
WOFL.module("Supplier Ledger",(el,S)=>WOFL.grid(el,S));

// Sheet: Owner Contributions
WOFL.module("Owner Contributions",(el,S)=>WOFL.grid(el,S));

// Sheet: Branch Alloc
WOFL.module("Branch Alloc",(el,S)=>WOFL.grid(el,S));

// Sheet: Audit Log
WOFL.module("Audit Log",(el,S)=>WOFL.grid(el,S));

// Sheet: 5-Min Brief
WOFL.module("5-Min Brief",(el,S)=>WOFL.grid(el,S));

// Ties each month's ledger back to its "at a glance" figures
WOFL.module('Checks',async el=>{await WOFL.ready();const num=(S,r,c)=>{const t=WOFL.text(S,r,c)||'0';return t=='-'?0:parseFloat(t.replace(/[,()]/g,''))*(t[0]=='('?-1:1)};let h='<table class=ck><tr><th>Month<th>Check<th>Glance<th>Ledger<th>Result</tr>';
for(const n of WOFL.months){const S=await WOFL.load(n),row=p=>+Object.keys(S.d).find(r=>+r<S.sec[2]&&S.d[r][2]?.[0].startsWith(p)),c=row('Closing balance');
for(const[label,a,b]of[['Forecast closing',num(S,c,3),num(S,S.tot,8)],['Live closing',num(S,c,5),num(S,S.tot,16)]])h+=`<tr><td>${n}<td>${label}<td>${a.toLocaleString()}<td>${b.toLocaleString()}<td class=${Math.abs(a-b)<=1?'ok>OK':'err>MISMATCH'}`}el.innerHTML=h+'</table>'});

