const vm=require('vm'),fs=require('fs');
const msgs=[]; const ctx={console,Math,Float32Array,Int32Array,Uint8Array,Uint16Array,Uint32Array,Float64Array,Array,Object,Number,JSON,Map,Set,self:{postMessage:(m)=>msgs.push(m)}};
ctx.globalThis=ctx; vm.createContext(ctx);
vm.runInContext(fs.readFileSync('explorer/ink.bundle.js','utf8')+';\n'+fs.readFileSync('explorer/world.js','utf8'),ctx,{filename:'bundle.js'});
const t=Date.now(); ctx.self.onmessage({data:{job:'cell',seed:12345,cx:-6,cz:-6,key:'k'}}); console.log('ms',Date.now()-t, msgs[0].count);
