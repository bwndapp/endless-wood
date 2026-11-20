# The floating origin: the graphics card works relative to RB (snapped to a 2560 m grid near the eye); terrain noise on the card is
# evaluated exactly at any distance (per-frequency lattice offsets worked out on the CPU in double precision); worker-baked splats
# are kept local to their cell / island square, with the offset added back in double precision.
import io, shutil
F = "C:/Users/User/Documents/_ink/explorer/forest/"
for f in ["main.js", "world.js", "isles_builder.js", "solid.js"]:
    shutil.copy(F + f, F + "_old/" + f.replace(".js", ".pre_rebase.js"))
shutil.copy(F + "../world.js", F + "_old/sampleworld.pre_rebase.js")

def patch(path, pairs):
    s = io.open(path, encoding="utf-8").read()
    for a, b in pairs:
        n = s.count(a)
        assert n == 1, (path, n, a[:90])
        s = s.replace(a, b)
    io.open(path, "w", encoding="utf-8", newline="\n").write(s)

# ------------------------------------------------------------------ main.js
m = io.open(F + "main.js", encoding="utf-8").read()
a = m.index("// (the slow parts of the ground, already worked out")
b = m.index("uniform int gN, gLevels;")
NEW_TERRAIN = r"""// The floating origin: positions on the graphics card are relative to RB (world = RB + rel; see rbSet). Noise is still worked out
// exactly however far out you are: for each frequency the page hands over RB times it, split into a whole lattice step (nI) and
// the part left over (nF), so only small numbers ever meet here
uniform ivec2 rbK, rgK; uniform vec2 rbF, rgF, ttON, ttOF;
uniform ivec2 nI[${NK}]; uniform vec2 nF[${NK}]; uniform float nS[${NK}];
float vnoiseK(uint seed, vec2 r, int k, vec2 off) {
  vec2 q = r * nS[k] + nF[k] + off, f = floor(q), u = q - f, s = u * u * (3.0 - 2.0 * u); ivec2 i = ivec2(f) + nI[k];
  float a = fhash(seed, i.x, i.y), b = fhash(seed, i.x + 1, i.y), c = fhash(seed, i.x, i.y + 1), d = fhash(seed, i.x + 1, i.y + 1);
  return (a + (b - a) * s.x) * (1.0 - s.y) + (c + (d - c) * s.x) * s.y;
}
float fbmK(uint seed, vec2 r, int k0, int oct) {
  float s = 0.0, a = 0.5, n = 0.0;
  for (int i = 0; i < 6; i++) { if (i >= oct) break; s += a * vnoiseK(seed + uint(i) * 1013u, r, k0 + i, vec2(0.0)); n += a; a *= 0.5; }
  return s / n;
}
float ridgedK(uint seed, vec2 r, int k0, int oct) {
  float s = 0.0, a = 0.5, n = 0.0;
  for (int i = 0; i < 6; i++) { if (i >= oct) break; float v = 1.0 - abs(2.0 * vnoiseK(seed + uint(i) * 1013u, r, k0 + i, vec2(0.0)) - 1.0); s += a * v * v; n += a; a *= 0.5; }
  return s / n;
}
// (the slow parts of the ground, already worked out: height, wood density, wetness, grass tufts; 0.5 m texels, wrapping round)
uniform sampler2D terrTex;
vec4 terr(vec2 q) { return textureLod(terrTex, (q * 2.0 + ttON + 0.5) / 1024.0, 0.0); }
uniform sampler2D terrFar;   // (the same, 4 m to a texel and 4 km across: for the ground far off)
vec4 terrF(vec2 q) { return textureLod(terrFar, (q * 0.25 + ttOF + 0.5) / 1024.0, 0.0); }
float sm01(float a, float b, float x) { float t = clamp((x - a) / (b - a), 0.0, 1.0); return t * t * (3.0 - 2.0 * t); }
// (from here on every place is relative to RB)
float naturalH(vec2 q) {
  float h = (fbmK(gSeed ^ 0x7e3u, q, ${NOISE_K.NH0}, 2) - 0.5) * 60.0;
  float M = sm01(0.42, 0.72, fbmK(gSeed ^ 0x3a2u, q, ${NOISE_K.NH1}, 2)) * sm01(700.0, 1500.0, length(q + rbF));
  if (M > 0.0) h += M * ridgedK(gSeed ^ 0x3a1u, q, ${NOISE_K.NH2}, 4) * 170.0;
  return h + (fbmK(gSeed, q, ${NOISE_K.NH3}, 4) - 0.5) * 18.0 + (fbmK(gSeed ^ 0x5bd1u, q, ${NOISE_K.NH4}, 2) - 0.5) * 1.4;
}
// biomes (terrain.js): written out from its table
int regionType(int ix, int iz) {
${Object.entries(globalThis.REGION_FIXED).map(([k, id]) => { const [a, b] = k.split(','); return `  if (ix == ${a} && iz == ${b}) return ${globalThis.BIOME_IX[id]};`; }).join('\n')}
  float r = fhash(gSeed ^ 0xc17u, ix, iz), a = 0.0;
${globalThis.BIOMES.slice(0, -1).map((b, i) => `  a += ${b.p.toFixed(6)}; if (r < a) return ${i};`).join('\n')}
  return ${globalThis.BIOMES.length - 1};
}
const float BIOME_FOREST[${globalThis.BIOMES.length}] = float[](${globalThis.BIOMES.map(b => b.forest.toFixed(4)).join(', ')});
const float REGION = ${globalThis.REGION.toFixed(1)};
vec2 regionSite(int ix, int iz) {   // (relative to RB: the region's whole steps from RB's region, then where in it)
  vec2 l = (ix == 0 && iz == -1) ? vec2(120.0, 680.0) : vec2(0.25 + 0.5 * fhash(gSeed ^ 0xc18u, ix, iz), 0.25 + 0.5 * fhash(gSeed ^ 0xc19u, ix, iz)) * REGION;
  return vec2(ivec2(ix, iz) - rgK) * REGION + l - rgF;
}
float biomeForest(vec2 q) {
  vec2 w = q + (vec2(fbmK(gSeed ^ 0xb10u, q, ${NOISE_K.BW}, 2), fbmK(gSeed ^ 0xb11u, q, ${NOISE_K.BW}, 2)) - 0.5) * ${globalThis.BIOME_WARP.toFixed(1)};
  ivec2 c = ivec2(floor((w + rgF) / REGION)) + rgK;
  float d[9]; int t[9]; float d1 = 1e9;
  for (int k = 0; k < 9; k++) { ivec2 o = c + ivec2(k % 3 - 1, k / 3 - 1); d[k] = length(w - regionSite(o.x, o.y)); t[k] = regionType(o.x, o.y); d1 = min(d1, d[k]); }
  float f = 0.0, sum = 0.0;
  for (int k = 0; k < 9; k++) { float v = max(0.0, 1.0 - (d[k] - d1) / ${globalThis.BIOME_BLEND.toFixed(1)}); v *= v; f += v * BIOME_FOREST[t[k]]; sum += v; }
  return f / sum;
}
vec4 citySite(int ix, int iz) {   // centre (xy, relative to RB), radius, and 1 if a city stands on this square
  if (regionType(ix, iz) != ${globalThis.BIOME_IX.city}) return vec4(0.0);
  return vec4(regionSite(ix, iz), 260.0 + 220.0 * fhash(gSeed ^ 0xc1au, ix, iz), 1.0);
}
vec4 cityNear(vec2 q, out float dist) {
  ivec2 c = ivec2(floor((q + rgF) / REGION)) + rgK; vec4 best = vec4(0.0); float bd = 1e9; dist = 1e9;
  for (int dz = -1; dz <= 1; dz++) for (int dx = -1; dx <= 1; dx++) {
    vec4 s = citySite(c.x + dx, c.y + dz);
    if (s.w < 0.5) continue;
    float d = length(q - s.xy);
    if (d - s.z < bd) { bd = d - s.z; best = s; dist = d; }
  }
  return best;
}
float groundH(vec2 q) {
  float n = naturalH(q), d; vec4 c = cityNear(q, d);
  if (c.w < 0.5) return n;
  float m = 1.0 - sm01(c.z * 0.9, c.z * 1.35, d);
  return m > 0.0 ? n + (naturalH(c.xy) + 1.0 - n) * m : n;
}
float forestDensity(vec2 q) {
  float d0 = clamp((fbmK(gSeed ^ 0x2c1bu, q, ${NOISE_K.FD}, 3) - 0.3) * 2.8, 0.0, 1.0) * biomeForest(q), dd; vec4 c = cityNear(q, dd);
  if (c.w > 0.5) d0 *= 1.0 - 0.8 * (1.0 - sm01(c.z * 0.55, c.z * 1.05, dd));
  return d0;
}
"""
m = m[:a] + NEW_TERRAIN + m[b:]
# drop the old absolute ridged (now ridgedK) - it was inside the replaced block already
io.open(F + "main.js", "w", encoding="utf-8", newline="\n").write(m)

