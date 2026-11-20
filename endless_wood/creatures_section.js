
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
