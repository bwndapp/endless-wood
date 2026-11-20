/* The ground and the shape of the woods: pure functions of the seed and a position.
   Loaded by the bake workers and by the page (to walk on it and bump into trunks), so both agree exactly. */
var FOREST_CELL = 40;

function fhash(seed, x, z) {
  let h = (seed ^ Math.imul(x | 0, 374761393) ^ Math.imul(z | 0, 668265263)) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
function vnoise(seed, x, z) {
  const ix = Math.floor(x), iz = Math.floor(z), u = x - ix, v = z - iz, su = u * u * (3 - 2 * u), sv = v * v * (3 - 2 * v);
  const a = fhash(seed, ix, iz), b = fhash(seed, ix + 1, iz), c = fhash(seed, ix, iz + 1), d = fhash(seed, ix + 1, iz + 1);
  return (a + (b - a) * su) * (1 - sv) + (c + (d - c) * su) * sv;
}
function fbm2(seed, x, z, oct) {
  let s = 0, a = 0.5, f = 1, n = 0;
  for (let i = 0; i < oct; i++) { s += a * vnoise((seed + i * 1013) >>> 0, x * f, z * f); n += a; a *= 0.5; f *= 2.03; }
  return s / n;
}
// ------------------------------------------------------------------ the shape of the land
// Ridged noise: sharp crests where plain noise crosses its middle (mountain ridges)
function ridged(seed, x, z, oct) {
  let s = 0, a = 0.5, f = 1, n = 0;
  for (let i = 0; i < oct; i++) { const v = 1 - Math.abs(2 * vnoise((seed + i * 1013) >>> 0, x * f, z * f) - 1); s += a * v * v; n += a; a *= 0.5; f *= 2.03; }
  return s / n;
}
const smooth01 = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
// the land before anyone built on it: a slow swell, mountain ranges where the range mask allows, rolling forest ground, small bumps
function naturalH(seed, x, z) {
  let h = (fbm2(seed ^ 0x7e3, x / 5000, z / 5000, 2) - 0.5) * 60;
  // (no ranges within a kilometre or so of the start: you begin in the lowland wood, with the city ahead and the mountains far off)
  const M = smooth01(0.42, 0.72, fbm2(seed ^ 0x3a2, x / 2400, z / 2400, 2)) * smooth01(700, 1500, Math.hypot(x, z));
  if (M > 0) h += M * ridged(seed ^ 0x3a1, x / 650, z / 650, 4) * 170;
  return h + (fbm2(seed, x * 0.017, z * 0.017, 4) - 0.5) * 18 + (fbm2(seed ^ 0x5bd1, x * 0.09, z * 0.09, 2) - 0.5) * 1.4;
}
// ------------------------------------------------------------------ biomes
/* The world is cut into regions, one per 1.4 km square, each round a jittered site; each region is one biome, picked by a hash
   with the odds below. Borders are the regions' Voronoi edges, warped by noise so they wander, and blended over about 250 m.
   To add a biome: add a row (its odds come out of the others'), then read its weight wherever it should change something.
   forest: how much of the wood grows there. The city must stay first (the graphics card's copy of citySite relies on it). */
var BIOMES = [
  { id: 'city', name: 'the monolith city', p: 0.36, forest: 0.6 },
  { id: 'isles', name: 'the floating isles', p: 0.28, forest: 0.35 },
  { id: 'woods', name: 'the endless wood', p: 0.36, forest: 1 }
];
var CITY_CELL = 1400, REGION = CITY_CELL, BIOME_BLEND = 250, BIOME_WARP = 520;
var BIOME_IX = Object.fromEntries(BIOMES.map((b, i) => [b.id, i]));
// the start: you begin in the wood, with a city ahead and the isles off to the west
var REGION_FIXED = { '0,-1': 'city', '0,0': 'woods', '-1,0': 'woods', '-1,-1': 'isles' };
function regionType(seed, ix, iz) {
  const f = REGION_FIXED[ix + ',' + iz];
  if (f) return BIOME_IX[f];
  const r = fhash(seed ^ 0xc17, ix, iz);
  let a = 0;
  for (let i = 0; i < BIOMES.length - 1; i++) { a += BIOMES[i].p; if (r < a) return i; }
  return BIOMES.length - 1;
}
function regionSite(seed, ix, iz) {
  if (ix === 0 && iz === -1) return [120, -720];
  return [(ix + 0.25 + 0.5 * fhash(seed ^ 0xc18, ix, iz)) * REGION, (iz + 0.25 + 0.5 * fhash(seed ^ 0xc19, ix, iz)) * REGION];
}
// each biome's share at a place (out[i], summing to 1); returns the biggest one's index
function biomeAt(seed, x, z, out) {
  const wx = x + (fbm2(seed ^ 0xb10, x / 900, z / 900, 2) - 0.5) * BIOME_WARP, wz = z + (fbm2(seed ^ 0xb11, x / 900, z / 900, 2) - 0.5) * BIOME_WARP;
  const cx = Math.floor(wx / REGION), cz = Math.floor(wz / REGION), d = [], t = [];
  let d1 = 1e9;
  for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
    const s = regionSite(seed, cx + dx, cz + dz), dd = Math.hypot(wx - s[0], wz - s[1]);
    d.push(dd); t.push(regionType(seed, cx + dx, cz + dz)); if (dd < d1) d1 = dd;
  }
  out = out || [];
  out.length = BIOMES.length; out.fill(0);
  let sum = 0;
  for (let i = 0; i < 9; i++) { const w = Math.max(0, 1 - (d[i] - d1) / BIOME_BLEND); if (w > 0) { out[t[i]] += w * w; sum += w * w; } }
  let best = 0;
  for (let i = 0; i < out.length; i++) { out[i] /= sum; if (out[i] > out[best]) best = i; }
  return best;
}
const _bw = [];
function biomeW(seed, x, z, id) { biomeAt(seed, x, z, _bw); return _bw[BIOME_IX[id]]; }
function biomeForest(seed, x, z) { biomeAt(seed, x, z, _bw); let f = 0; for (let i = 0; i < BIOMES.length; i++) f += _bw[i] * BIOMES[i].forest; return f; }
// ------------------------------------------------------------------ cities: one in the middle of each city region
function citySite(seed, ix, iz) {
  const start = ix === 0 && iz === -1;
  if (regionType(seed, ix, iz) !== BIOME_IX.city) return null;
  const x = start ? 120 : (ix + 0.25 + 0.5 * fhash(seed ^ 0xc18, ix, iz)) * CITY_CELL;
  const z = start ? -720 : (iz + 0.25 + 0.5 * fhash(seed ^ 0xc19, ix, iz)) * CITY_CELL;
  return [x, z, 260 + 220 * fhash(seed ^ 0xc1a, ix, iz), ix, iz];
}
// the nearest city to a place, or null: [x, z, radius, ix, iz, distance]
function cityNear(seed, x, z) {
  const cx = Math.floor(x / CITY_CELL), cz = Math.floor(z / CITY_CELL);
  let best = null, bd = 1e9;
  for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
    const s = citySite(seed, cx + dx, cz + dz);
    if (!s) continue;
    const d = Math.hypot(x - s[0], z - s[1]);
    if (d - s[2] < bd) { bd = d - s[2]; best = s.concat([d]); }
  }
  return best;
}
const CITY_BASE = new Map();
function cityBase(seed, s) {   // the level its plateau is cut to
  const k = seed + ':' + s[3] + ':' + s[4];
  let b = CITY_BASE.get(k);
  if (b === undefined) { b = naturalH(seed, s[0], s[1]) + 1; CITY_BASE.set(k, b); }
  return b;
}
// the ground: the land, levelled to a plateau where a city stands (feathered out past its edge)
function groundH(seed, x, z) {
  const n = naturalH(seed, x, z), c = cityNear(seed, x, z);
  if (!c) return n;
  const m = 1 - smooth01(c[2] * 0.9, c[2] * 1.35, c[5]);
  return m > 0 ? n + (cityBase(seed, c) - n) * m : n;
}
// 0 is an open clearing, 1 is the thick of the wood (thinned in a city: overgrown streets, not forest)
function forestDensity(seed, x, z) {
  const n = fbm2(seed ^ 0x2c1b, x * 0.016, z * 0.016, 3);
  let d = Math.max(0, Math.min(1, (n - 0.3) * 2.8)) * biomeForest(seed, x, z);
  const c = cityNear(seed, x, z);
  if (c) d *= 1 - 0.8 * (1 - smooth01(c[2] * 0.55, c[2] * 1.05, c[5]));
  return d;
}
/* A city: its genome first (a few numbers from its square's hash: how its streets run, the shape of its skyline, what stands at its
   heart, its stone, how ruined), then its monoliths as boxes [cx, baseY, cz, hx, height, hz, yaw, style].
   style: material (0-3) + 4 if its top is ruined + 8 for a plain box (a ledge, a hut, a mast, a bridge: no windows) + 16 if it is
   held up off the ground (its underside is drawn: a skybridge). */
