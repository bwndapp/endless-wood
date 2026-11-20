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
// both levels for one square, and the buffers to hand over without copying
function packLevels(data, n, nSolid) {
  // (the far level of detail is drawn from the same splats, one in three, on the graphics card)
  return { msg: { full: { data, count: n, nSolid }, sphere: solidSphere(data, nSolid) }, transfer: [data.buffer] };
}
