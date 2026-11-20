/* An endless sky of floating islands, cities and villages, sculpted with ink-studio and baked to splats.
   Runs in a web worker after ink.bundle.js (makeBuilder, makeSculpt, KIT).

   The plane is cut into CELL x CELL squares. What is in a square depends only on the seed and the square's coordinates,
   so any square can be baked on its own, by any worker, in any order, and always comes out the same.
   A slow noise over the squares decides the district: city (stacked tiers, houses, towers, plank bridges, ladders),
   village (a few homes, rope bridges, lanterns) or wild (big organic rocks, groves, ruins, waterfalls, stepping stones). */

const PAL = [
  0x120e26, 0x221a3e, 0x34285a, 0x553a70, 0x84507f, 0xc06a88, 0xee9a8a, 0xffcaa0, // 0-7 night -> dusk -> peach
  0xfff2d8, 0x2b3a3c, 0x3e684c, 0x6ea262, 0xb7d87a, 0x46303a, 0x7a4e4a, 0xd9568c, // 8 moon, 9-12 grass, 13-14 bark/wood, 15 blossom deep
  0xff94b8, 0xffd4e2, 0xebe6ee, 0x9f97b6, 0xae3e52, 0xffd27a, 0x6a5a7c, 0x2a2036, // 16-17 blossom, 18-19 white, 20 roof, 21 lamp, 22-23 rock
  0xcbbba8, 0x8c7c7a, 0x3f7a4a, 0x8cc86a, 0xe0902e, 0xffd36a, 0x8a6fd0, 0xc8b4f4, // 24-25 stone, 26-27 leaf, 28-29 gold, 30-31 lavender
  0x6c4478, 0x9c5c86, 0xae6488, 0xd27c8a, 0xe08a8a, 0x48305e, 0x7fc4f0, 0xdaf2ff  // 32-37 dusk in-betweens, 38-39 water
];
const CELL = 70;

const ROCK = { r: [23, 1, 2, 22, 3, 4, 5] };
const BARK = { r: [13, 14] };
const WOOD = { r: [13, 14, 7] };
const ROPE = { r: [13, 14] };
const STONE = { r: [23, 2, 25, 24] };
const GLOW = { r: [21], em: true };
const WALLS = [{ r: [22, 19, 18] }, { r: [13, 14, 7] }, { r: [23, 25, 24] }, { r: [3, 32, 19] }];
const UNDER = { r: [23, 1, 2, 22, 3] };
const ROOFS = [{ r: [13, 20, 6] }, { r: [1, 3, 30] }, { r: [9, 26, 27] }, { r: [13, 28, 29] }];
const SPECIES = [{ r: [15, 16, 17] }, { r: [3, 30, 31] }, { r: [14, 28, 29] }, { r: [9, 26, 27] }];

// ------------------------------------------------------------------ little vector helpers
const nrm = v => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
// a frame (local x, y, z in world) whose z runs along dir and whose y is as near up as it can be
function frameZ(dir) {
  const W = nrm(dir);
  let U = cross([0, 1, 0], W);
  U = Math.hypot(U[0], U[1], U[2]) < 1e-4 ? [1, 0, 0] : nrm(U);
  return [U, cross(W, U), W];
}
// facing yaw, tipped by tilt about its own x axis (for roof slabs)
function frameYaw(yaw, tilt) {
  const c = Math.cos(tilt || 0), s = Math.sin(tilt || 0);
  const U = [Math.cos(yaw), 0, -Math.sin(yaw)], W = [Math.sin(yaw) * c, s, Math.cos(yaw) * c];
  return [U, cross(W, U), W];
}

