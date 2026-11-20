import io
p = r"C:\Users\User\Documents\_ink\explorer\forest\main.js"
s = io.open(p, encoding="utf-8", newline="").read().replace("\r\n", "\n")
def rep(a, b, cnt=1):
    global s
    assert s.count(a) == cnt, (s.count(a), a[:100]); s = s.replace(a, b)

# receivers look a little off their own surface, and steeper to the sun gets more slack
rep("""    float sl = dot(nrm, sunDir), sn = sl > 0.0 ? sl * shadowAt(p) : (((lw >> 29) & 1u) == 1u ? max(-0.4, sl) : 0.0);""",
"""    float sl = dot(nrm, sunDir), sn = sl > 0.0 ? sl * shadowAt(p + nrm * 0.12, 1.0 + 3.0 * (1.0 - sl)) : (((lw >> 29) & 1u) == 1u ? max(-0.4, sl) : 0.0);""")
rep("""float shadowAt(vec3 p) {""", """float shadowAt(vec3 p, float slack) {""")
rep("""  float z = u.z - shBias, k = shTexel * 1.2;""", """  float z = u.z - shBias * slack, k = shTexel * 1.2;""")

rep("""// ------------------------------------------------------------------ low-resolution target with depth, and the finishing pass""",
"""// ------------------------------------------------------------------ the sun's view: every solid splat drawn as a round dot into a depth map
// (from above the eye along the light, an orthographic box a hundred metres across, redrawn every few frames: shadows that move with the hour)
const SM = +(Q.get('smres') || 2048), SM_E = +(Q.get('smsize') || 56), SH_ON = POINTS && Q.get('shadows') !== '0';
const smRT = new THREE.WebGLRenderTarget(SM, SM, { format: THREE.RedFormat, depthBuffer: true, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
smRT.depthTexture = new THREE.DepthTexture(SM, SM, THREE.UnsignedIntType);
smRT.depthTexture.compareFunction = THREE.LessEqualCompare;
smRT.depthTexture.minFilter = smRT.depthTexture.magFilter = THREE.LinearFilter;
U.shadowMap.value = smRT.depthTexture; U.shTexel.value = 1 / SM;
const shCam = new THREE.OrthographicCamera(-SM_E, SM_E, SM_E, -SM_E, 1, 500);
const SH_U = { solidTex: U.solidTex, texW: U.texW, fat: U.fat, base: { value: 0 }, stride: { value: 1 }, grow: { value: 1 }, origin: { value: new THREE.Vector3() }, isSky: { value: 0 }, sunVP: { value: new THREE.Matrix4() }, pxPerM: { value: SM / (2 * SM_E) } };
const SH_MAT = new THREE.RawShaderMaterial({
  glslVersion: THREE.GLSL3, uniforms: SH_U, depthTest: true, depthWrite: true, colorWrite: false, blending: THREE.NoBlending,
  vertexShader: /* glsl */ `
precision highp float; precision highp int; precision highp usampler2D;
in float idx; uniform usampler2D solidTex; uniform int texW; uniform float base, stride, grow, isSky, pxPerM, fat; uniform vec3 origin; uniform mat4 sunVP;
void main() {
  int i = int(idx + 0.5) * int(stride + 0.5) + int(base + 0.5), t = i * 2;
  uvec4 A = texelFetch(solidTex, ivec2(t % texW, t / texW), 0); t++;
  uvec4 B = texelFetch(solidTex, ivec2(t % texW, t / texW), 0);
  vec2 h0 = unpackHalf2x16(A.x), h1 = unpackHalf2x16(A.y), q0 = unpackHalf2x16(A.w);
  float c22 = unpackHalf2x16(B.x).x, r = sqrt(max(q0.x, max(q0.y, c22)) * fat * grow) * 1.25;
  // glowing things, see-through things, the sky and specks too small to matter cast nothing
  if (isSky > 0.5 || ((A.z >> 28) & 1u) == 1u || h1.y < 1.0 || r < 0.09) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  gl_Position = sunVP * vec4(origin + vec3(h0, h1.x), 1.0);
  gl_PointSize = clamp(2.0 * r * pxPerM, 1.0, 64.0);
}`,
  fragmentShader: `precision highp float; out vec4 o; void main() { vec2 c = gl_PointCoord * 2.0 - 1.0; if (dot(c, c) > 1.0) discard; o = vec4(1.0); }`
});
let smAge = 99;
const _x = new THREE.Vector3(), _y = new THREE.Vector3(), _c = new THREE.Vector3();
function shadowPass(centre, force) {
  U.shOn.value = SH_ON ? 1 : 0;
  if (!SH_ON || U.sunK.value < 0.02) return;
  if (++smAge < 3 && !force) return;   // (a few frames old is fine: the sun moves slowly and the box is snapped to its texels)
  smAge = 0;
  const L = U.sunDir.value;
  _x.set(0, 1, 0).cross(L); if (_x.lengthSq() < 1e-4) _x.set(1, 0, 0); _x.normalize();
  _y.copy(L).cross(_x).normalize();
  const tx = (2 * SM_E) / SM, a = Math.round(centre.dot(_x) / tx) * tx, b = Math.round(centre.dot(_y) / tx) * tx, c = centre.dot(L);
  _c.copy(_x).multiplyScalar(a).addScaledVector(_y, b).addScaledVector(L, c);
  shCam.position.copy(_c).addScaledVector(L, 250);
  shCam.up.copy(_y);
  shCam.lookAt(_c);
  shCam.updateMatrixWorld();
  SH_U.sunVP.value.multiplyMatrices(shCam.projectionMatrix, shCam.matrixWorldInverse);
  U.sunVP.value.copy(SH_U.sunVP.value);
  U.shBias.value = 0.3 / 499;
  splatScene.overrideMaterial = SH_MAT;
  renderer.setRenderTarget(smRT);
  renderer.clear(false, true, false);
  renderer.render(splatScene, shCam);
  splatScene.overrideMaterial = null;
}

// ------------------------------------------------------------------ the hour: where the sun is, and what the light, sky and air are like
// Keyed on the sun's height. The golden key is the light the wood was first made in (relit by it, every splat comes back as it was baked).
const TOD = { t: Q.has('tod') ? +Q.get('tod') : 0.645, run: !Q.has('still'), len: +(Q.get('daylen') || 720) };
const WEST = new THREE.Vector3(-0.7, 0, -0.36).normalize(), SOUTHV = new THREE.Vector3(-WEST.z, 0, WEST.x);
const hx = h => [((h >> 16) & 255) / 255, ((h >> 8) & 255) / 255, (h & 255) / 255];
const LKEYS = [
  { e: -0.4, ambT: -0.26, k: 0.45, amb: [0.3, 0.36, 0.56], sunc: [0.5, 0.6, 0.95], tint: [0.68, 0.76, 1.0], sky: [0x0d1418, 0x16222a, 0x243252, 0x18203a, 0x0d1418], fog: 0x16222a, night: 1, shaft: 0, soft: [0.3, 0.34, 0.5] },
  { e: -0.06, ambT: -0.13, k: 0.12, amb: [0.55, 0.5, 0.64], sunc: [0.9, 0.55, 0.5], tint: [0.88, 0.8, 0.92], sky: [0x18203a, 0xa07e88, 0x7f7a94, 0x46597e, 0x243252], fog: 0x34466a, night: 0.7, shaft: 0.2, soft: [0.62, 0.55, 0.66] },
  { e: 0.16, ambT: -0.03, k: 0.9, amb: [0.86, 0.78, 0.78], sunc: [1.3, 0.8, 0.55], tint: [1.05, 0.95, 0.9], sky: [0x2b4440, 0xe0956e, 0xc4877a, 0x46597e, 0x243252], fog: 0x2b4440, night: 0.1, shaft: 1, soft: [0.95, 0.85, 0.85] },
  { e: 0.47, ambT: 0, k: 1, amb: [1, 1, 1], sunc: [1.1, 0.96, 0.8], tint: [1, 1, 1], sky: [0x2b4440, 0xf4a261, 0x5a7a9a, 0x2c3e5c, 0x18203a], fog: 0x2b4440, night: 0, shaft: 1, soft: [1, 1, 1] },
  { e: 0.86, ambT: 0.06, k: 1, amb: [1.05, 1.08, 1.12], sunc: [1.08, 1.06, 1.0], tint: [1, 1.02, 1.04], sky: [0x6f8f8a, 0xa9c4b8, 0x8fb0c8, 0x6a8fb8, 0x46597e], fog: 0x6f8f8a, night: 0, shaft: 0.3, soft: [1.1, 1.12, 1.15] }
].map(k => Object.assign(k, { sky: k.sky.map(hx), fog: hx(k.fog) }));
const lerp = (a, b, t) => a + (b - a) * t, lerp3 = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
function sunAt(tod) {
  const h = (tod - 0.5) * Math.PI * 2, lat = 0.7;
  return new THREE.Vector3().addScaledVector(WEST, Math.sin(h)).addScaledVector(new THREE.Vector3(0, Math.cos(lat), 0).addScaledVector(SOUTHV, Math.sin(lat)), Math.cos(h)).normalize();
}
function updateLight(dt) {
  if (TOD.run) TOD.t = (TOD.t + dt / TOD.len) % 1;
  const sun = sunAt(TOD.t), e = sun.y;
  let i = 0;
  while (i < LKEYS.length - 2 && e > LKEYS[i + 1].e) i++;
  const A = LKEYS[i], Bk = LKEYS[i + 1], f = Math.max(0, Math.min(1, (e - A.e) / (Bk.e - A.e))), w = f * f * (3 - 2 * f);
  // below the horizon the moon lights the wood instead, from high on the other side
  const dir = e > 0 ? sun : new THREE.Vector3(-sun.x * 0.7, Math.max(0.35, -sun.y), -sun.z * 0.7).normalize();
  U.sunDir.value.copy(dir);
  U.sunK.value = lerp(A.k, Bk.k, w);
  U.ambT.value = lerp(A.ambT, Bk.ambT, w);
  U.ambCol.value.fromArray(lerp3(A.amb, Bk.amb, w));
  U.sunCol.value.fromArray(lerp3(A.sunc, Bk.sunc, w));
  U.tint.value.fromArray(lerp3(A.tint, Bk.tint, w));
  U.softTint.value.fromArray(lerp3(A.soft, Bk.soft, w));
  U.nightVis.value = lerp(A.night, Bk.night, w);
  U.shaftK.value = lerp(A.shaft, Bk.shaft, w);
  U.fogColor.value.fromArray(lerp3(A.fog, Bk.fog, w));
  for (let k = 0; k < 5; k++) P.sky.value[k].fromArray(lerp3(A.sky[k], Bk.sky[k], w));
}
const todLabel = () => { const m = Math.floor(TOD.t * 1440); return String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0') + (TOD.run ? '' : ' (held)'); };

// ------------------------------------------------------------------ low-resolution target with depth, and the finishing pass""")

# the sky palette from the worker no longer sets the light (the hour does)
rep("""    U.fogColor.value.copy(hexv(m.pal[3]));
    [3, 37, 34, 35, 36].forEach((pi, i) => P.sky.value[i].copy(hexv(m.pal[pi])));""", """    updateLight(0);""")

# frame: light, then the sun's view, then the eye's
rep("""  P.pitch.value = camera.rotation.x;
""", """  P.pitch.value = camera.rotation.x;
  updateLight(dt);
  shadowPass(bodyPos);
""")
io.open(p, "w", encoding="utf-8", newline="\n").write(s)
print("main relit part 2 ok")
