// Aggregates a dependency-cruiser JSON (file level) to package level. Usage: node nest-aggregate.mjs in.json out.json
import fs from 'node:fs';
const [,, inp, outp] = process.argv;
const j = JSON.parse(fs.readFileSync(inp,'utf8'));
const pkgOf = p => { const m=/^packages\/([^/]+)\//.exec(p); return m?m[1]:null; };
const files = {}; const E = {};
for (const m of j.modules) {
  const a = pkgOf(m.source); if(!a) continue;
  files[a] = (files[a]||0)+1;
  for (const d of m.dependencies) {
    let b = d.resolved && pkgOf(d.resolved);
    const mm = /^@nestjs\/([^/]+)/.exec(d.module);
    if (mm) b = mm[1];
    if (!b || b===a) continue;
    const k=a+'->'+b; const e = (E[k] ||= {static_imports:0,dynamic_imports:0,files:new Set()});
    if (d.dynamic) e.dynamic_imports++; else e.static_imports++;
    e.files.add(m.source);
  }
}
const names = Object.keys(files).sort();
const edges = Object.fromEntries(Object.entries(E).sort().map(([k,v])=>[k,{static_imports:v.static_imports,dynamic_imports:v.dynamic_imports,files:v.files.size}]));
function scc(adj){ // tarjan
  let idx=0; const st=[],on=new Set(),I={},L={},out=[];
  const f=v=>{I[v]=L[v]=idx++;st.push(v);on.add(v);for(const w of adj[v]||[]){if(I[w]===undefined){f(w);L[v]=Math.min(L[v],L[w]);}else if(on.has(w))L[v]=Math.min(L[v],I[w]);}
    if(L[v]===I[v]){const c=[];let w;do{w=st.pop();on.delete(w);c.push(w);}while(w!==v);if(c.length>1)out.push(c.sort());}};
  for(const v of names) if(I[v]===undefined) f(v);
  return out.sort();
}
const adjS={},adjA={};
for(const [k,v] of Object.entries(edges)){const [a,b]=k.split('->'); if(v.static_imports) (adjS[a]??=[]).push(b); (adjA[a]??=[]).push(b);}
const indeg={}; for(const k of Object.keys(edges)){const b=k.split('->')[1]; indeg[b]=(indeg[b]||0)+1;}
const res={packages:Object.fromEntries(names.map(n=>[n,files[n]])),edges,static_cycles:scc(adjS),all_cycles:scc(adjA),distinct_dependents_all:indeg};
fs.writeFileSync(outp, JSON.stringify(res,null,1)); console.log(JSON.stringify({edges:Object.keys(edges).filter(k=>!edges[k].static_imports),static_cycles:res.static_cycles,all_cycles:res.all_cycles,indeg},null,0));
