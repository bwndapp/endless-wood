import io
p = r"C:\Users\User\Documents\_ink\explorer\forest\main.js"
s = io.open(p, encoding="utf-8", newline="").read().replace("\r\n", "\n")
def rep(a, b, cnt=1):
    global s
    assert s.count(a) == cnt, (s.count(a), a[:100]); s = s.replace(a, b)

# ================================================================== the terrain on the graphics card: the same land, mountains and cities as terrain.js
rep("""float groundH(vec2 q) { return (fbm2(gSeed, q * 0.017, 4) - 0.5) * 18.0 + (fbm2(gSeed ^ 0x5bd1u, q * 0.09, 2) - 0.5) * 1.4; }
float forestDensity(vec2 q) { return clamp((fbm2(gSeed ^ 0x2c1bu, q * 0.016, 3) - 0.3) * 2.8, 0.0, 1.0); }""",
"""float ridged(uint seed, vec2 q, int oct) {
  float s = 0.0, a = 0.5, f = 1.0, n = 0.0;
  for (int i = 0; i < 6; i++) { if (i >= oct) break; float v = 1.0 - abs(2.0 * vnoise(seed + uint(i) * 1013u, q * f) - 1.0); s += a * v * v; n += a; a *= 0.5; f *= 2.03; }
  return s / n;
}
float sm01(float a, float b, float x) { float t = clamp((x - a) / (b - a), 0.0, 1.0); return t * t * (3.0 - 2.0 * t); }
float naturalH(vec2 q) {
  float h = (fbm2(gSeed ^ 0x7e3u, q / 5000.0, 2) - 0.5) * 60.0;
  float M = sm01(0.42, 0.72, fbm2(gSeed ^ 0x3a2u, q / 2400.0, 2)) * sm01(700.0, 1500.0, length(q));
  if (M > 0.0) h += M * ridged(gSeed ^ 0x3a1u, q / 650.0, 4) * 170.0;
  return h + (fbm2(gSeed, q * 0.017, 4) - 0.5) * 18.0 + (fbm2(gSeed ^ 0x5bd1u, q * 0.09, 2) - 0.5) * 1.4;
}
vec4 citySite(int ix, int iz) {   // centre (xy), radius, and 1 if a city stands on this square
  bool start = ix == 0 && iz == -1;
  if (!start && fhash(gSeed ^ 0xc17u, ix, iz) > 0.5) return vec4(0.0);
  float x = start ? 120.0 : (float(ix) + 0.25 + 0.5 * fhash(gSeed ^ 0xc18u, ix, iz)) * 1400.0;
  float z = start ? -720.0 : (float(iz) + 0.25 + 0.5 * fhash(gSeed ^ 0xc19u, ix, iz)) * 1400.0;
  return vec4(x, z, 260.0 + 220.0 * fhash(gSeed ^ 0xc1au, ix, iz), 1.0);
}
vec4 cityNear(vec2 q, out float dist) {
  ivec2 c = ivec2(floor(q / 1400.0)); vec4 best = vec4(0.0); float bd = 1e9; dist = 1e9;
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
  float d0 = clamp((fbm2(gSeed ^ 0x2c1bu, q * 0.016, 3) - 0.3) * 2.8, 0.0, 1.0), dd; vec4 c = cityNear(q, dd);
  if (c.w > 0.5) d0 *= 1.0 - 0.8 * (1.0 - sm01(c.z * 0.55, c.z * 1.05, dd));
  return d0;
}""")

# ================================================================== the ground out to the horizon: past the terrain texture, worked out on the spot
rep("""  vec4 T0 = terr(xz);
  float y = T0.x, ge = max(sL * 0.5, 0.5);
  float hx = terr(xz + vec2(ge, 0.0)).x - terr(xz - vec2(ge, 0.0)).x, hz = terr(xz + vec2(0.0, ge)).x - terr(xz - vec2(0.0, ge)).x;""",
"""  bool farOut = length(xz - camXZ) > 225.0;   // (the terrain texture reaches 224 m at its nearest edge; past it, ask the land itself)
  vec4 T0 = farOut ? vec4(groundH(xz), forestDensity(xz), fbm2(gSeed ^ 0x4e1u, xz * 0.08, 2), 0.5) : terr(xz);
  float y = T0.x, ge = max(sL * 0.5, 0.5);
  float hx = farOut ? groundH(xz + vec2(ge, 0.0)) - y : terr(xz + vec2(ge, 0.0)).x - terr(xz - vec2(ge, 0.0)).x;
  float hz = farOut ? groundH(xz + vec2(0.0, ge)) - y : terr(xz + vec2(0.0, ge)).x - terr(xz - vec2(0.0, ge)).x;
  if (farOut) { hx *= 2.0; hz *= 2.0; }   // (one-sided differences, scaled to match)""")
