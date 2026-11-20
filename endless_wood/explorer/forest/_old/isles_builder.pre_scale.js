// Worker for the islands overhead: the floating-city world's own recipe, lifted into the sky, with vines hanging down to the wood,
// and the shapes you can stand on and climb (island tops, plank bridges, ladders, vines) sent along with the splats.
importScripts('../ink.bundle.js', '../world.js', 'terrain.js', 'splatkit.js');
const ISLE_ALT = 55;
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
self.onmessage = e => { SEED = e.data.seed >>> 0; JOB = e.data; self.RES_MUL = e.data.hi ? 0.5 : 1; _onmsg(e); };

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
    out[o + 1] += ISLE_ALT;
    if (Math.round(out[o + 11]) % 16 === 14) out[o + 15] += ISLE_ALT;   // sway pivots go up too
    const kr = Math.round(out[o + 11]), pk = Math.round(out[o + 7]), cr = pk & 255, cg = (pk >> 8) & 255, cb = pk >> 16;
    if (kr & 32 && cr > 220 && cg > 150 && cb < 170 && kr % 16 === 0) { out[o + 11] = kr + 13; out[o + 12] = Math.random() * 6.28; out[o + 13] = 7 + Math.random() * 6; }
  }
  return { data: out, rel: orel, count: keep.length, nSolid };
}

// vines: over the lip of some islands and down to the forest floor, thick enough to climb
function vines(walk, cx, cz) {
  const B = makeBuilder((SEED ^ Math.imul(cx, 73856093) ^ Math.imul(cz, 19349663) ^ 0x51ed) >>> 0, PAL), S = KIT.sculpt(makeSculpt(B));
  S.sun = B.norm([0.85, 0.32, 0.55]);
  S.amb = 0.25;
  const STEM = { r: [9, 10, 26, 11] }, LEAF = { r: [9, 26, 27, 12] }, list = [];
  for (const o of walk.islands) {
    if (B.R() > 0.55) continue;
    const a = B.R() * 6.28, ca = Math.cos(a), sa = Math.sin(a);
    const top = o.top + ISLE_ALT, x = o.x + ca * (o.r + 0.35), z = o.z + sa * (o.r + 0.35), g = groundH(SEED, x, z);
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
    const walk = LAST, cellW = { rel: LASTREL, ramps: LASTRAMPS }, l = lift(m.data, m.count, cellW.rel), v = vines(walk, JOB.cx, JOB.cz);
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
    if (LASTF) LASTF.oy = ISLE_ALT;
    const lifted = {
      islands: walk.islands.map(o => [o.x, o.z, o.r * 0.9, o.top + ISLE_ALT + 0.08]),
      solids: walk.solids.map(q => { const r = q.slice(); r[2] += ISLE_ALT; return r; }),
      domes: walk.domes.map(([x, y, z, rx, ry, rz]) => [x, y + ISLE_ALT, z, rx, ry, rz]),
      bridges: walk.bridges.map(([a, b]) => [a[0], a[1] + ISLE_ALT, a[2], b[0], b[1] + ISLE_ALT, b[2]]),
      climbs: walk.ladders.map(([x, z, y0, y1]) => [x, z, y0 + ISLE_ALT, y1 + ISLE_ALT]).concat(v.list)
    };
    post(Object.assign({ type: 'cell', key: m.key, gen: m.gen, hi: !!JOB.hi, walk: lifted, shape: LASTF }, pk.msg), pk.transfer);
  } else post(m, transfer);
};
