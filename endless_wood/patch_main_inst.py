import io
p = r"C:\Users\User\Documents\_ink\explorer\forest\main.js"
s = io.open(p, encoding="utf-8", newline="").read().replace("\r\n", "\n")
def rep(a, b, cnt=1):
    global s
    assert s.count(a) == cnt, (s.count(a), a[:100]); s = s.replace(a, b)

# ------------------------------------------------------------------ the shader: a copy of a prefab (instance attributes: where, turn, stretch, sway phase)
rep("""const VS = (solid, pts, creature) => /* glsl */ `""", """const VS = (solid, pts, creature, inst) => /* glsl */ `""")
rep("""${creature ? 'uniform vec3 wpos; uniform float yaw,""", """${inst ? 'in vec4 iA, iB;' : ''}
${creature ? 'uniform vec3 wpos; uniform float yaw,""")
rep("""  ph = m0.x; sp = m0.y; rg = m1.x; ex = kind == 14.0 ? p.y + m1.y : m1.y;""", """  ph = m0.x; sp = m0.y; rg = m1.x; ex = kind == 14.0 ? p.y + m1.y : m1.y;
  ${inst ? `
  // a copy of a prefab: stretched, turned about its foot, put in its place; its crown sways about its own (stretched) pivot, in its own time
  float ic = cos(iA.w), is = sin(iA.w);
  mat3 Mi = mat3(ic * iB.x, 0.0, -is * iB.x, 0.0, iB.y, 0.0, is * iB.z, 0.0, ic * iB.z);
  p = Mi * p + iA.xyz;
  if (kind == 14.0) { ex = p.y + m1.y * iB.y; ph += iB.w; }` : ''}""")
rep("""    vec3 nrm = unoct(B.x >> 16);""", """    vec3 nrm = unoct(B.x >> 16);
    ${inst ? 'nrm = normalize(Mi * (nrm / (iB.xyz * iB.xyz)));   // (normals take the inverse stretch)' : ''}""")
rep("""  ${creature ? 'Sg = Ry * Sg * transpose(Ry) * scaleC * scaleC;' : ''}""", """  ${creature ? 'Sg = Ry * Sg * transpose(Ry) * scaleC * scaleC;' : ''}
  ${inst ? 'Sg = Mi * Sg * transpose(Mi);' : ''}""")
rep("""  if (u.rampBase) u.rampBase.value = d.ramp;""", """  if (u.rampBase) u.rampBase.value = d.ramp;
  if (u.inst) u.inst.value = d.inst ? 1 : 0;""")

# ------------------------------------------------------------------ the shadow pass draws copies too
rep("""in float idx; uniform usampler2D solidTex; uniform int texW; uniform float base, stride, grow, isSky, pxPerM, fat, shSkip; uniform vec3 origin; uniform mat4 sunVP;""",
"""in float idx; in vec4 iA, iB; uniform usampler2D solidTex; uniform int texW; uniform float base, stride, grow, isSky, pxPerM, fat, shSkip, inst; uniform vec3 origin; uniform mat4 sunVP;""")
rep("""  gl_Position = sunVP * vec4(origin + vec3(h0, h1.x), 1.0);
  gl_PointSize = clamp(2.0 * r * pxPerM, 1.0, 64.0);""", """  vec3 p = origin + vec3(h0, h1.x);
  if (inst > 0.5) {
    float ic = cos(iA.w), is = sin(iA.w);
    p = mat3(ic * iB.x, 0.0, -is * iB.x, 0.0, iB.y, 0.0, is * iB.z, 0.0, ic * iB.z) * p + iA.xyz;
    r *= max(iB.x, max(iB.y, iB.z));
  }
  gl_Position = sunVP * vec4(p, 1.0);
  gl_PointSize = clamp(2.0 * r * pxPerM, 1.0, 64.0);""")
rep("""shSkip: { value: +(Q.get('shskip') || 2) } };""", """shSkip: { value: +(Q.get('shskip') || 2) }, inst: { value: 0 } };""")

