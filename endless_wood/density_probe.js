const vm=require('vm'),fs=require('fs');
const msgs=[]; const ctx={console,Math,Float32Array,Int32Array,Int8Array,Uint8Array,Uint16Array,Uint32Array,Float64Array,Array,Object,Number,JSON,Map,Set,WeakMap,Error,performance,
  importScripts:()=>{}, self:{postMessage:(m)=>msgs.push(m)}};
ctx.globalThis=ctx; vm.createContext(ctx);
const D='C:/Users/User/Documents/_ink/explorer/';
vm.runInContext(['ink.bundle.js','forest/terrain.js','forest/splatkit.js','forest/world.js'].map(f=>fs.readFileSync(D+f,'utf8')).join(';\n'),ctx);
const lib = vm.runInContext('library(7)', ctx);
let tot=0; const rows=[];
for (const [k,list] of Object.entries(lib)) { const n=list.map(p=>p.count); tot+=n.reduce((a,b)=>a+b,0); rows.push(k+': '+n.join('/')); }
console.log('library splats per variant:\n  '+rows.join('\n  ')+'\n  total '+tot);
for (const [x,z] of [[0,0],[1,0],[0,1],[2,-1]]) {
  const r = vm.runInContext(`buildCell(7,${x},${z})`, ctx);
  let stamped=0; for (const s of r.solids) { const kind=vm.runInContext('Object.keys(VARIANTS)',ctx)[s[0]]; stamped += lib[kind][s[1]].count; }
  const trees = r.trees.length;
  console.log(`cell ${x},${z}: solid ${r.nSolid}, instances ${r.solids.length} (+ trees ${trees}), splats from prefab copies ~${stamped} (${(100*stamped/r.nSolid).toFixed(0)}%)`);
}