patch(F + "main.js", [
  # ringPoint: lattice indices stay world indices; places come out relative
  ("""  sL = gS0 * exp2(float(L));
  w = ivec2(floor(camXZ / sL)) + ivec2(gi - hm, gj - hm);
  vec2 jit = vec2(fhash(salt + uint(L) * 7u, w.x, w.y), fhash(salt + 99u + uint(L) * 7u, w.x, w.y)) - 0.5;
  xz = (vec2(w) + 0.5 + jit * 0.8) * sL;""",
   """  sL = gS0 * exp2(float(L));
  // (RB is a whole number of every ring's steps: the lattice index of a point is its index from RB plus RB's own)
  ivec2 wr = ivec2(floor(camXZ / sL)) + ivec2(gi - hm, gj - hm);
  w = wr + rbK * int(round(${RB_G.toFixed(1)} / sL));
  vec2 jit = vec2(fhash(salt + uint(L) * 7u, w.x, w.y), fhash(salt + 99u + uint(L) * 7u, w.x, w.y)) - 0.5;
  xz = (vec2(wr) + 0.5 + jit * 0.8) * sL;"""),
  ("float fine = vnoise(gSeed ^ 0x1234u, xz * 2.7), fine2 = vnoise(gSeed ^ 0x4321u, xz * 2.7 + 5.3),",
   "float fine = vnoiseK(gSeed ^ 0x1234u, xz, ${NOISE_K.GF}, vec2(0.0)), fine2 = vnoiseK(gSeed ^ 0x4321u, xz, ${NOISE_K.GF}, vec2(5.3)),"),
  ("o = vec4(groundH(q), forestDensity(q), fbm2(gSeed ^ 0x4e1u, q * 0.08, 2), fbm2(gSeed ^ 0x77d1u, q * 0.22, 2));",
   "o = vec4(groundH(q), forestDensity(q), fbmK(gSeed ^ 0x4e1u, q, ${NOISE_K.TW}, 2), fbmK(gSeed ^ 0x77d1u, q, ${NOISE_K.TG}, 2));"),
  ("  TT_U.org.value.set(nx, nz);", "  TT_U.org.value.set(nx - RB.x / st.sz, nz - RB.z / st.sz);   // (relative to RB, in texels)"),
  ("const TT_U = { gSeed: { value: 0 }, org: { value: new THREE.Vector2() }, om: { value: new THREE.Vector2() }, tsz: { value: 0.5 } };",
   "const TT_U = { gSeed: { value: 0 }, org: { value: new THREE.Vector2() }, om: { value: new THREE.Vector2() }, tsz: { value: 0.5 }, rbK: U.rbK, rgK: U.rgK, rbF: U.rbF, rgF: U.rgF, ttON: U.ttON, ttOF: U.ttOF, nI: U.nI, nF: U.nF, nS: U.nS };"),
  # the floating origin itself
  ("const VS = (solid, pts, creature, inst) => /* glsl */ `", r"""// ------------------------------------------------------------------ the floating origin
/* The graphics card never sees a big number: everything it is given is relative to RB, a point on a 2560 m grid near the eye (the
   CPU keeps every place in double precision). 2560 m is a whole number of steps of every ground and grass ring and of both terrain
   textures, so moving RB moves nothing on screen. When the eye strays 1.9 km from RB, RB jumps and everything uploaded relative to it
   is redone (the copy and monolith tables are rebuilt anyway; the soft splats are uploaded again). The view matrix and the sun's
   carry the shift, worked out in double precision. */
const RB_G = 2560, RB = { x: 0, z: 0, set: false }, RBT = new THREE.Matrix4();
const NOISE_F = [['NH0', 1 / 5000, 2], ['NH1', 1 / 2400, 2], ['NH2', 1 / 650, 4], ['NH3', 0.017, 4], ['NH4', 0.09, 2], ['FD', 0.016, 3], ['BW', 1 / 900, 2], ['TW', 0.08, 2], ['TG', 0.22, 2], ['GF', 2.7, 1]];
const NOISE_K = {}; let NK = 0;
for (const [nm, , oct] of NOISE_F) { NOISE_K[nm] = NK; NK += oct; }
Object.assign(U, { rbK: { value: new THREE.Vector2() }, rgK: { value: new THREE.Vector2() }, rbF: { value: new THREE.Vector2() }, rgF: { value: new THREE.Vector2() },
  ttON: { value: new THREE.Vector2() }, ttOF: { value: new THREE.Vector2() }, nI: { value: new Int32Array(NK * 2) }, nF: { value: new Float32Array(NK * 2) }, nS: { value: new Float32Array(NK) } });
function rbSet(x, z) {
  RB.x = x; RB.z = z; RB.set = true; RBT.makeTranslation(x, 0, z);
  U.rbK.value.set(x / RB_G, z / RB_G); U.rbF.value.set(x, z);
  const REG = globalThis.REGION, gx = Math.floor(x / REG), gz = Math.floor(z / REG);
  U.rgK.value.set(gx, gz); U.rgF.value.set(x - gx * REG, z - gz * REG);
  const tm = (v, n) => ((v % n) + n) % n;
  U.ttON.value.set(tm(x / 0.5, 1024), tm(z / 0.5, 1024)); U.ttOF.value.set(tm(x / 4, 1024), tm(z / 4, 1024));
  for (const [nm, f0, oct] of NOISE_F) {
    let f = 1;
    for (let i = 0; i < oct; i++) {
      const k = NOISE_K[nm] + i, fk = f0 * f, vx = x * fk, vz = z * fk, ix = Math.floor(vx), iz = Math.floor(vz);
      U.nI.value[k * 2] = ix | 0; U.nI.value[k * 2 + 1] = iz | 0; U.nF.value[k * 2] = vx - ix; U.nF.value[k * 2 + 1] = vz - iz; U.nS.value[k] = fk;
      f *= 2.03;
    }
  }
}
rbSet(0, 0);
const VS = (solid, pts, creature, inst) => /* glsl */ `"""),
  # squares: their origin, relative (the sky stays on the eye)
  ("u.origin.value.set(d.ox, d.oy, d.oz); u.isSky.value = d.sky;", "if (d.sky) u.origin.value.set(d.ox, d.oy, d.oz); else u.origin.value.set(d.ox - RB.x, d.oy, d.oz - RB.z); u.isSky.value = d.sky;"),
  ("  R[q] = o.x; R[q + 1] = o.y; R[q + 2] = o.z; R[q + 3] = o.yaw;", "  R[q] = o.x - RB.x; R[q + 1] = o.y; R[q + 2] = o.z - RB.z; R[q + 3] = o.yaw;"),
  ("    R[q] = C[0] + Uw[0] * u0 + Vw[0] * v0; R[q + 1] = C[1] + Uw[1] * u0 + Vw[1] * v0; R[q + 2] = C[2] + Uw[2] * u0 + Vw[2] * v0; R[q + 3] = b[7];",
   "    R[q] = C[0] + Uw[0] * u0 + Vw[0] * v0 - RB.x; R[q + 1] = C[1] + Uw[1] * u0 + Vw[1] * v0; R[q + 2] = C[2] + Uw[2] * u0 + Vw[2] * v0 - RB.z; R[q + 3] = b[7];"),
  ("    R[o] = a.x; R[o + 1] = a.y; R[o + 2] = a.z; R[o + 3] = a.yaw;", "    R[o] = a.x - RB.x; R[o + 1] = a.y; R[o + 2] = a.z - RB.z; R[o + 3] = a.yaw;"),
  ("const instLast = new Float32Array(6);", "const instLast = new Float64Array(6);"),
  ("return { T, m, boxes: [], drawn: 0, age: 99, last: new Float32Array(5) };", "return { T, m, boxes: [], drawn: 0, age: 99, last: new Float64Array(5) };"),
  # frame: rebase, view matrix and eye relative
  ("""  camera.updateMatrixWorld();
  updateInstances(dt);""", """  camera.updateMatrixWorld();
  rebaseCheck();
  updateInstances(dt);"""),
  ("  U.V.value.copy(camera.matrixWorldInverse);\n  U.time.value = t;\n  U.camXZ.value.set(camera.position.x, camera.position.z);",
   "  U.V.value.copy(camera.matrixWorldInverse).multiply(RBT);\n  U.time.value = t;\n  U.camXZ.value.set(camera.position.x - RB.x, camera.position.z - RB.z);"),
  ("  SH_U.sunVP.value.multiplyMatrices(shCam.projectionMatrix, shCam.matrixWorldInverse);", "  SH_U.sunVP.value.multiplyMatrices(shCam.projectionMatrix, shCam.matrixWorldInverse).multiply(RBT);"),
  # the soft splats: relative, and redone when RB moves
  ("""  if (pk.nSoft) {
    uploadRange(softTex, 4, st, pk.soft, pk.nSoft);
    const xyz = new Float32Array(pk.nSoft * 3);
    for (let i = 0; i < pk.nSoft; i++) { xyz[i * 3] = pk.soft[i * 16]; xyz[i * 3 + 1] = pk.soft[i * 16 + 1]; xyz[i * 3 + 2] = pk.soft[i * 16 + 2]; }
    sorter.postMessage({ add: xyz, at: st }, [xyz.buffer]);
    softDirty = true;
  }
""", ""),
  ("""  const block = { at, nSolid: n, st, nSoft: pk.nSoft, draws, far, lod: 0, waiting: 0, ready: false, ra };""",
   """  const block = { at, nSolid: n, st, nSoft: pk.nSoft, draws, far, lod: 0, waiting: 0, ready: false, ra };
  if (pk.nSoft) {
    block.soft = pk.soft; block.softOff = pk.softOff || [0, 0]; block.sky = !!sky;
    const d = softRel(block), xyz = new Float32Array(pk.nSoft * 3);
    uploadRange(softTex, 4, st, d, pk.nSoft);
    for (let i = 0; i < pk.nSoft; i++) { xyz[i * 3] = d[i * 16]; xyz[i * 3 + 1] = d[i * 16 + 1]; xyz[i * 3 + 2] = d[i * 16 + 2]; }
    sorter.postMessage({ add: xyz, at: st }, [xyz.buffer]);
    softBlocks.add(block); softDirty = true;
  }"""),
  ("  if (b.nSoft) { sorter.postMessage({ kill: [b.st, b.nSoft] }); softDirty = true; }",
   "  if (b.nSoft) { sorter.postMessage({ kill: [b.st, b.nSoft] }); softBlocks.delete(b); softDirty = true; }"),
  ("let place = function place(pk, noCull, sky) {", r"""// a square's soft splats as the graphics card wants them: baked relative to softOff (its square), handed over relative to RB
const softBlocks = new Set();
function softRel(b) {
  const n = b.nSoft, d = b.soft.slice(0, n * 16), ox = b.sky ? 0 : b.softOff[0] - RB.x, oz = b.sky ? 0 : b.softOff[1] - RB.z;
  for (let i = 0; i < n; i++) { d[i * 16] += ox; d[i * 16 + 2] += oz; }
  return d;
}
function rebaseCheck() {
  const cp = camera.position;
  if (Math.abs(cp.x - RB.x) < RB_G * 0.75 && Math.abs(cp.z - RB.z) < RB_G * 0.75) return;
  const nx = Math.round(cp.x / RB_G) * RB_G, nz = Math.round(cp.z / RB_G) * RB_G, dx = nx - RB.x, dz = nz - RB.z;
  rbSet(nx, nz);
  instAge = 99; MONO.age = 99; MONO.last[0] = 1e30;   // (the copy and monolith tables are rebuilt this frame, relative to the new RB)
  for (const b of softBlocks) if (!b.gone && !b.sky) uploadRange(softTex, 4, b.st, softRel(b), b.nSoft);
  sorter.postMessage({ shift: [dx, dz] }); softDirty = true;
}
let place = function place(pk, noCull, sky) {"""),
  ("  if (m.reset) { alive.fill(0); hi = 0; sky = 0; return; }",
   "  if (m.reset) { alive.fill(0); hi = 0; sky = 0; return; }\n  if (m.shift) { for (let i = sky; i < hi; i++) { pos[i * 3] -= m.shift[0]; pos[i * 3 + 2] -= m.shift[1]; } return; }"),
  ("""  const m = camera.matrixWorldInverse.elements, v = [m[2], m[6], m[10], m[14]];""",
   """  const m = _vrel.copy(camera.matrixWorldInverse).multiply(RBT).elements, v = [m[2], m[6], m[10], m[14]];"""),
  ("  sorter.postMessage({ view: v, cam: [camera.position.x, camera.position.z] });",
   "  sorter.postMessage({ view: v, cam: [camera.position.x - RB.x, camera.position.z - RB.z] });"),
  ("function requestSort() {", "const _vrel = new THREE.Matrix4();\nfunction requestSort() {"),
])

