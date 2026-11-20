import io
p = r"C:\Users\User\Documents\_ink\explorer\forest\world.js"
s = io.open(p, encoding="utf-8", newline="").read().replace("\r\n", "\n")
def rep(a, b, cnt=1):
    global s
    assert s.count(a) == cnt, (s.count(a), a[:90]); s = s.replace(a, b)

# ---- prefabs keep their lighting records and, for what you can bump into, their shape
rep("""function sculptor(seed) {
  const B = makeBuilder(seed, PAL), S = KIT.sculpt(makeSculpt(B));
  S.sun = B.norm(SUN);""", """// leaf greens and pine needles: drawn, but you walk through them
const FOLIAGE = new Set([3, 4, 5, 6, 7, 8, 24, 25, 26]);
const isFoliage = p => { const r = (p.mat && p.mat.r) || []; return r.some(c => FOLIAGE.has(c)) || !!(p.mat && (p.mat.leaf || p.mat.blade || p.mat.em)); };
function sculptor(seed) {
  const B = makeBuilder(seed, PAL), S = KIT.sculpt(makeSculpt(B));
  B.relit(true);
  S.__solid = KIT.solid.collect(S, { res: 0.2, band: 0.6, skip: isFoliage });
  S.sun = B.norm(SUN);""")
rep("""function finishPrefab(B, S, crownFrom, info) {
  const W = B.finish({});
  return Object.assign({ data: new Float32Array(W.data), count: W.count, crown: crownFrom }, info);
}""", """function finishPrefab(B, S, crownFrom, info) {
  const W = B.finish({}), F = S.__solid.pack();
  return Object.assign({ data: new Float32Array(W.data), count: W.count, crown: crownFrom, rel: new Float32Array(W.rel), ramps: W.ramps, solid: F.n ? F : null }, info);
}""")

# ---- creatures: relit too (their ramps go with them)
rep("""  const W = B.finish({});
  return { data: new Float32Array(W.data), count: W.count };
}
const FUR =""", """  const W = B.finish({});
  return { data: new Float32Array(W.data), count: W.count, rel: new Float32Array(W.rel), ramps: W.ramps };
}
const FUR =""")
rep("""      const pk = packSplats(c.data, c.count, c.count);   // all solid""", """      const pk = packSplats(c.data, c.count, c.count, c.rel, rampTable(c.ramps, PAL));   // all solid""")

# ---- the library: one ramp list for every prefab (so a square needs only the one table)
rep("""  for (const [kind, n] of Object.entries(VARIANTS)) {
    LIB[kind] = [];
    for (let v = 0; v < n; v++) LIB[kind].push(MAKERS[kind](hashI(seed, v, kind.length, kind.charCodeAt(0))));
  }
  return LIB;""", """  const ids = new Map(), ramps = [];
  for (const [kind, n] of Object.entries(VARIANTS)) {
    LIB[kind] = [];
    for (let v = 0; v < n; v++) {
      const pf = MAKERS[kind](hashI(seed, v, kind.length, kind.charCodeAt(0)));
      const map = pf.ramps.map(r => { const k = r.join(','); if (!ids.has(k)) { ids.set(k, ramps.length); ramps.push(r); } return ids.get(k); });
      for (let i = 0; i < pf.count; i++) if (pf.rel[i * 8 + 7] && pf.rel[i * 8] >= 0) pf.rel[i * 8] = map[pf.rel[i * 8]];
      LIB[kind].push(pf);
    }
  }
  Object.defineProperty(LIB, 'ramps', { value: ramps });
  Object.defineProperty(LIB, 'rampRGB', { value: rampTable(ramps, PAL) });
  return LIB;""")