function hash(seed, a, b, c) {
  let h = (seed ^ Math.imul(a | 0, 0x27d4eb2d) ^ Math.imul(b | 0, 0x165667b1) ^ Math.imul(c | 0, 0x9e3779b1)) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
}
const h01 = (seed, a, b, c) => hash(seed, a, b, c) / 4294967296;
// smooth value noise over squares: the shape of the districts
function districtNoise(seed, x, z) {
  const f = 1 / 5, gx = x * f, gz = z * f, ix = Math.floor(gx), iz = Math.floor(gz), u = gx - ix, v = gz - iz;
  const s = t => t * t * (3 - 2 * t), a = h01(seed, ix, iz, 7), b = h01(seed, ix + 1, iz, 7), c = h01(seed, ix, iz + 1, 7), d = h01(seed, ix + 1, iz + 1, 7);
  return (a + (b - a) * s(u)) * (1 - s(v)) + (c + (d - c) * s(u)) * s(v);
}
function district(seed, cx, cz) {
  const home = Math.hypot(cx, cz + 1);   // you start at the edge of a floating city, with villages round it
  if (home <= 1.5) return 'city';
  const n = districtNoise(seed, cx, cz) + (home <= 2.6 ? 0.25 : 0);
  return n > 0.62 ? 'city' : n > 0.46 ? 'village' : 'wild';
}

// ------------------------------------------------------------------ the islands of a square (cheap; neighbours are asked too)
function cellIslands(seed, cx, cz) {
  const B = makeBuilder(hash(seed, cx, cz, 1), PAL), kind = district(seed, cx, cz), out = [];
  const x0 = cx * CELL, z0 = cz * CELL;
  const fits = (p, r, tier) => !out.some(o => {
    const d = Math.hypot(o.p[0] - p[0], o.p[2] - p[2]);
    return o.tier === tier ? d < o.r + r + (kind === 'city' ? 2.5 : 5) : d < o.r + r + 1 && Math.abs(o.p[1] - p[1]) < 9;
  });
  if (cx === 0 && cz === 0) out.push({ p: [0, 0, 0], r: 4.2, s: 1.2, tier: 0, role: 'lighthouse', depth: 4 });
  const want = kind === 'city' ? 7 + ((B.R() * 4) | 0) : kind === 'village' ? 2 + ((B.R() * 3) | 0) : B.R() < 0.2 ? 0 : 1 + ((B.R() * 2) | 0);
  let tries = 0;
  while (out.length < want && tries++ < 120) {
    let s, tier, role;
    if (kind === 'city') { s = B.rr(1.0, 1.8); tier = (B.R() * 3) | 0; role = B.R() < 0.2 ? 'tower' : 'block'; }
    else if (kind === 'village') { s = B.rr(0.7, 1.3); tier = (B.R() * 2) | 0; role = B.R() < 0.65 ? 'homes' : 'garden'; }
    else { s = B.rr(0.8, 2.0); tier = (B.R() * 3) | 0; role = ['grove', 'grove', 'ruin', 'lone', 'falls'][(B.R() * 5) | 0]; }
    const r = 3.0 * s, m = r + 3;
    const base = kind === 'city' ? 2 : kind === 'village' ? 0 : -2;
    const p = [x0 + B.rr(m, CELL - m), base + tier * (kind === 'city' ? 9 : 10) + B.rr(-1, 1), z0 + B.rr(m, CELL - m)];
    if (!fits(p, r, tier)) continue;
    out.push({ p, r, s, tier, role, depth: kind === 'wild' ? 3.6 * s : kind === 'city' ? 1.7 * s : 2.4 * s, kind });
  }
  out.forEach((o, i) => (o.id = i));
  // (a worker may ask for everything relative to a square of its own: float32 then stays exact however far out the square is)
  const OF = self.ISLE_OFF;
  if (OF) for (const o of out) o.p = [o.p[0] - OF[0], o.p[1], o.p[2] - OF[1]];
  return out;
}

