/* Procedural archipelago, sculpted with ink-studio and baked to splats.
   Runs inside a web worker after ink.bundle.js (makeBuilder, makeSculpt, KIT). Posts one message per island as it is baked. */

const PAL = [
  0x120e26, 0x221a3e, 0x34285a, 0x553a70, 0x84507f, 0xc06a88, 0xee9a8a, 0xffcaa0, // 0-7 night -> dusk -> peach
  0xfff2d8, 0x2b3a3c, 0x3e684c, 0x6ea262, 0xb7d87a, 0x46303a, 0x7a4e4a, 0xd9568c, // 8 moon, 9-12 grass, 13-14 bark, 15 blossom deep
  0xff94b8, 0xffd4e2, 0xebe6ee, 0x9f97b6, 0xae3e52, 0xffd27a, 0x6a5a7c, 0x2a2036, // 16-17 blossom, 18-19 white, 20 roof, 21 lamp, 22-23 rock
  0xcbbba8, 0x8c7c7a, 0x3f7a4a, 0x8cc86a, 0xe0902e, 0xffd36a, 0x8a6fd0, 0xc8b4f4, // 24-25 ruin stone, 26-27 leaf, 28-29 gold, 30-31 lavender
  0x6c4478, 0x9c5c86, 0xae6488, 0xd27c8a, 0xe08a8a, 0x48305e                        // 32-37 dusk in-betweens for mist
];

const ROCK = { r: [23, 1, 2, 22, 3, 4, 5] };
const BARK = { r: [13, 14] };
const SPECIES = [
  { r: [15, 16, 17] }, // blossom
  { r: [3, 30, 31] },  // lavender
  { r: [14, 28, 29] }, // gold
  { r: [9, 26, 27] }   // green
];

function tree(S, B, x, y, z, s, mat) {
  const h = B.rr(1.6, 2.4) * s, lean = B.rr(-0.25, 0.25) * s;
  S.tube([[x, y, z], [x + lean * 0.4, y + h * 0.5, z], [x + lean, y + h, z + lean * 0.3]], 0.17 * s, 0.07 * s, BARK, { res: 0.07 });
  const G = S.grp(0.3 * s), n = 3 + ((B.R() * 4) | 0);
  for (let k = 0; k < n; k++) {
    const r = B.rr(0.45, 0.8) * s;
    S.ball([x + lean + B.rr(-0.7, 0.7) * s, y + h + B.rr(-0.1, 0.8) * s, z + B.rr(-0.6, 0.6) * s], r, mat,
      Object.assign({ res: 0.085, bump: [0.1 * s, 3] }, G));
  }
}

function lighthouse(S, x, y, z) {
  S.lathe([x, y, z], 2.5, [0.5, 0.33], { r: [19, 18, 8] }, { res: 0.06 });
  S.lathe([x, y + 2.5, z], 0.12, 0.42, { r: [19, 18] }, { res: 0.05 });
  S.lathe([x, y + 2.62, z], 0.42, 0.3, { r: [21], em: true }, { res: 0.05 });
  S.lathe([x, y + 3.04, z], 0.6, t => 0.42 * (1 - t), { r: [13, 20, 6] }, { res: 0.05 });
  S.lights.push({ p: [x, y + 2.85, z], r: 3.4, s: 0.7 });
}

function hut(S, B, x, y, z) {
  S.lathe([x, y, z], 1.0, 0.85, { r: [19, 18, 7] }, { res: 0.06 });
  S.lathe([x, y + 1.0, z], 1.0, t => 1.05 * (1 - t), { r: [13, 20, 6] }, { res: 0.06 });
  const a = B.R() * 6.28;
  S.ball([x + Math.cos(a) * 0.86, y + 0.5, z + Math.sin(a) * 0.86], [0.13, 0.17, 0.13], { r: [21], em: true }, { res: 0.03 });
  S.lights.push({ p: [x, y + 0.6, z], r: 2.4, s: 0.5 });
}

