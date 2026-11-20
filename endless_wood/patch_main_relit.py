import io
p = r"C:\Users\User\Documents\_ink\explorer\forest\main.js"
s = io.open(p, encoding="utf-8", newline="").read().replace("\r\n", "\n")
def rep(a, b, cnt=1):
    global s
    assert s.count(a) == cnt, (s.count(a), a[:100]); s = s.replace(a, b)

# ------------------------------------------------------------------ uniforms: light, ramps, shadow
rep("""  fat: { value: fat }, base: { value: 0 }, stride: { value: 1 }, grow: { value: 1 }, camXZ: { value: new THREE.Vector2() }, camY: { value: 0 }
};""", """  fat: { value: fat }, base: { value: 0 }, stride: { value: 1 }, grow: { value: 1 }, camXZ: { value: new THREE.Vector2() }, camY: { value: 0 },
  // light, as the hour has it: toward the sun (or the moon), how strong, the shift up or down every ramp, colours for splats with their own colour
  rampTex: { value: null }, rampBase: { value: 0 }, sunDir: { value: new THREE.Vector3(-0.78, 0.47, -0.4) }, sunK: { value: 1 }, ambT: { value: 0 },
  ambCol: { value: new THREE.Vector3(1, 1, 1) }, sunCol: { value: new THREE.Vector3(1, 1, 1) }, tint: { value: new THREE.Vector3(1, 1, 1) },
  shadowMap: { value: null }, sunVP: { value: new THREE.Matrix4() }, shOn: { value: 0 }, shBias: { value: 0.002 }, shTexel: { value: 1 / 2048 },
  nightVis: { value: 0 }, shaftK: { value: 1 }, softTint: { value: new THREE.Vector3(1, 1, 1) }
};
// ramps: 16 colours each, 16 ramps to a row of a 256-wide texture; every square owns whole rows (its ramps are numbered from its first)
const RAMP_ROWS = 1024;
const rampTex = new THREE.DataTexture(new Uint8Array(256 * RAMP_ROWS * 4), 256, RAMP_ROWS, THREE.RGBAFormat, THREE.UnsignedByteType);
rampTex.minFilter = rampTex.magFilter = THREE.NearestFilter; rampTex.generateMipmaps = false; rampTex.needsUpdate = true;
renderer.initTexture(rampTex);
U.rampTex.value = rampTex;
const rampUsed = new Uint8Array(RAMP_ROWS);
function rampAlloc(pk) {
  const rows = Math.max(1, Math.ceil((pk.nRamps || 1) / 16));
  for (let r = 0, run = 0; r < RAMP_ROWS; r++) {
    run = rampUsed[r] ? 0 : run + 1;
    if (run === rows) {
      const r0 = r - rows + 1;
      rampUsed.fill(1, r0, r0 + rows);
      const buf = new Uint8Array(rows * 1024);
      if (pk.ramps) buf.set(pk.ramps.subarray(0, Math.min(pk.ramps.length, buf.length)));
      renderer.state.bindTexture(gl.TEXTURE_2D, renderer.properties.get(rampTex).__webglTexture);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, r0, 256, rows, gl.RGBA, gl.UNSIGNED_BYTE, buf);
      return { r0, rows };
    }
  }
  console.warn('ramp rows full');
  return { r0: 0, rows: 0 };
}
const rampFree = a => { if (a && a.rows) rampUsed.fill(0, a.r0, a.r0 + a.rows); };""")

