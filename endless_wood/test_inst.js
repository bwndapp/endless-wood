const vm=require('vm'),fs=require('fs');
const msgs=[]; const ctx={console,Math,Float32Array,Int32Array,Int8Array,Uint8Array,Uint16Array,Uint32Array,Float64Array,Array,Object,Number,JSON,Map,Set,WeakMap,Error,performance,
  importScripts:()=>{}, self:{postMessage:(m)=>msgs.push(m)}};
ctx.globalThis=ctx; vm.createContext(ctx);
const D='C:/Users/User/Documents/_ink/explorer/';
vm.runInContext(['ink.bundle.js','forest/terrain.js','forest/splatkit.js','forest/world.js'].map(f=>fs.readFileSync(D+f,'utf8')).join(';\n'),ctx);
let t=Date.now(); ctx.self.onmessage({data:{job:'warm',seed:7}}); msgs.pop(); console.log('warm', Date.now()-t,'ms');
for (const [lod,kinds] of [[2,null],[1,null],[0,['oak','pine']]]) { t=Date.now(); ctx.self.onmessage({data:{job:'prefabs',seed:7,lod,kinds}}); const m=msgs.pop();
  let n=0; const per=[]; for (const [k,l] of Object.entries(m.packs)) { per.push(k+':'+l.map(p=>p.nSolid).join('/')); n+=l.reduce((a,p)=>a+p.nSolid,0); }
  console.log('lod',lod,(Date.now()-t)+'ms', 'total', n, '\n   '+per.join(' ')); }
t=Date.now(); ctx.self.onmessage({data:{job:'cell',seed:7,cx:0,cz:0,key:'0,0',gen:1,inst:true}}); const c=msgs.pop(); console.log('cell inst', Date.now()-t,'ms solid',c.pack.nSolid,'instances',c.solids.length);
