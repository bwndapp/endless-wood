const vm=require('vm'),fs=require('fs');
const msgs=[]; const ctx={console,Math,Float32Array,Int32Array,Uint8Array,Uint16Array,Uint32Array,Float64Array,Array,Object,Number,JSON,Map,Set,self:{postMessage:(m)=>msgs.push(m)}};
ctx.globalThis=ctx; vm.createContext(ctx);
vm.runInContext(fs.readFileSync('ink.bundle.js','utf8')+';\n'+fs.readFileSync('C:/Users/User/Documents/_ink/world_prof.js','utf8')+';this.district=district;',ctx);
const seed=12345; const kinds={};
for (let z=-6;z<=6;z++){ let row=''; for(let x=-12;x<=12;x++){ const k=ctx.district(seed,x,z); row+=k[0]; kinds[k]=(kinds[k]||0)+1;} console.log(row); }
console.log(kinds);
const samples={}; for(let z=-6;z<=6;z++)for(let x=-12;x<=12;x++){const k=ctx.district(seed,x,z); if(!samples[k]||samples[k].length<3) (samples[k]=samples[k]||[]).push([x,z]);}
for (const [k,list] of Object.entries(samples)) for (const [x,z] of list) { msgs.length=0; const t=Date.now(); ctx.self.onmessage({data:{job:'cell',seed,cx:x,cz:z,key:'k'}}); const m=msgs[0]; console.log(k.padEnd(8),x,z,'islands',m.islands,'splats',m.count,(Date.now()-t)+'ms'); }