// ------------------------------------------------------------------ pieces
function rockBody(S, B, o) {
  const [x, y, z] = o.p, s = o.s, G = S.grp(0.5 * s), res = o.kind === 'wild' ? 0.26 * Math.max(1, s * 0.7) : o.kind === 'city' ? 0.46 : 0.32;
  const rx = o.r * B.rr(0.9, 1.1), rz = o.r * B.rr(0.9, 1.1);
  S.ball([x, y, z], [rx, 0.7 * s, rz], ROCK, Object.assign({ res, bump: [0.12 * s, 1.6 / s] }, G));
  // lobes round the rim make the outline less round
  const lobes = 2 + ((B.R() * 3) | 0);
  for (let k = 0; k < lobes; k++) {
    const a = B.R() * 6.28, d = o.r * B.rr(0.55, 0.85), lr = o.r * B.rr(0.35, 0.55);
    S.ball([x + Math.cos(a) * d, y - B.rr(0, 0.5) * s, z + Math.sin(a) * d], [lr, 0.65 * s, lr], ROCK, Object.assign({ res, bump: [0.12 * s, 1.6 / s] }, G));
  }
  // the underside: a tapering, lumpy stack that hangs down, deeper for wild rocks
  const dep = o.depth, steps = 4;
  let cxu = x, czu = z;
  for (let k = 0; k < steps; k++) {
    const t = (k + 1) / steps, rr = (1 - t * 0.78) * 0.78;
    cxu += B.rr(-0.35, 0.35) * s; czu += B.rr(-0.35, 0.35) * s;
    S.ball([cxu, y - dep * t * 0.85, czu], [rx * rr, dep * 0.32, rz * rr], UNDER, Object.assign({ res: res * 1.1, bump: [0.2 * s, 1.3 / s] }, G));
  }
  // roots and vines hanging off the bottom
  const roots = o.kind === 'city' ? 2 : 3 + ((B.R() * 4) | 0);
  for (let k = 0; k < roots; k++) {
    const a = B.R() * 6.28, d = o.r * B.rr(0.2, 0.6), len = B.rr(1.5, 4.5) * s;
    const p0 = [x + Math.cos(a) * d, y - dep * B.rr(0.3, 0.6), z + Math.sin(a) * d], pts = [p0];
    for (let j = 1; j <= 4; j++) pts.push([p0[0] + B.rr(-0.4, 0.4), p0[1] - (len * j) / 4, p0[2] + B.rr(-0.4, 0.4)]);
    S.tube(pts, 0.09 * s, 0.025, B.R() < 0.5 ? BARK : { r: [9, 10, 26] }, { res: 0.102 });
  }
  return y + 0.55 * s;   // the height things stand on
}

function tree(S, B, x, y, z, s, mat) {
  const h = B.rr(1.6, 2.4) * s, lean = B.rr(-0.25, 0.25) * s;
  S.tube([[x, y, z], [x + lean * 0.4, y + h * 0.5, z], [x + lean, y + h, z + lean * 0.3]], 0.17 * s, 0.07 * s, BARK, { res: 0.102 });
  const G = S.grp(0.3 * s), n = 3 + ((B.R() * 4) | 0);
  for (let k = 0; k < n; k++)
    S.ball([x + lean + B.rr(-0.7, 0.7) * s, y + h + B.rr(-0.1, 0.8) * s, z + B.rr(-0.6, 0.6) * s], B.rr(0.45, 0.8) * s, mat, Object.assign({ res: 0.131, bump: [0.1 * s, 3] }, G));
}

function lantern(S, x, y, z, h) {
  S.tube([[x, y, z], [x, y + h, z]], 0.05, 0.04, { r: [1, 13] }, { res: 0.072 });
  S.ball([x, y + h + 0.12, z], 0.13, GLOW, { res: 0.058 });
}