# ------------------------------------------------------------------ the vertex shader: the new solid layout, and lighting
rep("""uniform vec2 camXZ; uniform vec3 fogColor, origin;""", """uniform vec2 camXZ; uniform vec3 fogColor, origin;
uniform sampler2D rampTex; uniform float rampBase, sunK, ambT, shOn, shBias, shTexel, nightVis, shaftK; uniform vec3 sunDir, ambCol, sunCol, tint, softTint;
uniform highp sampler2DShadow shadowMap; uniform mat4 sunVP;""")
rep("""void main() {
  int i = int(idx + 0.5) * int(stride + 0.5) + int(base + 0.5);""", """vec3 unoct(uint q) {
  vec2 e = vec2(float(q & 255u), float((q >> 8) & 255u)) / 255.0 * 2.0 - 1.0;
  vec3 n = vec3(e.x, 1.0 - abs(e.x) - abs(e.y), e.y);
  if (n.y < 0.0) n.xz = (1.0 - abs(n.zx)) * vec2(n.x >= 0.0 ? 1.0 : -1.0, n.z >= 0.0 ? 1.0 : -1.0);
  return normalize(n);
}
// how much of the sun reaches p: the sun's own view of the splats (a shadow map), four looks for a soft edge, nothing outside it
float shadowAt(vec3 p) {
  if (shOn < 0.5) return 1.0;
  vec4 q = sunVP * vec4(p, 1.0); vec3 u = q.xyz * 0.5 + 0.5;
  vec2 m = min(u.xy, 1.0 - u.xy);
  if (m.x < 0.0 || m.y < 0.0 || u.z > 1.0) return 1.0;
  float z = u.z - shBias, k = shTexel * 1.2;
  float s = texture(shadowMap, vec3(u.xy + vec2(-k, -k), z)) + texture(shadowMap, vec3(u.xy + vec2(k, -k), z))
          + texture(shadowMap, vec3(u.xy + vec2(-k, k), z)) + texture(shadowMap, vec3(u.xy + vec2(k, k), z));
  return mix(1.0, s * 0.25, smoothstep(0.0, 0.06, min(m.x, m.y)));   // (fades out toward the map's edge)
}
void main() {
  int i = int(idx + 0.5) * int(stride + 0.5) + int(base + 0.5);""")
rep("""  // a solid splat: 8 numbers in two texels (half-float position from its square's centre, alpha, colour, kind, half-float shape and motion)
  int t = i * 2;
  uvec4 A = texelFetch(solidTex, ivec2(t % texW, t / texW), 0); t++;
  uvec4 B = texelFetch(solidTex, ivec2(t % texW, t / texW), 0);
  vec2 h0 = unpackHalf2x16(A.x), h1 = unpackHalf2x16(A.y);
  p = origin + vec3(h0, h1.x); al = h1.y;
  if (isSky > 0.5) p.xz += camXZ;
  col = vec3(float(A.z & 255u), float((A.z >> 8) & 255u), float((A.z >> 16) & 255u)) / 255.0;
  kind = float((A.z >> 24) & 15u); noFog = ((A.z >> 28) & 1u) == 1u;
  vec2 q0 = unpackHalf2x16(A.w), q1 = unpackHalf2x16(B.x), q2 = unpackHalf2x16(B.y);
  d1 = vec3(q0, q1.x); d2 = vec3(q1.y, q2);""", """  // a solid splat: 8 numbers in two texels (see splatkit.js): position, alpha, how it is lit, shape (with its surface normal), motion
  int t = i * 2;
  uvec4 A = texelFetch(solidTex, ivec2(t % texW, t / texW), 0); t++;
  uvec4 B = texelFetch(solidTex, ivec2(t % texW, t / texW), 0);
  vec2 h0 = unpackHalf2x16(A.x), h1 = unpackHalf2x16(A.y);
  p = origin + vec3(h0, h1.x); al = h1.y;
  if (isSky > 0.5) { p.xz += camXZ; al *= nightVis; }
  uint lw = A.z, mode = lw >> 30;
  col = vec3(float(lw & 255u), float((lw >> 8) & 255u), float((lw >> 16) & 255u)) / 255.0;
  kind = float((lw >> 24) & 15u); noFog = ((lw >> 28) & 1u) == 1u;
  vec2 q0 = unpackHalf2x16(A.w);
  float c22 = unpackHalf2x16(B.x).x;
  vec3 rr = vec3(float(B.y & 1023u), float((B.y >> 10) & 1023u), float((B.y >> 20) & 1023u)) / 1023.0 * 2.0 - 1.0;
  d1 = vec3(q0.x, rr.x * sqrt(max(q0.x * q0.y, 0.0)), rr.y * sqrt(max(q0.x * c22, 0.0)));
  d2 = vec3(q0.y, rr.z * sqrt(max(q0.y * c22, 0.0)), c22);""")