# ---- stamping: turned as well as stretched now that the light is not baked in; normals and shape turn with it
rep("""// stamp a prefab: stretched by (sx, sy, sz), moved to (x, y, z); a crown sways from crownY up
function stamp(B, pf, x, y, z, sx, sy, sz, phase) {
  const d = pf.data, n = pf.count;
  for (let i = 0; i < n; i++) {
    const o = i * 16, a = d[o + 3];
    const px = x + d[o] * sx, py = y + d[o + 1] * sy, pz = z + d[o + 2] * sz;
    B.raw(px, py, pz, a,
      d[o + 4] * sx * sx, d[o + 5] * sx * sy, d[o + 6] * sx * sz, d[o + 7], d[o + 8] * sy * sy, d[o + 9] * sy * sz, d[o + 10] * sz * sz,""",
"""// stamp a prefab: stretched by (sx, sy, sz), turned by yaw about its foot, moved to (x, y, z); a crown sways from crownY up
function stamp(B, pf, x, y, z, sx, sy, sz, phase, yaw) {
  const d = pf.data, n = pf.count, R = pf.rel, c = Math.cos(yaw || 0), s = Math.sin(yaw || 0);
  // M = Ry * diag(s): what a point of the prefab goes through; a shape (covariance) C becomes M C M^T
  const m00 = c * sx, m02 = s * sz, m20 = -s * sx, m22 = c * sz;
  for (let i = 0; i < n; i++) {
    const o = i * 16, a = d[o + 3];
    const lx = d[o], lz = d[o + 2];
    const px = x + m00 * lx + m02 * lz, py = y + d[o + 1] * sy, pz = z + m20 * lx + m22 * lz;
    const C00 = d[o + 4], C01 = d[o + 5], C02 = d[o + 6], C11 = d[o + 8], C12 = d[o + 9], C22 = d[o + 10];
    // rows of M: [m00 0 m02], [0 sy 0], [m20 0 m22]
    const a0 = m00 * C00 + m02 * C02, a1 = m00 * C01 + m02 * C12, a2 = m00 * C02 + m02 * C22;   // row 0 of M C
    const b0 = sy * C01, b1 = sy * C11, b2 = sy * C12;                                         // row 1
    const e0 = m20 * C00 + m22 * C02, e1 = m20 * C01 + m22 * C12, e2 = m20 * C02 + m22 * C22;   // row 2
    let lit = null;
    if (R && R[i * 8 + 7]) {
      let nx = R[i * 8 + 4] / sx, ny = R[i * 8 + 5] / sy, nz = R[i * 8 + 6] / sz;
      const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
      lit = [R[i * 8], R[i * 8 + 1], R[i * 8 + 2], R[i * 8 + 3], c * nx + s * nz, ny, -s * nx + c * nz];
    }
    B.lit = lit;
    B.raw(px, py, pz, a,
      a0 * m00 + a2 * m02, a1 * sy, a0 * m20 + a2 * m22, d[o + 7], b1 * sy, b0 * m20 + b2 * m22, e0 * m20 + e2 * m22,""")
rep("""      pf.crown >= 0 && i >= pf.crown ? y + pf.crownY * sy : d[o + 15]);
  }
}""", """      pf.crown >= 0 && i >= pf.crown ? y + pf.crownY * sy : d[o + 15]);
  }
  B.lit = null;
}""")

# ---- the float buffer keeps a lighting record for each splat (B.lit, set before laying it: [ramp or -2, t or ambient, gain, wrap, nx, ny, nz])
rep("""function makeOut() {
  let cap = 1 << 16, n = 0, buf = new Float32Array(cap * 16);
  const grow = () => { const nb = new Float32Array(cap * 32); nb.set(buf); buf = nb; cap *= 2; };
  return {
    raw(x, y, z, a, c00, c01, c02, pk, c11, c12, c22, k, ph, sp, rg, ex) {
      if (n >= cap) grow();
      const o = n * 16;""", """function makeOut() {
  let cap = 1 << 16, n = 0, buf = new Float32Array(cap * 16), rel = new Float32Array(cap * 8);
  const grow = () => { const nb = new Float32Array(cap * 32); nb.set(buf); buf = nb; const nr = new Float32Array(cap * 16); nr.set(rel); rel = nr; cap *= 2; };
  return {
    lit: null,
    raw(x, y, z, a, c00, c01, c02, pk, c11, c12, c22, k, ph, sp, rg, ex) {
      if (n >= cap) grow();
      const L = this.lit, r = n * 8;
      if (L) { rel[r] = L[0]; rel[r + 1] = L[1]; rel[r + 2] = L[2]; rel[r + 3] = L[3]; rel[r + 4] = L[4]; rel[r + 5] = L[5]; rel[r + 6] = L[6]; rel[r + 7] = 1; }
      else { rel[r] = -1; rel[r + 7] = 0; }
      const o = n * 16;""")
