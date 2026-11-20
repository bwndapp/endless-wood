// Splat Archipelago: ink-studio worlds drawn on the GPU the way Inkwell draws them, and flown through with WASD.
import * as THREE from 'three';

THREE.ColorManagement.enabled = false;
const Q = new URLSearchParams(location.search);
const TEXW = 4096;                       // texels per row; a splat is 4 RGBA32F texels (its 16 floats)
const CAP = 2400000;                     // splats the world may hold
const TEXH = Math.ceil((CAP * 4) / TEXW);
let seed = +(Q.get('seed') || 0) || ((Math.random() * 1e9) | 0);
let artPx = +(Q.get('px') || 4);
let fat = +(Q.get('fat') || 1.8);
const FOVY = 58;

// ------------------------------------------------------------------ renderer
const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance', preserveDrawingBuffer: Q.has('shot') });
renderer.setPixelRatio(1);
renderer.setSize(innerWidth, innerHeight);
renderer.autoClear = false;
document.body.prepend(renderer.domElement);
const gl = renderer.getContext();

const camera = new THREE.PerspectiveCamera(FOVY, innerWidth / innerHeight, 0.1, 3000);
camera.rotation.order = 'YXZ';
let yaw = +(Q.get('yaw') || 0.617), pitch = Q.has('pitch') ? +Q.get('pitch') : -0.16;
camera.position.set(8.6 + +(Q.get('x') || 0), +(Q.get('y') || 4.1), 11.8 + +(Q.get('z') || 0));

// all splat data, on the CPU and in a float texture
const cpu = new Float32Array(TEXW * TEXH * 4);
const dataTex = new THREE.DataTexture(cpu, TEXW, TEXH, THREE.RGBAFormat, THREE.FloatType);
dataTex.minFilter = dataTex.magFilter = THREE.NearestFilter;
dataTex.generateMipmaps = false;
dataTex.needsUpdate = true;
renderer.initTexture(dataTex);
let count = 0;

function upload(s0, n) {
  const r0 = Math.floor((s0 * 4) / TEXW), r1 = Math.floor(((s0 + n) * 4 - 1) / TEXW);
  const props = renderer.properties.get(dataTex);
  renderer.state.bindTexture(gl.TEXTURE_2D, props.__webglTexture);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
  gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, r0, TEXW, r1 - r0 + 1, gl.RGBA, gl.FLOAT, cpu.subarray(r0 * TEXW * 4, (r1 + 1) * TEXW * 4));
}

// one quad per splat, drawn in the order the sorter gives
const geo = new THREE.InstancedBufferGeometry();
geo.setAttribute('corner', new THREE.Float32BufferAttribute([-1, -1, 1, -1, 1, 1, -1, 1], 2));
geo.setIndex([0, 1, 2, 0, 2, 3]);
const idxAttr = new THREE.InstancedBufferAttribute(new Float32Array(CAP), 1);
idxAttr.setUsage(THREE.DynamicDrawUsage);
geo.setAttribute('idx', idxAttr);
geo.instanceCount = 0;

