/* An endless wood at dusk, baked to splats.
   Runs in a web worker after ink.bundle.js and terrain.js.

   Speed comes from a prefab library: every worker sculpts and bakes a few variants of each kind of tree, bush, fern, rock,
   log and mushroom once per world (ink-studio does the lighting), and a square of wood is then only a matter of stamping
   copies of them, stretched and scaled, onto the ground. The ground, grass, flowers, mist and fireflies are laid directly. */

const PAL = [
  0x0d1418, 0x16222a, 0x1f3236, 0x2b4440, 0x36573f, 0x4a7346, 0x6b9a4f, 0x9cc464, // 0-2 night, 3-8 leaf dark -> sunlit
  0xd9e88a, 0x3a2c26, 0x5a4232, 0x86603e, 0xb8875a, 0x2a3a2e, 0x3d5233, 0x5c6e36, // 8 sun-kissed, 9-12 bark, 13-15 ground
  0x8a9a45, 0x6b5a3e, 0x9a7e52, 0x4a4f55, 0x7a8087, 0xb4b8b4, 0xe8e2d0, 0x24262b, // 16 grass light, 17-18 dirt, 19-21 rock, 22-23 birch
  0x1e3d3a, 0x2f5a48, 0x4f7f58, 0xc0392b, 0xf2e6d8, 0xffd27a, 0xffb35c, 0xffe7b0, // 24-26 pine, 27-28 mushroom, 29 glow, 30-31 sun
  0x8a5a8c, 0xd96a8a, 0x5a7a9a, 0x2c3e5c, 0x18203a, 0xf4a261, 0x6f8f8a, 0xa9c4b8, // 32-33 flowers, 34-36 sky, 37 horizon glow, 38-39 mist
  0xe0956e, 0xc4877a, 0xa07e88, 0x7f7a94, 0x66769a, 0x46597e, 0x34466a, 0x243252  // 40-47 dusk sky in-betweens
];
const CELL = FOREST_CELL;
const SUN = [-0.7, 0.42, -0.36];   // low and warm, from the west

const LEAF = { r: [3, 4, 5, 6, 7, 8] };
const PINE = { r: [0, 24, 25, 26, 6] };
// bark: vertical grain and the odd knot, as a shift along the ramp
const BARK = { r: [9, 10, 11, 12], mod: (x, y, z) => 0.1 * Math.sin(Math.atan2(z, x) * 13 + Math.sin(y * 2.3) * 0.8) + 0.07 * Math.sin(y * 11 + x * 17) * Math.sin(z * 13) };
const STONE = { r: [1, 19, 20, 21] };

function hashI(seed, a, b, c) {
  let h = (seed ^ Math.imul(a | 0, 0x27d4eb2d) ^ Math.imul(b | 0, 0x165667b1) ^ Math.imul(c | 0, 0x9e3779b1)) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
}

// ------------------------------------------------------------------ prefabs: sculpted once, baked by ink-studio
// leaf greens and pine needles: drawn, but you walk through them
const FOLIAGE = new Set([3, 4, 5, 6, 7, 8, 24, 25, 26]);
const isFoliage = p => { const r = (p.mat && p.mat.r) || []; return r.some(c => FOLIAGE.has(c)) || !!(p.mat && (p.mat.leaf || p.mat.blade || p.mat.em)); };
let RESF = 1;   // how fine prefabs are sculpted: 1 as they always were, less is denser
function sculptor(seed) {
  const B = makeBuilder(seed, PAL), S = KIT.sculpt(makeSculpt(B));
  // a bake draws on the random stream as many times as it lays dabs, so a finer bake would change every choice made after it (a crown
  // would come out a different crown). Restart the stream after each bake: the shape is the same at every level of detail
  const bake = S.bake; let nb = 0;
  S.bake = () => { const r = bake(); B.reseed(hashI(seed, ++nb, 91, 7)); return r; };
  B.relit(true);
  S.__solid = KIT.solid.collect(S, { res: 0.2, band: 0.6, skip: isFoliage });
  S.sun = B.norm(SUN);
  S.amb = 0.22;
  S.sky = 0.32;
  return { B, S };
}
// bake the trunk first and the crown after, so the crown's splats are known (they sway in the wind)
function finishPrefab(B, S, crownFrom, info) {
  const W = B.finish({}), F = S.__solid.pack();
  return Object.assign({ data: new Float32Array(W.data), count: W.count, crown: crownFrom, rel: new Float32Array(W.rel), ramps: W.ramps, solid: F.n ? F : null }, info);
}

