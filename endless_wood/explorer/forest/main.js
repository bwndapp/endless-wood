// The Endless Wood: ink-studio splats on the GPU, solids with a depth buffer (no sorting), soft splats sorted on top,
// outlines and contact shade from the depth, level of detail by distance, and walking on the ground.
import * as THREE from 'three';
import { solidQuery, marchFloor } from './solid.js';

THREE.ColorManagement.enabled = false;
const Q = new URLSearchParams(location.search);
const TEXW = 4096, CAP = 9000000, CAPS = 262144;   // solid splats, soft splats
let seed = +(Q.get('seed') || 0) || ((Math.random() * 1e9) | 0);
let artPx = +(Q.get('px') || 2), fat = +(Q.get('fat') || 1.8);
const FOVY = 62, RADIUS = +(Q.get('radius') || 2);
const groundH = globalThis.groundH, CELL = globalThis.FOREST_CELL;

// ------------------------------------------------------------------ renderer and the splat store
const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance', preserveDrawingBuffer: Q.has('shot') });
renderer.setPixelRatio(1);
renderer.setSize(innerWidth, innerHeight);
renderer.autoClear = false;
document.body.prepend(renderer.domElement);
const gl = renderer.getContext();
const camera = new THREE.PerspectiveCamera(FOVY, innerWidth / innerHeight, 0.1, 4000);
camera.rotation.order = 'YXZ';
camera.layers.enable(1);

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
      if (--u.block.waiting === 0 && !u.block.gone) { u.block.ready = true; const l = u.block.lod; u.block.lod = -1; setLod(u.block, l); if (u.block.replaces) { unplace(u.block.replaces); u.block.replaces = null; } }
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
  fogColor: { value: new THREE.Vector3() }, fogNear: { value: 14 }, fogFar: { value: 66 }, fogMax: { value: 0.92 }, fogBase: { value: 0 }, fogH: { value: 22 }, skyHor: { value: new THREE.Vector3(0.6, 0.6, 0.65) },
  fat: { value: fat }, base: { value: 0 }, stride: { value: 1 }, grow: { value: 1 }, camXZ: { value: new THREE.Vector2() }, camY: { value: 0 },
  // light, as the hour has it: toward the sun (or the moon), how strong, the shift up or down every ramp, colours for splats with their own colour
  rampTex: { value: null }, rampBase: { value: 0 }, sunDir: { value: new THREE.Vector3(-0.78, 0.47, -0.4) }, sunK: { value: 1 }, ambT: { value: 0 },
  ambCol: { value: new THREE.Vector3(1, 1, 1) }, sunCol: { value: new THREE.Vector3(1, 1, 1) }, tint: { value: new THREE.Vector3(1, 1, 1) },
  shadowMap: { value: null }, sunVP: { value: new THREE.Matrix4() }, shOn: { value: 0 }, shBias: { value: 0.002 }, shTexel: { value: 1 / 2048 },
  nightVis: { value: 0 }, shaftK: { value: 1 }, softTint: { value: new THREE.Vector3(1, 1, 1) },
  // craters blown by the launcher: [x y z radius] (rebased like everything drawn), how deep each dents the ground, how many; holeMode 0 cuts, 1 dents (ground), 2 burns (grass)
  holes: { value: Array.from({ length: 24 }, () => new THREE.Vector4()) }, holeK: { value: new Float32Array(24) }, holeS: { value: new Float32Array(24) }, holeN: { value: 0 }, holeMode: { value: 0 }
};
// the craters in world space, for walking and for the missiles (see the launcher, further down)
const CRATERS = [];
/* A crater is not a ball: its radius in each direction is r times 0.78..1.38, from two octaves of value noise on the offset from its
   middle, with its own seed. The noise hashes whole numbers (Math.imul here, uint in the shaders), so the page and the graphics card
   carve exactly the same shape: what you see blown away is what you walk through. */
function hu3(x, y, z, s) {
  let h = Math.imul(x, 0x8da6b343) ^ Math.imul(y, 0xd8163841) ^ Math.imul(z, 0xcb1ab31f) ^ Math.imul(s, 0x165667b1);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d); h ^= h >>> 12; h = Math.imul(h, 0x297a2d39); h ^= h >>> 15;
  return (h >>> 0) / 4294967296;
}
function vn3(x, y, z, s) {
  const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z), fx = x - ix, fy = y - iy, fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy), uz = fz * fz * (3 - 2 * fz);
  const a0 = hu3(ix, iy, iz, s), a1 = hu3(ix + 1, iy, iz, s), a2 = hu3(ix, iy + 1, iz, s), a3 = hu3(ix + 1, iy + 1, iz, s);
  const b0 = hu3(ix, iy, iz + 1, s), b1 = hu3(ix + 1, iy, iz + 1, s), b2 = hu3(ix, iy + 1, iz + 1, s), b3 = hu3(ix + 1, iy + 1, iz + 1, s);
  const p0 = a0 + (a1 - a0) * ux, p1 = a2 + (a3 - a2) * ux, q0 = b0 + (b1 - b0) * ux, q1 = b2 + (b3 - b2) * ux;
  const p = p0 + (p1 - p0) * uy, q = q0 + (q1 - q0) * uy;
  return p + (q - p) * uz;
}
const CR_MAX = 1.38;   // (the most a crater reaches past its r)
function crR(c, dx, dy, dz) { return c.r * (0.78 + 0.42 * vn3(dx * 0.75, dy * 0.75, dz * 0.75, c.s) + 0.18 * vn3(dx * 1.9, dy * 1.9, dz * 1.9, c.s + 7)); }
function inCrater(c, x, y, z) { const dx = x - c.x, dy = y - c.y, dz = z - c.z, d2 = dx * dx + dy * dy + dz * dz, m = c.r * CR_MAX; return d2 < m * m && Math.sqrt(d2) < crR(c, dx, dy, dz); }
function holeD(x, y, z) {
  let d = -1e9;
  for (const c of CRATERS) {
    const dx = x - c.x, dy = y - c.y, dz = z - c.z, dl = Math.hypot(dx, dy, dz);
    const v = (dl > c.r * CR_MAX ? c.r * CR_MAX : crR(c, dx, dy, dz)) - dl;
    if (v > d) d = v;
  }
  return d;
}
// how far the ground is pushed down at (x, z): a ragged bowl, deeper in places, with a lip of thrown-up earth round it (negative)
function dentAt(x, z) {
  let k = 0;
  for (const c of CRATERS) {
    if (c.k <= 0) continue;
    const dx = x - c.x, dz = z - c.z, dxz = Math.hypot(dx, dz);
    if (dxz > c.r * CR_MAX * 1.35) continue;
    const rr = crR(c, dx, 0, dz), u = dxz / rr;
    if (u < 1) k += c.k * (1 - u * u) * (0.75 + 0.5 * vn3(dx * 1.4, 0, dz * 1.4, c.s + 13));
    else if (u < 1.35) { const t = 1 - (u - 1) / 0.35; k -= c.k * 0.22 * t * t; }
  }
  return k;
}
const HOLE_GLSL = `
float hu3(ivec3 p, uint s) {
  uint h = (uint(p.x) * 0x8da6b343u) ^ (uint(p.y) * 0xd8163841u) ^ (uint(p.z) * 0xcb1ab31fu) ^ (s * 0x165667b1u);
  h = (h ^ (h >> 15u)) * 0x2c1b3c6du; h ^= h >> 12u; h *= 0x297a2d39u; h ^= h >> 15u;
  return float(h) / 4294967296.0;
}
float vn3(vec3 p, uint s) {
  vec3 i = floor(p), f = p - i, u = f * f * (3.0 - 2.0 * f); ivec3 b = ivec3(i);
  return mix(mix(mix(hu3(b, s), hu3(b + ivec3(1, 0, 0), s), u.x), mix(hu3(b + ivec3(0, 1, 0), s), hu3(b + ivec3(1, 1, 0), s), u.x), u.y),
             mix(mix(hu3(b + ivec3(0, 0, 1), s), hu3(b + ivec3(1, 0, 1), s), u.x), mix(hu3(b + ivec3(0, 1, 1), s), hu3(b + ivec3(1, 1, 1), s), u.x), u.y), u.z);
}
float crR(vec3 d, float r, uint s) { return r * (0.78 + 0.42 * vn3(d * 0.75, s) + 0.18 * vn3(d * 1.9, s + 7u)); }
`;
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
const rampFree = a => { if (a && a.rows) rampUsed.fill(0, a.r0, a.r0 + a.rows); };
const POINTS = Q.get('points') !== '0';
const CRE_MAX = 64;   // animals of one variant drawn at once
const MAXPT = gl.getParameter(gl.ALIASED_POINT_SIZE_RANGE)[1];
// ------------------------------------------------------------------ the floating origin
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
// a lattice spacing nudged so that RB's grid holds a whole number of its steps at every ring level up to maxL
const rbSnap = (s, maxL) => { const u = RB_G / 2 ** maxL; return u / Math.max(1, Math.round(u / s)); };
const VS = (solid, pts, creature, inst) => /* glsl */ `
precision highp float; precision highp int; precision highp sampler2D; precision highp usampler2D;
${pts ? 'in float idx;' : 'in vec2 corner; in float idx;'}
uniform sampler2D softTex; uniform usampler2D solidTex; uniform int texW; uniform mat4 V, Pm;
const float BACKCULL = ${Q.has('nobackcull') ? '0.0' : '1.0'};
const float BACKK = ${(+(Q.get('backk') || 0.8)).toFixed(3)};
uniform float focal, Wpx, Hpx, tp, asp, time, nearZ, fogNear, fogFar, fogMax, fat, camY, base, stride, grow, isSky, fogBase, fogH;
uniform vec2 camXZ; uniform vec3 fogColor, origin, skyHor;
uniform vec4 holes[24]; uniform float holeK[24], holeS[24]; uniform int holeN; uniform float holeMode;
${HOLE_GLSL}
uniform sampler2D rampTex; uniform float rampBase, sunK, ambT, shOn, shBias, shTexel, nightVis, shaftK; uniform vec3 sunDir, ambCol, sunCol, tint, softTint;
uniform highp sampler2DShadow shadowMap; uniform mat4 sunVP;
${inst ? `
uniform highp sampler2D instTex; uniform highp usampler2D chunkTex;
// copy rows: [x y z yaw] [sx sy sz phase] [origin, base] [stride grow rampBase vertices] [first chunk]
bool pullCopy(out vec4 iA, out vec4 iB, out vec4 iC, out vec4 iD, out int j) {
  int vid = gl_VertexID, ch = vid >> 8;
  int ii = int(texelFetch(chunkTex, ivec2(ch & 1023, ch >> 10), 0).r);
  iA = texelFetch(instTex, ivec2(0, ii), 0); iB = texelFetch(instTex, ivec2(1, ii), 0);
  iC = texelFetch(instTex, ivec2(2, ii), 0); iD = texelFetch(instTex, ivec2(3, ii), 0);
  j = (ch - int(texelFetch(instTex, ivec2(4, ii), 0).x + 0.5)) * 256 + (vid & 255);
  return j < int(iD.w + 0.5);
}` : ''}
${creature ? `// a variant's shown animals in one draw: vertex v is splat v % creN of animal v / creN, whose rows are [x y z yaw] [phase gait head flap] [tail scale]
uniform vec4 cre[${CRE_MAX * 3}]; uniform float creN;
vec3 wpos; float yaw, phase, gait, headDown, flap, tailPh, scaleC;
uniform float walker; uniform vec3 pivots[8];` : ''}
${pts ? 'out vec3 vk; out vec4 vcol; out float vsz;' : 'out vec2 vd; out vec3 vk; out vec4 vcol;'}
void cull() { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); }
// is p plainly out of the eye's view (by more than m metres)? asked as soon as a splat's place is known, before its colour and light
bool offView(vec3 p, float m) { vec4 c = V * vec4(p, 1.0); float z = -c.z; return z < -m || abs(c.x) > z / Pm[0][0] + m || abs(c.y) > z / Pm[1][1] + m; }
vec3 rotX(vec3 p, vec3 o, float a) { vec3 q = p - o; return o + vec3(q.x, q.y * cos(a) - q.z * sin(a), q.y * sin(a) + q.z * cos(a)); }
vec3 rotY(vec3 p, vec3 o, float a) { vec3 q = p - o; return o + vec3(q.x * cos(a) + q.z * sin(a), q.y, -q.x * sin(a) + q.z * cos(a)); }
vec3 rotZ(vec3 p, vec3 o, float a) { vec3 q = p - o; return o + vec3(q.x * cos(a) - q.y * sin(a), q.x * sin(a) + q.y * cos(a), q.z); }
vec3 unoct(uint q) {
  vec2 e = vec2(float(q & 255u), float((q >> 8) & 255u)) / 255.0 * 2.0 - 1.0;
  vec3 n = vec3(e.x, 1.0 - abs(e.x) - abs(e.y), e.y);
  if (n.y < 0.0) n.xz = (1.0 - abs(n.zx)) * vec2(n.x >= 0.0 ? 1.0 : -1.0, n.z >= 0.0 ? 1.0 : -1.0);
  return normalize(n);
}
// how much of the sun reaches p: the sun's own view of the splats (a shadow map), four looks for a soft edge, nothing outside it
float shadowAt(vec3 p, float slack) {
  if (shOn < 0.5) return 1.0;
  vec4 q = sunVP * vec4(p, 1.0); vec3 u = q.xyz * 0.5 + 0.5;
  vec2 m = min(u.xy, 1.0 - u.xy);
  if (m.x < 0.0 || m.y < 0.0 || u.z > 1.0) return 1.0;
  float z = u.z - shBias * slack, k = shTexel * 1.2;
  float s = texture(shadowMap, vec3(u.xy + vec2(-k, -k), z)) + texture(shadowMap, vec3(u.xy + vec2(k, -k), z))
          + texture(shadowMap, vec3(u.xy + vec2(-k, k), z)) + texture(shadowMap, vec3(u.xy + vec2(k, k), z));
  return mix(1.0, s * 0.25, smoothstep(0.0, 0.06, min(m.x, m.y)));   // (fades out toward the map's edge)
}
void main() {
${creature ? `  int an = int(creN + 0.5), ai = int(idx + 0.5) / an; float idxL = float(int(idx + 0.5) - ai * an);
  vec4 cA = cre[ai * 3], cB = cre[ai * 3 + 1], cC = cre[ai * 3 + 2];
  wpos = cA.xyz; yaw = cA.w; phase = cB.x; gait = cB.y; headDown = cB.z; flap = cB.w; tailPh = cC.x; scaleC = cC.y;` : ''}
  ${inst ? `vec4 iA, iB, iC, iD; int jv;
  if (!pullCopy(iA, iB, iC, iD, jv)) { cull(); return; }
  float base = iC.w, stride = iD.x, grow = iD.y, rampBase = iD.z; vec3 origin = iC.xyz;   // (the copy's own values stand in for the uniforms)
  int i = jv * int(stride + 0.5) + int(base + 0.5);` : (creature ? 'int i = int(idxL + 0.5) * int(stride + 0.5) + int(base + 0.5);' : 'int i = int(idx + 0.5) * int(stride + 0.5) + int(base + 0.5);')}
  vec3 p, d1, d2, col; float al, kind, ph, sp, rg, ex; bool noFog;
  ${solid ? `
  // a solid splat: 8 numbers in two texels (see splatkit.js): position, alpha, how it is lit, shape (with its surface normal), motion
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
  d2 = vec3(q0.y, rr.z * sqrt(max(q0.y * c22, 0.0)), c22);
  vec2 m0 = unpackHalf2x16(B.z), m1 = unpackHalf2x16(B.w);
  ph = m0.x; sp = m0.y; rg = m1.x; ex = kind == 14.0 ? p.y + m1.y : m1.y;
  ${inst ? `
  // a copy of a prefab: stretched, turned about its foot, put in its place; its crown sways about its own (stretched) pivot, in its own time
  float ic = cos(iA.w), is = sin(iA.w);
  mat3 Mi = mat3(ic * iB.x, 0.0, -is * iB.x, 0.0, iB.y, 0.0, is * iB.z, 0.0, ic * iB.z);
  p = Mi * p + iA.xyz;
  if (offView(p, 4.0 * max(iB.x, max(iB.y, iB.z)))) { cull(); return; }
  if (kind == 14.0) { ex = p.y + m1.y * iB.y; ph += iB.w; }` : ''}
  ${creature ? `
  // pose the part this splat belongs to, then turn and place the whole animal
  float part = floor(ex + 0.5); vec3 pv = pivots[int(part)];
  if (walker > 0.5) {
    if (part >= 1.0 && part <= 4.0) p = rotX(p, pv, gait * 0.55 * sin(phase + ((part == 1.0 || part == 4.0) ? 0.0 : 3.14159)));
    else if (part == 5.0) p = rotX(p, pv, headDown * 0.9 + 0.05 * gait * sin(phase * 2.0));
    else if (part == 6.0) p = rotY(p, pv, 0.35 * sin(tailPh));
    p.y += gait * 0.05 * abs(sin(phase));
  } else {
    if (part == 1.0) p = rotZ(p, pv, flap); else if (part == 2.0) p = rotZ(p, pv, -flap);
  }
  p *= scaleC;
  float cyw = cos(yaw), syw = sin(yaw);
  p = vec3(cyw * p.x + syw * p.z, p.y, -syw * p.x + cyw * p.z) + wpos;
  mat3 Ry = mat3(cyw, 0.0, -syw, 0.0, 1.0, 0.0, syw, 0.0, cyw);
  kind = 0.0;` : ''}
  if (mode != 0u) {
    vec3 nrm = unoct(B.x >> 16);
    ${inst ? 'nrm = normalize(Mi * (nrm / (iB.xyz * iB.xyz)));   // (normals take the inverse stretch)' : ''}
    ${inst ? `// a splat on the far side of its prefab, facing plainly away, is hidden behind the near side: it goes before it is lit
    { vec3 tc = vec3(camXZ.x, camY, camXZ.y) - p; if (BACKCULL > 0.5 && dot(nrm, tc) < -BACKK * length(tc)) { cull(); return; } }` : ''}
    ${creature ? 'nrm = vec3(cyw * nrm.x + syw * nrm.z, nrm.y, -syw * nrm.x + cyw * nrm.z);' : ''}
    float sl = dot(nrm, sunDir), sn = sl > 0.0 ? sl * shadowAt(p + nrm * 0.12, 1.0 + 3.0 * (1.0 - sl)) : (((lw >> 29) & 1u) == 1u ? max(-0.4, sl) : 0.0);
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
  }` : `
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
  ph = t3.x; sp = t3.y; rg = t3.z; ex = t3.w;
  if (kind == 7.0) al *= shaftK; else if (!noFog) col *= softTint;`}
  float sc = 1.0, add = 0.0, tt = time;
  if (kind == 1.0) al *= 0.62 + 0.38 * sin(tt * sp + ph);
  else if (kind == 2.0 && rg > 0.0) { float pr = fract(tt * sp / rg + ph); p.y -= pr * rg; al *= 1.0 - pr * pr; sc *= 1.0 + pr * ex; }
  else if (kind == 6.0) p.y += sin(tt * sp + ph) * rg;
  else if (kind == 7.0) al *= 0.82 + 0.18 * sin(tt * sp + ph);
  else if (kind == 12.0) { float x0 = p.x; p.x += rg * sin(tt * sp + p.y * 1.3 + p.z * 0.9 + ph); p.y += rg * 0.6 * sin(tt * sp * 1.3 + x0 * 1.1 + ph); al *= smoothstep(-0.3, 0.5, sin(tt * sp * 0.9 + ph * 7.0)); }   // a firefly: drifts, and blinks
  else if (kind == 13.0) add = 0.1 * sin(tt * sp + ph) + 0.06 * sin(tt * sp * 2.3 + ph * 1.7);   // a lamp: flickers
  else if (kind == 11.0) { float x0 = p.x; p.x += rg * sin(tt * sp + p.y * 1.3 + p.z * 0.9 + ph); p.y += rg * 0.6 * sin(tt * sp * 1.3 + x0 * 1.1 + ph); }
  else if (kind == 14.0) { float hg = max(0.0, p.y - ex); float g = sin(tt * 0.37 + p.x * 0.05) * 0.5 + 0.8;   // gusts roll through
    p.x += rg * hg * g * sin(tt * sp + ph + p.x * 0.3); p.z += rg * 0.6 * hg * g * sin(tt * sp * 0.73 + ph * 1.7 + p.z * 0.3); }
${creature ? '' : `
  // craters: whatever is inside one is gone; the ground under one sinks into a ragged scorched bowl with a lip round it
  if (isSky < 0.5) for (int h = 0; h < holeN; h++) {
    vec3 dv = p - holes[h].xyz; float hr = holes[h].w, rm = hr * ${CR_MAX.toFixed(2)}; uint hs = uint(holeS[h]);
    if (holeMode > 0.5) {
      float dxz = length(dv.xz);
      if (holeK[h] > 0.0 && dxz < rm * 1.35) {
        vec3 dq = vec3(dv.x, 0.0, dv.z); float u = dxz / crR(dq, hr, hs);
        if (u < 1.0) {
          if (holeMode > 1.5 && u < 0.88) { cull(); return; }
          p.y -= holeK[h] * (1.0 - u * u) * (0.75 + 0.5 * vn3(dq * 1.4, hs + 13u));
          col *= mix(0.3, 1.0, smoothstep(0.2, 1.0, u + 0.3 * vn3(dq * 2.7, hs + 21u) - 0.15));
        } else if (u < 1.35) { float t = 1.0 - (u - 1.0) / 0.35; p.y += holeK[h] * 0.22 * t * t; col *= mix(1.0, 0.78, t * vn3(dq * 3.1, hs + 5u)); }
      }
    } else if (dot(dv, dv) < rm * rm && length(dv) < crR(dv, hr, hs)) { cull(); return; }
  }`}
  vec4 c = V * vec4(p, 1.0);
  if (c.z > -nearZ || al <= 0.0) { cull(); return; }
  float iz = -1.0 / c.z, limx = 1.3 * 0.5 * Wpx / focal, limy = 1.3 * 0.5 * Hpx / focal;
  float tx = clamp(c.x * iz, -limx, limx) / iz, ty = clamp(c.y * iz, -limy, limy) / iz;
  float j00 = focal * iz, j02 = focal * tx * iz * iz, j12 = focal * ty * iz * iz;
  vec3 r0 = vec3(V[0][0], V[1][0], V[2][0]), r1 = vec3(V[0][1], V[1][1], V[2][1]), r2 = vec3(V[0][2], V[1][2], V[2][2]);
  vec3 a = j00 * r0 + j02 * r2, b = j00 * r1 + j12 * r2;
  ${solid ? 'float K = sc * sc * fat * grow;' : 'float K = sc * sc; float sig = sqrt(max(d1.x, max(d2.x, d2.z))); al *= smoothstep(1.5 * sig, 5.0 * sig, -c.z); if (al < 0.01) { cull(); return; }'}
  mat3 Sg = mat3(d1.x, d1.y, d1.z, d1.y, d2.x, d2.y, d1.z, d2.y, d2.z) * K;
  ${creature ? 'Sg = Ry * Sg * transpose(Ry) * scaleC * scaleC;' : ''}
  ${inst ? 'Sg = Mi * Sg * transpose(Mi);' : ''}
  vec3 u = Sg * a, w = Sg * b;
  float A2 = dot(a, u) + 0.15, Bq = dot(b, u), C2 = dot(b, w) + 0.15, det = A2 * C2 - Bq * Bq;
  if (det <= 0.0) { cull(); return; }
  vk = vec3(C2 / det, -Bq / det, A2 / det);
  // how far out a pixel can still be kept. A solid (hard-edged) splat keeps a pixel only where al * exp(-d^2 / 2) >= 0.5, so out to
  // d = sqrt(2 ln 2al) deviations (1.2 for al 1, 1.9 for al 3), not 3: sizing the sprite to that leaves the same pixels drawn and stops
  // the graphics card shading the ~85% of a 3-deviation square that would only be thrown away. (Soft splats fade out to 3.)
  ${solid ? 'if (al < 0.5) { cull(); return; } float kc = sqrt(2.0 * log(2.0 * al)) + 0.05;' : 'float kc = 3.0;'}
  vec2 e = vec2(min(kc * sqrt(A2) + 0.7, 600.0), min(kc * sqrt(C2) + 0.7, 600.0));
  vec2 ndc = vec2(tp / asp * c.x / -c.z, tp * c.y / -c.z);
  if (abs(ndc.x) - e.x * 2.0 / Wpx > 1.0 || abs(ndc.y) - e.y * 2.0 / Hpx > 1.0) { cull(); return; }
  float wq = -c.z, zc = Pm[2][2] * c.z + Pm[3][2];
  ${pts ? `float sz = min(2.0 * max(e.x, e.y), ${MAXPT.toFixed(1)});   // past the cap (wider than the screen, right against the eye) the fragment still cuts the true ellipse
  vsz = sz; gl_PointSize = sz;
  gl_Position = vec4(ndc * wq, zc, wq);` : `vd = corner * e;
  gl_Position = vec4((ndc + vd * 2.0 / vec2(Wpx, Hpx)) * wq, zc, wq);`}
  col += add;
  // exponential height fog: its thickness falls off with height above the ground under the eye (fogBase), scale fogH; along the ray
  // from the eye the average thickness is worked out exactly, so a tower's foot sinks into the haze while its top stands clear of it
  float dist = max(length(p - vec3(camXZ.x, camY, camXZ.y)) - fogNear, 0.0);
  float fh0 = (camY - fogBase) / fogH, fh1 = (p.y - fogBase) / fogH, fdh = fh1 - fh0;
  float avg = exp(-clamp(fh0, -4.0, 30.0)) * (abs(fdh) > 1e-3 ? (1.0 - exp(-clamp(fdh, -6.0, 40.0))) / fdh : 1.0);
  float tau = dist * 1.7 / max(fogFar - fogNear, 1.0) * avg;
  // near, the wood's own mist; far off, the colour of the sky at the horizon (the air between you and a distant thing)
  if (!noFog) col = mix(col, mix(fogColor, skyHor, smoothstep(60.0, 700.0, dist)), (1.0 - exp(-tau)) * fogMax);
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
SOFT.mesh.layers.set(1);
const splatScene = new THREE.Scene();
splatScene.add(SOFT.mesh);
const SOLID = { geo: { instanceCount: 0 } };   // (for the hud: how many solids are being drawn)
const IOTA_N = 600000, iota = new THREE.InstancedBufferAttribute(Float32Array.from({ length: IOTA_N }, (_, i) => i), 1);
const cornerAttr = new THREE.Float32BufferAttribute([-1, -1, 1, -1, 1, 1, -1, 1], 2), quadIndex = new THREE.Uint16BufferAttribute([0, 1, 2, 0, 2, 3], 1);
const solidVS = VS(true, POINTS);
const ptIota = new THREE.BufferAttribute(Float32Array.from({ length: 600000 }, (_, i) => i), 1);
const SOLID_MAT = new THREE.RawShaderMaterial({
  glslVersion: THREE.GLSL3, uniforms: Object.assign({}, U, { base: { value: 0 }, stride: { value: 1 }, grow: { value: 1 }, origin: { value: new THREE.Vector3() }, isSky: { value: 0 }, rampBase: { value: 0 } }),
  vertexShader: solidVS, fragmentShader: POINTS ? FS_SOLID_PT : FS_SOLID, depthTest: true, depthWrite: true, blending: THREE.NoBlending
});
function perDraw(r, sc, cam, geo, mat) {
  const d = this.userData.d, u = mat.uniforms;
  u.base.value = d.base; u.stride.value = d.stride; u.grow.value = d.grow; if (d.sky) u.origin.value.set(d.ox, d.oy, d.oz); else u.origin.value.set(d.ox - RB.x, d.oy, d.oz - RB.z); u.isSky.value = d.sky;
  if (u.rampBase) u.rampBase.value = d.ramp;
  if (u.inst) u.inst.value = d.inst ? 1 : 0;
  mat.uniformsNeedUpdate = true;
}
function solidDraw(at, n, data, stride = 1, grow = 1, origin = [0, 0, 0], sky = false, ramp = 0) {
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
  m.userData.d = { base: at, stride, grow, ox: origin[0], oy: origin[1], oz: origin[2], sky: sky ? 1 : 0, ramp };
  if (sky) m.layers.set(1);   // (the sky casts no shadow: the sun's camera sees only layer 0)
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
const INST = POINTS && Q.get('inst') !== '0';
// every copy of every prefab at every level is one draw: a table of copies (a row each) and a table saying which copy each run of
// 256 vertices belongs to. The CPU writes both when the view changes enough; the graphics card does the rest
const INST_MAX = 4096, CHUNK_W = 1024, CHUNK_H = 128;   // up to 4096 copies and 128k chunks (33M vertices)
function makeTable() {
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
  R[q] = o.x - RB.x; R[q + 1] = o.y; R[q + 2] = o.z - RB.z; R[q + 3] = o.yaw;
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
  instBegin(TM); instEnd(TM); instBegin(TS); instEnd(TS);
}
/* Which copies are drawn, and how finely. A copy is drawn at the coarsest level whose splats still come out no bigger than DENS art
   pixels apart at its distance (zooming in asks for finer); far off, a third of the coarse level. Copies out of view are left out,
   unless they are near enough to cast a shadow into it. If everything wanted is more than the budget, the whole wood steps coarser. */
const DENS = +(Q.get('dens') || 1.2), BUDGET = +(Q.get('budget') || 5e6), LOD_SP = [0.075, 0.14, 0.25];
const _fr = new THREE.Frustum(), _pm = new THREE.Matrix4(), _sp = new THREE.Sphere(), _want = [], _order = [];
let instDrawn = 0, instLods = [0, 0, 0, 0], instAge = 99, budget = BUDGET, slowT = 0, fastT = 0;
const instLast = new Float64Array(6);
function updateInstances(dt) {
  if (!INST || !PF[2]) return;
  // the budget finds its own level: frames that come late make the wood coarser; a long run of easy ones lets it grow back
  const fr = 1 / Math.max(dt, 1e-3);
  if (fr < 52) { slowT += dt; fastT = 0; if (slowT > 0.6) { budget = Math.max(1.2e6, budget * 0.8); slowT = 0; instAge = 99; } }
  else if (fr > 58) { fastT += dt; slowT = 0; if (fastT > 3 && budget < BUDGET) { budget = Math.min(BUDGET, budget * 1.15); fastT = 0; instAge = 99; } }
  const cp = camera.position, rot = camera.rotation;
  const moved = Math.abs(cp.x - instLast[0]) + Math.abs(cp.y - instLast[1]) + Math.abs(cp.z - instLast[2]) > 0.3 || Math.abs(rot.y - instLast[3]) + Math.abs(rot.x - instLast[4]) > 0.025 || Math.abs(PL.fov - instLast[5]) > 0.5;
  if (!moved && ++instAge < 12) return;
  instAge = 0; instLast[0] = cp.x; instLast[1] = cp.y; instLast[2] = cp.z; instLast[3] = rot.y; instLast[4] = rot.x; instLast[5] = PL.fov;
  _pm.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse); _fr.setFromProjectionMatrix(_pm);
  const ex = camera.position.x, ey = camera.position.y, ez = camera.position.z, focal = U.focal.value, shR = SM_E * 0.95;
  _want.length = 0;
  for (const c of cells.values()) {
    if (!c.solids || !c.block || !c.block.ready) continue;
    for (const o of c.solids) {
      const pf = PF[2][o.k] && PF[2][o.k][o.v];
      if (!pf || !pf.ready) continue;
      const sc = pf.sphere, lx = sc[0] * o.sx, lz = sc[2] * o.sz;
      _sp.center.set(o.x + o.c * lx + o.s * lz, o.y + sc[1] * o.sy, o.z - o.s * lx + o.c * lz); _sp.radius = (sc[3] - 3.5) * Math.max(o.sx, o.sy, o.sz);
      const d = Math.max(0.5, _sp.center.distanceTo(camera.position) - _sp.radius * 0.5), vis = _fr.intersectsSphere(_sp);
      if (!vis && !(SH_ON && Math.hypot(_sp.center.x - ex, _sp.center.z - ez) < shR)) continue;
      _want.push(o, vis ? (LOD_SP[2] * (o.sx + o.sy + o.sz) / 3) * focal / d : 0, d);
    }
  }
  // the level each wants, stepping the whole wood coarser until it fits the budget
  let T = DENS;
  for (let pass = 0; pass < 6; pass++) {
    let cost = 0;
    for (let i = 0; i < _want.length; i += 3) {
      if (!_want[i + 1]) continue;   // (shadow-only copies are the sun's, not the eye's)
      const o = _want[i], px = _want[i + 1], L = lodFor(o, px, T);
      cost += L.pf.n / (L.far ? 3 : 1);
    }
    instDrawn = cost;
    if (cost <= budget) break;
    T *= 1.35;
  }
  instLods = [0, 0, 0, 0];
  instBegin(TM); instBegin(TS);
  // nearest first: what is drawn first hides what is behind it, and the graphics card can skip shading what is already hidden
  _order.length = 0; for (let i = 0; i < _want.length; i += 3) _order.push(i);
  _order.sort((a, b) => _want[a + 2] - _want[b + 2]);
  for (const i of _order) {
    const o = _want[i], px = _want[i + 1], d = _want[i + 2];
    if (px) { const L = lodFor(o, px, T); if (instPut(TM, L.pf, L.far ? 3 : 1, L.far ? 2.6 : 1, o)) instLods[L.far ? 3 : L.lod]++; }
    // the sun sees the coarse level (a soft shadow map cannot show finer), and only what can shade the ground round the eye
    if (SH_ON && d < SM_E * 1.1) { const p2 = PF[2][o.k][o.v]; if (d < 25) instPut(TS, p2, 1, 1, o); else instPut(TS, p2.dFar ? p2 : p2, 3, 2.6, o); }
  }
  instEnd(TM); instEnd(TS);
}
const _lod = { pf: null, lod: 2, far: false };
function lodFor(o, px, T) {
  const p2 = PF[2][o.k][o.v];
  _lod.pf = p2; _lod.lod = 2; _lod.far = px < T * 0.35;
  if (px > T) {
    const p1 = PF[1] && PF[1][o.k] && PF[1][o.k][o.v];
    if (p1 && p1.ready) { _lod.pf = p1; _lod.lod = 1; }
    const p0 = PF[0] && PF[0][o.k] && PF[0][o.k][o.v];
    if (px * LOD_SP[1] / LOD_SP[2] > T && p0 && p0.ready) { _lod.pf = p0; _lod.lod = 0; }
  }
  return _lod;
}
// ------------------------------------------------------------------ the ground and the grass, made on the graphics card every frame
// Nothing is baked or stored: rings of lattice points round the eye (finest at the feet), each vertex working out its own height,
// slope, colour and light from the same noise the walk uses. Spacing follows the art pixel size, so finer pixels get a finer ground
const GPU_GROUND = POINTS && Q.get('gground') !== '0';
const TERRAIN_GLSL = `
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
// The floating origin: positions on the graphics card are relative to RB (world = RB + rel; see rbSet). Noise is still worked out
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
uniform int gN, gLevels; uniform float gS0, gNear, cosHalf, gRange, cNear, cBand; uniform vec2 camFwd; uniform vec3 gp[14], cp[6];
// which point of which ring this vertex is: rings of N x N points centred on the eye, each twice as far apart as the last, each with the
// middle quarter left out (the finer ring covers it). Points sit on a fixed world lattice (jittered by a hash of where they are), so
// nothing swims as you move. Returns false if this point is not wanted: out of its ring, or plainly behind the eye
bool ringPoint(uint salt, out vec2 xz, out float sL, out ivec2 w, out int L) {
  int vid = gl_VertexID, per = gN * gN; L = vid / per;
  int r = vid - L * per, gi = r % gN, gj = r / gN, h4 = gN / 4, hm = gN / 2;
  if (L >= gLevels || (L > 0 && abs(gi - hm) < h4 && abs(gj - hm) < h4)) return false;
  sL = gS0 * exp2(float(L));
  // (RB is a whole number of every ring's steps: the lattice index of a point is its index from RB plus RB's own)
  ivec2 wr = ivec2(floor(camXZ / sL)) + ivec2(gi - hm, gj - hm);
  w = wr + rbK * int(round(${RB_G.toFixed(1)} / sL));
  vec2 jit = vec2(fhash(salt + uint(L) * 7u, w.x, w.y), fhash(salt + 99u + uint(L) * 7u, w.x, w.y)) - 0.5;
  xz = (vec2(wr) + 0.5 + jit * 0.8) * sL;
  vec2 rel = xz - camXZ; float dd = length(rel);
  if (dd > gRange) return false;
  if (dd > gNear + sL * 2.0 && dot(rel / dd, camFwd) < cosHalf) return false;
  return true;
}`;
function genVS(gen) {
  let v = VS(true, true, false, false);
  const a = v.indexOf('  // a solid splat: 8 numbers'), b0 = 'ex = kind == 14.0 ? p.y + m1.y : m1.y;', b = v.indexOf(b0) + b0.length;
  v = v.slice(0, a) + gen + v.slice(b);
  return v.replace('\nvoid main() {', TERRAIN_GLSL + '\nvoid main() {');
}
const TT_N = 1024, TT_S = 0.5, TT_STEP = 64, FLT_LIN = !!gl.getExtension('OES_texture_float_linear');
const ttRT = new THREE.WebGLRenderTarget(TT_N, TT_N, { type: FLT_LIN ? THREE.FloatType : THREE.HalfFloatType, format: THREE.RGBAFormat, depthBuffer: false,
  minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, generateMipmaps: false });
const ttFarRT = new THREE.WebGLRenderTarget(TT_N, TT_N, { type: FLT_LIN ? THREE.FloatType : THREE.HalfFloatType, format: THREE.RGBAFormat, depthBuffer: false,
  minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, generateMipmaps: false });
const G_U = { terrTex: { value: ttRT.texture }, terrFar: { value: ttFarRT.texture }, gSeed: { value: 0 }, gN: { value: 256 }, gLevels: { value: 7 }, gS0: { value: 0.02 }, gNear: { value: 4 }, cosHalf: { value: 0 }, gRange: { value: 200 }, camFwd: { value: new THREE.Vector2(0, -1) }, gp: { value: Array.from({ length: 14 }, () => new THREE.Vector3()) } };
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
const GROUND = GPU_GROUND ? genDraw(`
  // ground: a flat dab on the lattice point, tilted to the slope, coloured as the bake coloured it, lit by the hour
  uint lw = 0u, mode = 0u; uvec4 B = uvec4(0u);
  vec2 xz; float sL; ivec2 gw; int L;
  if (!ringPoint(gSeed ^ 0x9e37u, xz, sL, gw, L)) { cull(); return; }
  bool farOut = length(xz - camXZ) > 225.0;   // (the fine terrain texture reaches 224 m at its nearest edge; past it, the coarse one)
  vec4 T0 = farOut ? terrF(xz) : terr(xz);
  float ge = farOut ? max(sL * 0.5, 4.0) : max(sL * 0.5, 0.5);
  float y = T0.x;
  float hx = farOut ? terrF(xz + vec2(ge, 0.0)).x - terrF(xz - vec2(ge, 0.0)).x : terr(xz + vec2(ge, 0.0)).x - terr(xz - vec2(ge, 0.0)).x;
  float hz = farOut ? terrF(xz + vec2(0.0, ge)).x - terrF(xz - vec2(0.0, ge)).x : terr(xz + vec2(0.0, ge)).x - terr(xz - vec2(0.0, ge)).x;
  vec3 nrm = normalize(vec3(-hx / (2.0 * ge), 1.0, -hz / (2.0 * ge)));
  float slope = 1.0 - nrm.y, dn = T0.y, wet = T0.z;
  vec3 base = dn > 0.5 ? mix(gp[0], gp[1], wet) : mix(gp[1], gp[2], wet + 0.2 * (1.0 - dn));
  if (slope > 0.18) base = mix(base, gp[3], min(1.0, (slope - 0.18) * 4.0));
  if (wet < 0.32) base = mix(base, gp[4], (0.32 - wet) * 2.0);
  // what a close look finds: patches of tone, leaf litter and twigs under the trees, the odd pebble in the open, little bumps that catch the light
  float fine = vnoiseK(gSeed ^ 0x1234u, xz, ${NOISE_K.GF}, vec2(0.0)), fine2 = vnoiseK(gSeed ^ 0x4321u, xz, ${NOISE_K.GF}, vec2(5.3)), grain = fhash(gSeed ^ 0x2468u, gw.x, gw.y);
  base *= 0.84 + 0.3 * fine + (grain - 0.5) * 0.12;
  if (grain < 0.2 * dn * smoothstep(0.3, 0.7, fine2)) base = mix(gp[10], gp[11], fine) * (0.9 + 0.3 * grain);
  else if (grain > 0.988 - 0.03 * slope) base = mix(gp[12], gp[13], fine);
  nrm = normalize(nrm + vec3(fine - 0.5, 0.0, fine2 - 0.5) * 0.45);
  p = vec3(xz.x, y, xz.y);
  float sl = dot(nrm, sunDir), sn = sl > 0.0 ? sl * shadowAt(p + nrm * 0.12, 1.0 + 3.0 * (1.0 - sl)) : 0.0;
  float am = (0.5 + (fhash(gSeed ^ 0x51u, gw.x, gw.y) - 0.5) * 0.06) * (1.0 - 0.3 * smoothstep(0.35, 1.0, dn));   // (less sky under the thick of the wood)
  col = base * (am * ambCol + sunK * sn * sunCol);
  al = 1.0; kind = 0.0; noFog = false;
  float gr = sL * 0.62, gt = min(0.03, sL * 0.1);
  mat3 Sg0 = mat3(gr * gr) + (gt * gt - gr * gr) * outerProduct(nrm, nrm);
  d1 = vec3(Sg0[0][0], Sg0[0][1], Sg0[0][2]); d2 = vec3(Sg0[1][1], Sg0[1][2], Sg0[2][2]);
  ph = 0.0; sp = 0.0; rg = 0.0; ex = 0.0;`, G_U) : null;
const GRASS = GPU_GROUND ? genDraw(`
  // grass: a thin swaying needle on its lattice point, fewer in the thick of the wood; in the open, now and then a flower
  uint lw = 0u, mode = 0u; uvec4 B = uvec4(0u);
  vec2 xz; float sL; ivec2 gw; int L;
  if (!ringPoint(gSeed ^ 0x6a09u, xz, sL, gw, L)) { cull(); return; }
  vec4 T0 = terr(xz);
  float dn = T0.y, g0 = fhash(gSeed ^ 0x3c6eu, gw.x, gw.y), g1 = fhash(gSeed ^ 0xbb67u, gw.x, gw.y), g2 = fhash(gSeed ^ 0xa54fu, gw.x, gw.y);
  // clumps and worn bare places (a slow noise), thinner still in the thick of the wood
  float tuft = T0.w, keep = smoothstep(0.38, 0.62, tuft) * (1.0 - dn * 0.8);
  if (g0 > keep) { cull(); return; }
  float y = T0.x, hgt = (0.1 + 0.22 * g1) * (0.5 + keep) * (1.0 + float(L) * 0.25);
  bool flower = dn < 0.35 && g2 < 0.05 && tuft > 0.5;
  vec3 ax = normalize(vec3((g1 - 0.5) * 0.3, 1.0, (g2 - 0.5) * 0.3));
  vec3 base = flower ? gp[6 + int(g1 * 3.99)] : mix(gp[2], gp[5], g2);
  p = vec3(xz.x, y + hgt * (flower ? 0.7 : 0.5), xz.y);
  float sn = max(sunDir.y, 0.0) * shadowAt(p, 2.0), am = flower ? 0.8 : 0.88 * (1.0 - 0.25 * smoothstep(0.35, 1.0, dn));
  col = base * (am * ambCol + (flower ? 0.5 : 0.6) * sunK * sn * sunCol);
  al = 1.0; kind = 14.0; noFog = false;
  float wd = flower ? 0.07 : max(0.035, sL * 0.22), ln = flower ? 0.07 : hgt * 0.55;
  mat3 Sg0 = mat3(wd * wd) + (ln * ln - wd * wd) * outerProduct(ax, ax);
  d1 = vec3(Sg0[0][0], Sg0[0][1], Sg0[0][2]); d2 = vec3(Sg0[1][1], Sg0[1][2], Sg0[2][2]);
  ph = g0 * 6.28; sp = 1.6; rg = 0.25; ex = y;`, GRASS_U) : null;
if (GROUND) GROUND.m.material.uniforms.holeMode = { value: 1 };
if (GRASS) GRASS.m.material.uniforms.holeMode = { value: 2 };
// ------------------------------------------------------------------ the far wood
/* Real trees (prefab copies) stand only in the squares round the eye, about 100 m out. Past them the wood is a canopy grown here on
   the graphics card, on rings like the grass's: each lattice point where the wood is thick enough is a crown, a pine (tall, dark) or
   a broadleaf (round, lighter), as big as the ring's spacing so that far off the crowns close into a carpet. It takes over from the
   real trees through a dithered band, and reaches as far as the coarse terrain texture (about 1.75 km). */
const CANOPY_U = Object.assign({}, G_U, { gN: { value: 96 }, gLevels: { value: 5 }, gS0: { value: rbSnap(3, 4) }, gRange: { value: +(Q.get('crange') || 1750) },
  cNear: { value: RADIUS * CELL + 10 }, cBand: { value: 40 }, cp: { value: Array.from({ length: 6 }, () => new THREE.Vector3(0.2, 0.35, 0.2)) } });
const CANOPY = GPU_GROUND && !Q.has('nocanopy') ? genDraw(`
  uint lw = 0u, mode = 0u; uvec4 B = uvec4(0u);
  vec2 xz; float sL; ivec2 gw; int L;
  if (!ringPoint(gSeed ^ 0x7f4au, xz, sL, gw, L)) { cull(); return; }
  float dd = length(xz - camXZ), h0 = fhash(gSeed ^ 0x51edu, gw.x, gw.y), h1 = fhash(gSeed ^ 0x2b7eu, gw.x, gw.y), h2 = fhash(gSeed ^ 0x9a3fu, gw.x, gw.y);
  if (dd < cNear + h0 * cBand) { cull(); return; }   // (the real trees stand here)
  vec4 T0 = dd > 225.0 ? terrF(xz) : terr(xz);
  float dn = T0.y;
  // about one crown to 25 square metres in the thick of the wood; where the spacing is wider than that, one to every point
  if (dn < 0.08 || h1 > dn * min(1.0, sL * sL / 25.0) * 1.25) { cull(); return; }
  bool pine = h2 < 0.45;
  float th = (pine ? 9.0 : 7.0) + 5.0 * h0, cr = max(pine ? 1.7 : 2.4, sL * 0.6) * (0.8 + 0.4 * h2), cv = pine ? max(cr * 1.5, th * 0.35) : cr * 0.8;
  p = vec3(xz.x, T0.x + th * (pine ? 0.5 : 0.72), xz.y);
  vec3 base = pine ? mix(cp[3], cp[4], h0 * 0.8) : mix(cp[0], cp[2], h0);
  base *= 0.9 + 0.2 * h1;
  vec3 nrm = normalize(vec3(h1 - 0.5, 1.1, h2 - 0.5));
  float sl = dot(nrm, sunDir), sn = sl > 0.0 ? sl : 0.0;
  col = base * (0.62 * ambCol + 0.8 * sunK * sn * sunCol);
  al = 1.0; kind = 0.0; noFog = false;
  d1 = vec3(cr * cr, 0.0, 0.0); d2 = vec3(cv * cv, 0.0, cr * cr);
  ph = 0.0; sp = 0.0; rg = 0.0; ex = 0.0;`.replace('uniform int gN', 'uniform int gN'), CANOPY_U) : null;
// the terrain texture: 512 m round the eye, kept as a ring buffer; walking on only works out the strips that come into it
const TT_U = { gSeed: { value: 0 }, org: { value: new THREE.Vector2() }, om: { value: new THREE.Vector2() }, tsz: { value: 0.5 }, rbK: U.rbK, rgK: U.rgK, rbF: U.rbF, rgF: U.rgF, ttON: U.ttON, ttOF: U.ttOF, nI: U.nI, nF: U.nF, nS: U.nS };
const ttScene = new THREE.Scene();
ttScene.add(Object.assign(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.RawShaderMaterial({
  glslVersion: THREE.GLSL3, uniforms: TT_U, depthTest: false, depthWrite: false,
  vertexShader: 'in vec3 position; void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }',
  fragmentShader: 'precision highp float; precision highp int;\n' + TERRAIN_GLSL.slice(0, TERRAIN_GLSL.indexOf('uniform int gN')) + `