# lighting goes after the creature's pose (its normal turns with it), before motion
rep("""  kind = 0.0;` : ''}` : `""", """  kind = 0.0;` : ''}
  if (mode != 0u) {
    vec3 nrm = unoct(B.x >> 16);
    ${creature ? 'nrm = vec3(cyw * nrm.x + syw * nrm.z, nrm.y, -syw * nrm.x + cyw * nrm.z);' : ''}
    float sl = dot(nrm, sunDir), sn = sl > 0.0 ? sl * shadowAt(p) : (((lw >> 29) & 1u) == 1u ? max(-0.4, sl) : 0.0);
    if (mode == 1u) {
      // on its ramp: the base step, plus the sun's share, shifted for the hour
      float tb = float((lw >> 11) & 511u) / 511.0 * 3.0 - 1.0, g = float((lw >> 20) & 15u) * 0.1;
      int rid = int(lw & 2047u) + int(rampBase + 0.5);
      ivec2 rc = ivec2((rid % 16) * 16, rid / 16);
      int len = max(1, int(texelFetch(rampTex, rc, 0).a * 255.0 + 0.5));
      int st = clamp(int(floor((tb + g * sunK * sn + ambT) * float(len))), 0, len - 1);
      col = texelFetch(rampTex, rc + ivec2(st, 0), 0).rgb * tint;
    } else {
      // its own colour, lit plainly: sky light and sun
      vec3 alb = vec3(float((lw >> 10) & 31u), float((lw >> 5) & 31u), float(lw & 31u)) / 31.0;
      float am = float((lw >> 15) & 31u) / 31.0, g = float((lw >> 20) & 15u) * 0.1;
      col = alb * (am * ambCol + g * sunK * max(sn, 0.0) * sunCol);
    }
  }` : `""")
# soft splats: mist and light shafts follow the hour
rep("""  ph = t3.x; sp = t3.y; rg = t3.z; ex = t3.w;`}""", """  ph = t3.x; sp = t3.y; rg = t3.z; ex = t3.w;
  if (kind == 7.0) al *= shaftK; else if (!noFog) col *= softTint;`}""")

# ------------------------------------------------------------------ per-draw ramp base
rep("""const SOLID_MAT = new THREE.RawShaderMaterial({
  glslVersion: THREE.GLSL3, uniforms: Object.assign({}, U, { base: { value: 0 }, stride: { value: 1 }, grow: { value: 1 }, origin: { value: new THREE.Vector3() }, isSky: { value: 0 } }),""",
"""const SOLID_MAT = new THREE.RawShaderMaterial({
  glslVersion: THREE.GLSL3, uniforms: Object.assign({}, U, { base: { value: 0 }, stride: { value: 1 }, grow: { value: 1 }, origin: { value: new THREE.Vector3() }, isSky: { value: 0 }, rampBase: { value: 0 } }),""")
rep("""  u.base.value = d.base; u.stride.value = d.stride; u.grow.value = d.grow; u.origin.value.set(d.ox, d.oy, d.oz); u.isSky.value = d.sky;
  mat.uniformsNeedUpdate = true;""", """  u.base.value = d.base; u.stride.value = d.stride; u.grow.value = d.grow; u.origin.value.set(d.ox, d.oy, d.oz); u.isSky.value = d.sky;
  if (u.rampBase) u.rampBase.value = d.ramp;
  mat.uniformsNeedUpdate = true;""")
rep("""function solidDraw(at, n, data, stride = 1, grow = 1, origin = [0, 0, 0], sky = false) {""", """function solidDraw(at, n, data, stride = 1, grow = 1, origin = [0, 0, 0], sky = false, ramp = 0) {""")
rep("""  m.userData.d = { base: at, stride, grow, ox: origin[0], oy: origin[1], oz: origin[2], sky: sky ? 1 : 0 };""",
"""  m.userData.d = { base: at, stride, grow, ox: origin[0], oy: origin[1], oz: origin[2], sky: sky ? 1 : 0, ramp };
  if (sky) m.layers.set(1);   // (the sky casts no shadow: the sun's camera sees only layer 0)""")
