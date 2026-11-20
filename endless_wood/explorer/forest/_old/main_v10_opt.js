// The Endless Wood: ink-studio splats on the GPU, solids with a depth buffer (no sorting), soft splats sorted on top,
// outlines and contact shade from the depth, level of detail by distance, and walking on the ground.
import * as THREE from 'three';

THREE.ColorManagement.enabled = false;
const Q = new URLSearchParams(location.search);
const TEXW = 4096, CAP = 7000000, CAPS = 262144;   // solid splats, soft splats
let seed = +(Q.get('seed') || 0) || ((Math.random() * 1e9) | 0);
let artPx = +(Q.get('px') || 4), fat = +(Q.get('fat') || 1.8);
const FOVY = 62, RADIUS = +(Q.get('radius') || 2);
const groundH = globalThis.groundH, CELL = globalThis.FOREST_CELL;

// ------------------------------------------------------------------ renderer and the splat store
const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance', preserveDrawingBuffer: Q.has('shot') });
renderer.setPixelRatio(1);
renderer.setSize(innerWidth, innerHeight);
renderer.autoClear = false;
document.body.prepend(renderer.domElement);
const gl = renderer.getContext();
const camera = new THREE.PerspectiveCamera(FOVY, innerWidth / innerHeight, 0.1, 2000);
camera.rotation.order = 'YXZ';

function storeTex(rows, integer) {
  const t = integer ? new THREE.DataTexture(null, TEXW, rows, THREE.RGBAIntegerFormat, THREE.UnsignedIntType) : new THREE.DataTexture(null, TEXW, rows, THREE.RGBAFormat, THREE.FloatType);
  if (integer) t.internalFormat = 'RGBA32UI';
  t.minFilter = t.magFilter = THREE.NearestFilter;
  t.generateMipmaps = false;
  t.needsUpdate = true;
  t.source.dataReady = false;   // allocate only: the contents come in pieces
  renderer.initTexture(t);
  return t;
}
const solidTex = storeTex(Math.ceil((CAP * 2) / TEXW), true), softTex = storeTex(Math.ceil((CAPS * 4) / TEXW), false);
// texture uploads are queued and sent a slice at a time: a big square arriving never stalls one frame
const uploads = [];
function queueUpload(tex, tpp, at, data, n, block) { if (n > 0) { uploads.push({ tex, tpp, at, data, n, done: 0, block }); block.waiting++; } }
function uploadSome(budgetBytes) {
  while (uploads.length && budgetBytes > 0) {
    const u = uploads[0], per = u.tpp * 16, k = Math.max(1, Math.min(u.n - u.done, Math.floor(budgetBytes / per)));
    uploadRange(u.tex, u.tpp, u.at + u.done, u.data.subarray(u.done * u.tpp * 4), k);
    u.done += k; budgetBytes -= k * per;
    if (u.done >= u.n) {
      uploads.shift();
      if (--u.block.waiting === 0 && !u.block.gone) { u.block.ready = true; const l = u.block.lod; u.block.lod = -1; setLod(u.block, l); }
    }
  }
}
// copy n splats of `tpp` texels each to a store, from splat `at`: a partial first row, whole rows, a partial last row
function uploadRange(tex, tpp, at, data, n) {
  if (n <= 0) return;
  const int = tex === solidTex, fmt = int ? gl.RGBA_INTEGER : gl.RGBA, type = int ? gl.UNSIGNED_INT : gl.FLOAT;
  renderer.state.bindTexture(gl.TEXTURE_2D, renderer.properties.get(tex).__webglTexture);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
  let t = at * tpp, left = n * tpp, off = 0;
  while (left > 0) {
    const row = Math.floor(t / TEXW), col = t % TEXW;
    if (col || left < TEXW) {
      const w = Math.min(TEXW - col, left);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, col, row, w, 1, fmt, type, data, off * 4);
      t += w; left -= w; off += w;
    } else {
      const rows = Math.floor(left / TEXW);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, row, TEXW, rows, fmt, type, data, off * 4);
      t += rows * TEXW; left -= rows * TEXW; off += rows * TEXW;
    }
  }
}

