/* Near-match check for item and UOM names: same letters, contained, or up to two typos. */
window.woflSimilar=(name,list)=>{
 const norm=s=>String(s).toLowerCase().replace(/[^\p{L}\p{N}]/gu,'');
 const near=(a,b)=>{ let row=[...Array(b.length+1).keys()];
  for(let i=1;i<=a.length;i++){const next=[i];for(let j=1;j<=b.length;j++)next[j]=Math.min(next[j-1]+1,row[j]+1,row[j-1]+(a[i-1]===b[j-1]?0:1));row=next;}
  return row[b.length]<=(Math.min(a.length,b.length)>6?2:1); };
 const a=norm(name); if(a.length<2)return [];
 return list.filter(x=>{const b=norm(x.name); return a===b||(Math.min(a.length,b.length)>=4&&(a.includes(b)||b.includes(a)||near(a,b)));}).map(x=>x.name);
};
