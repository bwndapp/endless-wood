/* Shared by the bake workers: turning one baked square into what the page uploads as it is.
   A square goes out as its solid splats (packed, 32 bytes each), its soft ones (16 floats), a bounding sphere round its solids,
   and the colour ramps its relightable splats are lit from. */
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
// a unit normal in 16 bits, octahedral (the same as ink-studio's K.relit.oct)
function octN(nx, ny, nz) {
  const a = Math.abs(nx) + Math.abs(ny) + Math.abs(nz) || 1;
  let u = nx / a, v = nz / a;
  if (ny < 0) { const u0 = u; u = (1 - Math.abs(v)) * (u0 >= 0 ? 1 : -1); v = (1 - Math.abs(u0)) * (v >= 0 ? 1 : -1); }
  return (Math.max(0, Math.min(255, Math.round((u * 0.5 + 0.5) * 255)))) | (Math.max(0, Math.min(255, Math.round((v * 0.5 + 0.5) * 255))) << 8);
}
const q10 = r => Math.max(0, Math.min(1023, Math.round((Math.max(-1, Math.min(1, r)) * 0.5 + 0.5) * 1023)));
/* Ramps as the page keeps them: 16 colours a ramp (RGBA, A = how many it really has), from a list of palette indices and the palette */
function rampTable(ramps, palHex) {
  const out = new Uint8Array(Math.max(1, ramps.length) * 64);
  ramps.forEach((r, i) => {
    for (let k = 0; k < 16; k++) {
      const h = palHex[r[Math.min(k, r.length - 1)]] || 0, o = (i * 16 + k) * 4;
      out[o] = (h >> 16) & 255; out[o + 1] = (h >> 8) & 255; out[o + 2] = h & 255; out[o + 3] = Math.min(16, r.length);
    }
  });
  return out;
}
/* A square as the page stores it. Solids in 8 numbers each:
     0  position x, y          (half floats, from the centre of the square's solids)
     1  position z, alpha      (half)
     2  light: kind (bits 24-27), no-haze (28), wrapped light (29), mode (30-31):
          mode 0  plain colour, rgb in bits 0-23
          mode 1  on a ramp: ramp (0-10), base t (11-19: t = q / 511 * 3 - 1), sun gain (20-23: q / 10)
          mode 2  its own colour lit plainly: rgb555 (0-14), ambient (15-19: q / 31), sun gain (20-23: q / 10)
     3  shape: c00, c11        (half)
     4  shape: c22 (half), the surface normal (octahedral, 16 bits)
     5  shape: the three correlations c01/sqrt(c00 c11), c02/.., c12/.. in 10 bits each
     6  motion: phase, speed   (half)
     7  motion: range, extra   (half; a swaying splat's pivot is kept relative to its own height)
   rel (optional): eight numbers a splat, as ink-studio's builder keeps them: [ramp, base t, gain, wrap, nx, ny, nz, ok];
   ramp -2 asks for mode 2 (base t then the ambient). Soft splats are few and keep their 16 floats. */
function packSplats(data, n, nSolid, rel, rampsRGB) {
  const sphere = solidSphere(data, nSolid), ox = sphere[0], oy = sphere[1], oz = sphere[2], S = new Uint32Array(nSolid * 8);
  let relit = 0;
  for (let i = 0; i < nSolid; i++) {
    const o = i * 16, q = i * 8, kraw = Math.round(data[o + 11]), kind = kraw % 16, pk = Math.round(data[o + 7]) & 0xffffff;
    const c00 = data[o + 4], c11 = data[o + 8], c22 = data[o + 10];
    S[q] = toHalf(data[o] - ox) | (toHalf(data[o + 1] - oy) << 16);
    S[q + 1] = toHalf(data[o + 2] - oz) | (toHalf(data[o + 3]) << 16);
    let w = (kind << 24) | (kraw & 32 ? 1 << 28 : 0), nrm = 0;
    const r = rel ? i * 8 : -1;
    if (rel && rel[r + 7] && rel[r] >= 0 && !(kraw & 32)) {
      w |= (rel[r] & 2047) | (Math.max(0, Math.min(511, Math.round((rel[r + 1] + 1) / 3 * 511))) << 11) | (Math.max(0, Math.min(15, Math.round(rel[r + 2] * 10))) << 20) | (rel[r + 3] < 0 ? 1 << 29 : 0) | (1 << 30);
      nrm = octN(rel[r + 4], rel[r + 5], rel[r + 6]);
      relit++;
    } else if (rel && rel[r + 7] && rel[r] === -2 && !(kraw & 32)) {
      const R = pk & 255, G = (pk >> 8) & 255, B = (pk >> 16) & 255;
      w |= ((R >> 3) << 10 | (G >> 3) << 5 | (B >> 3)) | (Math.max(0, Math.min(31, Math.round(rel[r + 1] * 31))) << 15) | (Math.max(0, Math.min(15, Math.round(rel[r + 2] * 10))) << 20) | (2 << 30);
      nrm = octN(rel[r + 4], rel[r + 5], rel[r + 6]);
      relit++;
    } else w |= pk;
    S[q + 2] = w >>> 0;
    S[q + 3] = toHalf(c00) | (toHalf(c11) << 16);
    S[q + 4] = (toHalf(c22) | (nrm << 16)) >>> 0;
    const s01 = Math.sqrt(Math.max(1e-12, c00 * c11)), s02 = Math.sqrt(Math.max(1e-12, c00 * c22)), s12 = Math.sqrt(Math.max(1e-12, c11 * c22));
    S[q + 5] = (q10(data[o + 5] / s01) | (q10(data[o + 6] / s02) << 10) | (q10(data[o + 9] / s12) << 20)) >>> 0;
    S[q + 6] = toHalf(data[o + 12]) | (toHalf(data[o + 13]) << 16);
    S[q + 7] = (toHalf(data[o + 14]) | (toHalf(kind === 14 ? data[o + 15] - data[o + 1] : data[o + 15]) << 16)) >>> 0;
  }
  const soft = data.slice(nSolid * 16, n * 16), ramps = rampsRGB || new Uint8Array(64);
  return { msg: { pack: { solid: S, nSolid, soft, nSoft: n - nSolid, origin: [ox, oy, oz], sphere, ramps, nRamps: ramps.length / 64, relit } }, transfer: [S.buffer, soft.buffer] };
}
