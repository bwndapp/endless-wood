const vm=require('vm'),fs=require('fs');
const msgs=[]; const ctx={console,Math,Float32Array,Int32Array,Int8Array,Uint8Array,Uint16Array,Uint32Array,Float64Array,Array,Object,Number,JSON,Map,Set,WeakMap,Error,performance,
  importScripts:()=>{}, self:{postMessage:(m)=>msgs.push(m)}};
ctx.globalThis=ctx; vm.createContext(ctx);
const D='C:/Users/User/Documents/_ink/explorer/';
vm.runInContext(['ink.bundle.js','world.js','forest/terrain.js','forest/splatkit.js','forest/isles_builder.js'].map(f=>fs.readFileSync(D+f,'utf8')).join(';\n'),ctx,{filename:'isles.js'});
if (process.env.NOCOL) vm.runInContext('KIT.solid.collect=()=>({pack:()=>({n:0,keys:new Int32Array(0),vals:new Int8Array(0),solid:new Int32Array(0),res:.25,band:1})})',ctx);
for (const [x,z] of [[0,0],[-1,0],[3,2]]) { msgs.length=0; const t=Date.now(); ctx.self.onmessage({data:{job:'cell',seed:7,cx:x,cz:z,key:x+','+z,gen:1}}); const m=msgs[0];
  const S=m.pack.solid, modes=[0,0,0,0]; for(let i=0;i<m.pack.nSolid;i++) modes[S[i*8+2]>>>30]++;
  console.log(x,z,(Date.now()-t)+'ms','solid',m.pack.nSolid,'relit',(100*m.pack.relit/m.pack.nSolid).toFixed(1)+'%','ramps',m.pack.nRamps,'modes',modes.join('/'),'shape bricks',m.shape&&m.shape.n, 'KB', m.shape&&(m.shape.vals.length/1024|0), 'islands', m.walk.islands.length);
  if (m.shape) { const Q=vm.runInContext('KIT',ctx).solid.query(m.shape); const i0=m.walk.islands[0]; if(i0){ const f=Q.floor(i0[0],i0[1],i0[3]+5-55,15); console.log('   island0 top (old walk data)',i0[3].toFixed(2),' field floor',(f+55).toFixed(2)); } }
}