uniform vec2 org, om; uniform float tsz; out vec4 o;
void main() {
  ivec2 t = ivec2(gl_FragCoord.xy), d = (t - ivec2(om) + 1024) % 1024;
  vec2 q = (org + vec2(d)) * tsz;
  o = vec4(groundH(q), forestDensity(q), fbmK(gSeed ^ 0x4e1u, q, ${NOISE_K.TW}, 2), fbmK(gSeed ^ 0x77d1u, q, ${NOISE_K.TG}, 2));
}`
})), { frustumCulled: false }));
window.__ttmat = ttScene.children[0].material; window.__rend = renderer; window.__tt = () => [ttRT, TT_NEAR];
const tmod = (a, n) => ((a % n) + n) % n;
// a ring-buffered terrain texture round the eye: when the eye has moved a step, only the strips that came into it are worked out
function ttKeep(st) {
  const cx = Math.floor(camera.position.x / st.sz), cz = Math.floor(camera.position.z / st.sz);
  const nx = Math.floor((cx - TT_N / 2) / TT_STEP) * TT_STEP, nz = Math.floor((cz - TT_N / 2) / TT_STEP) * TT_STEP;
  if (st.o && st.seed === seed && nx === st.o[0] && nz === st.o[1]) return;
  const rects = [];
  if (!st.o || st.seed !== seed || Math.abs(nx - st.o[0]) >= TT_N || Math.abs(nz - st.o[1]) >= TT_N) rects.push([0, 0, TT_N, TT_N]);
  else {
    const span = (a0, a1, isX) => { for (let a = a0; a < a1;) { const t = tmod(a, TT_N), len = Math.min(a1 - a, TT_N - t); rects.push(isX ? [t, 0, len, TT_N] : [0, t, TT_N, len]); a += len; } };
    if (nx > st.o[0]) span(st.o[0] + TT_N, nx + TT_N, true); else if (nx < st.o[0]) span(nx, st.o[0], true);
    if (nz > st.o[1]) span(st.o[1] + TT_N, nz + TT_N, false); else if (nz < st.o[1]) span(nz, st.o[1], false);
  }
  st.o = [nx, nz]; st.seed = seed;
  TT_U.org.value.set(nx - RB.x / st.sz, nz - RB.z / st.sz); TT_U.om.value.set(tmod(nx, TT_N), tmod(nz, TT_N)); TT_U.gSeed.value = seed >>> 0; TT_U.tsz.value = st.sz;
  for (const r of rects) { st.rt.scissor.set(r[0], r[1], r[2], r[3]); st.rt.scissorTest = true; renderer.setRenderTarget(st.rt); renderer.render(ttScene, postCam); }
  st.rt.scissorTest = false;
}
const TT_NEAR = { rt: ttRT, sz: TT_S, o: null, seed: -1 }, TT_FAR = { rt: ttFarRT, sz: 4, o: null, seed: -1 };
function ttUpdate() {
  if (!GROUND) return;
  ttKeep(TT_NEAR); ttKeep(TT_FAR);
}
// ------------------------------------------------------------------ monoliths: the cities' buildings, grown on the graphics card from a list of boxes
// Each box gets a splat spacing from its distance (finer near, coarser far), and so a count of splats per face; one draw covers them all
const MONO_GEN = `
  // a tile of a monolith's face: which tile (a chunk table, as for prefab copies), which splat on it, its colour from the building's
  // material and features (floors, windows lit at night, fins, streaks, moss low down), lit by the hour. Tiles near the eye are small
  // and finely spaced, so a wall in front of you is crisp; the rest of the building stays coarse
  uint lw = 0u, mode = 0u; uvec4 B = uvec4(0u);
  int vid = gl_VertexID, ch = vid >> 8, kq = vid & 255;
  uint own = texelFetch(monoChunk, ivec2(ch & 1023, ch >> 10), 0).r;
  if (kq > int(own >> 24u)) { cull(); return; }
  int ii = int(own & 4095u), j = int((own >> 12u) & 4095u) * 256 + kq;
  vec4 t0 = texelFetch(monoInst, ivec2(0, ii), 0), t1 = texelFetch(monoInst, ivec2(1, ii), 0), t2 = texelFetch(monoInst, ivec2(2, ii), 0);
  vec4 t3 = texelFetch(monoInst, ivec2(3, ii), 0), t4 = texelFetch(monoInst, ivec2(4, ii), 0), t5 = texelFetch(monoInst, ivec2(5, ii), 0);
  float msp = t3.x, mspV = t5.z, H = t3.w, style = t0.w, bid = t5.x, fidx = t5.y;
  int nu = max(1, int(ceil(t3.y - 1e-4))), ua = j % nu, va = j / nu;   // (rounded up, as the CPU did)
  bool top = t4.w > 0.5 && t4.w < 1.5, bot = t4.w > 1.5;   // (a roof, or the underside of a bridge)
  // a little jitter keeps the grid from showing, not so much that a flat wall turns lumpy
  float jx = fhash(uint(bid) * 7919u + uint(fidx), ua + int(t1.w / msp), va) - 0.5, jy = fhash(uint(bid) * 104729u + uint(fidx), ua, va + int(t2.w / mspV)) - 0.5;
  float du = (float(ua) + 0.5 + jx * 0.3) * msp, dv = (float(va) + 0.5 + jy * 0.3) * mspV;   // (each way spaced for how long it looks)
  if (du > t3.y * msp + 1e-3 || dv > t3.z * mspV + 1e-3) { cull(); return; }
  float along = t1.w + du, y = top ? H : bot ? 0.0 : t2.w + dv;
  p = t0.xyz + t1.xyz * du + t2.xyz * dv;
  if (offView(p, max(3.0, 2.0 * max(msp, mspV)))) { cull(); return; }
  vec3 nrm = t4.xyz;
  bool ruined = mod(style, 8.0) >= 3.5, plain = mod(style, 16.0) >= 7.5;
  float mat = mod(style, 4.0), bseed = fract(bid * 0.6180339);
  bool rubble = false;
  if (ruined) {   // a ruined top: broken off in a ragged line, its roof gone
    float rm = min(H * 0.3, 45.0);
    if (top) {
      // what is left of the floors inside: a heap of rubble and broken slabs a little way down inside the ragged walls (never a
      // view straight down an empty shaft). Lumpy, so it catches the light; walking stands on it at about H - 0.6 rm (see boxSdf)
      float n1 = vnoise(uint(bid) * 17u + 3u, vec2(along, dv) * 0.18), n2 = vnoise(uint(bid) * 23u + 9u, vec2(along, dv) * 0.6);
      p.y -= rm * 0.6 + (n1 - 0.5) * 1.6 + (n2 - 0.5) * 0.5;
      nrm = normalize(vec3(n2 - 0.5, 1.3, vnoise(uint(bid) * 29u + 1u, vec2(along, dv) * 0.6) - 0.5));
      rubble = true;
    } else {
      float jag = (vnoise(uint(bid) * 31u + uint(fidx) * 5u + 5u, vec2(along * 0.08, 0.0)) * 0.8 + 0.2) * rm;
      if (y > H - jag) { cull(); return; }
    }
  }
  vec3 alb = mat < 0.5 ? vec3(0.42, 0.41, 0.39) : mat < 1.5 ? vec3(0.55, 0.47, 0.36) : mat < 2.5 ? vec3(0.17, 0.17, 0.19) : vec3(0.70, 0.69, 0.65);
  alb *= 0.9 + 0.2 * bseed;
  float lit = 0.0;
  if (rubble) {   // broken concrete in chunks, dark gaps between them, moss and the odd sapling getting in
    float ch = fhash(uint(bid) * 61u, int(floor(along * 1.3)), int(floor(dv * 1.3))), gp = vnoise(uint(bid) + 91u, vec2(along, dv) * 1.1);
    alb *= 0.55 + 0.45 * ch;
    if (gp < 0.28) alb *= 0.45;
    alb = mix(alb, vec3(0.13, 0.2, 0.08), smoothstep(0.55, 0.85, vnoise(uint(bid) + 3u, vec2(along, dv) * 0.12)) * 0.8);
  } else if (plain) {   // a ledge, a hut, a mast: bare stone, darker underneath where the rain doesn't wash it
    alb *= (0.84 + 0.2 * vnoise(uint(bid) + 77u, vec2(along * 0.35, y * 0.2))) * (top ? 1.0 : 0.92);
    if (top) alb = mix(alb, vec3(0.13, 0.19, 0.08), 0.35 * vnoise(uint(bid) + 3u, vec2(along, t2.w + dv) * 0.3));
  } else if (!top) {
    float streak = vnoise(uint(bid) + 77u, vec2(along * 0.35, y * 0.015));
    alb *= 0.8 + 0.28 * streak;                                   // rain streaks down the faces
    alb *= 0.94 + 0.12 * vnoise(uint(bid) + 41u, vec2(along * 1.7, y * 1.7));   // the grain of the stone, close up
    if (fract(y / 4.2) < 0.06) alb *= 0.7;                        // a floor line every 4.2 m
    if (bseed < 0.55) {                                           // windowed: rows of tall dark glass in deep frames
      float wu = fract(along / 3.4), wv = fract(y / 4.2);
      if (wu > 0.18 && wu < 0.82 && wv > 0.25 && wv < 0.85 && y > 5.0) {
        alb = vec3(0.05, 0.06, 0.08) + skyHor * 0.1;
        float wh = fhash(uint(bid) * 13u + uint(fidx), int(floor(along / 3.4)), int(floor(y / 4.2)));
        if (wh > 0.86 - 0.08 * nightVis) lit = nightVis;           // and at night, some of them lit
      } else if ((wu > 0.14 && wu < 0.86) && (wv > 0.21 && wv < 0.89) && y > 5.0) alb *= 0.6;   // the frame's reveal
    } else if (fract(along / 6.0) < 0.12) alb *= 0.68;             // blank: deep vertical fins
    float moss = sm01(9.0, 0.0, y) * vnoise(uint(bid) + 9u, vec2(along * 0.4, y * 0.3));
    alb = mix(alb, vec3(0.12, 0.2, 0.07), clamp(moss * 1.4, 0.0, 0.85));   // growth up the foot
    // vines down from the top: curtains in some places, a few long strands, each strand frayed at its end
    float curtain = vnoise(uint(bid) + 123u, vec2(along * 0.06, 0.0)), strand = fhash(uint(bid) * 31u + uint(fidx), int(floor(along / 0.9)), 0);
    float vlen = min(H, 70.0) * (curtain * curtain * 0.9 + (strand > 0.93 ? 0.6 : 0.0)) * (0.55 + 0.45 * strand);
    float hang = (ruined ? H - min(H * 0.3, 45.0) : H) - y;
    if (bseed > 0.25 && hang > 0.0 && hang < vlen * (0.75 + 0.5 * vnoise(uint(bid) + 9u, vec2(along * 1.1, y * 0.15)))) {
      float leaf = vnoise(uint(bid) + 55u, vec2(along * 2.2, y * 1.6));
      alb = mix(vec3(0.07, 0.14, 0.05), vec3(0.2, 0.3, 0.1), leaf);
    }
  } else alb = mix(alb, vec3(0.13, 0.19, 0.08), 0.45 * vnoise(uint(bid) + 3u, vec2(along, t2.w + dv) * 0.12));   // roofs gone to moss
  float sl = dot(nrm, sunDir), sn = sl > 0.0 ? sl * shadowAt(p + nrm * 0.3, 1.0 + 3.0 * (1.0 - sl)) : 0.0;
  float am = 0.8 * (0.55 + 0.45 * sm01(0.0, 25.0, y));
  col = alb * (am * ambCol + sunK * sn * sunCol) + lit * vec3(1.0, 0.78, 0.45) * 0.9;
  al = 1.0; kind = 0.0; noFog = false;
  // a flat dab lying on the wall, stretched each way to its spacing: wide enough to close the gaps between neighbours, no wider
  float gu = msp * 0.62, gv = mspV * 0.62, gt = min(msp, mspV) * 0.05;
  mat3 Sg0 = gu * gu * outerProduct(t1.xyz, t1.xyz) + gv * gv * outerProduct(t2.xyz, t2.xyz) + gt * gt * outerProduct(nrm, nrm);
  d1 = vec3(Sg0[0][0], Sg0[0][1], Sg0[0][2]); d2 = vec3(Sg0[1][1], Sg0[1][2], Sg0[2][2]);
  ph = 0.0; sp = 0.0; rg = 0.0; ex = 0.0;`;
const MONO = (() => {
  const T = makeTable();
  const U2 = { monoInst: { value: T.tex }, monoChunk: { value: T.ctex } };
  let v = genVS(MONO_GEN);
  v = v.replace('\nvoid main() {', '\nuniform highp sampler2D monoInst; uniform highp usampler2D monoChunk;\nvoid main() {');
  const mat = new THREE.RawShaderMaterial({
    glslVersion: THREE.GLSL3, uniforms: Object.assign({}, U, { base: { value: 0 }, stride: { value: 1 }, grow: { value: 1 }, origin: { value: new THREE.Vector3() }, isSky: { value: 0 }, rampBase: { value: 0 } }, G_U, U2),
    vertexShader: v, fragmentShader: FS_SOLID_PT, depthTest: true, depthWrite: true, blending: THREE.NoBlending
  });
  const m = new THREE.Points(T.geo, mat);
  m.frustumCulled = false; m.matrixAutoUpdate = false; m.layers.set(1); m.visible = false;
  splatScene.add(m);
  return { T, m, boxes: [], drawn: 0, age: 99, last: new Float64Array(5) };
})();
function monoBoxesNear(x, z, reach) {   // every monolith within reach: [cx, baseY, cz, hx, H, hz, yaw, style]
  const out = [], cc = Math.floor(x / 1400), cz = Math.floor(z / 1400), n = Math.ceil(reach / 1400) + 1;
  for (let dz = -n; dz <= n; dz++) for (let dx = -n; dx <= n; dx++) {
    const s = citySite(seed, cc + dx, cz + dz);
    if (s && Math.hypot(s[0] - x, s[1] - z) < reach + s[2]) for (const b of cityBlocks(seed, s)) out.push(b);
  }
  return out;
}
const citySite = globalThis.citySite, cityBlocks = globalThis.cityBlocks, biomeAt = globalThis.biomeAt, biomeW = globalThis.biomeW, BIOMES = globalThis.BIOMES;
const _bwH = [];
function biomeLabel() {   // where you are: the biome you stand in, and the next one if you are in the borderland
  const i = biomeAt(seed, camera.position.x, camera.position.z, _bwH), o = _bwH.map((w, k) => [w, k]).sort((a, b) => b[0] - a[0]);
  let nm = BIOMES[i].name;
  if (BIOMES[i].id === 'city') { const cn = globalThis.cityNear(seed, camera.position.x, camera.position.z); if (cn) { const g = globalThis.cityGenome(seed, cn); nm += ' [' + g.kind + ', ' + g.sky + ' skyline, ' + g.core + ']'; } }
  return nm + (o[1] && o[1][0] > 0.2 ? ' (edging into ' + BIOMES[o[1][0] > 0 ? o[1][1] : i].name + ')' : '');
}
const _ms = new THREE.Sphere(), _ts = new THREE.Sphere();
/* Each visible face of each monolith is cut into tiles, finer where the eye is closer (a quadtree on the face: a tile is split while it
   is bigger than about half its distance from the eye); each tile is spaced at about 1.5 art pixels at its own distance, down to 4 cm.
   A tile is a row of the table: corner, the two directions across it (with where it starts on its face), spacing and counts, the face's
   normal, which building and which face. Faces turned away from the eye are left out. */
const MONO_FACES = [   // in the building's own frame: corner, across (u), up or across (v), normal, top?
  (hx, H, hz) => [[hx, 0, -hz], [0, 0, 1], 2 * hz, [0, 1, 0], H, [1, 0, 0], 0],
  (hx, H, hz) => [[-hx, 0, hz], [0, 0, -1], 2 * hz, [0, 1, 0], H, [-1, 0, 0], 0],
  (hx, H, hz) => [[hx, 0, hz], [-1, 0, 0], 2 * hx, [0, 1, 0], H, [0, 0, 1], 0],
  (hx, H, hz) => [[-hx, 0, -hz], [1, 0, 0], 2 * hx, [0, 1, 0], H, [0, 0, -1], 0],
  (hx, H, hz) => [[-hx, H, -hz], [1, 0, 0], 2 * hx, [0, 0, 1], 2 * hz, [0, 1, 0], 1],
  (hx, H, hz) => [[-hx, 0, hz], [1, 0, 0], 2 * hx, [0, 0, -1], 2 * hz, [0, -1, 0], 2]   // (underneath: only for a box held up off the ground)
];
function updateMonoliths() {
  const cp = camera.position, rot = camera.rotation, L = MONO.last;
  const moved = Math.abs(cp.x - L[0]) + Math.abs(cp.y - L[1]) + Math.abs(cp.z - L[2]) > 0.4 || Math.abs(rot.y - L[3]) + Math.abs(rot.x - L[4]) > 0.03;
  if (!moved && ++MONO.age < 20) return;
  MONO.age = 0; L[0] = cp.x; L[1] = cp.y; L[2] = cp.z; L[3] = rot.y; L[4] = rot.x;
  _pm.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse); _fr.setFromProjectionMatrix(_pm);
  const T = MONO.T, focal = U.focal.value, list = monoBoxesNear(cp.x, cp.z, 3200);
  instBegin(T); MONO.drawn = 0;
  let full = false;
  const emit = (b, bi, fi, C, Uw, Vw, N, isTop, u0, v0, lu, lv, d) => {
    let sp = Math.max(0.04, d * 1.5 / focal);
    // a face seen aslant looks short across one way: space the splats for how long each way looks (the least foreshortened point
    // of the tile decides, so nothing is ever spaced wider than it looks)
    let fu = 0.2, fv = 0.2;
    for (let k = 0; k < 5; k++) {
      const a = k === 4 ? Math.max(u0, Math.min(u0 + lu, (cp.x - C[0]) * Uw[0] + (cp.y - C[1]) * Uw[1] + (cp.z - C[2]) * Uw[2])) : u0 + (k & 1) * lu;
      const bq = k === 4 ? Math.max(v0, Math.min(v0 + lv, (cp.x - C[0]) * Vw[0] + (cp.y - C[1]) * Vw[1] + (cp.z - C[2]) * Vw[2])) : v0 + (k >> 1) * lv;
      const px = C[0] + Uw[0] * a + Vw[0] * bq - cp.x, py = C[1] + Uw[1] * a + Vw[1] * bq - cp.y, pz = C[2] + Uw[2] * a + Vw[2] * bq - cp.z, il = 1 / Math.max(1e-6, Math.hypot(px, py, pz));
      const cu = (px * Uw[0] + py * Uw[1] + pz * Uw[2]) * il, cv = (px * Vw[0] + py * Vw[1] + pz * Vw[2]) * il;
      fu = Math.max(fu, Math.sqrt(Math.max(0, 1 - cu * cu))); fv = Math.max(fv, Math.sqrt(Math.max(0, 1 - cv * cv)));
    }
    let spU = sp / fu, spV = sp / fv;
    let nu = Math.max(1, Math.ceil(lu / spU)), nv = Math.max(1, Math.ceil(lv / spV));
    while (nu * nv > 60000) { spU *= 1.3; spV *= 1.3; nu = Math.max(1, Math.ceil(lu / spU)); nv = Math.max(1, Math.ceil(lv / spV)); }
    // (a tile wholly out of view is left out: close under a tower, most of it is above the screen)
    _ts.center.set(C[0] + Uw[0] * (u0 + lu / 2) + Vw[0] * (v0 + lv / 2), C[1] + Uw[1] * (u0 + lu / 2) + Vw[1] * (v0 + lv / 2), C[2] + Uw[2] * (u0 + lu / 2) + Vw[2] * (v0 + lv / 2));
    _ts.radius = Math.hypot(lu, lv) / 2 + 2 + 0.07 * _ts.center.distanceTo(cp);   // (slack for turning before the table is next rebuilt)
    if (!_fr.intersectsSphere(_ts)) return;
    const tot = nu * nv, ch = Math.ceil(tot / 256);
    if (T.n >= INST_MAX || T.ch + ch > CHUNK_W * CHUNK_H) { full = true; return; }
    const q = T.n * 32, R = T.rows;
    R[q] = C[0] + Uw[0] * u0 + Vw[0] * v0 - RB.x; R[q + 1] = C[1] + Uw[1] * u0 + Vw[1] * v0; R[q + 2] = C[2] + Uw[2] * u0 + Vw[2] * v0 - RB.z; R[q + 3] = b[7];
    R[q + 4] = Uw[0]; R[q + 5] = Uw[1]; R[q + 6] = Uw[2]; R[q + 7] = u0;
    R[q + 8] = Vw[0]; R[q + 9] = Vw[1]; R[q + 10] = Vw[2]; R[q + 11] = v0;
    R[q + 12] = spU; R[q + 13] = lu / spU; R[q + 14] = lv / spV; R[q + 15] = b[4];
    R[q + 16] = N[0]; R[q + 17] = N[1]; R[q + 18] = N[2]; R[q + 19] = isTop;
    R[q + 20] = bi; R[q + 21] = fi; R[q + 22] = spV;
    for (let c = 0; c < ch; c++) T.owner[T.ch + c] = (T.n | (c << 12) | ((Math.min(256, tot - c * 256) - 1) << 24)) >>> 0;
    T.ch += ch; T.n++; MONO.drawn += tot;
  };
  // nearest buildings first, so if the table fills it is the far ones that go
  const vis = [];
  for (let bi = 0; bi < list.length; bi++) {
    const b = list[bi];
    _ms.center.set(b[0], b[1] + b[4] / 2, b[2]); _ms.radius = Math.hypot(b[3], b[4] / 2, b[5]);
    if (_fr.intersectsSphere(_ms)) vis.push([_ms.center.distanceTo(cp) - _ms.radius, bi]);
  }
  vis.sort((a, b) => a[0] - b[0]);
  for (const [, bi] of vis) {
    if (full) break;
    const b = list[bi], [cx, by, cz, hx, H, hz, yaw, style] = b, co = Math.cos(yaw), si = Math.sin(yaw);
    const W = v => [co * v[0] + si * v[2], v[1], -si * v[0] + co * v[2]];   // the building's frame to the world's
    const bid = (Math.abs(Math.round(cx * 7.1 + cz * 13.7 + by)) % 100000) + 1;
    for (let fi = 0, nf = style >= 16 ? 6 : 5; fi < nf; fi++) {
      const [c0, u, lu, v, lv, n, isTop] = MONO_FACES[fi](hx, H, hz);
      const C = W(c0), Uw = W(u), Vw = W(v), N = W(n);
      C[0] += cx; C[1] += by; C[2] += cz;
      // a face turned away is not seen (unless the top is broken open, when the inside of the far walls shows)
      if (style % 8 < 4 && (cp.x - C[0]) * N[0] + (cp.y - C[1]) * N[1] + (cp.z - C[2]) * N[2] < 0) continue;
      const split = (u0, v0, a, bb) => {
        // the eye's nearest point on this tile
        const ex = cp.x - C[0], ey = cp.y - C[1], ez = cp.z - C[2];
        const pu = Math.max(u0, Math.min(u0 + a, ex * Uw[0] + ey * Uw[1] + ez * Uw[2])), pv = Math.max(v0, Math.min(v0 + bb, ex * Vw[0] + ey * Vw[1] + ez * Vw[2]));
        const qx = C[0] + Uw[0] * pu + Vw[0] * pv, qy = C[1] + Uw[1] * pu + Vw[1] * pv, qz = C[2] + Uw[2] * pu + Vw[2] * pv;
        const d = Math.max(1, Math.hypot(cp.x - qx, cp.y - qy, cp.z - qz));
        if (Math.max(a, bb) > Math.max(4, d * 0.6)) {
          if (a >= bb) { split(u0, v0, a / 2, bb); split(u0 + a / 2, v0, a / 2, bb); }
          else { split(u0, v0, a, bb / 2); split(u0, v0 + bb / 2, a, bb / 2); }
          return;
        }
        emit(b, bid, fi, C, Uw, Vw, N, isTop, u0, v0, a, bb, d);
      };
      split(0, 0, lu, lv);
    }
  }
  instEnd(T);
  MONO.m.visible = T.ch > 0;
}
// collision with a monolith: a turned box (distance outside, negative inside), for walking into walls and onto roofs
function boxSdf(b) {
  const [cx, by, cz, hx, H0, hz, yaw, style] = b, co = Math.cos(yaw), si = Math.sin(yaw);
  const H = style % 8 >= 4 && style % 16 < 8 ? H0 - Math.min(H0 * 0.3, 45) * 0.6 : H0, hy = H / 2;   // (a ruin stands only as high as its rubble)
  return (x, y, z) => {
    const dx = x - cx, dz = z - cz, u = co * dx - si * dz, v = si * dx + co * dz;
    const qx = Math.abs(u) - hx, qy = Math.abs(y - by - hy) - hy, qz = Math.abs(v) - hz;
    return Math.hypot(Math.max(qx, 0), Math.max(qy, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qy, qz), 0);
  };
}
function updateGround(pal) {
  if (!GROUND) return;
  if (pal) for (const D of [GROUND, GRASS]) [13, 14, 15, 17, 18, 16, 32, 33, 8, 28, 10, 11, 19, 20].forEach((pi, k) => D.U.gp.value[k].copy(hexv(pal[pi])));
  if (pal && CANOPY) [4, 5, 7, 0, 24, 25].forEach((pi, k) => CANOPY_U.cp.value[k].copy(hexv(pal[pi])));
  const cp = camera.position, above = cp.y - groundH(seed, cp.x, cp.z);
  // horizontal half-angle of the view, and a margin; the near ring is always kept (looking down, everything round the feet shows)
  const halfH = Math.atan(Math.tan(THREE.MathUtils.degToRad(PL.fov) / 2) * camera.aspect) + 0.35;
  for (const D of [GROUND, GRASS, CANOPY]) {
    if (!D) continue;
    D.U.gSeed.value = seed >>> 0;
    D.U.camFwd.value.set(-Math.sin(camera.rotation.y), -Math.cos(camera.rotation.y));
    D.U.cosHalf.value = Math.cos(Math.min(Math.PI, halfH));
    D.U.gNear.value = Math.max(4, above * 2.5);
    // as many rings as it takes to reach the haze (more from up among the islands)
    // (no farther than 220 m: the terrain texture reaches 224 m at its nearest edge)
    if (D === CANOPY) D.U.gLevels.value = Math.min(8, Math.ceil(Math.log2(D.U.gRange.value / (D.U.gN.value / 2 * D.U.gS0.value))) + 1);
    if (D === GROUND) { D.U.gRange.value = +(Q.get('grange') || 1900); D.U.gLevels.value = Math.min(14, Math.ceil(Math.log2(D.U.gRange.value / (D.U.gN.value / 2 * D.U.gS0.value))) + 1); }
    D.geo.setDrawRange(0, D.U.gN.value * D.U.gN.value * D.U.gLevels.value);
    D.m.visible = true;
  }
  // the finest spacing: about one and a half art pixels at a metre and a half (where your feet are), snapped so that RB's grid
  // holds a whole number of every ring's steps (then moving RB moves no lattice point)
  G_U.gS0.value = rbSnap(Math.max(0.012, 1.5 * 1.5 / U.focal.value), 13);
  GRASS_U.gS0.value = rbSnap(Math.max(0.09, G_U.gS0.value * 6), 4);
}
function dropDraw(m) {
  if (!m) return;
  splatScene.remove(m);
  SOLID.geo.instanceCount -= m.geometry.instanceCount;
  m.geometry.dispose();
}

// ------------------------------------------------------------------ the sun's view: every solid splat drawn as a round dot into a depth map
// (from above the eye along the light, an orthographic box a hundred metres across, redrawn every few frames: shadows that move with the hour)
const SM = +(Q.get('smres') || 2048), SM_E = +(Q.get('smsize') || 56), SH_ON = POINTS && Q.get('shadows') !== '0';
const smRT = new THREE.WebGLRenderTarget(SM, SM, { format: THREE.RedFormat, depthBuffer: true, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
smRT.depthTexture = new THREE.DepthTexture(SM, SM, THREE.UnsignedIntType);
smRT.depthTexture.compareFunction = THREE.LessEqualCompare;
smRT.depthTexture.minFilter = smRT.depthTexture.magFilter = THREE.LinearFilter;
U.shadowMap.value = smRT.depthTexture; U.shTexel.value = 1 / SM;
renderer.setRenderTarget(smRT); renderer.clear(true, true, false); renderer.setRenderTarget(null);   // (a shadow sampler must always have a real depth texture behind it)
const shCam = new THREE.OrthographicCamera(-SM_E, SM_E, SM_E, -SM_E, 1, 500);
const SH_U = { solidTex: U.solidTex, holes: U.holes, holeS: U.holeS, holeN: U.holeN, texW: U.texW, fat: U.fat, instTex: { value: TS.tex }, chunkTex: { value: TS.ctex }, base: { value: 0 }, stride: { value: 1 }, grow: { value: 1 }, origin: { value: new THREE.Vector3() }, isSky: { value: 0 }, sunVP: { value: new THREE.Matrix4() }, pxPerM: { value: SM / (2 * SM_E) }, shSkip: { value: +(Q.get('shskip') || 2) }, inst: { value: 0 } };
const SH_MAT = new THREE.RawShaderMaterial({
  glslVersion: THREE.GLSL3, uniforms: SH_U, depthTest: true, depthWrite: true, colorWrite: false, blending: THREE.NoBlending,
  vertexShader: /* glsl */ `