var CITY_KINDS = ['grid', 'radial', 'organic', 'spine'], CITY_SKY = ['peak', 'bowl', 'flat'], CITY_CORES = ['mega', 'ziggurat', 'spires', 'plaza', 'hollow'];
function cityGenome(seed, s) {
  const H = k => fhash(seed ^ k, s[3], s[4]);
  return {
    kind: CITY_KINDS[(H(0xd01) * CITY_KINDS.length) | 0], sky: CITY_SKY[(H(0xd02) * CITY_SKY.length) | 0],
    core: CITY_CORES[(H(0xd03) * CITY_CORES.length) | 0], mat: (H(0xd04) * 4) | 0, matKeep: 0.35 + 0.55 * H(0xd05),
    ruin: 0.08 + 0.45 * H(0xd06), hScale: 0.6 + 0.8 * H(0xd07), fill: 0.55 + 0.4 * H(0xd08), wall: H(0xd09) < 0.6, bridges: H(0xd0a)
  };
}
const CITY_BOXES = new Map();
function cityBlocks(seed, s) {
  const k = seed + ':' + s[3] + ':' + s[4];
  let out = CITY_BOXES.get(k);
  if (out) return out;
  let st = (seed ^ Math.imul(s[3] | 0, 0x27d4eb2d) ^ Math.imul(s[4] | 0, 0x165667b1)) >>> 0;
  const R = () => ((st = (Math.imul(st ^ (st >>> 15), 0x2c1b3c6d) + 0x6d2b79f5) >>> 0) / 4294967296);
  const G = cityGenome(seed, s), base = cityBase(seed, s), r = s[2], yaw = R() * Math.PI / 2, c = Math.cos(yaw), sn = Math.sin(yaw);
  out = [];
  const put = (u, v, by, hx, h, hz, style, ya) => out.push([s[0] + c * u + sn * v, base + by, s[1] - sn * u + c * v, hx, h, hz, yaw + (ya || 0), style]);
  const stone = () => R() < G.matKeep ? G.mat : (R() * 4) | 0;
  // a building's dressing, from its own random stream: ledges every few floors, a parapet, and on an unbroken top, huts, tanks, a mast
  const detail = (u, v, by, hx, h, hz, style, roof, ya) => {
    ya = ya || 0;
    put(u, v, by, hx, h, hz, style, ya);
    let ds = (Math.imul(Math.round(u * 13 + v * 7 + by * 3) | 0, 0x9e3779b1) ^ st) >>> 0;
    const D = () => ((ds = (Math.imul(ds ^ (ds >>> 15), 0x2c1b3c6d) + 0x6d2b79f5) >>> 0) / 4294967296);
    const ca = Math.cos(ya), sa = Math.sin(ya), at = (a, b) => [u + ca * a + sa * b, v - sa * a + ca * b];
    const mat = style & 3, ruined = (style & 4) > 0, plain = mat + 8, top = ruined ? h - Math.min(h * 0.3, 45) : h;
    if (h > 30) {
      const step = 4.2 * (3 + ((D() * 5) | 0)), o = 0.5 + D() * 0.6;
      for (let y = step; y < top - 3; y += step) put(u, v, by + y - 0.45, hx + o, 0.9, hz + o, plain, ya);
    }
    if (ruined || !roof) return;
    put(u, v, by + h - 0.4, hx + 0.35, 1.6, hz + 0.35, plain, ya);
    for (let q = 0, n = 1 + ((D() * 3) | 0); q < n; q++) {
      const sx = hx * (0.15 + 0.2 * D()), sz = hz * (0.15 + 0.2 * D()), [pu, pv] = at((D() - 0.5) * (hx - sx) * 1.6, (D() - 0.5) * (hz - sz) * 1.6);
      put(pu, pv, by + h, sx, 3 + 6 * D(), sz, plain, ya);
    }
    if (D() < 0.5) for (let q = 0, n = 1 + ((D() * 3) | 0); q < n; q++) { const [pu, pv] = at((D() - 0.5) * hx * 1.4, (D() - 0.5) * hz * 1.4); put(pu, pv, by + h, 1.3, 4.5, 1.3, plain, ya); }
    if (h > 90 && D() < 0.55) { const [pu, pv] = at((D() - 0.5) * hx, (D() - 0.5) * hz), mh = 15 + 35 * D(); put(pu, pv, by + h, 1.4, 4, 1.4, plain, ya); put(pu, pv, by + h + 4, 0.35, mh, 0.35, plain, ya); }
  };
  const bridge = (u0, v0, u1, v1, y, w, mat) => {   // a skybridge between two points, at height y
    const du = u1 - u0, dv = v1 - v0, L = Math.hypot(du, dv);
    if (L < 2) return;
    put((u0 + u1) / 2, (v0 + v1) / 2, y, L / 2, 3.2, w, mat + 8 + 16, Math.atan2(-dv, du));
  };
  // the skyline: how tall the city stands at a place
  const axisV = G.kind === 'spine';
  const skyAt = (u, v) => {
    const dd = Math.hypot(u, v) / r;
    let p = G.sky === 'peak' ? Math.pow(Math.max(0, 1 - dd), 2.2) : G.sky === 'bowl' ? 0.2 + 0.8 * Math.exp(-Math.pow((dd - 0.6) / 0.22, 2)) : 0.42 * (1 - 0.4 * dd);
    if (axisV) p = Math.max(p * 0.5, Math.pow(Math.max(0, 1 - Math.abs(v) / (r * 0.4)), 1.6) * (1 - 0.5 * dd));
    const n = vnoise((seed ^ 0xd10) >>> 0, u / 170 + s[3] * 9.1, v / 170 + s[4] * 7.3);
    return 22 + 440 * G.hScale * p * (0.55 + 0.9 * n) * (0.4 + 0.6 * R());
  };
  // one building on a lot: centre, half-extents, its turn from the city's grid
  const building = (u, v, hx, hz, ya) => {
    const dd = Math.hypot(u, v) / r, H = skyAt(u, v), style = stone() + (R() < G.ruin * (0.4 + dd) ? 4 : 0), q = R();
    const ca = Math.cos(ya), sa = Math.sin(ya), at = (a, b) => [u + ca * a + sa * b, v - sa * a + ca * b];
    if (H < 40 && dd > 0.6 && R() < 0.5) {   // the edge: low broken blocks, close together
      for (let i = 0, n = 2 + ((R() * 3) | 0); i < n; i++) { const [pu, pv] = at((R() - 0.5) * hx * 1.4, (R() - 0.5) * hz * 1.4); put(pu, pv, 0, 4 + R() * hx * 0.3, 6 + R() * 16, 4 + R() * hz * 0.3, (style & 3) + 4, ya + (R() - 0.5) * 0.3); }
      return;
    }
    if (H > 200 && q < 0.12) { const w = Math.min(hx, hz) * 0.45; detail(u, v, 0, w, H * 1.3, w, style & 3, true, ya); return; }   // a needle
    if (H > 150 && q >= 0.12 && q < 0.45) {   // stepped: each tier set back from the one below
      detail(u, v, 0, hx, H * 0.52, hz, style & 3, false, ya); detail(u, v, H * 0.52, hx * 0.76, H * 0.3, hz * 0.76, style & 3, false, ya); detail(u, v, H * 0.82, hx * 0.5, H * 0.18, hz * 0.5, style, true, ya);
      return;
    }
    if (q >= 0.45 && q < 0.55 && hx > 15 && hz > 15) {   // a courtyard block: four ranges round a hollow
      const t = 4 + 3 * R(), h = Math.min(H, 140) * (0.5 + 0.3 * R());
      for (const [a, b, ex, ez] of [[0, hz - t, hx, t], [0, -hz + t, hx, t], [hx - t, 0, t, hz - 2 * t], [-hx + t, 0, t, hz - 2 * t]]) { const [pu, pv] = at(a, b); detail(pu, pv, 0, ex, h, ez, style, true, ya); }
      return;
    }
    if (q >= 0.55 && q < 0.69 && hx > 9) {   // twin towers, joined high up
      const o = hx * 0.55, w = hx * 0.38, h2 = H * (0.65 + 0.3 * R()), [au, av] = at(-o, 0), [bu, bv] = at(o, 0);
      detail(au, av, 0, w, H, hz * 0.8, style, true, ya); detail(bu, bv, 0, w, h2, hz * 0.8, style, true, ya);
      if (R() < 0.4 + 0.6 * G.bridges) for (let i = 0, n = 1 + ((R() * 3) | 0); i < n; i++) bridge(au, av, bu, bv, h2 * (0.35 + 0.5 * (i + R() * 0.5) / n), 2 + R() * 2, style & 3);
      return;
    }
    if (q >= 0.69 && q < 0.8) {   // an L
      const [au, av] = at(0, -hz * 0.6), [bu, bv] = at(-hx * 0.6, hz * 0.4);
      detail(au, av, 0, hx, H, hz * 0.4, style, true, ya); detail(bu, bv, 0, hx * 0.4, H * (0.45 + 0.3 * R()), hz * 0.6, style, true, ya);
      return;
    }
    const slab = R() < 0.4;
    detail(u, v, 0, slab ? hx : hx * (0.6 + 0.4 * R()), H, slab ? Math.max(5, hz * 0.35) : hz * (0.6 + 0.4 * R()), style, true, ya);
  };
  // the heart
  const coreR = 110, m0 = stone(), HS = G.hScale;
  if (G.core === 'mega') { detail(0, 0, 0, 72, 330 * HS, 38, m0); detail(0, 0, 330 * HS, 54, 190 * HS, 28, m0); detail(0, 0, 520 * HS, 34, 110 * HS, 18, m0, true); }
  else if (G.core === 'ziggurat') {
    let y = 0, w = 80;
    for (let i = 0, n = 6 + ((R() * 4) | 0); i < n; i++) { const h = (16 + 12 * R()) * HS * 1.4; detail(0, 0, y, w, h, w * 0.85, m0, i === n - 1); y += h; w *= 0.8; }
  } else if (G.core === 'spires') {
    const Hc = (380 + 200 * R()) * HS, n = 4 + ((R() * 3) | 0), rr = 58;
    detail(0, 0, 0, 11, Hc, 11, m0, true);
    for (let i = 0; i < n; i++) {
      const a = i / n * Math.PI * 2 + R() * 0.3, u = Math.cos(a) * rr, v = Math.sin(a) * rr, h = Hc * (0.5 + 0.3 * R());
      detail(u, v, 0, 8, h, 8, m0, true, -a);
      for (let j = 0, nb = 1 + ((R() * 2) | 0); j < nb; j++) bridge(Math.cos(a) * 11, Math.sin(a) * 11, Math.cos(a) * (rr - 8), Math.sin(a) * (rr - 8), h * (0.3 + 0.55 * (j + 0.5) / nb), 2.5, m0);
    }
  } else if (G.core === 'plaza') {
    for (let i = 0, n = 28; i < n; i++) { const a = i / n * Math.PI * 2; put(Math.cos(a) * 66, Math.sin(a) * 66, 0, 2.2, 18 + 6 * R(), 2.2, m0 + (R() < 0.3 ? 4 : 0), -a); }
    for (let i = 0; i < 4; i++) { const a = i / 4 * Math.PI * 2 + Math.PI / 4; detail(Math.cos(a) * 92, Math.sin(a) * 92, 0, 14, 40 + 30 * R(), 14, m0, true, -a); }
  } else {   // hollow: one colossal courtyard block
    const h = (200 + 160 * R()) * HS, o = 82, t = 11;
    for (const [a, b, ex, ez] of [[0, o - t, o, t], [0, -o + t, o, t], [o - t, 0, t, o - 2 * t], [-o + t, 0, t, o - 2 * t]]) detail(a, b, 0, ex, h, ez, m0, true);
  }
  // the streets: lots laid out by the city's kind
  if (G.kind === 'grid' || G.kind === 'spine') {
    const g = 66 + 40 * R(), K = Math.ceil(r / g), street = 7 + 6 * R();
    for (let i = -K; i <= K; i++) for (let j = -K; j <= K; j++) {
      const u = i * g + (R() - 0.5) * g * 0.2, v = j * g + (R() - 0.5) * g * 0.2, dd = Math.hypot(u, v) / r;
      const along = axisV && Math.abs(v) < r * 0.35;   // (the avenue's frontage is built up solid)
      if (dd > 0.92 || Math.hypot(u, v) < coreR || (!along && R() > G.fill * (1.15 - 0.6 * dd))) continue;
      if (axisV && Math.abs(v) < g * 0.6) continue;   // the grand avenue
      const sz = g / 2 - street;
      building(u, v, sz * (0.55 + 0.45 * R()), sz * (axisV ? 0.7 + 0.3 * R() : 0.55 + 0.45 * R()), (R() < 0.08 ? (R() - 0.5) * 0.6 : 0));
    }
  } else if (G.kind === 'radial') {
    const ring = 62 + 30 * R(), spokes = 4 + ((R() * 5) | 0), ph = R() * 6.28;
    for (let rad = coreR + ring * 0.6; rad < r * 0.9; rad += ring) {
      const nb = Math.max(6, Math.floor(Math.PI * 2 * rad / (ring * 1.1))), off = R() * 6.28;
      for (let i = 0; i < nb; i++) {
        const a = off + (i + 0.5) / nb * Math.PI * 2, sp = (((a - ph) / (Math.PI * 2 / spokes)) % 1 + 1) % 1;
        if (Math.min(sp, 1 - sp) * (Math.PI * 2 / spokes) * rad < 13 || R() > G.fill * 1.1) continue;
        const arc = Math.PI * 2 * rad / nb;
        building(Math.cos(a) * rad, Math.sin(a) * rad, arc / 2 - 7, ring / 2 - 8, Math.atan2(-Math.cos(a), -Math.sin(a)));
      }
    }
  } else {   // organic: lots thrown down where there is room, turned with a slow flow
    const md = 50 + 30 * R(), pts = [];
    for (let t = 0; t < 500 && pts.length < 140; t++) {
      const a = R() * 6.28, rad = coreR + 20 + Math.sqrt(R()) * (r * 0.9 - coreR - 20), u = Math.cos(a) * rad, v = Math.sin(a) * rad;
      if (pts.some(p => Math.hypot(p[0] - u, p[1] - v) < md) || R() > G.fill * 1.2) continue;
      pts.push([u, v]);
      const ya = (vnoise((seed ^ 0xd11) >>> 0, u / 380 + s[3] * 3.1, v / 380) - 0.5) * 3;
      building(u, v, md * (0.28 + 0.17 * R()), md * (0.28 + 0.17 * R()), ya);
    }
  }
  // the ring wall, broken in places
  if (G.wall) {
    const n = 28, wr = r * 0.95;
    for (let k2 = 0; k2 < n; k2++) {
      if (R() < 0.22) continue;
      const a = (k2 + 0.5) / n * Math.PI * 2, len = Math.PI * 2 * wr / n * 0.52;
      const u = Math.cos(a) * wr, v = Math.sin(a) * wr, wx = s[0] + c * u + sn * v, wz = s[1] - sn * u + c * v;
      out.push([wx, base - 2, wz, len, 22 + 14 * R(), 3.5, yaw + a + Math.PI / 2, (G.mat & 3) + (R() < 0.5 ? 4 : 0)]);
    }
  }
  CITY_BOXES.set(k, out);
  return out;
}
// is (x, z) inside a monolith's footprint (with a margin)? for keeping trees and rocks out of them
function inMonolith(seed, x, z, margin) {
  const c = cityNear(seed, x, z);
  if (!c || c[5] > c[2] * 1.05) return false;
  for (const b of cityBlocks(seed, c)) {
    const dx = x - b[0], dz = z - b[2], co = Math.cos(b[6]), si = Math.sin(b[6]);
    const u = co * dx - si * dz, v = si * dx + co * dz;
    if (Math.abs(u) < b[3] + margin && Math.abs(v) < b[5] + margin) return true;
  }
  return false;
}

