import io
p = r"C:\Users\User\Documents\_ink\explorer\forest\world.js"
s = io.open(p, encoding="utf-8", newline="").read().replace("\r\n", "\n")
def rep(a, b):
    global s
    assert s.count(a) == 1, (s.count(a), a[:90]); s = s.replace(a, b)

rep("""self.onmessage = e => {""", """// ------------------------------------------------------------------ digging: a 4 m column of the world, as the ground minus the spheres dug out of it
// No mesh and no voxels: splats are laid exactly where solid meets air. That is the ground's own surface where nothing has been dug
// (with its grass), and the inside of each dug sphere wherever that lies underground and inside no other sphere. Underground walls
// are coloured by how deep they are (topsoil, earth, clay, stone) and darker the deeper they lie (less sky reaches them).
const DIG_CELL = 4, DIG_SP = 0.06;
const STRATA = [[0.0, [58, 42, 30]], [0.45, [96, 68, 44]], [1.8, [138, 88, 56]], [3.6, [112, 104, 98]], [8, [86, 84, 88]]];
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
  const dug = (x, y, z, skip) => { for (let i = 0; i < N; i++) { if (i === skip) continue; const dx = x - sph[i * 4], dy = y - sph[i * 4 + 1], dz = z - sph[i * 4 + 2], r = sph[i * 4 + 3]; if (dx * dx + dy * dy + dz * dz < r * r) return true; } return false; };
  // the ground where it is still there (coloured as the page colours the ground it grows), with its grass
  const G = Math.round(DIG_CELL / SP);
  for (let j = 0; j < G; j++) for (let i = 0; i < G; i++) {
    const x = x0 + (i + 0.5 + (R() - 0.5) * 0.6) * SP, z = z0 + (j + 0.5 + (R() - 0.5) * 0.6) * SP, y = groundH(seed, x, z);
    if (dug(x, y, z, -1)) continue;
    const e = 0.15, hx = groundH(seed, x + e, z) - groundH(seed, x - e, z), hz = groundH(seed, x, z + e) - groundH(seed, x, z - e);
    const nl = Math.hypot(hx / (2 * e), 1, hz / (2 * e)), n = [-hx / (2 * e) / nl, 1 / nl, -hz / (2 * e) / nl];
    const slope = 1 - n[1], d = forestDensity(seed, x, z), wet = fbm2(seed ^ 0x4e1, x * 0.08, z * 0.08, 2);
    let base = d > 0.5 ? mixc(P255[13], P255[14], wet) : mixc(P255[14], P255[15], wet + 0.2 * (1 - d));
    if (slope > 0.18) base = mixc(base, P255[17], Math.min(1, (slope - 0.18) * 4));
    if (wet < 0.32) base = mixc(base, P255[18], (0.32 - wet) * 2);
    // (a dug edge shows bare earth a little way back from the hole)
    let near = 9; for (let k = 0; k < N; k++) near = Math.min(near, Math.hypot(x - sph[k * 4], y - sph[k * 4 + 1], z - sph[k * 4 + 2]) - sph[k * 4 + 3]);
    if (near < 0.35) base = mixc(base, strataAt(0.2, R()), 1 - near / 0.35);
    out.lit = [-2, 0.5 * (1 - 0.3 * Math.max(0, d - 0.35)), 1.0, 0, n[0], n[1], n[2]];
    out.disc(x, y, z, n, 0.012, SP * 0.75, base, 1);
    const tuft = fbm2(seed ^ 0x77d1, x * 0.22, z * 0.22, 2), keep = Math.max(0, Math.min(1, (tuft - 0.38) / 0.24)) * (1 - d * 0.8);
    if (near > 0.25 && R() < keep * 0.45) {
      const h = (0.1 + 0.22 * R()) * (0.5 + keep), ax = [R() * 0.3 - 0.15, 1, R() * 0.3 - 0.15];
      out.lit = [-2, 0.88 * (1 - 0.25 * Math.max(0, d - 0.35)), 0.6, 0, 0, 1, 0];
      out.disc(x, y + h * 0.5, z, ax, h * 0.55, 0.035, mixc(P255[15], P255[16], R()), 1, 14, R() * 6.28, 1.6, 0.25, y);
    }
  }
  // the walls of what has been dug: inside each sphere, where it is underground and no other sphere has taken it
  for (let i = 0; i < N; i++) {
    const cx_ = sph[i * 4], cy = sph[i * 4 + 1], cz_ = sph[i * 4 + 2], r = sph[i * 4 + 3];
    if (cx_ + r < x0 || cx_ - r > x0 + DIG_CELL || cz_ + r < z0 || cz_ - r > z0 + DIG_CELL) continue;
    const n = Math.ceil((4 * Math.PI * r * r) / (SP * SP * 0.8));
    for (let k = 0; k < n; k++) {
      const yv = 1 - (2 * (k + 0.5)) / n, rr = Math.sqrt(Math.max(0, 1 - yv * yv)), a = k * 2.399963 + i * 0.7;
      const dx = rr * Math.cos(a), dz = rr * Math.sin(a), x = cx_ + dx * r, y = cy + yv * r, z = cz_ + dz * r;
      if (x < x0 || x >= x0 + DIG_CELL || z < z0 || z >= z0 + DIG_CELL) continue;
      const gy = groundH(seed, x, z);
      if (y > gy - 0.01 || dug(x, y, z, i)) continue;
      const depth = gy - y, n1 = fhash(seed ^ 0x5e1, Math.floor(x * 7), Math.floor(z * 7 + y * 7));
      let col = strataAt(depth, fbm2(seed ^ 0x51a, x * 0.6 + y * 0.4, z * 0.6, 2));
      col = col.map(v => v * (0.82 + 0.36 * n1));
      if (depth > 2.5 && n1 > 0.985) col = [196, 176, 120];   // the odd glint of something in the stone
      if (depth < 0.6 && n1 < 0.04) col = [40, 28, 20];        // roots near the top
      const sky = Math.exp(-depth / 1.4) * 0.85 + 0.08;          // how much sky still reaches down here
      out.lit = [-2, 0.5 * sky, 1.0 * sky * sky, 0, -dx, -yv, -dz];
      out.disc(x, y, z, [-dx, -yv, -dz], 0.012, SP * 0.75, col, 1);
    }
  }
  const data = out.take(), rel = out.takeRel(), n = out.count();
  return { data, rel, count: n };
}

self.onmessage = e => {""")
rep("""  } else if (m.job === 'prefabs') {""", """  } else if (m.job === 'dig') {
    const r = digChunk(seed, m.cx, m.cz, m.sph);
    const pk = packSplats(r.data, r.count, r.count, r.rel, null);
    self.postMessage(Object.assign({ type: 'dig', key: m.key, ver: m.ver, gen: m.gen }, pk.msg), pk.transfer);
  } else if (m.job === 'prefabs') {""")
io.open(p, "w", encoding="utf-8", newline="\n").write(s)
print("world dig ok")