function ruin(S, B, cx, y, cz, rad) {
  const stone = { r: [23, 2, 25, 24] }, n = 4 + ((B.R() * 4) | 0);
  for (let k = 0; k < n; k++) {
    const a = (k / n) * 6.28 + B.rr(-0.2, 0.2), x = cx + Math.cos(a) * rad, z = cz + Math.sin(a) * rad;
    if (B.R() < 0.25) {
      S.tube([[x, y + 0.2, z], [x + Math.cos(a + 1.6) * 1.6, y + 0.25, z + Math.sin(a + 1.6) * 1.6]], 0.22, 0.2, stone, { res: 0.07 });
    } else {
      const h = B.rr(0.8, 2.6);
      S.lathe([x, y, z], h, [0.26, 0.2], stone, { res: 0.07 });
      S.lathe([x, y + h, z], 0.16, 0.32, stone, { res: 0.06 });
    }
  }
}

function buildIsland(seed, type, scale) {
  const B = makeBuilder(seed, PAL), S = KIT.sculpt(makeSculpt(B));
  S.sun = B.norm([0.85, 0.32, 0.55]);
  S.amb = 0.2;
  S.sky = 0.3;
  const s = scale, rx = 2.7 * s * B.rr(0.85, 1.2), rz = 2.6 * s * B.rr(0.85, 1.2), res = 0.13 * Math.max(1, s * 0.75);
  const G = S.grp(0.45 * s);
  S.ball([0, 0, 0], [rx, 0.7 * s, rz], ROCK, Object.assign({ res, bump: [0.12 * s, 1.6 / s] }, G));
  S.ball([0.1 * s, -1.1 * s, 0], [rx * 0.75, 1.3 * s, rz * 0.75], ROCK, Object.assign({ res: res * 1.1, bump: [0.18 * s, 1.2 / s] }, G));
  S.ball([B.rr(-0.4, 0.4) * s, -2.5 * s, B.rr(-0.4, 0.4) * s], [rx * 0.4, 1.3 * s, rz * 0.4], ROCK, Object.assign({ res: res * 1.1, bump: [0.15 * s, 1.4 / s] }, G));
  S.ball([B.rr(-0.3, 0.5) * s, -3.7 * s, 0.15 * s], [0.35 * s, 0.9 * s, 0.35 * s], ROCK, Object.assign({ res: res * 0.9 }, G));
  const top = 0.45 * s, inner = Math.min(rx, rz) * 0.55;
  const spot = () => { const a = B.R() * 6.28, r = Math.sqrt(B.R()) * inner; return [Math.cos(a) * r, Math.sin(a) * r]; };
  const sp = SPECIES[(B.R() * SPECIES.length) | 0];
  if (type === 'lighthouse') {
    const [x, z] = spot(); lighthouse(S, x, top, z);
    const [tx, tz] = spot(); tree(S, B, tx, top, tz, 1, sp);
  } else if (type === 'grove') {
    const n = 2 + ((B.R() * 4) | 0);
    for (let k = 0; k < n; k++) { const [x, z] = spot(); tree(S, B, x, top, z, B.rr(0.8, 1.3), B.R() < 0.7 ? sp : SPECIES[(B.R() * 4) | 0]); }
  } else if (type === 'ruin') {
    ruin(S, B, 0, top, 0, inner * 0.9);
  } else if (type === 'hut') {
    const [x, z] = spot(); hut(S, B, x, top, z);
    const [tx, tz] = spot(); tree(S, B, tx, top, tz, 0.9, sp);
  } else {
    tree(S, B, 0, top, 0, B.rr(1.0, 1.5), sp);
  }
  for (let k = 0; k < 2 + ((B.R() * 4) | 0); k++) { const [x, z] = spot(); S.rock([x * 1.3, top, z * 1.3], B.rr(0.15, 0.4), { r: [23, 2, 22, 4] }, { res: 0.06 }); }
  S.bake();
  S.cover({ r: [9, 10, 11, 12] }, { up: 0.55, thick: 0.09, where: (x, y, z) => y > 0.15 * s && y < 1.2 * s && Math.hypot(x / rx, z / rz) < 1.05 });
  // fireflies
  for (let k = 0; k < 18; k++) {
    const q = 0.03 + B.R() * 0.03;
    B.axial(B.rr(-rx, rx), B.rr(0, 3.5), B.rr(-rz, rz), [0, 1, 0], q, q, B.P[21], 1, { k: 11, ph: B.R() * 6.28, sp: B.rr(0.4, 0.9), rg: 0.3, nd: true, em: true });
  }
  const W = B.finish({});
  return { data: new Float32Array(W.data), count: W.count };
}

