import io
p = r"C:\Users\User\Documents\_ink\explorer\forest\main.js"
s = io.open(p, encoding="utf-8", newline="").read().replace("\r\n", "\n")
def rep(a, b, cnt=1):
    global s
    assert s.count(a) == cnt, (s.count(a), a[:100]); s = s.replace(a, b)

# ================================================================== 1. two copy tables: what the eye sees, and (coarse) what casts shadows
a0 = s.index("const instRows = new Float32Array(INST_MAX * 8 * 4), chunkOwner")
a1 = s.index("let PF = [null, null, null];")
s = s[:a0] + """function makeTable() {
  const T = { rows: new Float32Array(INST_MAX * 8 * 4), owner: new Uint32Array(CHUNK_W * CHUNK_H), n: 0, ch: 0 };
  T.tex = new THREE.DataTexture(T.rows, 8, INST_MAX, THREE.RGBAFormat, THREE.FloatType);
  T.ctex = new THREE.DataTexture(T.owner, CHUNK_W, CHUNK_H, THREE.RedIntegerFormat, THREE.UnsignedIntType);
  T.ctex.internalFormat = 'R32UI';
  for (const t of [T.tex, T.ctex]) { t.minFilter = t.magFilter = THREE.NearestFilter; t.generateMipmaps = false; t.needsUpdate = true; renderer.initTexture(t); }
  // (three counts vertices from an attribute: this one is never read by the shader, so it need not be as long as it claims)
  T.geo = new THREE.BufferGeometry();
  const cnt = new THREE.BufferAttribute(new Float32Array(3), 3); cnt.count = CHUNK_W * CHUNK_H * 256;
  T.geo.setAttribute('position', cnt); T.geo.setDrawRange(0, 0);
  T.geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e9);   // (never measured from the stand-in attribute)
  return T;
}
const TM = makeTable(), TS = makeTable();   // the eye's copies; the sun's (coarse, and only round the eye)
U.instTex = { value: TM.tex }; U.chunkTex = { value: TM.ctex };
const INST_MAT = new THREE.RawShaderMaterial({
  glslVersion: THREE.GLSL3, uniforms: Object.assign({}, U, { base: { value: 0 }, stride: { value: 1 }, grow: { value: 1 }, origin: { value: new THREE.Vector3() }, isSky: { value: 0 }, rampBase: { value: 0 } }),
  vertexShader: VS(true, true, false, true), fragmentShader: FS_SOLID_PT, depthTest: true, depthWrite: true, blending: THREE.NoBlending
});
const shInst = (r, sc, cam, g, mat) => { if (mat === SH_MAT) { SH_U.inst.value = 1; mat.uniformsNeedUpdate = true; } };
const PULL = new THREE.Points(TM.geo, INST_MAT), PULL_SH = new THREE.Points(TS.geo, INST_MAT);
for (const m of [PULL, PULL_SH]) { m.frustumCulled = false; m.matrixAutoUpdate = false; m.visible = false; m.onBeforeRender = shInst; splatScene.add(m); }
PULL.layers.set(1);   // (the eye's copies are not drawn into the shadow map; the sun's are drawn only there)
function instBegin(T) { T.n = 0; T.ch = 0; }
function instPut(T, pf, stride, grow, o) {
  const verts = Math.ceil(pf.n / stride), ch = Math.ceil(verts / 256);
  if (T.n >= INST_MAX || T.ch + ch > CHUNK_W * CHUNK_H) return false;
  const q = T.n * 32, R = T.rows;
  R[q] = o.x; R[q + 1] = o.y; R[q + 2] = o.z; R[q + 3] = o.yaw;
  R[q + 4] = o.sx; R[q + 5] = o.sy; R[q + 6] = o.sz; R[q + 7] = o.ph;
  R[q + 8] = pf.origin[0]; R[q + 9] = pf.origin[1]; R[q + 10] = pf.origin[2]; R[q + 11] = pf.at;
  R[q + 12] = stride; R[q + 13] = grow; R[q + 14] = pf.ra.r0 * 16; R[q + 15] = verts;
  R[q + 16] = T.ch;
  T.owner.fill(T.n, T.ch, T.ch + ch);
  T.ch += ch; T.n++;
  return true;
}
function instEnd(T) {
  if (T.n) {
    renderer.state.bindTexture(gl.TEXTURE_2D, renderer.properties.get(T.tex).__webglTexture);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 8, T.n, gl.RGBA, gl.FLOAT, T.rows, 0);
    renderer.state.bindTexture(gl.TEXTURE_2D, renderer.properties.get(T.ctex).__webglTexture);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, CHUNK_W, Math.ceil(T.ch / CHUNK_W), gl.RED_INTEGER, gl.UNSIGNED_INT, T.owner, 0);
  }
  T.geo.setDrawRange(0, T.ch * 256);
  if (T === TM) PULL.visible = T.ch > 0;
}
""" + s[a1:]
rep("""  PF = [null, null, null];
  instBegin(); instEnd();""", """  PF = [null, null, null];
  instBegin(TM); instEnd(TM); instBegin(TS); instEnd(TS);""")