precision highp float; precision highp int; precision highp usampler2D;
in float idx; uniform usampler2D solidTex;
uniform highp sampler2D instTex; uniform highp usampler2D chunkTex;
// copy rows: [x y z yaw] [sx sy sz phase] [origin, base] [stride grow rampBase vertices] [first chunk]
bool pullCopy(out vec4 iA, out vec4 iB, out vec4 iC, out vec4 iD, out int j) {
  int vid = gl_VertexID, ch = vid >> 8;
  int ii = int(texelFetch(chunkTex, ivec2(ch & 1023, ch >> 10), 0).r);
  iA = texelFetch(instTex, ivec2(0, ii), 0); iB = texelFetch(instTex, ivec2(1, ii), 0);
  iC = texelFetch(instTex, ivec2(2, ii), 0); iD = texelFetch(instTex, ivec2(3, ii), 0);
  j = (ch - int(texelFetch(instTex, ivec2(4, ii), 0).x + 0.5)) * 256 + (vid & 255);
  return j < int(iD.w + 0.5);
} uniform int texW; uniform float base, stride, grow, isSky, pxPerM, fat, shSkip, inst; uniform vec3 origin; uniform mat4 sunVP;
uniform vec4 holes[24]; uniform float holeS[24]; uniform int holeN;
${HOLE_GLSL}
void main() {
  vec4 iA = vec4(0.0), iB = vec4(1.0), iC = vec4(0.0), iD = vec4(0.0); int jv = int(idx + 0.5);
  if (inst > 0.5 && !pullCopy(iA, iB, iC, iD, jv)) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  // (only every shSkip-th splat casts, a little bigger: shadows are soft at this size anyway, and this pass costs half as much)
  if (jv % int(shSkip + 0.5) != 0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  float bs = inst > 0.5 ? iC.w : base, sd = inst > 0.5 ? iD.x : stride, gr = inst > 0.5 ? iD.y : grow;
  vec3 org = inst > 0.5 ? iC.xyz : origin;
  int i = jv * int(sd + 0.5) + int(bs + 0.5), t = i * 2;
  uvec4 A = texelFetch(solidTex, ivec2(t % texW, t / texW), 0); t++;
  uvec4 B = texelFetch(solidTex, ivec2(t % texW, t / texW), 0);
  vec2 h0 = unpackHalf2x16(A.x), h1 = unpackHalf2x16(A.y), q0 = unpackHalf2x16(A.w);
  float c22 = unpackHalf2x16(B.x).x, r = sqrt(max(q0.x, max(q0.y, c22)) * fat * gr * shSkip) * 1.25;
  // glowing things, see-through things, the sky and specks too small to matter cast nothing
  // (and grass: a swaying splat whose pivot is just under it is a blade, not a crown)
  bool blade = ((A.z >> 24) & 15u) == 14u && unpackHalf2x16(B.w).y > -0.7;
  if (isSky > 0.5 || ((A.z >> 28) & 1u) == 1u || h1.y < 1.0 || r < 0.12 || blade) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  vec3 p = org + vec3(h0, h1.x);
  if (inst > 0.5) {
    float ic = cos(iA.w), is = sin(iA.w);
    p = mat3(ic * iB.x, 0.0, -is * iB.x, 0.0, iB.y, 0.0, is * iB.z, 0.0, ic * iB.z) * p + iA.xyz;
    r *= max(iB.x, max(iB.y, iB.z));
  }
  for (int h = 0; h < holeN; h++) { vec3 dv = p - holes[h].xyz; float rm = holes[h].w * ${CR_MAX.toFixed(2)}; if (dot(dv, dv) < rm * rm && length(dv) < crR(dv, holes[h].w, uint(holeS[h]))) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; } }
  gl_Position = sunVP * vec4(p, 1.0);
  gl_PointSize = clamp(2.0 * r * pxPerM, 1.0, 64.0);
}`,
  fragmentShader: `precision highp float; out vec4 o; void main() { vec2 c = gl_PointCoord * 2.0 - 1.0; if (dot(c, c) > 1.0) discard; o = vec4(1.0); }`
});
let smAge = 99;
const _x = new THREE.Vector3(), _y = new THREE.Vector3(), _c = new THREE.Vector3();
function shadowPass(centre, force) {
  U.shOn.value = SH_ON ? 1 : 0;
  if (!SH_ON || U.sunK.value < 0.02) return;
  if (++smAge < 4 && !force) return;   // (a few frames old is fine: the sun moves slowly and the box is snapped to its texels)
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
  SH_U.sunVP.value.multiplyMatrices(shCam.projectionMatrix, shCam.matrixWorldInverse).multiply(RBT);
  U.sunVP.value.copy(SH_U.sunVP.value);
  U.shBias.value = 0.3 / 499;
  splatScene.overrideMaterial = SH_MAT;
  PULL_SH.visible = TS.ch > 0;
  renderer.setRenderTarget(smRT);
  renderer.clear(false, true, false);
  renderer.render(splatScene, shCam);
  PULL_SH.visible = false;
  splatScene.overrideMaterial = null;
}

// ------------------------------------------------------------------ the hour: where the sun is, and what the light, sky and air are like
// Keyed on the sun's height. The golden key is the light the wood was first made in (relit by it, every splat comes back as it was baked).
const TOD = { t: Q.has('tod') ? +Q.get('tod') : 0.645, run: !Q.has('still'), len: +(Q.get('daylen') || 720) };
const WEST = new THREE.Vector3(-0.7, 0, -0.36).normalize(), SOUTHV = new THREE.Vector3(-WEST.z, 0, WEST.x);
const hx = h => [((h >> 16) & 255) / 255, ((h >> 8) & 255) / 255, (h & 255) / 255];
const LKEYS = [
  { e: -0.4, ambT: -0.19, k: 0.5, amb: [0.46, 0.54, 0.8], sunc: [0.55, 0.66, 1.0], tint: [0.78, 0.85, 1.08], sky: [0x0d1418, 0x16222a, 0x243252, 0x18203a, 0x0d1418], fog: 0x16222a, night: 1, shaft: 0, soft: [0.3, 0.34, 0.5] },
  { e: -0.06, ambT: -0.1, k: 0.15, amb: [0.62, 0.58, 0.72], sunc: [0.9, 0.55, 0.5], tint: [0.88, 0.8, 0.92], sky: [0x18203a, 0xa07e88, 0x7f7a94, 0x46597e, 0x243252], fog: 0x34466a, night: 0.7, shaft: 0.2, soft: [0.62, 0.55, 0.66] },
  { e: 0.16, ambT: -0.01, k: 0.95, amb: [0.92, 0.84, 0.82], sunc: [1.3, 0.8, 0.55], tint: [1.05, 0.95, 0.9], sky: [0x2b4440, 0xe0956e, 0xc4877a, 0x46597e, 0x243252], fog: 0x2b4440, night: 0.1, shaft: 1, soft: [0.95, 0.85, 0.85] },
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
  U.skyHor.value.copy(P.sky.value[1]).lerp(P.sky.value[2], 0.35);
}
const todLabel = () => { const m = Math.floor(TOD.t * 1440); return String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0') + (TOD.run ? '' : ' (held)'); };

// ------------------------------------------------------------------ low-resolution target with depth, and the finishing pass
let rt = null, rtPost = null;
const P = {
  tex: { value: null }, dep: { value: null }, lowRes: { value: new THREE.Vector2(1, 1) }, pal: { value: Array.from({ length: 96 }, () => new THREE.Vector3()) },
  palN: { value: 1 }, dith: { value: 0.035 }, pitch: { value: 0 }, tanHalf: { value: Math.tan(THREE.MathUtils.degToRad(FOVY) / 2) },
  sky: { value: Array.from({ length: 5 }, () => new THREE.Vector3()) }, line: { value: new THREE.Vector3() }, near: { value: 0.1 }, far: { value: 4000 },
  outline: { value: 1 }, ao: { value: 1 }, lut: { value: null }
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
})), { frustumCulled: false }));
function resize() {
  renderer.setSize(innerWidth, innerHeight);
  const W = Math.ceil(innerWidth / artPx), H = Math.ceil(innerHeight / artPx);
  if (rt) rt.dispose();
  if (rtPost) rtPost.dispose();
  rtPost = new THREE.WebGLRenderTarget(Math.ceil(innerWidth / artPx), Math.ceil(innerHeight / artPx), { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: false });
  rt = new THREE.WebGLRenderTarget(W, H, { type: THREE.HalfFloatType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: true });
  rt.depthTexture = new THREE.DepthTexture(W, H, THREE.UnsignedIntType);
  const th = Math.tan(THREE.MathUtils.degToRad(typeof PL !== 'undefined' ? PL.fov : FOVY) / 2);
  U.Wpx.value = W; U.Hpx.value = H; U.focal.value = H / 2 / th; U.tp.value = 1 / th; U.asp.value = W / H;
  P.lowRes.value.set(W, H); P.tex.value = rt.texture; P.dep.value = rt.depthTexture; BL.tex.value = rtPost.texture;
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
  U.Pm.value.copy(camera.projectionMatrix);
  if (typeof P !== 'undefined') P.tanHalf.value = th;
}
const post = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.RawShaderMaterial({
  glslVersion: THREE.GLSL3, uniforms: P, depthTest: false, depthWrite: false,
  vertexShader: `in vec3 position; out vec2 uv; void main(){ uv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
  fragmentShader: /* glsl */ `
precision highp float;
uniform sampler2D tex, dep, lut; uniform vec2 lowRes; uniform vec3 pal[96]; uniform int palN; uniform float dith, pitch, tanHalf, near, far, outline, ao;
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
  // nearest palette colour: looked up in a table of 64 x 64 x 64 colours made when the palette changes (not searched for each pixel)
  ivec3 qi = min(ivec3(clamp(c, 0.0, 1.0) * 63.0 + 0.5), ivec3(63));
  o = vec4(texelFetch(lut, ivec2(qi.r + (qi.b % 8) * 64, qi.g + (qi.b / 8) * 64), 0).rgb, 1.0);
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
  if (m.shift) { for (let i = sky; i < hi; i++) { pos[i * 3] -= m.shift[0]; pos[i * 3 + 2] -= m.shift[1]; } return; }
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
const _vrel = new THREE.Matrix4();
function requestSort() {
  if (sorting) return;
  const m = _vrel.copy(camera.matrixWorldInverse).multiply(RBT).elements, v = [m[2], m[6], m[10], m[14]];
  if (!softDirty && lastSortView && Math.abs(v[0] - lastSortView[0]) + Math.abs(v[1] - lastSortView[1]) + Math.abs(v[2] - lastSortView[2]) < 0.01 && Math.abs(v[3] - lastSortView[3]) < 0.15) return;
  lastSortView = v; softDirty = false; sorting = true;
  sorter.postMessage({ view: v, cam: [camera.position.x - RB.x, camera.position.z - RB.z] });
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
// a square's soft splats as the graphics card wants them: baked relative to softOff (its square), handed over relative to RB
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
let place = function place(pk, noCull, sky) {
  const at = alloc(freeA, pk.nSolid);
  if (at < 0) return null;
  const st = alloc(freeB, pk.nSoft);
  if (st < 0) { release(freeA, at, pk.nSolid); return null; }
  count += pk.nSolid + pk.nSoft;
  const draws = [], far = [], n = pk.nSolid, ra = rampAlloc(pk), rb = ra.r0 * 16;
  for (let k = 0; k < n; k += IOTA_N) draws.push(solidDraw(at + k, Math.min(IOTA_N, n - k), noCull ? null : pk.sphere, 1, 1, pk.origin, sky, rb));
  if (!noCull) for (let k = 0; k < n; k += IOTA_N * 3) { const d = solidDraw(at + k, Math.min(IOTA_N * 3, n - k), pk.sphere, 3, 2.6, pk.origin, sky, rb); d.visible = false; far.push(d); }
  for (const d of draws) d.visible = false;
  const block = { at, nSolid: n, st, nSoft: pk.nSoft, draws, far, lod: 0, waiting: 0, ready: false, ra };
  if (pk.nSoft) {
    block.soft = pk.soft; block.softOff = pk.softOff || [0, 0]; block.sky = !!sky;
    const d = softRel(block), xyz = new Float32Array(pk.nSoft * 3);
    uploadRange(softTex, 4, st, d, pk.nSoft);
    for (let i = 0; i < pk.nSoft; i++) { xyz[i * 3] = d[i * 16]; xyz[i * 3 + 1] = d[i * 16 + 1]; xyz[i * 3 + 2] = d[i * 16 + 2]; }
    sorter.postMessage({ add: xyz, at: st }, [xyz.buffer]);
    softBlocks.add(block); softDirty = true;
  }
  queueUpload(solidTex, 2, at, pk.solid, n, block);
  if (!block.waiting) { block.ready = true; block.lod = -1; setLod(block, 0); }
  return block;
}
let unplace = function unplace(b) {
  if (!b) return;
  if (b.replaces) { unplace(b.replaces); b.replaces = null; }
  b.gone = true;
  for (let k = uploads.length - 1; k >= 0; k--) if (uploads[k].block === b) uploads.splice(k, 1);
  if (b.nSoft) { sorter.postMessage({ kill: [b.st, b.nSoft] }); softBlocks.delete(b); softDirty = true; }
  release(freeA, b.at, b.nSolid);
  release(freeB, b.st, b.nSoft);
  rampFree(b.ra);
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
    let b = place(c.data, false, false);
    if (!b) {   // the store is full: let the farthest square go to make room, if it is farther than this one
      let far = null, fd = c.dist || 0;
      for (const o of [...cells.values(), ...isles.values()]) if (o.block && (o.dist || 0) > fd) { fd = o.dist; far = o; }
      if (!far) break;
      unplace(far.block); far.block = null; far.state = 'gone';
      b = place(c.data, false, false);
      if (!b) break;
    }
    if (c.block && c.block !== b) { if (b.ready) unplace(c.block); else b.replaces = c.block; }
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
function evict(k) { const c = cells.get(k); if (c) { despawnLife(c); pending.delete(c); unplace(c.block); cells.delete(k); } }
let pjobs = [];
function dispatch() {
  while (idle.length && (queue.length || pjobs.length)) {
    // the coarse prefabs come before anything (no tree is drawn without them); the finer ones only when no square is waiting
    if (pjobs.length && (pjobs[0].lod === 2 || !queue.length)) { const j = pjobs.shift(); idle.pop().postMessage({ job: 'prefabs', seed, lod: j.lod, kinds: j.kinds }); continue; }
    const job = queue.shift(), c = cells.get(job.key);
    if (!c || c.state !== 'queued') continue;
    c.state = 'baking';
    idle.pop().postMessage({ job: 'cell', seed, cx: job.cx, cz: job.cz, key: job.key, gen, inst: INST, gpuGround: GPU_GROUND });
  }
}
let lastCam = '';
function manageCells() {
  if (!skyBlock || warm < pool.length) return;
  const [ccx, ccz] = camCell(), here = ccx + ',' + ccz;
  if (here === lastCam && !queue.length) return;
  lastCam = here;
  // let go of squares half a square past the ring that is wanted (the margin stops a square flickering in and out at a boundary)
  { const ex = camera.position.x / CELL, ez = camera.position.z / CELL;
    for (const [k, c] of cells) if (Math.max(Math.abs(c.cx + 0.5 - ex), Math.abs(c.cz + 0.5 - ez)) > RADIUS + 1.0) evict(k); }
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
    P.palN.value = Math.max(P.palN.value, m.pal.length); lutDirty = true;
    m.pal.forEach((h, i) => P.pal.value[i].copy(hexv(h)));
    updateLight(0);
    updateGround(m.pal);
    P.line.value.copy(hexv(m.pal[0]));
    skyBlock = place(m.pack, true, true);
    w.postMessage({ job: 'warm', seed });
    w.postMessage({ job: 'creatures', seed });
    return;
  }
  if (m.type === 'creatures') { receiveCreatures(m.lib); return; }
  if (m.type === 'prefabs') receivePrefabs(m);
  if (m.type === 'warm') {
    warm++; lastCam = '';
    if (!SHAPES && m.shapes) SHAPES = m.kinds.map(k => m.shapes[k].map(F => (F ? solidQuery(F) : null)));
    if (m.kinds) SHAPE_KINDS = m.kinds;
  }
  else if (m.type === 'cell') {
    const c = cells.get(m.key);
    if (m.gen === gen && c && c.state === 'baking') {
      c.data = m.pack;
      c.trees = m.trees;
      // the things here you can bump into or stand on: [kind, variant, x, y, z, sx, sy, sz, yaw], with the turn worked out once
      c.solids = (m.solids || []).map(o => ({ k: o[0], v: o[1], x: o[2], y: o[3], z: o[4], sx: o[5], sy: o[6], sz: o[7], yaw: o[8], ph: o[9] || 0, c: Math.cos(o[8]), s: Math.sin(o[8]), m: Math.min(o[5], o[6], o[7]), r: 0 }));
      pending.add(c);
      spawnLife(c);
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
  creLib = null; SHAPES = null;
  clearPrefabs();
  pjobs = INST ? [{ lod: 2 }, { lod: 1, kinds: ['oak', 'pine', 'birch', 'giant'] }, { lod: 1, kinds: ['dead', 'bush', 'fern', 'shrooms', 'rock', 'log'] }]
    .concat(['oak', 'pine', 'birch', 'bush', 'giant', 'rock', 'log', 'fern', 'dead', 'shrooms'].map(k => ({ lod: 0, kinds: [k] }))) : [];
  if (skyBlock) { unplace(skyBlock); skyBlock = null; }
  cells.clear(); queue = []; freeA = [[0, CAP]]; freeB = [[0, CAPS]]; count = 0; firstFull = 0; lastCam = ''; warm = 0; tStart = performance.now();
  sorter.postMessage({ reset: true });
  seed = s >>> 0;
  if (!MP.on) history.replaceState(null, '', '?solo&seed=' + seed);   // (in the shared world a reload rejoins it)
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
const ISLE_ALT = +(Q.get('alt') || 55), ISLE_R = 1, BRES = +(Q.get('bres') || 0.5);   // bres: the islands' buildings' brush (smaller is finer)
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
    if (!c || (job.hi ? c.state !== 'ready' || c.hiState !== 'queued' : c.state !== 'queued')) continue;
    if (job.hi) c.hiState = 'baking'; else c.state = 'baking';
    isleIdle.pop().postMessage({ job: 'cell', seed, cx: job.cx, cz: job.cz, key: job.key, gen, hi: !!job.hi, bres: BRES });
  }
}
function manageIsles() {
  if (Q.has('noisles') || !islePal || !firstFull) return;   // the wood comes first
  const [ccx, ccz] = isleCell(), here = ccx + ',' + ccz;
  const hereC = isles.get(here);
  if (here === lastIsleCam && !isleQueue.length && !(hereC && hereC.state === 'ready' && !hereC.hiState && camera.position.y - groundH(seed, camera.position.x, camera.position.z) > 25)) return;
  lastIsleCam = here;
  { const ex = camera.position.x / ISLE_CELL, ez = camera.position.z / ISLE_CELL;
    for (const [k, c] of isles) if (Math.max(Math.abs(c.cx + 0.5 - ex), Math.abs(c.cz + 0.5 - ez)) > ISLE_R + 1.0) evictIsle(k); }
  for (const c of isles.values()) if (c.state === 'ready') showIsle(c);
  isleQueue = isleQueue.filter(j => isles.has(j.key));
  for (let dz = -ISLE_R; dz <= ISLE_R; dz++) for (let dx = -ISLE_R; dx <= ISLE_R; dx++) {
    const cx = ccx + dx, cz = ccz + dz, k = keyOf(cx, cz);
    if (!isles.has(k) && biomeW(seed, (cx + 0.5) * ISLE_CELL, (cz + 0.5) * ISLE_CELL, 'isles') < 0.4) continue;   // (islands only over the isles)
    if (!isles.has(k)) { isles.set(k, { cx, cz, state: 'queued', block: null, lod: -1 }); isleQueue.push({ cx, cz, key: k }); }
  }
  // up among the islands, the square you are in is worth seeing close: ask for its fine bake (after the ordinary ones)
  const here0 = isles.get(keyOf(ccx, ccz)), high = camera.position.y - groundH(seed, camera.position.x, camera.position.z) > 25;
  if (high && here0 && here0.state === 'ready' && !here0.hiState) { here0.hiState = 'queued'; isleQueue.push({ cx: ccx, cz: ccz, key: keyOf(ccx, ccz), hi: true, late: 1 }); }
  const px = camera.position.x / ISLE_CELL - 0.5, pz = camera.position.z / ISLE_CELL - 0.5;
  isleQueue.sort((a, b) => (a.late || 0) - (b.late || 0) || Math.hypot(a.cx - px, a.cz - pz) - Math.hypot(b.cx - px, b.cz - pz));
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
    P.palN.value = 48 + m.pal.length; lutDirty = true;
    islePal = true;
  } else if (m.type === 'cell') {
    const c = isles.get(m.key);
    if (m.gen === gen && c && m.hi && c.hiState === 'baking') {
      c.hiState = 'done';
      c.data = m.pack; c.walk = m.walk;
      if (m.shape) c.shape = solidQuery(m.shape);
      pending.add(c);   // uploaded like any square; the coarse one stays until this is all there
    } else if (m.gen === gen && c && !m.hi && c.state === 'baking') {
      c.data = m.pack;
      c.walk = m.walk;
      if (m.shape) c.shape = solidQuery(m.shape);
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


// ------------------------------------------------------------------ life: deer, foxes and birds. Each kind is uploaded once; every animal is a
// draw of its kind's splats with its own place, heading and pose, which the shader applies part by part (legs, head, tail, wings)
const CRE_U = Object.assign({}, U, {
  base: { value: 0 }, stride: { value: 1 }, grow: { value: 1 }, origin: { value: new THREE.Vector3() }, isSky: { value: 0 },
  rampBase: { value: 0 }, walker: { value: 1 }, creN: { value: 1 }, cre: { value: new Float32Array(CRE_MAX * 12) }, pivots: { value: Array.from({ length: 8 }, () => new THREE.Vector3()) }
});
const CRE_MAT = new THREE.RawShaderMaterial({
  glslVersion: THREE.GLSL3, uniforms: CRE_U, vertexShader: VS(true, POINTS, true), fragmentShader: POINTS ? FS_SOLID_PT : FS_SOLID,
  depthTest: true, depthWrite: true, blending: THREE.NoBlending
});
let creLib = null;            // kind -> [{ at, n, origin, pivots, walker, geo }]
const animals = [];
function placeRaw(pk) {       // straight into the solid store, never moved: a creature kind's splats
  const at = alloc(freeA, pk.nSolid);
  if (at < 0) return -1;
  uploadRange(solidTex, 2, at, pk.solid, pk.nSolid);
  pk.ra = rampAlloc(pk);
  return at;
}
// every variant of a kind is one draw: its shown animals' places and poses go in a uniform array, refilled each frame
// (a plain draw of n * k points, not an instanced one: ANGLE's point-sprite emulation makes instanced points slow)
function receiveCreatures(lib) {
  creLib = {};
  for (const [kind, list] of Object.entries(lib)) creLib[kind] = list.map(pk => {
    const at = placeRaw(pk), geo = new THREE.BufferGeometry();
    geo.setAttribute('idx', POINTS ? ptIota : iota);
    if (!POINTS) { geo.setAttribute('corner', cornerAttr); geo.setIndex(quadIndex); }
    geo.setDrawRange(0, 0);
    const v = { at, n: pk.nSolid, origin: pk.origin, pivots: pk.pivots, walker: pk.walker, geo, ramp: pk.ra.r0 * 16, rows: new Float32Array(CRE_MAX * 12), k: 0 };
    v.cap = Math.min(CRE_MAX, Math.floor(ptIota.count / v.n));
    const m = POINTS ? new THREE.Points(geo, CRE_MAT) : new THREE.Mesh(geo, CRE_MAT);
    m.frustumCulled = false; m.matrixAutoUpdate = false; m.layers.set(1); m.visible = false;
    m.onBeforeRender = function (r, sc, cam, g, mat) {
      const u = mat.uniforms;
      u.base.value = v.at; u.origin.value.set(v.origin[0], v.origin[1], v.origin[2]); u.rampBase.value = v.ramp; u.walker.value = v.walker;
      for (let k = 0; k < 8; k++) { const q = v.pivots[k]; u.pivots.value[k].set(q[0], q[1], q[2]); }
      u.creN.value = v.n; u.cre.value = v.rows;
      mat.uniformsNeedUpdate = true;
    };
    splatScene.add(m); v.mesh = m; creVariants.push(v);
    return v;
  });
  for (const c of cells.values()) if (c.state === 'ready') spawnLife(c);
}
const creVariants = [];
function creFill() {   // after the animals have moved: pack the shown ones into their variant's rows
  for (const v of creVariants) v.k = 0;
  for (const a of animals) {
    if (!a.show) continue;
    const v = a.v; if (v.k >= v.cap) continue;
    const R = v.rows, o = v.k++ * 12;
    R[o] = a.x - RB.x; R[o + 1] = a.y; R[o + 2] = a.z - RB.z; R[o + 3] = a.yaw;
    R[o + 4] = a.phase; R[o + 5] = a.gait; R[o + 6] = a.head; R[o + 7] = a.flap;
    R[o + 8] = a.tail; R[o + 9] = a.scale;
  }
  for (const v of creVariants) { v.geo.setDrawRange(0, v.n * v.k); v.mesh.visible = v.k > 0; }
}
function lifeRand(cx, cz, salt) { let s = (Math.imul(cx | 0, 0x27d4eb2d) ^ Math.imul(cz | 0, 0x165667b1) ^ Math.imul(salt, 0x9e3779b1) ^ seed) >>> 0; return () => ((s = (Math.imul(s ^ (s >>> 15), 0x2c1b3c6d) + 0x6d2b79f5) >>> 0) / 4294967296); }
function spawnLife(c) {
  if (!creLib || c.life) return;
  c.life = [];
  const R = lifeRand(c.cx, c.cz, 31), x0 = c.cx * CELL, z0 = c.cz * CELL;
  const add = (kind, x, z, extra) => {
    const list = creLib[kind], a = Object.assign({ kind, v: list[(R() * list.length) | 0], x, z, y: groundH(seed, x, z), yaw: R() * 6.28, phase: R() * 6.28, gait: 0, head: 0, flap: 0, tail: R() * 6.28, scale: 1, state: 'graze', t: R() * 4, speed: 0, cell: c }, extra || {});
    a.goal = a.yaw;
    c.life.push(a); animals.push(a);
  };
  // deer gather where the wood opens out
  if (R() < 0.6) {
    let best = null, bd = 9;
    for (let k = 0; k < 6; k++) { const x = x0 + 4 + R() * (CELL - 8), z = z0 + 4 + R() * (CELL - 8), d = forestDensity(seed, x, z); if (d < bd) { bd = d; best = [x, z]; } }
    const n = 1 + ((R() * 3) | 0);
    for (let k = 0; k < n; k++) add('deer', best[0] + (R() - 0.5) * 6, best[1] + (R() - 0.5) * 6, { scale: 0.85 + R() * 0.25 });
  }
  if (R() < 0.28) add('fox', x0 + R() * CELL, z0 + R() * CELL, { state: 'trot' });
  // a flock wheeling over the treetops
  if (R() < 0.35) {
    const cxw = x0 + CELL / 2, czw = z0 + CELL / 2, rad = 10 + R() * 16, h = groundH(seed, cxw, czw) + 13 + R() * 16, w = (R() < 0.5 ? -1 : 1) * (0.25 + R() * 0.2);
    for (let k = 0, n = 5 + ((R() * 6) | 0); k < n; k++)
      add('bird', cxw, czw, { state: 'fly', ang: (k / n) * 6.28 + R() * 0.4, rad: rad * (0.8 + R() * 0.4), h: h + (R() - 0.5) * 4, w, cxw, czw, off: R() * 6.28, scale: 1.3 + R() * 0.5 });
  }
}
function despawnLife(c) {
  if (!c.life) return;
  for (const a of c.life) { const i = animals.indexOf(a); if (i >= 0) animals.splice(i, 1); }
  c.life = null;
}
const turnTo = (a, want, rate, dt) => { let d = want - a.yaw; d = Math.atan2(Math.sin(d), Math.cos(d)); a.yaw += Math.max(-rate * dt, Math.min(rate * dt, d)); };
function updateLife(dt, t) {
  const px = camera.position.x, pz = camera.position.z, py = camera.position.y;
  // alive out to the edge of the haze; drawn only if also in front of the eye (every animal is a draw call of its own)
  const range = U.fogFar.value + 12, fx = -Math.sin(yaw), fz = -Math.cos(yaw);
  for (const a of animals) {
    const dx = a.x - px, dz = a.z - pz, dist = Math.hypot(dx, dz);
    if (dist > range) { a.show = false; continue; }
    a.show = dist < 8 || (dx * fx + dz * fz) / dist > 0.3;
    if (a.kind === 'bird') {
      a.ang += a.w * dt;
      const tx = a.cxw + Math.cos(a.ang) * a.rad, tz = a.czw + Math.sin(a.ang) * a.rad;
      a.x = tx; a.z = tz; a.y = a.h + Math.sin(t * 0.7 + a.off) * 1.5;
      a.yaw = Math.atan2(-Math.sin(a.ang) * a.w, Math.cos(a.ang) * a.w);
      const glide = Math.sin(t * 0.4 + a.off) > 0.55;
      a.flap = glide ? 0.12 : Math.sin(t * 15 + a.off * 9) * 0.85;
      continue;
    }
    const near = Math.abs(py - (a.y + 1.6)) < 4 ? dist : 1e9, scared = a.kind === 'deer' ? 11 : 8;
    if (near < scared && a.state !== 'flee') { a.state = 'flee'; a.t = 2.5 + Math.random() * 1.5; }
    a.t -= dt;
    let speed = 0, head = 0;
    if (a.state === 'flee') {
      turnTo(a, Math.atan2(dx, dz), 6, dt); speed = a.kind === 'deer' ? 7.5 : 6; a.gait = Math.min(1.3, a.gait + dt * 4);
      if (a.t <= 0) { a.state = 'walk'; a.t = 3 + Math.random() * 4; a.goal = a.yaw; }
    } else if (a.state === 'graze') {
      head = 0.95; a.gait = Math.max(0, a.gait - dt * 2);
      if (a.t <= 0) { a.state = a.kind === 'fox' ? 'trot' : 'walk'; a.t = 2 + Math.random() * 5; a.goal = a.yaw + (Math.random() - 0.5) * 2.5; }
    } else {   // walk (deer) or trot (fox)
      turnTo(a, a.goal, 1.2, dt); speed = a.kind === 'deer' ? 1.3 : 2.6; a.gait = Math.min(a.kind === 'deer' ? 0.6 : 0.8, a.gait + dt * 2);
      if (a.t <= 0) { a.state = 'graze'; a.t = 3 + Math.random() * 6; }
    }
    a.head += (head - a.head) * Math.min(1, dt * 3);
    a.x += Math.sin(a.yaw) * speed * dt; a.z += Math.cos(a.yaw) * speed * dt;
    // round the trunks
    const cc = cells.get(keyOf(Math.floor(a.x / CELL), Math.floor(a.z / CELL)));
    if (cc && cc.trees) for (const [x, z, r] of cc.trees) { const ex = a.x - x, ez = a.z - z, d = Math.hypot(ex, ez), m = r + 0.5; if (d < m && d > 1e-4) { a.x = x + (ex / d) * m; a.z = z + (ez / d) * m; } }
    a.y = groundH(seed, a.x, a.z);
    a.phase += dt * speed * (a.kind === 'deer' ? 3.4 : 7.5);
    a.tail = t * (a.state === 'flee' ? 14 : 3) + a.phase * 0.2;
  }
}

// ------------------------------------------------------------------ walking (and flying)
// What is solid round a place: the island squares' shapes, and the forest's prefab copies (each a shape of its own, turned, stretched
// and moved; its distances are scaled by its smallest stretch, which errs on the side of solid). Each is a distance function.
let SHAPES = null, SHAPE_KINDS = [];
function instSdf(o) {
  const q = SHAPES[o.k][o.v];
  return (X, Y, Z) => { const dx = X - o.x, dz = Z - o.z; return q.sdf((o.c * dx - o.s * dz) / o.sx, (Y - o.y) / o.sy, (o.s * dx + o.c * dz) / o.sz) * o.m; };
}
const _near = [], _nearTag = [];   // (_nearTag: what each one is, one per pair: a prefab kind, 'isle', or a monolith's style)
function solidsNear(x, y, z, reach) {
  _near.length = 0; _nearTag.length = 0;
  if (SHAPES) {
    const ccx = Math.floor(x / CELL), ccz = Math.floor(z / CELL);
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
      const c = cells.get(keyOf(ccx + dx, ccz + dz));
      if (!c || !c.solids) continue;
      for (const o of c.solids) {
        const q = SHAPES[o.k] && SHAPES[o.k][o.v];
        if (!q) continue;
        const r = q.rad * Math.max(o.sx, o.sy, o.sz) + reach;
        if ((x - o.x) * (x - o.x) + (z - o.z) * (z - o.z) > r * r || y < o.y - r || y > o.y + r) continue;
        _near.push(o.f || (o.f = instSdf(o)), 0.2); _nearTag.push(SHAPE_KINDS[o.k]);
      }
    }
  }
  nearIsles(x, z, (w, c) => { if (c.shape) { _near.push(c.shape.sdf, c.shape.res); _nearTag.push('isle'); } });
  for (const b of monoBoxesNear(x, z, 0)) {
    const r = Math.hypot(b[3], b[5]) + reach;
    if ((x - b[0]) * (x - b[0]) + (z - b[2]) * (z - b[2]) < r * r) { _near.push(b.f || (b.f = boxSdf(b)), 0.3); _nearTag.push(b[7] | 0); }
  }
  for (const B of BLOBS) {   // lumps of rock from the Builder
    const m = B.r * CR_MAX + reach;
    if ((x - B.x) * (x - B.x) + (z - B.z) * (z - B.z) < m * m && Math.abs(y - B.y) < m) { _near.push(B.f || (B.f = blobFn(B)), 0.2); _nearTag.push('build'); }
  }
  return _near;
}
window.__probe = (x, z, feet) => [floorAt(x, z, feet) - groundH(seed, x, z), fieldAt(solidsNear(x, feet + 1, z, 1.5), x, feet + 1, z)];
// (craters cut the world; a lump is added after the craters older than it, and cut only by the ones made after it)
const fieldAt = (list, x, y, z) => {
  let d = 1e9, lumps = false;
  for (let i = 0; i < list.length; i += 2) { const f = list[i]; if (f.blob) { lumps = true; continue; } const v = f(x, y, z); if (v < d) d = v; }
  if (CRATERS.length) d = Math.max(d, holeD(x, y, z));
  if (lumps) for (let i = 0; i < list.length; i += 2) { const f = list[i]; if (!f.blob) continue; const v = CRATERS.length ? Math.max(f(x, y, z), holeDAfter(f.blob.t, x, y, z)) : f(x, y, z); if (v < d) d = v; }
  return d;
};
function nearIsles(x, z, fn) {
  const icx = Math.floor(x / ISLE_CELL), icz = Math.floor(z / ISLE_CELL);
  for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) { const c = isles.get(keyOf(icx + dx, icz + dz)); if (c && c.walk && c.block && c.block.ready) fn(c.walk, c); }
}
function floorAt(x, z, feet) {
  let h = groundH(seed, x, z) - dentAt(x, z);
  // the top of whatever is under the feet, if it is no more than a step up
  const top = feet + 0.7, list = solidsNear(x, feet, z, 1);
  for (let i = 0; i < list.length; i += 2) {
    const fn = list[i], y = marchFloor(!CRATERS.length ? fn : fn.blob ? (X, Y, Z) => Math.max(fn(X, Y, Z), holeDAfter(fn.blob.t, X, Y, Z)) : (X, Y, Z) => Math.max(fn(X, Y, Z), holeD(X, Y, Z)), x, z, top, 4, list[i + 1]);
    if (y <= top && y > h) h = y;
  }
  nearIsles(x, z, (w, c) => {
    if (w.domes && !c.shape) for (const [cx, cy, cz, rx, ry, rz] of w.domes) {
      const u = (x - cx) / rx, v = (z - cz) / rz, q = 1 - u * u - v * v;
      if (q <= 0) continue;
      const y = cy + ry * Math.sqrt(q) + 0.06;   // (+ the grass on it)
      if (y <= feet + 0.9 && y > h) h = y;
    }
    else for (const [ix, iz, r, top] of w.islands) if (top <= feet + 0.7 && top > h && (x - ix) * (x - ix) + (z - iz) * (z - iz) < r * r) h = top;
    for (const [ax, ay, az, bx, by, bz] of w.bridges) {
      const ux = bx - ax, uz = bz - az, L2 = ux * ux + uz * uz;
      if (L2 < 1e-6) continue;
      const t = Math.max(0, Math.min(1, ((x - ax) * ux + (z - az) * uz) / L2));
      if (Math.hypot(x - (ax + ux * t), z - (az + uz * t)) > 0.68) continue;
      const L = Math.hypot(ux, by - ay, uz), sag = Math.min(2.2, L * 0.06), y = ay + (by - ay) * t - sag * 4 * t * (1 - t) + 0.06;
      if (y <= feet + 0.7 && y > h) h = y;
    }
  });
  return h;
}
// walls, trunks, rocks: the body is pushed out of whatever it sinks into, sideways only, at knee height and above (anything lower is a step)
function bumpField() {
  const P = camera.position, feet = P.y - EYE, list = solidsNear(P.x, feet + 1, P.z, 1.5);
  if (!list.length) return false;
  const R = 0.32, h = 0.06;
  for (let it = 0; it < 2; it++) for (const up of [0.75, 1.3 - 0.5 * PL.crouch]) {   // (crouched, the body is shorter: the upper probe comes down)
    const y = feet + up, d = fieldAt(list, P.x, y, P.z);
    if (d >= R) continue;
    let gx = fieldAt(list, P.x + h, y, P.z) - fieldAt(list, P.x - h, y, P.z), gz = fieldAt(list, P.x, y, P.z + h) - fieldAt(list, P.x, y, P.z - h);
    const gl = Math.hypot(gx, gz);
    if (gl < 1e-6) continue;
    // a surface that faces mostly up or down is a floor or a roof, not a wall: it is not for pushing sideways off
    const gyv = fieldAt(list, P.x, y + h, P.z) - fieldAt(list, P.x, y - h, P.z);
    if (Math.abs(gyv) > gl * 1.6) continue;
    P.x += (gx / gl) * (R - d); P.z += (gz / gl) * (R - d);
  }
  return true;
}
// houses and towers up on the islands: pushed out of, like trunks on the forest floor
function bumpSolids() {
  const P = camera.position, feet = P.y - EYE, R = 0.6;   // (far enough that a wall never fills the view)
  nearIsles(P.x, P.z, w => {
    if (w.solids) for (const q of w.solids) {
      if (q[0] === 0) {   // a house's walls: a box turned by its frame
        const [, cx, cy, cz, ux, uz, wx, wz, hx, hy, hz] = q;
        if (feet < cy - hy - 0.4 || feet > cy + hy + 1.2) continue;
        const dx = P.x - cx, dz = P.z - cz, a = dx * ux + dz * uz, d = dx * wx + dz * wz, pa = hx + R - Math.abs(a), pd = hz + R - Math.abs(d);
        if (pa <= 0 || pd <= 0) continue;
        if (pa < pd) { const k = Math.sign(a) * pa; P.x += ux * k; P.z += uz * k; } else { const k = Math.sign(d) * pd; P.x += wx * k; P.z += wz * k; }
      } else {            // a round tower
        const [, cx, cy, cz, , , , , r, h] = q;
        if (feet < cy - 0.4 || feet > cy + h) continue;
        const dx = P.x - cx, dz = P.z - cz, dd = Math.hypot(dx, dz), m = r + R;
        if (dd < m && dd > 1e-4) { P.x = cx + (dx / dd) * m; P.z = cz + (dz / dd) * m; }
      }
    }
  });
}
let climbing = null;   // the vine or ladder being climbed: [x, z, bottom, top]
function grabNear(feet) {
  let got = null;
  nearIsles(camera.position.x, camera.position.z, w => {
    for (const c of w.climbs) if (Math.hypot(camera.position.x - c[0], camera.position.z - c[1]) < 1.25 && feet > c[2] - 0.4 && feet < c[3] - 0.3) got = c;
  });
  return got;
}

let yaw = Q.has('yaw') ? +Q.get('yaw') : -0.16, pitch = Q.has('pitch') ? +Q.get('pitch') : -0.05, fly = Q.has('fly'), vy = 0, grounded = false;
let _snapView = true;
const EYE = 1.65, LOOK_EASE = +(Q.get('ease') || 24);   // higher is snappier; ~24 is a slight weight on the mouse
const PL = { vx: 0, vz: 0, fy: 0, climbV: 0, coyote: 0, jumpBuf: 0, fallV: 0, land: 0, landV: 0, trauma: 0, bob: 0, bobA: 0, roll: 0, crouch: 0, fov: 62, vYaw: 0, vPitch: 0, base: 62, zoomT: 0, zoom: 0, zoomV: 0, aim: 0, spread: 3, air: 0 }; window.__PL = PL;
function setFov(f) {
  PL.fov = f;
  camera.fov = f; camera.updateProjectionMatrix();
  const th = Math.tan(THREE.MathUtils.degToRad(f) / 2);
  U.focal.value = U.Hpx.value / 2 / th; U.tp.value = 1 / th; P.tanHalf.value = th;
  U.Pm.value.copy(camera.projectionMatrix);
}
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
  if (e.code === 'KeyR') { if (MP.shared) toast('everyone shares this wood (add ?solo to the address for your own)'); else { history.replaceState(null, '', '?solo'); startWorld((Math.random() * 1e9) | 0); } }
  if (e.code === 'KeyF') { fly = !fly; vy = 0; climbing = null; PL.fy = 0; }
  if (e.code === 'KeyO') P.outline.value = 1 - P.outline.value;
  if (e.code === 'KeyT') TOD.run = !TOD.run;   // the hour: T stops and starts it, comma and full stop wind it back and on
  if (e.code === 'Comma') TOD.t = (TOD.t + 0.98) % 1;
  if (e.code === 'Period') TOD.t = (TOD.t + 0.02) % 1;
  if (e.code === 'Space' && !fly && !e.repeat) PL.jumpBuf = 0.15;
});
addEventListener('keyup', e => (keys[e.code] = false));
const startEl = document.getElementById('start'), canvas = renderer.domElement, isTouch = matchMedia('(pointer: coarse)').matches;
startEl.addEventListener('click', () => { startEl.style.display = 'none'; if (!isTouch) canvas.requestPointerLock(); });
canvas.addEventListener('click', () => { if (!isTouch && document.pointerLockElement !== canvas) canvas.requestPointerLock(); });
const ZMAX = Math.log(8);
addEventListener('mousemove', e => {
  if (document.pointerLockElement !== canvas) return;
  const sens = 0.0022 / Math.exp(PL.zoom);   // zoomed in, the mouse slows with it so aiming stays steady
  yaw -= e.movementX * sens; pitch = Math.max(-1.5, Math.min(1.5, pitch - e.movementY * sens));
});
addEventListener('wheel', e => {
  if (document.pointerLockElement !== canvas) return;
  e.preventDefault();
  const notches = Math.max(-3, Math.min(3, e.deltaY / (e.deltaMode === 1 ? 3 : 100)));
  PL.zoomT = Math.max(0, Math.min(ZMAX, PL.zoomT - notches * Math.log(1.3)));
  zoomTag();
}, { passive: false });
addEventListener('mousedown', e => {
  if (document.pointerLockElement !== canvas) return;
  if (e.button === 0) LAUNCHER.trigger = true;
  if (e.button === 2) { PL.aim = 1; zoomTag(); }
  if (e.button === 1) { e.preventDefault(); PL.zoomT = 0; zoomTag(); }
});
addEventListener('mouseup', e => { if (e.button === 0) LAUNCHER.trigger = false; if (e.button === 2) { PL.aim = 0; zoomTag(); } });
addEventListener('contextmenu', e => e.preventDefault());
// a small readout that shows while zooming and fades out
const zEl = document.createElement('div');
zEl.style.cssText = 'position:fixed;left:50%;top:58%;transform:translateX(-50%);font:600 12px ui-monospace,monospace;color:#fff;opacity:0;transition:opacity .4s;pointer-events:none;text-shadow:0 1px 2px #000;letter-spacing:.08em';
document.body.appendChild(zEl);
let zT = 0;
const xh = document.createElement('div');
xh.style.cssText = 'position:fixed;left:50%;top:50%;width:0;height:0;pointer-events:none;opacity:0;transition:opacity .25s';
const XT = [[0, -1], [0, 1], [-1, 0], [1, 0]].map(([x, y]) => {
  const d = document.createElement('div');
  d.style.cssText = `position:absolute;background:#fff;width:${x ? 8 : 2}px;height:${x ? 2 : 8}px;left:${x ? -4 : -1}px;top:${x ? -1 : -4}px;box-shadow:0 0 0 1px rgba(0,0,0,.55)`;
  xh.appendChild(d); return [d, x, y];
});
{ const dot = document.createElement('div'); dot.style.cssText = 'position:absolute;background:#fff;width:2px;height:2px;left:-1px;top:-1px;box-shadow:0 0 0 1px rgba(0,0,0,.55)'; xh.appendChild(dot); }
document.body.appendChild(xh);
let xhGap = -1, xhOn = !Q.has('noxhair');
document.addEventListener('pointerlockchange', () => { xh.style.opacity = xhOn && document.pointerLockElement === canvas ? 0.9 : 0; });
addEventListener('keydown', e => { if (e.code === 'KeyX') { xhOn = !xhOn; xh.style.opacity = xhOn && document.pointerLockElement === canvas ? 0.9 : 0; } });
function crosshair(spread) {
  const g = Math.round(spread * 2) / 2;
  if (g === xhGap) return;   // (only touch the page when it actually changes)
  xhGap = g;
  for (const [d, x, y] of XT) d.style.transform = `translate(${x * (g + 4)}px,${y * (g + 4)}px)`;
}
function zoomTag() { zEl.style.opacity = 1; clearTimeout(zT); zT = setTimeout(() => zEl.style.opacity = 0, 900); }
const sticks = { L: null, R: null };
if (isTouch) {
  for (const id of ['L', 'R']) {
    const el = document.getElementById('stick' + id); el.style.display = 'block';
    el.addEventListener('touchstart', e => { const t = e.changedTouches[0]; sticks[id] = { id: t.identifier, x0: t.clientX, y0: t.clientY, dx: 0, dy: 0 }; e.preventDefault(); }, { passive: false });
    el.addEventListener('touchmove', e => { for (const t of e.changedTouches) if (sticks[id] && t.identifier === sticks[id].id) { sticks[id].dx = (t.clientX - sticks[id].x0) / 50; sticks[id].dy = (t.clientY - sticks[id].y0) / 50; } e.preventDefault(); }, { passive: false });
    el.addEventListener('touchend', () => (sticks[id] = null));
  }
  document.getElementById('help').textContent = 'left stick walk Â· right stick look';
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
/* ?gpuprof: graphics-card time by pass, and the main scene by kind of thing (each drawn alone, for measuring only).
   window.__gprof = { label: [sum ms, samples] } */
const GPROF = Q.has('gpuprof') && tq ? (() => {
  const ext = gl.getExtension('EXT_disjoint_timer_query_webgl2'), pend = [], acc = (window.__gprof = {});
  return {
    time(label, fn) { const q = gl.createQuery(); gl.beginQuery(ext.TIME_ELAPSED_EXT, q); fn(); gl.endQuery(ext.TIME_ELAPSED_EXT); pend.push([label, q]); },
    poll() {
      while (pend.length && gl.getQueryParameter(pend[0][1], gl.QUERY_RESULT_AVAILABLE)) {
        const [l, q] = pend.shift();
        if (!gl.getParameter(ext.GPU_DISJOINT_EXT)) { const a = acc[l] || (acc[l] = [0, 0]); a[0] += gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6; a[1]++; }
        gl.deleteQuery(q);
      }
    }
  };
})() : null;
function profScene() {
  // the main scene a kind at a time: ground, grass, prefab copies, squares (cells and islands), soft splats, animals
  const all = splatScene.children, vis = all.map(o => o.visible);
  const groups = {
    ground: o => GROUND && o === GROUND.m, grass: o => GRASS && o === GRASS.m, copies: o => o === PULL,
    soft: o => o === SOFT.mesh, animals: o => o.material === CRE_MAT, mono: o => o === MONO.m
  };
  const named = Object.values(groups), isOther = o => !named.some(f => f(o));
  groups.squares = isOther;
  for (const [label, f] of Object.entries(groups)) {
    all.forEach((o, i) => { o.visible = vis[i] && f(o); });
    GPROF.time('scene:' + label, () => renderer.render(splatScene, camera));
  }
  all.forEach((o, i) => { o.visible = vis[i]; });
}
function benchDrive(dt, now) {
  if (!BENCH || bench.done) return false;
  if (!bench.on) {
    if (!firstFull || now - firstFull < 1500 || (islePool.length && [...isles.values()].some(c => c.state !== 'ready'))) return true;
    bench.on = true; bench.t0 = now; bench.x0 = camera.position.x; bench.z0 = camera.position.z;
  }
  const bt = (now - bench.t0) / 1000;
  if (BENCH === 'line') {
    // a straight flight (?bspeed: times 26 m/s; ?balt: metres above the ground, or walking height), sampled once a second
    fly = true; pitch = -0.04;
    const BY = Q.has('yaw') ? +Q.get('yaw') : 0.9, ALT = Q.has('balt') ? +Q.get('balt') : EYE;
    yaw = BY;
    camera.position.x += -Math.sin(yaw) * 26 * dt * BSPEED; camera.position.z += -Math.cos(yaw) * 26 * dt * BSPEED;
    camera.position.y = groundH(seed, camera.position.x, camera.position.z) + ALT;
    const S = bench.samples || (bench.samples = []), last = S[S.length - 1];
    if (!bench.acc) bench.acc = { n: 0, f: 0, j: 0 };
    bench.acc.n++; bench.acc.f += dt * 1000; bench.acc.j += bench.js.length ? bench.js[bench.js.length - 1] : 0;
    if (!last || bt - last.t >= 1) {
      const a = bench.acc, g = bench.gpu.slice(-a.n);
      S.push({ t: +bt.toFixed(1), km: +(Math.hypot(camera.position.x - bench.x0, camera.position.z - bench.z0) / 1000).toFixed(2),
        frameMs: +(a.f / Math.max(1, a.n)).toFixed(2), gpuMs: g.length ? +(g.reduce((s, x) => s + x, 0) / g.length).toFixed(2) : null, jsMs: +(a.j / Math.max(1, a.n)).toFixed(2),
        splatsM: +(count / 1e6).toFixed(2), storePct: Math.round(100 * (1 - freeA.reduce((s, f) => s + f[1], 0) / CAP)), copiesM: +(instDrawn / 1e6).toFixed(2), monoM: +(MONO.drawn / 1e6).toFixed(2),
        heapMB: performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1e6) : null, cells: cells.size, isles: isles.size });
      bench.acc = { n: 0, f: 0, j: 0 };
    }
  } else if (BENCH === 'fly') {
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
      samples: bench.samples, hitches25: f.filter(x => x > 25).length, splatsMax: bench.maxSplats, squaresStreamed: bench.streamed,
      readyS: +((firstFull - tStart) / 1000).toFixed(2)
    };
    document.title = 'BENCH DONE';
  }
  return true;
}

