// Worker for the islands overhead: the floating-city world's own recipe, lifted into the sky, with vines hanging down to the wood,
// and the shapes you can stand on and climb (island tops, plank bridges, ladders, vines) sent along with the splats.
importScripts('../ink.bundle.js', '../world.js', 'terrain.js', 'splatkit.js');
const ISLE_ALT = 55;
// the floating-city recipe was made as a diorama (walls up to your chest, trees no taller than you): grown to the wood's scale here.
// Everything it makes is scaled about the world's origin, so its squares come out ISLE_K times as far apart (the page is told).
const ISLE_K = 1.8;
let LIFT = ISLE_ALT;   // this square's height in the sky
const post = self.postMessage.bind(self);
let SEED = 0, JOB = null, WALK = null, LAST = null, LASTW = null, COL = null, LASTF = null, LASTREL = null, LASTRAMPS = null;
const _mb = makeBuilder;
makeBuilder = function () {
  const B = _mb.apply(this, arguments), fin = B.finish;
  B.relit(true);
  B.finish = meta => (LASTW = fin(meta));
  return B;
};
const _sculpt = KIT.sculpt;
KIT.sculpt = function (S0) {
  const S = _sculpt.call(this, S0);
  if (WALK && !COL) COL = KIT.solid.collect(S, { res: 0.3, band: 1 });
  return S;
};