rep("""      _want.push(o, vis ? (LOD_SP[2] * (o.sx + o.sy + o.sz) / 3) * focal / d : 0);""",
"""      _want.push(o, vis ? (LOD_SP[2] * (o.sx + o.sy + o.sz) / 3) * focal / d : 0, d);""")
rep("""    for (let i = 0; i < _want.length; i += 2) {
      const o = _want[i], px = _want[i + 1], L = lodFor(o, px, T);
      cost += L.pf.n / (L.far ? 3 : 1);
    }""", """    for (let i = 0; i < _want.length; i += 3) {
      if (!_want[i + 1]) continue;   // (shadow-only copies are the sun's, not the eye's)
      const o = _want[i], px = _want[i + 1], L = lodFor(o, px, T);
      cost += L.pf.n / (L.far ? 3 : 1);
    }""")
rep("""  instLods = [0, 0, 0, 0];
  instBegin();
  for (let i = 0; i < _want.length; i += 2) {
    const o = _want[i], L = lodFor(o, _want[i + 1], T);
    if (instPut(L.pf, L.far ? 3 : 1, L.far ? 2.6 : 1, o)) instLods[L.far ? 3 : L.lod]++;
  }
  instEnd();""", """  instLods = [0, 0, 0, 0];
  instBegin(TM); instBegin(TS);
  for (let i = 0; i < _want.length; i += 3) {
    const o = _want[i], px = _want[i + 1], d = _want[i + 2];
    if (px) { const L = lodFor(o, px, T); if (instPut(TM, L.pf, L.far ? 3 : 1, L.far ? 2.6 : 1, o)) instLods[L.far ? 3 : L.lod]++; }
    // the sun sees the coarse level (a soft shadow map cannot show finer), and only what can shade the ground round the eye
    if (SH_ON && d < SM_E * 1.1) { const p2 = PF[2][o.k][o.v]; if (d < 25) instPut(TS, p2, 1, 1, o); else instPut(TS, p2.dFar ? p2 : p2, 3, 2.6, o); }
  }
  instEnd(TM); instEnd(TS);""")
rep("""const SH_U = { solidTex: U.solidTex, texW: U.texW, fat: U.fat, instTex: U.instTex, chunkTex: U.chunkTex,""",
"""const SH_U = { solidTex: U.solidTex, texW: U.texW, fat: U.fat, instTex: { value: TS.tex }, chunkTex: { value: TS.ctex },""")
rep("""  splatScene.overrideMaterial = SH_MAT;
  renderer.setRenderTarget(smRT);
  renderer.clear(false, true, false);
  renderer.render(splatScene, shCam);
  splatScene.overrideMaterial = null;""", """  splatScene.overrideMaterial = SH_MAT;
  PULL_SH.visible = TS.ch > 0;
  renderer.setRenderTarget(smRT);
  renderer.clear(false, true, false);
  renderer.render(splatScene, shCam);
  PULL_SH.visible = false;
  splatScene.overrideMaterial = null;""")

# ================================================================== 2. the terrain, worked out once into a texture round the eye
rep("""float groundH(vec2 q) { return""", """// (the slow parts of the ground, already worked out: height, wood density, wetness, grass tufts; 0.5 m texels, wrapping round)
uniform sampler2D terrTex;
vec4 terr(vec2 q) { return textureLod(terrTex, (q * 2.0 + 0.5) / 1024.0, 0.0); }
float groundH(vec2 q) { return""")
rep("""  float y = groundH(xz), ge = max(sL * 0.5, 0.05);
  float hx = groundH(xz + vec2(ge, 0.0)) - groundH(xz - vec2(ge, 0.0)), hz = groundH(xz + vec2(0.0, ge)) - groundH(xz - vec2(0.0, ge));""",
"""  vec4 T0 = terr(xz);
  float y = T0.x, ge = max(sL * 0.5, 0.5);
  float hx = terr(xz + vec2(ge, 0.0)).x - terr(xz - vec2(ge, 0.0)).x, hz = terr(xz + vec2(0.0, ge)).x - terr(xz - vec2(0.0, ge)).x;""")