const U = {
  solidTex: { value: solidTex }, softTex: { value: softTex }, texW: { value: TEXW }, origin: { value: new THREE.Vector3() }, isSky: { value: 0 }, V: { value: new THREE.Matrix4() }, Pm: { value: new THREE.Matrix4() },
  focal: { value: 1 }, Wpx: { value: 1 }, Hpx: { value: 1 }, tp: { value: 1 }, asp: { value: 1 }, time: { value: 0 }, nearZ: { value: 0.12 },
  fogColor: { value: new THREE.Vector3() }, fogNear: { value: 14 }, fogFar: { value: 66 }, fogMax: { value: 0.92 },
  fat: { value: fat }, base: { value: 0 }, stride: { value: 1 }, grow: { value: 1 }, camXZ: { value: new THREE.Vector2() }, camY: { value: 0 }
};
const POINTS = Q.get('points') !== '0';
const MAXPT = gl.getParameter(gl.ALIASED_POINT_SIZE_RANGE)[1];
const VS = (solid, pts) => /* glsl */ `
precision highp float; precision highp int; precision highp sampler2D; precision highp usampler2D;
${pts ? 'in float idx;' : 'in vec2 corner; in float idx;'}
uniform sampler2D softTex; uniform usampler2D solidTex; uniform int texW; uniform mat4 V, Pm;
uniform float focal, Wpx, Hpx, tp, asp, time, nearZ, fogNear, fogFar, fogMax, fat, camY, base, stride, grow, isSky;
uniform vec2 camXZ; uniform vec3 fogColor, origin;
${pts ? 'out vec3 vk; out vec4 vcol; out float vsz;' : 'out vec2 vd; out vec3 vk; out vec4 vcol;'}
void cull() { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); }
void main() {
  int i = int(idx + 0.5) * int(stride + 0.5) + int(base + 0.5);
  vec3 p, d1, d2, col; float al, kind, ph, sp, rg, ex; bool noFog;
  ${solid ? `
  // a solid splat: 8 numbers in two texels (half-float position from its square's centre, alpha, colour, kind, half-float shape and motion)
  int t = i * 2;
  uvec4 A = texelFetch(solidTex, ivec2(t % texW, t / texW), 0); t++;
  uvec4 B = texelFetch(solidTex, ivec2(t % texW, t / texW), 0);
  vec2 h0 = unpackHalf2x16(A.x), h1 = unpackHalf2x16(A.y);
  p = origin + vec3(h0, h1.x); al = h1.y;
  if (isSky > 0.5) p.xz += camXZ;
  col = vec3(float(A.z & 255u), float((A.z >> 8) & 255u), float((A.z >> 16) & 255u)) / 255.0;
  kind = float((A.z >> 24) & 15u); noFog = ((A.z >> 28) & 1u) == 1u;
  vec2 q0 = unpackHalf2x16(A.w), q1 = unpackHalf2x16(B.x), q2 = unpackHalf2x16(B.y);
  d1 = vec3(q0, q1.x); d2 = vec3(q1.y, q2);
  vec2 m0 = unpackHalf2x16(B.z), m1 = unpackHalf2x16(B.w);
  ph = m0.x; sp = m0.y; rg = m1.x; ex = kind == 14.0 ? p.y + m1.y : m1.y;` : `
  // a soft splat: the 16 floats as ink-studio wrote them, from the small soft store
  int t = i * 4;
  vec4 t0 = texelFetch(softTex, ivec2(t % texW, t / texW), 0), t1 = texelFetch(softTex, ivec2((t + 1) % texW, (t + 1) / texW), 0);
  vec4 t2 = texelFetch(softTex, ivec2((t + 2) % texW, (t + 2) / texW), 0), t3 = texelFetch(softTex, ivec2((t + 3) % texW, (t + 3) / texW), 0);
  p = t0.xyz; al = t0.w;
  float kraw = floor(t2.w + 0.5), flags = floor(kraw / 16.0);
  kind = mod(kraw, 16.0); noFog = mod(floor(flags / 2.0), 2.0) >= 0.5;
  d1 = t1.xyz; d2 = t2.xyz;
  float pk = t1.w;
  col = vec3(mod(pk, 256.0), mod(floor(pk / 256.0), 256.0), floor(pk / 65536.0)) / 255.0;
  ph = t3.x; sp = t3.y; rg = t3.z; ex = t3.w;`}
  float sc = 1.0, add = 0.0, tt = time;
  if (kind == 1.0) al *= 0.62 + 0.38 * sin(tt * sp + ph);
  else if (kind == 2.0 && rg > 0.0) { float pr = fract(tt * sp / rg + ph); p.y -= pr * rg; al *= 1.0 - pr * pr; sc *= 1.0 + pr * ex; }
  else if (kind == 6.0) p.y += sin(tt * sp + ph) * rg;
  else if (kind == 7.0) al *= 0.82 + 0.18 * sin(tt * sp + ph);
  else if (kind == 11.0) { float x0 = p.x; p.x += rg * sin(tt * sp + p.y * 1.3 + p.z * 0.9 + ph); p.y += rg * 0.6 * sin(tt * sp * 1.3 + x0 * 1.1 + ph); }
  else if (kind == 14.0) { float hg = max(0.0, p.y - ex); float g = sin(tt * 0.37 + p.x * 0.05) * 0.5 + 0.8;   // gusts roll through
    p.x += rg * hg * g * sin(tt * sp + ph + p.x * 0.3); p.z += rg * 0.6 * hg * g * sin(tt * sp * 0.73 + ph * 1.7 + p.z * 0.3); }
  vec4 c = V * vec4(p, 1.0);
  if (c.z > -nearZ || al <= 0.0) { cull(); return; }
  float iz = -1.0 / c.z, limx = 1.3 * 0.5 * Wpx / focal, limy = 1.3 * 0.5 * Hpx / focal;
  float tx = clamp(c.x * iz, -limx, limx) / iz, ty = clamp(c.y * iz, -limy, limy) / iz;
  float j00 = focal * iz, j02 = focal * tx * iz * iz, j12 = focal * ty * iz * iz;
  vec3 r0 = vec3(V[0][0], V[1][0], V[2][0]), r1 = vec3(V[0][1], V[1][1], V[2][1]), r2 = vec3(V[0][2], V[1][2], V[2][2]);
  vec3 a = j00 * r0 + j02 * r2, b = j00 * r1 + j12 * r2;
  ${solid ? 'float K = sc * sc * fat * grow;' : 'float K = sc * sc; float sig = sqrt(max(d1.x, max(d2.x, d2.z))); al *= smoothstep(1.5 * sig, 5.0 * sig, -c.z); if (al < 0.01) { cull(); return; }'}
  mat3 Sg = mat3(d1.x, d1.y, d1.z, d1.y, d2.x, d2.y, d1.z, d2.y, d2.z) * K;
  vec3 u = Sg * a, w = Sg * b;
  float A2 = dot(a, u) + 0.15, Bq = dot(b, u), C2 = dot(b, w) + 0.15, det = A2 * C2 - Bq * Bq;
  if (det <= 0.0) { cull(); return; }
  vk = vec3(C2 / det, -Bq / det, A2 / det);
  vec2 e = vec2(min(3.0 * sqrt(A2), 600.0), min(3.0 * sqrt(C2), 600.0));
  vec2 ndc = vec2(tp / asp * c.x / -c.z, tp * c.y / -c.z);
  if (abs(ndc.x) - e.x * 2.0 / Wpx > 1.0 || abs(ndc.y) - e.y * 2.0 / Hpx > 1.0) { cull(); return; }
  float wq = -c.z, zc = Pm[2][2] * c.z + Pm[3][2];
  ${pts ? `float sz = min(2.0 * max(e.x, e.y), ${MAXPT.toFixed(1)});   // past the cap (wider than the screen, right against the eye) the fragment still cuts the true ellipse
  vsz = sz; gl_PointSize = sz;
  gl_Position = vec4(ndc * wq, zc, wq);` : `vd = corner * e;
  gl_Position = vec4((ndc + vd * 2.0 / vec2(Wpx, Hpx)) * wq, zc, wq);`}
  col += add;
  float fd = -c.z * (1.0 - 0.8 * clamp((p.y - camY) / max(-c.z, 1.0), 0.0, 1.0));
  if (!noFog) col = mix(col, fogColor, smoothstep(fogNear, fogFar, fd) * fogMax);
  vcol = vec4(min(col, vec3(1.0)), al);
}`;
const FS_SOLID = /* glsl */ `
precision highp float;
in vec2 vd; in vec3 vk; in vec4 vcol; out vec4 o;
void main() {
  float pw = -0.5 * (vk.x * vd.x * vd.x + vk.z * vd.y * vd.y) - vk.y * vd.x * vd.y;
  if (pw > 0.0 || pw < -4.5) discard;
  if (smoothstep(0.38, 0.62, vcol.a * exp(pw)) < 0.5) discard;   // a hard-edged dab: in or out, no blending
  o = vec4(vcol.rgb, 1.0);
}`;
const FS_SOLID_PT = /* glsl */ `
precision highp float;
in vec3 vk; in vec4 vcol; in float vsz; out vec4 o;
void main() {
  vec2 vd = (gl_PointCoord - 0.5) * vec2(vsz, -vsz);
  float pw = -0.5 * (vk.x * vd.x * vd.x + vk.z * vd.y * vd.y) - vk.y * vd.x * vd.y;
  if (pw > 0.0 || pw < -4.5) discard;
  if (smoothstep(0.38, 0.62, vcol.a * exp(pw)) < 0.5) discard;
  o = vec4(vcol.rgb, 1.0);
}`;
const FS_SOFT = /* glsl */ `
precision highp float;
in vec2 vd; in vec3 vk; in vec4 vcol; out vec4 o;
void main() {
  float pw = -0.5 * (vk.x * vd.x * vd.x + vk.z * vd.y * vd.y) - vk.y * vd.x * vd.y;
  if (pw > 0.0 || pw < -4.5) discard;
  float a = min(0.99, vcol.a * exp(pw));
  if (a < 0.004) discard;
  o = vec4(vcol.rgb * a, a);
}`;
function splatMesh(solid) {
  const geo = new THREE.InstancedBufferGeometry();
  geo.setAttribute('corner', new THREE.Float32BufferAttribute([-1, -1, 1, -1, 1, 1, -1, 1], 2));
  geo.setIndex([0, 1, 2, 0, 2, 3]);
  const attr = new THREE.InstancedBufferAttribute(new Float32Array(CAPS), 1);
  attr.setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('idx', attr);
  geo.instanceCount = 0;
  const mat = new THREE.RawShaderMaterial({
    glslVersion: THREE.GLSL3, uniforms: U, vertexShader: VS(solid, false), fragmentShader: solid ? FS_SOLID : FS_SOFT,
    depthTest: true, depthWrite: solid, transparent: !solid,
    blending: solid ? THREE.NoBlending : THREE.CustomBlending,
    blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor
  });
  const m = new THREE.Mesh(geo, mat);
  m.frustumCulled = false;
  return { mesh: m, geo, attr };
}
const SOFT = splatMesh(false);
SOFT.mesh.renderOrder = 1;
const splatScene = new THREE.Scene();
splatScene.add(SOFT.mesh);
const SOLID = { geo: { instanceCount: 0 } };   // (for the hud: how many solids are being drawn)
const IOTA_N = 600000, iota = new THREE.InstancedBufferAttribute(Float32Array.from({ length: IOTA_N }, (_, i) => i), 1);
const cornerAttr = new THREE.Float32BufferAttribute([-1, -1, 1, -1, 1, 1, -1, 1], 2), quadIndex = new THREE.Uint16BufferAttribute([0, 1, 2, 0, 2, 3], 1);
const solidVS = VS(true, POINTS);
const ptIota = new THREE.BufferAttribute(Float32Array.from({ length: 600000 }, (_, i) => i), 1);
const SOLID_MAT = new THREE.RawShaderMaterial({
  glslVersion: THREE.GLSL3, uniforms: Object.assign({}, U, { base: { value: 0 }, stride: { value: 1 }, grow: { value: 1 }, origin: { value: new THREE.Vector3() }, isSky: { value: 0 } }),
  vertexShader: solidVS, fragmentShader: POINTS ? FS_SOLID_PT : FS_SOLID, depthTest: true, depthWrite: true, blending: THREE.NoBlending
});
function perDraw(r, sc, cam, geo, mat) {
  const d = this.userData.d, u = mat.uniforms;
  u.base.value = d.base; u.stride.value = d.stride; u.grow.value = d.grow; u.origin.value.set(d.ox, d.oy, d.oz); u.isSky.value = d.sky;
  mat.uniformsNeedUpdate = true;
}
function solidDraw(at, n, data, stride = 1, grow = 1, origin = [0, 0, 0], sky = false) {
  const m0 = Math.ceil(n / stride);
  let geo;
  if (POINTS) {
    geo = new THREE.BufferGeometry();
    geo.setAttribute('idx', ptIota);
    geo.setDrawRange(0, m0);
    geo.instanceCount = m0;   // (kept for the hud's count)
  } else {
    geo = new THREE.InstancedBufferGeometry();
    geo.setAttribute('corner', cornerAttr);
    geo.setIndex(quadIndex);
    geo.setAttribute('idx', iota);
    geo.instanceCount = m0;
  }
  const m = POINTS ? new THREE.Points(geo, SOLID_MAT) : new THREE.Mesh(geo, SOLID_MAT);
  m.userData.d = { base: at, stride, grow, ox: origin[0], oy: origin[1], oz: origin[2], sky: sky ? 1 : 0 };
  m.onBeforeRender = perDraw;
  m.matrixAutoUpdate = false;   // (nothing here moves: three need not recompute it every frame)
  if (data) {   // a bounding sphere round its splats (worked out by the worker), so whole squares off screen are skipped
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(data[0], data[1], data[2]), data[3]);
    m.frustumCulled = true;
  } else m.frustumCulled = false;
  splatScene.add(m);
  SOLID.geo.instanceCount += m0;
  return m;
}
function dropDraw(m) {
  if (!m) return;
  splatScene.remove(m);
  SOLID.geo.instanceCount -= m.geometry.instanceCount;
  m.geometry.dispose();
}