# ------------------------------------------------------------------ prefabs: each kept once per level of detail, drawn once per level for all its copies
rep("""function dropDraw(m) {""", """const INST = POINTS && Q.get('inst') !== '0';
const INST_MAT = new THREE.RawShaderMaterial({
  glslVersion: THREE.GLSL3, uniforms: Object.assign({}, U, { base: { value: 0 }, stride: { value: 1 }, grow: { value: 1 }, origin: { value: new THREE.Vector3() }, isSky: { value: 0 }, rampBase: { value: 0 } }),
  vertexShader: VS(true, true, false, true), fragmentShader: FS_SOLID_PT, depthTest: true, depthWrite: true, blending: THREE.NoBlending
});
function instDraw(pf, stride, grow) {
  const geo = new THREE.InstancedBufferGeometry(), cap = 64;
  geo.setAttribute('idx', ptIota);
  geo.setDrawRange(0, Math.ceil(pf.n / stride));
  const D = { geo, cap, k: 0, a: new Float32Array(cap * 4), b: new Float32Array(cap * 4) };
  D.ia = new THREE.InstancedBufferAttribute(D.a, 4).setUsage(THREE.DynamicDrawUsage); D.ib = new THREE.InstancedBufferAttribute(D.b, 4).setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('iA', D.ia); geo.setAttribute('iB', D.ib);
  geo.instanceCount = 0;
  const m = new THREE.Points(geo, INST_MAT);
  m.frustumCulled = false; m.matrixAutoUpdate = false; m.visible = false;
  m.userData.d = { base: pf.at, stride, grow, ox: pf.origin[0], oy: pf.origin[1], oz: pf.origin[2], sky: 0, ramp: pf.ra.r0 * 16, inst: 1 };
  m.onBeforeRender = perDraw;
  splatScene.add(m);
  D.m = m;
  return D;
}
function instPut(D, o) {
  if (D.k >= D.cap) {   // room for more copies: twice as much
    D.cap *= 2;
    const a = new Float32Array(D.cap * 4), b = new Float32Array(D.cap * 4); a.set(D.a); b.set(D.b); D.a = a; D.b = b;
    D.ia = new THREE.InstancedBufferAttribute(a, 4).setUsage(THREE.DynamicDrawUsage); D.ib = new THREE.InstancedBufferAttribute(b, 4).setUsage(THREE.DynamicDrawUsage);
    D.geo.setAttribute('iA', D.ia); D.geo.setAttribute('iB', D.ib);
  }
  const q = D.k * 4;
  D.a[q] = o.x; D.a[q + 1] = o.y; D.a[q + 2] = o.z; D.a[q + 3] = o.yaw;
  D.b[q] = o.sx; D.b[q + 1] = o.sy; D.b[q + 2] = o.sz; D.b[q + 3] = o.ph;
  D.k++;
}
let PF = [null, null, null];   // by level of detail (0 finest): [kind][variant] -> the prefab in the store, and its draws
function receivePrefabs(m) {
  const L = PF[m.lod] || (PF[m.lod] = m.kinds.map(() => []));
  for (const [kind, list] of Object.entries(m.packs)) {
    const ki = m.kinds.indexOf(kind);
    list.forEach((pk, v) => {
      const at = alloc(freeA, pk.nSolid);
      if (at < 0) return;
      const pf = { at, n: pk.nSolid, origin: pk.origin, sphere: pk.sphere, ra: rampAlloc(pk), ready: false, waiting: 0, draws: [], far: [], lod: 0 };
      queueUpload(solidTex, 2, at, pk.solid, pk.nSolid, pf);
      pf.dNear = instDraw(pf, 1, 1);
      if (m.lod === 2) pf.dFar = instDraw(pf, 3, 2.6);   // (far off, a third of its splats, grown to cover)
      count += pk.nSolid;
      L[ki][v] = pf;
    });
  }
}
function clearPrefabs() {
  for (const L of PF) if (L) for (const vs of L) for (const pf of vs) if (pf) {
    for (const D of [pf.dNear, pf.dFar]) if (D) { splatScene.remove(D.m); D.geo.dispose(); }
    pf.gone = true;
    for (let k = uploads.length - 1; k >= 0; k--) if (uploads[k].block === pf) uploads.splice(k, 1);   // (nothing half-sent may land in the next world's room)
    rampFree(pf.ra);
  }
  PF = [null, null, null];
}
/* Which copies are drawn, and how finely. A copy is drawn at the coarsest level whose splats still come out no bigger than DENS art
   pixels apart at its distance (zooming in asks for finer); far off, a third of the coarse level. Copies out of view are left out,
   unless they are near enough to cast a shadow into it. If everything wanted is more than the budget, the whole wood steps coarser. */
const DENS = +(Q.get('dens') || 1.6), BUDGET = +(Q.get('budget') || 5e6), LOD_SP = [0.075, 0.14, 0.25];
const _fr = new THREE.Frustum(), _pm = new THREE.Matrix4(), _sp = new THREE.Sphere(), _want = [];
let instDrawn = 0, instLods = [0, 0, 0, 0];
function updateInstances() {
  if (!INST || !PF[2]) return;
  for (const L of PF) if (L) for (const vs of L) for (const pf of vs) if (pf) { pf.dNear.k = 0; if (pf.dFar) pf.dFar.k = 0; }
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
      _want.push(o, vis ? (LOD_SP[2] * (o.sx + o.sy + o.sz) / 3) * focal / d : 0);
    }
  }
  // the level each wants, stepping the whole wood coarser until it fits the budget
  let T = DENS;
  for (let pass = 0; pass < 6; pass++) {
    let cost = 0;
    for (let i = 0; i < _want.length; i += 2) {
      const o = _want[i], px = _want[i + 1], L = lodFor(o, px, T);
      cost += L.pf.n / (L.far ? 3 : 1);
    }
    instDrawn = cost;
    if (cost <= BUDGET) break;
    T *= 1.35;
  }
  instLods = [0, 0, 0, 0];
  for (let i = 0; i < _want.length; i += 2) {
    const o = _want[i], L = lodFor(o, _want[i + 1], T);
    instPut(L.far ? L.pf.dFar : L.pf.dNear, o);
    instLods[L.far ? 3 : L.lod]++;
  }
  for (const L of PF) if (L) for (const vs of L) for (const pf of vs) if (pf) for (const D of [pf.dNear, pf.dFar]) if (D) {
    D.geo.instanceCount = D.k; D.m.visible = D.k > 0 && pf.ready;
    if (D.k) { D.ia.clearUpdateRanges(); D.ia.addUpdateRange(0, D.k * 4); D.ia.needsUpdate = true; D.ib.clearUpdateRanges(); D.ib.addUpdateRange(0, D.k * 4); D.ib.needsUpdate = true; }
  }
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
function dropDraw(m) {""")

