/* Shared by the bake workers: turning one baked square into what the page uploads as it is.
   A square goes out as two levels of detail, each with solid splats first, and a bounding sphere round its solids. */
function lodThin(data, n, nSolid, keepEvery, grow) {
  const keep = Math.ceil(nSolid / keepEvery), out = new Float32Array((keep + n - nSolid) * 16);
  let k = 0;
  for (let i = 0; i < nSolid; i += keepEvery) {
    out.set(data.subarray(i * 16, i * 16 + 16), k * 16);
    const o = k * 16;
    out[o + 4] *= grow; out[o + 5] *= grow; out[o + 6] *= grow; out[o + 8] *= grow; out[o + 9] *= grow; out[o + 10] *= grow;
    k++;
  }
  out.set(data.subarray(nSolid * 16, n * 16), k * 16);
  return { data: out, count: k + n - nSolid, nSolid: k };
}
function solidSphere(data, nSolid) {
  let x0 = 1e9, y0 = 1e9, z0 = 1e9, x1 = -1e9, y1 = -1e9, z1 = -1e9;
  for (let i = 0; i < nSolid; i += 5) {
    const o = i * 16, x = data[o], y = data[o + 1], z = data[o + 2];
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; if (z < z0) z0 = z; if (z > z1) z1 = z;
  }
  if (x1 < x0) return [0, 0, 0, 0];
  return [(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, Math.hypot(x1 - x0, y1 - y0, z1 - z0) / 2 + 4];
}
// float -> half float bits (round to nearest)
const _hf = new Float32Array(1), _hu = new Uint32Array(_hf.buffer);
function toHalf(v) {
  _hf[0] = v;
  const x = _hu[0], s = (x >>> 16) & 0x8000, m = x & 0x7fffff;
  let e = ((x >>> 23) & 0xff) - 112;
  if (e <= 0) { if (e < -10) return s; return s | (((m | 0x800000) >> (1 - e)) + 0x1000) >> 13; }
  if (e >= 31) return s | 0x7c00;
  return (s | (e << 10)) + ((m + 0x1000) >> 13);
}
/* A square as the page stores it. Solids (the great majority) in 8 numbers each: position as half floats from the centre of
   the square's solids, alpha, colour with kind and the no-haze flag, the shape (covariance) and the motion in half floats.
   Soft splats are few, and drawn from one sorted list for every square, so they keep their 16 floats. */
function packSplats(data, n, nSolid) {
  const sphere = solidSphere(data, nSolid), ox = sphere[0], oy = sphere[1], oz = sphere[2], S = new Uint32Array(nSolid * 8);
  for (let i = 0; i < nSolid; i++) {
    const o = i * 16, q = i * 8, kraw = Math.round(data[o + 11]), kind = kraw % 16;
    S[q] = toHalf(data[o] - ox) | (toHalf(data[o + 1] - oy) << 16);
    S[q + 1] = toHalf(data[o + 2] - oz) | (toHalf(data[o + 3]) << 16);
    S[q + 2] = (Math.round(data[o + 7]) & 0xffffff) | (kind << 24) | (kraw & 32 ? 1 << 28 : 0);
    S[q + 3] = toHalf(data[o + 4]) | (toHalf(data[o + 5]) << 16);
    S[q + 4] = toHalf(data[o + 6]) | (toHalf(data[o + 8]) << 16);
    S[q + 5] = toHalf(data[o + 9]) | (toHalf(data[o + 10]) << 16);
    S[q + 6] = toHalf(data[o + 12]) | (toHalf(data[o + 13]) << 16);
    S[q + 7] = toHalf(data[o + 14]) | (toHalf(kind === 14 ? data[o + 15] - data[o + 1] : data[o + 15]) << 16);
  }
  const soft = data.slice(nSolid * 16, n * 16);
  return { msg: { pack: { solid: S, nSolid, soft, nSoft: n - nSolid, origin: [ox, oy, oz], sphere } }, transfer: [S.buffer, soft.buffer] };
}