// ------------------------------------------------------------------ low-resolution target with depth, and the finishing pass
let rt = null, rtPost = null;
const P = {
  tex: { value: null }, dep: { value: null }, lowRes: { value: new THREE.Vector2(1, 1) }, pal: { value: Array.from({ length: 96 }, () => new THREE.Vector3()) },
  palN: { value: 1 }, dith: { value: 0.035 }, pitch: { value: 0 }, tanHalf: { value: Math.tan(THREE.MathUtils.degToRad(FOVY) / 2) },
  sky: { value: Array.from({ length: 5 }, () => new THREE.Vector3()) }, line: { value: new THREE.Vector3() }, near: { value: 0.1 }, far: { value: 2000 },
  outline: { value: 1 }, ao: { value: 1 }
};
function resize() {
  renderer.setSize(innerWidth, innerHeight);
  const W = Math.ceil(innerWidth / artPx), H = Math.ceil(innerHeight / artPx);
  if (rt) rt.dispose();
  if (rtPost) rtPost.dispose();
  rtPost = new THREE.WebGLRenderTarget(Math.ceil(innerWidth / artPx), Math.ceil(innerHeight / artPx), { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: false });
  rt = new THREE.WebGLRenderTarget(W, H, { type: THREE.HalfFloatType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: true });
  rt.depthTexture = new THREE.DepthTexture(W, H, THREE.UnsignedIntType);
  const th = Math.tan(THREE.MathUtils.degToRad(FOVY) / 2);
  U.Wpx.value = W; U.Hpx.value = H; U.focal.value = H / 2 / th; U.tp.value = 1 / th; U.asp.value = W / H;
  P.lowRes.value.set(W, H); P.tex.value = rt.texture; P.dep.value = rt.depthTexture; BL.tex.value = rtPost.texture;
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
  U.Pm.value.copy(camera.projectionMatrix);
}
const post = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.RawShaderMaterial({
  glslVersion: THREE.GLSL3, uniforms: P, depthTest: false, depthWrite: false,
  vertexShader: `in vec3 position; out vec2 uv; void main(){ uv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
  fragmentShader: /* glsl */ `
precision highp float;
uniform sampler2D tex, dep; uniform vec2 lowRes; uniform vec3 pal[96]; uniform int palN; uniform float dith, pitch, tanHalf, near, far, outline, ao;
uniform vec3 sky[5]; uniform vec3 line;
in vec2 uv; out vec4 o;
const float BAY[16] = float[16](0.,8.,2.,10.,12.,4.,14.,6.,3.,11.,1.,9.,15.,7.,13.,5.);
float lin(ivec2 p) {
  p = clamp(p, ivec2(0), ivec2(lowRes) - 1);
  float d = texelFetch(dep, p, 0).r;
  if (d >= 1.0) return 1e5;
  float z = d * 2.0 - 1.0;
  return 2.0 * near * far / (far + near - z * (far - near));
}
void main() {
  ivec2 px = ivec2(gl_FragCoord.xy);
  vec4 s = texelFetch(tex, px, 0);
  float el = pitch + atan((float(px.y) + 0.5 - lowRes.y * 0.5) / (lowRes.y * 0.5) * tanHalf);
  vec3 bg = el < 0.0 ? mix(sky[1], sky[0], smoothstep(0.0, -0.2, el))
          : el < 0.1 ? mix(sky[1], sky[2], el / 0.1)
          : el < 0.45 ? mix(sky[2], sky[3], (el - 0.1) / 0.35)
          : mix(sky[3], sky[4], smoothstep(0.45, 1.2, el));
  vec3 c = s.rgb + bg * (1.0 - s.a);
  float d0 = lin(px);
  if (d0 < 1e4) {
    // outlines: this pixel is the near side of a sharp step back. Judged against the opposite neighbour, so a smooth
    // slope seen at a grazing angle (where depth grows fast from pixel to pixel) does not count as an edge.
    float step = 0.0;
    for (int k = 0; k < 2; k++) {
      ivec2 o2 = k == 0 ? ivec2(1, 0) : ivec2(0, 1);
      float a = lin(px + o2), b = lin(px - o2);
      step = max(step, max((a - d0) - max(d0 - b, 0.0), (b - d0) - max(d0 - a, 0.0)));
    }
    float edge = smoothstep(0.1, 0.22, step / max(d0, 1.0)) * smoothstep(0.5, 1.0, step) * outline;
    // contact shade: the pixel sits deeper than both sides of a symmetric pair round it (a crease, or something in front)
    float occ = 0.0;
    for (int k = 0; k < 4; k++) {
      ivec2 o2 = k == 0 ? ivec2(2, 0) : k == 1 ? ivec2(0, 2) : k == 2 ? ivec2(1, 1) : ivec2(1, -1);
      float a = lin(px + o2), b = lin(px - o2);
      if (a > 1e4 || b > 1e4) continue;
      float dd = (d0 - 0.5 * (a + b)) / max(d0 * 0.04, 0.12);
      if (dd > 0.3 && dd < 8.0) occ += min(1.0, dd * 0.5);
    }
    c *= 1.0 - 0.4 * min(1.0, occ / 2.0) * ao;
    c = mix(c, line, edge * 0.8);
  }
  c += (BAY[(px.x % 4) + (px.y % 4) * 4] / 16.0 - 0.47) * dith;
  int best = 0; float bd = 1e9;
  for (int k = 0; k < 96; k++) {
    if (k >= palN) break;
    vec3 d = (c - pal[k]) * vec3(0.9, 1.1, 0.8);
    float dd = dot(d, d);
    if (dd < bd) { bd = dd; best = k; }
  }
  o = vec4(pal[best], 1.0);
}`
}));
post.frustumCulled = false;
const postScene = new THREE.Scene(), postCam = new THREE.Camera();
// a plain nearest-neighbour stretch of the finished art pixels onto the screen
const BL = { tex: { value: null } };
const blit = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.RawShaderMaterial({
  glslVersion: THREE.GLSL3, uniforms: BL, depthTest: false, depthWrite: false,
  vertexShader: `in vec3 position; out vec2 uv; void main(){ uv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
  fragmentShader: `precision highp float; uniform sampler2D tex; in vec2 uv; out vec4 o; void main(){ o = texelFetch(tex, ivec2(uv * vec2(textureSize(tex, 0))), 0); }`
}));
blit.frustumCulled = false;
const blitScene = new THREE.Scene();
blitScene.add(blit);
postScene.add(post);
const hexv = h => new THREE.Vector3(((h >> 16) & 255) / 255, ((h >> 8) & 255) / 255, (h & 255) / 255);