const MAKERS = {
  oak(seed) {
    const { B, S } = sculptor(seed), h = B.rr(3.2, 4.6), lean = B.rr(-0.3, 0.3);
    S.tube([[0, -0.3, 0], [lean * 0.3, h * 0.5, 0.1], [lean, h, 0]], 0.36, 0.17, BARK, { res: 0.16 * RESF });
    for (let k = 0; k < 3; k++) {
      const a = B.R() * 6.28, y = h * B.rr(0.55, 0.85);
      S.tube([[lean * 0.6, y, 0], [Math.cos(a) * 1.4, y + 0.9, Math.sin(a) * 1.4]], 0.12, 0.05, BARK, { res: 0.1 * RESF });
    }
    S.bake();
    const crown = B.count(), G = S.grp(0.6), R = B.rr(1.6, 2.3);
    for (let k = 0; k < 7; k++)
      S.ball([lean + B.rr(-1.3, 1.3), h + B.rr(-0.3, 1.4), B.rr(-1.3, 1.3)], R * B.rr(0.55, 0.9), LEAF, Object.assign({ res: 0.34 * RESF, bump: [0.18, 2.2] }, G));
    S.bake();
    return finishPrefab(B, S, crown, { trunkR: 0.36, crownY: h - 0.6, shadowR: R * 1.3, top: h + R });
  },
  pine(seed) {
    const { B, S } = sculptor(seed), h = B.rr(6.5, 10);
    S.tube([[0, -0.3, 0], [0, h, 0]], 0.3, 0.07, BARK, { res: 0.16 * RESF });
    S.bake();
    const crown = B.count(), tiers = 5 + ((B.R() * 3) | 0), R0 = B.rr(1.6, 2.2);
    for (let k = 0; k < tiers; k++) {
      const t = k / tiers, y = h * (0.28 + 0.66 * t), r = R0 * (1 - t * 0.8);
      S.lathe([0, y, 0], 1.5, t2 => r * (1 - t2), PINE, { res: 0.3 * RESF });
    }
    S.bake();
    return finishPrefab(B, S, crown, { trunkR: 0.3, crownY: h * 0.28, shadowR: R0 * 0.9, top: h + 1.5 });
  },
  birch(seed) {
    const { B, S } = sculptor(seed), h = B.rr(4.5, 6.5), lean = B.rr(-0.4, 0.4);
    const bark = { r: [21, 22, 22], tex: (x, y) => ((y * 3.1 + Math.sin(x * 40) * 0.3) % 1 < 0.13 ? 23 : undefined) };
    S.tube([[0, -0.3, 0], [lean * 0.5, h * 0.6, 0], [lean, h, 0.2]], 0.19, 0.09, bark, { res: 0.09 * RESF });
    S.bake();
    const crown = B.count(), G = S.grp(0.4);
    for (let k = 0; k < 6; k++)
      S.ball([lean + B.rr(-0.9, 0.9), h * B.rr(0.7, 1.05), B.rr(-0.9, 0.9)], B.rr(0.6, 1.0), { r: [4, 5, 6, 7, 8] }, Object.assign({ res: 0.28 * RESF, bump: [0.12, 3] }, G));
    S.bake();
    return finishPrefab(B, S, crown, { trunkR: 0.19, crownY: h * 0.6, shadowR: 1.2, top: h + 1 });
  },
  giant(seed) {
    const { B, S } = sculptor(seed), h = B.rr(7, 9);
    S.tube([[0, -0.5, 0], [0.3, h * 0.5, 0], [0, h, 0.3]], 1.15, 0.55, BARK, { res: 0.22 * RESF });
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * 6.28 + B.rr(-0.3, 0.3);
      S.tube([[Math.cos(a) * 0.6, 0.9, Math.sin(a) * 0.6], [Math.cos(a) * 1.8, 0.1, Math.sin(a) * 1.8], [Math.cos(a) * 2.6, -0.4, Math.sin(a) * 2.6]], 0.42, 0.12, BARK, { res: 0.13 * RESF });
    }
    for (let k = 0; k < 4; k++) {
      const a = B.R() * 6.28, y = h * B.rr(0.6, 0.9);
      S.tube([[0, y, 0], [Math.cos(a) * 3, y + 1.6, Math.sin(a) * 3]], 0.3, 0.12, BARK, { res: 0.13 * RESF });
    }
    S.bake();
    const crown = B.count(), G = S.grp(0.9);
    for (let k = 0; k < 9; k++)
      S.ball([B.rr(-3.2, 3.2), h + B.rr(0, 2.6), B.rr(-3.2, 3.2)], B.rr(1.8, 2.8), LEAF, Object.assign({ res: 0.42 * RESF, bump: [0.25, 1.5] }, G));
    S.bake();
    return finishPrefab(B, S, crown, { trunkR: 1.15, crownY: h - 0.5, shadowR: 4.2, top: h + 5 });
  },
  dead(seed) {
    const { B, S } = sculptor(seed), h = B.rr(3.5, 6);
    const grey = { r: [1, 9, 10, 20] };
    S.tube([[0, -0.3, 0], [B.rr(-0.3, 0.3), h, 0]], 0.3, 0.08, grey, { res: 0.11 * RESF });
    for (let k = 0; k < 5; k++) {
      const a = B.R() * 6.28, y = h * B.rr(0.35, 0.9), l = B.rr(0.8, 1.8);
      S.tube([[0, y, 0], [Math.cos(a) * l * 0.6, y + 0.4, Math.sin(a) * l * 0.6], [Math.cos(a) * l, y + 1.1, Math.sin(a) * l]], 0.09, 0.025, grey, { res: 0.08 * RESF });
    }
    S.bake();
    return finishPrefab(B, S, -1, { trunkR: 0.3, crownY: h, shadowR: 0, top: h + 1 });
  },
  bush(seed) {
    const { B, S } = sculptor(seed), G = S.grp(0.3), n = 3 + ((B.R() * 3) | 0);
    for (let k = 0; k < n; k++) S.ball([B.rr(-0.6, 0.6), B.rr(0.2, 0.6), B.rr(-0.6, 0.6)], B.rr(0.4, 0.7), { r: [3, 4, 5, 6, 7] }, Object.assign({ res: 0.2 * RESF, bump: [0.1, 3] }, G));
    S.bake();
    return finishPrefab(B, S, 0, { trunkR: 0, crownY: 0, shadowR: 0, top: 1.2 });
  },
  fern(seed) {
    const { B, S } = sculptor(seed), n = 6 + ((B.R() * 4) | 0);
    for (let k = 0; k < n; k++) {
      const a = (k / n) * 6.28 + B.rr(-0.2, 0.2), l = B.rr(0.7, 1.1);
      S.tube([[0, 0, 0], [Math.cos(a) * l * 0.4, 0.55, Math.sin(a) * l * 0.4], [Math.cos(a) * l, 0.35, Math.sin(a) * l], [Math.cos(a) * l * 1.2, 0.05, Math.sin(a) * l * 1.2]], 0.07, 0.02, { r: [3, 4, 5, 6] }, { res: 0.06 * RESF });
    }
    S.bake();
    return finishPrefab(B, S, 0, { trunkR: 0, crownY: 0, shadowR: 0, top: 0.6 });
  },
  shrooms(seed) {
    const { B, S } = sculptor(seed), n = 2 + ((B.R() * 4) | 0);
    const cap = { r: [27, 27, 33], tex: (x, y, z) => (Math.sin(x * 23) * Math.sin(z * 19) > 0.72 ? 28 : undefined) };
    for (let k = 0; k < n; k++) {
      const x = B.rr(-0.5, 0.5), z = B.rr(-0.5, 0.5), h = B.rr(0.2, 0.45);
      S.lathe([x, -0.05, z], h, 0.06, { r: [21, 28] }, { res: 0.05 * RESF });
      S.ball([x, h, z], [h * 0.75, h * 0.38, h * 0.75], cap, { res: 0.06 * RESF });
    }
    S.bake();
    return finishPrefab(B, S, -1, { trunkR: 0, crownY: 0, shadowR: 0, top: 0.5 });
  },
  rock(seed) {
    const { B, S } = sculptor(seed);
    S.rock([0, 0.1, 0], B.rr(0.5, 1.2), STONE, { res: 0.16 * RESF });
    S.bake();
    S.cover({ r: [13, 14, 15] }, { up: 0.6, thick: 0.05 });
    return finishPrefab(B, S, -1, { trunkR: 0, crownY: 0, shadowR: 0, top: 1 });
  },
  log(seed) {
    const { B, S } = sculptor(seed), l = B.rr(2.5, 4.5);
    S.tube([[-l / 2, 0.25, 0], [0, 0.32, 0.1], [l / 2, 0.22, 0]], 0.36, 0.3, BARK, { res: 0.1 * RESF });
    S.bake();
    S.cover({ r: [13, 14, 15, 16] }, { up: 0.5, thick: 0.06 });
    return finishPrefab(B, S, -1, { trunkR: 0, crownY: 0, shadowR: 0, top: 0.7 });
  }
};

