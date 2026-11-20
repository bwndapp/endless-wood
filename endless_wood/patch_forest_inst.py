import io, re
p = r"C:\Users\User\Documents\_ink\explorer\forest\world.js"
s = io.open(p, encoding="utf-8", newline="").read().replace("\r\n", "\n")
def rep(a, b, cnt=1):
    global s
    assert s.count(a) == cnt, (s.count(a), a[:100]); s = s.replace(a, b)

# ---- every prefab's detail follows one factor (the page keeps the same prefab at several)
a0 = s.index("const MAKERS = {"); a1 = s.index("// ------------------------------------------------------------------ creatures")
mk = re.sub(r"res: ([0-9.]+)", r"res: \1 * RESF", s[a0:a1])
s = s[:a0] + mk + s[a1:]
rep("""function sculptor(seed) {
  const B = makeBuilder(seed, PAL), S = KIT.sculpt(makeSculpt(B));""", """let RESF = 1;   // how fine prefabs are sculpted: 1 as they always were, less is denser
function sculptor(seed) {
  const B = makeBuilder(seed, PAL), S = KIT.sculpt(makeSculpt(B));
  // a bake draws on the random stream as many times as it lays dabs, so a finer bake would change every choice made after it (a crown
  // would come out a different crown). Restart the stream after each bake: the shape is the same at every level of detail
  const bake = S.bake; let nb = 0;
  S.bake = () => { const r = bake(); B.reseed(hashI(seed, ++nb, 91, 7)); return r; };""")

# ---- the library at a level of detail (2: as before, used for squares; 1 and 0 finer, made only to be drawn)
rep("""let LIB = null, LIBSEED = -1;
function library(seed) {
  if (LIB && LIBSEED === seed) return LIB;
  LIB = {};
  LIBSEED = seed;
  const ids = new Map(), ramps = [];
  for (const [kind, n] of Object.entries(VARIANTS)) {
    LIB[kind] = [];
    for (let v = 0; v < n; v++) {
      const pf = MAKERS[kind](hashI(seed, v, kind.length, kind.charCodeAt(0)));""", """let LIB = null, LIBSEED = -1;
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
      const pf = MAKERS[kind](hashI(seed, v, kind.length, kind.charCodeAt(0)));""")
rep("""      for (let i = 0; i < pf.count; i++) if (pf.rel[i * 8 + 7] && pf.rel[i * 8] >= 0) pf.rel[i * 8] = map[pf.rel[i * 8]];
      LIB[kind].push(pf);
    }
  }
  Object.defineProperty(LIB, 'ramps', { value: ramps });
  Object.defineProperty(LIB, 'rampRGB', { value: rampTable(ramps, PAL) });
  return LIB;
}""", """      for (let i = 0; i < pf.count; i++) if (pf.rel[i * 8 + 7] && pf.rel[i * 8] >= 0) pf.rel[i * 8] = map[pf.rel[i * 8]];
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
}""")

# ---- a square no longer copies prefabs: it says where each stands
rep("""function buildCell(seed, cx, cz) {""", """function buildCell(seed, cx, cz, inst) {""")
rep("""  const solids = [], KINDS = Object.keys(VARIANTS);
  const put = (kind, v, x, y, z, sx, sy, sz, ph, yaw) => {
    const pf = lib[kind][v];
    stamp(out, pf, x, y, z, sx, sy, sz, ph, yaw);
    if (pf.solid) solids.push([KINDS.indexOf(kind), v, x, y, z, sx, sy, sz, yaw]);
  };""", """  // (with inst, the page draws the prefabs itself, each copy where this list says: [kind, variant, x, y, z, sx, sy, sz, yaw, phase])
  const solids = [], KINDS = Object.keys(VARIANTS);
  const put = (kind, v, x, y, z, sx, sy, sz, ph, yaw) => {
    const pf = lib[kind][v];
    if (!inst) stamp(out, pf, x, y, z, sx, sy, sz, ph, yaw);
    if (pf.solid || inst) solids.push([KINDS.indexOf(kind), v, x, y, z, sx, sy, sz, yaw, ph]);
  };""")
rep("""  } else if (m.job === 'cell') {
    const r = buildCell(seed, m.cx, m.cz);""", """  } else if (m.job === 'prefabs') {
    const r = prefabPacks(seed, m.lod, m.kinds);
    self.postMessage({ type: 'prefabs', lod: m.lod, kinds: Object.keys(VARIANTS), packs: r.out }, r.transfer);
  } else if (m.job === 'cell') {
    const r = buildCell(seed, m.cx, m.cz, !!m.inst);""")
io.open(p, "w", encoding="utf-8", newline="\n").write(s)
print("forest inst ok; res literals:", mk.count("* RESF"))