// ------------------------------------------------------------------ soft splats: sorted far to near in a worker
const sorter = new Worker(URL.createObjectURL(new Blob([`
const CAP = ${CAPS};
let pos = new Float32Array(CAP * 3), alive = new Uint8Array(CAP), hi = 0, sky = 0;
const keys = new Uint32Array(CAP), z = new Float32Array(CAP), live = new Uint32Array(CAP), counts = new Uint32Array(65536);
onmessage = e => {
  const m = e.data;
  if (m.add) { pos.set(m.add, m.at * 3); alive.fill(1, m.at, m.at + m.add.length / 3); hi = Math.max(hi, m.at + m.add.length / 3); return; }
  if (m.kill) { alive.fill(0, m.kill[0], m.kill[0] + m.kill[1]); return; }
  if (m.sky !== undefined) { sky = m.sky; return; }
  if (m.reset) { alive.fill(0); hi = 0; sky = 0; return; }
  const v = m.view, ox = m.cam[0], oz = m.cam[1];
  let N = 0, mn = Infinity, mx = -Infinity;
  for (let i = 0; i < hi; i++) {
    if (!alive[i]) continue;
    const q = i * 3, x = pos[q] + (i < sky ? ox : 0), zz = pos[q + 2] + (i < sky ? oz : 0);
    const d = v[0] * x + v[1] * pos[q + 1] + v[2] * zz + v[3];
    live[N] = i; z[N] = d; N++;
    if (d < mn) mn = d;
    if (d > mx) mx = d;
  }
  const out = new Float32Array(N), sc = 65535 / Math.max(1e-6, mx - mn);
  counts.fill(0);
  for (let k = 0; k < N; k++) { const b = ((z[k] - mn) * sc) | 0; keys[k] = b; counts[b]++; }
  for (let b = 1; b < 65536; b++) counts[b] += counts[b - 1];
  for (let k = N - 1; k >= 0; k--) out[--counts[keys[k]]] = live[k];
  postMessage({ order: out, n: N }, [out.buffer]);
};`], { type: 'text/javascript' })));
let sorting = false, lastSortView = null, softDirty = false;
sorter.onmessage = e => {
  sorting = false;
  SOFT.attr.array.set(e.data.order);
  SOFT.attr.clearUpdateRanges();
  SOFT.attr.addUpdateRange(0, e.data.n);
  SOFT.attr.needsUpdate = true;
  SOFT.geo.instanceCount = e.data.n;
};
function requestSort() {
  if (sorting) return;
  const m = camera.matrixWorldInverse.elements, v = [m[2], m[6], m[10], m[14]];
  if (!softDirty && lastSortView && Math.abs(v[0] - lastSortView[0]) + Math.abs(v[1] - lastSortView[1]) + Math.abs(v[2] - lastSortView[2]) < 0.01 && Math.abs(v[3] - lastSortView[3]) < 0.15) return;
  lastSortView = v; softDirty = false; sorting = true;
  sorter.postMessage({ view: v, cam: [camera.position.x, camera.position.z] });
}