function house(S, B, x, y, z, yaw, lights) {
  const hw = B.rr(0.9, 1.5), hd = B.rr(0.8, 1.2), h = B.rr(1.1, 1.8), pitch = B.rr(0.5, 0.75);
  const fr = frameYaw(yaw), U = fr[0], W = fr[2], walls = WALLS[(B.R() * WALLS.length) | 0], roof = ROOFS[(B.R() * ROOFS.length) | 0];
  const at = (a, b, d) => [x + U[0] * a + W[0] * d, y + b, z + U[2] * a + W[2] * d];
  S.box(at(0, h / 2, 0), [hw, h / 2, hd], walls, { ax: fr, res: 0.17 });
  const two = B.R() < 0.4;
  if (two) S.box(at(0, h + 0.9, 0), [hw * 0.7, 0.9, hd * 0.8], walls, { ax: fr, res: 0.17 });   // a second storey
  const top = h + (two ? 1.8 : 0);
  const rh = Math.tan(pitch) * hd;
  for (const k of [-1, 1]) {
    const len = hd / Math.cos(pitch);
    S.box(at(0, top + rh / 2 + 0.05, (k * hd) / 2), [hw + 0.2, 0.07, len / 2 + 0.15], roof, { ax: frameYaw(yaw, -k * pitch), res: 0.15 });
  }
  if (B.R() < 0.6) S.box(at(hw * 0.55, top + rh * 0.8, -hd * 0.3), [0.14, 0.45, 0.14], STONE, { ax: fr, res: 0.087 });   // chimney
  S.box(at(B.rr(-0.4, 0.4) * hw, 0.38, hd + 0.02), [0.2, 0.38, 0.03], { r: [13] }, { ax: fr, res: 0.072 });            // door
  for (const k of [-1, 1]) if (B.R() < 0.85) S.box(at(k * hw * 0.55, h * 0.6, hd + 0.03), [0.13, 0.16, 0.03], GLOW, { ax: fr, res: 0.058 }); // windows
  if (B.R() < 0.7) S.box(at(hw + 0.03, h * 0.6, 0), [0.03, 0.16, 0.13], GLOW, { ax: fr, res: 0.058 });
  if (lights.length < 7) lights.push({ p: at(0, h * 0.6, hd + 0.8), r: 2.6, s: 0.45 });
}

function tower(S, B, x, y, z, lights) {
  const h = B.rr(5, 9), r = B.rr(0.7, 1.0);
  S.lathe([x, y, z], h, [r, r * 0.85], STONE, { res: 0.131 });
  S.torus([x, y + h * 0.62, z], r + 0.25, 0.09, WOOD, { res: 0.087 });                       // balcony ring
  S.lathe([x, y + h, z], 1.6, t => (r + 0.25) * (1 - t), ROOFS[(B.R() * ROOFS.length) | 0], { res: 0.102 });
  for (let k = 0; k < 4; k++) {
    const a = (k / 4) * 6.28 + 0.4, hh = h * (0.3 + 0.18 * k);
    S.ball([x + Math.cos(a) * r * 0.92, y + hh, z + Math.sin(a) * r * 0.92], [0.12, 0.18, 0.12], GLOW, { res: 0.058 });
  }
  if (lights.length < 7) lights.push({ p: [x, y + h * 0.7, z], r: 3.5, s: 0.5 });
}

function ruin(S, B, cx, y, cz, rad) {
  const n = 4 + ((B.R() * 4) | 0);
  for (let k = 0; k < n; k++) {
    const a = (k / n) * 6.28 + B.rr(-0.2, 0.2), x = cx + Math.cos(a) * rad, z = cz + Math.sin(a) * rad;
    if (B.R() < 0.25) S.tube([[x, y + 0.2, z], [x + Math.cos(a + 1.6) * 1.6, y + 0.25, z + Math.sin(a + 1.6) * 1.6]], 0.22, 0.2, STONE, { res: 0.102 });
    else { const h = B.rr(0.8, 2.6); S.lathe([x, y, z], h, [0.26, 0.2], STONE, { res: 0.102 }); S.lathe([x, y + h, z], 0.16, 0.32, STONE, { res: 0.087 }); }
  }
}

