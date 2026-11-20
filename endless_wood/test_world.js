const vm=require('vm'),fs=require('fs');
const msgs=[]; const ctx={console,Math,Float32Array,Int32Array,Uint8Array,Uint16Array,Uint32Array,Float64Array,Array,Object,Number,JSON,Map,Set,
 self:{postMessage:(m)=>msgs.push(m)}};
ctx.globalThis=ctx; vm.createContext(ctx);
vm.runInContext(fs.readFileSync('C:/Users/User/Documents/_ink/explorer/ink.bundle.js','utf8')+';\n'+fs.readFileSync('C:/Users/User/Documents/_ink/explorer/world.js','utf8'),ctx);
const t=Date.now(); ctx.self.onmessage({data:{seed:12345,islands:26,part:0,parts:6}});
let tot=0; for(const m of msgs){ if(m.type==='chunk'){tot+=m.count;} }
console.log('chunks',msgs.filter(m=>m.type==='chunk').map(m=>m.name+':'+m.count).join(' '));
console.log('total splats',tot,'ms',Date.now()-t);