// ------------------------------------------------------------------ room in the store, and the list of solid splats to draw
let freeA = [[0, CAP]], freeB = [[0, CAPS]], count = 0;
function alloc(free, n) {
  if (n <= 0) return 0;
  for (let k = 0; k < free.length; k++) { const f = free[k]; if (f[1] >= n) { const at = f[0]; f[0] += n; f[1] -= n; if (!f[1]) free.splice(k, 1); return at; } }
  return -1;
}
function release(free, at, n) {
  if (n <= 0) return;
  free.push([at, n]);
  free.sort((a, b) => a[0] - b[0]);
  for (let k = free.length - 2; k >= 0; k--) if (free[k][0] + free[k][1] === free[k + 1][0]) { free[k][1] += free[k + 1][1]; free.splice(k + 1, 1); }
}
// a placed square: its solids (drawn near and far) and its soft splats (sorted with everyone's)
let place = function place(pk, noCull, sky) {
  const at = alloc(freeA, pk.nSolid);
  if (at < 0) return null;
  const st = alloc(freeB, pk.nSoft);
  if (st < 0) { release(freeA, at, pk.nSolid); return null; }
  if (pk.nSoft) {
    uploadRange(softTex, 4, st, pk.soft, pk.nSoft);
    const xyz = new Float32Array(pk.nSoft * 3);
    for (let i = 0; i < pk.nSoft; i++) { xyz[i * 3] = pk.soft[i * 16]; xyz[i * 3 + 1] = pk.soft[i * 16 + 1]; xyz[i * 3 + 2] = pk.soft[i * 16 + 2]; }
    sorter.postMessage({ add: xyz, at: st }, [xyz.buffer]);
    softDirty = true;
  }
  count += pk.nSolid + pk.nSoft;
  const draws = [], far = [], n = pk.nSolid;
  for (let k = 0; k < n; k += IOTA_N) draws.push(solidDraw(at + k, Math.min(IOTA_N, n - k), noCull ? null : pk.sphere, 1, 1, pk.origin, sky));
  if (!noCull) for (let k = 0; k < n; k += IOTA_N * 3) { const d = solidDraw(at + k, Math.min(IOTA_N * 3, n - k), pk.sphere, 3, 2.6, pk.origin, sky); d.visible = false; far.push(d); }
  for (const d of draws) d.visible = false;
  const block = { at, nSolid: n, st, nSoft: pk.nSoft, draws, far, lod: 0, waiting: 0, ready: false };
  queueUpload(solidTex, 2, at, pk.solid, n, block);
  if (!block.waiting) { block.ready = true; block.lod = -1; setLod(block, 0); }
  return block;
}
let unplace = function unplace(b) {
  if (!b) return;
  b.gone = true;
  for (let k = uploads.length - 1; k >= 0; k--) if (uploads[k].block === b) uploads.splice(k, 1);
  if (b.nSoft) { sorter.postMessage({ kill: [b.st, b.nSoft] }); softDirty = true; }
  release(freeA, b.at, b.nSolid);
  release(freeB, b.st, b.nSoft);
  count -= b.nSolid + b.nSoft;
  for (const m of b.draws) dropDraw(m);
  for (const m of b.far) dropDraw(m);
}
function setLod(b, lod) {
  if (!b || b.lod === lod) return;
  b.lod = lod;
  if (!b.ready) return;   // shown when its upload finishes
  for (const m of b.draws) m.visible = lod === 0;
  for (const m of b.far) m.visible = lod === 1;
}
// ------------------------------------------------------------------ uploading squares a few at a time, so no frame does all of it
const UPLOAD_MB = +(Q.get('upmb') || 1.5);
const pending = new Set();   // squares baked but not yet on the graphics card
function placeSome(budgetMs) {
  const t0 = performance.now(), list = [...pending].sort((a, b) => (a.dist || 0) - (b.dist || 0));
  for (const c of list) {
    if (performance.now() - t0 > budgetMs) break;
    const b = place(c.data, false, false);
    if (!b) break;
    c.block = b;
    c.data = null;   // the graphics card has it now
    setLod(b, c.lodWant || 0);
    pending.delete(c);
  }
}

