import io
p = r"C:\Users\User\Documents\_ink\explorer\forest\main.js"
s = io.open(p, encoding="utf-8", newline="").read().replace("\r\n", "\n")

MONO_GEN = r"""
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
  float msp = t3.x, H = t3.w, style = t0.w, bid = t5.x, fidx = t5.y;
  int nu = max(1, int(ceil(t3.y - 1e-4))), ua = j % nu, va = j / nu;   // (rounded up, as the CPU did)
  bool top = t4.w > 0.5;
  // a little jitter keeps the grid from showing, not so much that a flat wall turns lumpy
  float jx = fhash(uint(bid) * 7919u + uint(fidx), ua + int(t1.w / msp), va) - 0.5, jy = fhash(uint(bid) * 104729u + uint(fidx), ua, va + int(t2.w / msp)) - 0.5;
  float du = (float(ua) + 0.5 + jx * 0.3) * msp, dv = (float(va) + 0.5 + jy * 0.3) * msp;
  if (du > t3.y * msp + 1e-3 || dv > t3.z * msp + 1e-3) { cull(); return; }
  float along = t1.w + du, y = top ? H : t2.w + dv;
  p = t0.xyz + t1.xyz * du + t2.xyz * dv;
  vec3 nrm = t4.xyz;
  bool ruined = style >= 3.5;
  float mat = mod(style, 4.0), bseed = fract(bid * 0.6180339);
  if (ruined) {   // a ruined top: broken off in a ragged line, its roof gone
    float jag = (vnoise(uint(bid) * 31u + uint(fidx) * 5u + 5u, vec2(along * 0.08, 0.0)) * 0.8 + 0.2) * min(H * 0.3, 45.0);
    if (top || y > H - jag) { cull(); return; }
  }
  vec3 alb = mat < 0.5 ? vec3(0.42, 0.41, 0.39) : mat < 1.5 ? vec3(0.55, 0.47, 0.36) : mat < 2.5 ? vec3(0.17, 0.17, 0.19) : vec3(0.70, 0.69, 0.65);
  alb *= 0.9 + 0.2 * bseed;
  float lit = 0.0;
  if (!top) {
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
  } else alb = mix(alb, vec3(0.13, 0.19, 0.08), 0.45 * vnoise(uint(bid) + 3u, vec2(along, t2.w + dv) * 0.12));   // roofs gone to moss
  float sl = dot(nrm, sunDir), sn = sl > 0.0 ? sl * shadowAt(p + nrm * 0.3, 1.0 + 3.0 * (1.0 - sl)) : 0.0;
  float am = 0.8 * (0.55 + 0.45 * sm01(0.0, 25.0, y));
  col = alb * (am * ambCol + sunK * sn * sunCol) + lit * vec3(1.0, 0.78, 0.45) * 0.9;
  al = 1.0; kind = 0.0; noFog = false;
  // a flat, nearly square dab lying on the wall: wide enough to close the gaps between neighbours, no wider
  float gr = msp * 0.62, gt = msp * 0.05;
  mat3 Sg0 = mat3(gr * gr) + (gt * gt - gr * gr) * outerProduct(nrm, nrm);
  d1 = vec3(Sg0[0][0], Sg0[0][1], Sg0[0][2]); d2 = vec3(Sg0[1][1], Sg0[1][2], Sg0[2][2]);
  ph = 0.0; sp = 0.0; rg = 0.0; ex = 0.0;"""
def js(sv): return "`" + sv.replace("\\", "\\\\").replace("`", "\\`").replace("${", "\\${") + "`"

a0 = s.index("const MONO_GEN = `")
a1 = s.index("const MONO = (() => {")
s = s[:a0] + "const MONO_GEN = " + js(MONO_GEN) + ";\n" + s[a1:]

a0 = s.index("const _ms = new THREE.Sphere();\nfunction updateMonoliths() {")
a1 = s.index("// collision with a monolith: a turned box")
s = s[:a0] + """const _ms = new THREE.Sphere();
/* Each visible face of each monolith is cut into tiles, finer where the eye is closer (a quadtree on the face: a tile is split while it
   is bigger than about half its distance from the eye); each tile is spaced at about 1.5 art pixels at its own distance, down to 4 cm.
   A tile is a row of the table: corner, the two directions across it (with where it starts on its face), spacing and counts, the face's
   normal, which building and which face. Faces turned away from the eye are left out. */
const MONO_FACES = [   // in the building's own frame: corner, across (u), up or across (v), normal, top?
  (hx, H, hz) => [[hx, 0, -hz], [0, 0, 1], 2 * hz, [0, 1, 0], H, [1, 0, 0], 0],
  (hx, H, hz) => [[-hx, 0, hz], [0, 0, -1], 2 * hz, [0, 1, 0], H, [-1, 0, 0], 0],
  (hx, H, hz) => [[hx, 0, hz], [-1, 0, 0], 2 * hx, [0, 1, 0], H, [0, 0, 1], 0],
  (hx, H, hz) => [[-hx, 0, -hz], [1, 0, 0], 2 * hx, [0, 1, 0], H, [0, 0, -1], 0],
  (hx, H, hz) => [[-hx, H, -hz], [1, 0, 0], 2 * hx, [0, 0, 1], 2 * hz, [0, 1, 0], 1]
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
    let nu = Math.max(1, Math.ceil(lu / sp)), nv = Math.max(1, Math.ceil(lv / sp));
    while (nu * nv > 60000) { sp *= 1.3; nu = Math.max(1, Math.ceil(lu / sp)); nv = Math.max(1, Math.ceil(lv / sp)); }
    const tot = nu * nv, ch = Math.ceil(tot / 256);
    if (T.n >= INST_MAX || T.ch + ch > CHUNK_W * CHUNK_H) { full = true; return; }
    const q = T.n * 32, R = T.rows;
    R[q] = C[0] + Uw[0] * u0 + Vw[0] * v0; R[q + 1] = C[1] + Uw[1] * u0 + Vw[1] * v0; R[q + 2] = C[2] + Uw[2] * u0 + Vw[2] * v0; R[q + 3] = b[7];
    R[q + 4] = Uw[0]; R[q + 5] = Uw[1]; R[q + 6] = Uw[2]; R[q + 7] = u0;
    R[q + 8] = Vw[0]; R[q + 9] = Vw[1]; R[q + 10] = Vw[2]; R[q + 11] = v0;
    R[q + 12] = sp; R[q + 13] = lu / sp; R[q + 14] = lv / sp; R[q + 15] = b[4];
    R[q + 16] = N[0]; R[q + 17] = N[1]; R[q + 18] = N[2]; R[q + 19] = isTop;
    R[q + 20] = bi; R[q + 21] = fi;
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
    for (let fi = 0; fi < 5; fi++) {
      const [c0, u, lu, v, lv, n, isTop] = MONO_FACES[fi](hx, H, hz);
      const C = W(c0), Uw = W(u), Vw = W(v), N = W(n);
      C[0] += cx; C[1] += by; C[2] += cz;
      // a face turned away is not seen (unless the top is broken open, when the inside of the far walls shows)
      if (style < 4 && (cp.x - C[0]) * N[0] + (cp.y - C[1]) * N[1] + (cp.z - C[2]) * N[2] < 0) continue;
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
""" + s[a1:]
io.open(p, "w", encoding="utf-8", newline="\n").write(s)
print("tiles ok")
