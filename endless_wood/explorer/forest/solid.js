// The shape of things, for walking: the page's side of ink-studio's K.solid (kq-solid.js). A field is bricks of 8x8x8 distance samples,
// one byte each, kept only near surfaces; F.oy (optional) says how far it was lifted after it was made.
const BR = 8, B3 = 512;
const key = (i, j, k) => (i + 4096) * 67108864 + (j + 4096) * 8192 + (k + 4096);
export function solidQuery(F) {
  const res0 = F.res, band = F.band, oy = F.oy || 0, ox = F.ox || 0, oz = F.oz || 0, k = F.k || 1, res = res0 * k, size = res0 * BR, idx = new Map(), deep = new Set(), vals = F.vals;
  let rad = 0;
  for (let i = 0; i < F.n; i++) {
    const a = F.keys[i * 3], b = F.keys[i * 3 + 1], c = F.keys[i * 3 + 2];
    idx.set(key(a, b, c), i * B3);
    rad = Math.max(rad, Math.hypot((Math.abs(a) + 1) * size, (Math.abs(b) + 1) * size, (Math.abs(c) + 1) * size) * k);
  }
  for (let i = 0; i < F.solid.length / 3; i++) deep.add(key(F.solid[i * 3], F.solid[i * 3 + 1], F.solid[i * 3 + 2]));
  const at = (a, e, f) => {
    const i = Math.floor(a / BR), j = Math.floor(e / BR), kb = Math.floor(f / BR), kk = key(i, j, kb), o = idx.get(kk);
    if (o === undefined) return deep.has(kk) ? -band : band;
    return (vals[o + ((a - i * BR) * BR + (e - j * BR)) * BR + (f - kb * BR)] / 127) * band;
  };
  const sdf = (x, y, z) => {
    y -= oy; x -= ox; z -= oz;
    // (a grown field: look it up where the point was before growing, and grow the distance back)
    const gx = x / res, gy = y / res, gz = z / res, a = Math.floor(gx), e = Math.floor(gy), f = Math.floor(gz), u = gx - a, v = gy - e, w = gz - f;
    const c00 = at(a, e, f) * (1 - u) + at(a + 1, e, f) * u, c10 = at(a, e + 1, f) * (1 - u) + at(a + 1, e + 1, f) * u;
    const c01 = at(a, e, f + 1) * (1 - u) + at(a + 1, e, f + 1) * u, c11 = at(a, e + 1, f + 1) * (1 - u) + at(a + 1, e + 1, f + 1) * u;
    return ((c00 * (1 - v) + c10 * v) * (1 - w) + (c01 * (1 - v) + c11 * v) * w) * k;
  };
  return { sdf, res, band, rad, oy };
}
// the first surface going down from y0 through a distance function (1e9: y0 is inside something; -1e9: nothing within depth)
export function marchFloor(sdf, x, z, y0, depth, res) {
  let y = y0, d = sdf(x, y, z);
  if (d < 0) return 1e9;
  const end = y0 - depth, step = res * 0.25;
  for (let i = 0; i < 160 && y > end; i++) {
    if (d < res * 0.12) {
      let lo = y, hi = y + Math.max(d, res * 0.5);
      for (let k = 0; k < 6; k++) { const m = (lo + hi) / 2; if (sdf(x, m, z) > 0) hi = m; else lo = m; }
      return (lo + hi) / 2;
    }
    y -= Math.max(d * 0.9, step);
    d = sdf(x, y, z);
  }
  return -1e9;
}
