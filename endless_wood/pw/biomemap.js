// node biomemap.js <seed> <out.ppm> : a top-down map of the biomes, 12 km across, centred on the start
const fs = require('fs'), vm = require('vm');
const ctx = { Math, Object, Map, Array, console }; vm.createContext(ctx);
vm.runInContext(fs.readFileSync('C:/Users/User/Documents/_CODING PLAYGOUND/INK/endless_wood/explorer/forest/terrain.js', 'utf8') + '\nthis.biomeAt=biomeAt;this.cityNear=cityNear;this.BIOMES=BIOMES;', ctx);
const seed = +process.argv[2], N = 600, span = 12000, cols = { city: [150, 150, 160], isles: [140, 110, 200], woods: [40, 110, 50] };
const buf = Buffer.alloc(N * N * 3), w = [];
for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
  const x = (i / N - 0.5) * span, z = (j / N - 0.5) * span; ctx.biomeAt(seed, x, z, w);
  let c = [0, 0, 0]; ctx.BIOMES.forEach((b, k) => { const cc = cols[b.id] || [255, 0, 255]; for (let q = 0; q < 3; q++) c[q] += cc[q] * w[k]; });
  const cn = ctx.cityNear(seed, x, z); if (cn && cn[5] < cn[2]) c = c.map(v => v * 0.6 + 90);
  if (Math.hypot(x, z) < 60) c = [255, 255, 0];
  buf.set(c.map(Math.round), (j * N + i) * 3);
}
fs.writeFileSync(process.argv[3], Buffer.concat([Buffer.from(`P6 ${N} ${N} 255\n`), buf]));
