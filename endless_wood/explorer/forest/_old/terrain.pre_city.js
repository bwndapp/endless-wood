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
// rolling ground, with small bumps on top
function groundH(seed, x, z) {
  return (fbm2(seed, x * 0.017, z * 0.017, 4) - 0.5) * 18 + (fbm2(seed ^ 0x5bd1, x * 0.09, z * 0.09, 2) - 0.5) * 1.4;
}
// 0 is an open clearing, 1 is the thick of the wood
function forestDensity(seed, x, z) {
  const n = fbm2(seed ^ 0x2c1b, x * 0.016, z * 0.016, 3);
  return Math.max(0, Math.min(1, (n - 0.3) * 2.8));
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