rep("""    count: () => n,
    take: () => buf.slice(0, n * 16)
  };
}""", """    count: () => n,
    take: () => buf.slice(0, n * 16),
    takeRel: () => rel.slice(0, n * 8)
  };
}""")

# ---- a square: the ground lit by whatever sun there is (its own colour, the canopy's shade kept only as less sky light)
rep("""  const trees = cellTrees(seed, cx, cz), shade = [];
  for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++)
    for (const t of dx || dz ? cellTrees(seed, cx + dx, cz + dz) : trees) {
      const pf = lib[t.kind][t.v % lib[t.kind].length];
      if (!pf.shadowR) continue;
      const hc = pf.crownY * t.s + pf.shadowR * 0.6;
      shade.push([t.x - (S[0] / S[1]) * hc, t.z - (S[2] / S[1]) * hc, pf.shadowR * t.s * 0.85]);
    }""", """  const trees = cellTrees(seed, cx, cz), shade = [];
  for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++)
    for (const t of dx || dz ? cellTrees(seed, cx + dx, cz + dz) : trees) {
      const pf = lib[t.kind][t.v % lib[t.kind].length];
      if (!pf.shadowR) continue;
      shade.push([t.x, t.z, pf.shadowR * t.s * 0.95]);   // (the sky is hidden under a crown whatever the hour)
    }""")
rep("""    const lam = Math.max(0, n[0] * S[0] + n[1] * S[1] + n[2] * S[2]), sh = shadowAt(x, z);
    const light = 0.42 + 0.95 * lam * (1 - 0.8 * sh) + rr(-0.03, 0.03);
    let col = scl(base, light);
    if (sh < 0.2 && lam > 0.3) col = mixc(col, P255[30], 0.12);   // warm where the low sun gets through
    out.disc(x, y, z, n, 0.03, sp * 0.6, col, 1);""", """    const sh = shadowAt(x, z);
    out.lit = [-2, (0.42 + rr(-0.03, 0.03)) * (1 - 0.35 * sh), 0.95, 0, n[0], n[1], n[2]];
    out.disc(x, y, z, n, 0.03, sp * 0.6, base, 1);""")
rep("""  // trees
  for (const t of trees) {
    const pf = lib[t.kind][t.v % lib[t.kind].length], st = 1 + (R() - 0.5) * 0.25;
    stamp(out, pf, t.x, t.y, t.z, t.s * st, t.s, t.s / st, R() * 6.28);
  }""", """  out.lit = null;
  // trees, and the things you can bump into (with how each was placed, for the page to collide with)
  const solids = [], KINDS = Object.keys(VARIANTS);
  const put = (kind, v, x, y, z, sx, sy, sz, ph, yaw) => {
    const pf = lib[kind][v];
    stamp(out, pf, x, y, z, sx, sy, sz, ph, yaw);
    if (pf.solid) solids.push([KINDS.indexOf(kind), v, x, y, z, sx, sy, sz, yaw]);
  };
  for (const t of trees) {
    const v = t.v % lib[t.kind].length, st = 1 + (R() - 0.5) * 0.25;
    t.yaw = R() * 6.28;
    put(t.kind, v, t.x, t.y, t.z, t.s * st, t.s, t.s / st, R() * 6.28, t.yaw);
  }""")
