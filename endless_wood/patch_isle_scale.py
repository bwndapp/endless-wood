import io
def patch(p, pairs):
    s = io.open(p, encoding="utf-8", newline="").read().replace("\r\n", "\n")
    for a, b in pairs:
        assert s.count(a) == 1, (p, s.count(a), a[:90]); s = s.replace(a, b)
    io.open(p, "w", encoding="utf-8", newline="\n").write(s)

patch(r"C:\Users\User\Documents\_ink\explorer\forest\isles_builder.js", [
("""const ISLE_ALT = 55;""", """const ISLE_ALT = 55;
// the floating-city recipe was made as a diorama (walls up to your chest, trees no taller than you): grown to the wood's scale here.
// Everything it makes is scaled about the world's origin, so its squares come out ISLE_K times as far apart (the page is told).
const ISLE_K = 1.8;"""),
("""self.RES_MUL = e.data.hi ? 0.5 : 1;""", """self.RES_MUL = e.data.hi ? 0.4 : 1;   // (the close-up bake is finer still, so growing does not coarsen it)"""),
("""    out.set(data.subarray(i * 16, i * 16 + 16), o);
    if (rel) orel.set(rel.subarray(i * 8, i * 8 + 8), at * 8);
    out[o + 1] += ISLE_ALT;
    if (Math.round(out[o + 11]) % 16 === 14) out[o + 15] += ISLE_ALT;   // sway pivots go up too""",
"""    out.set(data.subarray(i * 16, i * 16 + 16), o);
    if (rel) orel.set(rel.subarray(i * 8, i * 8 + 8), at * 8);
    // grown and lifted: position by K, shape (covariance) by K squared; sway pivots and falling distances with them
    out[o] *= ISLE_K; out[o + 1] = out[o + 1] * ISLE_K + ISLE_ALT; out[o + 2] *= ISLE_K;
    for (const c of [4, 5, 6, 8, 9, 10]) out[o + c] *= ISLE_K * ISLE_K;
    const kk = Math.round(out[o + 11]) % 16;
    if (kk === 14) out[o + 15] = out[o + 15] * ISLE_K + ISLE_ALT;
    else if (kk === 2) out[o + 14] *= ISLE_K;"""),
("""    const walk = LAST, cellW = { rel: LASTREL, ramps: LASTRAMPS }, l = lift(m.data, m.count, cellW.rel), v = vines(walk, JOB.cx, JOB.cz);""",
"""    const K = ISLE_K, walk = LAST, cellW = { rel: LASTREL, ramps: LASTRAMPS }, l = lift(m.data, m.count, cellW.rel);
    const v = vines({ islands: walk.islands.map(o => ({ x: o.x * K, z: o.z * K, r: o.r * K, top: o.top * K })) }, JOB.cx, JOB.cz);"""),
("""    if (LASTF) LASTF.oy = ISLE_ALT;
    const lifted = {
      islands: walk.islands.map(o => [o.x, o.z, o.r * 0.9, o.top + ISLE_ALT + 0.08]),
      solids: walk.solids.map(q => { const r = q.slice(); r[2] += ISLE_ALT; return r; }),
      domes: walk.domes.map(([x, y, z, rx, ry, rz]) => [x, y + ISLE_ALT, z, rx, ry, rz]),
      bridges: walk.bridges.map(([a, b]) => [a[0], a[1] + ISLE_ALT, a[2], b[0], b[1] + ISLE_ALT, b[2]]),
      climbs: walk.ladders.map(([x, z, y0, y1]) => [x, z, y0 + ISLE_ALT, y1 + ISLE_ALT]).concat(v.list)
    };""", """    if (LASTF) { LASTF.oy = ISLE_ALT; LASTF.k = K; }
    const Y = y => y * K + ISLE_ALT;
    const lifted = {
      islands: walk.islands.map(o => [o.x * K, o.z * K, o.r * 0.9 * K, Y(o.top) + 0.08]),
      solids: walk.solids.map(q => { const r = q.slice(); r[1] *= K; r[2] = Y(r[2]); r[3] *= K; r[8] *= K; r[9] *= K; r[10] *= K; return r; }),
      domes: walk.domes.map(([x, y, z, rx, ry, rz]) => [x * K, Y(y), z * K, rx * K, ry * K, rz * K]),
      bridges: walk.bridges.map(([a, b]) => [a[0] * K, Y(a[1]), a[2] * K, b[0] * K, Y(b[1]), b[2] * K]),
      climbs: walk.ladders.map(([x, z, y0, y1]) => [x * K, z * K, Y(y0), Y(y1)]).concat(v.list)
    };"""),
("""  } else post(m, transfer);
};""", """  } else {
    if (m && m.type === 'sky') m.cell *= ISLE_K;   // (its squares are that much farther apart now)
    post(m, transfer);
  }
};"""),
])
# the page's side of a shape: a field may have been grown (k) as well as lifted (oy)
patch(r"C:\Users\User\Documents\_ink\explorer\forest\solid.js", [
("""  const res = F.res, band = F.band, oy = F.oy || 0, size = res * BR,""", """  const res0 = F.res, band = F.band, oy = F.oy || 0, k = F.k || 1, res = res0 * k, size = res0 * BR,"""),
("""    rad = Math.max(rad, Math.hypot((Math.abs(a) + 1) * size, (Math.abs(b) + 1) * size, (Math.abs(c) + 1) * size));""",
"""    rad = Math.max(rad, Math.hypot((Math.abs(a) + 1) * size, (Math.abs(b) + 1) * size, (Math.abs(c) + 1) * size) * k);"""),
("""    return (vals[o + ((a - i * BR) * BR + (e - j * BR)) * BR + (f - k * BR)] / 127) * band;""",
"""    return (vals[o + ((a - i * BR) * BR + (e - j * BR)) * BR + (f - kb * BR)] / 127) * band;"""),
("""    const i = Math.floor(a / BR), j = Math.floor(e / BR), k = Math.floor(f / BR), kk = key(i, j, k), o = idx.get(kk);""",
"""    const i = Math.floor(a / BR), j = Math.floor(e / BR), kb = Math.floor(f / BR), kk = key(i, j, kb), o = idx.get(kk);"""),
("""  const sdf = (x, y, z) => {
    y -= oy;
    const gx = x / res, gy = y / res, gz = z / res,""", """  const sdf = (x, y, z) => {
    y -= oy;
    // (a grown field: look it up where the point was before growing, and grow the distance back)
    const gx = x / res, gy = y / res, gz = z / res,"""),
("""    return (c00 * (1 - v) + c10 * v) * (1 - w) + (c01 * (1 - v) + c11 * v) * w;
  };""", """    return ((c00 * (1 - v) + c10 * v) * (1 - w) + (c01 * (1 - v) + c11 * v) * w) * k;
  };"""),
])
print("isle scale ok")