rep("""    if (D === GROUND) { D.U.gRange.value = Math.min(220, Math.max(110, U.fogFar.value * 1.3 + above)); D.U.gLevels.value = Math.min(11,""",
"""    if (D === GROUND) { D.U.gRange.value = 1900; D.U.gLevels.value = Math.min(14,""")
rep("""const camera = new THREE.PerspectiveCamera(FOVY, innerWidth / innerHeight, 0.1, 2000);""", """const camera = new THREE.PerspectiveCamera(FOVY, innerWidth / innerHeight, 0.1, 4000);""")
rep("""near: { value: 0.1 }, far: { value: 2000 },""", """near: { value: 0.1 }, far: { value: 4000 },""")

# ================================================================== fog that lies low: thick in the wood, thinning with height (tall things rise out of it)
rep("""uniform float focal, Wpx, Hpx, tp, asp, time, nearZ, fogNear, fogFar, fogMax, fat, camY, base, stride, grow, isSky;""",
"""uniform float focal, Wpx, Hpx, tp, asp, time, nearZ, fogNear, fogFar, fogMax, fat, camY, base, stride, grow, isSky, fogBase, fogH;""")
rep("""  float fd = -c.z * (1.0 - 0.8 * clamp((p.y - camY) / max(-c.z, 1.0), 0.0, 1.0));
  if (!noFog) col = mix(col, fogColor, smoothstep(fogNear, fogFar, fd) * fogMax);""",
"""  // exponential height fog: its thickness falls off with height above the ground under the eye (fogBase), scale fogH; along the ray
  // from the eye the average thickness is worked out exactly, so a tower's foot sinks into the haze while its top stands clear of it
  float dist = max(length(p - vec3(camXZ.x, camY, camXZ.y)) - fogNear, 0.0);
  float h0 = (camY - fogBase) / fogH, h1 = (p.y - fogBase) / fogH, dh = h1 - h0;
  float avg = exp(-clamp(h0, -4.0, 30.0)) * (abs(dh) > 1e-3 ? (1.0 - exp(-clamp(dh, -6.0, 40.0))) / dh : 1.0);
  float tau = dist * 1.7 / max(fogFar - fogNear, 1.0) * avg;
  if (!noFog) col = mix(col, fogColor, (1.0 - exp(-tau)) * fogMax);""")
rep("""  fogColor: { value: new THREE.Vector3() }, fogNear: { value: 14 }, fogFar: { value: 66 }, fogMax: { value: 0.92 },""",
"""  fogColor: { value: new THREE.Vector3() }, fogNear: { value: 14 }, fogFar: { value: 66 }, fogMax: { value: 0.92 }, fogBase: { value: 0 }, fogH: { value: 22 },""")
rep("""    U.fogNear.value = 14 + up * 50; U.fogFar.value = 66 + up * 110; U.fogMax.value = 0.92 - up * 0.2;""",
"""    U.fogNear.value = 14; U.fogFar.value = 80; U.fogMax.value = 0.94;   // (height does the thinning now: see the fog in the vertex shader)
    U.fogBase.value = groundH(seed, camera.position.x, camera.position.z) + 1.5;""")

