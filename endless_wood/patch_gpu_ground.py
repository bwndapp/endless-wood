import io
def patch(p, pairs):
    s = io.open(p, encoding="utf-8", newline="").read().replace("\r\n", "\n")
    for a, b in pairs:
        assert s.count(a) == 1, (p, s.count(a), a[:90]); s = s.replace(a, b)
    io.open(p, "w", encoding="utf-8", newline="\n").write(s)

# ------------------------------------------------------------------ worker: the page grows the ground and the grass itself
patch(r"C:\Users\User\Documents\_ink\explorer\forest\world.js", [
("function buildCell(seed, cx, cz, inst) {", "function buildCell(seed, cx, cz, inst, gpuGround) {"),
("""  const sp = 0.3, G = Math.ceil(CELL / sp) + 2, H = new Float32Array(G * G);
  for (let j = 0; j < G; j++)""", """  // (with gpuGround the page makes the ground and the grass on the graphics card, as fine as the eye needs: none of it is baked here)
  const sp = 0.3, G = gpuGround ? 0 : Math.ceil(CELL / sp) + 2, H = new Float32Array(G * G);
  for (let j = 0; j < G; j++)"""),
("""  for (let k = 0; k < 2600; k++) {
    const x = x0 + R() * CELL, z = z0 + R() * CELL, d = forestDensity(seed, x, z);
    if (R() < d * 0.75) continue;""", """  for (let k = 0; k < (gpuGround ? 0 : 2600); k++) {
    const x = x0 + R() * CELL, z = z0 + R() * CELL, d = forestDensity(seed, x, z);
    if (R() < d * 0.75) continue;"""),
("""    const r = buildCell(seed, m.cx, m.cz, !!m.inst);""", """    const r = buildCell(seed, m.cx, m.cz, !!m.inst, !!m.gpuGround);"""),
])

# ------------------------------------------------------------------ page
TERRAIN_GLSL = r"""
// terrain.js, on the graphics card: the same integer hashes, so the ground drawn is the ground walked on
uniform uint gSeed;
float fhash(uint seed, int x, int z) {
  uint h = seed ^ (uint(x) * 374761393u) ^ (uint(z) * 668265263u);
  h = (h ^ (h >> 13u)) * 1274126177u;
  h ^= h >> 16u;
  return float(h) / 4294967296.0;
}
float vnoise(uint seed, vec2 q) {
  vec2 f = floor(q), u = q - f, s = u * u * (3.0 - 2.0 * u); ivec2 i = ivec2(f);
  float a = fhash(seed, i.x, i.y), b = fhash(seed, i.x + 1, i.y), c = fhash(seed, i.x, i.y + 1), d = fhash(seed, i.x + 1, i.y + 1);
  return (a + (b - a) * s.x) * (1.0 - s.y) + (c + (d - c) * s.x) * s.y;
}
float fbm2(uint seed, vec2 q, int oct) {
  float s = 0.0, a = 0.5, f = 1.0, n = 0.0;
  for (int i = 0; i < 6; i++) { if (i >= oct) break; s += a * vnoise(seed + uint(i) * 1013u, q * f); n += a; a *= 0.5; f *= 2.03; }
  return s / n;
}
float groundH(vec2 q) { return (fbm2(gSeed, q * 0.017, 4) - 0.5) * 18.0 + (fbm2(gSeed ^ 0x5bd1u, q * 0.09, 2) - 0.5) * 1.4; }
float forestDensity(vec2 q) { return clamp((fbm2(gSeed ^ 0x2c1bu, q * 0.016, 3) - 0.3) * 2.8, 0.0, 1.0); }
uniform int gN, gLevels; uniform float gS0, gNear, cosHalf, gRange; uniform vec2 camFwd; uniform vec3 gp[10];
// which point of which ring this vertex is: rings of N x N points centred on the eye, each twice as far apart as the last, each with the
// middle quarter left out (the finer ring covers it). Points sit on a fixed world lattice (jittered by a hash of where they are), so
// nothing swims as you move. Returns false if this point is not wanted: out of its ring, or plainly behind the eye
bool ringPoint(uint salt, out vec2 xz, out float sL, out ivec2 w, out int L) {
  int vid = gl_VertexID, per = gN * gN; L = vid / per;
  int r = vid - L * per, gi = r % gN, gj = r / gN, h4 = gN / 4, hm = gN / 2;
  if (L >= gLevels || (L > 0 && abs(gi - hm) < h4 && abs(gj - hm) < h4)) return false;
  sL = gS0 * exp2(float(L));
  w = ivec2(floor(camXZ / sL)) + ivec2(gi - hm, gj - hm);
  vec2 jit = vec2(fhash(salt + uint(L) * 7u, w.x, w.y), fhash(salt + 99u + uint(L) * 7u, w.x, w.y)) - 0.5;
  xz = (vec2(w) + 0.5 + jit * 0.8) * sL;
  vec2 rel = xz - camXZ; float dd = length(rel);
  if (dd > gRange) return false;
  if (dd > gNear + sL * 2.0 && dot(rel / dd, camFwd) < cosHalf) return false;
  return true;
}"""