// ------------------------------------------------------------------ the endless wood: squares baked in workers, nearest first
let cells = new Map(), queue = [], gen = 0, pool = [], idle = [], skyBlock = null, tStart = 0, firstFull = 0, warm = 0;
const keyOf = (x, z) => x + ',' + z;
const camCell = () => [Math.floor(camera.position.x / CELL), Math.floor(camera.position.z / CELL)];
const ringOf = c => { const [x, z] = camCell(); return Math.max(Math.abs(c.cx - x), Math.abs(c.cz - z)); };
function show(c) {
  const r = ringOf(c);
  c.dist = r;
  c.lodWant = r <= 1 ? 0 : 1;
  setLod(c.block, c.lodWant);
}
function evict(k) { const c = cells.get(k); if (c) { pending.delete(c); unplace(c.block); cells.delete(k); } }
function dispatch() {
  while (idle.length && queue.length) {
    const job = queue.shift(), c = cells.get(job.key);
    if (!c || c.state !== 'queued') continue;
    c.state = 'baking';
    idle.pop().postMessage({ job: 'cell', seed, cx: job.cx, cz: job.cz, key: job.key, gen });
  }
}
let lastCam = '';
function manageCells() {
  if (!skyBlock || warm < pool.length) return;
  const [ccx, ccz] = camCell(), here = ccx + ',' + ccz;
  if (here === lastCam && !queue.length) return;
  lastCam = here;
  for (const [k, c] of cells) if (Math.max(Math.abs(c.cx - ccx), Math.abs(c.cz - ccz)) > RADIUS + 1) evict(k);
  for (const c of cells.values()) if (c.state === 'ready') show(c);   // detail follows the eye
  queue = queue.filter(j => cells.has(j.key));
  for (let dz = -RADIUS; dz <= RADIUS; dz++) for (let dx = -RADIUS; dx <= RADIUS; dx++) {
    const cx = ccx + dx, cz = ccz + dz, k = keyOf(cx, cz);
    if (!cells.has(k)) { cells.set(k, { cx, cz, state: 'queued', block: null, lod: -1 }); queue.push({ cx, cz, key: k }); }
  }
  const px = camera.position.x / CELL - 0.5, pz = camera.position.z / CELL - 0.5;
  queue.sort((a, b) => Math.hypot(a.cx - px, a.cz - pz) - Math.hypot(b.cx - px, b.cz - pz));
  dispatch();
}
function onWorker(w, e) {
  const tm = performance.now();
  try { return onWorker0(w, e); } finally { msgT += performance.now() - tm; }
}
function onWorker0(w, e) {
  const m = e.data;
  if (m.type === 'sky') {
    P.palN.value = Math.max(P.palN.value, m.pal.length);
    m.pal.forEach((h, i) => P.pal.value[i].copy(hexv(h)));
    U.fogColor.value.copy(hexv(m.pal[3]));
    [3, 37, 34, 35, 36].forEach((pi, i) => P.sky.value[i].copy(hexv(m.pal[pi])));
    P.line.value.copy(hexv(m.pal[0]));
    skyBlock = place(m.pack, true, true);
    w.postMessage({ job: 'warm', seed });
    return;
  }
  if (m.type === 'warm') { warm++; lastCam = ''; }
  else if (m.type === 'cell') {
    const c = cells.get(m.key);
    if (m.gen === gen && c && c.state === 'baking') {
      c.data = m.pack;
      c.trees = m.trees;
      pending.add(c);
      c.state = 'ready';
      if (bench.on) bench.streamed++;
      show(c);
    }
  }
  idle.push(w);
  dispatch();
}
function startWorld(s) {
  gen++;
  for (const k of [...cells.keys()]) evict(k);
  if (skyBlock) { unplace(skyBlock); skyBlock = null; }
  cells.clear(); queue = []; freeA = [[0, CAP]]; freeB = [[0, CAPS]]; count = 0; firstFull = 0; lastCam = ''; warm = 0; tStart = performance.now();
  sorter.postMessage({ reset: true });
  seed = s >>> 0;
  history.replaceState(null, '', '?seed=' + seed);
  if (!pool.length) {
    const n = Math.max(2, Math.min(6, (navigator.hardwareConcurrency || 4) - 3));
    for (let k = 0; k < n; k++) { const w = new Worker('builder.js'); w.onmessage = e => onWorker(w, e); pool.push(w); }
  }
  startIsles();
  idle = [];
  pool[0].postMessage({ job: 'sky', seed });
  for (let k = 1; k < pool.length; k++) pool[k].postMessage({ job: 'warm', seed });
  placeEye();
}


// ------------------------------------------------------------------ the islands overhead: the floating-city world, baked by its own workers, lifted into the sky
const ISLE_ALT = +(Q.get('alt') || 55), ISLE_R = 1;
let ISLE_CELL = 70, isles = new Map(), isleQueue = [], islePool = [], isleIdle = [], islePal = false, lastIsleCam = '';
const isleCell = () => [Math.floor(camera.position.x / ISLE_CELL), Math.floor(camera.position.z / ISLE_CELL)];
function showIsle(c) {
  const [x, z] = isleCell(), r = Math.max(Math.abs(c.cx - x), Math.abs(c.cz - z));
  c.dist = r * 1.8 + 0.5;   // the wood near the eye goes first
  c.lodWant = r <= 0 ? 0 : 1;
  setLod(c.block, c.lodWant);
}
function evictIsle(k) { const c = isles.get(k); if (c) { pending.delete(c); unplace(c.block); isles.delete(k); } }
function dispatchIsles() {
  while (isleIdle.length && isleQueue.length) {
    const job = isleQueue.shift(), c = isles.get(job.key);
    if (!c || c.state !== 'queued') continue;
    c.state = 'baking';
    isleIdle.pop().postMessage({ job: 'cell', seed, cx: job.cx, cz: job.cz, key: job.key, gen });
  }
}
function manageIsles() {
  if (Q.has('noisles') || !islePal || !firstFull) return;   // the wood comes first
  const [ccx, ccz] = isleCell(), here = ccx + ',' + ccz;
  if (here === lastIsleCam && !isleQueue.length) return;
  lastIsleCam = here;
  for (const [k, c] of isles) if (Math.max(Math.abs(c.cx - ccx), Math.abs(c.cz - ccz)) > ISLE_R + 1) evictIsle(k);
  for (const c of isles.values()) if (c.state === 'ready') showIsle(c);
  isleQueue = isleQueue.filter(j => isles.has(j.key));
  for (let dz = -ISLE_R; dz <= ISLE_R; dz++) for (let dx = -ISLE_R; dx <= ISLE_R; dx++) {
    const cx = ccx + dx, cz = ccz + dz, k = keyOf(cx, cz);
    if (!isles.has(k)) { isles.set(k, { cx, cz, state: 'queued', block: null, lod: -1 }); isleQueue.push({ cx, cz, key: k }); }
  }
  const px = camera.position.x / ISLE_CELL - 0.5, pz = camera.position.z / ISLE_CELL - 0.5;
  isleQueue.sort((a, b) => Math.hypot(a.cx - px, a.cz - pz) - Math.hypot(b.cx - px, b.cz - pz));
  dispatchIsles();
}
function onIsleWorker(w, e) {
  const tm = performance.now();
  try { return onIsleWorker0(w, e); } finally { msgT += performance.now() - tm; }
}
function onIsleWorker0(w, e) {
  const m = e.data;
  if (m.type === 'sky') {
    // only its palette is wanted: the islands' colours join the wood's
    ISLE_CELL = m.cell;
    m.pal.forEach((h, i) => P.pal.value[48 + i].copy(hexv(h)));
    P.palN.value = 48 + m.pal.length;
    islePal = true;
  } else if (m.type === 'cell') {
    const c = isles.get(m.key);
    if (m.gen === gen && c && c.state === 'baking') {
      c.data = m.pack;
      c.state = 'ready';
      showIsle(c);
      pending.add(c);
    }
  }
  isleIdle.push(w);
  dispatchIsles();
}
function startIsles() {
  for (const k of [...isles.keys()]) evictIsle(k);
  isles.clear(); isleQueue = []; lastIsleCam = '';
  if (!islePool.length) {
    const n = (navigator.hardwareConcurrency || 4) >= 12 ? 2 : 1;
    for (let k = 0; k < n; k++) { const w = new Worker('isles_builder.js'); w.onmessage = e => onIsleWorker(w, e); islePool.push(w); }
  }
  isleIdle = islePool.slice(1);
  islePal = false;
  islePool[0].postMessage({ job: 'sky', seed });
}