// ------------------------------------------------------------------ creatures: sculpted in parts, so the page can move legs, heads and wings
// Each part is baked on its own and its splats are labelled (in the motion slot `ex`, which a still splat does not use):
// 0 body, 1-4 legs (front left, front right, back left, back right), 5 head and neck, 6 tail, 1-2 wings for a bird.
// pivots[part] is where that part turns. Everything faces +z, with its feet at y = 0.
function creatureBake(seed, parts) {
  const { B, S } = sculptor(seed);
  for (const [part, make] of parts) {
    const n0 = B.count();
    make(S, B);
    S.bake();
    const W = B.finish({}), d = W.data;   // (finish only reads what is there so far)
    for (let i = n0; i < W.count; i++) d[i * 16 + 15] = part;
  }
  const W = B.finish({});
  return { data: new Float32Array(W.data), count: W.count, rel: new Float32Array(W.rel), ramps: W.ramps };
}
const FUR = { r: [9, 10, 11, 12] }, FURL = { r: [10, 11, 12, 22] }, HOOF = { r: [0, 1, 9] };
const CREATURE_MAKERS = {
  deer(seed) {
    const stag = seed % 2 === 0, legs = [[-0.17, 0.5], [0.17, 0.5], [-0.17, -0.5], [0.17, -0.5]];
    const r = creatureBake(seed, [
      [0, (S) => { S.ball([0, 1.12, 0], [0.3, 0.36, 0.78], FUR, { res: 0.07 }); S.ball([0, 0.98, 0.05], [0.24, 0.2, 0.6], FURL, { res: 0.07 }); }],
      ...legs.map(([x, z], k) => [k + 1, (S) => {
        S.tube([[x, 1.05, z], [x, 0.55, z + (k < 2 ? 0.04 : -0.06)], [x, 0.06, z]], 0.075, 0.04, FUR, { res: 0.045 });
        S.ball([x, 0.04, z], 0.05, HOOF, { res: 0.03 });
      }]),
      [5, (S) => {
        S.tube([[0, 1.3, 0.62], [0, 1.62, 0.86], [0, 1.82, 0.95]], 0.13, 0.09, FUR, { res: 0.05 });
        S.ball([0, 1.86, 1.05], [0.13, 0.14, 0.24], FUR, { res: 0.045 });
        S.ball([0, 1.8, 1.27], 0.05, HOOF, { res: 0.03 });
        for (const sx of [-1, 1]) {
          S.ball([sx * 0.15, 2.0, 0.98], [0.04, 0.1, 0.06], FURL, { res: 0.03 });
          if (stag) S.tube([[sx * 0.06, 1.98, 1.0], [sx * 0.18, 2.3, 0.95], [sx * 0.32, 2.5, 1.02], [sx * 0.36, 2.65, 1.15]], 0.03, 0.015, { r: [21, 22, 22] }, { res: 0.025 });
        }
      }],
      [6, (S) => { S.ball([0, 1.3, -0.78], [0.07, 0.12, 0.08], FURL, { res: 0.035 }); }]
    ]);
    return Object.assign(r, { pivots: [[0, 0, 0], [-0.17, 1.02, 0.5], [0.17, 1.02, 0.5], [-0.17, 1.02, -0.5], [0.17, 1.02, -0.5], [0, 1.3, 0.62], [0, 1.32, -0.74], [0, 0, 0]], walker: 1 });
  },
  fox(seed) {
    const ORANGE = { r: [9, 11, 35, 35] }, legs = [[-0.09, 0.25], [0.09, 0.25], [-0.09, -0.25], [0.09, -0.25]];
    const r = creatureBake(seed, [
      [0, (S) => { S.ball([0, 0.42, 0], [0.15, 0.17, 0.42], ORANGE, { res: 0.04 }); S.ball([0, 0.36, 0.12], [0.1, 0.1, 0.22], { r: [21, 22, 22] }, { res: 0.035 }); }],
      ...legs.map(([x, z], k) => [k + 1, (S) => { S.tube([[x, 0.38, z], [x, 0.2, z], [x, 0.03, z]], 0.045, 0.03, { r: [0, 1, 9] }, { res: 0.03 }); }]),
      [5, (S) => {
        S.ball([0, 0.55, 0.48], [0.12, 0.11, 0.13], ORANGE, { res: 0.03 });
        S.tube([[0, 0.52, 0.55], [0, 0.49, 0.72]], 0.06, 0.02, ORANGE, { res: 0.025 });
        S.ball([0, 0.49, 0.73], 0.022, { r: [0] }, { res: 0.015 });
        for (const sx of [-1, 1]) S.tube([[sx * 0.07, 0.62, 0.46], [sx * 0.09, 0.76, 0.45]], 0.04, 0.008, { r: [0, 9, 35] }, { res: 0.02 });
      }],
      [6, (S) => { S.tube([[0, 0.45, -0.4], [0, 0.4, -0.65], [0, 0.32, -0.85]], 0.08, 0.1, ORANGE, { res: 0.035 }); S.ball([0, 0.3, -0.93], 0.07, { r: [21, 22, 22] }, { res: 0.03 }); }]
    ]);
    return Object.assign(r, { pivots: [[0, 0, 0], [-0.09, 0.38, 0.25], [0.09, 0.38, 0.25], [-0.09, 0.38, -0.25], [0.09, 0.38, -0.25], [0, 0.5, 0.36], [0, 0.45, -0.4], [0, 0, 0]], walker: 1 });
  },
  bird(seed) {
    const DARK = { r: [0, 1, 2, 19] };
    const r = creatureBake(seed, [
      [0, (S) => { S.ball([0, 0, 0], [0.07, 0.07, 0.15], DARK, { res: 0.025 }); S.ball([0, 0.04, 0.15], 0.05, DARK, { res: 0.02 }); S.tube([[0, 0, -0.12], [0, 0.01, -0.26]], 0.04, 0.06, DARK, { res: 0.02 }); }],
      [1, (S) => { S.ball([-0.2, 0.02, 0.02], [0.2, 0.015, 0.08], DARK, { res: 0.02 }); }],
      [2, (S) => { S.ball([0.2, 0.02, 0.02], [0.2, 0.015, 0.08], DARK, { res: 0.02 }); }]
    ]);
    return Object.assign(r, { pivots: [[0, 0, 0], [-0.05, 0.02, 0.02], [0.05, 0.02, 0.02], [0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0]], walker: 0 });
  }
};
function buildCreatures(seed) {
  const out = {}, transfer = [];
  for (const [kind, n] of Object.entries({ deer: 2, fox: 1, bird: 1 })) {
    out[kind] = [];
    for (let v = 0; v < n; v++) {
      const c = CREATURE_MAKERS[kind](hashI(seed, v, 77, kind.charCodeAt(0)));
      const pk = packSplats(c.data, c.count, c.count, c.rel, rampTable(c.ramps, PAL));   // all solid
      // (positions are packed relative to the centre of its splats; pack.origin says where that is, in the creature's own frame)
      out[kind].push(Object.assign(pk.msg.pack, { pivots: c.pivots, walker: c.walker }));
      transfer.push(...pk.transfer);
    }
  }
  return { out, transfer };
}