const U = {
  dataTex: { value: dataTex }, texW: { value: TEXW }, V: { value: new THREE.Matrix4() },
  focal: { value: 1 }, Wpx: { value: 1 }, Hpx: { value: 1 }, tp: { value: 1 }, asp: { value: 1 },
  time: { value: 0 }, nearZ: { value: 0.15 }, fat: { value: 1.8 }, skyCount: { value: 0 }, camXZ: { value: new THREE.Vector2() },
  fogColor: { value: new THREE.Vector3() }, fogNear: { value: 60 }, fogFar: { value: 165 }, fogMax: { value: 0.95 }
};
const splatMat = new THREE.RawShaderMaterial({
  glslVersion: THREE.GLSL3,
  uniforms: U,
  transparent: true,
  depthTest: false,
  depthWrite: false,
  blending: THREE.CustomBlending,
  blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
  blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
  vertexShader: /* glsl */ `
precision highp float; precision highp int; precision highp sampler2D;
in vec2 corner; in float idx;
uniform sampler2D dataTex; uniform int texW; uniform mat4 V;
uniform float focal, Wpx, Hpx, tp, asp, time, nearZ, fogNear, fogFar, fogMax, fat, skyCount; uniform vec2 camXZ; uniform vec3 fogColor;
out vec2 vd; out vec3 vk; out vec4 vcol; out float vsolid;
vec4 fetch(int i, int k) { int t = i * 4 + k; return texelFetch(dataTex, ivec2(t % texW, t / texW), 0); }
void cull() { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); }
void main() {
  int i = int(idx + 0.5);
  vec4 t0 = fetch(i, 0), t1 = fetch(i, 1), t2 = fetch(i, 2), t3 = fetch(i, 3);
  vec3 p = t0.xyz; float al = t0.w, sc = 1.0, add = 0.0;
  if (float(i) < skyCount) p.xz += camXZ;
  float kraw = floor(t2.w + 0.5), kind = mod(kraw, 16.0), flags = floor(kraw / 16.0);
  float ph = t3.x, sp = t3.y, rg = t3.z, ex = t3.w, t = time;
  if (kind == 1.0) al *= 0.62 + 0.38 * sin(t * sp + ph);
  else if (kind == 2.0 && rg > 0.0) { float pr = fract(t * sp / rg + ph); p.y -= pr * rg; al *= 1.0 - pr * pr; sc *= 1.0 + pr * ex; }
  else if (kind == 3.0 && rg > 0.0) { float pr = fract(t * sp / rg + ph); p.y += pr * rg; p.x += sin(pr * 7.0 + ph * 50.0) * 0.25 * pr; al *= (1.0 - pr) * smoothstep(0.0, 0.1, pr); sc *= 0.6 + pr * ex; }
  else if (kind == 4.0) add = 0.3 * smoothstep(0.75, 1.0, sin(t * sp + ph));
  else if (kind == 5.0) { float a = t * sp, c = cos(a), s = sin(a); p.xz = vec2(c * p.x + s * p.z, -s * p.x + c * p.z); }
  else if (kind == 6.0) p.y += sin(t * sp + ph) * rg;
  else if (kind == 7.0) al *= 0.82 + 0.18 * sin(t * sp + ph);
  else if (kind == 11.0) { float x0 = p.x; p.x += rg * sin(t * sp + p.y * 1.3 + p.z * 0.9 + ph); p.y += rg * 0.6 * sin(t * sp * 1.3 + x0 * 1.1 + ph); }
  else if (kind == 14.0) { float hg = max(0.0, p.y - ex); p.x += rg * hg * sin(t * sp + ph); p.z += rg * 0.6 * hg * sin(t * sp * 0.73 + ph * 1.7); }
  else if (kind == 15.0 && rg > 0.0) { float pr = fract(t * sp / rg + ph); p.y -= pr * rg; p.x += sin(pr * 11.0 + ph * 40.0) * ex; p.z += cos(pr * 7.0 + ph * 23.0) * ex * 0.6; al *= smoothstep(0.0, 0.05, pr) * (1.0 - smoothstep(0.92, 1.0, pr)); }
  vec4 c = V * vec4(p, 1.0);
  if (c.z > -nearZ || al <= 0.0) { cull(); return; }
  float iz = -1.0 / c.z, limx = 1.3 * 0.5 * Wpx / focal, limy = 1.3 * 0.5 * Hpx / focal;
  float tx = clamp(c.x * iz, -limx, limx) / iz, ty = clamp(c.y * iz, -limy, limy) / iz;
  float j00 = focal * iz, j02 = focal * tx * iz * iz, j12 = focal * ty * iz * iz;
  vec3 r0 = vec3(V[0][0], V[1][0], V[2][0]), r1 = vec3(V[0][1], V[1][1], V[2][1]), r2 = vec3(V[0][2], V[1][2], V[2][2]);
  vec3 a = j00 * r0 + j02 * r2, b = j00 * r1 + j12 * r2;
  bool solidS = al >= 1.0;
  mat3 Sg = mat3(t1.x, t1.y, t1.z, t1.y, t2.x, t2.y, t1.z, t2.y, t2.z) * (sc * sc * (solidS ? fat : 1.0));
  if (!solidS) {   // soft splats (mist, glow) give way when the eye is among them, instead of smearing over everything
    float sig = sqrt(max(t1.x, max(t2.x, t2.z)));
    al *= smoothstep(1.5 * sig, 5.0 * sig, -c.z);
    if (al < 0.01) { cull(); return; }
  }
  vec3 u = Sg * a, w = Sg * b;
  float A = dot(a, u) + 0.15, Bq = dot(b, u), C = dot(b, w) + 0.15, det = A * C - Bq * Bq;
  if (det <= 0.0) { cull(); return; }
  vk = vec3(C / det, -Bq / det, A / det);
  vec2 e = vec2(min(3.0 * sqrt(A), 600.0), min(3.0 * sqrt(C), 600.0));
  vec2 ndc = vec2(tp / asp * c.x / -c.z, tp * c.y / -c.z);
  if (abs(ndc.x) - e.x * 2.0 / Wpx > 1.0 || abs(ndc.y) - e.y * 2.0 / Hpx > 1.0) { cull(); return; }
  vd = corner * e;
  gl_Position = vec4(ndc + vd * 2.0 / vec2(Wpx, Hpx), 0.0, 1.0);
  float pk = t1.w;
  vec3 col = vec3(mod(pk, 256.0), mod(floor(pk / 256.0), 256.0), floor(pk / 65536.0)) / 255.0 + add;
  if (mod(floor(flags / 2.0), 2.0) < 0.5) col = mix(col, fogColor, smoothstep(fogNear, fogFar, -c.z) * fogMax);
  vcol = vec4(min(col, vec3(1.0)), al);
  vsolid = solidS ? 1.0 : 0.0;
}`,
  fragmentShader: /* glsl */ `
precision highp float;
in vec2 vd; in vec3 vk; in vec4 vcol; in float vsolid;
out vec4 o;
void main() {
  float pw = -0.5 * (vk.x * vd.x * vd.x + vk.z * vd.y * vd.y) - vk.y * vd.x * vd.y;
  if (pw > 0.0 || pw < -4.5) discard;
  float gg = vcol.a * exp(pw);
  float a = vsolid > 0.5 ? 0.99 * smoothstep(0.38, 0.62, gg) : min(0.99, gg);
  if (a < 0.004) discard;
  o = vec4(vcol.rgb * a, a);
}`
});
const splats = new THREE.Mesh(geo, splatMat);
splats.frustumCulled = false;
const splatScene = new THREE.Scene();
splatScene.add(splats);