// ------------------------------------------------------------------ walking (and flying)
let yaw = +(Q.get('yaw') || 0.9), pitch = Q.has('pitch') ? +Q.get('pitch') : -0.05, fly = Q.has('fly'), vy = 0, grounded = false;
const EYE = 1.65;
function placeEye() {
  camera.position.set(+(Q.get('x') || 0), 0, +(Q.get('z') || 0));
  camera.position.y = groundH(seed, camera.position.x, camera.position.z) + (Q.has('y') ? +Q.get('y') : EYE);
}
function bumpTrees() {
  const [ccx, ccz] = camCell();
  for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
    const c = cells.get(keyOf(ccx + dx, ccz + dz));
    if (!c || !c.trees) continue;
    for (const [x, z, r] of c.trees) {
      const ddx = camera.position.x - x, ddz = camera.position.z - z, d = Math.hypot(ddx, ddz), m = r + 0.35;
      if (d < m && d > 1e-4) { camera.position.x = x + (ddx / d) * m; camera.position.z = z + (ddz / d) * m; }
    }
  }
}

const keys = {};
addEventListener('keydown', e => {
  keys[e.code] = true;
  if (e.code === 'BracketLeft' || e.code === 'BracketRight') { artPx = Math.max(1, Math.min(8, artPx + (e.code === 'BracketRight' ? 1 : -1))); resize(); }
  if (e.code === 'Minus' || e.code === 'Equal') { fat = Math.max(0.5, Math.min(4, fat + (e.code === 'Equal' ? 0.2 : -0.2))); U.fat.value = fat; }
  if (e.code === 'KeyR') { history.replaceState(null, '', '?'); startWorld((Math.random() * 1e9) | 0); }
  if (e.code === 'KeyF') { fly = !fly; vy = 0; }
  if (e.code === 'KeyO') P.outline.value = 1 - P.outline.value;
  if (e.code === 'Space' && !fly && grounded) { vy = 6.2; grounded = false; }
});
addEventListener('keyup', e => (keys[e.code] = false));
const startEl = document.getElementById('start'), canvas = renderer.domElement, isTouch = matchMedia('(pointer: coarse)').matches;
startEl.addEventListener('click', () => { startEl.style.display = 'none'; if (!isTouch) canvas.requestPointerLock(); });
canvas.addEventListener('click', () => { if (!isTouch && document.pointerLockElement !== canvas) canvas.requestPointerLock(); });
addEventListener('mousemove', e => {
  if (document.pointerLockElement !== canvas) return;
  yaw -= e.movementX * 0.0022; pitch = Math.max(-1.5, Math.min(1.5, pitch - e.movementY * 0.0022));
});
const sticks = { L: null, R: null };
if (isTouch) {
  for (const id of ['L', 'R']) {
    const el = document.getElementById('stick' + id); el.style.display = 'block';
    el.addEventListener('touchstart', e => { const t = e.changedTouches[0]; sticks[id] = { id: t.identifier, x0: t.clientX, y0: t.clientY, dx: 0, dy: 0 }; e.preventDefault(); }, { passive: false });
    el.addEventListener('touchmove', e => { for (const t of e.changedTouches) if (sticks[id] && t.identifier === sticks[id].id) { sticks[id].dx = (t.clientX - sticks[id].x0) / 50; sticks[id].dy = (t.clientY - sticks[id].y0) / 50; } e.preventDefault(); }, { passive: false });
    el.addEventListener('touchend', () => (sticks[id] = null));
  }
  document.getElementById('help').textContent = 'left stick walk · right stick look';
}


// ------------------------------------------------------------------ benchmark: ?bench=walk|fly drives the eye along a fixed path and measures
const BENCH = Q.get('bench'), BENCH_SECS = +(Q.get('secs') || 12), BSPEED = Q.has('bspeed') ? +Q.get('bspeed') : 1;
const bench = { on: false, t0: 0, frames: [], gpu: [], work: 0, workFrames: [], streamed: 0, done: false, maxSplats: 0, js: [], up: [], msg: 0, msgMax: 0, longs: [] };
let upT = 0, msgT = 0;
if (BENCH && window.PerformanceObserver) try { new PerformanceObserver(l => { for (const e of l.getEntries()) if (bench.on && !bench.done) bench.longs.push(Math.round(e.duration)); }).observe({ type: 'longtask', buffered: false }); } catch (e) {}
let workT = 0;   // main-thread time spent placing and removing squares this frame
const timed = f => function (...a) { const t = performance.now(); try { return f.apply(this, a); } finally { workT += performance.now() - t; } };
const tq = (() => {
  const ext = gl.getExtension('EXT_disjoint_timer_query_webgl2');
  if (!ext) return null;
  const pending = [];
  return {
    begin() { const q = gl.createQuery(); gl.beginQuery(ext.TIME_ELAPSED_EXT, q); return q; },
    end(q) { gl.endQuery(ext.TIME_ELAPSED_EXT); pending.push(q); },
    poll(sink) {
      while (pending.length && gl.getQueryParameter(pending[0], gl.QUERY_RESULT_AVAILABLE)) {
        const q = pending.shift();
        if (!gl.getParameter(ext.GPU_DISJOINT_EXT)) sink(gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6);
        gl.deleteQuery(q);
      }
    }
  };
})();
function benchDrive(dt, now) {
  if (!BENCH || bench.done) return false;
  if (!bench.on) {
    if (!firstFull || now - firstFull < 1500 || (islePool.length && [...isles.values()].some(c => c.state !== 'ready'))) return true;
    bench.on = true; bench.t0 = now;
  }
  const bt = (now - bench.t0) / 1000;
  if (BENCH === 'fly') {
    fly = true;
    yaw = 0.9 + 0.18 * bt; pitch = -0.08;
    camera.position.x += -Math.sin(yaw) * 26 * dt * BSPEED; camera.position.z += -Math.cos(yaw) * 26 * dt * BSPEED;
    camera.position.y = groundH(seed, camera.position.x, camera.position.z) + 58;
  } else {
    fly = false;
    yaw = 0.9 + 0.22 * Math.sin(bt * 0.5); pitch = 0.04 * Math.sin(bt * 1.3);
    camera.position.x += -Math.sin(yaw) * 9 * dt * BSPEED; camera.position.z += -Math.cos(yaw) * 9 * dt * BSPEED;
    camera.position.y = groundH(seed, camera.position.x, camera.position.z) + EYE;
  }
  if (bt >= BENCH_SECS) {
    bench.done = true;
    const f = bench.frames.slice().sort((a, b) => a - b), g = bench.gpu.slice().sort((a, b) => a - b), w = bench.workFrames.slice().sort((a, b) => a - b);
    const avg = a => a.reduce((s, x) => s + x, 0) / Math.max(1, a.length), pct = (a, p) => a[Math.min(a.length - 1, Math.floor(a.length * p))] || 0;
    window.__bench = {
      mode: BENCH, secs: BENCH_SECS, frames: f.length, fps: +(f.length / BENCH_SECS).toFixed(1),
      frameMs: { avg: +avg(f).toFixed(2), p50: +pct(f, 0.5).toFixed(2), p95: +pct(f, 0.95).toFixed(2), max: +(f[f.length - 1] || 0).toFixed(1) },
      gpuMs: g.length ? { avg: +avg(g).toFixed(2), p95: +pct(g, 0.95).toFixed(2) } : 'n/a',
      mainWorkMs: { total: +bench.work.toFixed(0), p99frame: +pct(w, 0.99).toFixed(1), max: +(w[w.length - 1] || 0).toFixed(1) },
      jsMs: (() => { const j = bench.js.slice().sort((a, b) => a - b); return { p50: +pct(j, 0.5).toFixed(2), p99: +pct(j, 0.99).toFixed(1), max: +(j[j.length - 1] || 0).toFixed(1) }; })(),
      uploadMs: (() => { const j = bench.up.slice().sort((a, b) => a - b); return { p99: +pct(j, 0.99).toFixed(1), max: +(j[j.length - 1] || 0).toFixed(1) }; })(),
      msgMs: { total: +msgT.toFixed(0) }, longTasks: bench.longs.length ? bench.longs.slice(0, 12) : [],
      hitches25: f.filter(x => x > 25).length, splatsMax: bench.maxSplats, squaresStreamed: bench.streamed,
      readyS: +((firstFull - tStart) / 1000).toFixed(2)
    };
    document.title = 'BENCH DONE';
  }
  return true;
}

