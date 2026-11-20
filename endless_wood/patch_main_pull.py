import io
p = r"C:\Users\User\Documents\_ink\explorer\forest\main.js"
s = io.open(p, encoding="utf-8", newline="").read().replace("\r\n", "\n")
def rep(a, b, cnt=1):
    global s
    assert s.count(a) == cnt, (s.count(a), a[:100]); s = s.replace(a, b)

# ---- shaders: a vertex finds its copy (chunks of 256 vertices, each chunk belongs to one copy), then reads the copy's row
PULL_GLSL = r"""
uniform highp sampler2D instTex; uniform highp usampler2D chunkTex;
// copy rows: [x y z yaw] [sx sy sz phase] [origin, base] [stride grow rampBase vertices] [first chunk]
bool pullCopy(out vec4 iA, out vec4 iB, out vec4 iC, out vec4 iD, out int j) {
  int vid = gl_VertexID, ch = vid >> 8;
  int ii = int(texelFetch(chunkTex, ivec2(ch & 1023, ch >> 10), 0).r);
  iA = texelFetch(instTex, ivec2(0, ii), 0); iB = texelFetch(instTex, ivec2(1, ii), 0);
  iC = texelFetch(instTex, ivec2(2, ii), 0); iD = texelFetch(instTex, ivec2(3, ii), 0);
  j = (ch - int(texelFetch(instTex, ivec2(4, ii), 0).x + 0.5)) * 256 + (vid & 255);
  return j < int(iD.w + 0.5);
}"""
rep("""${inst ? 'in vec4 iA, iB, iC, iD;' : ''}""", """${inst ? `PULL_GLSL` : ''}""".replace("`PULL_GLSL`", "`" + PULL_GLSL.replace("\\", "\\\\") + "`"))
rep("""void main() {
  ${inst ? 'float base = iC.w, stride = iD.x, grow = iD.y, rampBase = iD.z; vec3 origin = iC.xyz;   // (these copy-borne values stand in for the uniforms)' : ''}
  int i = int(idx + 0.5) * int(stride + 0.5) + int(base + 0.5);""", """void main() {
  ${inst ? `vec4 iA, iB, iC, iD; int jv;
  if (!pullCopy(iA, iB, iC, iD, jv)) { cull(); return; }
  float base = iC.w, stride = iD.x, grow = iD.y, rampBase = iD.z; vec3 origin = iC.xyz;   // (the copy's own values stand in for the uniforms)
  int i = jv * int(stride + 0.5) + int(base + 0.5);` : 'int i = int(idx + 0.5) * int(stride + 0.5) + int(base + 0.5);'}""")
# (cull() must exist before main: it does, declared above)

# shadow pass: the same lookup when drawing the copies
rep("""in float idx; in vec4 iA, iB, iC, iD; uniform usampler2D solidTex;""", """in float idx; uniform usampler2D solidTex;""")
rep("""void main() {
  // (only every shSkip-th splat casts, a little bigger: shadows are soft at this size anyway, and this pass costs half as much)
  if (int(idx + 0.5) % int(shSkip + 0.5) != 0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  float bs = inst > 0.5 ? iC.w : base, sd = inst > 0.5 ? iD.x : stride, gr = inst > 0.5 ? iD.y : grow;
  vec3 org = inst > 0.5 ? iC.xyz : origin;
  int i = int(idx + 0.5) * int(sd + 0.5) + int(bs + 0.5), t = i * 2;""", """void main() {
  vec4 iA = vec4(0.0), iB = vec4(1.0), iC = vec4(0.0), iD = vec4(0.0); int jv = int(idx + 0.5);
  if (inst > 0.5 && !pullCopy(iA, iB, iC, iD, jv)) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  // (only every shSkip-th splat casts, a little bigger: shadows are soft at this size anyway, and this pass costs half as much)
  if (jv % int(shSkip + 0.5) != 0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  float bs = inst > 0.5 ? iC.w : base, sd = inst > 0.5 ? iD.x : stride, gr = inst > 0.5 ? iD.y : grow;
  vec3 org = inst > 0.5 ? iC.xyz : origin;
  int i = jv * int(sd + 0.5) + int(bs + 0.5), t = i * 2;""")
