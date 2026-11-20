const vm=require('vm'),fs=require('fs');
const msgs=[]; const ctx={console,Math,Float32Array,Int32Array,Int8Array,Uint8Array,Uint16Array,Uint32Array,Float64Array,Array,Object,Number,JSON,Map,Set,WeakMap,Error,performance,
  importScripts:()=>{}, self:{postMessage:(m)=>msgs.push(m)}};
ctx.globalThis=ctx; vm.createContext(ctx);
const D='C:/Users/User/Documents/_ink/explorer/';
vm.runInContext([D+'forest/_old/ink.bundle.pre_relit.js',D+'world.js',D+'forest/terrain.js',D+'forest/_old/splatkit.pre_relit.js',D+'forest/_old/isles_builder.pre_relit.js'].map(f=>fs.readFileSync(f,'utf8')).join(';\n'),ctx,{filename:'isles.js'});
for (const [x,z] of [[0,0],[-1,0],[3,2]]) { msgs.length=0; const t=Date.now(); ctx.self.onmessage({data:{job:'cell',seed:7,cx:x,cz:z,key:x+','+z,gen:1}}); console.log('OLD',x,z,(Date.now()-t)+'ms', msgs[0].pack.nSolid); }