# ------------------------------------------------------------------ world.js (the wood's worker): a cell's splats local to the cell
patch(F + "world.js", [
  ("      buf[o] = x; buf[o + 1] = y; buf[o + 2] = z; buf[o + 3] = a;",
   "      buf[o] = x - this.ox; buf[o + 1] = y; buf[o + 2] = z - this.oz; buf[o + 3] = a;   // (relative to the cell: float32 stays exact at any distance)"),
  ("  return {\n    lit: null,\n    raw(", "  return {\n    lit: null, ox: 0, oz: 0,\n    raw("),
  ("  const lib = library(seed), out = makeOut(), x0 = cx * CELL, z0 = cz * CELL;",
   "  const lib = library(seed), out = makeOut(), x0 = cx * CELL, z0 = cz * CELL;\n  out.ox = x0; out.oz = z0;"),
  ("""    const pk = packSplats(r.data, r.count, r.nSolid, r.rel, library(seed).rampRGB);
    self.postMessage(Object.assign({ type: 'cell',""",
   """    const pk = packSplats(r.data, r.count, r.nSolid, r.rel, library(seed).rampRGB), P = pk.msg.pack, x0 = m.cx * CELL, z0 = m.cz * CELL;
    P.origin[0] += x0; P.origin[2] += z0; P.sphere[0] += x0; P.sphere[2] += z0; P.softOff = [x0, z0];   // (back to the world, in double precision)
    self.postMessage(Object.assign({ type: 'cell',"""),
])