# ------------------------------------------------------------------ jobs: the prefabs at each level, after the squares near the eye
rep("""function dispatch() {
  while (idle.length && queue.length) {
    const job = queue.shift(), c = cells.get(job.key);
    if (!c || c.state !== 'queued') continue;
    c.state = 'baking';
    idle.pop().postMessage({ job: 'cell', seed, cx: job.cx, cz: job.cz, key: job.key, gen });
  }
}""", """let pjobs = [];
function dispatch() {
  while (idle.length && (queue.length || pjobs.length)) {
    // the coarse prefabs come before anything (no tree is drawn without them); the finer ones only when no square is waiting
    if (pjobs.length && (pjobs[0].lod === 2 || !queue.length)) { const j = pjobs.shift(); idle.pop().postMessage({ job: 'prefabs', seed, lod: j.lod, kinds: j.kinds }); continue; }
    const job = queue.shift(), c = cells.get(job.key);
    if (!c || c.state !== 'queued') continue;
    c.state = 'baking';
    idle.pop().postMessage({ job: 'cell', seed, cx: job.cx, cz: job.cz, key: job.key, gen, inst: INST });
  }
}""")
rep("""  if (m.type === 'creatures') { receiveCreatures(m.lib); return; }""", """  if (m.type === 'creatures') { receiveCreatures(m.lib); return; }
  if (m.type === 'prefabs') receivePrefabs(m);""")
rep("""      c.solids = (m.solids || []).map(o => ({ k: o[0], v: o[1], x: o[2], y: o[3], z: o[4], sx: o[5], sy: o[6], sz: o[7], c: Math.cos(o[8]), s: Math.sin(o[8]), m: Math.min(o[5], o[6], o[7]), r: 0 }));""",
"""      c.solids = (m.solids || []).map(o => ({ k: o[0], v: o[1], x: o[2], y: o[3], z: o[4], sx: o[5], sy: o[6], sz: o[7], yaw: o[8], ph: o[9] || 0, c: Math.cos(o[8]), s: Math.sin(o[8]), m: Math.min(o[5], o[6], o[7]), r: 0 }));""")
rep("""  creLib = null; SHAPES = null;""", """  creLib = null; SHAPES = null;
  clearPrefabs();
  pjobs = INST ? [{ lod: 2 }, { lod: 1, kinds: ['oak', 'pine', 'birch', 'giant'] }, { lod: 1, kinds: ['dead', 'bush', 'fern', 'shrooms', 'rock', 'log'] }]
    .concat(['oak', 'pine', 'birch', 'bush', 'giant', 'rock', 'log', 'fern', 'dead', 'shrooms'].map(k => ({ lod: 0, kinds: [k] }))) : [];""")

# ------------------------------------------------------------------ frame: choose the copies once the eye is placed; the hud says what was drawn
rep("""  camera.updateMatrixWorld();
  manageCells();""", """  camera.updateMatrixWorld();
  updateInstances();
  manageCells();""")
rep("""   isles ${[...isles.values()].filter(c => c.block && c.block.ready).length}""", """   isles ${[...isles.values()].filter(c => c.block && c.block.ready).length}${INST ? `   prefab copies ${(instDrawn / 1e6).toFixed(2)}M (fine ${instLods[0]}, mid ${instLods[1]}, coarse ${instLods[2]}, far ${instLods[3]})` : ''}""")
io.open(p, "w", encoding="utf-8", newline="\n").write(s)
print("main inst ok")
