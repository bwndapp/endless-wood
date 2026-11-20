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
function sculptor(seed) {
  const B = makeBuilder(seed, PAL), S = KIT.sculpt(makeSculpt(B));
  S.sun = B.norm(SUN);
  S.amb = 0.22;
  S.sky = 0.32;
  return { B, S };
}
// bake the trunk first and the crown after, so the crown's splats are known (they sway in the wind)
function finishPrefab(B, S, crownFrom, info) {
  const W = B.finish({});
  return Object.assign({ data: new Float32Array(W.data), count: W.count, crown: crownFrom }, info);
}

const MAKERS = {
  oak(seed) {
    const { B, S } = sculptor(seed), h = B.rr(3.2, 4.6), lean = B.rr(-0.3, 0.3);
    S.tube([[0, -0.3, 0], [lean * 0.3, h * 0.5, 0.1], [lean, h, 0]], 0.36, 0.17, BARK, { res: 0.16 });
    for (let k = 0; k < 3; k++) {
      const a = B.R() * 6.28, y = h * B.rr(0.55, 0.85);
      S.tube([[lean * 0.6, y, 0], [Math.cos(a) * 1.4, y + 0.9, Math.sin(a) * 1.4]], 0.12, 0.05, BARK, { res: 0.1 });
    }
    S.bake();
    const crown = B.count(), G = S.grp(0.6), R = B.rr(1.6, 2.3);
    for (let k = 0; k < 7; k++)
      S.ball([lean + B.rr(-1.3, 1.3), h + B.rr(-0.3, 1.4), B.rr(-1.3, 1.3)], R * B.rr(0.55, 0.9), LEAF, Object.assign({ res: 0.34, bump: [0.18, 2.2] }, G));
    S.bake();
    return finishPrefab(B, S, crown, { trunkR: 0.36, crownY: h - 0.6, shadowR: R * 1.3, top: h + R });
  },
  pine(seed) {
    const { B, S } = sculptor(seed), h = B.rr(6.5, 10);
    S.tube([[0, -0.3, 0], [0, h, 0]], 0.3, 0.07, BARK, { res: 0.16 });
    S.bake();
    const crown = B.count(), tiers = 5 + ((B.R() * 3) | 0), R0 = B.rr(1.6, 2.2);
    for (let k = 0; k < tiers; k++) {
      const t = k / tiers, y = h * (0.28 + 0.66 * t), r = R0 * (1 - t * 0.8);
      S.lathe([0, y, 0], 1.5, t2 => r * (1 - t2), PINE, { res: 0.3 });
    }
    S.bake();
    return finishPrefab(B, S, crown, { trunkR: 0.3, crownY: h * 0.28, shadowR: R0 * 0.9, top: h + 1.5 });
  },
  birch(seed) {
    const { B, S } = sculptor(seed), h = B.rr(4.5, 6.5), lean = B.rr(-0.4, 0.4);
    const bark = { r: [21, 22, 22], tex: (x, y) => ((y * 3.1 + Math.sin(x * 40) * 0.3) % 1 < 0.13 ? 23 : undefined) };
    S.tube([[0, -0.3, 0], [lean * 0.5, h * 0.6, 0], [lean, h, 0.2]], 0.19, 0.09, bark, { res: 0.09 });
    S.bake();
    const crown = B.count(), G = S.grp(0.4);
    for (let k = 0; k < 6; k++)
      S.ball([lean + B.rr(-0.9, 0.9), h * B.rr(0.7, 1.05), B.rr(-0.9, 0.9)], B.rr(0.6, 1.0), { r: [4, 5, 6, 7, 8] }, Object.assign({ res: 0.28, bump: [0.12, 3] }, G));
    S.bake();
    return finishPrefab(B, S, crown, { trunkR: 0.19, crownY: h * 0.6, shadowR: 1.2, top: h + 1 });
  },
  giant(seed) {
    const { B, S } = sculptor(seed), h = B.rr(7, 9);
    S.tube([[0, -0.5, 0], [0.3, h * 0.5, 0], [0, h, 0.3]], 1.15, 0.55, BARK, { res: 0.22 });
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * 6.28 + B.rr(-0.3, 0.3);
      S.tube([[Math.cos(a) * 0.6, 0.9, Math.sin(a) * 0.6], [Math.cos(a) * 1.8, 0.1, Math.sin(a) * 1.8], [Math.cos(a) * 2.6, -0.4, Math.sin(a) * 2.6]], 0.42, 0.12, BARK, { res: 0.13 });
    }
    for (let k = 0; k < 4; k++) {
      const a = B.R() * 6.28, y = h * B.rr(0.6, 0.9);
      S.tube([[0, y, 0], [Math.cos(a) * 3, y + 1.6, Math.sin(a) * 3]], 0.3, 0.12, BARK, { res: 0.13 });
    }
    S.bake();
    const crown = B.count(), G = S.grp(0.9);
    for (let k = 0; k < 9; k++)
      S.ball([B.rr(-3.2, 3.2), h + B.rr(0, 2.6), B.rr(-3.2, 3.2)], B.rr(1.8, 2.8), LEAF, Object.assign({ res: 0.42, bump: [0.25, 1.5] }, G));
    S.bake();
    return finishPrefab(B, S, crown, { trunkR: 1.15, crownY: h - 0.5, shadowR: 4.2, top: h + 5 });
  },
  dead(seed) {
    const { B, S } = sculptor(seed), h = B.rr(3.5, 6);
    const grey = { r: [1, 9, 10, 20] };
    S.tube([[0, -0.3, 0], [B.rr(-0.3, 0.3), h, 0]], 0.3, 0.08, grey, { res: 0.11 });
    for (let k = 0; k < 5; k++) {
      const a = B.R() * 6.28, y = h * B.rr(0.35, 0.9), l = B.rr(0.8, 1.8);
      S.tube([[0, y, 0], [Math.cos(a) * l * 0.6, y + 0.4, Math.sin(a) * l * 0.6], [Math.cos(a) * l, y + 1.1, Math.sin(a) * l]], 0.09, 0.025, grey, { res: 0.08 });
    }
    S.bake();
    return finishPrefab(B, S, -1, { trunkR: 0.3, crownY: h, shadowR: 0, top: h + 1 });
  },
  bush(seed) {
    const { B, S } = sculptor(seed), G = S.grp(0.3), n = 3 + ((B.R() * 3) | 0);
    for (let k = 0; k < n; k++) S.ball([B.rr(-0.6, 0.6), B.rr(0.2, 0.6), B.rr(-0.6, 0.6)], B.rr(0.4, 0.7), { r: [3, 4, 5, 6, 7] }, Object.assign({ res: 0.2, bump: [0.1, 3] }, G));
    S.bake();
    return finishPrefab(B, S, 0, { trunkR: 0, crownY: 0, shadowR: 0, top: 1.2 });
  },
  fern(seed) {
    const { B, S } = sculptor(seed), n = 6 + ((B.R() * 4) | 0);
    for (let k = 0; k < n; k++) {
      const a = (k / n) * 6.28 + B.rr(-0.2, 0.2), l = B.rr(0.7, 1.1);
      S.tube([[0, 0, 0], [Math.cos(a) * l * 0.4, 0.55, Math.sin(a) * l * 0.4], [Math.cos(a) * l, 0.35, Math.sin(a) * l], [Math.cos(a) * l * 1.2, 0.05, Math.sin(a) * l * 1.2]], 0.07, 0.02, { r: [3, 4, 5, 6] }, { res: 0.06 });
    }
    S.bake();
    return finishPrefab(B, S, 0, { trunkR: 0, crownY: 0, shadowR: 0, top: 0.6 });
  },
  shrooms(seed) {
    const { B, S } = sculptor(seed), n = 2 + ((B.R() * 4) | 0);
    const cap = { r: [27, 27, 33], tex: (x, y, z) => (Math.sin(x * 23) * Math.sin(z * 19) > 0.72 ? 28 : undefined) };
    for (let k = 0; k < n; k++) {
      const x = B.rr(-0.5, 0.5), z = B.rr(-0.5, 0.5), h = B.rr(0.2, 0.45);
      S.lathe([x, -0.05, z], h, 0.06, { r: [21, 28] }, { res: 0.05 });
      S.ball([x, h, z], [h * 0.75, h * 0.38, h * 0.75], cap, { res: 0.06 });
    }
    S.bake();
    return finishPrefab(B, S, -1, { trunkR: 0, crownY: 0, shadowR: 0, top: 0.5 });
  },
  rock(seed) {
    const { B, S } = sculptor(seed);
    S.rock([0, 0.1, 0], B.rr(0.5, 1.2), STONE, { res: 0.16 });
    S.bake();
    S.cover({ r: [13, 14, 15] }, { up: 0.6, thick: 0.05 });
    return finishPrefab(B, S, -1, { trunkR: 0, crownY: 0, shadowR: 0, top: 1 });
  },
  log(seed) {
    const { B, S } = sculptor(seed), l = B.rr(2.5, 4.5);
    S.tube([[-l / 2, 0.25, 0], [0, 0.32, 0.1], [l / 2, 0.22, 0]], 0.36, 0.3, BARK, { res: 0.1 });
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
  return { data: new Float32Array(W.data), count: W.count };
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
    const ORANGE = { r: [9, 11, 36, 36] }, legs = [[-0.09, 0.25], [0.09, 0.25], [-0.09, -0.25], [0.09, -0.25]];
    const r = creatureBake(seed, [
      [0, (S) => { S.ball([0, 0.42, 0], [0.15, 0.17, 0.42], ORANGE, { res: 0.04 }); S.ball([0, 0.36, 0.12], [0.1, 0.1, 0.22], { r: [21, 22, 22] }, { res: 0.035 }); }],
      ...legs.map(([x, z], k) => [k + 1, (S) => { S.tube([[x, 0.38, z], [x, 0.2, z], [x, 0.03, z]], 0.045, 0.03, { r: [0, 1, 9] }, { res: 0.03 }); }]),
      [5, (S) => {
        S.ball([0, 0.55, 0.48], [0.12, 0.11, 0.13], ORANGE, { res: 0.03 });
        S.tube([[0, 0.52, 0.55], [0, 0.49, 0.72]], 0.06, 0.02, ORANGE, { res: 0.025 });
        S.ball([0, 0.49, 0.73], 0.022, { r: [0] }, { res: 0.015 });
        for (const sx of [-1, 1]) S.tube([[sx * 0.07, 0.62, 0.46], [sx * 0.09, 0.76, 0.45]], 0.04, 0.008, { r: [0, 9, 36] }, { res: 0.02 });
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
      const pk = packSplats(c.data, c.count, c.count);   // all solid
      // (positions are packed relative to the centre of its splats; pack.origin says where that is, in the creature's own frame)
      out[kind].push(Object.assign(pk.msg.pack, { pivots: c.pivots, walker: c.walker }));
      transfer.push(...pk.transfer);
    }
  }
  return { out, transfer };
}

const VARIANTS = { oak: 4, pine: 4, birch: 3, giant: 2, dead: 2, bush: 4, fern: 3, shrooms: 3, rock: 3, log: 2 };
let LIB = null, LIBSEED = -1;
function library(seed) {
  if (LIB && LIBSEED === seed) return LIB;
  LIB = {};
  LIBSEED = seed;
  for (const [kind, n] of Object.entries(VARIANTS)) {
    LIB[kind] = [];
    for (let v = 0; v < n; v++) LIB[kind].push(MAKERS[kind](hashI(seed, v, kind.length, kind.charCodeAt(0))));
  }
  return LIB;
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

// stamp a prefab: stretched by (sx, sy, sz), moved to (x, y, z); a crown sways from crownY up
function stamp(B, pf, x, y, z, sx, sy, sz, phase) {
  const d = pf.data, n = pf.count;
  for (let i = 0; i < n; i++) {
    const o = i * 16, a = d[o + 3];
    const px = x + d[o] * sx, py = y + d[o + 1] * sy, pz = z + d[o + 2] * sz;
    B.raw(px, py, pz, a,
      d[o + 4] * sx * sx, d[o + 5] * sx * sy, d[o + 6] * sx * sz, d[o + 7], d[o + 8] * sy * sy, d[o + 9] * sy * sz, d[o + 10] * sz * sz,
      pf.crown >= 0 && i >= pf.crown ? Math.floor(d[o + 11] / 16) * 16 + 14 : d[o + 11],
      pf.crown >= 0 && i >= pf.crown ? phase : d[o + 12],
      pf.crown >= 0 && i >= pf.crown ? 1.1 : d[o + 13],
      pf.crown >= 0 && i >= pf.crown ? 0.022 : d[o + 14],
      pf.crown >= 0 && i >= pf.crown ? y + pf.crownY * sy : d[o + 15]);
  }
}

// a plain growable float buffer of splats, 16 floats each, the same layout ink-studio uses
function makeOut() {
  let cap = 1 << 16, n = 0, buf = new Float32Array(cap * 16);
  const grow = () => { const nb = new Float32Array(cap * 32); nb.set(buf); buf = nb; cap *= 2; };
  return {
    raw(x, y, z, a, c00, c01, c02, pk, c11, c12, c22, k, ph, sp, rg, ex) {
      if (n >= cap) grow();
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
    take: () => buf.slice(0, n * 16)
  };
}

const P255 = PAL.map(h => [(h >> 16) & 255, (h >> 8) & 255, h & 255]);
const mixc = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const scl = (c, k) => [c[0] * k, c[1] * k, c[2] * k];

function buildCell(seed, cx, cz) {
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
      const hc = pf.crownY * t.s + pf.shadowR * 0.6;
      shade.push([t.x - (S[0] / S[1]) * hc, t.z - (S[2] / S[1]) * hc, pf.shadowR * t.s * 0.85]);
    }
  const near = shade.filter(q => q[0] > x0 - q[2] - 1 && q[0] < x0 + CELL + q[2] + 1 && q[1] > z0 - q[2] - 1 && q[1] < z0 + CELL + q[2] + 1);
  const shadowAt = (x, z) => { let k = 0; for (const s of near) { const dx = x - s[0], dz = z - s[1]; if (Math.abs(dx) > s[2] || Math.abs(dz) > s[2]) continue; const d = Math.hypot(dx, dz) / s[2]; if (d < 1) k = Math.max(k, 1 - d * d); } return k; };

  // the ground: a sheet of flat dabs on a height lattice, coloured by slope and wetness, lit by the sun, darkened under the trees
  const sp = 0.3, G = Math.ceil(CELL / sp) + 2, H = new Float32Array(G * G);
  for (let j = 0; j < G; j++) for (let i = 0; i < G; i++) H[j * G + i] = groundH(seed, x0 + (i - 1) * sp, z0 + (j - 1) * sp);
  for (let j = 1; j < G - 1; j++) for (let i = 1; i < G - 1; i++) {
    const x = x0 + (i - 1 + rr(-0.2, 0.2)) * sp, z = z0 + (j - 1 + rr(-0.2, 0.2)) * sp, y = H[j * G + i];
    const hx = H[j * G + i + 1] - H[j * G + i - 1], hz = H[(j + 1) * G + i] - H[(j - 1) * G + i];
    const n = (() => { const v = [-hx / (2 * sp), 1, -hz / (2 * sp)], l = Math.hypot(v[0], v[1], v[2]); return [v[0] / l, v[1] / l, v[2] / l]; })();
    const slope = 1 - n[1], d = forestDensity(seed, x, z), wet = fbm2(seed ^ 0x4e1, x * 0.08, z * 0.08, 2);
    let base = d > 0.5 ? mixc(P255[13], P255[14], wet) : mixc(P255[14], P255[15], wet + 0.2 * (1 - d));
    if (slope > 0.18) base = mixc(base, P255[17], Math.min(1, (slope - 0.18) * 4));
    if (wet < 0.32) base = mixc(base, P255[18], (0.32 - wet) * 2);
    const lam = Math.max(0, n[0] * S[0] + n[1] * S[1] + n[2] * S[2]), sh = shadowAt(x, z);
    const light = 0.42 + 0.95 * lam * (1 - 0.8 * sh) + rr(-0.03, 0.03);
    let col = scl(base, light);
    if (sh < 0.2 && lam > 0.3) col = mixc(col, P255[30], 0.12);   // warm where the low sun gets through
    out.disc(x, y, z, n, 0.03, sp * 0.6, col, 1);
  }

  // trees
  for (const t of trees) {
    const pf = lib[t.kind][t.v % lib[t.kind].length], st = 1 + (R() - 0.5) * 0.25;
    stamp(out, pf, t.x, t.y, t.z, t.s * st, t.s, t.s / st, R() * 6.28);
  }

  // undergrowth, logs, rocks, mushrooms
  const n0 = 26;
  for (let k = 0; k < n0; k++) {
    const x = x0 + R() * CELL, z = z0 + R() * CELL, y = groundH(seed, x, z), d = forestDensity(seed, x, z), q = R();
    if (trees.some(t => Math.hypot(t.x - x, t.z - z) < 1.2)) continue;
    let kind = d > 0.4 ? (q < 0.45 ? 'fern' : q < 0.75 ? 'bush' : q < 0.85 ? 'rock' : q < 0.93 ? 'log' : 'shrooms') : (q < 0.4 ? 'bush' : q < 0.65 ? 'rock' : q < 0.8 ? 'fern' : 'shrooms');
    const pf = lib[kind][(R() * lib[kind].length) | 0], s = rr(0.7, 1.3), st = 1 + (R() - 0.5) * 0.4;
    stamp(out, pf, x, y, z, s * st, s, s / st, R() * 6.28);
  }
  for (const t of trees) if (R() < 0.18) { const a = R() * 6.28, pf = lib.shrooms[(R() * 3) | 0]; stamp(out, pf, t.x + Math.cos(a) * 0.7, groundH(seed, t.x, t.z), t.z + Math.sin(a) * 0.7, 1, 1, 1, 0); }

  // grass blades and, in the open, flowers: needles that sway (motion kind 14)
  for (let k = 0; k < 2600; k++) {
    const x = x0 + R() * CELL, z = z0 + R() * CELL, d = forestDensity(seed, x, z);
    if (R() < d * 0.75) continue;
    const y = groundH(seed, x, z), h = rr(0.15, 0.4) * (1.4 - d), sh = shadowAt(x, z);
    const flower = d < 0.35 && R() < 0.12;
    const c = flower ? P255[[32, 33, 8, 28, 33][(R() * 5) | 0]] : scl(mixc(P255[15], P255[16], R()), 0.75 + 0.5 * (1 - sh));
    out.disc(x, y + (flower ? h * 0.7 : h * 0.5), z, [rr(-0.15, 0.15), 1, rr(-0.15, 0.15)], flower ? 0.07 : h * 0.55, flower ? 0.07 : 0.035, c, 1, 14, R() * 6.28, 1.6, 0.25, y);
  }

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
  const data = out.take(), N = out.count();
  let nSolid = 0;
  for (let i = 0; i < N; i++) if (data[i * 16 + 3] >= 1) nSolid++;
  const res = new Float32Array(N * 16);
  let a = 0, b = nSolid;
  for (let i = 0; i < N; i++) { const at = data[i * 16 + 3] >= 1 ? a++ : b++; res.set(data.subarray(i * 16, i * 16 + 16), at * 16); }
  return { data: res, count: N, nSolid, trees: trees.map(t => [t.x, t.z, lib[t.kind][t.v % lib[t.kind].length].trunkR * t.s]) };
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
    library(seed);
    self.postMessage({ type: 'warm' });
  } else if (m.job === 'cell') {
    const r = buildCell(seed, m.cx, m.cz);
    const pk = packSplats(r.data, r.count, r.nSolid);
    self.postMessage(Object.assign({ type: 'cell', key: m.key, gen: m.gen, trees: r.trees }, pk.msg), pk.transfer);
  }
};
