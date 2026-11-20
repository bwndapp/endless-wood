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