const VARIANTS = { oak: 4, pine: 4, birch: 3, giant: 2, dead: 2, bush: 4, fern: 3, shrooms: 3, rock: 3, log: 2 };
let LIB = null, LIBSEED = -1;
const LOD_RES = [0.3, 0.55, 1];
function library(seed, lod, kinds) {
  lod = lod === undefined ? 2 : lod;
  if (lod === 2 && !kinds && LIB && LIBSEED === seed) return LIB;
  const L = {};
  if (lod === 2 && !kinds) { LIB = L; LIBSEED = seed; }
  RESF = LOD_RES[lod];
  const ids = new Map(), ramps = [];
  for (const [kind, n] of Object.entries(VARIANTS)) {
    if (kinds && !kinds.includes(kind)) continue;
    L[kind] = [];
    for (let v = 0; v < n; v++) {
      const pf = MAKERS[kind](hashI(seed, v, kind.length, kind.charCodeAt(0)));
      const map = pf.ramps.map(r => { const k = r.join(','); if (!ids.has(k)) { ids.set(k, ramps.length); ramps.push(r); } return ids.get(k); });
      for (let i = 0; i < pf.count; i++) if (pf.rel[i * 8 + 7] && pf.rel[i * 8] >= 0) pf.rel[i * 8] = map[pf.rel[i * 8]];
      L[kind].push(pf);
    }
  }
  RESF = 1;
  Object.defineProperty(L, 'ramps', { value: ramps });
  Object.defineProperty(L, 'rampRGB', { value: rampTable(ramps, PAL) });
  return L;
}
/* The prefabs as the page draws them: each once, in its own frame (feet at the origin), as many times as it stands in the wood.
   The crown is marked to sway (kind 14) about crownY; each copy brings its own phase. */
function prefabPacks(seed, lod, kinds) {
  const L = library(seed, lod, kinds), out = {}, transfer = [];
  for (const kind of Object.keys(L)) out[kind] = L[kind].map(pf => {
    const d = new Float32Array(pf.data);
    let n = 0;
    const keep = new Float32Array(pf.count * 16), rel = new Float32Array(pf.count * 8);
    for (let i = 0; i < pf.count; i++) {
      const o = i * 16;
      if (d[o + 3] < 1) continue;   // (only what is solid: drawn without sorting)
      if (pf.crown >= 0 && i >= pf.crown) { d[o + 11] = Math.floor(d[o + 11] / 16) * 16 + 14; d[o + 12] = 0; d[o + 13] = 1.1; d[o + 14] = 0.022; d[o + 15] = pf.crownY; }
      keep.set(d.subarray(o, o + 16), n * 16); rel.set(pf.rel.subarray(i * 8, i * 8 + 8), n * 8); n++;
    }
    const pk = packSplats(keep, n, n, rel, L.rampRGB);
    transfer.push(...pk.transfer);
    return pk.msg.pack;
  });
  return { out, transfer };
}

// ------------------------------------------------------------------ what grows in a square (cheap: neighbours ask for it too, for shadows)
function cellTrees(seed, cx, cz) {
  const out = [], step = 4.0, x0 = cx * CELL, z0 = cz * CELL;
  for (let gz = 0; gz < CELL / step; gz++) for (let gx = 0; gx < CELL / step; gx++) {
    const r = hashI(seed, cx * 64 + gx, cz * 64 + gz, 11), r1 = (r & 0xffff) / 65536, r2 = (r >>> 16) / 65536;
    const x = x0 + (gx + 0.15 + 0.7 * r1) * step, z = z0 + (gz + 0.15 + 0.7 * r2) * step;
    const d = forestDensity(seed, x, z);
    const pick = fhash(seed ^ 0x77, Math.floor(x * 7), Math.floor(z * 7));
    if (pick > d * 0.62 + 0.03) continue;
    if (inMonolith(seed, x, z, 3)) continue;   // (nothing grows inside a monolith)
    const y = groundH(seed, x, z), alt = fbm2(seed ^ 0x919, x * 0.01, z * 0.01, 2);
    const q = fhash(seed ^ 0x33, Math.floor(x * 13), Math.floor(z * 13));
    let kind = alt > 0.55 ? (q < 0.75 ? 'pine' : 'birch') : q < 0.45 ? 'oak' : q < 0.65 ? 'pine' : q < 0.85 ? 'birch' : q < 0.95 ? 'dead' : 'oak';
    if (d > 0.85 && q > 0.97) kind = 'giant';
    out.push({ x, y, z, kind, v: (q * 997) | 0, s: 0.8 + 0.5 * fhash(seed ^ 0x91, Math.floor(x * 5), Math.floor(z * 5)) });
  }
  // giants need room: drop anything that stands in one's roots
  for (const g of out) if (g.kind === 'giant') for (const o of out) if (o !== g && o.kind !== 'giant' && Math.hypot(o.x - g.x, o.z - g.z) < 4.5) o.dead = true;
  return out.filter(o => !o.dead);
}

// stamp a prefab: stretched by (sx, sy, sz), turned by yaw about its foot, moved to (x, y, z); a crown sways from crownY up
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
      a0 * m00 + a2 * m02, a1 * sy, a0 * m20 + a2 * m22, d[o + 7], b1 * sy, b0 * m20 + b2 * m22, e0 * m20 + e2 * m22,
      pf.crown >= 0 && i >= pf.crown ? Math.floor(d[o + 11] / 16) * 16 + 14 : d[o + 11],
      pf.crown >= 0 && i >= pf.crown ? phase : d[o + 12],
      pf.crown >= 0 && i >= pf.crown ? 1.1 : d[o + 13],
      pf.crown >= 0 && i >= pf.crown ? 0.022 : d[o + 14],
      pf.crown >= 0 && i >= pf.crown ? y + pf.crownY * sy : d[o + 15]);
  }
  B.lit = null;
}

