const vm=require('vm'),fs=require('fs');
const msgs=[]; const ctx={console,Math,Float32Array,Int32Array,Uint8Array,Uint16Array,Uint32Array,Float64Array,Array,Object,Number,JSON,Map,Set,
  importScripts:()=>{}, self:{postMessage:(m)=>msgs.push(m)}};
ctx.globalThis=ctx; vm.createContext(ctx);
const D='C:/Users/User/Documents/_ink/explorer/';
vm.runInContext(['ink.bundle.js','world.js','forest/terrain.js','forest/splatkit.js','forest/isles_builder.js'].map(f=>fs.readFileSync(D+f,'utf8')).join(';\n'),ctx,{filename:'isles.js'});
for (const [x,z] of [[0,0],[-1,0],[0,-1],[3,2]]) { msgs.length=0; const t=Date.now(); ctx.self.onmessage({data:{job:'cell',seed:7,cx:x,cz:z,key:x+','+z,gen:1}}); const m=msgs[0];
  console.log(x,z,'solid',m.pack.nSolid,'soft',m.pack.nSoft,'islands',m.walk.islands.length,'bridges',m.walk.bridges.length,'climbs',m.walk.climbs.length, (Date.now()-t)+'ms'); if(m.walk.climbs[0]) console.log('  climb0',m.walk.climbs[0].map(v=>+v.toFixed(1))); }