// Bridges and ladders are made for a person, not for the diorama: built here so that, once grown by ISLE_K, the rails stand at
// waist height and the rungs are a step apart (the deck stays as it was, a comfortable two metres wide once grown)
self.plankBridge = function (S, B, a, b, lights) {
  const K = ISLE_K, d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], L = Math.hypot(d[0], d[1], d[2]), dn = [d[0] / L, d[1] / L, d[2] / L];
  const sag = Math.min(2.2, L * 0.06), side = nrm(cross([0, 1, 0], d));
  const P = t => [a[0] + d[0] * t, a[1] + d[1] * t - sag * 4 * t * (1 - t), a[2] + d[2] * t];
  const deck = { r: [13, 14, 7], tex: (x, y, z) => { const u = (x - a[0]) * dn[0] + (y - a[1]) * dn[1] + (z - a[2]) * dn[2], k = u / 0.25 - Math.floor(u / 0.25); return k < 0.16 ? -1 : undefined; } };
  const M = Math.max(2, Math.ceil(L / 3));
  for (let k = 0; k < M; k++) {
    const p0 = P(k / M), p1 = P((k + 1) / M), c = [(p0[0] + p1[0]) / 2, (p0[1] + p1[1]) / 2, (p0[2] + p1[2]) / 2];
    const len = Math.hypot(p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]);
    S.box(c, [0.6, 0.05 / K, len / 2 + 0.04], deck, { ax: frameZ([p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]]), res: 0.07 });
  }
  const rail = 1.0 / K;
  for (const sg of [-1, 1]) {
    const pts = [];
    for (let k = 0; k <= 8; k++) { const p = P(k / 8); pts.push([p[0] + side[0] * 0.62 * sg, p[1] + rail - sag * 0.1 * Math.sin((k / 8) * Math.PI), p[2] + side[2] * 0.62 * sg]); }
    S.tube(pts, 0.022, 0.022, ROPE, { res: 0.018 });   // (fine dabs: a rope is only as thin as the splats it is made of)
  }
  const posts = Math.max(1, Math.round(L / 7));
  for (let k = 1; k <= posts; k++) {
    if (k % 2) continue;
    const p = P(k / (posts + 1)), sg = k % 4 ? 1 : -1;
    lantern(S, p[0] + side[0] * 0.62 * sg, p[1], p[2] + side[2] * 0.62 * sg, 1.3 / K);
    if (lights.length < 4) lights.push({ p: [p[0], p[1] + 1.2 / K, p[2]], r: 2.4, s: 0.4 });
  }
};
self.ladder = function (S, x, y0, z, y1, yaw) {
  const K = ISLE_K, fr = frameYaw(yaw), U = fr[0], top = y1 + 0.7, cy = (y0 + top) / 2, half = 0.3 / K, step = 0.35 / K;
  const mat = { r: [13, 14, 7], tex: (px, py, pz) => {
    const u = Math.abs((px - x) * U[0] + (pz - z) * U[2]), v = py - y0, k = v / step - Math.floor(v / step);
    return u > half * 0.8 || (k < 0.22 && v > 0.1) ? undefined : -1;
  } };
  S.box([x, cy, z], [half, (top - y0) / 2, 0.05 / K], mat, { ax: fr, res: 0.04 });
};
// note what is built that can be walked on or climbed
const _plank = plankBridge;
plankBridge = function (S, B, a, b, lights) { if (WALK) WALK.bridges.push([a.slice(), b.slice()]); return _plank(S, B, a, b, lights); };
const _ladder = ladder;
ladder = function (S, x, y0, z, y1, yaw) { if (WALK) WALK.ladders.push([x, z, y0, y1 + 0.7]); return _ladder(S, x, y0, z, y1, yaw); };
// the rock each island is made of: its domes (ellipsoids) are what you walk on
const _rock = rockBody;
rockBody = function (S, B, o) {
  const ball = S.ball, got = [];
  S.ball = function (c, r) { const R = Array.isArray(r) ? r : [r, r, r]; got.push([c[0], c[1], c[2], R[0], R[1], R[2]]); return ball.apply(this, arguments); };
  try { return _rock(S, B, o); } finally { S.ball = ball; if (WALK) WALK.domes.push(...got); }
};
// houses, towers and lighthouses are solid: note the first (main) shape each is built from
function firstShape(fnName, method, note) {
  const orig = self[fnName];
  self[fnName] = function (S) {
    const m = S[method]; let first = true;
    S[method] = function () { if (first && WALK) { first = false; note(arguments); } return m.apply(this, arguments); };
    try { return orig.apply(this, arguments); } finally { S[method] = m; }
  };
}
firstShape('house', 'box', ([c, h, , o]) => { const U = o.ax[0], W = o.ax[2]; WALK.solids.push([0, c[0], c[1], c[2], U[0], U[2], W[0], W[2], h[0], h[1], h[2]]); });
firstShape('tower', 'lathe', ([c, h, rf]) => WALK.solids.push([1, c[0], c[1], c[2], 0, 0, 0, 0, Array.isArray(rf) ? rf[0] : rf, h, 0]));
firstShape('lighthouse', 'lathe', ([c, h, rf]) => WALK.solids.push([1, c[0], c[1], c[2], 0, 0, 0, 0, Array.isArray(rf) ? rf[0] : rf, h, 0]));
firstShape('tree', 'tube', ([pts, r0]) => WALK.solids.push([1, pts[0][0], pts[0][1], pts[0][2], 0, 0, 0, 0, Math.max(0.5, r0 * 4.5), 3.5, 0]));
// buildings are laid with a finer brush than the rock they stand on (a dab is res * 0.46 across, so a coarse brush rounds every
// corner into a pill and a window into a blob); set by the page (bres), 1 = as the diorama made them
for (const fn of ['house', 'tower', 'lighthouse', 'ruin', 'plankBridge', 'ladder', 'lantern']) {
  const orig = self[fn];
  self[fn] = function () { const was = self.BRUSH; self.BRUSH = self.BRES || 1; try { return orig.apply(this, arguments); } finally { self.BRUSH = was; } };
}
const _build = buildCell;
buildCell = function (seed, cx, cz) {
  WALK = { bridges: [], ladders: [], domes: [], solids: [] };
  COL = null;
  const r = _build(seed, cx, cz);
  LASTREL = LASTW.rel; LASTRAMPS = LASTW.ramps;
  LASTF = COL ? COL.pack() : null;
  COL = null;
  WALK.islands = cellIslands(seed, cx, cz).map(o => ({ x: o.p[0], z: o.p[2], r: o.r, top: o.p[1] + 0.55 * o.s }));
  LAST = WALK; WALK = null;
  return r;
};
const _onmsg = self.onmessage;
// (the close-up bake is finer than before, so growing the islands does not coarsen it)
self.onmessage = e => { SEED = e.data.seed >>> 0; JOB = e.data; self.ISLE_OFF = e.data.job === 'cell' ? [e.data.cx * CELL, e.data.cz * CELL] : null; self.RES_MUL = e.data.hi ? 0.4 : 1; self.BRES = e.data.bres || 1; _onmsg(e); };