// a plain growable float buffer of splats, 16 floats each, the same layout ink-studio uses
function makeOut() {
  let cap = 1 << 16, n = 0, buf = new Float32Array(cap * 16), rel = new Float32Array(cap * 8);
  const grow = () => { const nb = new Float32Array(cap * 32); nb.set(buf); buf = nb; const nr = new Float32Array(cap * 16); nr.set(rel); rel = nr; cap *= 2; };
  return {
    lit: null,
    raw(x, y, z, a, c00, c01, c02, pk, c11, c12, c22, k, ph, sp, rg, ex) {
      if (n >= cap) grow();
      const L = this.lit, r = n * 8;
      if (L) { rel[r] = L[0]; rel[r + 1] = L[1]; rel[r + 2] = L[2]; rel[r + 3] = L[3]; rel[r + 4] = L[4]; rel[r + 5] = L[5]; rel[r + 6] = L[6]; rel[r + 7] = 1; }
      else { rel[r] = -1; rel[r + 7] = 0; }
      const o = n * 16;
      buf[o] = x; buf[o + 1] = y; buf[o + 2] = z; buf[o + 3] = a;
      buf[o + 4] = c00; buf[o + 5] = c01; buf[o + 6] = c02; buf[o + 7] = pk;
      buf[o + 8] = c11; buf[o + 9] = c12; buf[o + 10] = c22; buf[o + 11] = k;
      buf[o + 12] = ph; buf[o + 13] = sp; buf[o + 14] = rg; buf[o + 15] = ex;
      n++;
    },
    // a flattened disc (ax: its thin axis, t: thickness, r: radius) or a needle (t long, r thin)
    disc(x, y, z, ax, t, r, rgb, a, k, ph, sp, rg, ex) {
      // covariance = r^2 I + (t^2 - r^2) ax ax^T
      const s = r * r, e = t * t - s, pk = (Math.max(0, Math.min(255, rgb[0])) | 0) + (Math.max(0, Math.min(255, rgb[1])) | 0) * 256 + (Math.max(0, Math.min(255, rgb[2])) | 0) * 65536;
      this.raw(x, y, z, a, s + e * ax[0] * ax[0], e * ax[0] * ax[1], e * ax[0] * ax[2], pk, s + e * ax[1] * ax[1], e * ax[1] * ax[2], s + e * ax[2] * ax[2], k || 0, ph || 0, sp || 0, rg || 0, ex || 0);
    },
    count: () => n,
    take: () => buf.slice(0, n * 16),
    takeRel: () => rel.slice(0, n * 8)
  };
}

const P255 = PAL.map(h => [(h >> 16) & 255, (h >> 8) & 255, h & 255]);
const mixc = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const scl = (c, k) => [c[0] * k, c[1] * k, c[2] * k];