# ------------------------------------------------------------------ the floating-city sample world: islands relative to the job's square
patch(F + "../world.js", [
  ("""  out.forEach((o, i) => (o.id = i));
  return out;
}""", """  out.forEach((o, i) => (o.id = i));
  // (a worker may ask for everything relative to a square of its own: float32 then stays exact however far out the square is)
  const OF = self.ISLE_OFF;
  if (OF) for (const o of out) o.p = [o.p[0] - OF[0], o.p[1], o.p[2] - OF[1]];
  return out;
}"""),
  ("  KIT.mist(B, { at: [cx * CELL + CELL / 2, 0, cz * CELL + CELL / 2],",
   "  KIT.mist(B, { at: [cx * CELL + CELL / 2 - (self.ISLE_OFF ? self.ISLE_OFF[0] : 0), 0, cz * CELL + CELL / 2 - (self.ISLE_OFF ? self.ISLE_OFF[1] : 0)],"),
])

# ------------------------------------------------------------------ isles_builder.js
patch(F + "isles_builder.js", [
  ("self.onmessage = e => { SEED = e.data.seed >>> 0; JOB = e.data;",
   "self.onmessage = e => { SEED = e.data.seed >>> 0; JOB = e.data; self.ISLE_OFF = e.data.job === 'cell' ? [e.data.cx * CELL, e.data.cz * CELL] : null;"),
  ("""    const K = ISLE_K, CC = CELL * K;
    LIFT =""", """    const K = ISLE_K, CC = CELL * K, OX = JOB.cx * CC, OZ = JOB.cz * CC;   // (everything here is relative to the square until it is posted)
    LIFT ="""),
  ("    const v = vines({ islands: walk.islands.map(o => ({ x: o.x * K, z: o.z * K, r: o.r * K, top: o.top * K })) }, JOB.cx, JOB.cz);",
   "    const v = vines({ islands: walk.islands.map(o => ({ x: o.x * K, z: o.z * K, r: o.r * K, top: o.top * K })) }, JOB.cx, JOB.cz, OX, OZ);"),
  ("function vines(walk, cx, cz) {", "function vines(walk, cx, cz, OX, OZ) {"),
  ("const top = o.top + LIFT, x = o.x + ca * (o.r + 0.35), z = o.z + sa * (o.r + 0.35), g = groundH(SEED, x, z);",
   "const top = o.top + LIFT, x = o.x + ca * (o.r + 0.35), z = o.z + sa * (o.r + 0.35), g = groundH(SEED, x + OX, z + OZ);"),
  ("    if (LASTF) { LASTF.oy = LIFT; LASTF.k = K; }", "    if (LASTF) { LASTF.oy = LIFT; LASTF.k = K; LASTF.ox = OX; LASTF.oz = OZ; }\n    { const P = pk.msg.pack; P.origin[0] += OX; P.origin[2] += OZ; P.sphere[0] += OX; P.sphere[2] += OZ; P.softOff = [OX, OZ]; }"),
  ("      islands: walk.islands.map(o => [o.x * K, o.z * K, o.r * 0.9 * K, Y(o.top) + 0.08]),",
   "      islands: walk.islands.map(o => [o.x * K + OX, o.z * K + OZ, o.r * 0.9 * K, Y(o.top) + 0.08]),"),
  ("      solids: walk.solids.map(q => { const r = q.slice(); r[1] *= K; r[2] = Y(r[2]); r[3] *= K;",
   "      solids: walk.solids.map(q => { const r = q.slice(); r[1] = r[1] * K + OX; r[2] = Y(r[2]); r[3] = r[3] * K + OZ;"),
  ("      domes: walk.domes.map(([x, y, z, rx, ry, rz]) => [x * K, Y(y), z * K, rx * K, ry * K, rz * K]),",
   "      domes: walk.domes.map(([x, y, z, rx, ry, rz]) => [x * K + OX, Y(y), z * K + OZ, rx * K, ry * K, rz * K]),"),
  ("      bridges: walk.bridges.map(([a, b]) => [a[0] * K, Y(a[1]), a[2] * K, b[0] * K, Y(b[1]), b[2] * K]),",
   "      bridges: walk.bridges.map(([a, b]) => [a[0] * K + OX, Y(a[1]), a[2] * K + OZ, b[0] * K + OX, Y(b[1]), b[2] * K + OZ]),"),
  ("      climbs: walk.ladders.map(([x, z, y0, y1]) => [x * K, z * K, Y(y0), Y(y1)]).concat(v.list)",
   "      climbs: walk.ladders.map(([x, z, y0, y1]) => [x * K + OX, z * K + OZ, Y(y0), Y(y1)]).concat(v.list.map(q => [q[0] + OX, q[1] + OZ, q[2], q[3]]))"),
])

# ------------------------------------------------------------------ solid.js: a field made relative to its square
patch(F + "solid.js", [
  ("const res0 = F.res, band = F.band, oy = F.oy || 0,", "const res0 = F.res, band = F.band, oy = F.oy || 0, ox = F.ox || 0, oz = F.oz || 0,"),
  ("    y -= oy;\n", "    y -= oy; x -= ox; z -= oz;\n"),
])
print("ok")