// low-resolution target: the art pixels
let rt = null;
function resize() {
  renderer.setSize(innerWidth, innerHeight);
  const W = Math.ceil(innerWidth / artPx), H = Math.ceil(innerHeight / artPx);
  if (rt) rt.dispose();
  rt = new THREE.WebGLRenderTarget(W, H, { type: THREE.HalfFloatType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: false });
  const th = Math.tan(THREE.MathUtils.degToRad(FOVY) / 2);
  U.Wpx.value = W; U.Hpx.value = H; U.focal.value = H / 2 / th; U.tp.value = 1 / th; U.asp.value = W / H;
  P.lowRes.value.set(W, H); P.tex.value = rt.texture;
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
}

// final pass: sky behind, a little ordered noise, every pixel snapped to the palette
const P = {
  tex: { value: null }, lowRes: { value: new THREE.Vector2(1, 1) }, pal: { value: Array.from({ length: 40 }, () => new THREE.Vector3()) },
  palN: { value: 1 }, dith: { value: 0.035 }, pitch: { value: 0 }, tanHalf: { value: Math.tan(THREE.MathUtils.degToRad(FOVY) / 2) },
  sky: { value: [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()] }
};
const post = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.RawShaderMaterial({
  glslVersion: THREE.GLSL3,
  uniforms: P,
  depthTest: false, depthWrite: false,
  vertexShader: `in vec3 position; out vec2 uv; void main(){ uv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
  fragmentShader: /* glsl */ `
precision highp float;
uniform sampler2D tex; uniform vec2 lowRes; uniform vec3 pal[40]; uniform int palN; uniform float dith, pitch, tanHalf; uniform vec3 sky[5];
in vec2 uv; out vec4 o;
const float BAY[16] = float[16](0.,8.,2.,10.,12.,4.,14.,6.,3.,11.,1.,9.,15.,7.,13.,5.);
void main() {
  ivec2 px = ivec2(floor(uv * lowRes));
  vec4 s = texelFetch(tex, px, 0);
  float el = pitch + atan((float(px.y) + 0.5 - lowRes.y * 0.5) / (lowRes.y * 0.5) * tanHalf);
  vec3 bg = el < 0.0 ? mix(sky[1], sky[0], smoothstep(0.0, -0.25, el))
          : el < 0.12 ? mix(sky[1], sky[2], el / 0.12)
          : el < 0.45 ? mix(sky[2], sky[3], (el - 0.12) / 0.33)
          : mix(sky[3], sky[4], smoothstep(0.45, 1.2, el));
  vec3 c = s.rgb + bg * (1.0 - s.a);
  c += (BAY[(px.x % 4) + (px.y % 4) * 4] / 16.0 - 0.47) * dith;
  int best = 0; float bd = 1e9;
  for (int k = 0; k < 40; k++) {
    if (k >= palN) break;
    vec3 d = (c - pal[k]) * vec3(0.9, 1.1, 0.8);
    float dd = dot(d, d);
    if (dd < bd) { bd = dd; best = k; }
  }
  o = vec4(pal[best], 1.0);
}`
}));
post.frustumCulled = false;
const postScene = new THREE.Scene();
postScene.add(post);
const postCam = new THREE.Camera();
const hexv = h => new THREE.Vector3(((h >> 16) & 255) / 255, ((h >> 8) & 255) / 255, (h & 255) / 255);

// ------------------------------------------------------------------ sorting, far to near, in a worker
// splats 0..skyCount-1 are the sky, which travels with the eye; the rest belong to squares of the world, which come and go
const sorter = new Worker(URL.createObjectURL(new Blob([`
const CAP = ${CAP};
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
let sorting = false, lastSortView = null, haveNew = false;
sorter.onmessage = e => {
  sorting = false;
  idxAttr.array.set(e.data.order);
  idxAttr.clearUpdateRanges();
  idxAttr.addUpdateRange(0, e.data.n);
  idxAttr.needsUpdate = true;
  geo.instanceCount = e.data.n;
};
function requestSort(force) {
  if (sorting || count === 0) return;
  const m = camera.matrixWorldInverse.elements, v = [m[2], m[6], m[10], m[14]];
  if (!force && !haveNew && lastSortView && Math.abs(v[0] - lastSortView[0]) + Math.abs(v[1] - lastSortView[1]) + Math.abs(v[2] - lastSortView[2]) < 0.004 && Math.abs(v[3] - lastSortView[3]) < 0.05) return;
  lastSortView = v; haveNew = false; sorting = true;
  sorter.postMessage({ view: v, cam: [camera.position.x, camera.position.z] });
}

// ------------------------------------------------------------------ room in the splat texture: a list of free stretches
let free = [];
function alloc(n) {
  for (let k = 0; k < free.length; k++) {
    const f = free[k];
    if (f[1] >= n) { const at = f[0]; f[0] += n; f[1] -= n; if (!f[1]) free.splice(k, 1); return at; }
  }
  return -1;
}
function release(at, n) {
  free.push([at, n]);
  free.sort((a, b) => a[0] - b[0]);
  for (let k = free.length - 2; k >= 0; k--) if (free[k][0] + free[k][1] === free[k + 1][0]) { free[k][1] += free[k + 1][1]; free.splice(k + 1, 1); }
}

// ------------------------------------------------------------------ the endless world: squares baked by ink-studio in workers, nearest first
const RADIUS = +(Q.get('radius') || 2);
let CELL = 70, cells = new Map(), queue = [], gen = 0, pool = [], idle = [], skyCount = 0, tStart = 0, firstFull = 0;
const keyOf = (x, z) => x + ',' + z;
function addSplats(data, n, at) {
  cpu.set(data.subarray(0, n * 16), at * 16);
  upload(at, n);
  const xyz = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { xyz[i * 3] = data[i * 16]; xyz[i * 3 + 1] = data[i * 16 + 1]; xyz[i * 3 + 2] = data[i * 16 + 2]; }
  sorter.postMessage({ add: xyz, at }, [xyz.buffer]);
  haveNew = true;
}
function evict(key) {
  const c = cells.get(key);
  if (!c) return;
  if (c.at >= 0) { sorter.postMessage({ kill: [c.at, c.n] }); release(c.at, c.n); count -= c.n; haveNew = true; }
  cells.delete(key);
}
function camCell() { return [Math.floor(camera.position.x / CELL), Math.floor(camera.position.z / CELL)]; }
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
  if (!skyCount) return;
  const [ccx, ccz] = camCell(), here = ccx + ',' + ccz;
  if (here === lastCam && !queue.length) return;
  lastCam = here;
  for (const [k, c] of cells) if (Math.max(Math.abs(c.cx - ccx), Math.abs(c.cz - ccz)) > RADIUS + 1) evict(k);
  queue = queue.filter(j => cells.has(j.key));
  for (let dz = -RADIUS; dz <= RADIUS; dz++) for (let dx = -RADIUS; dx <= RADIUS; dx++) {
    const cx = ccx + dx, cz = ccz + dz, k = keyOf(cx, cz);
    if (!cells.has(k)) { cells.set(k, { cx, cz, state: 'queued', at: -1, n: 0 }); queue.push({ cx, cz, key: k }); }
  }
  const px = camera.position.x / CELL - 0.5, pz = camera.position.z / CELL - 0.5;
  queue.sort((a, b) => Math.hypot(a.cx - px, a.cz - pz) - Math.hypot(b.cx - px, b.cz - pz));
  dispatch();
}
function onWorker(w, e) {
  const m = e.data;
  if (m.type === 'sky') {
    if (m.gen === undefined || true) {
      CELL = m.cell;
      const pal = m.pal;
      P.palN.value = pal.length;
      pal.forEach((h, i) => P.pal.value[i].copy(hexv(h)));
      U.fogColor.value.copy(hexv(pal[5]));
      [6, 5, 4, 2, 0].forEach((pi, i) => P.sky.value[i].copy(hexv(pal[pi])));
      const at = alloc(m.count);
      addSplats(m.data, m.count, at);
      skyCount = m.count; count += m.count;
      U.skyCount.value = skyCount;
      sorter.postMessage({ sky: skyCount });
      lastCam = '';
    }
  } else if (m.type === 'cell') {
    const c = cells.get(m.key);
    if (m.gen === gen && c && c.state === 'baking') {
      let at = alloc(m.count);
      while (at < 0) {   // no room: drop the farthest square, if it is farther than this one
        const [ccx, ccz] = camCell();
        let far = null, fd = -1;
        for (const [k, o] of cells) if (o.at >= 0) { const d = Math.max(Math.abs(o.cx - ccx), Math.abs(o.cz - ccz)); if (d > fd) { fd = d; far = k; } }
        if (!far || fd <= Math.max(Math.abs(c.cx - ccx), Math.abs(c.cz - ccz))) break;
        evict(far);
        at = alloc(m.count);
      }
      if (at >= 0) { addSplats(m.data, m.count, at); c.at = at; c.n = m.count; count += m.count; }
      c.state = 'ready';
    }
  }
  idle.push(w);
  dispatch();
}
function startWorld(s) {
  gen++;
  for (const k of [...cells.keys()]) evict(k);
  cells.clear(); queue = []; free = [[0, CAP]]; count = 0; skyCount = 0; geo.instanceCount = 0; firstFull = 0; lastCam = ''; tStart = performance.now();
  U.skyCount.value = 0;
  sorter.postMessage({ reset: true });
  seed = s >>> 0;
  history.replaceState(null, '', '?seed=' + seed + (artPx !== 4 ? '&px=' + artPx : ''));
  if (!pool.length) {
    const n = Math.max(2, Math.min(8, (navigator.hardwareConcurrency || 4) - 2));
    for (let k = 0; k < n; k++) { const w = new Worker('builder.js'); w.onmessage = e => onWorker(w, e); pool.push(w); }
  }
  idle = pool.slice(1);
  pool[0].postMessage({ job: 'sky', seed });
}

// ------------------------------------------------------------------ controls
const keys = {};
addEventListener('keydown', e => {
  keys[e.code] = true;
  if (e.code === 'BracketLeft' || e.code === 'BracketRight') { artPx = Math.max(1, Math.min(8, artPx + (e.code === 'BracketRight' ? 1 : -1))); resize(); }
  if (e.code === 'KeyR') startWorld((Math.random() * 1e9) | 0);
  if (e.code === 'Minus' || e.code === 'Equal') { fat = Math.max(0.5, Math.min(4, fat + (e.code === 'Equal' ? 0.2 : -0.2))); U.fat.value = fat; }
});
addEventListener('keyup', e => (keys[e.code] = false));
const startEl = document.getElementById('start');
const canvas = renderer.domElement;
const isTouch = matchMedia('(pointer: coarse)').matches;
startEl.addEventListener('click', () => { startEl.style.display = 'none'; if (!isTouch) canvas.requestPointerLock(); });
canvas.addEventListener('click', () => { if (!isTouch && document.pointerLockElement !== canvas) canvas.requestPointerLock(); });
addEventListener('mousemove', e => {
  if (document.pointerLockElement !== canvas) return;
  yaw -= e.movementX * 0.0022; pitch = Math.max(-1.5, Math.min(1.5, pitch - e.movementY * 0.0022));
});
// touch: left stick moves, right stick looks
const sticks = { L: null, R: null };
if (isTouch) {
  for (const id of ['L', 'R']) {
    const el = document.getElementById('stick' + id); el.style.display = 'block';
    el.addEventListener('touchstart', e => { const t = e.changedTouches[0]; sticks[id] = { id: t.identifier, x0: t.clientX, y0: t.clientY, dx: 0, dy: 0 }; e.preventDefault(); }, { passive: false });
    el.addEventListener('touchmove', e => { for (const t of e.changedTouches) if (sticks[id] && t.identifier === sticks[id].id) { sticks[id].dx = (t.clientX - sticks[id].x0) / 50; sticks[id].dy = (t.clientY - sticks[id].y0) / 50; } e.preventDefault(); }, { passive: false });
    el.addEventListener('touchend', () => (sticks[id] = null));
  }
  document.getElementById('help').textContent = 'left stick move · right stick look';
}

// ------------------------------------------------------------------ loop
const hud = document.getElementById('hud');
let last = performance.now(), fpsS = 60, t = 0;
const fwd = new THREE.Vector3(), right = new THREE.Vector3();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000); last = now; t += dt;
  fpsS += (1 / Math.max(dt, 1e-3) - fpsS) * 0.05;
  if (sticks.R) { yaw -= sticks.R.dx * dt * 1.8; pitch = Math.max(-1.5, Math.min(1.5, pitch - sticks.R.dy * dt * 1.4)); }
  camera.rotation.set(pitch, yaw, 0);
  camera.getWorldDirection(fwd);
  right.set(Math.cos(yaw), 0, -Math.sin(yaw));
  const sp = (keys.ShiftLeft || keys.ShiftRight ? 40 : 10) * dt;
  let mf = (keys.KeyW ? 1 : 0) - (keys.KeyS ? 1 : 0), mr = (keys.KeyD ? 1 : 0) - (keys.KeyA ? 1 : 0), mu = (keys.Space ? 1 : 0) - (keys.KeyC || keys.ControlLeft ? 1 : 0);
  if (sticks.L) { mf -= Math.max(-1, Math.min(1, sticks.L.dy)); mr += Math.max(-1, Math.min(1, sticks.L.dx)); }
  camera.position.addScaledVector(fwd, mf * sp).addScaledVector(right, mr * sp);
  camera.position.y = Math.max(-11, Math.min(70, camera.position.y + mu * sp));   // stay above the cloud sea
  camera.updateMatrixWorld();
  requestSort(false);
  U.V.value.copy(camera.matrixWorldInverse);
  U.time.value = t;
  U.camXZ.value.set(camera.position.x, camera.position.z);
  manageCells();
  U.fat.value = fat;
  P.pitch.value = pitch;

  renderer.setRenderTarget(rt);
  renderer.setClearColor(0x000000, 0);
  renderer.clear();
  renderer.render(splatScene, camera);
  renderer.setRenderTarget(null);
  renderer.render(postScene, postCam);

  let ready = 0, baking = 0;
  for (const c of cells.values()) c.state === 'ready' ? ready++ : baking++;
  if (!firstFull && skyCount && !baking && ready) { firstFull = performance.now(); document.title = 'READY ' + ((firstFull - tStart) / 1000).toFixed(1) + 's'; }
  const [ccx, ccz] = camCell();
  hud.textContent = `${fpsS.toFixed(0)} fps   ${(count / 1e6).toFixed(2)}M splats   ${ready} squares${baking ? '  baking ' + baking : ''}\nseed ${seed}   square ${ccx},${ccz}   art pixel ${artPx}px   dab ${fat.toFixed(1)}`;
  requestAnimationFrame(frame);
}
addEventListener('resize', resize);
resize();
startWorld(seed);
if (Q.has('shot')) startEl.style.display = 'none';
requestAnimationFrame(frame);
