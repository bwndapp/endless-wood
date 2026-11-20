// node citymap.js <seed> <out.ppm> : plans of the first 9 cities found near the start, each 1.1 km across, shaded by height
const fs = require('fs'), vm = require('vm');
const ctx = { Math, Object, Map, Array, console }; vm.createContext(ctx);
vm.runInContext(fs.readFileSync('C:/Users/User/Documents/_CODING PLAYGOUND/INK/endless_wood/explorer/forest/terrain.js', 'utf8') + '\nthis.citySite=citySite;this.cityBlocks=cityBlocks;this.cityGenome=cityGenome;this.cityBase=cityBase;', ctx);
const seed = +process.argv[2], cities = [];
for (let rr = 0; rr < 6 && cities.length < 9; rr++) for (let iz = -rr; iz <= rr; iz++) for (let ix = -rr; ix <= rr; ix++) {
  if (Math.max(Math.abs(ix), Math.abs(iz)) !== rr || cities.length >= 9) continue; const s = ctx.citySite(seed, ix, iz); if (s) cities.push(s);
}
const P = 360, N = P * 3, buf = Buffer.alloc(N * N * 3, 30), span = 1100;
cities.forEach((s, ci) => {
  const ox = (ci % 3) * P, oy = ((ci / 3) | 0) * P, base = ctx.cityBase(seed, s), bx = ctx.cityBlocks(seed, s);
  const G = ctx.cityGenome(seed, s); console.log(ci, s[3], s[4], G.kind, G.sky, G.core, 'boxes', bx.length);
  for (let j = 0; j < P; j++) for (let i = 0; i < P; i++) {
    const x = s[0] + (i / P - 0.5) * span, z = s[1] + (j / P - 0.5) * span; let top = -1, br = false;
    for (const b of bx) { const dx = x - b[0], dz = z - b[2], co = Math.cos(b[6]), si = Math.sin(b[6]); const u = co * dx - si * dz, v = si * dx + co * dz;
      if (Math.abs(u) < b[3] && Math.abs(v) < b[5]) { const t = b[1] + b[4] - base; if (t > top) { top = t; br = b[7] >= 16; } } }
    let c = Math.hypot(x - s[0], z - s[1]) < s[2] ? [52, 60, 48] : [38, 50, 38];
    if (top >= 0) { const k = Math.min(1, top / 500); c = br ? [230, 120, 60] : [70 + 185 * k, 70 + 185 * k, 80 + 175 * k]; }
    buf.set(c.map(Math.round), ((oy + j) * N + ox + i) * 3);
  }
});
fs.writeFileSync(process.argv[3], Buffer.concat([Buffer.from(`P6 ${N} ${N} 255\n`), buf]));