rep("""precision highp float; precision highp int; precision highp usampler2D;
in float idx; uniform usampler2D solidTex;""", """precision highp float; precision highp int; precision highp usampler2D;
in float idx; uniform usampler2D solidTex;""" + PULL_GLSL.replace("\\", "\\\\"))
rep("""const SH_U = { solidTex: U.solidTex, texW: U.texW, fat: U.fat,""", """const SH_U = { solidTex: U.solidTex, texW: U.texW, fat: U.fat, instTex: U.instTex, chunkTex: U.chunkTex,""")

# ---- the copies: one table, one draw
a0 = s.index("const INST = POINTS && Q.get('inst') !== '0';")
a1 = s.index("/* Which copies are drawn, and how finely.")
s = s[:a0] + """const INST = POINTS && Q.get('inst') !== '0';
// every copy of every prefab at every level is one draw: a table of copies (a row each) and a table saying which copy each run of
// 256 vertices belongs to. The CPU writes both when the view changes enough; the graphics card does the rest
const INST_MAX = 4096, CHUNK_W = 1024, CHUNK_H = 128;   // up to 4096 copies and 128k chunks (33M vertices)
const instRows = new Float32Array(INST_MAX * 8 * 4), chunkOwner = new Uint32Array(CHUNK_W * CHUNK_H);
const instTex = new THREE.DataTexture(instRows, 8, INST_MAX, THREE.RGBAFormat, THREE.FloatType);
const chunkTex = new THREE.DataTexture(chunkOwner, CHUNK_W, CHUNK_H, THREE.RedIntegerFormat, THREE.UnsignedIntType);
chunkTex.internalFormat = 'R32UI';
for (const t of [instTex, chunkTex]) { t.minFilter = t.magFilter = THREE.NearestFilter; t.generateMipmaps = false; t.needsUpdate = true; renderer.initTexture(t); }
U.instTex = { value: instTex }; U.chunkTex = { value: chunkTex };
const INST_MAT = new THREE.RawShaderMaterial({
  glslVersion: THREE.GLSL3, uniforms: Object.assign({}, U, { base: { value: 0 }, stride: { value: 1 }, grow: { value: 1 }, origin: { value: new THREE.Vector3() }, isSky: { value: 0 }, rampBase: { value: 0 } }),
  vertexShader: VS(true, true, false, true), fragmentShader: FS_SOLID_PT, depthTest: true, depthWrite: true, blending: THREE.NoBlending
});
// (three counts vertices from an attribute: this one is never read by the shader, so it need not be as long as it claims)
const pullGeo = new THREE.BufferGeometry(), pullCount = new THREE.BufferAttribute(new Float32Array(3), 3);
pullCount.count = CHUNK_W * CHUNK_H * 256;
pullGeo.setAttribute('position', pullCount);
pullGeo.setDrawRange(0, 0);
const PULL = new THREE.Points(pullGeo, INST_MAT);
PULL.frustumCulled = false; PULL.matrixAutoUpdate = false; PULL.visible = false;
PULL.onBeforeRender = (r, sc, cam, g, mat) => { if (mat === SH_MAT) { SH_U.inst.value = 1; mat.uniformsNeedUpdate = true; } };
splatScene.add(PULL);
let nCopies = 0, nChunks = 0;
function instBegin() { nCopies = 0; nChunks = 0; }
function instPut(pf, stride, grow, o) {
  const verts = Math.ceil(pf.n / stride), ch = Math.ceil(verts / 256);
  if (nCopies >= INST_MAX || nChunks + ch > CHUNK_W * CHUNK_H) return false;
  const q = nCopies * 32;
  instRows[q] = o.x; instRows[q + 1] = o.y; instRows[q + 2] = o.z; instRows[q + 3] = o.yaw;
  instRows[q + 4] = o.sx; instRows[q + 5] = o.sy; instRows[q + 6] = o.sz; instRows[q + 7] = o.ph;
  instRows[q + 8] = pf.origin[0]; instRows[q + 9] = pf.origin[1]; instRows[q + 10] = pf.origin[2]; instRows[q + 11] = pf.at;
  instRows[q + 12] = stride; instRows[q + 13] = grow; instRows[q + 14] = pf.ra.r0 * 16; instRows[q + 15] = verts;
  instRows[q + 16] = nChunks;
  chunkOwner.fill(nCopies, nChunks, nChunks + ch);
  nChunks += ch; nCopies++;
  return true;
}
function instEnd() {
  if (nCopies) {
    renderer.state.bindTexture(gl.TEXTURE_2D, renderer.properties.get(instTex).__webglTexture);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 8, nCopies, gl.RGBA, gl.FLOAT, instRows, 0);
    const rows = Math.ceil(nChunks / CHUNK_W);
    renderer.state.bindTexture(gl.TEXTURE_2D, renderer.properties.get(chunkTex).__webglTexture);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, CHUNK_W, rows, gl.RED_INTEGER, gl.UNSIGNED_INT, chunkOwner, 0);
  }
  pullGeo.setDrawRange(0, nChunks * 256);
  PULL.visible = nChunks > 0;
}
let PF = [null, null, null];   // by level of detail (0 finest): [kind][variant] -> the prefab in the store
function receivePrefabs(m) {
  const L = PF[m.lod] || (PF[m.lod] = m.kinds.map(() => []));
  for (const [kind, list] of Object.entries(m.packs)) {
    const ki = m.kinds.indexOf(kind);
    list.forEach((pk, v) => {
      const at = alloc(freeA, pk.nSolid);
      if (at < 0) return;
      const pf = { at, n: pk.nSolid, origin: pk.origin, sphere: pk.sphere, ra: rampAlloc(pk), ready: false, waiting: 0, draws: [], far: [], lod: 0 };
      queueUpload(solidTex, 2, at, pk.solid, pk.nSolid, pf);
      count += pk.nSolid;
      L[ki][v] = pf;
    });
  }
}
function clearPrefabs() {
  for (const L of PF) if (L) for (const vs of L) for (const pf of vs) if (pf) {
    pf.gone = true;
    for (let k = uploads.length - 1; k >= 0; k--) if (uploads[k].block === pf) uploads.splice(k, 1);   // (nothing half-sent may land in the next world's room)
    rampFree(pf.ra);
  }
  PF = [null, null, null];
  instBegin(); instEnd();
}
""" + s[a1:]
# the chooser writes rows instead of filling per-prefab draws
rep("""  for (const L of PF) if (L) for (const vs of L) for (const pf of vs) if (pf) { pf.dNear.k = 0; if (pf.dFar) pf.dFar.k = 0; }
  _pm.multiplyMatrices""", """  _pm.multiplyMatrices""")
