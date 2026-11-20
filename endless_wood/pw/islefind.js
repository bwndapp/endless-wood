// node islefind.js <seed> : nearest spots to the start that sit deep in the isles biome (centre of a 70 m island square)
const fs = require('fs'), vm = require('vm');
const ctx = { Math, Object, Map, Array, console }; vm.createContext(ctx);
vm.runInContext(fs.readFileSync(__dirname + '/../explorer/forest/terrain.js', 'utf8') + '\nthis.biomeW=biomeW;this.groundH=groundH;', ctx);
const seed = +process.argv[2], C = 70, out = [];
for (let r = 0; r < 60 && out.length < 5; r++) for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) {
  if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
  const x = (dx + 0.5) * C, z = (dz + 0.5) * C, w = ctx.biomeW(seed, x, z, 'isles');
  if (w > 0.95 && out.length < 5) out.push([x, z, w.toFixed(2), ctx.groundH(seed, x, z).toFixed(1)]);
}
console.log(JSON.stringify(out));