// ------------------------------------------------------------------ the tool: one gadget, five kinds of ammo, picked from the bar at the bottom
/* Left click fires (hold to keep firing); 1-5, Q/E or a click on the bar picks what it fires:
   Rocket   bursts into a ragged crater (a few smaller ones torn along with it)
   Drill    a fast bolt that bores a tunnel into what it hits
   Big Bang a grenade: thrown in an arc, it bounces and rolls (see the ball physics below), and goes off when its fuse runs out
   Builder  throws a lump of rock that sets where it lands: you can stand on it, fill a hole with it, or blow it up again
   Repair   puts the world back as it was round where it lands (craters and lumps both)
   Craters: every splat inside one is dropped in the vertex shader (`holes` in VS), the ground under it sinks into a scorched bowl, and
   walking sees the same hole (holeD / dentAt). What a crater cuts through is shown solid: where its ragged surface passes through the
   inside of something (that thing's distance field, the one walking uses), the surface is filled in with points coloured like the
   thing's insides. Lumps are the opposite: points on a ragged surface that is added. Craters and lumps are applied in the order they
   were made (a lump fills older craters; a newer crater cuts a lump). The gadget and its shells are small 3D models drawn into the same
   low-resolution picture as the world, so they get the palette and the ink lines too. */
const AMMO = [
  { key: 'rocket', name: 'Rocket', col: 0xffa040, speed: 75, range: 700, cool: 0.6 },
  { key: 'drill', name: 'Drill', col: 0x58e0ff, speed: 160, range: 400, cool: 0.22 },
  { key: 'mega', name: 'Big Bang', col: 0xff4a3a, speed: 19, range: 900, cool: 1.2, lob: true, fuse: 3 },
  { key: 'build', name: 'Builder', col: 0x9be07a, speed: 55, range: 45, cool: 0.3 },
  { key: 'repair', name: 'Repair', col: 0xd890ff, speed: 120, range: 400, cool: 0.45 }
];
const LAUNCHER = { trigger: false, cool: 0, kick: 0, flash: 0, seed: -1, loaded: 1, ammo: 0 };
const MISSILES = [], PARTS = [];
const CR_R = +(Q.get('crater') || 2.8);
let OPN = 0;   // (craters and lumps are numbered as they are made: the order they apply in)
const BLOBS = [];   // lumps of rock thrown by the Builder: { x, y, z, r, s, t, pts }
function blobD(B, x, y, z) { const dx = x - B.x, dy = y - B.y, dz = z - B.z; return Math.hypot(dx, dy, dz) - crR(B, dx, dy, dz); }
function inBlob(B, x, y, z) { const dx = x - B.x, dy = y - B.y, dz = z - B.z, d2 = dx * dx + dy * dy + dz * dz, m = B.r * CR_MAX; return d2 < m * m && Math.sqrt(d2) < crR(B, dx, dy, dz); }
// as holeD, but only the craters made after op number t (the ones that can cut a lump made then)
function holeDAfter(t, x, y, z) {
  let d = -1e9;
  for (const c of CRATERS) {
    if (c.t <= t) continue;
    const dx = x - c.x, dy = y - c.y, dz = z - c.z, dl = Math.hypot(dx, dy, dz);
    const v = (dl > c.r * CR_MAX ? c.r * CR_MAX : crR(c, dx, dy, dz)) - dl;
    if (v > d) d = v;
  }
  return d;
}
function blobFn(B) { const f = (x, y, z) => blobD(B, x, y, z); f.blob = B; return f; }
const rnd = (a, b) => a + Math.random() * (b - a);
const hash3 = (x, y, z) => { const s = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453; return s - Math.floor(s); };