function buildCell(seed, cx, cz, inst, gpuGround) {
  const lib = library(seed), out = makeOut(), x0 = cx * CELL, z0 = cz * CELL;
  const R = (() => { let s = hashI(seed, cx, cz, 5); return () => ((s = (Math.imul(s ^ (s >>> 15), 0x2c1b3c6d) + 0x6d2b79f5) >>> 0) / 4294967296); })();
  const rr = (a, b) => a + (b - a) * R();
  const S = (() => { const l = Math.hypot(SUN[0], SUN[1], SUN[2]); return [SUN[0] / l, SUN[1] / l, SUN[2] / l]; })();

  // trees here, and round about (their shadows reach in)
  const trees = cellTrees(seed, cx, cz), shade = [];
  for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++)
    for (const t of dx || dz ? cellTrees(seed, cx + dx, cz + dz) : trees) {
      const pf = lib[t.kind][t.v % lib[t.kind].length];
      if (!pf.shadowR) continue;
      shade.push([t.x, t.z, pf.shadowR * t.s * 0.95]);   // (the sky is hidden under a crown whatever the hour)
    }
  const near = shade.filter(q => q[0] > x0 - q[2] - 1 && q[0] < x0 + CELL + q[2] + 1 && q[1] > z0 - q[2] - 1 && q[1] < z0 + CELL + q[2] + 1);
  const shadowAt = (x, z) => { let k = 0; for (const s of near) { const dx = x - s[0], dz = z - s[1]; if (Math.abs(dx) > s[2] || Math.abs(dz) > s[2]) continue; const d = Math.hypot(dx, dz) / s[2]; if (d < 1) k = Math.max(k, 1 - d * d); } return k; };

  // the ground: a sheet of flat dabs on a height lattice, coloured by slope and wetness, lit by the sun, darkened under the trees
  // (with gpuGround the page makes the ground and the grass on the graphics card, as fine as the eye needs: none of it is baked here)
  const sp = 0.3, G = gpuGround ? 0 : Math.ceil(CELL / sp) + 2, H = new Float32Array(G * G);
  for (let j = 0; j < G; j++) for (let i = 0; i < G; i++) H[j * G + i] = groundH(seed, x0 + (i - 1) * sp, z0 + (j - 1) * sp);
  for (let j = 1; j < G - 1; j++) for (let i = 1; i < G - 1; i++) {
    const x = x0 + (i - 1 + rr(-0.2, 0.2)) * sp, z = z0 + (j - 1 + rr(-0.2, 0.2)) * sp, y = H[j * G + i];
    const hx = H[j * G + i + 1] - H[j * G + i - 1], hz = H[(j + 1) * G + i] - H[(j - 1) * G + i];
    const n = (() => { const v = [-hx / (2 * sp), 1, -hz / (2 * sp)], l = Math.hypot(v[0], v[1], v[2]); return [v[0] / l, v[1] / l, v[2] / l]; })();
    const slope = 1 - n[1], d = forestDensity(seed, x, z), wet = fbm2(seed ^ 0x4e1, x * 0.08, z * 0.08, 2);
    let base = d > 0.5 ? mixc(P255[13], P255[14], wet) : mixc(P255[14], P255[15], wet + 0.2 * (1 - d));
    if (slope > 0.18) base = mixc(base, P255[17], Math.min(1, (slope - 0.18) * 4));
    if (wet < 0.32) base = mixc(base, P255[18], (0.32 - wet) * 2);
    const sh = shadowAt(x, z);
    out.lit = [-2, (0.5 + rr(-0.03, 0.03)) * (1 - 0.3 * sh), 1.0, 0, n[0], n[1], n[2]];
    out.disc(x, y, z, n, 0.03, sp * 0.6, base, 1);
  }

  out.lit = null;
  // trees, and the things you can bump into (with how each was placed, for the page to collide with)
  // (with inst, the page draws the prefabs itself, each copy where this list says: [kind, variant, x, y, z, sx, sy, sz, yaw, phase])
  const solids = [], KINDS = Object.keys(VARIANTS);
  const put = (kind, v, x, y, z, sx, sy, sz, ph, yaw) => {
    const pf = lib[kind][v];
    if (!inst) stamp(out, pf, x, y, z, sx, sy, sz, ph, yaw);
    if (pf.solid || inst) solids.push([KINDS.indexOf(kind), v, x, y, z, sx, sy, sz, yaw, ph]);
  };
  for (const t of trees) {
    const v = t.v % lib[t.kind].length, st = 1 + (R() - 0.5) * 0.25;
    t.yaw = R() * 6.28;
    put(t.kind, v, t.x, t.y, t.z, t.s * st, t.s, t.s / st, R() * 6.28, t.yaw);
  }

  // undergrowth, logs, rocks, mushrooms
  const n0 = 26;
  for (let k = 0; k < n0; k++) {
    const x = x0 + R() * CELL, z = z0 + R() * CELL, y = groundH(seed, x, z), d = forestDensity(seed, x, z), q = R();
    if (trees.some(t => Math.hypot(t.x - x, t.z - z) < 1.2) || inMonolith(seed, x, z, 1.5)) continue;
    let kind = d > 0.4 ? (q < 0.45 ? 'fern' : q < 0.75 ? 'bush' : q < 0.85 ? 'rock' : q < 0.93 ? 'log' : 'shrooms') : (q < 0.4 ? 'bush' : q < 0.65 ? 'rock' : q < 0.8 ? 'fern' : 'shrooms');
    const v = (R() * lib[kind].length) | 0, s = rr(0.7, 1.3), st = 1 + (R() - 0.5) * 0.4;
    put(kind, v, x, y, z, s * st, s, s / st, R() * 6.28, R() * 6.28);
  }
  for (const t of trees) if (R() < 0.18) { const a = R() * 6.28; put('shrooms', (R() * 3) | 0, t.x + Math.cos(a) * 0.7, groundH(seed, t.x, t.z), t.z + Math.sin(a) * 0.7, 1, 1, 1, 0, R() * 6.28); }

  // grass blades and, in the open, flowers: needles that sway (motion kind 14)
  for (let k = 0; k < (gpuGround ? 0 : 2600); k++) {
    const x = x0 + R() * CELL, z = z0 + R() * CELL, d = forestDensity(seed, x, z);
    if (R() < d * 0.75) continue;
    const y = groundH(seed, x, z), h = rr(0.15, 0.4) * (1.4 - d), sh = shadowAt(x, z);
    const flower = d < 0.35 && R() < 0.12;
    const c = flower ? P255[[32, 33, 8, 28, 33][(R() * 5) | 0]] : mixc(P255[15], P255[16], R());
    out.lit = flower ? [-2, 0.8, 0.5, 0, 0, 1, 0] : [-2, 0.88 * (1 - 0.25 * sh), 0.6, 0, 0, 1, 0];
    out.disc(x, y + (flower ? h * 0.7 : h * 0.5), z, [rr(-0.15, 0.15), 1, rr(-0.15, 0.15)], flower ? 0.07 : h * 0.55, flower ? 0.07 : 0.035, c, 1, 14, R() * 6.28, 1.6, 0.25, y);
  }

  out.lit = null;
  // dusk air: fireflies in the open, low drifting mist, and shafts of the low sun where the canopy is thin
  for (let k = 0; k < 40; k++) {
    const x = x0 + R() * CELL, z = z0 + R() * CELL, d = forestDensity(seed, x, z);
    if (R() < d * 0.6) continue;
    const q = rr(0.03, 0.06);
    out.disc(x, groundH(seed, x, z) + rr(0.4, 2.6), z, [0, 1, 0], q, q, P255[29], 1, 12 + 32, R() * 6.28, rr(0.4, 0.9), 0.35);
  }
  for (let k = 0; k < 70; k++) {
    const x = x0 + R() * CELL, z = z0 + R() * CELL, s = rr(1.6, 3.6);
    out.disc(x, groundH(seed, x, z) + rr(0.2, 1.0), z, [0, 1, 0], s * 0.18, s, P255[R() < 0.5 ? 38 : 39], 0.18, 11, R() * 6.28, rr(0.15, 0.35), 0.6);
  }
  for (let k = 0; k < 6; k++) {
    const x = x0 + R() * CELL, z = z0 + R() * CELL, d = forestDensity(seed, x, z);
    if (d > 0.55) continue;
    const y = groundH(seed, x, z) + 5, L = rr(5, 8);
    out.disc(x - S[0] * L * 0.5, y + S[1] * L * 0.2, z - S[2] * L * 0.5, S, L, rr(0.5, 1.0), P255[31], 0.09, 7 + 32, R() * 6.28, 0.6);
  }

  // solids first, then the soft ones (the page draws solids with a depth buffer and sorts only the soft)
  const data = out.take(), rel0 = out.takeRel(), N = out.count();
  let nSolid = 0;
  for (let i = 0; i < N; i++) if (data[i * 16 + 3] >= 1) nSolid++;
  const res = new Float32Array(N * 16), rel = new Float32Array(N * 8);
  let a = 0, b = nSolid;
  for (let i = 0; i < N; i++) { const at = data[i * 16 + 3] >= 1 ? a++ : b++; res.set(data.subarray(i * 16, i * 16 + 16), at * 16); rel.set(rel0.subarray(i * 8, i * 8 + 8), at * 8); }
  return { data: res, rel, count: N, nSolid, solids, trees: trees.map(t => [t.x, t.z, lib[t.kind][t.v % lib[t.kind].length].trunkR * t.s]) };
}

