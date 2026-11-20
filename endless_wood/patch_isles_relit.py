import io
p = r"C:\Users\User\Documents\_ink\explorer\forest\isles_builder.js"
s = io.open(p, encoding="utf-8", newline="").read().replace("\r\n", "\n")
def rep(a, b):
    global s
    assert s.count(a) == 1, (s.count(a), a[:90]); s = s.replace(a, b)

# every builder keeps lighting records; the square's sculptor keeps the shape of everything you can stand on
rep("""const ISLE_ALT = 55;
const post = self.postMessage.bind(self);
let SEED = 0, JOB = null, WALK = null, LAST = null;""", """const ISLE_ALT = 55;
const post = self.postMessage.bind(self);
let SEED = 0, JOB = null, WALK = null, LAST = null, LASTW = null, COL = null, LASTF = null;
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
  if (WALK && !COL) COL = KIT.solid.collect(S, { res: 0.25, band: 1 });
  return S;
};""")
rep("""  WALK = { bridges: [], ladders: [], domes: [], solids: [] };
  const r = _build(seed, cx, cz);""", """  WALK = { bridges: [], ladders: [], domes: [], solids: [] };
  COL = null;
  const r = _build(seed, cx, cz);
  r.rel = LASTW.rel; r.ramps = LASTW.ramps;
  LASTF = COL ? COL.pack() : null;
  COL = null;""")
# the records go where their splats go
rep("""function lift(data, n) {
  const keep = [];
  for (let i = 0; i < n; i++) if (!(data[i * 16 + 3] < 1 && data[i * 16 + 1] < -10)) keep.push(i);
  let nSolid = 0;
  for (const i of keep) if (data[i * 16 + 3] >= 1) nSolid++;
  const out = new Float32Array(keep.length * 16);
  let a = 0, b = nSolid;
  for (const i of keep) {
    const at = data[i * 16 + 3] >= 1 ? a++ : b++, o = at * 16;
    out.set(data.subarray(i * 16, i * 16 + 16), o);""", """function lift(data, n, rel) {
  const keep = [];
  for (let i = 0; i < n; i++) if (!(data[i * 16 + 3] < 1 && data[i * 16 + 1] < -10)) keep.push(i);
  let nSolid = 0;
  for (const i of keep) if (data[i * 16 + 3] >= 1) nSolid++;
  const out = new Float32Array(keep.length * 16), orel = new Float32Array(keep.length * 8);
  let a = 0, b = nSolid;
  for (const i of keep) {
    const at = data[i * 16 + 3] >= 1 ? a++ : b++, o = at * 16;
    out.set(data.subarray(i * 16, i * 16 + 16), o);
    if (rel) orel.set(rel.subarray(i * 8, i * 8 + 8), at * 8);""")
rep("""  return { data: out, count: keep.length, nSolid };
}""", """  return { data: out, rel: orel, count: keep.length, nSolid };
}""")
rep("""  const W = B.finish({});
  return { data: new Float32Array(W.data), count: W.count, list };
}""", """  const W = B.finish({});
  return { data: new Float32Array(W.data), rel: new Float32Array(W.rel), ramps: W.ramps, count: W.count, list };
}""")
rep("""    const walk = LAST, l = lift(m.data, m.count), v = vines(walk, JOB.cx, JOB.cz);""",
"""    const walk = LAST, cellW = { rel: LASTREL, ramps: LASTRAMPS }, l = lift(m.data, m.count, cellW.rel), v = vines(walk, JOB.cx, JOB.cz);""")
rep("""    const pk = packSplats(all, l.count + v.count, l.nSolid + v.count);""", """    // lighting records in the same order; the vines' ramps follow the square's
    const nr = cellW.ramps.length, rel = new Float32Array((l.count + v.count) * 8);
    rel.set(l.rel.subarray(0, l.nSolid * 8), 0);
    const vr = v.rel.slice();
    for (let i = 0; i < v.count; i++) if (vr[i * 8 + 7] && vr[i * 8] >= 0) vr[i * 8] += nr;
    rel.set(vr, l.nSolid * 8);
    rel.set(l.rel.subarray(l.nSolid * 8, l.count * 8), (l.nSolid + v.count) * 8);
    const pk = packSplats(all, l.count + v.count, l.nSolid + v.count, rel, rampTable(cellW.ramps.concat(v.ramps), PAL));
    if (LASTF) LASTF.oy = ISLE_ALT;""")
rep("""    post(Object.assign({ type: 'cell', key: m.key, gen: m.gen, hi: !!JOB.hi, walk: lifted }, pk.msg), pk.transfer);""",
"""    post(Object.assign({ type: 'cell', key: m.key, gen: m.gen, hi: !!JOB.hi, walk: lifted, shape: LASTF }, pk.msg), pk.transfer);""")
# world.js's buildCell copies W.data and drops the rest: keep the records of the square's builder as it finishes
rep("""  r.rel = LASTW.rel; r.ramps = LASTW.ramps;""", """  LASTREL = LASTW.rel; LASTRAMPS = LASTW.ramps;""")
rep("""let SEED = 0, JOB = null, WALK = null, LAST = null, LASTW = null, COL = null, LASTF = null;""",
"""let SEED = 0, JOB = null, WALK = null, LAST = null, LASTW = null, COL = null, LASTF = null, LASTREL = null, LASTRAMPS = null;""")
io.open(p, "w", encoding="utf-8", newline="\n").write(s)
print("isles ok")
