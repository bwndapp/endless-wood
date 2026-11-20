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
/* A city's monoliths, as boxes [cx, baseY, cz, hx, height, hz, yaw, style]: a grid of colossal slabs and stepped towers, tallest at the
   middle, round one great central megastructure, inside a broken ring wall. style: material (0-3) + 4 if its top is ruined, + 8 for a plain detail box (a ledge, a roof hut, a mast: no windows). */
const CITY_BOXES = new Map();
function cityBlocks(seed, s) {
  const k = seed + ':' + s[3] + ':' + s[4];
  let out = CITY_BOXES.get(k);
  if (out) return out;
  let st = (seed ^ Math.imul(s[3] | 0, 0x27d4eb2d) ^ Math.imul(s[4] | 0, 0x165667b1)) >>> 0;
  const R = () => ((st = (Math.imul(st ^ (st >>> 15), 0x2c1b3c6d) + 0x6d2b79f5) >>> 0) / 4294967296);
  const base = cityBase(seed, s), r = s[2], yaw = R() * Math.PI / 2, c = Math.cos(yaw), sn = Math.sin(yaw);
  const put = (u, v, by, hx, h, hz, style) => out.push([s[0] + c * u + sn * v, base + by, s[1] - sn * u + c * v, hx, h, hz, yaw, style]);
  out = [];
  // detail on a building, from its own random stream (so the layout above never shifts): ledges every few floors, a parapet,
  // and on an unbroken top, huts, tanks and masts that break up the skyline
  const detail = (u, v, by, hx, h, hz, style, roof) => {
    put(u, v, by, hx, h, hz, style);
    let ds = (Math.imul(Math.round(u * 13 + v * 7 + by * 3) | 0, 0x9e3779b1) ^ st) >>> 0;
    const D = () => ((ds = (Math.imul(ds ^ (ds >>> 15), 0x2c1b3c6d) + 0x6d2b79f5) >>> 0) / 4294967296);
    const mat = style & 3, ruined = style >= 4, plain = mat + 8, top = ruined ? h - Math.min(h * 0.3, 45) : h;
    if (h > 30) {
      const step = 4.2 * (3 + ((D() * 5) | 0)), out_ = 0.5 + D() * 0.6;
      for (let y = step; y < top - 3; y += step) put(u, v, by + y - 0.45, hx + out_, 0.9, hz + out_, plain);
    }
    if (ruined || !roof) return;
    put(u, v, by + h - 0.4, hx + 0.35, 1.6, hz + 0.35, plain);   // the parapet
    for (let k = 0, n = 1 + ((D() * 3) | 0); k < n; k++) {   // machine rooms
      const sx = hx * (0.15 + 0.2 * D()), sz = hz * (0.15 + 0.2 * D());
      put(u + (D() - 0.5) * (hx - sx) * 1.6, v + (D() - 0.5) * (hz - sz) * 1.6, by + h, sx, 3 + 6 * D(), sz, plain);
    }
    if (D() < 0.5) for (let k = 0, n = 1 + ((D() * 3) | 0); k < n; k++)   // water tanks
      put(u + (D() - 0.5) * hx * 1.4, v + (D() - 0.5) * hz * 1.4, by + h, 1.3, 4.5, 1.3, plain);
    if (h > 90 && D() < 0.55) {   // a mast
      const mu = u + (D() - 0.5) * hx, mv = v + (D() - 0.5) * hz, mh = 15 + 35 * D();
      put(mu, mv, by + h, 1.4, 4, 1.4, plain); put(mu, mv, by + h + 4, 0.35, mh, 0.35, plain);
    }
  };
  // the megastructure: a colossal stepped slab at the heart
  const mat0 = (R() * 4) | 0;
  detail(0, 0, 0, 72, 330, 38, mat0, false); detail(0, 0, 330, 54, 190, 28, mat0, false); detail(0, 0, 520, 34, 110, 18, mat0, true);
  const g = 74 + 26 * R(), K = Math.ceil(r / g);
  for (let i = -K; i <= K; i++) for (let j = -K; j <= K; j++) {
    const u = i * g + (R() - 0.5) * g * 0.25, v = j * g + (R() - 0.5) * g * 0.25, dd = Math.hypot(u, v) / r;
    if (dd > 0.92 || Math.hypot(u, v) < 110 || R() > 0.9 - 0.45 * dd) continue;
    const H = 34 + 430 * Math.pow(1 - dd, 2.2) * (0.3 + 0.7 * R());
    const slab = R() < 0.32;
    let hx = slab ? 26 + 22 * R() : 11 + 20 * R(), hz = slab ? 5 + 5 * R() : 11 + 20 * R();
    if (R() < 0.5) [hx, hz] = [hz, hx];
    const style = ((R() * 4) | 0) + (R() < 0.28 ? 4 : 0);
    if (H > 150 && R() < 0.65) {   // stepped: each tier set back from the one below
      detail(u, v, 0, hx, H * 0.52, hz, style & 3, false); detail(u, v, H * 0.52, hx * 0.76, H * 0.3, hz * 0.76, style & 3, false); detail(u, v, H * 0.82, hx * 0.5, H * 0.18, hz * 0.5, style, true);
    } else detail(u, v, 0, hx, H, hz, style, true);
  }
  // the ring wall, broken in places
  const n = 28, wr = r * 0.95;
  for (let k2 = 0; k2 < n; k2++) {
    if (R() < 0.22) continue;
    const a = (k2 + 0.5) / n * Math.PI * 2, len = Math.PI * 2 * wr / n * 0.52;
    const u = Math.cos(a) * wr, v = Math.sin(a) * wr, wx = s[0] + c * u + sn * v, wz = s[1] - sn * u + c * v;
    out.push([wx, base - 2, wz, len, 22 + 14 * R(), 3.5, yaw + a + Math.PI / 2, ((R() * 4) | 0) + (R() < 0.5 ? 4 : 0)]);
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