// what is always far away: a low moon and stars
function buildSky(seed) {
  const out = makeOut(), R = (() => { let s = seed ^ 0x777; return () => ((s = (Math.imul(s ^ (s >>> 15), 0x2c1b3c6d) + 0x6d2b79f5) >>> 0) / 4294967296); })();
  // moon: one big hard-edged dab (a perfect pixel circle), with a few soft craters on its face
  const M = [520, 140, 300], ml = Math.hypot(M[0], M[1], M[2]), mn = [M[0] / ml, M[1] / ml, M[2] / ml];
  out.disc(M[0], M[1], M[2], mn, 0.5, 15, [255, 244, 214], 1, 32);
  for (let k = 0; k < 7; k++) {
    const u = [mn[2], 0, -mn[0]], ul = Math.hypot(u[0], u[2]), a = R() * 6.28, r = R() * 9;
    out.disc(M[0] - mn[0] * 2 + (u[0] / ul) * Math.cos(a) * r, M[1] - mn[1] * 2 + Math.sin(a) * r, M[2] - mn[2] * 2 + (u[2] / ul) * Math.cos(a) * r, mn, 0.3, 1.5 + R() * 2.5, [225, 214, 190], 0.6, 32);
  }
  for (let k = 0; k < 1800; k++) {
    const a = R() * 6.28, e = 0.12 + R() * 1.4, r = 800, q = 0.9 + R() * 1.6;
    out.disc(Math.cos(a) * Math.cos(e) * r, Math.sin(e) * r, Math.sin(a) * Math.cos(e) * r, [0, 1, 0], q, q, R() < 0.8 ? [255, 250, 230] : [255, 220, 180], 1, 1 + 32, R() * 6.28, 0.5 + R() * 1.5);
  }
  const data = out.take(), N = out.count();
  // solids first
  let nSolid = 0;
  for (let i = 0; i < N; i++) if (data[i * 16 + 3] >= 1) nSolid++;
  const res = new Float32Array(N * 16);
  let a = 0, b = nSolid;
  for (let i = 0; i < N; i++) { const at = data[i * 16 + 3] >= 1 ? a++ : b++; res.set(data.subarray(i * 16, i * 16 + 16), at * 16); }
  return { data: res, count: N, nSolid };
}

// ------------------------------------------------------------------ digging: a 4 m column of the world, as the ground minus the spheres dug out of it
// No mesh and no voxels: splats are laid exactly where solid meets air. That is the ground's own surface where nothing has been dug
// (with its grass), and the inside of each dug sphere wherever that lies underground and inside no other sphere. Underground walls
// are coloured by how deep they are (topsoil, earth, clay, stone) and darker the deeper they lie (less sky reaches them).
const DIG_CELL = 4, DIG_SP = 0.07;
const STRATA = [[0.0, [58, 42, 30]], [0.45, [96, 68, 44]], [1.8, [124, 94, 70]], [3.6, [112, 104, 98]], [8, [86, 84, 88]]];
function strataAt(depth, n1) {
  const d = depth + (n1 - 0.5) * 0.6;
  let k = 0; while (k < STRATA.length - 1 && d > STRATA[k + 1][0]) k++;
  if (k === STRATA.length - 1) return STRATA[k][1];
  const [d0, c0] = STRATA[k], [d1, c1] = STRATA[k + 1], t = Math.max(0, Math.min(1, (d - d0) / (d1 - d0)));
  const w = t * t * (3 - 2 * t);
  return [c0[0] + (c1[0] - c0[0]) * w, c0[1] + (c1[1] - c0[1]) * w, c0[2] + (c1[2] - c0[2]) * w];
}
function digChunk(seed, cx, cz, sph) {
  const out = makeOut(), x0 = cx * DIG_CELL, z0 = cz * DIG_CELL, N = sph.length / 4, SP = DIG_SP;
  const R = (() => { let st = hashI(seed, cx, cz, 0x6d1); return () => ((st = (Math.imul(st ^ (st >>> 15), 0x2c1b3c6d) + 0x6d2b79f5) >>> 0) / 4294967296); })();
  // a bite takes out what lies within r * (1 + lump) of its centre, the lump being shared noise: bites run together, ragged
  const dug = (x, y, z, skip, nz) => {
    const k = 1 + DIG_LUMP * nz;
    for (let i = 0; i < N; i++) { if (i === skip) continue; const dx = x - sph[i * 4], dy = y - sph[i * 4 + 1], dz = z - sph[i * 4 + 2], r = sph[i * 4 + 3] * k; if (dx * dx + dy * dy + dz * dz < r * r) return true; }
    return false;
  };
  // the ground where it is still there (coloured as the page colours the ground it grows), with its grass
  const G = Math.round(DIG_CELL / SP);
  for (let j = 0; j < G; j++) for (let i = 0; i < G; i++) {
    const x = x0 + (i + 0.5 + (R() - 0.5) * 0.6) * SP, z = z0 + (j + 0.5 + (R() - 0.5) * 0.6) * SP, y = groundH(seed, x, z);
    const nz = digNoise(seed, x, y, z);
    if (dug(x, y, z, -1, nz)) continue;
    const e = 0.15, hx = groundH(seed, x + e, z) - y, hz = groundH(seed, x, z + e) - y;
    const nl = Math.hypot(hx / e, 1, hz / e), n = [-hx / e / nl, 1 / nl, -hz / e / nl];
    const slope = 1 - n[1], d = forestDensity(seed, x, z), wet = fbm2(seed ^ 0x4e1, x * 0.08, z * 0.08, 2);
    let base = d > 0.5 ? mixc(P255[13], P255[14], wet) : mixc(P255[14], P255[15], wet + 0.2 * (1 - d));
    if (slope > 0.18) base = mixc(base, P255[17], Math.min(1, (slope - 0.18) * 4));
    if (wet < 0.32) base = mixc(base, P255[18], (0.32 - wet) * 2);
    // (round a hole the earth is churned up: bare, crumbly, spilling a little way out)
    let near = 9; for (let k = 0; k < N; k++) near = Math.min(near, Math.hypot(x - sph[k * 4], y - sph[k * 4 + 1], z - sph[k * 4 + 2]) - sph[k * 4 + 3] * (1 + DIG_LUMP * nz));
    const spill = Math.max(0, 1 - near / (0.5 + 0.4 * vnoise3(seed ^ 0x3e, x * 3, 0, z * 3)));
    if (spill > 0) base = mixc(base, strataAt(0.15 + spill * 0.4, R()).map(v => v * (0.85 + 0.3 * R())), Math.min(1, spill * 1.4));
    out.lit = [-2, 0.5 * (1 - 0.3 * Math.max(0, d - 0.35)), 1.0, 0, n[0], n[1], n[2]];
    out.disc(x, y + spill * 0.03 * R(), z, n, 0.012, SP * 0.78, base, 1);
    const tuft = fbm2(seed ^ 0x77d1, x * 0.22, z * 0.22, 2), keep = Math.max(0, Math.min(1, (tuft - 0.38) / 0.24)) * (1 - d * 0.8);
    if (spill < 0.2 && R() < keep * 0.45) {
      const h = (0.1 + 0.22 * R()) * (0.5 + keep), ax = [R() * 0.3 - 0.15, 1, R() * 0.3 - 0.15];
      out.lit = [-2, 0.88 * (1 - 0.25 * Math.max(0, d - 0.35)), 0.6, 0, 0, 1, 0];
      out.disc(x, y + h * 0.5, z, ax, h * 0.55, 0.035, mixc(P255[15], P255[16], R()), 1, 14, R() * 6.28, 1.6, 0.25, y);
    }
  }
  // the walls of what has been dug: each bite's ragged surface, where it is underground and no other bite has taken it.
  // Points are spread over the bite's sphere and pushed in or out by the lump; the normal comes from the lumpy surface itself.
  const surf = (x, y, z, i) => Math.hypot(x - sph[i * 4], y - sph[i * 4 + 1], z - sph[i * 4 + 2]) - sph[i * 4 + 3] * (1 + DIG_LUMP * digNoise(seed, x, y, z));
  for (let i = 0; i < N; i++) {
    const cx_ = sph[i * 4], cy = sph[i * 4 + 1], cz_ = sph[i * 4 + 2], r = sph[i * 4 + 3], rm = r * (1 + DIG_LUMP);
    if (cx_ + rm < x0 || cx_ - rm > x0 + DIG_CELL || cz_ + rm < z0 || cz_ - rm > z0 + DIG_CELL) continue;
    const n = Math.ceil((4 * Math.PI * r * r * 1.15) / (SP * SP * 0.8));
    for (let k = 0; k < n; k++) {
      const yv = 1 - (2 * (k + 0.5)) / n, rr = Math.sqrt(Math.max(0, 1 - yv * yv)), a = k * 2.399963 + i * 0.7;
      const dx = rr * Math.cos(a), dz = rr * Math.sin(a);
      // cheap tests first, on the unlumped point (with room for the lump): outside this column, above ground, or deep in another bite
      const px = cx_ + dx * r, py = cy + yv * r, pz = cz_ + dz * r, lump = r * DIG_LUMP;
      if (px < x0 - lump || px >= x0 + DIG_CELL + lump || pz < z0 - lump || pz >= z0 + DIG_CELL + lump) continue;
      // certainly dug by another bite, however its lumps fall: no need to look closer (cheapest test first)
      let deep = false;
      for (let j = 0; j < N && !deep; j++) { if (j === i) continue; const r2 = sph[j * 4 + 3] * (1 - DIG_LUMP) - lump; if (r2 > 0 && Math.hypot(px - sph[j * 4], py - sph[j * 4 + 1], pz - sph[j * 4 + 2]) < r2) deep = true; }
      if (deep) continue;
      if (py - lump > groundH(seed, px, pz)) continue;
      // where along this direction the lumpy surface is
      const nz0 = digNoise(seed, px, py, pz), rad = r * (1 + DIG_LUMP * nz0);
      const x = cx_ + dx * rad, y = cy + yv * rad, z = cz_ + dz * rad;
      if (x < x0 || x >= x0 + DIG_CELL || z < z0 || z >= z0 + DIG_CELL) continue;
      const gy = groundH(seed, x, z);
      if (y > gy - 0.01 || dug(x, y, z, i, nz0)) continue;
      // the normal: forward differences of the lumpy surface (three looks, not six)
      const h = 0.05, f0 = Math.hypot(x - cx_, y - cy, z - cz_) - rad;
      let gx = surf(x + h, y, z, i) - f0, gyv = surf(x, y + h, z, i) - f0, gz = surf(x, y, z + h, i) - f0;
      const gl = Math.hypot(gx, gyv, gz) || 1; gx /= gl; gyv /= gl; gz /= gl;   // (outward from the hollow: into the earth)
      const depth = gy - y, v = vnoise3(seed ^ 0x51b, x * 2.2, y * 2.2, z * 2.2);
      let col = strataAt(depth, fbm2(seed ^ 0x51a, x * 0.6 + y * 0.4, z * 0.6, 2)).map(c => c * (0.78 + 0.44 * v));
      const g = hash3(seed ^ 0x9e, Math.floor(x * 18), Math.floor(y * 18), Math.floor(z * 18));
      if (depth > 2.5 && g > 0.993) col = [200, 178, 118];          // the odd glint of something in the stone
      else if (depth > 1.2 && g < 0.012) col = [150, 140, 130];     // a pebble
      if (depth < 0.7 && vnoise3(seed ^ 0x7e, x * 5, y * 1.2, z * 5) > 0.82) col = [44, 30, 22];   // roots, near the top
      const sky = Math.exp(-depth / 1.4) * 0.85 + 0.08;                 // how much sky still reaches down here
      out.lit = [-2, 0.5 * sky, 1.0 * sky * sky, 0, -gx, -gyv, -gz];
      out.disc(x, y, z, [-gx, -gyv, -gz], 0.012, SP * 0.72, col, 1);
    }
  }
  const data = out.take(), rel = out.takeRel(), n = out.count();
  return { data, rel, count: n };
}