// lift a square into the sky, drop its cloud-sea mist (it would hide the islands from below), solids first; warm lamps flicker
function lift(data, n, rel) {
  const keep = [];
  for (let i = 0; i < n; i++) if (!(data[i * 16 + 3] < 1 && data[i * 16 + 1] < -10)) keep.push(i);
  let nSolid = 0;
  for (const i of keep) if (data[i * 16 + 3] >= 1) nSolid++;
  const out = new Float32Array(keep.length * 16), orel = new Float32Array(keep.length * 8);
  let a = 0, b = nSolid;
  for (const i of keep) {
    const at = data[i * 16 + 3] >= 1 ? a++ : b++, o = at * 16;
    out.set(data.subarray(i * 16, i * 16 + 16), o);
    if (rel) orel.set(rel.subarray(i * 8, i * 8 + 8), at * 8);
    // grown and lifted: position by K, shape (covariance) by K squared; sway pivots and falling distances with them
    out[o] *= ISLE_K; out[o + 1] = out[o + 1] * ISLE_K + LIFT; out[o + 2] *= ISLE_K;
    for (const c of [4, 5, 6, 8, 9, 10]) out[o + c] *= ISLE_K * ISLE_K;
    const kk = Math.round(out[o + 11]) % 16;
    if (kk === 14) out[o + 15] = out[o + 15] * ISLE_K + LIFT;
    else if (kk === 2) out[o + 14] *= ISLE_K;
    const kr = Math.round(out[o + 11]), pk = Math.round(out[o + 7]), cr = pk & 255, cg = (pk >> 8) & 255, cb = pk >> 16;
    if (kr & 32 && cr > 220 && cg > 150 && cb < 170 && kr % 16 === 0) { out[o + 11] = kr + 13; out[o + 12] = Math.random() * 6.28; out[o + 13] = 7 + Math.random() * 6; }
  }
  return { data: out, rel: orel, count: keep.length, nSolid };
}

// vines: over the lip of some islands and down to the forest floor, thick enough to climb
function vines(walk, cx, cz, OX, OZ) {
  const B = makeBuilder((SEED ^ Math.imul(cx, 73856093) ^ Math.imul(cz, 19349663) ^ 0x51ed) >>> 0, PAL), S = KIT.sculpt(makeSculpt(B));
  S.sun = B.norm([0.85, 0.32, 0.55]);
  S.amb = 0.25;
  const STEM = { r: [9, 10, 26, 11] }, LEAF = { r: [9, 26, 27, 12] }, list = [];
  for (const o of walk.islands) {
    if (B.R() > 0.55) continue;
    const a = B.R() * 6.28, ca = Math.cos(a), sa = Math.sin(a);
    const top = o.top + LIFT, x = o.x + ca * (o.r + 0.35), z = o.z + sa * (o.r + 0.35), g = groundH(SEED, x + OX, z + OZ);
    if (top - g < 8) continue;
    const sway = t => [Math.sin(t * 9 + a) * Math.sin(t * Math.PI) * 0.25, Math.cos(t * 7 + a) * Math.sin(t * Math.PI) * 0.25];
    // over the edge, then down in a slow sway
    const pts = [[o.x + ca * o.r * 0.8, top + 0.05, o.z + sa * o.r * 0.8], [o.x + ca * (o.r + 0.2), top - 0.1, o.z + sa * (o.r + 0.2)]];
    const n = Math.ceil((top - g) / 4);
    for (let k = 1; k <= n; k++) { const t = k / n, [dx, dz] = sway(t); pts.push([x + dx, top - 0.3 - (top - 0.3 - g) * t, z + dz]); }
    S.tube(pts, 0.2, 0.15, STEM, { res: 0.13 });
    S.bake();
    for (let y = g + 0.6; y < top - 1; y += B.rr(0.7, 1.3)) {
      const t = (top - 0.3 - y) / (top - 0.3 - g), q = B.R() * 6.28, [dx, dz] = sway(t);
      S.ball([x + dx + Math.cos(q) * 0.3, y, z + dz + Math.sin(q) * 0.3], [0.24, 0.08, 0.16], LEAF, { res: 0.07 });
    }
    S.bake();
    list.push([x, z, g, top]);
  }
  const W = B.finish({});
  return { data: new Float32Array(W.data), rel: new Float32Array(W.rel), ramps: W.ramps, count: W.count, list };
}

