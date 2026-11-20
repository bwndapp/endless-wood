// "Lighthouse at the edge of sleep": a floating island over a cloud sea at dusk, sculpted from SDFs and baked to pixel-art splats.
module.exports = ({ makeBuilder, makeSculpt, KIT: K }) => ({
  id: 'dream',
  name: 'Lighthouse at the edge of sleep',
  seed: 11,
  build(seed) {
    const PAL = [
      0x120e26, 0x221a3e, 0x34285a, 0x553a70, 0x84507f, 0xc06a88, 0xee9a8a, 0xffcaa0, // 0-7 night -> dusk -> peach
      0xfff2d8, 0x2b3a3c, 0x3e684c, 0x6ea262, 0xb7d87a, 0x46303a, 0x7a4e4a, 0xd9568c, // 8 moon, 9-12 grass, 13-14 bark, 15 blossom deep
      0xff94b8, 0xffd4e2, 0xebe6ee, 0x9f97b6, 0xae3e52, 0xffd27a, 0x6a5a7c, 0x2a2036  // 16-17 blossom, 18-19 white, 20 roof, 21 lamp, 22-23 rock
    ];
    const B = makeBuilder(seed, PAL);
    const S = K.sculpt(makeSculpt(B));
    const rig = K.rig(B, S), M = K.M;
    const ISLE = { tag: 'isle' };
    S.sun = B.norm([0.85, 0.32, 0.55]); // low warm sun from the right
    S.amb = 0.2;
    S.sky = 0.3;

    const rock = { r: [23, 1, 2, 22, 3, 4, 5] };
    const bark = { r: [13, 14] };
    const bloom = { r: [15, 16, 17] };
    const white = { r: [19, 18, 8] };

    // island: four blobs melted together, tapering to a point underneath
    const G = S.grp(0.45);
    S.ball([0, 0, 0], [2.7, 0.7, 2.6], rock, Object.assign({ res: 0.11, bump: [0.12, 1.6] }, G, ISLE));
    S.ball([0.1, -1.1, 0], [2.0, 1.3, 1.9], rock, Object.assign({ res: 0.12, bump: [0.18, 1.2] }, G, ISLE));
    S.ball([0.25, -2.5, 0.1], [1.05, 1.3, 1.0], rock, Object.assign({ res: 0.12, bump: [0.15, 1.4] }, G, ISLE));
    S.ball([0.35, -3.7, 0.15], [0.35, 0.9, 0.35], rock, Object.assign({ res: 0.1 }, G, ISLE));

    // blossom tree
    S.tube([[-0.9, 0.5, 0.4], [-1.05, 1.4, 0.45], [-0.8, 2.2, 0.3], [-0.55, 2.6, 0.2]], 0.2, 0.08, bark, { res: 0.07, tag: 'isle' });
    S.tube([[-0.95, 1.9, 0.4], [-1.6, 2.4, 0.6]], 0.08, 0.04, bark, { res: 0.06, tag: 'canopy' });
    const C = S.grp(0.35);
    [[-0.7, 3.1, 0.3, 0.9], [-1.5, 2.9, 0.6, 0.7], [-0.1, 2.9, 0.1, 0.65], [-0.9, 3.6, -0.1, 0.6], [-1.2, 2.6, -0.4, 0.55], [-0.3, 3.5, 0.6, 0.5]]
      .forEach(([x, y, z, r]) => S.ball([x, y, z], r, bloom, Object.assign({ res: 0.08, bump: [0.1, 3], tag: 'canopy' }, C)));

    // lighthouse
    const LH = [1.1, 0.45, -0.5];
    S.lathe(LH, 2.5, [0.5, 0.33], white, { res: 0.06, tag: 'isle' });
    S.lathe([LH[0], LH[1] + 2.5, LH[2]], 0.12, 0.42, { r: [19, 18] }, { res: 0.05, tag: 'isle' });
    S.lathe([LH[0], LH[1] + 2.62, LH[2]], 0.42, 0.3, { r: [21], em: true }, { res: 0.05, tag: 'isle' });
    S.lathe([LH[0], LH[1] + 3.04, LH[2]], 0.6, t => 0.42 * (1 - t), { r: [13, 20, 6] }, { res: 0.05, tag: 'isle' });
    [[0.8, 0.5], [1.6, -0.3]].forEach(([h, a]) =>
      S.ball([LH[0] + Math.cos(a) * 0.43, LH[1] + h, LH[2] + Math.sin(a) * 0.43 + 0.1], [0.08, 0.12, 0.08], { r: [21], em: true }, { res: 0.03, tag: 'isle' }));
    S.lights.push({ p: [LH[0], LH[1] + 2.85, LH[2]], r: 3.4, s: 0.7 });

    // stepping stones spiralling up toward the moon
    const MOON = [-20, 9.5, -36], STONES = [], DRIFT = [[-5.5, -1.5, 3.5], [5.2, 0.6, 3.0], [4.0, -2.4, -4.5]];
    for (let i = 0; i < 15; i++) {
      const t = i / 14, ang = 0.4 + t * 4.2, rad = 3.2 + t * 1.5;
      const base = [Math.cos(ang) * rad, 0.3 + t * 5.5, Math.sin(ang) * rad];
      const p = [base[0] + (MOON[0] * 0.25 - base[0]) * t * t, base[1] + (MOON[1] * 0.45 - base[1]) * t * t, base[2] + (MOON[2] * 0.25 - base[2]) * t * t];
      S.rock(p, 0.32 - 0.14 * t, { r: [23, 2, 22, 4] }, { res: 0.06, tag: 'st' + i });
      STONES.push(p);
    }
    // little rocks adrift
    [0.7, 0.45, 0.9].forEach((r, k) => S.rock(DRIFT[k], r, rock, { res: 0.08, tag: 'r' + k }));

    // the moon, far off, lit from within
    S.ball(MOON, 5.5, { r: [19, 18, 8, 8], em: true }, { res: 0.3 });

    S.bake();
    rig.own('isle', () => S.cover({ r: [9, 10, 11, 12] }, { up: 0.55, thick: 0.09, where: (x, y, z) => y > 0.15 && y < 1.2 && Math.hypot(x, z) < 3.0 }));   // grass over everything that faces up

    const EYE = [8.6, 3.1, 11.8], away = r => (x, z) => Math.hypot(x - EYE[0], z - EYE[2]) > r;
    // cloud sea and a softer layer of mist round the island
    K.mist(B, { rad: 40, y: -6.5, depth: 1.4, n: 3200, cols: [3, 4, 4, 5, 6, 7], a: 0.6, size: [1.4, 3.6], drift: 0.6, where: away(14) });
    K.mist(B, { rad: 7, y: -3.0, depth: 2.0, n: 200, cols: [5, 6, 7], a: 0.14, size: [0.8, 2.0], drift: 0.5, where: away(9) });

    // warm glow along the far horizon
    for (let k = 0; k < 700; k++) {
      const a = B.R() * B.TAU, r = B.rr(48, 60), s = B.rr(2.5, 6);
      B.axial(Math.cos(a) * r, B.rr(-5.5, -3.2), Math.sin(a) * r, [0, 1, 0], s * 0.25, s, B.P[B.R() < 0.5 ? 6 : 7], 0.35, { nd: true });
    }
    // stars and fireflies: loose dabs
    for (let k = 0; k < 420; k++) {
      const a = B.R() * B.TAU, e = 0.25 + B.R() * 1.1, r = 70;
      const s = 0.07 + B.R() * 0.12;
      B.axial(Math.cos(a) * Math.cos(e) * r, Math.sin(e) * r - 5, Math.sin(a) * Math.cos(e) * r, [0, 1, 0], s, s, B.P[B.R() < 0.8 ? 8 : 17], 1, { nd: true });
    }
    for (let k = 0; k < 70; k++) {
      const s = 0.035 + B.R() * 0.03;
      B.axial(B.rr(-3.5, 3.5), B.rr(-1, 4.5), B.rr(-3.5, 3.5), [0, 1, 0], s, s, B.P[21], 1, { k: 11, ph: B.R() * B.TAU, sp: B.rr(0.4, 0.9), rg: 0.25, nd: true });
    }

    const pool = K.pool(B, 400);
    const W = B.finish({
      cam: { target: [-1.2, 1.4, -2.0], dist: 17, pitch: 0.1, yaw: 0.62 },
      detail: 14,
      dither: 0.3,
      radius: 40,
      fog: { c: 4, start: 0.55, max: 0.45 }
    });
    const st = K.stage(W);
    rig.bind(st);
    const petals = st.add(K.particles(st, pool, { flow: K.flow.sum(K.flow.wind([0.9, -0.25, 0.35]), K.flow.curl(0.8, 0.5)), ground: () => -9 }));
    const PER = 8, w = (2 * Math.PI) / PER, I3 = M.id();
    let next = 0;
    st.add({
      update(dt, t) {
        const bob = 0.2 * Math.sin(w * t), tilt = 0.03 * Math.sin(w * t + 1.2);
        rig.set('isle', M.rot([0, 0, 1], tilt), [0, 0, 0], [0, bob, 0]);
        rig.child('canopy', 'isle', M.rot([0.3, 0, 1], 0.06 * Math.sin(2 * w * t)), [-0.7, 2.4, 0.3]);
        STONES.forEach((p, i) => rig.set('st' + i, M.rot([0, 1, 0], 0.25 * Math.sin(w * t + i)), p, [p[0], p[1] + 0.3 * Math.sin(2 * w * t + i * 0.7), p[2]]));
        DRIFT.forEach((p, k) => rig.set('r' + k, M.rot([0.2, 1, 0.1], 0.4 * Math.sin(w * t + k * 2)), p, [p[0], p[1] + 0.35 * Math.sin(w * t + k * 2.1), p[2]]));
        rig.apply();
        if (t >= next) {
          petals.dust([-0.8 + 0.8 * (Math.random() - 0.5), 3.1 + bob, 0.3 + 0.8 * (Math.random() - 0.5)], 2, [16, 17, 15], 0.6);
          next = t + 0.12;
        }
      }
    });
    W.anim = Object.assign(W.anim || {}, { period: PER });
    return W;
  }
});