GROUND_GEN = r"""
  // ground: a flat dab on the lattice point, tilted to the slope, coloured as the bake coloured it, lit by the hour
  uint lw = 0u, mode = 0u; uvec4 B = uvec4(0u);
  vec2 xz; float sL; ivec2 wq; int L;
  if (!ringPoint(gSeed ^ 0x9e37u, xz, sL, wq, L)) { cull(); return; }
  float y = groundH(xz), ge = max(sL * 0.5, 0.05);
  float hx = groundH(xz + vec2(ge, 0.0)) - groundH(xz - vec2(ge, 0.0)), hz = groundH(xz + vec2(0.0, ge)) - groundH(xz - vec2(0.0, ge));
  vec3 nrm = normalize(vec3(-hx / (2.0 * ge), 1.0, -hz / (2.0 * ge)));
  float slope = 1.0 - nrm.y, dn = forestDensity(xz), wet = fbm2(gSeed ^ 0x4e1u, xz * 0.08, 2);
  vec3 base = dn > 0.5 ? mix(gp[0], gp[1], wet) : mix(gp[1], gp[2], wet + 0.2 * (1.0 - dn));
  if (slope > 0.18) base = mix(base, gp[3], min(1.0, (slope - 0.18) * 4.0));
  if (wet < 0.32) base = mix(base, gp[4], (0.32 - wet) * 2.0);
  p = vec3(xz.x, y, xz.y);
  float sl = dot(nrm, sunDir), sn = sl > 0.0 ? sl * shadowAt(p + nrm * 0.12, 1.0 + 3.0 * (1.0 - sl)) : 0.0;
  float am = (0.5 + (fhash(gSeed ^ 0x51u, wq.x, wq.y) - 0.5) * 0.06) * (1.0 - 0.3 * smoothstep(0.35, 1.0, dn));   // (less sky under the thick of the wood)
  col = base * (am * ambCol + sunK * sn * sunCol);
  al = 1.0; kind = 0.0; noFog = false;
  float gr = sL * 0.62, gt = min(0.03, sL * 0.1);
  mat3 Sg0 = mat3(gr * gr) + (gt * gt - gr * gr) * outerProduct(nrm, nrm);
  d1 = vec3(Sg0[0][0], Sg0[0][1], Sg0[0][2]); d2 = vec3(Sg0[1][1], Sg0[1][2], Sg0[2][2]);
  ph = 0.0; sp = 0.0; rg = 0.0; ex = 0.0;"""

GRASS_GEN = r"""
  // grass: a thin swaying needle on its lattice point, fewer in the thick of the wood; in the open, now and then a flower
  uint lw = 0u, mode = 0u; uvec4 B = uvec4(0u);
  vec2 xz; float sL; ivec2 wq; int L;
  if (!ringPoint(gSeed ^ 0x6a09u, xz, sL, wq, L)) { cull(); return; }
  float dn = forestDensity(xz), g0 = fhash(gSeed ^ 0x3c6eu, wq.x, wq.y), g1 = fhash(gSeed ^ 0xbb67u, wq.x, wq.y), g2 = fhash(gSeed ^ 0xa54fu, wq.x, wq.y);
  if (g0 < dn * 0.75) { cull(); return; }
  float y = groundH(xz), hgt = (0.15 + 0.25 * g1) * (1.4 - dn) * (1.0 + float(L) * 0.25);
  bool flower = dn < 0.35 && g2 < 0.04;
  vec3 ax = normalize(vec3((g1 - 0.5) * 0.3, 1.0, (g2 - 0.5) * 0.3));
  vec3 base = flower ? gp[6 + int(g1 * 3.99)] : mix(gp[2], gp[5], g2);
  p = vec3(xz.x, y + hgt * (flower ? 0.7 : 0.5), xz.y);
  float sn = max(sunDir.y, 0.0) * shadowAt(p, 2.0), am = flower ? 0.8 : 0.88 * (1.0 - 0.25 * smoothstep(0.35, 1.0, dn));
  col = base * (am * ambCol + (flower ? 0.5 : 0.6) * sunK * sn * sunCol);
  al = 1.0; kind = 14.0; noFog = false;
  float wd = flower ? 0.07 : max(0.035, sL * 0.22), ln = flower ? 0.07 : hgt * 0.55;
  mat3 Sg0 = mat3(wd * wd) + (ln * ln - wd * wd) * outerProduct(ax, ax);
  d1 = vec3(Sg0[0][0], Sg0[0][1], Sg0[0][2]); d2 = vec3(Sg0[1][1], Sg0[1][2], Sg0[2][2]);
  ph = g0 * 6.28; sp = 1.6; rg = 0.25; ex = y;"""

def js(sv):   # a GLSL text as a JS template literal
    return "`" + sv.replace("\\", "\\\\").replace("`", "\\`").replace("${", "\\${") + "`"