self.postMessage = (m, transfer) => {
  if (m && m.type === 'cell') {
    const K = ISLE_K, CC = CELL * K, OX = JOB.cx * CC, OZ = JOB.cz * CC;   // (everything here is relative to the square until it is posted)
    LIFT = ISLE_ALT + Math.max(0, groundH(SEED, (JOB.cx + 0.5) * CC, (JOB.cz + 0.5) * CC));   // (over high ground, the islands float higher)
    const walk = LAST, cellW = { rel: LASTREL, ramps: LASTRAMPS }, l = lift(m.data, m.count, cellW.rel);
    const v = vines({ islands: walk.islands.map(o => ({ x: o.x * K, z: o.z * K, r: o.r * K, top: o.top * K })) }, JOB.cx, JOB.cz, OX, OZ);
    // the vines are solid: they go in after the island's solids, before its soft splats
    const all = new Float32Array((l.count + v.count) * 16);
    all.set(l.data.subarray(0, l.nSolid * 16), 0);
    all.set(v.data.subarray(0, v.count * 16), l.nSolid * 16);
    all.set(l.data.subarray(l.nSolid * 16, l.count * 16), (l.nSolid + v.count) * 16);
    // lighting records in the same order; the vines' ramps follow the square's
    const nr = cellW.ramps.length, rel = new Float32Array((l.count + v.count) * 8);
    rel.set(l.rel.subarray(0, l.nSolid * 8), 0);
    const vr = v.rel.slice();
    for (let i = 0; i < v.count; i++) if (vr[i * 8 + 7] && vr[i * 8] >= 0) vr[i * 8] += nr;
    rel.set(vr, l.nSolid * 8);
    rel.set(l.rel.subarray(l.nSolid * 8, l.count * 8), (l.nSolid + v.count) * 8);
    const pk = packSplats(all, l.count + v.count, l.nSolid + v.count, rel, rampTable(cellW.ramps.concat(v.ramps), PAL));
    if (LASTF) { LASTF.oy = LIFT; LASTF.k = K; LASTF.ox = OX; LASTF.oz = OZ; }
    { const P = pk.msg.pack; P.origin[0] += OX; P.origin[2] += OZ; P.sphere[0] += OX; P.sphere[2] += OZ; P.softOff = [OX, OZ]; }
    const Y = y => y * K + LIFT;
    const lifted = {
      islands: walk.islands.map(o => [o.x * K + OX, o.z * K + OZ, o.r * 0.9 * K, Y(o.top) + 0.08]),
      solids: walk.solids.map(q => { const r = q.slice(); r[1] = r[1] * K + OX; r[2] = Y(r[2]); r[3] = r[3] * K + OZ; r[8] *= K; r[9] *= K; r[10] *= K; return r; }),
      domes: walk.domes.map(([x, y, z, rx, ry, rz]) => [x * K + OX, Y(y), z * K + OZ, rx * K, ry * K, rz * K]),
      bridges: walk.bridges.map(([a, b]) => [a[0] * K + OX, Y(a[1]), a[2] * K + OZ, b[0] * K + OX, Y(b[1]), b[2] * K + OZ]),
      climbs: walk.ladders.map(([x, z, y0, y1]) => [x * K + OX, z * K + OZ, Y(y0), Y(y1)]).concat(v.list.map(q => [q[0] + OX, q[1] + OZ, q[2], q[3]]))
    };
    post(Object.assign({ type: 'cell', key: m.key, gen: m.gen, hi: !!JOB.hi, walk: lifted, shape: LASTF }, pk.msg), pk.transfer);
  } else {
    if (m && m.type === 'sky') m.cell *= ISLE_K;   // (its squares are that much farther apart now)
    post(m, transfer);
  }
};