// ------------------------------------------------------------------ loop
const hud = document.getElementById('hud');
let last = performance.now(), fpsS = 60, t = 0, lastHud = 0;
const fwd = new THREE.Vector3();
function frame(now) {
  const fStart = performance.now();
  workT = 0;
  const dt = Math.min(0.05, (now - last) / 1000); last = now; t += dt;
  const driven = benchDrive(dt, now);
  fpsS += (1 / Math.max(dt, 1e-3) - fpsS) * 0.05;
  if (!driven && sticks.R) { yaw -= sticks.R.dx * dt * 1.8; pitch = Math.max(-1.5, Math.min(1.5, pitch - sticks.R.dy * dt * 1.4)); }
  camera.rotation.set(pitch, yaw, 0);
  let mf = driven ? 0 : (keys.KeyW ? 1 : 0) - (keys.KeyS ? 1 : 0), mr = driven ? 0 : (keys.KeyD ? 1 : 0) - (keys.KeyA ? 1 : 0);
  if (sticks.L) { mf -= Math.max(-1, Math.min(1, sticks.L.dy)); mr += Math.max(-1, Math.min(1, sticks.L.dx)); }
  const fast = keys.ShiftLeft || keys.ShiftRight;
  if (fly) {
    camera.getWorldDirection(fwd);
    const sp = (fast ? 40 : 10) * dt;
    camera.position.addScaledVector(fwd, mf * sp);
    camera.position.x += Math.cos(yaw) * mr * sp; camera.position.z -= Math.sin(yaw) * mr * sp;
    camera.position.y += ((keys.Space ? 1 : 0) - (keys.KeyC ? 1 : 0)) * sp;
    camera.position.y = Math.max(camera.position.y, groundH(seed, camera.position.x, camera.position.z) + 0.6);
  } else {
    const sp = (fast ? 8.5 : 4.2) * dt, fx = -Math.sin(yaw), fz = -Math.cos(yaw);
    camera.position.x += (fx * mf + Math.cos(yaw) * mr) * sp;
    camera.position.z += (fz * mf - Math.sin(yaw) * mr) * sp;
    bumpTrees();
    if (!driven) vy -= 18 * dt;
    camera.position.y += vy * dt;
    const floor = groundH(seed, camera.position.x, camera.position.z) + EYE;
    if (camera.position.y <= floor) { camera.position.y = floor; vy = 0; grounded = true; }
  }
  camera.updateMatrixWorld();
  manageCells();
  requestSort();
  U.V.value.copy(camera.matrixWorldInverse);
  U.time.value = t;
  U.camXZ.value.set(camera.position.x, camera.position.z);
  U.camY.value = camera.position.y;
  { // the haze is for the wood: above the canopy the air clears and you can see across the islands
    const up = Math.min(1, Math.max(0, (camera.position.y - groundH(seed, camera.position.x, camera.position.z) - 15) / 35));
    U.fogNear.value = 14 + up * 50; U.fogFar.value = 66 + up * 110; U.fogMax.value = 0.92 - up * 0.2;
  }
  manageIsles();
  placeSome(firstFull ? 3 : 40);
  { const tu = performance.now(); uploadSome(firstFull ? UPLOAD_MB * 1048576 : 64 * 1048576); upT = performance.now() - tu; }
  P.pitch.value = pitch;

  const q = tq && bench.on && !bench.done ? tq.begin() : null;
  renderer.setRenderTarget(rt);
  renderer.setClearColor(0x000000, 0);
  renderer.clear(true, true, false);
  renderer.render(splatScene, camera);
  renderer.setRenderTarget(rtPost);
  renderer.render(postScene, postCam);
  renderer.setRenderTarget(null);
  renderer.render(blitScene, postCam);
  if (q) tq.end(q);
  if (tq) tq.poll(ms => bench.gpu.push(ms));

  let ready = 0, baking = 0;
  for (const c of cells.values()) c.state === 'ready' && c.block && c.block.ready ? ready++ : baking++;
  if (!firstFull && skyBlock && warm >= pool.length && !baking && ready) { firstFull = performance.now(); document.title = 'READY ' + ((firstFull - tStart) / 1000).toFixed(1) + 's'; }
  const [ccx, ccz] = camCell();
  if (now - lastHud > 250 && !Q.has('nohud')) {   // the text only changes a few times a second: don't make the page lay it out every frame
    lastHud = now;
    hud.textContent = `${fpsS.toFixed(0)} fps   ${(count / 1e6).toFixed(2)}M splats (store ${Math.round(100 * (1 - freeA.reduce((s, f) => s + f[1], 0) / CAP))}%, ${(SOFT.geo.instanceCount / 1e3).toFixed(0)}k sorted)${baking ? '   growing ' + baking : ''}   isles ${[...isles.values()].filter(c => c.block).length}/9\n${fly ? 'flying' : 'walking'}   seed ${seed}   square ${ccx},${ccz}`;
  }
  if (bench.on && !bench.done) { bench.js.push(performance.now() - fStart); bench.up.push(upT); bench.frames.push(dt * 1000); bench.work += workT; bench.workFrames.push(workT); bench.maxSplats = Math.max(bench.maxSplats, count); }
  requestAnimationFrame(frame);
}
place = timed(place); unplace = timed(unplace);
// the graphics card can be taken away (sleep, a driver reset, switching cards): start again cleanly
renderer.domElement.addEventListener('webglcontextlost', e => { e.preventDefault(); hud.textContent = 'graphics reset, reloading...'; setTimeout(() => location.reload(), 600); });
addEventListener('resize', resize);
resize();
startWorld(seed);
if (Q.has('shot')) startEl.style.display = 'none';
requestAnimationFrame(frame);