rep("""  const draws = [], far = [], n = pk.nSolid;
  for (let k = 0; k < n; k += IOTA_N) draws.push(solidDraw(at + k, Math.min(IOTA_N, n - k), noCull ? null : pk.sphere, 1, 1, pk.origin, sky));
  if (!noCull) for (let k = 0; k < n; k += IOTA_N * 3) { const d = solidDraw(at + k, Math.min(IOTA_N * 3, n - k), pk.sphere, 3, 2.6, pk.origin, sky); d.visible = false; far.push(d); }
  for (const d of draws) d.visible = false;
  const block = { at, nSolid: n, st, nSoft: pk.nSoft, draws, far, lod: 0, waiting: 0, ready: false };""",
"""  const draws = [], far = [], n = pk.nSolid, ra = rampAlloc(pk), rb = ra.r0 * 16;
  for (let k = 0; k < n; k += IOTA_N) draws.push(solidDraw(at + k, Math.min(IOTA_N, n - k), noCull ? null : pk.sphere, 1, 1, pk.origin, sky, rb));
  if (!noCull) for (let k = 0; k < n; k += IOTA_N * 3) { const d = solidDraw(at + k, Math.min(IOTA_N * 3, n - k), pk.sphere, 3, 2.6, pk.origin, sky, rb); d.visible = false; far.push(d); }
  for (const d of draws) d.visible = false;
  const block = { at, nSolid: n, st, nSoft: pk.nSoft, draws, far, lod: 0, waiting: 0, ready: false, ra };""")
rep("""  release(freeA, b.at, b.nSolid);
  release(freeB, b.st, b.nSoft);""", """  release(freeA, b.at, b.nSolid);
  release(freeB, b.st, b.nSoft);
  rampFree(b.ra);""")
# soft splats cast no shadow either
rep("""const SOFT = splatMesh(false);
SOFT.mesh.renderOrder = 1;""", """const SOFT = splatMesh(false);
SOFT.mesh.renderOrder = 1;
SOFT.mesh.layers.set(1);""")

# ------------------------------------------------------------------ creatures: their ramps, their layer
rep("""  wpos: { value: new THREE.Vector3() }, yaw: { value: 0 },""", """  rampBase: { value: 0 }, wpos: { value: new THREE.Vector3() }, yaw: { value: 0 },""")
rep("""  const at = alloc(freeA, pk.nSolid);
  if (at < 0) return -1;
  uploadRange(solidTex, 2, at, pk.solid, pk.nSolid);
  return at;""", """  const at = alloc(freeA, pk.nSolid);
  if (at < 0) return -1;
  uploadRange(solidTex, 2, at, pk.solid, pk.nSolid);
  pk.ra = rampAlloc(pk);
  return at;""")
rep("""    return { at, n: pk.nSolid, origin: pk.origin, pivots: pk.pivots, walker: pk.walker, geo };""",
"""    return { at, n: pk.nSolid, origin: pk.origin, pivots: pk.pivots, walker: pk.walker, geo, ramp: pk.ra.r0 * 16 };""")
rep("""    u.base.value = v.at; u.origin.value.set(v.origin[0], v.origin[1], v.origin[2]);""", """    u.base.value = v.at; u.origin.value.set(v.origin[0], v.origin[1], v.origin[2]); u.rampBase.value = v.ramp;""")
rep("""  m.frustumCulled = false;
  m.matrixAutoUpdate = false;
  m.onBeforeRender = function (r, sc, cam, geo, mat) {""", """  m.frustumCulled = false;
  m.matrixAutoUpdate = false;
  m.layers.set(1);
  m.onBeforeRender = function (r, sc, cam, geo, mat) {""")
rep("""const camera = new THREE.PerspectiveCamera(FOVY, innerWidth / innerHeight, 0.1, 2000);
camera.rotation.order = 'YXZ';""", """const camera = new THREE.PerspectiveCamera(FOVY, innerWidth / innerHeight, 0.1, 2000);
camera.rotation.order = 'YXZ';
camera.layers.enable(1);""")

io.open(p, "w", encoding="utf-8", newline="\n").write(s)
print("main relit part 1 ok")