# ================================================================== the monoliths: boxes from the cities' plans, their faces grown into splats on the graphics card
MONO_GEN = r"""
  // a monolith's face: which box (a chunk table, as for prefab copies), which face, where on it; its colour from its material and the
  // building's features (floors, windows lit at night, fins, streaks, moss low down), lit by the hour
  uint lw = 0u, mode = 0u; uvec4 B = uvec4(0u);
  int vid = gl_VertexID, ch = vid >> 8, kq = vid & 255;
  uint own = texelFetch(monoChunk, ivec2(ch & 1023, ch >> 10), 0).r;
  if (kq > int(own >> 24u)) { cull(); return; }
  int ii = int(own & 4095u), j = int((own >> 12u) & 4095u) * 256 + kq;
  vec4 mb0 = texelFetch(monoInst, ivec2(0, ii), 0), mb1 = texelFetch(monoInst, ivec2(1, ii), 0), mb2 = texelFetch(monoInst, ivec2(2, ii), 0), mb3 = texelFetch(monoInst, ivec2(3, ii), 0);
  float msp = mb2.x, hx = mb1.x, H = mb1.y, hz = mb1.z, style = mb1.w;
  int ax = int(mb2.y + 0.5), ay = int(mb2.z + 0.5), az = int(mb2.w + 0.5);
  int f0 = int(mb3.x + 0.5), f1 = int(mb3.y + 0.5), f2 = int(mb3.z + 0.5), f3 = int(mb3.w + 0.5);
  int face, k2, cols;
  if (j < f0) { face = 0; k2 = j; cols = az; } else if (j < f1) { face = 1; k2 = j - f0; cols = az; }
  else if (j < f2) { face = 2; k2 = j - f1; cols = ax; } else if (j < f3) { face = 3; k2 = j - f2; cols = ax; } else { face = 4; k2 = j - f3; cols = ax; }
  int ua = k2 % max(cols, 1), va = k2 / max(cols, 1);
  float jx = fhash(uint(ii) * 7919u + uint(face), ua, va) - 0.5, jy = fhash(uint(ii) * 104729u + uint(face), ua, va) - 0.5;
  float along, y; vec3 lp, ln;
  if (face < 4) {
    float wdt = face < 2 ? hz : hx;
    along = -wdt + (float(ua) + 0.5 + jx * 0.7) * msp; y = (float(va) + 0.5 + jy * 0.7) * msp;
    if (along > wdt || y > H) { cull(); return; }
    if (face == 0) { lp = vec3(hx, y, along); ln = vec3(1, 0, 0); } else if (face == 1) { lp = vec3(-hx, y, -along); ln = vec3(-1, 0, 0); }
    else if (face == 2) { lp = vec3(-along, y, hz); ln = vec3(0, 0, 1); } else { lp = vec3(along, y, -hz); ln = vec3(0, 0, -1); }
  } else {
    along = -hx + (float(ua) + 0.5 + jx * 0.7) * msp; float w2 = -hz + (float(va) + 0.5 + jy * 0.7) * msp; y = H;
    if (along > hx || w2 > hz) { cull(); return; }
    lp = vec3(along, H, w2); ln = vec3(0, 1, 0);
  }
  bool ruined = style >= 3.5;
  float mat = mod(style, 4.0), bseed = fract(mb0.w * 7.31 + mb0.x * 0.013 + mb0.z * 0.017);
  // a ruined top: broken off in a ragged line, its roof gone
  if (ruined) {
    float jag = (vnoise(uint(ii) * 31u + 5u, vec2((face < 2 ? lp.z : lp.x) * 0.08, float(face))) * 0.8 + 0.2) * min(H * 0.3, 45.0);
    if (face == 4 || y > H - jag) { cull(); return; }
  }
  float cy = cos(mb0.w), sy = sin(mb0.w);
  p = vec3(cy * lp.x + sy * lp.z, lp.y, -sy * lp.x + cy * lp.z) + mb0.xyz;
  vec3 nrm = vec3(cy * ln.x + sy * ln.z, ln.y, -sy * ln.x + cy * ln.z);
  vec3 alb = mat < 0.5 ? vec3(0.42, 0.41, 0.39) : mat < 1.5 ? vec3(0.55, 0.47, 0.36) : mat < 2.5 ? vec3(0.17, 0.17, 0.19) : vec3(0.70, 0.69, 0.65);
  alb *= 0.9 + 0.2 * bseed;
  float lit = 0.0;
  if (face < 4) {
    float streak = vnoise(uint(ii) + 77u, vec2(along * 0.35, y * 0.015));
    alb *= 0.78 + 0.32 * streak;                                  // rain streaks down the faces
    if (fract(y / 4.2) < 0.07) alb *= 0.72;                       // a floor line every 4.2 m
    if (bseed < 0.55) {                                           // windowed: rows of tall dark glass
      float wu = fract(along / 3.4), wv = fract(y / 4.2);
      if (wu > 0.18 && wu < 0.82 && wv > 0.25 && wv < 0.85 && y > 5.0) {
        alb = vec3(0.05, 0.06, 0.08) + fogColor * 0.12;
        float wh = fhash(uint(ii) * 13u + uint(face), int(floor(along / 3.4)), int(floor(y / 4.2)));
        if (wh > 0.86 - 0.08 * nightVis) lit = nightVis;           // and at night, some of them lit
      }
    } else if (fract(along / 6.0) < 0.12) alb *= 0.7;              // blank: deep vertical fins
    float moss = sm01(9.0, 0.0, y) * vnoise(uint(ii) + 9u, vec2(along * 0.4, y * 0.3));
    alb = mix(alb, vec3(0.12, 0.2, 0.07), clamp(moss * 1.4, 0.0, 0.85));   // growth up the foot
  } else alb = mix(alb, vec3(0.13, 0.19, 0.08), 0.45 * vnoise(uint(ii) + 3u, lp.xz * 0.12));   // roofs gone to moss
  float sl = dot(nrm, sunDir), sn = sl > 0.0 ? sl * shadowAt(p + nrm * 0.3, 1.0 + 3.0 * (1.0 - sl)) : 0.0;
  float am = 0.52 * (0.55 + 0.45 * sm01(0.0, 25.0, y));                    // darker toward the foot (the street's shade)
  col = alb * (am * ambCol + sunK * sn * sunCol) + lit * vec3(1.0, 0.78, 0.45) * 0.9;
  al = 1.0; kind = 0.0; noFog = false;
  float gr = msp * 0.72, gt = msp * 0.08;
  mat3 Sg0 = mat3(gr * gr) + (gt * gt - gr * gr) * outerProduct(nrm, nrm);
  d1 = vec3(Sg0[0][0], Sg0[0][1], Sg0[0][2]); d2 = vec3(Sg0[1][1], Sg0[1][2], Sg0[2][2]);
  ph = 0.0; sp = 0.0; rg = 0.0; ex = 0.0;"""
