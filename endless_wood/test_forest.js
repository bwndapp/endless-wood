const vm=require('vm'),fs=require('fs');
const msgs=[]; const ctx={console,Math,Float32Array,Int32Array,Uint8Array,Uint16Array,Uint32Array,Float64Array,Array,Object,Number,JSON,Map,Set,self:{postMessage:(m)=>msgs.push(m)}};
ctx.globalThis=ctx; vm.createContext(ctx);
const D='C:/Users/User/Documents/_ink/explorer/';
vm.runInContext(fs.readFileSync(D+'ink.bundle.js','utf8')+';\n'+fs.readFileSync(D+'forest/terrain.js','utf8')+';\n'+fs.readFileSync(D+'forest/world.js','utf8')+';this.library=library;this.VARIANTS=VARIANTS;',ctx,{filename:'w.js'});
let t=Date.now(); const lib=ctx.library(7); console.log('library ms',Date.now()-t); for(const k in lib) console.log(' ',k, lib[k].map(p=>p.count).join(','));
for (const [x,z] of [[0,0],[1,0],[3,-2],[-5,4]]) { msgs.length=0; t=Date.now(); ctx.self.onmessage({data:{job:'cell',seed:7,cx:x,cz:z,key:'k'}}); const m=msgs[0]; console.log('cell',x,z,'splats',m.count,'solid',m.nSolid,'trees',m.trees.length,(Date.now()-t)+'ms'); }
msgs.length=0; ctx.self.onmessage({data:{job:'sky',seed:7}}); console.log('sky',msgs[0].count,msgs[0].nSolid);