// --- points: debris, fire, smoke (PARTS) and the filled-in insides of craters (SHELL); both drawn with PT_MAT
const PT_VS = /* glsl */ `
precision highp float;
in vec3 position; in vec3 color; in vec3 nrm; in vec2 sa;
uniform mat4 V, Pm; uniform float focal, lit, sunK; uniform vec2 rb; uniform vec3 sunDir, ambCol, sunCol, fogColor, camP;
uniform float fogNear, fogFar, fogMax;
out vec3 vc; out float va;
void main() {
  vec3 p = position; p.xz -= rb;
  vec4 c = V * vec4(p, 1.0);
  if (c.z > -0.15 || sa.y <= 0.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  gl_Position = Pm * c;
  gl_PointSize = clamp(sa.x * focal / -c.z, 1.0, 96.0);
  vec3 col = color;
  if (lit > 0.5) {   // a crater wall: lit like the world, by its normal (into the hole)
    float sl = max(dot(nrm, sunDir), 0.0);
    col = color * (0.55 * ambCol + 0.75 * sunK * sl * sunCol);
  }
  float dist = max(length(position - camP) - fogNear, 0.0);
  col = mix(col, fogColor, (1.0 - exp(-dist * 1.2 / max(fogFar - fogNear, 1.0))) * fogMax * 0.8);
  vc = min(col, vec3(1.0)); va = sa.y;
}`;
const PT_FS = /* glsl */ `
precision highp float;
in vec3 vc; in float va; out vec4 o;
uniform float round;
const float BAY[16] = float[16](0.,8.,2.,10.,12.,4.,14.,6.,3.,11.,1.,9.,15.,7.,13.,5.);
void main() {
  vec2 q = gl_PointCoord * 2.0 - 1.0;
  if (round > 0.5 && dot(q, q) > 1.0) discard;
  ivec2 f = ivec2(gl_FragCoord.xy) & 3;
  if (va < (BAY[f.y * 4 + f.x] + 0.5) / 16.0) discard;   // see-through as a dither, like the rest of the picture
  o = vec4(vc, 1.0);
}`;
const PT_U = { V: U.V, Pm: U.Pm, focal: U.focal, sunK: U.sunK, sunDir: U.sunDir, ambCol: U.ambCol, sunCol: U.sunCol, fogColor: U.fogColor, fogNear: U.fogNear, fogFar: U.fogFar, fogMax: U.fogMax,
  rb: { value: new THREE.Vector2() }, camP: { value: new THREE.Vector3() } };
function pointCloud(max, lit, round) {
  const geo = new THREE.BufferGeometry();
  const pos = new Float32Array(max * 3), col = new Float32Array(max * 3), nrm = new Float32Array(max * 3), sa = new Float32Array(max * 2);
  for (const [k, a, n] of [['position', pos, 3], ['color', col, 3], ['nrm', nrm, 3], ['sa', sa, 2]]) geo.setAttribute(k, new THREE.BufferAttribute(a, n).setUsage(THREE.DynamicDrawUsage));
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e9);
  geo.setDrawRange(0, 0);
  const mat = new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, uniforms: Object.assign({ lit: { value: lit ? 1 : 0 }, round: { value: round ? 1 : 0 } }, PT_U),
    vertexShader: PT_VS, fragmentShader: PT_FS, depthTest: true, depthWrite: true, blending: THREE.NoBlending });
  const m = new THREE.Points(geo, mat);
  m.frustumCulled = false; m.matrixAutoUpdate = false; m.layers.set(1); m.renderOrder = 2;
  splatScene.add(m);
  return { geo, pos, col, nrm, sa, max, n: 0 };
}
const PART_PTS = pointCloud(2600, false, true), SHELL_PTS = pointCloud(220000, true, false);

// what the inside of a thing looks like, by what it is
const INSIDE = {
  oak: [0.66, 0.5, 0.31], birch: [0.78, 0.68, 0.5], giant: [0.6, 0.42, 0.26], dead: [0.5, 0.42, 0.32], log: [0.64, 0.48, 0.3], pine: [0.72, 0.55, 0.34],
  bush: [0.42, 0.36, 0.22], fern: [0.35, 0.42, 0.22], shrooms: [0.86, 0.82, 0.72], rock: [0.47, 0.46, 0.44], isle: [0.45, 0.35, 0.25],
  house: [0.6, 0.55, 0.47], tower: [0.52, 0.5, 0.47], build: [0.5, 0.48, 0.44]
};
const MONO_IN = [[0.46, 0.45, 0.43], [0.58, 0.5, 0.39], [0.26, 0.26, 0.28], [0.7, 0.69, 0.65]];
// the crater walls: a sphere of points, kept where the sphere is inside something solid
// (each crater keeps its wall as C.pts: [x y z  nx ny nz  r g b] a point)
function shellFor(C) {
  const cx = C.x, cy = C.y, cz = C.z, r = C.r * CR_MAX;   // (r: as far as this crater can reach)
  // only the things the sphere can reach: a distance field never changes faster than distance, so one more than r from the middle is out
  const all = solidsNear(cx, cy, cz, r + 0.5), allTags = _nearTag.slice(), list = [], tags = [];
  for (let j = 0; j < all.length; j += 2) if (all[j](cx, cy, cz) < r + 0.3) { list.push(all[j], all[j + 1]); tags.push(allTags[j >> 1]); }
  // the islands' houses and towers are hollow in their shapes (walls round rooms); a blast should find them solid, so their outlines
  // (the boxes and drums walking bumps into) count as solid all through
  nearIsles(cx, cz, w => {
    if (w.solids) for (const q of w.solids) {
      let f;
      if (q[0] === 0) {
        const [, bx, by, bz, ux, uz, wx, wz, hx, hy, hz] = q;
        f = (x, y, z) => { const dx = x - bx, dz = z - bz, qa = Math.abs(dx * ux + dz * uz) - hx, qy = Math.abs(y - by) - hy, qd = Math.abs(dx * wx + dz * wz) - hz;
          return Math.hypot(Math.max(qa, 0), Math.max(qy, 0), Math.max(qd, 0)) + Math.min(Math.max(qa, qy, qd), 0); };
      } else {
        const [, bx, by, bz, , , , , rr, h] = q;
        f = (x, y, z) => { const qr = Math.hypot(x - bx, z - bz) - rr, qy = Math.abs(y - (by + h / 2)) - h / 2;
          return Math.hypot(Math.max(qr, 0), Math.max(qy, 0)) + Math.min(Math.max(qr, qy), 0); };
      }
      if (f(cx, cy, cz) < r + 0.3) { list.push(f, 0.3); tags.push(q[0] === 0 ? 'house' : 'tower'); }
    }
  });
  if (!list.length) return null;
  const R0 = C.r * 1.05, sp = Math.max(0.13, Math.sqrt((4 * Math.PI * R0 * R0 * 1.25) / 16000)), N = Math.ceil((4 * Math.PI * R0 * R0 * 1.25) / (sp * sp)), out = [];
  C.ps = sp * 1.55;
  const GA = Math.PI * (3 - Math.sqrt(5)), F = (x, y, z) => Math.hypot(x, y, z) - crR(C, x, y, z), e = 0.04, others = overlapping(C);
  for (let i = 0; i < N; i++) {
    const y = 1 - (2 * (i + 0.5)) / N, rr = Math.sqrt(1 - y * y), a = i * GA, nx = Math.cos(a) * rr, nz = Math.sin(a) * rr;
    // out along this direction to where the ragged surface is (a few steps of r = crR(r * direction))
    // (first a rough place, to throw out the directions that end in open air cheaply; then the exact one)
    let rad = crR(C, nx * C.r, y * C.r, nz * C.r);
    let x = cx + nx * rad, py = cy + y * rad, z = cz + nz * rad, best = 1e9, bi = -1;
    for (let j = 0; j < list.length; j += 2) { const d = list[j](x, py, z); if (d < best) { best = d; bi = j >> 1; } }
    if (best > 0.4) continue;
    rad = crR(C, nx * rad, y * rad, nz * rad); rad = crR(C, nx * rad, y * rad, nz * rad);
    const ox = nx * rad, oy = y * rad, oz = nz * rad;
    x = cx + ox; py = cy + oy; z = cz + oz; best = 1e9;
    for (let j = 0; j < list.length; j += 2) { const d = list[j](x, py, z); if (d < best) { best = d; bi = j >> 1; } }
    if (best > -0.02) continue;              // not inside anything
    if (py < groundH(seed, x, z) - 0.05 && py < groundC(x, z) - 0.05) continue;   // (below the ground the bowl is the ground's own)
    let gone = false;                        // blown away by another crater
    for (const o of others) if (inCrater(o, x, py, z)) { gone = true; break; }
    if (gone) continue;
    // the surface's own slant (the noise's), facing into the hole
    let gx = F(ox + e, oy, oz) - F(ox - e, oy, oz), gy = F(ox, oy + e, oz) - F(ox, oy - e, oz), gz = F(ox, oy, oz + e) - F(ox, oy, oz - e);
    const gl = Math.hypot(gx, gy, gz) || 1; gx /= -gl; gy /= -gl; gz /= -gl;
    const tag = tags[bi];
    let c = typeof tag === 'number' ? MONO_IN[tag % 4] : INSIDE[tag] || INSIDE.rock;
    // grain, and scorch: blackened in patches, worst where the blast went deepest
    const h = hash3(x * 3.1, py * 3.1, z * 3.1), sc = vn3(ox * 2.2, oy * 2.2, oz * 2.2, C.s + 31), ring = 0.5 + 0.5 * Math.sin((Math.hypot(x - cx, z - cz) + py * 0.2) * 9);
    const woody = typeof tag === 'string' && INSIDE[tag] && !['rock', 'isle', 'house', 'tower', 'build'].includes(tag);
    let k = (0.8 + 0.25 * h) * (woody ? 0.85 + 0.15 * ring : 1);
    if (sc + 0.25 * h < 0.25 + 0.35 * (rad / C.r - 0.78)) k *= 0.3 + 0.35 * h;
    out.push(x, py, z, gx, gy, gz, c[0] * k, c[1] * k, c[2] * k);
  }
  return out.length ? Float32Array.from(out) : null;
}
// a lump's surface: points on its ragged outside, stone with grain, moss on what faces up
function blobPts(B) {
  const R0 = B.r * 1.05, sp = 0.12, N = Math.ceil((4 * Math.PI * R0 * R0 * 1.25) / (sp * sp)), out = [];
  const GA = Math.PI * (3 - Math.sqrt(5)), F = (x, y, z) => Math.hypot(x, y, z) - crR(B, x, y, z), e = 0.04;
  for (let i = 0; i < N; i++) {
    const y = 1 - (2 * (i + 0.5)) / N, rr = Math.sqrt(1 - y * y), a = i * GA, nx = Math.cos(a) * rr, nz = Math.sin(a) * rr;
    let rad = B.r;
    for (let it = 0; it < 3; it++) rad = crR(B, nx * rad, y * rad, nz * rad);
    const ox = nx * rad, oy = y * rad, oz = nz * rad, x = B.x + ox, py = B.y + oy, z = B.z + oz;
    if (py < groundC(x, z) - 0.1) continue;   // (sunk into the ground)
    let gx = F(ox + e, oy, oz) - F(ox - e, oy, oz), gy = F(ox, oy + e, oz) - F(ox, oy - e, oz), gz = F(ox, oy, oz + e) - F(ox, oy, oz - e);
    const gl = Math.hypot(gx, gy, gz) || 1; gx /= gl; gy /= gl; gz /= gl;
    const h = hash3(x * 4.1, py * 4.1, z * 4.1), m = vn3(ox * 1.7, oy * 1.7, oz * 1.7, B.s + 3), c = INSIDE.build;
    let col = [c[0] * (0.78 + 0.3 * h), c[1] * (0.78 + 0.3 * h), c[2] * (0.78 + 0.3 * h)];
    if (gy > 0.55 && m > 0.55) col = [0.2 + 0.08 * h, 0.32 + 0.1 * h, 0.13];            // moss on top
    else if (m < 0.22) col = col.map(v => v * 0.6);                                     // dark cracks
    out.push(x, py, z, gx, gy, gz, col[0], col[1], col[2]);
  }
  return Float32Array.from(out);
}
// the other craters that can reach into this one's space
function overlapping(C) {
  return CRATERS.filter(o => o !== C && Math.hypot(o.x - C.x, o.y - C.y, o.z - C.z) < (o.r + C.r) * CR_MAX);
}
// (asked for as often as anything changes; done at most once a frame, in updateLauncher)
let SHELLS_DIRTY = false;
function rebuildShells() { SHELLS_DIRTY = true; }
function rebuildShellsNow() {
  const S = SHELL_PTS;
  let n = 0;
  const put = (p, i, size) => { S.pos.set(p.subarray(i, i + 3), n * 3); S.nrm.set(p.subarray(i + 3, i + 6), n * 3); S.col.set(p.subarray(i + 6, i + 9), n * 3); S.sa[n * 2] = size; S.sa[n * 2 + 1] = 1; n++; };
  const near = (a, b, ra, rb) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) < (ra + rb) * CR_MAX;
  // lumps: less what a later crater blew out of them, and less what lies inside another lump
  for (let bi = BLOBS.length - 1; bi >= 0 && n < S.max; bi--) {
    const B = BLOBS[bi], p = B.pts;
    if (!p) continue;
    const cut = CRATERS.filter(c => c.t > B.t && near(c, B, c.r, B.r)), other = BLOBS.filter(o => o !== B && near(o, B, o.r, B.r));
    for (let i = 0; i < p.length && n < S.max; i += 9) {
      let gone = false;
      for (const c of cut) if (inCrater(c, p[i], p[i + 1], p[i + 2])) { gone = true; break; }
      if (!gone) for (const o of other) if (inBlob(o, p[i], p[i + 1], p[i + 2])) { gone = true; break; }
      if (!gone) put(p, i, 0.19);
    }
  }
  // crater walls: less what another crater took away, and less what a later lump filled in
  for (let ci = CRATERS.length - 1; ci >= 0 && n < S.max; ci--) {   // newest first, so the oldest are what is dropped when full
    const C = CRATERS[ci], p = C.pts;
    if (!p) continue;
    const others = overlapping(C), fill = BLOBS.filter(B => B.t > C.t && near(B, C, B.r, C.r));
    for (let i = 0; i < p.length && n < S.max; i += 9) {
      let gone = false;
      for (let k = 0; k < others.length && !gone; k++) if (inCrater(others[k], p[i], p[i + 1], p[i + 2])) gone = true;
      for (let k = 0; k < fill.length && !gone; k++) if (inBlob(fill[k], p[i], p[i + 1], p[i + 2])) gone = true;
      if (!gone) put(p, i, C.ps || 0.2);
    }
  }
  S.n = n; S.geo.setDrawRange(0, n);
  for (const k of ['position', 'color', 'nrm', 'sa']) S.geo.attributes[k].needsUpdate = true;
}

function groundC(x, z) { return groundH(seed, x, z) - dentAt(x, z); }
function addPart(x, y, z, vx, vy, vz, life, size, grow, col, kind) {
  if (PARTS.length >= PART_PTS.max) PARTS.shift();
  PARTS.push({ x, y, z, vx, vy, vz, life, age: 0, size, grow, col, kind });
}