def js(sv): return "`" + sv.replace("\\", "\\\\").replace("`", "\\`").replace("${", "\\${") + "`"
rep("""function updateGround(pal) {""", """// ------------------------------------------------------------------ monoliths: the cities' buildings, grown on the graphics card from a list of boxes
// Each box gets a splat spacing from its distance (finer near, coarser far), and so a count of splats per face; one draw covers them all
const MONO_GEN = """ + js(MONO_GEN) + """;
const MONO = (() => {
  const T = makeTable();
  const U2 = { monoInst: { value: T.tex }, monoChunk: { value: T.ctex } };
  let v = genVS(MONO_GEN);
  v = v.replace('\\nvoid main() {', '\\nuniform highp sampler2D monoInst; uniform highp usampler2D monoChunk;\\nvoid main() {');
  const mat = new THREE.RawShaderMaterial({
    glslVersion: THREE.GLSL3, uniforms: Object.assign({}, U, { base: { value: 0 }, stride: { value: 1 }, grow: { value: 1 }, origin: { value: new THREE.Vector3() }, isSky: { value: 0 }, rampBase: { value: 0 } }, G_U, U2),
    vertexShader: v, fragmentShader: FS_SOLID_PT, depthTest: true, depthWrite: true, blending: THREE.NoBlending
  });
  const m = new THREE.Points(T.geo, mat);
  m.frustumCulled = false; m.matrixAutoUpdate = false; m.layers.set(1); m.visible = false;
  splatScene.add(m);
  return { T, m, boxes: [], drawn: 0, age: 99, last: new Float32Array(5) };
})();
function monoBoxesNear(x, z, reach) {   // every monolith within reach: [cx, baseY, cz, hx, H, hz, yaw, style]
  const out = [], cc = Math.floor(x / 1400), cz = Math.floor(z / 1400), n = Math.ceil(reach / 1400) + 1;
  for (let dz = -n; dz <= n; dz++) for (let dx = -n; dx <= n; dx++) {
    const s = citySite(seed, cc + dx, cz + dz);
    if (s && Math.hypot(s[0] - x, s[1] - z) < reach + s[2]) for (const b of cityBlocks(seed, s)) out.push(b);
  }
  return out;
}
const citySite = globalThis.citySite, cityBlocks = globalThis.cityBlocks;
const _ms = new THREE.Sphere();
function updateMonoliths() {
  const cp = camera.position, rot = camera.rotation, L = MONO.last;
  const moved = Math.abs(cp.x - L[0]) + Math.abs(cp.y - L[1]) + Math.abs(cp.z - L[2]) > 2 || Math.abs(rot.y - L[3]) + Math.abs(rot.x - L[4]) > 0.03;
  if (!moved && ++MONO.age < 20) return;
  MONO.age = 0; L[0] = cp.x; L[1] = cp.y; L[2] = cp.z; L[3] = rot.y; L[4] = rot.x;
  _pm.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse); _fr.setFromProjectionMatrix(_pm);
  const T = MONO.T, focal = U.focal.value, list = monoBoxesNear(cp.x, cp.z, 3200);
  instBegin(T); MONO.drawn = 0;
  for (const b of list) {
    const [cx, by, cz, hx, H, hz, yaw, style] = b;
    _ms.center.set(cx, by + H / 2, cz); _ms.radius = Math.hypot(hx, H / 2, hz);
    if (!_fr.intersectsSphere(_ms)) continue;
    const d = Math.max(4, _ms.center.distanceTo(cp) - _ms.radius * 0.6);
    // spacing: about 1.5 art pixels apart at this distance; a box never gets more than ~600k splats (then it is coarser)
    let sp = Math.max(0.3, d * 1.5 / focal), cnt;
    for (let k = 0; k < 8; k++) {
      const ax = Math.ceil(2 * hx / sp), ay = Math.ceil(H / sp), az = Math.ceil(2 * hz / sp);
      cnt = 2 * az * ay + 2 * ax * ay + ax * az;
      if (cnt < 6e5) break;
      sp *= 1.4;
    }
    const ax = Math.ceil(2 * hx / sp), ay = Math.ceil(H / sp), az = Math.ceil(2 * hz / sp);
    const f0 = az * ay, f1 = 2 * f0, f2 = f1 + ax * ay, f3 = f2 + ax * ay, tot = f3 + ax * az, ch = Math.ceil(tot / 256);
    if (T.n >= INST_MAX || T.ch + ch > CHUNK_W * CHUNK_H) break;
    const q = T.n * 32, R = T.rows;
    R[q] = cx; R[q + 1] = by; R[q + 2] = cz; R[q + 3] = yaw;
    R[q + 4] = hx; R[q + 5] = H; R[q + 6] = hz; R[q + 7] = style;
    R[q + 8] = sp; R[q + 9] = ax; R[q + 10] = ay; R[q + 11] = az;
    R[q + 12] = f0; R[q + 13] = f1; R[q + 14] = f2; R[q + 15] = f3;
    for (let c = 0; c < ch; c++) T.owner[T.ch + c] = (T.n | (c << 12) | ((Math.min(256, tot - c * 256) - 1) << 24)) >>> 0;
    T.ch += ch; T.n++; MONO.drawn += tot;
  }
  instEnd(T);
  MONO.m.visible = T.ch > 0;
}
// collision with a monolith: a turned box (distance outside, negative inside), for walking into walls and onto roofs
function boxSdf(b) {
  const [cx, by, cz, hx, H, hz, yaw] = b, co = Math.cos(yaw), si = Math.sin(yaw), hy = H / 2;
  return (x, y, z) => {
    const dx = x - cx, dz = z - cz, u = co * dx - si * dz, v = si * dx + co * dz;
    const qx = Math.abs(u) - hx, qy = Math.abs(y - by - hy) - hy, qz = Math.abs(v) - hz;
    return Math.hypot(Math.max(qx, 0), Math.max(qy, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qy, qz), 0);
  };
}
function updateGround(pal) {""")
rep("""  updateInstances(dt);
  updateGround();""", """  updateInstances(dt);
  updateGround();
  updateMonoliths();""")
# monoliths in the collision list
rep("""  // where it has been dug, the ground itself is something to bump into (a tunnel's walls)""", """  for (const b of monoBoxesNear(x, z, 0)) {
    const r = Math.hypot(b[3], b[5]) + reach;
    if ((x - b[0]) * (x - b[0]) + (z - b[2]) * (z - b[2]) < r * r) _near.push(b.f || (b.f = boxSdf(b)), 0.3);
  }
  // where it has been dug, the ground itself is something to bump into (a tunnel's walls)""")
# a start facing the city
rep("""let yaw = +(Q.get('yaw') || 0.9),""", """let yaw = Q.has('yaw') ? +Q.get('yaw') : -0.16,""")
# the hud: how many splats the monoliths are
rep("""${DIG.strokes.length ? '   dug ' + DIG.strokes.length : ''}""", """${MONO.drawn ? '   monoliths ' + (MONO.drawn / 1e6).toFixed(2) + 'M' : ''}${DIG.strokes.length ? '   dug ' + DIG.strokes.length : ''}""")
io.open(p, "w", encoding="utf-8", newline="\n").write(s)
print("city main ok")