rep("""float slope = 1.0 - nrm.y, dn = forestDensity(xz), wet = fbm2(gSeed ^ 0x4e1u, xz * 0.08, 2);""", """float slope = 1.0 - nrm.y, dn = T0.y, wet = T0.z;""")
rep("""  float dn = forestDensity(xz), g0 = fhash(""", """  vec4 T0 = terr(xz);
  float dn = T0.y, g0 = fhash(""")
rep("""float tuft = fbm2(gSeed ^ 0x77d1u, xz * 0.22, 2), keep""", """float tuft = T0.w, keep""")
rep("""  float y = groundH(xz), hgt = (0.1 + 0.22 * g1)""", """  float y = T0.x, hgt = (0.1 + 0.22 * g1)""")
rep("""const G_U = { gSeed: { value: 0 },""", """const TT_N = 1024, TT_S = 0.5, TT_STEP = 64, FLT_LIN = !!gl.getExtension('OES_texture_float_linear');
const ttRT = new THREE.WebGLRenderTarget(TT_N, TT_N, { type: FLT_LIN ? THREE.FloatType : THREE.HalfFloatType, format: THREE.RGBAFormat, depthBuffer: false,
  minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, generateMipmaps: false });
const G_U = { terrTex: { value: ttRT.texture }, gSeed: { value: 0 },""")
rep("""function updateGround(pal) {""", """// the terrain texture: 512 m round the eye, kept as a ring buffer; walking on only works out the strips that come into it
const TT_U = { gSeed: { value: 0 }, org: { value: new THREE.Vector2() }, om: { value: new THREE.Vector2() } };
const ttScene = new THREE.Scene();
ttScene.add(Object.assign(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.RawShaderMaterial({
  glslVersion: THREE.GLSL3, uniforms: TT_U, depthTest: false, depthWrite: false,
  vertexShader: 'in vec3 position; void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }',
  fragmentShader: 'precision highp float; precision highp int;\\n' + TERRAIN_GLSL.slice(0, TERRAIN_GLSL.indexOf('uniform int gN')) + `
uniform vec2 org, om; out vec4 o;
void main() {
  ivec2 t = ivec2(gl_FragCoord.xy), d = (t - ivec2(om) + 1024) % 1024;
  vec2 q = (org + vec2(d)) * 0.5;
  o = vec4(groundH(q), forestDensity(q), fbm2(gSeed ^ 0x4e1u, q * 0.08, 2), fbm2(gSeed ^ 0x77d1u, q * 0.22, 2));
}`
})), { frustumCulled: false }));
let ttO = null, ttSeed = -1;
const tmod = (a, n) => ((a % n) + n) % n;
function ttUpdate() {
  if (!GROUND) return;
  const cx = Math.floor(camera.position.x / TT_S), cz = Math.floor(camera.position.z / TT_S);
  const nx = Math.floor((cx - TT_N / 2) / TT_STEP) * TT_STEP, nz = Math.floor((cz - TT_N / 2) / TT_STEP) * TT_STEP;
  if (ttO && ttSeed === seed && nx === ttO[0] && nz === ttO[1]) return;
  const rects = [];
  if (!ttO || ttSeed !== seed || Math.abs(nx - ttO[0]) >= TT_N || Math.abs(nz - ttO[1]) >= TT_N) rects.push([0, 0, TT_N, TT_N]);
  else {
    const span = (a0, a1, isX) => { for (let a = a0; a < a1;) { const t = tmod(a, TT_N), len = Math.min(a1 - a, TT_N - t); rects.push(isX ? [t, 0, len, TT_N] : [0, t, TT_N, len]); a += len; } };
    if (nx > ttO[0]) span(ttO[0] + TT_N, nx + TT_N, true); else if (nx < ttO[0]) span(nx, ttO[0], true);
    if (nz > ttO[1]) span(ttO[1] + TT_N, nz + TT_N, false); else if (nz < ttO[1]) span(nz, ttO[1], false);
  }
  ttO = [nx, nz]; ttSeed = seed;
  TT_U.org.value.set(nx, nz); TT_U.om.value.set(tmod(nx, TT_N), tmod(nz, TT_N)); TT_U.gSeed.value = seed >>> 0;
  for (const r of rects) { ttRT.scissor.set(r[0], r[1], r[2], r[3]); ttRT.scissorTest = true; renderer.setRenderTarget(ttRT); renderer.render(ttScene, postCam); }
  ttRT.scissorTest = false;
}
function updateGround(pal) {""")
rep("""    if (D === GROUND) { D.U.gRange.value = Math.max(110, U.fogFar.value * 1.3 + above);""",
"""    if (D === GROUND) { D.U.gRange.value = Math.min(220, Math.max(110, U.fogFar.value * 1.3 + above));   // (220: inside the terrain texture)""")

