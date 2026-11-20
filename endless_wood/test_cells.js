const vm=require('vm'),fs=require('fs');
const msgs=[]; const ctx={console,Math,Float32Array,Int32Array,Uint8Array,Uint16Array,Uint32Array,Float64Array,Array,Object,Number,JSON,Map,Set,self:{postMessage:(m)=>msgs.push(m)}};
ctx.globalThis=ctx; vm.createContext(ctx);
vm.runInContext(fs.readFileSync('ink.bundle.js','utf8')+';\n'+fs.readFileSync('world.js','utf8'),ctx);
let t=Date.now(); ctx.self.onmessage({data:{job:'sky',seed:5}}); console.log('sky',msgs[0].count,Date.now()-t,'ms');
for (const [x,z] of [[0,0],[1,0],[0,1],[-3,7],[50,-20]]) { t=Date.now(); msgs.length=0; ctx.self.onmessage({data:{job:'cell',seed:5,cx:x,cz:z,key:x+','+z}}); console.log('cell',x,z,'islands',msgs[0].islands,'splats',msgs[0].count,Date.now()-t,'ms'); }
msgs.length=0; ctx.self.onmessage({data:{job:'cell',seed:5,cx:1,cz:0}}); const a=msgs[0].count; msgs.length=0; ctx.self.onmessage({data:{job:'cell',seed:5,cx:1,cz:0}}); console.log('deterministic', a===msgs[0].count);