function buildSky(seed, islands) {
  const B = makeBuilder(seed ^ 0x777, PAL), S = KIT.sculpt(makeSculpt(B));
  S.sun = B.norm([0.85, 0.32, 0.55]);
  // stone bridges between near neighbours
  for (let i = 0; i < islands.length; i++) {
    let best = -1, bd = 1e9;
    for (let j = 0; j < islands.length; j++) {
      if (j === i) continue;
      const d = Math.hypot(islands[j].p[0] - islands[i].p[0], islands[j].p[2] - islands[i].p[2]);
      if (d < bd) { bd = d; best = j; }
    }
    if (best < i || bd > 45) continue;
    const a = islands[i].p, b = islands[best].p, n = Math.max(4, Math.round(bd / 2.6));
    for (let k = 1; k < n; k++) {
      const t = k / n, arc = Math.sin(t * Math.PI) * B.rr(1.5, 3.5);
      S.rock([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t + 0.4 + arc, a[2] + (b[2] - a[2]) * t], B.rr(0.25, 0.45), { r: [23, 2, 22, 4] }, { res: 0.07 });
    }
  }
  S.ball([-220, 95, -330], 46, { r: [19, 18, 8, 8], em: true }, { res: 1.6 });
  S.bake();
  KIT.mist(B, { rad: 300, y: -18, depth: 5, n: 26000, cols: [3, 4, 4, 5, 6, 7], a: 0.55, size: [2.5, 6], drift: 1.0 });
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

function layout(seed, n) {
  const B = makeBuilder(seed, PAL), out = [], TYPES = ['lighthouse', 'grove', 'grove', 'ruin', 'hut', 'lone', 'grove'];
  out.push({ p: [0, 0, 0], type: 'lighthouse', s: 1.2 });
  let tries = 0;
  while (out.length < n && tries++ < 4000) {
    const a = B.R() * 6.28, r = 18 + Math.sqrt(B.R()) * 150, s = B.rr(0.6, 1.8);
    const p = [Math.cos(a) * r, B.rr(-6, 14), Math.sin(a) * r];
    if (out.some(o => Math.hypot(o.p[0] - p[0], o.p[2] - p[2]) < 9 * (o.s + s))) continue;
    out.push({ p, type: TYPES[(B.R() * TYPES.length) | 0], s });
  }
  return out;
}

function offset(d, count, p) {
  for (let i = 0; i < count; i++) { d[i * 16] += p[0]; d[i * 16 + 1] += p[1]; d[i * 16 + 2] += p[2]; }
}

self.onmessage = e => {
  const seed = e.data.seed >>> 0, n = e.data.islands || 26, part = e.data.part || 0, parts = e.data.parts || 1;
  const isl = layout(seed, n);
  if (part === 0) self.postMessage({ type: 'meta', pal: PAL, islands: isl.map(o => ({ p: o.p, type: o.type, s: o.s })) });
  // nearest islands first, so the first view fills in quickly; each worker takes every parts-th one, worker 0 also makes the sky
  const order = isl.map((o, i) => ({ o, i })).sort((a, b) => Math.hypot(a.o.p[0], a.o.p[2]) - Math.hypot(b.o.p[0], b.o.p[2]));
  order.forEach(({ o, i }, k) => {
    if (k % parts !== part) return;
    const r = buildIsland((seed * 7919 + i * 104729) >>> 0, o.type, o.s);
    offset(r.data, r.count, o.p);
    self.postMessage({ type: 'chunk', data: r.data, count: r.count, name: o.type }, [r.data.buffer]);
    if (k === 0 && part === 0) {
      const sky = buildSky(seed, isl);
      self.postMessage({ type: 'chunk', data: sky.data, count: sky.count, name: 'sky' }, [sky.data.buffer]);
    }
  });
  self.postMessage({ type: 'done', part });
};