function lighthouse(S, x, y, z, lights) {
  S.lathe([x, y, z], 2.5, [0.5, 0.33], { r: [19, 18, 8] }, { res: 0.087 });
  S.lathe([x, y + 2.5, z], 0.12, 0.42, { r: [19, 18] }, { res: 0.072 });
  S.lathe([x, y + 2.62, z], 0.42, 0.3, GLOW, { res: 0.072 });
  S.lathe([x, y + 3.04, z], 0.6, t => 0.42 * (1 - t), { r: [13, 20, 6] }, { res: 0.072 });
  lights.push({ p: [x, y + 2.85, z], r: 3.4, s: 0.7 });
}

// a sagging plank bridge with rope rails and lanterns. The deck is a few long boards; the gaps between planks are cut out
// by the material (tex returning -1 lays no splat), which is far cheaper to bake than a box per plank.
function plankBridge(S, B, a, b, lights) {
  const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], L = Math.hypot(d[0], d[1], d[2]), dn = [d[0] / L, d[1] / L, d[2] / L];
  const sag = Math.min(2.2, L * 0.06), side = nrm(cross([0, 1, 0], d));
  const P = t => [a[0] + d[0] * t, a[1] + d[1] * t - sag * 4 * t * (1 - t), a[2] + d[2] * t];
  const deck = { r: [13, 14, 7], tex: (x, y, z) => { const u = (x - a[0]) * dn[0] + (y - a[1]) * dn[1] + (z - a[2]) * dn[2], k = u / 0.42 - Math.floor(u / 0.42); return k < 0.16 ? -1 : undefined; } };
  const M = Math.max(2, Math.ceil(L / 3));
  for (let k = 0; k < M; k++) {
    const p0 = P(k / M), p1 = P((k + 1) / M), c = [(p0[0] + p1[0]) / 2, (p0[1] + p1[1]) / 2, (p0[2] + p1[2]) / 2];
    const len = Math.hypot(p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]);
    S.box(c, [0.6, 0.05, len / 2 + 0.04], deck, { ax: frameZ([p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]]), res: 0.1 });
  }
  for (const sg of [-1, 1]) {
    const pts = [];
    for (let k = 0; k <= 8; k++) { const p = P(k / 8); pts.push([p[0] + side[0] * 0.62 * sg, p[1] + 0.85 - sag * 0.15 * Math.sin((k / 8) * Math.PI), p[2] + side[2] * 0.62 * sg]); }
    S.tube(pts, 0.035, 0.035, ROPE, { res: 0.07 });
  }
  const posts = Math.max(1, Math.round(L / 7));
  for (let k = 1; k <= posts; k++) {
    if (k % 2) continue;
    const p = P(k / (posts + 1)), sg = k % 4 ? 1 : -1;
    lantern(S, p[0] + side[0] * 0.62 * sg, p[1], p[2] + side[2] * 0.62 * sg, 1.0);
    if (lights.length < 4) lights.push({ p: [p[0], p[1] + 1.2, p[2]], r: 2.4, s: 0.4 });
  }
}

// a ladder from (x, y0, z) up to y1, facing yaw: one board, with everything that is not a rail or a rung cut away
function ladder(S, x, y0, z, y1, yaw) {
  const fr = frameYaw(yaw), U = fr[0], top = y1 + 0.7, cy = (y0 + top) / 2;
  const mat = { r: [13, 14, 7], tex: (px, py, pz) => {
    const u = Math.abs((px - x) * U[0] + (pz - z) * U[2]), v = py - y0, k = v / 0.42 - Math.floor(v / 0.42);
    return u > 0.27 || (k < 0.18 && v > 0.2) ? undefined : -1;
  } };
  S.box([x, cy, z], [0.34, (top - y0) / 2, 0.045], mat, { ax: fr, res: 0.055 });
}

