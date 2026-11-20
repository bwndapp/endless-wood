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
// ------------------------------------------------------------------ cities: one on some 1.4 km squares (and always one ahead of the start)
var CITY_CELL = 1400;
function citySite(seed, ix, iz) {
  const start = ix === 0 && iz === -1;
  if (!start && fhash(seed ^ 0xc17, ix, iz) > 0.5) return null;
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
  let d = Math.max(0, Math.min(1, (n - 0.3) * 2.8));
  const c = cityNear(seed, x, z);
  if (c) d *= 1 - 0.8 * (1 - smooth01(c[2] * 0.55, c[2] * 1.05, c[5]));
  return d;
}
/* A city's monoliths, as boxes [cx, baseY, cz, hx, height, hz, yaw, style]: a grid of colossal slabs and stepped towers, tallest at the
   middle, round one great central megastructure, inside a broken ring wall. style: material (0-3) + 4 if its top is ruined. */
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
  // the megastructure: a colossal stepped slab at the heart
  const mat0 = (R() * 4) | 0;
  put(0, 0, 0, 72, 330, 38, mat0); put(0, 0, 330, 54, 190, 28, mat0); put(0, 0, 520, 34, 110, 18, mat0);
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
      put(u, v, 0, hx, H * 0.52, hz, style & 3); put(u, v, H * 0.52, hx * 0.76, H * 0.3, hz * 0.76, style & 3); put(u, v, H * 0.82, hx * 0.5, H * 0.18, hz * 0.5, style);
    } else put(u, v, 0, hx, H, hz, style);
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

// ------------------------------------------------------------------ the lumpiness of dug earth: 3D value noise in world space, so neighbouring bites
// share it and run together into one ragged hollow. digNoise is about -1..1; a bite of radius r takes out what lies within r * (1 + DIG_LUMP * digNoise).
var DIG_LUMP = 0.22;
function hash3(seed, x, y, z) {
  let h = (seed ^ Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(z | 0, 1442695041)) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
function vnoise3(seed, x, y, z) {
  const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z), u = x - ix, v = y - iy, w = z - iz;
  const su = u * u * (3 - 2 * u), sv = v * v * (3 - 2 * v), sw = w * w * (3 - 2 * w);
  const l = (a, b, t) => a + (b - a) * t;
  return l(l(l(hash3(seed, ix, iy, iz), hash3(seed, ix + 1, iy, iz), su), l(hash3(seed, ix, iy + 1, iz), hash3(seed, ix + 1, iy + 1, iz), su), sv),
           l(l(hash3(seed, ix, iy, iz + 1), hash3(seed, ix + 1, iy, iz + 1), su), l(hash3(seed, ix, iy + 1, iz + 1), hash3(seed, ix + 1, iy + 1, iz + 1), su), sv), sw);
}
function digNoise(seed, x, y, z) {
  return (vnoise3(seed ^ 0xd16, x * 0.9, y * 0.9, z * 0.9) - 0.5) * 1.35 + (vnoise3(seed ^ 0xd17, x * 2.7, y * 2.7, z * 2.7) - 0.5) * 0.6;
}