self.onmessage = e => {
  const m = e.data, seed = m.seed >>> 0;
  if (m.job === 'sky') {
    const r = buildSky(seed);
    const pk = packSplats(r.data, r.count, r.nSolid);
    self.postMessage(Object.assign({ type: 'sky', pal: PAL, cell: CELL }, pk.msg), pk.transfer);
  } else if (m.job === 'creatures') {
    const r = buildCreatures(seed);
    self.postMessage({ type: 'creatures', lib: r.out }, r.transfer);
  } else if (m.job === 'warm') {
    const lib = library(seed), shapes = {};
    for (const kind of Object.keys(VARIANTS)) shapes[kind] = lib[kind].map(pf => pf.solid);
    self.postMessage({ type: 'warm', shapes, kinds: Object.keys(VARIANTS) });
  } else if (m.job === 'dig') {
    const t0 = performance.now(), r = digChunk(seed, m.cx, m.cz, m.sph);
    const pk = packSplats(r.data, r.count, r.count, r.rel, null);
    self.postMessage(Object.assign({ type: 'dig', key: m.key, ver: m.ver, gen: m.gen, ms: performance.now() - t0, bites: m.sph.length / 4 }, pk.msg), pk.transfer);
  } else if (m.job === 'prefabs') {
    const r = prefabPacks(seed, m.lod, m.kinds);
    self.postMessage({ type: 'prefabs', lod: m.lod, kinds: Object.keys(VARIANTS), packs: r.out }, r.transfer);
  } else if (m.job === 'cell') {
    const r = buildCell(seed, m.cx, m.cz, !!m.inst, !!m.gpuGround);
    const pk = packSplats(r.data, r.count, r.nSolid, r.rel, library(seed).rampRGB);
    self.postMessage(Object.assign({ type: 'cell', key: m.key, gen: m.gen, trees: r.trees, solids: r.solids }, pk.msg), pk.transfer);
  }
};