// a waterfall: splats that fall, spread and fade (ink-studio motion kind 2), and a bit of spray where it starts
function waterfall(B, x, y, z, drop) {
  for (let k = 0; k < 420; k++) {
    const q = B.rr(0.07, 0.16);
    B.axial(x + B.rr(-0.35, 0.35), y, z + B.rr(-0.35, 0.35), [0, 1, 0], q * 1.8, q, B.P[B.R() < 0.6 ? 39 : 38], 0.85,
      { k: 2, ph: B.R(), sp: B.rr(5, 7), rg: drop, ex: 2.5, nd: true });
  }
}

function edgePoint(o, toward, top) {
  const d = nrm([toward[0] - o.p[0], 0, toward[2] - o.p[2]]);
  return [o.p[0] + d[0] * o.r * 0.85, top, o.p[2] + d[2] * o.r * 0.85];
}

// ------------------------------------------------------------------ one square, baked
function buildCell(seed, cx, cz) {
  const B = makeBuilder(hash(seed, cx, cz, 3), PAL), S = KIT.sculpt(makeSculpt(B));
  S.sun = B.norm([0.85, 0.32, 0.55]);
  S.amb = 0.2;
  S.sky = 0.3;
  S.shLen = 9;
  // cities are dense, so they are laid with a coarser brush: every solid's spacing is scaled by the district's factor
  const RESK = { city: 1.45, village: 1.2, wild: 1.0 }[district(seed, cx, cz)] * (self.RES_MUL || 1);
  for (const fn of ['ball', 'box', 'tube', 'lathe', 'torus']) {
    const f0 = S[fn];
    S[fn] = function (...args) { const o = args[args.length - 1]; if (o && typeof o === 'object' && !Array.isArray(o) && o.res) args[args.length - 1] = Object.assign({}, o, { res: o.res * RESK * (self.BRUSH || 1) }); return f0.apply(S, args); };
  }
  const isl = cellIslands(seed, cx, cz), lights = [], tops = [];
  for (const o of isl) {
    const top = rockBody(S, B, o);
    o.top = top;
    tops.push(o);
    const spot = (k = 0.6) => { const a = B.R() * 6.28, r = Math.sqrt(B.R()) * o.r * k; return [o.p[0] + Math.cos(a) * r, o.p[2] + Math.sin(a) * r]; };
    const sp = SPECIES[(B.R() * SPECIES.length) | 0];
    if (o.role === 'lighthouse') {
      lighthouse(S, o.p[0] + 1.2, top, o.p[2] - 0.8, lights);
      house(S, B, o.p[0] - 1.6, top, o.p[2] + 0.8, B.R() * 6.28, lights);
      tree(S, B, o.p[0] - 1.5, top, o.p[2] - 1.8, 1, sp);
    } else if (o.role === 'tower') {
      tower(S, B, o.p[0], top, o.p[2], lights);
      const [hx, hz] = spot(0.7); house(S, B, hx, top, hz, B.R() * 6.28, lights);
    } else if (o.role === 'block' || o.role === 'homes') {
      const n = o.role === 'block' ? Math.min(6, 2 + Math.floor(o.r * 0.7)) : 1 + ((B.R() * 2) | 0), yaw0 = B.R() * 6.28;
      for (let k = 0; k < n; k++) {
        const a = yaw0 + (k / n) * 6.28, r = n > 1 ? o.r * (n > 4 ? 0.55 : 0.42) : 0;
        house(S, B, o.p[0] + Math.cos(a) * r, top, o.p[2] + Math.sin(a) * r, -a + Math.PI / 2, lights);
      }
      for (let k = 0; k < (o.role === 'block' ? 2 : 1); k++) { const [lx, lz] = spot(0.85); lantern(S, lx, top, lz, 1.3); }
      if (B.R() < 0.5) { const [tx, tz] = spot(0.8); tree(S, B, tx, top, tz, 0.7, sp); }
    } else if (o.role === 'garden') {
      for (let k = 0; k < 3; k++) { const [tx, tz] = spot(); tree(S, B, tx, top, tz, B.rr(0.6, 0.9), sp); }
      const [lx, lz] = spot(0.85); lantern(S, lx, top, lz, 1.3);
    } else if (o.role === 'grove') {
      for (let k = 0; k < 2 + ((B.R() * 4) | 0); k++) { const [tx, tz] = spot(); tree(S, B, tx, top, tz, B.rr(0.8, 1.4), B.R() < 0.7 ? sp : SPECIES[(B.R() * 4) | 0]); }
    } else if (o.role === 'ruin') ruin(S, B, o.p[0], top, o.p[2], o.r * 0.5);
    else if (o.role === 'falls') {
      const [tx, tz] = spot(0.4); tree(S, B, tx, top, tz, 1.2, sp);
      const a = B.R() * 6.28;
      waterfall(B, o.p[0] + Math.cos(a) * o.r * 0.95, top - 0.1, o.p[2] + Math.sin(a) * o.r * 0.95, B.rr(14, 22));
    } else { tree(S, B, o.p[0], top, o.p[2], B.rr(1.0, 1.6), sp); }
    for (let k = 0; k < 2 + ((B.R() * 3) | 0); k++) { const [x, z] = spot(0.9); S.rock([x, top, z], B.rr(0.15, 0.35), { r: [23, 2, 22, 4] }, { res: 0.087 }); }
    // bake this island on its own: a bake costs splats x solids, so small batches are much quicker
    S.lights = lights.splice(0).slice(0, 3);
    S.bake();
    S.cover({ r: [9, 10, 11, 12] }, { up: 0.6, thick: 0.08, where: (x, y, z) => Math.abs(y - top) < 0.9 && Math.hypot(x - o.p[0], z - o.p[2]) < o.r * 1.05 });
  }

  // connections: to islands in this square and the eight round it; each one is laid by the end with the smaller key
  const near = [];
  for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++)
    for (const o of dx || dz ? cellIslands(seed, cx + dx, cz + dz) : isl) near.push({ o, key: (cx + dx) * 100000 + (cz + dz) * 100 + o.id, kind: district(seed, cx + dx, cz + dz) });
  const myKind = district(seed, cx, cz);
  for (const o of isl) {
    const me = cx * 100000 + cz * 100 + o.id, top = o.top;
    const cand = near.filter(n => n.key !== me).map(n => ({ n, d: Math.hypot(n.o.p[0] - o.p[0], n.o.p[2] - o.p[2]) })).sort((a, b) => a.d - b.d);
    const builtish = myKind !== 'wild';
    let links = 0;
    for (const { n, d } of cand) {
      if (links >= (myKind === 'city' ? 3 : 2)) break;
      const other = n.o, otop = other.p[1] + 0.55 * other.s, dy = otop - top;
      if (n.key < me) { links++; continue; }   // the other end lays it
      if (d < o.r + other.r - 0.5 && Math.abs(dy) > 6) {
        if (Math.abs(dy) > 12.5) continue;
        // stacked: a ladder up the rim of the upper island, standing on the lower one
        const lo = dy > 0 ? o : other, hi = dy > 0 ? other : o, loTop = Math.min(top, otop), hiTop = Math.max(top, otop);
        const e = edgePoint(hi, lo.p, hiTop), yaw = Math.atan2(lo.p[0] - hi.p[0], lo.p[2] - hi.p[2]);
        if (Math.hypot(e[0] - lo.p[0], e[2] - lo.p[2]) < lo.r * 0.85) { ladder(S, e[0], loTop, e[2], hiTop, yaw); S.lights = []; S.bake(); links++; }
        continue;
      }
      const gap = d - o.r * 0.85 - other.r * 0.85;
      if (gap < 1.5 || gap > (builtish ? 26 : 40)) continue;
      const a = edgePoint(o, other.p, top), b = edgePoint(other, o.p, otop);
      if (builtish || n.kind !== 'wild') { if (Math.abs(dy) < gap * 0.6) { plankBridge(S, B, a, b, lights); S.lights = lights.splice(0).slice(0, 2); S.bake(); links++; } }
      else {
        const m = Math.max(3, Math.round(gap / 2.6));
        for (let k = 1; k < m; k++) {
          const t = k / m;
          S.rock([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t + Math.sin(t * Math.PI) * 2.2, a[2] + (b[2] - a[2]) * t], B.rr(0.25, 0.45), { r: [23, 2, 22, 4] }, { res: 0.102 });
        }
        S.lights = []; S.bake();
        links++;
      }
    }
  }

  for (const o of isl) for (let k = 0; k < 10; k++) {
    const q = 0.03 + B.R() * 0.03;
    B.axial(o.p[0] + B.rr(-o.r, o.r), o.top + B.rr(0.3, 3.5), o.p[2] + B.rr(-o.r, o.r), [0, 1, 0], q, q, B.P[21], 1, { k: 11, ph: B.R() * 6.28, sp: B.rr(0.4, 0.9), rg: 0.3, nd: true, em: true });
  }
  KIT.mist(B, { at: [cx * CELL + CELL / 2 - (self.ISLE_OFF ? self.ISLE_OFF[0] : 0), 0, cz * CELL + CELL / 2 - (self.ISLE_OFF ? self.ISLE_OFF[1] : 0)], rad: CELL * 0.72, y: -18, depth: 5, n: 1500, cols: [3, 4, 4, 5, 6, 7], a: 0.55, size: [2.5, 6], drift: 1.0 });
  const W = B.finish({});
  return { data: new Float32Array(W.data), count: W.count, islands: isl.length, kind: myKind };
}