rep("""  instLods = [0, 0, 0, 0];
  for (let i = 0; i < _want.length; i += 2) {
    const o = _want[i], L = lodFor(o, _want[i + 1], T);
    instPut(L.far ? L.pf.dFar : L.pf.dNear, o);
    instLods[L.far ? 3 : L.lod]++;
  }
  for (const L of PF) if (L) for (const vs of L) for (const pf of vs) if (pf) for (const D of [pf.dNear, pf.dFar]) if (D) {
    D.geo.instanceCount = D.k; D.m.visible = D.k > 0 && pf.ready;
    if (D.k) { D.ia.clearUpdateRanges(); D.ia.addUpdateRange(0, D.k * 4); D.ia.needsUpdate = true; D.ib.clearUpdateRanges(); D.ib.addUpdateRange(0, D.k * 4); D.ib.needsUpdate = true; }
  }
}""", """  instLods = [0, 0, 0, 0];
  instBegin();
  for (let i = 0; i < _want.length; i += 2) {
    const o = _want[i], L = lodFor(o, _want[i + 1], T);
    if (instPut(L.pf, L.far ? 3 : 1, L.far ? 2.6 : 1, o)) instLods[L.far ? 3 : L.lod]++;
  }
  instEnd();
}""")
io.open(p, "w", encoding="utf-8", newline="\n").write(s)
print("pull ok")
