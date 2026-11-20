const vm=require('vm'),fs=require('fs');
const msgs=[]; const ctx={console,Math,Float32Array,Int32Array,Uint8Array,Uint16Array,Uint32Array,Float64Array,Array,Object,Number,JSON,Map,Set,self:{postMessage:(m)=>msgs.push(m)}};
ctx.globalThis=ctx; vm.createContext(ctx);
vm.runInContext(fs.readFileSync('C:/Users/User/Documents/_ink/explorer/ink.bundle.js','utf8')+';\n'+fs.readFileSync('C:/Users/User/Documents/_ink/explorer/world.js','utf8')+';\nthis.buildIsland=buildIsland;',ctx);
const r=ctx.buildIsland(42,'lighthouse',1.2); const d=r.data; let h={}; 
for(let i=0;i<r.count;i++){const a=d[i*16+3]; const k=a>=1?'>=1':a>=0.5?'0.5-1':a>0.1?'0.1-0.5':'<0.1'; h[k]=(h[k]||0)+1;}
console.log(r.count,h);
let kinds={}; for(let i=0;i<r.count;i++){const k=Math.round(d[i*16+11]); kinds[k]=(kinds[k]||0)+1;} console.log(kinds);
console.log('sample',Array.from(d.subarray(0,16)).map(v=>+v.toFixed(3)));