// what is always far away: moon, stars, a glow along the horizon. The page keeps it centred on the eye.
function buildSky(seed) {
  const B = makeBuilder(seed ^ 0x777, PAL), S = KIT.sculpt(makeSculpt(B));
  S.sun = B.norm([0.85, 0.32, 0.55]);
  S.ball([-220, 95, -330], 46, { r: [19, 18, 8, 8], em: true }, { res: 1.6 });
  S.bake();
  for (let k = 0; k < 2200; k++) {
    const a = B.R() * 6.28, r = B.rr(420, 520), sz = B.rr(10, 26);
    B.axial(Math.cos(a) * r, B.rr(-22, -8), Math.sin(a) * r, [0, 1, 0], sz * 0.25, sz, B.P[B.R() < 0.5 ? 6 : 7], 0.35, { nd: true, em: true });
  }
  for (let k = 0; k < 2500; k++) {
    const a = B.R() * 6.28, e = 0.08 + B.R() * 1.45, r = 700, q = B.rr(0.9, 2.4);
    B.axial(Math.cos(a) * Math.cos(e) * r, Math.sin(e) * r, Math.sin(a) * Math.cos(e) * r, [0, 1, 0], q, q, B.P[B.R() < 0.85 ? 8 : 17], 1, { k: 1, ph: B.R() * 6.28, sp: B.rr(0.5, 2), nd: true, em: true });
  }
  const W = B.finish({});
  return { data: new Float32Array(W.data), count: W.count };
}

self.onmessage = e => {
  const m = e.data, seed = m.seed >>> 0;
  if (m.job === 'sky') {
    const r = buildSky(seed);
    self.postMessage({ type: 'sky', data: r.data, count: r.count, pal: PAL, cell: CELL }, [r.data.buffer]);
  } else if (m.job === 'cell') {
    const r = buildCell(seed, m.cx, m.cz);
    self.postMessage({ type: 'cell', key: m.key, gen: m.gen, data: r.data, count: r.count, islands: r.islands, kind: r.kind }, [r.data.buffer]);
  }
};