// --- the 3D models: flat-shaded in bands, lit by the hour, drawn into the low-resolution picture
const TOON_U = { sunDirV: { value: new THREE.Vector3(0, 1, 0) }, ambCol: U.ambCol, sunCol: U.sunCol, sunK: U.sunK };
const toonMats = {};
function toon(hex, glow) {
  const key = hex + (glow ? 'g' : '');
  if (toonMats[key]) return toonMats[key];
  return (toonMats[key] = new THREE.ShaderMaterial({
    uniforms: Object.assign({ base: { value: new THREE.Color().setHex(hex, THREE.LinearSRGBColorSpace) }, glow: { value: glow ? 1 : 0 } }, TOON_U),
    vertexShader: `varying vec3 vn; void main() { vn = normalize(normalMatrix * normal); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `uniform vec3 base, sunDirV, ambCol, sunCol; uniform float sunK, glow; varying vec3 vn;
      void main() {
        if (glow > 0.5) { gl_FragColor = vec4(base, 1.0); return; }
        float l = dot(normalize(vn), sunDirV), b = l > 0.6 ? 1.0 : l > 0.15 ? 0.6 : l > -0.3 ? 0.25 : 0.0;   // light in a few hard bands
        float rim = 1.0 - abs(normalize(vn).z);
        gl_FragColor = vec4(base * (0.62 * ambCol + 0.75 * sunK * b * sunCol) * (1.0 - 0.18 * rim), 1.0);
      }`
  }));
}
function part(geo, hex, x, y, z, rx = 0, ry = 0, rz = 0, glow) {
  const m = new THREE.Mesh(geo, toon(hex, glow));
  m.position.set(x, y, z); m.rotation.set(rx, ry, rz);
  return m;
}
const cyl = (r0, r1, len, seg = 10) => new THREE.CylinderGeometry(r0, r1, len, seg).rotateX(Math.PI / 2);   // along z
const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
function rocketModel(scale) {
  const g = new THREE.Group();
  g.add(part(cyl(0.05, 0.05, 0.34), 0x3f4b2c, 0, 0, 0.02));
  g.add(part(new THREE.ConeGeometry(0.05, 0.2, 10).rotateX(-Math.PI / 2), 0x55633a, 0, 0, -0.25));
  g.add(part(cyl(0.052, 0.052, 0.03), 0xc9a227, 0, 0, -0.13));
  g.add(part(cyl(0.025, 0.03, 0.14), 0x2b2b28, 0, 0, 0.25));
  for (let i = 0; i < 4; i++) g.add(part(box(0.005, 0.07, 0.09), 0x2f3824, Math.cos(i * Math.PI / 2) * 0.05, Math.sin(i * Math.PI / 2) * 0.05, 0.26, 0, 0, i * Math.PI / 2));
  g.scale.setScalar(scale);
  return g;
}
// the tool, in the eye's own space (it does not move through the world, so it is drawn with its own camera after the world)
const VM = new THREE.Scene(), vmCam = new THREE.PerspectiveCamera(FOVY, 1, 0.1, 4000);
const LAUNCH = new THREE.Group();
// the glowing parts take the colour of the ammo picked: their own materials, not shared with anything else
function glowMat() { return new THREE.ShaderMaterial({ uniforms: { base: { value: new THREE.Color() } }, vertexShader: `void main() { gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`, fragmentShader: `uniform vec3 base; void main() { gl_FragColor = vec4(base, 1.0); }` }); }
const ACCENT = glowMat(), ACCENT_DIM = glowMat();
function setAccent(hex) {
  ACCENT.uniforms.base.value.setHex(hex, THREE.LinearSRGBColorSpace);
  ACCENT_DIM.uniforms.base.value.setHex(hex, THREE.LinearSRGBColorSpace).multiplyScalar(0.45);
}
{
  const BODY = 0x2c3038, SHELL = 0x59626e, MET = 0x1f2226, LIGHT = 0x8c96a2, BAT = 0x434a54;
  const glow = (geo, x, y, z, rx = 0, ry = 0, rz = 0, dim) => { const m = new THREE.Mesh(geo, dim ? ACCENT_DIM : ACCENT); m.position.set(x, y, z); m.rotation.set(rx, ry, rz); return m; };
  LAUNCH.add(part(box(0.1, 0.11, 0.3), BODY, 0, 0, -0.1));                                   // the body
  LAUNCH.add(part(box(0.112, 0.026, 0.26), SHELL, 0, 0.063, -0.11));                         // its top plate
  LAUNCH.add(glow(box(0.02, 0.006, 0.2), 0, 0.078, -0.11, 0, 0, 0, true));                   // a glowing strip along the top
  LAUNCH.add(part(box(0.016, 0.07, 0.22), SHELL, 0.057, -0.008, -0.1));                      // side plates
  LAUNCH.add(part(box(0.016, 0.07, 0.22), SHELL, -0.057, -0.008, -0.1));
  LAUNCH.add(glow(box(0.004, 0.04, 0.12), -0.066, 0.0, -0.1));                               // the readout, on the side facing the eye
  LAUNCH.add(part(cyl(0.046, 0.046, 0.22, 16), BODY, 0, 0, -0.35));                          // the barrel
  for (let i = 0; i < 4; i++) {                                                               // coils round the barrel
    LAUNCH.add(part(cyl(0.07, 0.07, 0.016, 16), MET, 0, 0, -0.29 - i * 0.042));
    LAUNCH.add(glow(cyl(0.064, 0.064, 0.024, 16), 0, 0, -0.29 - i * 0.042, 0, 0, 0, i % 2 === 1));
  }
  LAUNCH.add(part(cyl(0.068, 0.05, 0.04, 16), MET, 0, 0, -0.47));                            // emitter ring
  LAUNCH.add(glow(cyl(0.04, 0.04, 0.02, 16), 0, 0, -0.488));                                 // its glowing core
  for (let i = 0; i < 3; i++) {                                                               // three prongs reaching forward
    const a = i * Math.PI * 2 / 3 + Math.PI / 2;
    LAUNCH.add(part(box(0.016, 0.016, 0.13), LIGHT, Math.cos(a) * 0.06, Math.sin(a) * 0.06, -0.53, 0, 0, a));
    LAUNCH.add(glow(box(0.01, 0.01, 0.02), Math.cos(a) * 0.06, Math.sin(a) * 0.06, -0.6));
  }
  LAUNCH.add(part(cyl(0.026, 0.026, 0.18, 10), BAT, 0.074, 0.03, -0.08));                    // a canister on the right
  LAUNCH.add(glow(box(0.006, 0.018, 0.12), 0.1, 0.03, -0.08, 0, 0, 0, true));
  LAUNCH.add(part(box(0.09, 0.1, 0.1), BAT, 0, -0.005, 0.1));                                // the power pack at the back
  LAUNCH.add(glow(box(0.092, 0.012, 0.05), 0, 0.02, 0.1, 0, 0, 0, true));
  LAUNCH.add(part(box(0.045, 0.14, 0.055), MET, 0, -0.12, 0.0, 0.28));                       // grip
  LAUNCH.add(part(box(0.012, 0.04, 0.06), LIGHT, 0, -0.07, -0.06));                          // trigger
  // the flash at the emitter, in the ammo's colour
  const flash = new THREE.Group();
  flash.add(glow(new THREE.OctahedronGeometry(0.09, 0), 0, 0, -0.64));
  flash.add(glow(new THREE.OctahedronGeometry(0.06, 0), 0.04, 0.03, -0.72, 0.5, 0.3, 0));
  flash.add(glow(new THREE.OctahedronGeometry(0.055, 0), -0.035, -0.025, -0.7, 0.2, 0.9, 0));
  flash.visible = false;
  LAUNCH.add(flash); LAUNCH.userData.flash = flash;
  LAUNCH.visible = false;
  VM.add(LAUNCH);
}
setAccent(AMMO[0].col);
const ROCKETS = [];   // the models of the rockets in flight (in the world)
function rocketMesh() {
  const m = rocketModel(1.4);
  m.traverse(o => o.layers.set(1));
  m.frustumCulled = false;
  splatScene.add(m);
  return m;
}
const _sv = new THREE.Vector3();
function renderLauncher() {
  if (!LAUNCH.visible) return;
  vmCam.fov = PL.base; vmCam.aspect = camera.aspect; vmCam.updateProjectionMatrix();
  _sv.copy(U.sunDir.value).transformDirection(camera.matrixWorldInverse);
  TOON_U.sunDirV.value.copy(_sv);
  renderer.clearDepth();
  renderer.render(VM, vmCam);
}

// --- sound: made on the spot, nothing to load
let AC = null;
function audio() { if (!AC) try { AC = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { AC = false; } if (AC && AC.state === 'suspended') AC.resume(); return AC; }
function noise(ac, secs) { const b = ac.createBuffer(1, Math.ceil(ac.sampleRate * secs), ac.sampleRate), d = b.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; const s = ac.createBufferSource(); s.buffer = b; return s; }
function tone(ac, type, f0, f1, secs, vol, t0) {
  const o = ac.createOscillator(), g = ac.createGain();
  o.type = type; o.frequency.setValueAtTime(f0, t0); o.frequency.exponentialRampToValueAtTime(f1, t0 + secs);
  g.gain.setValueAtTime(vol, t0); g.gain.exponentialRampToValueAtTime(0.0001, t0 + secs);
  o.connect(g).connect(ac.destination); o.start(t0); o.stop(t0 + secs + 0.02);
}
function hiss(ac, type, f0, f1, secs, vol, t0, q = 0.9) {
  const n = noise(ac, secs + 0.05), f = ac.createBiquadFilter(), g = ac.createGain();
  f.type = type; f.Q.value = q; f.frequency.setValueAtTime(f0, t0); f.frequency.exponentialRampToValueAtTime(f1, t0 + secs * 0.8);
  g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(vol, t0 + 0.012); g.gain.exponentialRampToValueAtTime(0.0001, t0 + secs);
  n.connect(f).connect(g).connect(ac.destination); n.start(t0); n.stop(t0 + secs + 0.05);
}
function sndFire(kind) {
  const ac = audio(); if (!ac) return; const t0 = ac.currentTime;
  if (kind === 'rocket') { hiss(ac, 'bandpass', 300, 2600, 0.55, 0.6, t0); tone(ac, 'triangle', 140, 45, 0.2, 0.5, t0); }
  else if (kind === 'drill') { tone(ac, 'square', 1400, 300, 0.12, 0.12, t0); tone(ac, 'sawtooth', 2200, 900, 0.08, 0.06, t0); }
  else if (kind === 'mega') { hiss(ac, 'lowpass', 900, 120, 0.9, 0.7, t0); tone(ac, 'sine', 70, 30, 0.6, 0.8, t0); }
  else if (kind === 'build') { tone(ac, 'sine', 260, 120, 0.12, 0.35, t0); hiss(ac, 'bandpass', 900, 400, 0.15, 0.2, t0); }
  else { tone(ac, 'sine', 520, 1040, 0.18, 0.18, t0); tone(ac, 'triangle', 780, 1560, 0.22, 0.1, t0 + 0.05); }
}
function sndHit(kind, dist) {
  const ac = audio(); if (!ac) return;
  const t0 = ac.currentTime + Math.min(1.5, dist / 340), vol = Math.min(1, 14 / (dist + 8));
  if (kind === 'rocket') { hiss(ac, 'lowpass', 2000, 110, 1.7, vol, t0); tone(ac, 'sine', 85, 30, 0.65, vol, t0); }
  else if (kind === 'mega') { hiss(ac, 'lowpass', 2400, 60, 3.2, Math.min(1, vol * 2), t0); tone(ac, 'sine', 60, 18, 1.4, Math.min(1, vol * 2), t0); }
  else if (kind === 'drill') { hiss(ac, 'bandpass', 3000, 700, 0.35, vol * 0.5, t0, 2); tone(ac, 'square', 180, 60, 0.25, vol * 0.15, t0); }
  else if (kind === 'build') { tone(ac, 'sine', 110, 55, 0.3, vol * 0.8, t0); hiss(ac, 'lowpass', 700, 150, 0.5, vol * 0.5, t0); }
  else { tone(ac, 'sine', 660, 1320, 0.35, vol * 0.3, t0); tone(ac, 'sine', 990, 1980, 0.4, vol * 0.2, t0 + 0.08); }
}

// --- the bar at the bottom: what the tool fires
const BAR = document.createElement('div');
BAR.style.cssText = 'position:fixed;left:50%;bottom:36px;transform:translateX(-50%);display:none;gap:6px;padding:6px;background:rgba(13,20,24,0.72);border:2px solid #0a0f12;box-shadow:0 0 0 2px rgba(232,226,208,0.18);image-rendering:pixelated;z-index:5';
const BAR_NAME = document.createElement('div');
BAR_NAME.style.cssText = 'position:fixed;left:50%;bottom:114px;transform:translateX(-50%);font:bold 13px ui-monospace,Menlo,Consolas,monospace;letter-spacing:2px;color:#e8e2d0;text-shadow:0 1px 0 #000;opacity:0;transition:opacity .4s;pointer-events:none;text-transform:uppercase';
document.body.appendChild(BAR); document.body.appendChild(BAR_NAME);
// 12x12 pixel icons: one letter a colour
const ICONS = {
  rocket: ['..........cc', '.........cyc', '........ggc.', '.......ggg..', '......ggg...', '.....ggg....', '....ggg.....', '...ggg......', '.oggg.......', 'oorg........', '.oo.........', 'o...........'],
  drill: ['............', '....bbbb....', '...bwbbbb...', '..bbbwbbbb..', '...bbbbwb...', '....bwbbb...', '.....bbwb...', '......bb....', '......bb....', '.......b....', '.......b....', '............'],
  mega: ['.......y....', '......y.....', '.....oo.....', '....kkkk....', '..kkkkkkkk..', '.kkwkkkkkkk.', '.kwkkkkkkkk.', '.kkkkkkkkkk.', '.kkkkkkkkkk.', '..kkkkkkkk..', '...kkkkkk...', '............'],
  build: ['............', '...ssssss...', '..sggsssss..', '.sgggssssds.', '.sssssssdss.', '.ssssssssss.', '.sdsssssssd.', '.ssssdsssss.', '..sssssssd..', '...ssssss...', '............', '............'],
  repair: ['....p.......', '...ppp...p..', '....p...ppp.', '.........p..', '..pw........', '..pwww......', '...wwww.....', '....wwww....', '.....wwww...', '......www...', '.......w....', '............']
};
const ICOL = { c: '#e0b040', y: '#ffe08a', g: '#5c6e3c', o: '#ff8a2a', r: '#ff4a3a', b: '#58c8ef', w: '#e8f4ff', k: '#2a2e36', s: '#8a8780', d: '#55524c', p: '#d890ff' };
const SLOTS = AMMO.map((a, i) => {
  const el = document.createElement('div');
  el.style.cssText = 'position:relative;width:52px;height:52px;background:#151c21;border:2px solid #2c363d;cursor:pointer';
  const cv = document.createElement('canvas'); cv.width = 12; cv.height = 12;
  cv.style.cssText = 'position:absolute;left:8px;top:8px;width:36px;height:36px;image-rendering:pixelated';
  const c = cv.getContext('2d');
  ICONS[a.key].forEach((row, y) => [...row].forEach((ch, x) => { if (ch !== '.') { c.fillStyle = ICOL[ch]; c.fillRect(x, y, 1, 1); } }));
  const k = document.createElement('div');
  k.textContent = i + 1;
  k.style.cssText = 'position:absolute;left:3px;top:1px;font:bold 10px ui-monospace,monospace;color:#8a969e';
  el.appendChild(cv); el.appendChild(k);
  el.addEventListener('mousedown', e => { e.stopPropagation(); pickAmmo(i); });
  el.addEventListener('touchstart', e => { e.stopPropagation(); e.preventDefault(); pickAmmo(i); }, { passive: false });
  BAR.appendChild(el);
  return el;
});
let barNameT = 0;
function pickAmmo(i) {
  LAUNCHER.ammo = ((i % AMMO.length) + AMMO.length) % AMMO.length;
  const a = AMMO[LAUNCHER.ammo], hex = '#' + a.col.toString(16).padStart(6, '0');
  SLOTS.forEach((el, j) => { el.style.borderColor = j === LAUNCHER.ammo ? hex : '#2c363d'; el.style.background = j === LAUNCHER.ammo ? '#22303a' : '#151c21'; el.style.transform = j === LAUNCHER.ammo ? 'translateY(-4px)' : ''; });
  setAccent(a.col);
  BAR_NAME.textContent = a.name; BAR_NAME.style.color = hex; BAR_NAME.style.opacity = 1;
  clearTimeout(barNameT); barNameT = setTimeout(() => (BAR_NAME.style.opacity = 0), 1200);
  LAUNCHER.kick = Math.max(LAUNCHER.kick, 0.35);   // (a little twitch as it switches)
}
pickAmmo(0); BAR_NAME.style.opacity = 0;
addEventListener('keydown', e => {
  if (/^Digit[1-5]$/.test(e.code)) pickAmmo(+e.code.slice(5) - 1);
  if (e.code === 'KeyQ') pickAmmo(LAUNCHER.ammo - 1);
  if (e.code === 'KeyE') pickAmmo(LAUNCHER.ammo + 1);
});

const FLASH = document.createElement('div');
FLASH.style.cssText = 'position:fixed;inset:0;background:#ffd890;opacity:0;pointer-events:none;mix-blend-mode:screen';
document.body.appendChild(FLASH);
document.getElementById('start').addEventListener('click', () => { LAUNCH.visible = true; BAR.style.display = 'flex'; audio(); });
if (isTouch) {
  const b = document.createElement('div');
  b.textContent = 'FIRE';
  b.style.cssText = 'position:fixed;right:30px;bottom:170px;width:84px;height:84px;border-radius:42px;background:rgba(255,120,60,0.25);border:1px solid rgba(255,200,160,0.6);color:#ffe;display:flex;align-items:center;justify-content:center;font:bold 14px monospace;touch-action:none;user-select:none';
  b.addEventListener('touchstart', e => { LAUNCHER.trigger = true; e.preventDefault(); }, { passive: false });
  b.addEventListener('touchend', () => (LAUNCHER.trigger = false));
  document.body.appendChild(b);
}
const hexRGB = h => [((h >> 16) & 255) / 255, ((h >> 8) & 255) / 255, (h & 255) / 255];
const _fd = new THREE.Vector3();
function fire() {
  const A = AMMO[LAUNCHER.ammo];
  if (A.lob) { throwGrenade(A); LAUNCHER.kick = 0.9; PL.trauma = Math.min(1, PL.trauma + 0.06); sndFire('build'); return; }
  camera.getWorldDirection(_fd);
  const P = camera.position, rx = Math.cos(PL.vYaw), rz = -Math.sin(PL.vYaw);
  const x = P.x + _fd.x * 0.75 + rx * 0.2, y = P.y + _fd.y * 0.75 - 0.15, z = P.z + _fd.z * 0.75 + rz * 0.2;
  // aimed at where the crosshair points, from the tool's emitter
  const tx = P.x + _fd.x * 80, ty = P.y + _fd.y * 80, tz = P.z + _fd.z * 80, dl = Math.hypot(tx - x, ty - y, tz - z);
  const m = { kind: A.key, A, x, y, z, dx: (tx - x) / dl, dy: (ty - y) / dl, dz: (tz - z) / dl, went: 0, puff: 0, spin: 0, mesh: null, col: hexRGB(A.col) };
  if (A.key === 'rocket' || A.key === 'mega') { m.mesh = ROCKETS.pop() || rocketMesh(); m.mesh.scale.setScalar(A.key === 'mega' ? 3.2 : 1.4); }
  MISSILES.push(m);
  MP.shot({ kind: A.key, x, y, z, dx: m.dx, dy: m.dy, dz: m.dz });
  LAUNCHER.kick = A.key === 'mega' ? 1.3 : A.key === 'drill' ? 0.5 : 1; LAUNCHER.flash = A.key === 'mega' ? 0.12 : 0.05;
  PL.trauma = Math.min(1, PL.trauma + (A.key === 'mega' ? 0.35 : A.key === 'drill' ? 0.04 : 0.12));
  sndFire(A.key);
}
// does the shot touch something here?
function hitAt(x, y, z) {
  if (y < groundC(x, z) + 0.05) return true;
  const list = solidsNear(x, y, z, 0.4);
  return list.length > 0 && fieldAt(list, x, y, z) < 0.18;
}
// what is there, for the colour of the chips thrown out of it
function chipAt(x, y, z) {
  const all = solidsNear(x, y, z, 0.6); let best = 1e9, chip = null;
  for (let j = 0; j < all.length; j += 2) { const d = all[j](x, y, z); if (d < best) { best = d; const tag = _nearTag[j >> 1]; chip = typeof tag === 'number' ? MONO_IN[tag % 4] : INSIDE[tag] || null; } }
  return chip;
}
// --- edits. A blast, a drill, a lump or a repair is a short list of ops: ["c", x, y, z, r, k, s] a crater, ["b", x, y, z, r, s] a lump,
// ["r", x, y, z, R] a repair. In the shared world they go to the server, which numbers them (the order they apply in) and sends
// them to everyone, this player included: every machine then carves the same world. The effects (fire, debris, sound) play here
// at once, and on the other machines when the edit reaches them. Alone (?solo, or no server), they are numbered here.
function craterOp(x, y, z, r) {
  const ab = y - groundC(x, z), k = ab < r ? Math.max(0, r * 0.55 - Math.max(0, ab) * 0.6) : 0;
  return ['c', x, y, z, r, k, (Math.random() * 1e6) | 0];
}
// In the shared world an edit is shown here at once, numbered to come after everything known (1e12 + n); when the server's own
// numbering comes back (the same edit, with its nonce) those numbers replace these, so the order matches everyone else's
const PRED_T = 1e12;
function commit(ops, fx) {
  if (fx) playFx(fx);
  const r3 = v => typeof v === 'number' ? Math.round(v * 1000) / 1000 : v, clean = ops.map(o => o.map(r3));
  if (MP.live) {
    const n = ++MP.nonce;
    applyOps(clean.map(o => [PRED_T + ++MP.predN, ...o]), n);
    MP.send({ type: 'edit', n, ops: clean, fx });
  } else applyOps(clean.map(o => [++OPN, ...o]));
}
// every edit there is (in the shared world, the whole world's); the ones near the eye are made active (CRATERS, BLOBS)
const WORLD_OPS = [];
function applyOps(list, pend) {
  for (const [t, kind, ...a] of list) {
    if (t < PRED_T) OPN = Math.max(OPN, t);
    if (kind === 'c') WORLD_OPS.push({ kind, t, x: a[0], y: a[1], z: a[2], r: a[3], k: a[4], s: a[5], pts: null, pend });
    else if (kind === 'b') WORLD_OPS.push({ kind, t, x: a[0], y: a[1], z: a[2], r: a[3], s: a[4], pts: null, pend });
    else if (kind === 'r') {   // everything that reaches within R of the spot is undone (the server does the same)
      const [x, y, z, R] = a;
      for (let i = WORLD_OPS.length - 1; i >= 0; i--) { const o = WORLD_OPS[i]; if (Math.hypot(o.x - x, o.y - y, o.z - z) <= R + o.r) WORLD_OPS.splice(i, 1); }
    }
  }
  if (WORLD_OPS.length > 20000) WORLD_OPS.splice(0, WORLD_OPS.length - 20000);
  refreshActive();
}
const ACTIVE_R = 380, ACT = { x: 1e9, z: 1e9 };
// the server has numbered an edit of ours: give the early copies their real numbers (same edits, same order)
function confirmOps(n, list) {
  const mine = WORLD_OPS.filter(o => o.pend === n), real = list.filter(e => e[1] !== 'r');
  mine.forEach((o, i) => { o.t = real[i] ? real[i][0] : o.t; o.pend = undefined; });
  for (const e of list) OPN = Math.max(OPN, e[0]);
  refreshActive();
}
function dropOps(n) {   // refused (too many too fast): take back what was shown early
  for (let i = WORLD_OPS.length - 1; i >= 0; i--) if (WORLD_OPS[i].pend === n) WORLD_OPS.splice(i, 1);
  refreshActive();
}
function refreshActive() {
  const cx = camera.position.x, cz = camera.position.z, d = o => Math.hypot(o.x - cx, o.z - cz);
  const near = WORLD_OPS.filter(o => d(o) < ACTIVE_R + o.r);
  const cs = near.filter(o => o.kind === 'c'), bs = near.filter(o => o.kind === 'b');
  if (cs.length > 120) cs.sort((a, b) => d(a) - d(b)).length = 120;
  if (bs.length > 60) bs.sort((a, b) => d(a) - d(b)).length = 60;
  cs.sort((a, b) => a.t - b.t); bs.sort((a, b) => a.t - b.t);
  CRATERS.length = 0; CRATERS.push(...cs); BLOBS.length = 0; BLOBS.push(...bs);
  for (const C of CRATERS) if (!C.pts && !C.queued) { C.queued = true; WALL_Q.push(C); }
  for (const B of BLOBS) if (!B.pts && !B.queued) { B.queued = true; BLOB_Q.push(B); }
  ACT.x = cx; ACT.z = cz;
  rebuildShells();
}
const BLOB_Q = [];   // lumps whose surface is still to be worked out (one a frame)
// --- the effects of an edit, wherever it was made
function playFx(fx) {
  const { kind, x, y, z } = fx, chip = Array.isArray(fx.chip) ? fx.chip : null;
  if (![x, y, z].every(Number.isFinite)) return;
  if (kind === 'rocket' || kind === 'mega') {
    const big = kind === 'mega', k = big ? 2.2 : 1;
    debris(x, y, z, big ? 220 : 110, 5 * k, 18 * k, chip, !!fx.earth, big ? 1.8 : 1);
    for (let i = 0; i < (big ? 120 : 46); i++) {   // the fireball
      const a = Math.random() * Math.PI * 2, e = rnd(-0.3, 1), sp = rnd(2, 9) * k;
      addPart(x, y + 0.3, z, Math.cos(a) * sp * Math.cos(e), Math.sin(e) * sp + 2, Math.sin(a) * sp * Math.cos(e), rnd(0.25, 0.55) * (big ? 1.8 : 1), rnd(0.6, 1.3) * k, 2.5, null, 'fire');
    }
    for (let i = 0; i < (big ? 70 : 28); i++) addPart(x + rnd(-1, 1) * k, y + rnd(0, 1) * k, z + rnd(-1, 1) * k, rnd(-1, 1) * k, rnd(1.5, 4) * k, rnd(-1, 1) * k, rnd(2.5, 5) * (big ? 1.6 : 1), rnd(0.8, 1.4) * k, 1.3, null, 'smoke');
    feel(x, y, z, big ? 2.2 : 1.1, big ? 0.8 : 0.45, kind);
  } else if (kind === 'drill') {
    const dx = +fx.dx || 0, dy = +fx.dy || 0, dz = +fx.dz || 0;
    for (let i = 0; i < 40; i++) addPart(x, y, z, -dx * rnd(2, 8) + rnd(-3, 3), -dy * rnd(2, 8) + rnd(0, 4), -dz * rnd(2, 8) + rnd(-3, 3), rnd(0.8, 1.8), rnd(0.06, 0.14), 0, chip || [0.45, 0.42, 0.38], 'debris');
    for (let i = 0; i < 16; i++) addPart(x, y, z, rnd(-4, 4), rnd(-1, 5), rnd(-4, 4), rnd(0.15, 0.35), 0.12, 0.5, [0.6, 0.95, 1], 'spark');
    feel(x, y, z, 0.15, 0, 'drill');
  } else if (kind === 'build') {
    debris(x, y, z, 30, 2, 6, INSIDE.build, false, 0.8);
    for (let i = 0; i < 12; i++) addPart(x + rnd(-1, 1), y + rnd(0, 1), z + rnd(-1, 1), rnd(-1, 1), rnd(0.5, 2), rnd(-1, 1), rnd(1, 2), rnd(0.5, 0.9), 1.2, null, 'smoke');
    feel(x, y, z, 0.25, 0, 'build');
  } else if (kind === 'repair') {
    const R = 4;
    for (let i = 0; i < 70; i++) { const a = Math.random() * Math.PI * 2, rr = rnd(0, R); addPart(x + Math.cos(a) * rr, y + rnd(-1, 2), z + Math.sin(a) * rr, 0, rnd(1, 3), 0, rnd(0.5, 1.2), 0.14, 0.3, i % 3 ? [0.85, 0.6, 1] : [1, 1, 1], 'spark'); }
    feel(x, y, z, 0, 0.12, 'repair');
  }
}
function debris(x, y, z, n, spMin, spMax, chip, earth, size = 1) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2, up = rnd(0.25, 1), sp = rnd(spMin, spMax);
    const base = chip && Math.random() < 0.6 ? chip : earth ? (Math.random() < 0.6 ? [0.32, 0.24, 0.15] : [0.25, 0.38, 0.18]) : [0.42, 0.44, 0.4];
    const v = rnd(0.7, 1.2);
    addPart(x + rnd(-0.5, 0.5), y + rnd(0, 0.5), z + rnd(-0.5, 0.5), Math.cos(a) * sp * Math.sqrt(1 - up * up), sp * up + 3, Math.sin(a) * sp * Math.sqrt(1 - up * up),
      rnd(1.6, 3.4), rnd(0.12, 0.34) * size, 0, [base[0] * v, base[1] * v, base[2] * v], 'debris');
  }
}
function feel(x, y, z, shake, flash, kind) {
  const d = Math.hypot(camera.position.x - x, camera.position.y - y, camera.position.z - z);
  PL.trauma = Math.min(1, PL.trauma + Math.max(0, shake - d / 30));
  LAUNCHER.flash = Math.max(LAUNCHER.flash, Math.max(0, flash - d / 120));
  sndHit(kind, d);
}
// a blast: a ragged crater and smaller ones torn along the way the shot was going
function explode(x, y, z, dx = 0, dy = -1, dz = 0, big = false) {
  const r = (big ? CR_R * 2.6 : CR_R) * rnd(0.85, 1.15), above = y - groundC(x, z), chip = chipAt(x, y, z);
  const ops = [craterOp(x, y, z, r)];
  for (let i = 0, n = big ? 4 + (Math.random() < 0.5 ? 1 : 0) : 2 + (Math.random() < 0.5 ? 1 : 0); i < n; i++) {
    let ox = dx * 0.8 + rnd(-0.7, 0.7), oy = dy * 0.8 + rnd(-0.5, 0.6), oz = dz * 0.8 + rnd(-0.7, 0.7);
    const ol = Math.hypot(ox, oy, oz) || 1, dd = r * rnd(0.45, 0.85);
    ops.push(craterOp(x + ox / ol * dd, y + oy / ol * dd, z + oz / ol * dd, r * rnd(0.38, 0.62)));
  }
  commit(ops, { kind: big ? 'mega' : 'rocket', x, y, z, chip, earth: above < r * 0.8 });
}
// the drill: a short tunnel of small craters on into what it hit
function drill(x, y, z, dx, dy, dz) {
  const ops = [];
  for (let i = 0; i < 4; i++) { const d = i * 1.05 - 0.2; ops.push(craterOp(x + dx * d + rnd(-0.08, 0.08), y + dy * d + rnd(-0.08, 0.08), z + dz * d + rnd(-0.08, 0.08), rnd(0.85, 1.0))); }
  commit(ops, { kind: 'drill', x, y, z, dx, dy, dz, chip: chipAt(x, y, z) });
}
// the builder: a lump of rock where it landed (pushed a little into what it hit, so it sits rather than floats)
function build(x, y, z, dx, dy, dz, hit) {
  const r = rnd(1.3, 1.75), sink = hit ? r * 0.35 : 0;
  commit([['b', x + dx * sink, y + dy * sink, z + dz * sink, r, (Math.random() * 1e6) | 0]], { kind: 'build', x, y, z });
}
// repair: every crater and lump that reaches the spot is undone
function repair(x, y, z) { commit([['r', x, y, z, 4]], { kind: 'repair', x, y, z }); }
// --- ball physics: no engine, the world's own shape. A ball is pushed out of whatever it sinks into: the ground (its height, with the
// crater dents) and every solid's distance field, the same ones walking uses (trees, rocks, towers, islands, lumps; craters cut them).
// Bounce (some of the speed into the surface comes back), rest (a small bounce is none), friction along the surface, and rolling.
const GRAV = 19;
// (the solids round a place are looked up once and kept in `list` for the frame: a ball moves well under their reach in that time)
function worldD(x, y, z, list) {   // distance to the nearest surface (the ground's as a height, which is near enough for a small ball)
  const g = y - groundC(x, z);
  return list.length ? Math.min(g, fieldAt(list, x, y, z)) : g;
}
function worldN(x, y, z, list) {   // which way is out of it
  const e = 0.04, nx = worldD(x + e, y, z, list) - worldD(x - e, y, z, list), ny = worldD(x, y + e, z, list) - worldD(x, y - e, z, list), nz = worldD(x, y, z + e, list) - worldD(x, y, z - e, list);
  const l = Math.hypot(nx, ny, nz) || 1;
  return [nx / l, ny / l, nz / l];
}
const _ax = new THREE.Vector3(), _qs = new THREE.Quaternion();
function ballStep(b, dt, fine = 240) {   // b: { x y z  vx vy vz  r  bounce  grip  q (a Quaternion, how it is turned)  onGround }; fine: steps a second at most
  const n = Math.max(1, Math.ceil(dt * fine - 1e-6)), h = dt / n, sp0 = Math.hypot(b.vx, b.vy, b.vz);
  const list = b.list || solidsNear(b.x, b.y, b.z, b.r + 0.5 + sp0 * dt).slice();
  b.onGround = false;
  for (let i = 0; i < n; i++) {
    b.vy -= GRAV * h;
    b.x += b.vx * h; b.y += b.vy * h; b.z += b.vz * h;
    const d = worldD(b.x, b.y, b.z, list);
    if (d >= b.r) continue;
    const [nx, ny, nz] = worldN(b.x, b.y, b.z, list);
    b.x += nx * (b.r - d); b.y += ny * (b.r - d); b.z += nz * (b.r - d);   // out of it
    const vn = b.vx * nx + b.vy * ny + b.vz * nz;
    if (vn < 0) {
      const back = -vn < 2 ? 0 : b.bounce;                                  // a small bounce is a landing
      b.vx -= (1 + back) * vn * nx; b.vy -= (1 + back) * vn * ny; b.vz -= (1 + back) * vn * nz;
      if (-vn > 3) b.thud = Math.max(b.thud || 0, -vn);
    }
    // friction along the surface (it rolls, so it keeps going a while); downhill it gathers pace from gravity on its own
    const k = Math.exp(-h * b.grip);
    const tn = b.vx * nx + b.vy * ny + b.vz * nz;
    b.vx = (b.vx - tn * nx) * k + tn * nx; b.vy = (b.vy - tn * ny) * k + tn * ny; b.vz = (b.vz - tn * nz) * k + tn * nz;
    if (ny > 0.5) b.onGround = true;
    b.nx = nx; b.ny = ny; b.nz = nz;
  }
  // rolling: turned about the axis across its motion along the surface, by how far it went over its radius
  if (b.q && b.onGround) {
    const sp = Math.hypot(b.vx, b.vy, b.vz);
    if (sp > 0.05) { _ax.set(b.ny * b.vz - b.nz * b.vy, b.nz * b.vx - b.nx * b.vz, b.nx * b.vy - b.ny * b.vx).normalize(); _qs.setFromAxisAngle(_ax, -sp * dt / b.r); b.q.premultiply(_qs); }
  } else if (b.q && b.spin) { _qs.setFromAxisAngle(b.spin, dt * 7); b.q.premultiply(_qs); }   // tumbling in the air
}
// a grenade moves in fixed steps of 1/120 s (the solids round it looked up every fourth), both when thrown and when its path is
// foretold: the same steps from the same start give the same path, so the aim line shows exactly what the throw will do
const LOB_H = 1 / 120;
function lobStep(b) {
  if (!b.list || (b.k = (b.k || 0) + 1) % 4 === 0) { b.list = null; b.list = solidsNear(b.x, b.y, b.z, b.r + 0.6 + Math.hypot(b.vx, b.vy, b.vz) * LOB_H * 4).slice(); }
  ballStep(b, LOB_H, 120);
}
// --- the grenade
const GRENADES = [], GREN_POOL = [];
function grenadeMesh() {
  const g = new THREE.Group(), light = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.05, 0.05), glowMat());
  g.add(part(new THREE.IcosahedronGeometry(0.2, 1), 0x3b4231, 0, 0, 0));
  const band = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.028, 6, 18), ACCENT_DIM); g.add(band);
  g.add(part(cyl(0.05, 0.06, 0.08, 8), 0x26282a, 0, 0.2, 0, Math.PI / 2));
  light.position.set(0, 0.25, 0); light.material.uniforms.base.value.setRGB(1, 0.15, 0.1); g.add(light);
  g.userData.light = light;
  g.traverse(o => o.layers.set(1)); g.frustumCulled = false;
  splatScene.add(g);
  return g;
}
function lobVelocity(A) {   // thrown toward the crosshair, a little upward, plus how you were moving
  camera.getWorldDirection(_fd);
  return [_fd.x * A.speed + PL.vx * 0.6, _fd.y * A.speed + 4.5 + (vy || 0) * 0.3, _fd.z * A.speed + PL.vz * 0.6];
}
function throwGrenade(A) {
  const P = camera.position, rx = Math.cos(PL.vYaw), rz = -Math.sin(PL.vYaw), [vx, vyy, vz] = lobVelocity(A);
  camera.getWorldDirection(_fd);
  const g = { x: P.x + _fd.x * 0.7 + rx * 0.2, y: P.y + _fd.y * 0.7 - 0.12, z: P.z + _fd.z * 0.7 + rz * 0.2, vx, vy: vyy, vz, r: 0.22, bounce: 0.38, grip: 1.6,
    rot: new THREE.Quaternion(), spin: new THREE.Vector3(rnd(-1, 1), rnd(-1, 1), rnd(-1, 1)).normalize(), fuse: A.fuse, beep: 0, mesh: GREN_POOL.pop() || grenadeMesh() };
  g.mesh.visible = true;
  GRENADES.push(g);
  MP.shot({ kind: 'mega', lob: 1, x: g.x, y: g.y, z: g.z, vx: g.vx, vy: g.vy, vz: g.vz, fuse: A.fuse });
}
// someone else's shot: it flies and bounces here too (the same physics), but what it does arrives as their edit
function remoteShot(m) {
  const A = AMMO.find(a => a.key === m.kind);
  if (!A || ![m.x, m.y, m.z].every(Number.isFinite)) return;
  if (m.lob) {
    const g = { x: m.x, y: m.y, z: m.z, vx: +m.vx || 0, vy: +m.vy || 0, vz: +m.vz || 0, r: 0.22, bounce: 0.38, grip: 1.6, remote: true,
      rot: new THREE.Quaternion(), spin: new THREE.Vector3(rnd(-1, 1), rnd(-1, 1), rnd(-1, 1)).normalize(), fuse: Math.min(5, +m.fuse || 3), beep: 0, mesh: GREN_POOL.pop() || grenadeMesh() };
    g.mesh.visible = true; GRENADES.push(g);
    return;
  }
  const mm = { kind: A.key, A, x: m.x, y: m.y, z: m.z, dx: +m.dx || 0, dy: +m.dy || 0, dz: +m.dz || 0, went: 0, puff: 0, spin: 0, mesh: null, col: hexRGB(A.col), remote: true };
  if (A.key === 'rocket') { mm.mesh = ROCKETS.pop() || rocketMesh(); mm.mesh.scale.setScalar(1.4); }
  MISSILES.push(mm);
  const d = Math.hypot(camera.position.x - m.x, camera.position.y - m.y, camera.position.z - m.z);
  if (d < 120) { const ac = audio(); if (ac) { const v = Math.min(1, 8 / (d + 6)); if (A.key === 'rocket') hiss(ac, 'bandpass', 300, 2600, 0.5, 0.5 * v, ac.currentTime); else tone(ac, 'square', 1200, 400, 0.1, 0.1 * v, ac.currentTime); } }
}
function sndBeep(dist, hi) { const ac = audio(); if (!ac) return; tone(ac, 'square', hi ? 1760 : 1320, hi ? 1700 : 1300, 0.06, Math.min(0.12, 2 / (dist + 4)), ac.currentTime); }
function sndThud(dist, v) { const ac = audio(); if (!ac) return; const vol = Math.min(0.5, v / 30) * Math.min(1, 10 / (dist + 5)); tone(ac, 'sine', 140, 60, 0.12, vol, ac.currentTime); hiss(ac, 'lowpass', 600, 200, 0.1, vol * 0.5, ac.currentTime); }
function updateGrenades(dt) {
  for (let i = GRENADES.length - 1; i >= 0; i--) {
    const g = GRENADES[i];
    g.acc = (g.acc || 0) + dt;
    while (g.acc >= LOB_H && g.fuse > 0) { g.acc -= LOB_H; lobStep(g); g.fuse -= LOB_H; }
    // turned as it rolls (about the axis across its motion, by distance over radius), tumbling in the air
    if (g.onGround) { const sp = Math.hypot(g.vx, g.vy, g.vz); if (sp > 0.05) { _ax.set(g.ny * g.vz - g.nz * g.vy, g.nz * g.vx - g.nx * g.vz, g.nx * g.vy - g.ny * g.vx).normalize(); _qs.setFromAxisAngle(_ax, -sp * dt / g.r); g.rot.premultiply(_qs); } }
    else { _qs.setFromAxisAngle(g.spin, dt * 7); g.rot.premultiply(_qs); }
    const dist = Math.hypot(camera.position.x - g.x, camera.position.y - g.y, camera.position.z - g.z);
    if (g.thud) { sndThud(dist, g.thud); g.thud = 0; }
    // the beeps come faster as the fuse runs down; the light blinks with them
    g.beep -= dt;
    const every = g.fuse > 1.5 ? 0.5 : g.fuse > 0.6 ? 0.22 : 0.09;
    if (g.beep <= 0) { g.beep = every; g.blink = 0.05; sndBeep(dist, g.fuse < 0.6); }
    g.blink = (g.blink || 0) - dt;
    g.mesh.userData.light.visible = g.blink > 0;
    g.mesh.position.set(g.x, g.y, g.z); g.mesh.quaternion.copy(g.rot); g.mesh.updateMatrixWorld(true);
    if (g.fuse <= 0 || g.y < -500) {
      if (g.fuse <= 0 && !g.remote) explode(g.x, g.y, g.z, -(g.nx || 0), -(g.ny || 1), -(g.nz || 0), true);
      g.mesh.visible = false; GREN_POOL.push(g.mesh); GRENADES.splice(i, 1);
    }
  }
}
// where a throw now would go: the same ball physics as the real grenade, run for its whole fuse, so the line shows the arc, every
// bounce, the roll, and the spot where it goes off. Kept as a line of points every 12 cm, with the bounces marked
function lobPath(A) {
  const P = camera.position, rx = Math.cos(PL.vYaw), rz = -Math.sin(PL.vYaw), [vx, vyy, vz] = lobVelocity(A);
  camera.getWorldDirection(_fd);
  const b = { x: P.x + _fd.x * 0.7 + rx * 0.2, y: P.y + _fd.y * 0.7 - 0.12, z: P.z + _fd.z * 0.7 + rz * 0.2, vx, vy: vyy, vz, r: 0.22, bounce: 0.38, grip: 1.6 };
  const pts = [b.x, b.y, b.z], seg = [0], bounces = [];
  let px = b.x, py = b.y, pz = b.z, s = 0, landed = false;
  let still = 0;
  for (let st = 0; st < Math.round(A.fuse / LOB_H); st++) {
    lobStep(b);
    if (st % 3 !== 2 && !b.thud) continue;   // (drawn every third step: plenty for a line)
    if (b.thud) { bounces.push(b.x, b.y, b.z); b.thud = 0; landed = true; }
    if (b.onGround) landed = true;
    const L = Math.hypot(b.x - px, b.y - py, b.z - pz), n = Math.ceil(L / 0.12);
    for (let k = 1; k <= n; k++) { const u = k / n; pts.push(px + (b.x - px) * u, py + (b.y - py) * u, pz + (b.z - pz) * u); s += L / n; seg.push(landed ? -s : s); }
    px = b.x; py = b.y; pz = b.z;
    if (b.y < -500) break;
    still = b.onGround && Math.hypot(b.vx, b.vy, b.vz) < 0.08 ? still + 1 : 0;
    if (still > 6) break;   // come to rest: it stays there till the fuse runs out
  }
  return { pts, seg, bounces, end: [b.x, b.y, b.z] };
}
const WALL_Q = [];   // craters whose walls are still to be worked out
const _q = new THREE.Quaternion(), _zf = new THREE.Vector3(0, 0, -1), _dir = new THREE.Vector3();
function updateLauncher(dt) {
  if (SHELLS_DIRTY) { SHELLS_DIRTY = false; rebuildShellsNow(); }
  if (LAUNCHER.seed !== seed) {
    LAUNCHER.seed = seed; CRATERS.length = 0; BLOBS.length = 0; WORLD_OPS.length = 0; WALL_Q.length = 0; BLOB_Q.length = 0; PARTS.length = 0;
    for (const m of MISSILES) if (m.mesh) { m.mesh.visible = false; ROCKETS.push(m.mesh); }
    MISSILES.length = 0; rebuildShells();
    for (const g of GRENADES) { g.mesh.visible = false; GREN_POOL.push(g.mesh); }
    GRENADES.length = 0;
  }
  if (WALL_Q.length) { const C = WALL_Q.shift(); C.queued = false; if (CRATERS.includes(C)) { C.pts = shellFor(C); rebuildShells(); } }
  else if (BLOB_Q.length) { const B = BLOB_Q.shift(); B.queued = false; if (BLOBS.includes(B)) { B.pts = blobPts(B); rebuildShells(); } }
  if (Math.hypot(camera.position.x - ACT.x, camera.position.z - ACT.z) > 40 && WORLD_OPS.length) refreshActive();
  updateGrenades(dt);
  LAUNCHER.cool -= dt;
  if (LAUNCHER.trigger && LAUNCHER.cool <= 0 && (document.pointerLockElement === canvas || isTouch)) { fire(); LAUNCHER.cool = AMMO[LAUNCHER.ammo].cool; }
  // shots: a few sub-steps a frame so nothing thin is flown through
  for (let i = MISSILES.length - 1; i >= 0; i--) {
    const m = MISSILES[i], step = m.A.speed * dt, n = Math.max(1, Math.ceil(step / 0.4));
    let hit = false;
    for (let s = 0; s < n && !hit; s++) {
      m.x += m.dx * step / n; m.y += m.dy * step / n; m.z += m.dz * step / n; m.went += step / n;
      if (hitAt(m.x, m.y, m.z)) hit = true;
    }
    m.puff -= dt;
    if (m.puff <= 0) {
      if (m.mesh) { m.puff = 0.018; addPart(m.x - m.dx * 0.5, m.y - m.dy * 0.5, m.z - m.dz * 0.5, rnd(-0.3, 0.3), rnd(0.2, 0.8), rnd(-0.3, 0.3), rnd(0.6, 1.3), m.kind === 'mega' ? 0.7 : 0.28, 1.5, null, 'trail'); }
      else { m.puff = 0.012; addPart(m.x - m.dx * 0.3, m.y - m.dy * 0.3, m.z - m.dz * 0.3, rnd(-0.2, 0.2), rnd(-0.2, 0.2), rnd(-0.2, 0.2), rnd(0.2, 0.45), m.kind === 'build' ? 0.2 : 0.12, 0.2, m.col, 'spark'); }
    }
    if (m.mesh) {
      m.spin += dt * 14;
      _q.setFromUnitVectors(_zf, _dir.set(m.dx, m.dy, m.dz));
      m.mesh.quaternion.copy(_q); m.mesh.rotateZ(m.spin);
      m.mesh.position.set(m.x, m.y, m.z); m.mesh.visible = true; m.mesh.updateMatrixWorld(true);
    }
    const out = m.went > m.A.range;
    if ((hit || out) && m.remote) { if (m.mesh) { m.mesh.visible = false; ROCKETS.push(m.mesh); } MISSILES.splice(i, 1); continue; }
    if (hit || out) {
      const bx = m.x - m.dx * 0.2, by = m.y - m.dy * 0.2, bz = m.z - m.dz * 0.2;
      if (m.kind === 'rocket' && hit) explode(bx, by, bz, m.dx, m.dy, m.dz);
      else if (m.kind === 'mega' && hit) explode(bx, by, bz, m.dx, m.dy, m.dz, true);
      else if (m.kind === 'drill' && hit) drill(m.x, m.y, m.z, m.dx, m.dy, m.dz);
      else if (m.kind === 'build') build(bx, by, bz, m.dx, m.dy, m.dz, hit);   // (thrown into the air, it sets where it stops)
      else if (m.kind === 'repair' && hit) repair(m.x, m.y, m.z);
      if (m.mesh) { m.mesh.visible = false; ROCKETS.push(m.mesh); }
      MISSILES.splice(i, 1);
    }
  }
  // particles
  const S = PART_PTS;
  let n = 0;
  const put = (x, y, z, c, size, a) => {
    if (n >= S.max) return;
    S.pos[n * 3] = x; S.pos[n * 3 + 1] = y; S.pos[n * 3 + 2] = z;
    S.col[n * 3] = c[0]; S.col[n * 3 + 1] = c[1]; S.col[n * 3 + 2] = c[2]; S.sa[n * 2] = size; S.sa[n * 2 + 1] = a; n++;
  };
  for (const m of MISSILES) {
    if (m.mesh) put(m.x - m.dx * 0.45, m.y - m.dy * 0.45, m.z - m.dz * 0.45, [1, 0.8, 0.35], m.kind === 'mega' ? 0.8 : 0.3, 1);   // the motor's glow
    else if (m.kind === 'build') { put(m.x, m.y, m.z, [0.5, 0.48, 0.44], 0.55, 1); put(m.x, m.y + 0.12, m.z, m.col, 0.25, 1); }   // a lump of rock, glowing where it was shaped
    else { put(m.x, m.y, m.z, [1, 1, 1], 0.16, 1); put(m.x - m.dx * 0.15, m.y - m.dy * 0.15, m.z - m.dz * 0.15, m.col, 0.3, 1); }   // a bolt
  }
  // the aim line, while a lobbed ammo is picked: dashes flowing along the path (bright in the air, dimmer once it is rolling), a mark at
  // each bounce, and the blast's own size drawn on the ground where it will go off. Sized by distance so it stays a few pixels wide
  if (AMMO[LAUNCHER.ammo].lob && LAUNCH.visible && (document.pointerLockElement === canvas || isTouch)) {
    // (worked out again only when the throw would be different: the eye moved or turned, or you are moving)
    const A = AMMO[LAUNCHER.ammo], key = [camera.position.x, camera.position.y, camera.position.z, PL.vYaw, PL.vPitch, PL.vx, PL.vz].map(v => v.toFixed(2)).join();
    LAUNCHER.pathAge = (LAUNCHER.pathAge || 0) + 1;
    if (!LAUNCHER.path || ((key !== LAUNCHER.pathKey || CRATERS.length + BLOBS.length !== LAUNCHER.pathOps) && LAUNCHER.pathAge >= 3)) { LAUNCHER.path = lobPath(A); LAUNCHER.pathKey = key; LAUNCHER.pathOps = CRATERS.length + BLOBS.length; LAUNCHER.pathAge = 0; }
    const path = LAUNCHER.path, c = hexRGB(A.col), dim = c.map(v => v * 0.55 + 0.12), cp = camera.position;
    const px = (x, y, z, k) => k * Math.max(0.035, 0.0045 * Math.hypot(x - cp.x, y - cp.y, z - cp.z));
    const P = path.pts, S = path.seg;
    for (let i = 3; i < P.length; i += 3) {
      const sv = S[i / 3], rolling = sv < 0, sd = Math.abs(sv);
      if (sd < 1.2) continue;                                     // (not right in front of the eye)
      if ((((sd * 1.6 - t * 5) % 1) + 1) % 1 < 0.42) continue;   // the gaps between dashes, moving along
      put(P[i], P[i + 1], P[i + 2], rolling ? dim : c, px(P[i], P[i + 1], P[i + 2], rolling ? 1.6 : 2), 1);
    }
    for (let i = 0; i < path.bounces.length; i += 3) {             // bounce marks: a small diamond
      const [bx, by, bz] = [path.bounces[i], path.bounces[i + 1], path.bounces[i + 2]], k = px(bx, by, bz, 2.2);
      for (const [ox, oz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) put(bx + ox * k * 1.5, by + 0.05, bz + oz * k * 1.5, [1, 1, 1], k, 1);
    }
    // the blast: a ring the size of the crater, lying on the ground (and on whatever it is resting on), turning slowly; a cross at its middle
    const [ex, ey, ez] = path.end, R = CR_R * 2.6, gy0 = ey - 0.22;
    for (let k = 0; k < 72; k++) {
      const a = k / 72 * Math.PI * 2 + t * 0.4, x = ex + Math.cos(a) * R, z = ez + Math.sin(a) * R;
      if (k % 6 > 3) continue;
      const g = Math.max(groundC(x, z), Math.abs(gy0 - groundC(ex, ez)) > 0.5 ? gy0 : -1e9);
      put(x, g + 0.12, z, c, px(x, g, z, 2.4), 1);
    }
    const pulse = 0.7 + 0.3 * Math.sin(t * 8), k0 = px(ex, ey, ez, 2.6);
    for (let k = -4; k <= 4; k++) { if (!k) continue; put(ex + k * 0.18, gy0 + 0.12, ez, [1, 1, 1], k0 * pulse, 1); put(ex, gy0 + 0.12, ez + k * 0.18, [1, 1, 1], k0 * pulse, 1); }
  }
  for (let i = PARTS.length - 1; i >= 0; i--) {
    const p = PARTS[i];
    p.age += dt;
    if (p.age >= p.life) { PARTS.splice(i, 1); continue; }
    const u = p.age / p.life;
    if (p.kind === 'debris') {
      p.vy -= 19 * dt;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      const g = groundC(p.x, p.z);
      if (p.y < g + p.size * 0.5) { p.y = g + p.size * 0.5; p.vy *= -0.25; p.vx *= 0.5; p.vz *= 0.5; }
      put(p.x, p.y, p.z, p.col, p.size, u > 0.8 ? (1 - u) * 5 : 1);
    } else if (p.kind === 'spark') {
      const drag = Math.exp(-dt * 3);
      p.vx *= drag; p.vy = p.vy * drag - 4 * dt; p.vz *= drag;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      put(p.x, p.y, p.z, p.col, p.size * (1 + p.grow * u), 1 - u);
    } else {
      const drag = Math.exp(-dt * (p.kind === 'fire' ? 4 : 1.2));
      p.vx *= drag; p.vz *= drag; p.vy = p.vy * drag + (p.kind === 'fire' ? 0 : 0.6 * dt);
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      const size = p.size * (1 + p.grow * u);
      let c, a;
      if (p.kind === 'fire') { c = u < 0.3 ? [1, 0.93, 0.6] : u < 0.6 ? [1, 0.62, 0.2] : [0.75, 0.25, 0.1]; a = 1 - u * 0.6; }
      else { const v = p.kind === 'trail' ? 0.78 - 0.25 * u : 0.4 - 0.15 * u; c = [v, v * 0.98, v * 0.95]; a = (1 - u) * (p.kind === 'trail' ? 0.8 : 0.85); }
      put(p.x, p.y, p.z, c, size, a);
    }
  }
  S.geo.setDrawRange(0, n);
  for (const k of ['position', 'color', 'sa']) S.geo.attributes[k].needsUpdate = true;
  PT_U.rb.value.set(RB.x, RB.z); PT_U.camP.value.copy(camera.position);
  // the craters, as every splat shader sees them (rebased). Every splat checks every crater it is given, so only the 24 nearest
  const near = CRATERS.length <= 24 ? CRATERS : CRATERS.slice().sort((a, b) => Math.hypot(a.x - camera.position.x, a.z - camera.position.z) - Math.hypot(b.x - camera.position.x, b.z - camera.position.z)).slice(0, 24);
  U.holeN.value = near.length;
  near.forEach((c, i) => { U.holes.value[i].set(c.x - RB.x, c.y, c.z - RB.z, c.r); U.holeK.value[i] = c.k; U.holeS.value[i] = c.s; });
  // the tool in hand: sways with the stride, kicks back and up when it fires, the emitter pulses
  LAUNCHER.kick = Math.max(0, LAUNCHER.kick - dt * 4);
  const kb = Math.min(1.3, LAUNCHER.kick) ** 2, aim = PL.aim ? 1 : 0;
  LAUNCHER.aimT = (LAUNCHER.aimT || 0) + (aim - (LAUNCHER.aimT || 0)) * Math.min(1, dt * 10);
  const at = LAUNCHER.aimT, bx = Math.sin(PL.bob) * 0.012 * PL.bobA, by = -Math.abs(Math.cos(PL.bob)) * 0.01 * PL.bobA;
  const run = Math.min(1, Math.max(0, (Math.hypot(PL.vx, PL.vz) - 5) / 3));
  LAUNCH.position.set(0.2 - 0.09 * at + bx + run * 0.04, -0.17 + 0.05 * at + by + PL.land * 0.06 - run * 0.06 + kb * 0.025, -0.24 + kb * 0.1);
  LAUNCH.rotation.set(0.03 + kb * 0.2 - run * 0.25, 0.14 * (1 - at) + run * 0.2, -0.12 - PL.roll * 1.5);
  const pulse = 0.85 + 0.15 * Math.sin(t * 6) + 0.6 * LAUNCHER.kick;
  ACCENT.uniforms.base.value.setHex(AMMO[LAUNCHER.ammo].col, THREE.LinearSRGBColorSpace).multiplyScalar(Math.min(1.4, pulse));
  LAUNCH.userData.flash.visible = LAUNCHER.kick > 0.7;
  LAUNCH.userData.flash.rotation.z = Math.random() * 6.28;
  if (LAUNCHER.flash > 0) { LAUNCHER.flash -= dt; FLASH.style.opacity = Math.max(0, LAUNCHER.flash * 2.2).toFixed(2); }
  else if (FLASH.style.opacity !== '0') FLASH.style.opacity = '0';
}
window.__fire = () => fire();   // (for testing: fire from the console)
// ------------------------------------------------------------------ multiplayer: one shared wood (see src/api/mp.py)
/* On load the game joins the shared world: the server says which seed the wood grows from and where to land (beside someone
   already there), and sends every edit made so far. From then on this player's state goes up ~20 times a second, the others near
   it come down as a snapshot ~20 times a second and are drawn as little figures carrying the tool, played back 100 ms behind and
   slid between snapshots so they move smoothly; shots are passed on so everyone sees them fly; edits show at once and come back
   numbered (see commit / applyOps / confirmOps).
   ?solo plays alone in your own wood (and ?seed= picks it). */
const MP = {
  on: !Q.has('solo'), live: false, ws: null, id: 0, name: '', online: 0, shared: false, sendT: 0, tries: 0, welcomed: false, nonce: 0, predN: 0, off: null,
  send(m) { if (this.live && this.ws.readyState === 1) this.ws.send(JSON.stringify(m)); },
  shot(m) { if (this.live) this.send(Object.assign({ type: 'shot' }, m)); }
};
const AVATARS = new Map();   // id -> { g, tag, name, col, x y z yaw (shown), tx ty tz tyaw (latest), ammo, flags, seen, walk, sp }
const ONLINE = document.createElement('div');
ONLINE.style.cssText = 'position:fixed;right:12px;top:52px;font:12px/1.4 ui-monospace,Menlo,Consolas,monospace;color:#e8e2d0;text-shadow:0 1px 0 #000;pointer-events:none;text-align:right;white-space:pre';
document.body.appendChild(ONLINE);
const TAGS = document.createElement('div');
TAGS.style.cssText = 'position:fixed;inset:0;pointer-events:none;overflow:hidden';
document.body.appendChild(TAGS);
function mpUrl() {
  const base = location.pathname.startsWith('/preview') ? '/preview/api/mp/ws' : '/api/mp/ws';
  return (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + base + '?name=' + encodeURIComponent(localStorage.getItem('ew-name') || '');
}
function mpConnect() {
  let ws;
  try { ws = new WebSocket(mpUrl()); } catch (e) { return; }
  MP.ws = ws;
  ws.onmessage = e => { let m; try { m = JSON.parse(e.data); } catch (_) { return; } mpMessage(m); };
  ws.onclose = () => {
    MP.live = false;
    for (const a of AVATARS.values()) dropAvatar(a);
    AVATARS.clear();
    setTimeout(mpConnect, Math.min(15000, 1000 * 2 ** Math.min(4, MP.tries++)));   // (back off, keep trying)
  };
}
function mpMessage(m) {
  if (m.type === 'welcome') {
    MP.live = true; MP.tries = 0; MP.id = m.id; MP.name = m.name; MP.online = m.online;
    if (!localStorage.getItem('ew-name')) localStorage.setItem('ew-name', m.name);
    if (!MP.welcomed || m.seed !== seed) {   // first arrival (or the world changed): grow its wood, land beside the others
      MP.welcomed = true; MP.shared = true;
      clearTimeout(MP.fallback);
      startWorld(m.seed);
      const [sx, sz] = m.spawn;
      camera.position.set(sx, groundH(seed, sx, sz) + EYE, sz);
      LAUNCHER.seed = seed;   // (so the launcher does not clear what is about to be applied)
    }
    WORLD_OPS.length = 0; CRATERS.length = 0; BLOBS.length = 0; WALL_Q.length = 0; BLOB_Q.length = 0;
    applyOps(m.ops || []);
    toast(m.online > 1 ? `${m.online} wanderers here` : 'the wood is quiet: you are the first here');
  } else if (m.type === 'p') {
    MP.online = m.online;
    const now = performance.now();
    // the server's clock against this one: the smallest gap seen is the truest (it had the least delay); let it drift up slowly
    if (Number.isFinite(m.ts)) { const d = now - m.ts; MP.off = MP.off == null || d < MP.off ? d : MP.off + (d - MP.off) * 0.002; }
    const ts = Number.isFinite(m.ts) ? m.ts : now - (MP.off || 0);
    for (const [id, x, y, z, yaw, pitch, ammo, flags] of m.l || []) {
      if (id === MP.id) continue;
      const a = avatar(id), last = a.buf[a.buf.length - 1];
      if (last && Math.hypot(x - last[1], z - last[3]) > 30) a.buf.length = 0;   // (a jump: start again from here)
      if (!last || ts > last[0]) a.buf.push([ts, x, y, z, yaw]);
      if (a.buf.length > 40) a.buf.splice(0, a.buf.length - 40);
      a.ammo = ammo | 0; a.flags = flags; a.seen = now;
    }
  } else if (m.type === 'shot') {
    if (m.id !== MP.id) remoteShot(m);
  } else if (m.type === 'edit') {
    if (m.id === MP.id && m.n != null && WORLD_OPS.some(o => o.pend === m.n) || (m.id === MP.id && (m.ops || []).every(e => e[1] === 'r'))) confirmOps(m.n, m.ops || []);
    else applyOps(m.ops || []);
    if (m.id !== MP.id && m.fx) playFx(m.fx);   // (the shooter played it already)
  } else if (m.type === 'nack') {
    dropOps(m.n);
  } else if (m.type === 'pi') {
    for (const [id, name, col] of m.i || []) { const a = avatar(id); a.name = name; a.tag.textContent = name; a.col !== col && recolour(a, col); }
  } else if (m.type === 'bye') {
    const a = AVATARS.get(m.id);
    if (a) { dropAvatar(a); AVATARS.delete(m.id); }
  }
}
// --- the figures: legs that swing with their pace, a body in their colour, a head with a glowing visor, the tool in hand
const AV_POOL = [];
function avatarMesh() {
  const g = new THREE.Group(), legs = [], m = {};
  const mat = hex => toon(hex);
  for (const side of [-1, 1]) {
    const hip = new THREE.Group(); hip.position.set(side * 0.11, 0.82, 0);
    const leg = new THREE.Mesh(box(0.15, 0.8, 0.17), mat(0x2b2f36)); leg.position.y = -0.4; hip.add(leg);
    const boot = new THREE.Mesh(box(0.17, 0.12, 0.24), mat(0x1c1f24)); boot.position.set(0, -0.76, -0.03); hip.add(boot);
    g.add(hip); legs.push(hip);
  }
  m.body = new THREE.Mesh(box(0.44, 0.62, 0.26), mat(0x888888)); m.body.position.y = 1.13; g.add(m.body);
  m.pack = new THREE.Mesh(box(0.34, 0.4, 0.14), mat(0x3a3f47)); m.pack.position.set(0, 1.18, 0.19); g.add(m.pack);
  const head = new THREE.Group(); head.position.y = 1.6; g.add(head);
  m.head = new THREE.Mesh(box(0.28, 0.28, 0.28), mat(0x888888)); head.add(m.head);
  m.visor = new THREE.Mesh(box(0.22, 0.07, 0.02), glowMat()); m.visor.position.set(0, 0.02, -0.145); head.add(m.visor);
  const arm = new THREE.Group(); arm.position.set(0.27, 1.36, 0); g.add(arm);
  const upper = new THREE.Mesh(box(0.12, 0.12, 0.42), mat(0x2b2f36)); upper.position.set(0, -0.05, -0.18); arm.add(upper);
  const tool = new THREE.Mesh(box(0.09, 0.1, 0.5), mat(0x2c3038)); tool.position.set(0, -0.06, -0.42); arm.add(tool);
  m.tip = new THREE.Mesh(box(0.06, 0.06, 0.05), glowMat()); m.tip.position.set(0, -0.06, -0.69); arm.add(m.tip);
  const other = new THREE.Group(); other.position.set(-0.27, 1.36, 0); g.add(other);
  const fore = new THREE.Mesh(box(0.12, 0.12, 0.4), mat(0x2b2f36)); fore.position.set(0.08, -0.08, -0.2); fore.rotation.y = -0.35; other.add(fore);
  g.traverse(o => o.layers.set(1)); g.frustumCulled = false;
  splatScene.add(g);
  return { g, legs, head, arm, m };
}
function avatar(id) {
  let a = AVATARS.get(id);
  if (a) return a;
  const tag = document.createElement('div');
  tag.style.cssText = 'position:absolute;left:0;top:0;will-change:transform;font:bold 11px ui-monospace,Menlo,Consolas,monospace;color:#fff;text-shadow:0 1px 0 #000,0 0 3px #000;white-space:nowrap;display:none';
  TAGS.appendChild(tag);
  a = { id, mesh: AV_POOL.pop() || avatarMesh(), tag, name: '', col: '', x: 0, y: 0, z: 0, yaw: 0, buf: [], ammo: 0, flags: 0, seen: 0, walk: 0, sp: 0 };
  a.mesh.g.visible = true;
  AVATARS.set(id, a);
  recolour(a, '#9aa4b0');
  return a;
}
function recolour(a, col) {
  a.col = col;
  const h = parseInt(String(col).slice(1), 16) || 0x9aa4b0;
  a.mesh.m.body.material = toon(h); a.mesh.m.head.material = toon(h);
  a.mesh.m.visor.material.uniforms.base.value.setHex(h, THREE.LinearSRGBColorSpace).lerp(new THREE.Color(1, 1, 1), 0.55);
  a.tag.style.borderBottom = '2px solid ' + col;   // (white text, underlined in their colour: readable on any background)
}
function dropAvatar(a) { a.mesh.g.visible = false; AV_POOL.push(a.mesh); a.tag.remove(); }
const _tp = new THREE.Vector3();
const INTERP_DELAY = 100;   // ms behind the newest news: two snapshots' worth, so there is nearly always one either side
function updateAvatars(dt) {
  const now = performance.now(), rt = now - (MP.off || 0) - INTERP_DELAY;
  for (const [id, a] of AVATARS) {
    if (now - a.seen > 3000) { dropAvatar(a); AVATARS.delete(id); continue; }   // (out of range, or gone quiet)
    const B = a.buf;
    if (!B.length) continue;
    let i = B.length - 1;
    while (i > 0 && B[i - 1][0] > rt) i--;
    let x, y, z, yw, vx = 0, vz = 0;
    if (i > 0 && B[i][0] >= rt && B[i - 1][0] <= rt) {   // between two: slide from one to the next
      const p = B[i - 1], q = B[i], u = (rt - p[0]) / Math.max(1, q[0] - p[0]);
      let dyw = q[4] - p[4]; dyw = Math.atan2(Math.sin(dyw), Math.cos(dyw));
      x = p[1] + (q[1] - p[1]) * u; y = p[2] + (q[2] - p[2]) * u; z = p[3] + (q[3] - p[3]) * u; yw = p[4] + dyw * u;
      vx = (q[1] - p[1]) / Math.max(0.001, (q[0] - p[0]) / 1000); vz = (q[3] - p[3]) / Math.max(0.001, (q[0] - p[0]) / 1000);
    } else {   // ahead of the news (a late snapshot): carry on the way it was going for a moment, then wait
      const q = B[B.length - 1], p = B[B.length - 2] || q, span = Math.max(0.001, (q[0] - p[0]) / 1000), ahead = Math.min(0.25, Math.max(0, (rt - q[0]) / 1000));
      vx = (q[1] - p[1]) / span; vz = (q[3] - p[3]) / span;
      x = q[1] + vx * ahead; y = q[2] + (q[2] - p[2]) / span * ahead; z = q[3] + vz * ahead; yw = q[4];
    }
    const first = a.x === 0 && a.z === 0, kk = first ? 1 : 1 - Math.exp(-dt * 30);   // (a light touch of smoothing over the joins)
    a.x += (x - a.x) * kk; a.y += (y - a.y) * kk; a.z += (z - a.z) * kk;
    let dy = yw - a.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy)); a.yaw += dy * kk;
    a.sp += (Math.hypot(vx, vz) - a.sp) * Math.min(1, dt * 8);
    const sp = Math.min(9, a.sp), fly = a.flags & 1;
    a.walk += dt * sp * 2.2;
    const swing = fly ? 0.15 : Math.min(0.7, sp * 0.12) * Math.sin(a.walk);
    a.mesh.legs[0].rotation.x = swing; a.mesh.legs[1].rotation.x = -swing;
    a.mesh.arm.rotation.x = -0.05 + Math.sin(a.walk) * 0.04;
    a.mesh.g.position.set(a.x, a.y + (fly ? 0 : Math.abs(Math.sin(a.walk)) * 0.04 * Math.min(1, sp / 3)), a.z);
    a.mesh.g.rotation.set(0, a.yaw, fly ? 0 : 0);
    a.mesh.g.updateMatrixWorld(true);
    const ammo = AMMO[a.ammo] || AMMO[0];
    a.mesh.m.tip.material.uniforms.base.value.setHex(ammo.col, THREE.LinearSRGBColorSpace);
    // the name over the head, when near enough and in front
    _tp.set(a.x, a.y + 2.05, a.z);
    const dist = _tp.distanceTo(camera.position);
    _tp.project(camera);
    if (dist < 70 && _tp.z < 1 && Math.abs(_tp.x) < 1.1 && Math.abs(_tp.y) < 1.1) {
      a.tag.style.display = 'block';
      a.tag.style.transform = `translate(${((_tp.x + 1) / 2 * innerWidth).toFixed(0)}px, ${((1 - _tp.y) / 2 * innerHeight).toFixed(0)}px) translate(-50%, -100%)`;
      a.tag.style.opacity = dist < 40 ? 1 : (70 - dist) / 30;
    } else a.tag.style.display = 'none';
  }
}
// once a frame (where the body really is): send the state now and then, move the figures
function mpUpdate(dt) {
  if (MP.live) {
    MP.sendT -= dt;
    if (MP.sendT <= 0) {
      MP.sendT = 0.05;
      const P = camera.position;
      MP.send({ type: 'st', s: [P.x, P.y - EYE, P.z, yaw, pitch, LAUNCHER.ammo, fly ? 1 : 0].map(v => Math.round(v * 1000) / 1000) });
    }
  }
  updateAvatars(dt);
  ONLINE.textContent = MP.on ? (MP.live ? `● ${MP.online} online   ${AVATARS.size} near\n${MP.name}  (N to rename)` : 'connecting…') : 'solo';
}
let toastT = 0;
const TOAST = document.createElement('div');
TOAST.style.cssText = 'position:fixed;left:50%;top:18%;transform:translateX(-50%);font:bold 14px ui-monospace,Menlo,Consolas,monospace;letter-spacing:1px;color:#e8e2d0;text-shadow:0 1px 0 #000;opacity:0;transition:opacity .5s;pointer-events:none';
document.body.appendChild(TOAST);
function toast(t) { TOAST.textContent = t; TOAST.style.opacity = 1; clearTimeout(toastT); toastT = setTimeout(() => (TOAST.style.opacity = 0), 2600); }
addEventListener('keydown', e => {
  if (e.code !== 'KeyN' || !MP.live) return;
  if (document.pointerLockElement) document.exitPointerLock();
  setTimeout(() => {
    const n = prompt('Your name in the wood', MP.name);
    if (n && n.trim()) { MP.name = n.trim().slice(0, 24); localStorage.setItem('ew-name', MP.name); MP.send({ type: 'name', name: MP.name }); }
  }, 50);
});
// (for tests and the console: the players near, and pointing the eye at a place)
window.__mp = { MP, AVATARS, WORLD_OPS, lookAt(x, y, z) { const P = camera.position; yaw = Math.atan2(P.x - x, P.z - z); pitch = Math.atan2(y - P.y, Math.hypot(x - P.x, z - P.z)); }, pos: () => camera.position.toArray(), tp(x, z) { camera.position.set(x, groundH(seed, x, z) + EYE, z); } };
// joining: wait a moment for the server's welcome (it says which wood); if it does not come, grow this one alone and keep trying
function mpBoot() {
  if (!MP.on) { startWorld(seed); return; }
  MP.fallback = setTimeout(() => { if (!MP.welcomed) { startWorld(seed); toast('playing alone: no server'); } }, 4000);
  mpConnect();
}

// ------------------------------------------------------------------ loop
const hud = document.getElementById('hud');
window.__ri = renderer.info;
window.__animStat = () => { const v = animals.filter(a => a.show); const by = {}; for (const a of v) by[a.kind] = (by[a.kind] || 0) + 1; return { total: animals.length, visible: v.length, by, splats: v.reduce((s, a) => s + a.v.n, 0), kinds: Object.fromEntries(Object.entries(creLib || {}).map(([k, l]) => [k, l.map(x => x.n)])) }; };
let last = performance.now(), fpsS = 60, t = 0, lastHud = 0;
const fwd = new THREE.Vector3();
function frame(now) {
  const fStart = performance.now();
  workT = 0;
  const dt = Math.max(0, Math.min(0.05, (now - last) / 1000)); last = now; t += dt;
  const driven = benchDrive(dt, now);
  fpsS += (1 / Math.max(dt, 1e-3) - fpsS) * 0.05;
  if (!driven && sticks.R) { yaw -= sticks.R.dx * dt * 1.8; pitch = Math.max(-1.5, Math.min(1.5, pitch - sticks.R.dy * dt * 1.4)); }
  camera.rotation.set(pitch, yaw, 0);
  let mf = driven ? 0 : (keys.KeyW ? 1 : 0) - (keys.KeyS ? 1 : 0), mr = driven ? 0 : (keys.KeyD ? 1 : 0) - (keys.KeyA ? 1 : 0);
  if (sticks.L) { mf -= Math.max(-1, Math.min(1, sticks.L.dy)); mr += Math.max(-1, Math.min(1, sticks.L.dx)); }
  const fast = keys.ShiftLeft || keys.ShiftRight, crouchKey = !fly && !climbing && (keys.ControlLeft || keys.KeyC);
  PL.crouch += ((crouchKey ? 1 : 0) - PL.crouch) * Math.min(1, dt * 12);
  const wasGrounded = grounded;
  PL.air = grounded ? 0 : PL.air + dt;
  const airT = PL.air;
  if (fly) {
    // flying: eases up to speed and drifts to a stop
    camera.getWorldDirection(fwd);
    const sp = fast ? 40 : 10, up = (keys.Space ? 1 : 0) - (keys.KeyC ? 1 : 0), k = 1 - Math.exp(-dt * 5);
    const tx = (fwd.x * mf + Math.cos(yaw) * mr) * sp, ty = (fwd.y * mf + up) * sp, tz = (fwd.z * mf - Math.sin(yaw) * mr) * sp;
    PL.vx += (tx - PL.vx) * k; PL.fy += (ty - PL.fy) * k; PL.vz += (tz - PL.vz) * k;
    camera.position.x += PL.vx * dt; camera.position.y += PL.fy * dt; camera.position.z += PL.vz * dt;
    camera.position.y = Math.max(camera.position.y, groundH(seed, camera.position.x, camera.position.z) + 0.6);
    grounded = false;
  } else if (climbing) {
    // on a vine or ladder: up and down, held close to it
    const c = climbing, up = (keys.KeyW || keys.Space ? 1 : 0) - (keys.KeyS ? 1 : 0);
    let ox = camera.position.x - c[0], oz = camera.position.z - c[1];
    const ol = Math.hypot(ox, oz) || 1;
    camera.position.x += (c[0] + (ox / ol) * 0.9 - camera.position.x) * Math.min(1, dt * 10);
    camera.position.z += (c[1] + (oz / ol) * 0.9 - camera.position.z) * Math.min(1, dt * 10);
    PL.climbV += (up * (fast ? 5 : 2.8) - PL.climbV) * Math.min(1, dt * 8);
    camera.position.y += PL.climbV * dt;
    PL.vx = PL.vz = 0;
    const feet = camera.position.y - EYE;
    if (feet >= c[3] - 0.25) {
      // over the top: step onto whatever is there, inward from the edge
      let best = null, bd = 1e9;
      nearIsles(c[0], c[1], w => { for (const i of w.islands) { const d = Math.hypot(i[0] - c[0], i[1] - c[1]) - i[2]; if (d < bd) { bd = d; best = i; } } });
      if (best) { const dx = best[0] - c[0], dz = best[1] - c[1], d = Math.hypot(dx, dz) || 1; camera.position.x = c[0] + (dx / d) * 1.8; camera.position.z = c[1] + (dz / d) * 1.8; }
      camera.position.y = c[3] + EYE + 0.1; vy = 0; climbing = null; grounded = true; PL.landV -= 0.6;
    } else if (feet <= c[2] + 0.05 && up < 0) { climbing = null; vy = 0; }
    else if (PL.jumpBuf > 0) { climbing = null; PL.jumpBuf = 0; vy = 4.5; PL.vx = -ox / ol * 3; PL.vz = -oz / ol * 3; }   // jump off backwards
  } else {
    // walking: momentum, with less grip in the air
    const fx = -Math.sin(yaw), fz = -Math.cos(yaw), rx = Math.cos(yaw), rz = -Math.sin(yaw);
    let wx = fx * mf + rx * mr, wz = fz * mf + rz * mr;
    const wl = Math.hypot(wx, wz);
    if (wl > 1) { wx /= wl; wz /= wl; }
    const maxSp = PL.crouch > 0.5 ? 2.2 : fast ? 8.2 : 4.4;
    const dvx = wx * maxSp - PL.vx, dvz = wz * maxSp - PL.vz, dl = Math.hypot(dvx, dvz);
    const rate = (wl > 0.01 ? (grounded ? 42 : 10) : (grounded ? 30 : 1.5)) * dt;
    if (dl > rate && dl > 1e-9) { PL.vx += (dvx / dl) * rate; PL.vz += (dvz / dl) * rate; } else { PL.vx += dvx; PL.vz += dvz; }
    const x0 = camera.position.x, z0 = camera.position.z;
    camera.position.x += PL.vx * dt; camera.position.z += PL.vz * dt;
    const feet0 = camera.position.y - EYE, mx = camera.position.x, mz = camera.position.z;
    if (!bumpField()) { if (feet0 < groundH(seed, camera.position.x, camera.position.z) + 3) bumpTrees(); else bumpSolids(); }   // (the old circles and boxes until the shapes are in)
    // what an obstacle pushed back is taken off the velocity, so you slide along it rather than sticking
    const px = camera.position.x - mx, pz = camera.position.z - mz, pl = Math.hypot(px, pz);
    if (pl > 1e-5) { const nx = px / pl, nz = pz / pl, vn = PL.vx * nx + PL.vz * nz; if (vn < 0) { PL.vx -= nx * vn; PL.vz -= nz * vn; } }
    // jumping: a moment's grace after walking off an edge, and a press just before landing still counts
    PL.coyote = grounded ? 0.12 : PL.coyote - dt;
    if (PL.jumpBuf > 0 && (grounded || PL.coyote > 0) && !driven) { vy = 6.6; grounded = false; PL.coyote = 0; PL.jumpBuf = 0; PL.landV += 0.35; }
    if (!driven) vy -= (vy > 0 && !keys.Space ? 34 : 19) * dt;   // let go of jump early for a short hop
    vy = Math.max(vy, -45);
    PL.fallV = vy;
    camera.position.y += vy * dt;
    const floor = floorAt(camera.position.x, camera.position.z, feet0) + EYE;
    const gap = floor - camera.position.y;
    if (gap >= 0) {   // below the ground: small steps are climbed smoothly, anything bigger is a landing
      camera.position.y = gap < 0.9 && grounded ? camera.position.y + gap * Math.min(1, dt * 16) : floor;
      vy = 0; grounded = true;
    } else if (grounded && vy <= 0 && gap > -0.45) {   // just above it, walking downhill: follow it down
      camera.position.y += gap * Math.min(1, dt * 16);
      vy = 0;
    } else grounded = false;
    if (grounded && !wasGrounded && PL.fallV < -3.5 && airT > 0.2) {   // landed: the knees give, harder falls shake
      PL.landV -= Math.min(2.2, -PL.fallV * 0.09);
      PL.trauma = Math.min(1, PL.trauma + Math.max(0, (-PL.fallV - 7) / 16));
    }
    if (!driven && mf > 0) { const g = grabNear(camera.position.y - EYE); if (g) { climbing = g; vy = 0; PL.climbV = 0; } }
  }
  PL.jumpBuf = Math.max(0, PL.jumpBuf - dt);
  if (Q.has('trace') && window.__looked) (window.__trace = window.__trace || []).push(+camera.position.y.toFixed(3));
  // ---- what the eye sees: the body's position and aim, eased and given weight (none of this touches where you really are)
  if (_snapView || window.__looked === 1) { PL.vYaw = yaw; PL.vPitch = pitch; _snapView = false; if (window.__looked === 1) window.__looked = 2; }
  const bodyPos = camera.position.clone();
  {
    // zoom: the target eases in behind the wheel; a slightly underdamped spring gives the lens its lag and settle
    const zGoal = Math.max(PL.zoomT, PL.aim ? Math.log(2.5) : 0) * (fast && !fly && Math.hypot(PL.vx, PL.vz) > 6 ? 0.4 : 1);
    { const w = 13, zeta = 0.72; PL.zoomV += ((zGoal - PL.zoom) * w * w - 2 * zeta * w * PL.zoomV) * dt; PL.zoom += PL.zoomV * dt; if (PL.zoom < 0 && zGoal === 0) { PL.zoom = Math.max(PL.zoom, -0.04); } }
    const mag = Math.exp(PL.zoom);
    zEl.textContent = mag.toFixed(1) + '\u00d7';
    const k = 1 - Math.exp(-dt * LOOK_EASE / (1 + (mag - 1) * 0.12));
    let dy = yaw - PL.vYaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
    PL.vYaw += dy * k; PL.vPitch += (pitch - PL.vPitch) * k;
    const hs = Math.hypot(PL.vx, PL.vz), onFoot = grounded && !fly && !climbing;
    // head bob: one step is half a turn of the phase; stride lengthens with speed, so the rhythm stays human
    PL.bobA += ((onFoot ? Math.min(1.15, hs / 4.4) : climbing ? Math.min(1, Math.abs(PL.climbV) / 2.8) : 0) - PL.bobA) * Math.min(1, dt * 4);
    PL.bob += dt * Math.PI * (climbing ? Math.abs(PL.climbV) / 0.9 : hs / (1.5 + hs * 0.12));
    const st = Math.sin(PL.bob);
    const bobY = (climbing ? st * 0.04 : -0.5 * (1 - Math.cos(2 * PL.bob)) * 0.045) * PL.bobA;   // dips smoothly as each foot lands
    const bobX = (climbing ? 0 : st * 0.028) * PL.bobA;                                         // weight shifts side to side, once per stride
    const nod = (climbing ? 0 : (1 - Math.cos(2 * PL.bob)) * 0.004) * PL.bobA;
    // the eye glides over the little bumps the feet follow (the ground lattice); in the air it tracks exactly
    if (PL.eyeY === undefined || !onFoot || Math.abs(bodyPos.y - PL.eyeY) > 0.35) PL.eyeY = bodyPos.y;
    else PL.eyeY += (bodyPos.y - PL.eyeY) * (1 - Math.exp(-dt * 16));
    camera.position.y = PL.eyeY;
    // the knees: a spring the landings push down
    PL.landV += (-160 * PL.land - 2 * 0.62 * Math.sqrt(160) * PL.landV) * dt; PL.land += PL.landV * dt;
    // lean into strafing, a little roll with each step
    const rightV = PL.vx * Math.cos(PL.vYaw) - PL.vz * Math.sin(PL.vYaw);
    PL.roll += ((fly ? -rightV * 0.006 : -rightV * 0.009) + st * 0.004 * PL.bobA - PL.roll) * Math.min(1, dt * 7);
    // shake: trauma squared, smooth noise, fading
    PL.trauma = Math.max(0, PL.trauma - dt * 1.3);
    const sh = PL.trauma * PL.trauma, n = (a, b) => Math.sin(t * a + b) * 0.6 + Math.sin(t * a * 2.13 + b * 1.7) * 0.4;
    // sprinting (and fast flying) widens the view a touch
    const wantFov = FOVY + (onFoot && fast && hs > 6 ? 7 : 0) + (fly && fast && Math.hypot(PL.vx, PL.vz, PL.fy) > 20 ? 9 : 0);
    PL.base += (wantFov - PL.base) * Math.min(1, dt * 6);
    const lensFov = 2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(PL.base) / 2) / mag) * 180 / Math.PI;
    if (Math.abs(lensFov - PL.fov) > 0.002) setFov(lensFov);
    const steady = 1 / mag;
    PL.spread += ((3 + (onFoot ? hs * 0.9 : 0) + (!grounded && !fly && !climbing ? 9 : 0) + (fly ? Math.hypot(PL.vx, PL.vz, PL.fy) * 0.15 : 0) + PL.crouch * -1.5 + sh * 14 + Math.max(0, -PL.land) * 40) / (1 + (mag - 1) * 0.6) - PL.spread) * Math.min(1, dt * 14);
    crosshair(PL.spread);   // the head's wobble is magnified by the lens; tone it down to match
    const r = PL.vYaw;
    camera.position.x += Math.cos(r) * bobX + sh * 0.06 * n(19, 1);
    camera.position.z -= Math.sin(r) * bobX;
    camera.position.y += bobY * (0.3 + 0.7 * steady) + PL.land * 1.0 - PL.crouch * 0.6 + sh * 0.05 * n(23, 4);
    camera.rotation.set(Math.max(-1.55, Math.min(1.55, PL.vPitch + (nod + PL.land * 0.35 + sh * 0.045 * n(27, 7)) * steady)), PL.vYaw + sh * 0.04 * n(21, 2) * steady, PL.roll * (0.4 + 0.6 * steady) + sh * 0.06 * n(17, 9));
  }
  camera.updateMatrixWorld();
  rebaseCheck();
  updateInstances(dt);
  updateGround();
  updateMonoliths();
  manageCells();
  requestSort();
  U.V.value.copy(camera.matrixWorldInverse).multiply(RBT);
  U.time.value = t;
  U.camXZ.value.set(camera.position.x - RB.x, camera.position.z - RB.z);
  U.camY.value = camera.position.y;
  { // the haze is for the wood: above the canopy the air clears and you can see across the islands
    const up = Math.min(1, Math.max(0, (camera.position.y - groundH(seed, camera.position.x, camera.position.z) - 15) / 35));
    U.fogNear.value = 14; U.fogFar.value = 80; U.fogMax.value = 0.94;   // (height does the thinning now: see the fog in the vertex shader)
    U.fogBase.value = groundH(seed, camera.position.x, camera.position.z) + 1.5;
  }
  manageIsles();
  updateLife(dt, t); creFill();
  updateLauncher(dt);
  if (Q.get('look') && !window.__looked) {   // debug: stand a few metres from the first animal of a kind, facing it
    if (Q.get('look') === 'vine') {
      let v = null; for (const c of isles.values()) if (c.walk && c.block && c.block.ready) for (const q of c.walk.climbs) if (q[3] - q[2] > 20 && !v) v = q;
      if (v) { window.__looked = 1; camera.position.set(v[0] + 1.6, v[2] + EYE, v[1] + 1.2); yaw = Math.atan2(1.6, 1.2); pitch = 0.35; }
    }
    if (Q.get('look') === 'bridge') {
      let b = null; for (const c of isles.values()) if (c.walk && c.block && c.block.ready) for (const q of c.walk.bridges) if (!b && Math.hypot(q[3] - q[0], q[5] - q[2]) > 8) b = q;
      if (b) { window.__looked = 1; window.__bridge = b; camera.position.set(b[0], b[1] + EYE + 0.1, b[2]); yaw = Math.atan2(-(b[3] - b[0]), -(b[5] - b[2])); pitch = -0.15; }
    }
    const ki = SHAPE_KINDS.indexOf(Q.get('look'));
    if (ki >= 0 && SHAPES) {   // a prefab you can bump into: stand a few metres off, facing it
      let o = null; for (const c of cells.values()) if (c.solids && c.block && c.block.ready) for (const q of c.solids) if (!o && q.k === ki && Math.hypot(q.x - camera.position.x, q.z - camera.position.z) < 60) o = q;
      if (o) { window.__looked = 1; window.__target = [o.x, o.y, o.z]; const d = +(Q.get('ld') || 3); camera.position.set(o.x + d * 0.8, 0, o.z + d * 0.6); camera.position.y = groundH(seed, camera.position.x, camera.position.z) + EYE; yaw = Math.atan2(camera.position.x - o.x, camera.position.z - o.z); pitch = -0.2; }
    }
    const a = Q.get('look') === 'vine' ? null : animals.find(x => x.kind === Q.get('look'));
    if (a) { window.__looked = 1; const d = +(Q.get('ld') || 5); camera.position.set(a.x + d * 0.8, 0, a.z + d * 0.6); camera.position.y = (a.kind === 'bird' ? a.y : groundH(seed, camera.position.x, camera.position.z) + 1.4); yaw = Math.atan2(camera.position.x - a.x, camera.position.z - a.z); pitch = -0.05; if (a.kind === 'bird') fly = true; }
  }
  if (window.__looked === 1) { bodyPos.copy(camera.position); PL.vYaw = yaw; PL.vPitch = pitch; }
  placeSome(firstFull ? 3 : 40);
  { const tu = performance.now(); uploadSome(firstFull ? UPLOAD_MB * 1048576 : 64 * 1048576); upT = performance.now() - tu; }
  P.pitch.value = camera.rotation.x;
  updateLight(dt);
  const q = tq && !GPROF && bench.on && !bench.done ? tq.begin() : null;
  if (GPROF) { GPROF.time('terrain', ttUpdate); GPROF.time('shadow', () => shadowPass(bodyPos)); }
  else { ttUpdate(); shadowPass(bodyPos); }
  if (lutDirty) { lutDirty = false; renderer.setRenderTarget(lutRT); renderer.render(lutScene, postCam); }

  renderer.setRenderTarget(rt);
  renderer.setClearColor(0x000000, 0);
  renderer.clear(true, true, false);
  if (GPROF) profScene(); else renderer.render(splatScene, camera);
  renderLauncher();
  renderer.setRenderTarget(rtPost);
  if (GPROF) GPROF.time('post', () => renderer.render(postScene, postCam)); else renderer.render(postScene, postCam);
  if (GPROF) GPROF.poll();
  renderer.setRenderTarget(null);
  renderer.render(blitScene, postCam);
  camera.position.copy(bodyPos);   // (back to where the body really is)
  mpUpdate(dt);
  if (q) tq.end(q);
  if (tq) tq.poll(ms => bench.gpu.push(ms));

  let ready = 0, baking = 0;
  for (const c of cells.values()) c.state === 'ready' && c.block && c.block.ready ? ready++ : baking++;
  if (!firstFull && skyBlock && warm >= pool.length && !baking && ready) { firstFull = performance.now(); document.title = 'READY ' + ((firstFull - tStart) / 1000).toFixed(1) + 's'; }
  const [ccx, ccz] = camCell();
  if (now - lastHud > 250 && !Q.has('nohud')) {   // the text only changes a few times a second: don't make the page lay it out every frame
    lastHud = now;
    window.__state = { x: +camera.position.x.toFixed(1), y: +camera.position.y.toFixed(1), z: +camera.position.z.toFixed(1), ground: +groundH(seed, camera.position.x, camera.position.z).toFixed(1), mode: fly ? 'fly' : climbing ? 'climb' : 'walk', animals: animals.length, isleHi: (() => { const [a, b] = isleCell(), c = isles.get(keyOf(a, b)); return c ? (c.hiState || 'none') + '/' + (c.block ? c.block.nSolid : 0) + (c.block && c.block.replaces ? ' swapping' : '') : 'no cell'; })(), bridge: window.__bridge && window.__bridge.map(v => +v.toFixed(1)) };
    hud.textContent = `${fpsS.toFixed(0)} fps   ${(count / 1e6).toFixed(2)}M splats (store ${Math.round(100 * (1 - freeA.reduce((s, f) => s + f[1], 0) / CAP))}%, ${(SOFT.geo.instanceCount / 1e3).toFixed(0)}k sorted)${baking ? '   growing ' + baking : ''}   isles ${[...isles.values()].filter(c => c.block && c.block.ready).length}${INST ? `   prefab copies ${(instDrawn / 1e6).toFixed(2)}M of ${(budget / 1e6).toFixed(1)}M (fine ${instLods[0]}, mid ${instLods[1]}, coarse ${instLods[2]}, far ${instLods[3]})` : ''}${MONO.drawn ? '   monoliths ' + (MONO.drawn / 1e6).toFixed(2) + 'M' : ''}\n${fly ? 'flying' : climbing ? 'climbing' : 'walking'}   ${todLabel()}   seed ${seed}   square ${ccx},${ccz}   ${biomeLabel()}`;
  }
  if (bench.on && !bench.done) { bench.js.push(performance.now() - fStart); bench.up.push(upT); bench.frames.push(dt * 1000); bench.work += workT; bench.workFrames.push(workT); bench.maxSplats = Math.max(bench.maxSplats, count); }
  requestAnimationFrame(frame);
}
place = timed(place); unplace = timed(unplace);
// the graphics card can be taken away (sleep, a driver reset, switching cards): start again cleanly
renderer.domElement.addEventListener('webglcontextlost', e => { e.preventDefault(); hud.textContent = 'graphics reset, reloading...'; setTimeout(() => location.reload(), 600); });
addEventListener('resize', resize);
resize();
mpBoot();
if (Q.has('shot')) startEl.style.display = 'none';
requestAnimationFrame(frame);
