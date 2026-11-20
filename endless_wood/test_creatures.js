const vm=require('vm'),fs=require('fs');
const msgs=[]; const ctx={console,Math,Float32Array,Int32Array,Uint8Array,Uint16Array,Uint32Array,Float64Array,Array,Object,Number,JSON,Map,Set,self:{postMessage:(m)=>msgs.push(m)}};
ctx.globalThis=ctx; vm.createContext(ctx);
const D='C:/Users/User/Documents/_ink/explorer/';
vm.runInContext(['ink.bundle.js','forest/terrain.js','forest/splatkit.js','forest/world.js'].map(f=>fs.readFileSync(D+f,'utf8')).join(';\n'),ctx);
const t=Date.now(); ctx.self.onmessage({data:{job:'creatures',seed:7}}); const L=msgs[0].lib;
for(const k in L) for(const p of L[k]) { const parts={}; for(let i=0;i<p.nSolid;i++){const hi=p.solid[i*8+7]>>>16; parts[hi]=(parts[hi]||0)+1;} console.log(k,p.nSolid,p.origin.map(v=>v.toFixed(2)),JSON.stringify(parts)); }
console.log('ms',Date.now()-t);
