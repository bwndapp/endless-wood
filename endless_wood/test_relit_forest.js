const vm=require('vm'),fs=require('fs');
const msgs=[]; const ctx={console,Math,Float32Array,Int32Array,Int8Array,Uint8Array,Uint16Array,Uint32Array,Float64Array,Array,Object,Number,JSON,Map,Set,WeakMap,Error,performance,
  importScripts:()=>{}, self:{postMessage:(m)=>msgs.push(m)}};
ctx.globalThis=ctx; vm.createContext(ctx);
const D='C:/Users/User/Documents/_ink/explorer/';
vm.runInContext(['ink.bundle.js','forest/terrain.js','forest/splatkit.js','forest/world.js'].map(f=>fs.readFileSync(D+f,'utf8')).join(';\n'),ctx,{filename:'forest.js'});
let t=Date.now(); ctx.self.onmessage({data:{job:'warm',seed:7}}); const w=msgs.pop();
console.log('warm',Date.now()-t,'ms; shapes:',Object.entries(w.shapes).map(([k,v])=>k+':'+v.map(f=>f?f.n:0).join('/')).join(' '));
t=Date.now(); ctx.self.onmessage({data:{job:'cell',seed:7,cx:0,cz:0,key:'0,0',gen:1}}); const m=msgs.pop();
console.log('cell',Date.now()-t,'ms; solid',m.pack.nSolid,'relit',m.pack.relit,(100*m.pack.relit/m.pack.nSolid).toFixed(1)+'%','ramps',m.pack.nRamps,'solids',m.solids.length);
const S=m.pack.solid; const modes=[0,0,0,0]; for(let i=0;i<m.pack.nSolid;i++) modes[S[i*8+2]>>>30]++; console.log('modes',modes);
ctx.self.onmessage({data:{job:'creatures',seed:7}}); const c=msgs.pop(); console.log('creatures', Object.entries(c.lib).map(([k,v])=>k+': relit '+v[0].relit+'/'+v[0].nSolid+' ramps '+v[0].nRamps).join('; '));