# ================================================================== 3. the palette: the nearest colour to every colour, worked out once
rep("""uniform sampler2D tex, dep; uniform vec2 lowRes; uniform vec3 pal[96];""", """uniform sampler2D tex, dep, lut; uniform vec2 lowRes; uniform vec3 pal[96];""")
rep("""  int best = 0; float bd = 1e9;
  for (int k = 0; k < 96; k++) {
    if (k >= palN) break;
    vec3 d = (c - pal[k]) * vec3(0.9, 1.1, 0.8);
    float dd = dot(d, d);
    if (dd < bd) { bd = dd; best = k; }
  }
  o = vec4(pal[best], 1.0);""", """  // nearest palette colour: looked up in a table of 64 x 64 x 64 colours made when the palette changes (not searched for each pixel)
  ivec3 qi = min(ivec3(clamp(c, 0.0, 1.0) * 63.0 + 0.5), ivec3(63));
  o = vec4(texelFetch(lut, ivec2(qi.r + (qi.b % 8) * 64, qi.g + (qi.b / 8) * 64), 0).rgb, 1.0);""")
rep("""  outline: { value: 1 }, ao: { value: 1 }
};""", """  outline: { value: 1 }, ao: { value: 1 }, lut: { value: null }
};
const lutRT = new THREE.WebGLRenderTarget(512, 512, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: false, generateMipmaps: false });
P.lut.value = lutRT.texture;
let lutDirty = true;
const lutScene = new THREE.Scene();
lutScene.add(Object.assign(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.RawShaderMaterial({
  glslVersion: THREE.GLSL3, uniforms: { pal: P.pal, palN: P.palN }, depthTest: false, depthWrite: false,
  vertexShader: 'in vec3 position; void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }',
  fragmentShader: `precision highp float; precision highp int; uniform vec3 pal[96]; uniform int palN; out vec4 o;
void main() {
  ivec2 t = ivec2(gl_FragCoord.xy);
  vec3 c = vec3(float(t.x % 64), float(t.y % 64), float(t.x / 64 + (t.y / 64) * 8)) / 63.0;
  int best = 0; float bd = 1e9;
  for (int k = 0; k < 96; k++) { if (k >= palN) break; vec3 d = (c - pal[k]) * vec3(0.9, 1.1, 0.8); float dd = dot(d, d); if (dd < bd) { bd = dd; best = k; } }
  o = vec4(pal[best], 1.0);
}`
})), { frustumCulled: false }));""")
rep("""    P.palN.value = Math.max(P.palN.value, m.pal.length);""", """    P.palN.value = Math.max(P.palN.value, m.pal.length); lutDirty = true;""")
rep("""    P.palN.value = 48 + m.pal.length;""", """    P.palN.value = 48 + m.pal.length; lutDirty = true;""")

# ================================================================== frame: terrain strips and palette table before drawing; the timer covers every pass
rep("""  updateLight(dt);
  shadowPass(bodyPos);

  const q = tq && bench.on && !bench.done ? tq.begin() : null;""", """  updateLight(dt);
  const q = tq && bench.on && !bench.done ? tq.begin() : null;
  ttUpdate();
  if (lutDirty) { lutDirty = false; renderer.setRenderTarget(lutRT); renderer.render(lutScene, postCam); }
  shadowPass(bodyPos);
""")
io.open(p, "w", encoding="utf-8", newline="\n").write(s)
print("perf ok")