rep("""    const pf = lib[kind][(R() * lib[kind].length) | 0], s = rr(0.7, 1.3), st = 1 + (R() - 0.5) * 0.4;
    stamp(out, pf, x, y, z, s * st, s, s / st, R() * 6.28);
  }
  for (const t of trees) if (R() < 0.18) { const a = R() * 6.28, pf = lib.shrooms[(R() * 3) | 0]; stamp(out, pf, t.x + Math.cos(a) * 0.7, groundH(seed, t.x, t.z), t.z + Math.sin(a) * 0.7, 1, 1, 1, 0); }""",
"""    const v = (R() * lib[kind].length) | 0, s = rr(0.7, 1.3), st = 1 + (R() - 0.5) * 0.4;
    put(kind, v, x, y, z, s * st, s, s / st, R() * 6.28, R() * 6.28);
  }
  for (const t of trees) if (R() < 0.18) { const a = R() * 6.28; put('shrooms', (R() * 3) | 0, t.x + Math.cos(a) * 0.7, groundH(seed, t.x, t.z), t.z + Math.sin(a) * 0.7, 1, 1, 1, 0, R() * 6.28); }""")
rep("""    const c = flower ? P255[[32, 33, 8, 28, 33][(R() * 5) | 0]] : scl(mixc(P255[15], P255[16], R()), 0.75 + 0.5 * (1 - sh));
    out.disc(""", """    const c = flower ? P255[[32, 33, 8, 28, 33][(R() * 5) | 0]] : mixc(P255[15], P255[16], R());
    out.lit = flower ? [-2, 0.62, 0.55, 0, 0, 1, 0] : [-2, 0.62 * (1 - 0.3 * sh), 0.6, 0, 0, 1, 0];
    out.disc(""")
rep("""  // dusk air: fireflies in the open""", """  out.lit = null;
  // dusk air: fireflies in the open""")
# solids first: the records move with their splats
rep("""  const data = out.take(), N = out.count();
  let nSolid = 0;
  for (let i = 0; i < N; i++) if (data[i * 16 + 3] >= 1) nSolid++;
  const res = new Float32Array(N * 16);
  let a = 0, b = nSolid;
  for (let i = 0; i < N; i++) { const at = data[i * 16 + 3] >= 1 ? a++ : b++; res.set(data.subarray(i * 16, i * 16 + 16), at * 16); }
  return { data: res, count: N, nSolid, trees: trees.map(t => [t.x, t.z, lib[t.kind][t.v % lib[t.kind].length].trunkR * t.s]) };""",
"""  const data = out.take(), rel0 = out.takeRel(), N = out.count();
  let nSolid = 0;
  for (let i = 0; i < N; i++) if (data[i * 16 + 3] >= 1) nSolid++;
  const res = new Float32Array(N * 16), rel = new Float32Array(N * 8);
  let a = 0, b = nSolid;
  for (let i = 0; i < N; i++) { const at = data[i * 16 + 3] >= 1 ? a++ : b++; res.set(data.subarray(i * 16, i * 16 + 16), at * 16); rel.set(rel0.subarray(i * 8, i * 8 + 8), at * 8); }
  return { data: res, rel, count: N, nSolid, solids, trees: trees.map(t => [t.x, t.z, lib[t.kind][t.v % lib[t.kind].length].trunkR * t.s]) };""")

# ---- messages: ramps go with every square; the prefab shapes go once, with 'warm'
rep("""  } else if (m.job === 'warm') {
    library(seed);
    self.postMessage({ type: 'warm' });""", """  } else if (m.job === 'warm') {
    const lib = library(seed), shapes = {};
    for (const kind of Object.keys(VARIANTS)) shapes[kind] = lib[kind].map(pf => pf.solid);
    self.postMessage({ type: 'warm', shapes, kinds: Object.keys(VARIANTS) });""")
rep("""    const r = buildCell(seed, m.cx, m.cz);
    const pk = packSplats(r.data, r.count, r.nSolid);
    self.postMessage(Object.assign({ type: 'cell', key: m.key, gen: m.gen, trees: r.trees }, pk.msg), pk.transfer);""",
"""    const r = buildCell(seed, m.cx, m.cz);
    const pk = packSplats(r.data, r.count, r.nSolid, r.rel, library(seed).rampRGB);
    self.postMessage(Object.assign({ type: 'cell', key: m.key, gen: m.gen, trees: r.trees, solids: r.solids }, pk.msg), pk.transfer);""")
io.open(p, "w", encoding="utf-8", newline="\n").write(s)
print("forest world ok")
