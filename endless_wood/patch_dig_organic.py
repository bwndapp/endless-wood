import io
def patch(p, pairs):
    s = io.open(p, encoding="utf-8", newline="").read().replace("\r\n", "\n")
    for a, b in pairs:
        assert s.count(a) == 1, (p, s.count(a), a[:90]); s = s.replace(a, b)
    io.open(p, "w", encoding="utf-8", newline="\n").write(s)

W = r"C:\Users\User\Documents\_ink\explorer\forest\world.js"
s = io.open(W, encoding="utf-8").read()
a0 = s.index("function digChunk(seed, cx, cz, sph) {")
a1 = s.index("self.onmessage = e => {")
s = s[:a0] + """function digChunk(seed, cx, cz, sph) {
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
    const e = 0.15, hx = groundH(seed, x + e, z) - groundH(seed, x - e, z), hz = groundH(seed, x, z + e) - groundH(seed, x, z - e);
    const nl = Math.hypot(hx / (2 * e), 1, hz / (2 * e)), n = [-hx / (2 * e) / nl, 1 / nl, -hz / (2 * e) / nl];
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
      // where along this direction the lumpy surface is (two settling steps)
      let rad = r * (1 + DIG_LUMP * digNoise(seed, cx_ + dx * r, cy + yv * r, cz_ + dz * r));
      const nz1 = digNoise(seed, cx_ + dx * rad, cy + yv * rad, cz_ + dz * rad);
      rad = r * (1 + DIG_LUMP * nz1);
      const x = cx_ + dx * rad, y = cy + yv * rad, z = cz_ + dz * rad;
      if (x < x0 || x >= x0 + DIG_CELL || z < z0 || z >= z0 + DIG_CELL) continue;
      const gy = groundH(seed, x, z);
      if (y > gy - 0.01 || dug(x, y, z, i, digNoise(seed, x, y, z))) continue;
      const h = 0.04;
      let gx = surf(x + h, y, z, i) - surf(x - h, y, z, i), gyv = surf(x, y + h, z, i) - surf(x, y - h, z, i), gz = surf(x, y, z + h, i) - surf(x, y, z - h, i);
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

""" + s[a1:]
s = s.replace("const DIG_CELL = 4, DIG_SP = 0.06;", "const DIG_CELL = 4, DIG_SP = 0.055;")
io.open(W, "w", encoding="utf-8", newline="\n").write(s)

patch(r"C:\Users\User\Documents\_ink\explorer\forest\main.js", [
("const groundH = globalThis.groundH, CELL = globalThis.FOREST_CELL;", "const groundH = globalThis.groundH, CELL = globalThis.FOREST_CELL, digNoise = globalThis.digNoise, DIG_LUMP = globalThis.DIG_LUMP;"),
("const DIG = { cols: new Map(), strokes: [], R: 1.15, every: 0.12, reach: 5, t: 0, on: false, queue: [] };",
 "const DIG = { cols: new Map(), strokes: [], R: 0.95, every: 0.07, reach: 5, t: 0, on: false, queue: [], last: null };"),
("""    let d = y - groundH(seed, x, z);
    for (const sp of list) { const v = sp[3] - Math.hypot(x - sp[0], y - sp[1], z - sp[2]); if (v > d) d = v; }
    return d;""", """    let d = y - groundH(seed, x, z);
    const k = 1 + DIG_LUMP * digNoise(seed, x, y, z);   // (the same lumps the walls are drawn with)
    for (const sp of list) { const v = sp[3] * k - Math.hypot(x - sp[0], y - sp[1], z - sp[2]); if (v > d) d = v; }
    return d;"""),
("""  for (let cx = Math.floor((x - r) / 4); cx <= Math.floor((x + r) / 4); cx++) for (let cz = Math.floor((z - r) / 4); cz <= Math.floor((z + r) / 4); cz++) {
    const k = colKey(cx, cz);
    let c = DIG.cols.get(k);
    if (!c) DIG.cols.set(k, (c = { cx, cz, sph: [], ver: 0, done: -1, busy: false, block: null }));
    c.sph.push(sp); c.ver++;
    if (!DIG.queue.includes(c)) DIG.queue.push(c);
  }
  digSave();""", """  const rm = r * (1 + DIG_LUMP);
  for (let cx = Math.floor((x - rm) / 4); cx <= Math.floor((x + rm) / 4); cx++) for (let cz = Math.floor((z - rm) / 4); cz <= Math.floor((z + rm) / 4); cz++) {
    const k = colKey(cx, cz);
    let c = DIG.cols.get(k);
    if (!c) DIG.cols.set(k, (c = { cx, cz, sph: [], ver: 0, done: -1, busy: false, block: null }));
    c.sph.push(sp); c.ver++;
    if (!DIG.queue.includes(c)) DIG.queue.push(c);
  }
  digSave();"""),
("""    for (let cx = Math.floor((x - r) / 4); cx <= Math.floor((x + r) / 4); cx++) for (let cz = Math.floor((z - r) / 4); cz <= Math.floor((z + r) / 4); cz++) {
      const k = colKey(cx, cz);""", """    const rm = r * (1 + DIG_LUMP);
    for (let cx = Math.floor((x - rm) / 4); cx <= Math.floor((x + rm) / 4); cx++) for (let cz = Math.floor((z - rm) / 4); cz <= Math.floor((z + rm) / 4); cz++) {
      const k = colKey(cx, cz);"""),
("""  // the sphere sits a little beyond the hit, so each bite goes into the ground; never so close it takes the floor from under you
  const R = DIG.R, cx = hit[0] + dir.x * R * 0.55, cy = hit[1] + dir.y * R * 0.55, cz = hit[2] + dir.z * R * 0.55;
  addStroke(cx, cy, cz, R);
  PL.trauma = Math.min(1, PL.trauma + 0.12);""", """  // each bite sits a little beyond the hit, so it goes into the earth; bites differ in size, and one right on top of the last is skipped
  const R = DIG.R * (0.85 + 0.3 * Math.random()), cx = hit[0] + dir.x * R * 0.5, cy = hit[1] + dir.y * R * 0.5, cz = hit[2] + dir.z * R * 0.5;
  if (DIG.last && Math.hypot(cx - DIG.last[0], cy - DIG.last[1], cz - DIG.last[2]) < R * 0.3) return;
  DIG.last = [cx, cy, cz];
  addStroke(cx, cy, cz, R);
  PL.trauma = Math.min(1, PL.trauma + 0.035);"""),
("""    const sph = digNear(c.cx * 4 + 2, c.cz * 4 + 2, 2 + DIG.R + 0.1).flat();""", """    const sph = digNear(c.cx * 4 + 2, c.cz * 4 + 2, 2 + DIG.R * 1.3 * (1 + DIG_LUMP)).flat();"""),
("""  const dl = digNear(x, z, DIG.R + 0.1);
  if (dl.length) {   // dug here""", """  const dl = digNear(x, z, DIG.R * 1.3 * (1 + DIG_LUMP));
  if (dl.length) {   // dug here"""),
])
print("organic ok")