patch(r"C:\Users\User\Documents\_ink\explorer\forest\main.js", [
("let artPx = +(Q.get('px') || 4),", "let artPx = +(Q.get('px') || 2),"),
("""function dropDraw(m) {""", """// ------------------------------------------------------------------ the ground and the grass, made on the graphics card every frame
// Nothing is baked or stored: rings of lattice points round the eye (finest at the feet), each vertex working out its own height,
// slope, colour and light from the same noise the walk uses. Spacing follows the art pixel size, so finer pixels get a finer ground
const GPU_GROUND = POINTS && Q.get('gground') !== '0';
const TERRAIN_GLSL = """ + js(TERRAIN_GLSL) + """;
function genVS(gen) {
  let v = VS(true, true, false, false);
  const a = v.indexOf('  // a solid splat: 8 numbers'), b0 = 'ex = kind == 14.0 ? p.y + m1.y : m1.y;', b = v.indexOf(b0) + b0.length;
  v = v.slice(0, a) + gen + v.slice(b);
  return v.replace('\\nvoid main() {', TERRAIN_GLSL + '\\nvoid main() {');
}
const G_U = { gSeed: { value: 0 }, gN: { value: 256 }, gLevels: { value: 7 }, gS0: { value: 0.02 }, gNear: { value: 4 }, cosHalf: { value: 0 }, gRange: { value: 200 }, camFwd: { value: new THREE.Vector2(0, -1) }, gp: { value: Array.from({ length: 10 }, () => new THREE.Vector3()) } };
const GRASS_U = Object.assign({}, G_U, { gN: { value: 192 }, gLevels: { value: 5 }, gS0: { value: 0.1 }, gRange: { value: 90 } });
function genDraw(gen, GU) {
  const mat = new THREE.RawShaderMaterial({
    glslVersion: THREE.GLSL3, uniforms: Object.assign({}, U, { base: { value: 0 }, stride: { value: 1 }, grow: { value: 1 }, origin: { value: new THREE.Vector3() }, isSky: { value: 0 }, rampBase: { value: 0 } }, GU),
    vertexShader: genVS(gen), fragmentShader: FS_SOLID_PT, depthTest: true, depthWrite: true, blending: THREE.NoBlending
  });
  const geo = new THREE.BufferGeometry(), cnt = new THREE.BufferAttribute(new Float32Array(3), 3);
  cnt.count = 1 << 24;   // (never read: it only tells three how many vertices it may draw)
  geo.setAttribute('position', cnt);
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e9);
  const m = new THREE.Points(geo, mat);
  m.frustumCulled = false; m.matrixAutoUpdate = false; m.layers.set(1); m.visible = false;
  splatScene.add(m);
  return { m, geo, U: GU };
}
const GROUND = GPU_GROUND ? genDraw(""" + js(GROUND_GEN) + """, G_U) : null;
const GRASS = GPU_GROUND ? genDraw(""" + js(GRASS_GEN) + """, GRASS_U) : null;
function updateGround(pal) {
  if (!GROUND) return;
  if (pal) for (const D of [GROUND, GRASS]) [13, 14, 15, 17, 18, 16, 32, 33, 8, 28].forEach((pi, k) => D.U.gp.value[k].copy(hexv(pal[pi])));
  const cp = camera.position, above = cp.y - groundH(seed, cp.x, cp.z);
  // horizontal half-angle of the view, and a margin; the near ring is always kept (looking down, everything round the feet shows)
  const halfH = Math.atan(Math.tan(THREE.MathUtils.degToRad(PL.fov) / 2) * camera.aspect) + 0.35;
  for (const D of [GROUND, GRASS]) {
    D.U.gSeed.value = seed >>> 0;
    D.U.camFwd.value.set(-Math.sin(camera.rotation.y), -Math.cos(camera.rotation.y));
    D.U.cosHalf.value = Math.cos(Math.min(Math.PI, halfH));
    D.U.gNear.value = Math.max(4, above * 2.5);
    // as many rings as it takes to reach the haze (more from up among the islands)
    if (D === GROUND) { D.U.gRange.value = Math.max(110, U.fogFar.value * 1.3 + above); D.U.gLevels.value = Math.min(11, Math.ceil(Math.log2(D.U.gRange.value / (D.U.gN.value / 2 * D.U.gS0.value))) + 1); }
    D.geo.setDrawRange(0, D.U.gN.value * D.U.gN.value * D.U.gLevels.value);
    D.m.visible = true;
  }
  // the finest spacing: about one and a half art pixels at a metre and a half (where your feet are)
  G_U.gS0.value = Math.max(0.012, 1.5 * 1.5 / U.focal.value);
  GRASS_U.gS0.value = Math.max(0.06, G_U.gS0.value * 4);
}
function dropDraw(m) {"""),
# the worker is told the page makes the ground
("""    idle.pop().postMessage({ job: 'cell', seed, cx: job.cx, cz: job.cz, key: job.key, gen, inst: INST });""",
"""    idle.pop().postMessage({ job: 'cell', seed, cx: job.cx, cz: job.cz, key: job.key, gen, inst: INST, gpuGround: GPU_GROUND });"""),
("""    updateLight(0);""", """    updateLight(0);
    updateGround(m.pal);"""),
("""  updateInstances(dt);
  manageCells();""", """  updateInstances(dt);
  updateGround();
  manageCells();"""),
])
print("gpu ground ok")
