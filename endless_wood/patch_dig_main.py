import io
p = r"C:\Users\User\Documents\_ink\explorer\forest\main.js"
s = io.open(p, encoding="utf-8", newline="").read().replace("\r\n", "\n")
def rep(a, b, cnt=1):
    global s
    assert s.count(a) == cnt, (s.count(a), a[:100]); s = s.replace(a, b)

# ================================================================== lantern: underground, the walls are lit from the eye
rep("""uniform sampler2D rampTex; uniform float rampBase, sunK, ambT, shOn, shBias, shTexel, nightVis, shaftK; uniform vec3 sunDir, ambCol, sunCol, tint, softTint;""",
"""uniform sampler2D rampTex; uniform float rampBase, sunK, ambT, shOn, shBias, shTexel, nightVis, shaftK; uniform vec3 sunDir, ambCol, sunCol, tint, softTint;
uniform vec4 lamp;   // a lantern carried at the eye (xyz) and how bright (w): it comes up when you go underground""")
rep("""      col = alb * (am * ambCol + g * sunK * max(sn, 0.0) * sunCol);""", """      col = alb * (am * ambCol + g * sunK * max(sn, 0.0) * sunCol);
      if (lamp.w > 0.0) { vec3 tl = lamp.xyz - p; float dl = length(tl); col += alb * vec3(1.0, 0.72, 0.42) * lamp.w * (0.35 + 0.65 * max(dot(nrm, tl / max(dl, 1e-3)), 0.0)) * 2.2 / (1.0 + dl * dl * 0.18); }""")
rep("""  nightVis: { value: 0 }, shaftK: { value: 1 }, softTint: { value: new THREE.Vector3(1, 1, 1) }""",
"""  nightVis: { value: 0 }, shaftK: { value: 1 }, softTint: { value: new THREE.Vector3(1, 1, 1) }, lamp: { value: new THREE.Vector4(0, 0, 0, 0) }""")

# ================================================================== the GPU ground and grass step aside where a 4 m column has been dug (that column is drawn by its own splats)
rep("""uniform int gN, gLevels;""", """uniform highp sampler2D dugTex;   // 128 x 128 columns of 4 m, wrapping; each holds which column it is (+1), 0 if none is dug
bool dugAt(vec2 q) {
  vec2 c = floor(q / 4.0), w = mod(c, 128.0), t = floor(c / 128.0);
  return texelFetch(dugTex, ivec2(w), 0).r == (t.x + 512.0) * 1024.0 + (t.y + 512.0) + 1.0;
}
uniform int gN, gLevels;""")
rep("""  if (!ringPoint(gSeed ^ 0x9e37u, xz, sL, gw, L)) { cull(); return; }""", """  if (!ringPoint(gSeed ^ 0x9e37u, xz, sL, gw, L) || dugAt(xz)) { cull(); return; }""")
rep("""  if (!ringPoint(gSeed ^ 0x6a09u, xz, sL, gw, L)) { cull(); return; }""", """  if (!ringPoint(gSeed ^ 0x6a09u, xz, sL, gw, L) || dugAt(xz)) { cull(); return; }""")
rep("""const G_U = { terrTex: { value: ttRT.texture },""", """const dugData = new Float32Array(128 * 128), dugTex = new THREE.DataTexture(dugData, 128, 128, THREE.RedFormat, THREE.FloatType);
dugTex.minFilter = dugTex.magFilter = THREE.NearestFilter; dugTex.generateMipmaps = false; dugTex.needsUpdate = true;
const G_U = { dugTex: { value: dugTex }, terrTex: { value: ttRT.texture },""")

# ================================================================== digging: strokes, the columns they touch, and their splats
rep("""let pjobs = [];
function dispatch() {
  while (idle.length && (queue.length || pjobs.length)) {""", """let pjobs = [];
/* Digging. A stroke is a sphere taken out of the ground. Strokes are kept by the 4 m columns they reach (and saved, per world, in this
   browser); each column dug into is baked again by a worker as the ground minus its spheres, and drawn in place of the GPU ground there. */
const DIG = { cols: new Map(), strokes: [], R: 1.15, every: 0.12, reach: 5, t: 0, on: false, queue: [] };
const colKey = (cx, cz) => cx + ':' + cz;
function digNear(x, z, pad) {   // the spheres that can matter round (x, z)
  const out = [], seen = new Set(), c0x = Math.floor((x - pad) / 4), c1x = Math.floor((x + pad) / 4), c0z = Math.floor((z - pad) / 4), c1z = Math.floor((z + pad) / 4);
  for (let cx = c0x; cx <= c1x; cx++) for (let cz = c0z; cz <= c1z; cz++) {
    const c = DIG.cols.get(colKey(cx, cz));
    if (c) for (const sp of c.sph) if (!seen.has(sp)) { seen.add(sp); out.push(sp); }
  }
  return out;
}
// how far a point is into the air: positive above the ground or inside a dug sphere (a distance-like field, for walking and aiming)
function airDist(list) {
  return (x, y, z) => {
    let d = y - groundH(seed, x, z);
    for (const sp of list) { const v = sp[3] - Math.hypot(x - sp[0], y - sp[1], z - sp[2]); if (v > d) d = v; }
    return d;
  };
}
function addStroke(x, y, z, r) {
  const sp = [x, y, z, r];
  DIG.strokes.push(sp);
  for (let cx = Math.floor((x - r) / 4); cx <= Math.floor((x + r) / 4); cx++) for (let cz = Math.floor((z - r) / 4); cz <= Math.floor((z + r) / 4); cz++) {
    const k = colKey(cx, cz);
    let c = DIG.cols.get(k);
    if (!c) DIG.cols.set(k, (c = { cx, cz, sph: [], ver: 0, done: -1, busy: false, block: null }));
    c.sph.push(sp); c.ver++;
    if (!DIG.queue.includes(c)) DIG.queue.push(c);
  }
  digSave();
  dispatch();
}
let digSaveT = 0;
function digSave() { clearTimeout(digSaveT); digSaveT = setTimeout(() => { try { localStorage.setItem('wood-dig-' + seed, JSON.stringify(DIG.strokes.map(s => s.map(v => +v.toFixed(2))))); } catch (e) {} }, 800); }
function digLoad() {
  DIG.cols.clear(); DIG.strokes = []; DIG.queue = []; dugData.fill(0); dugTex.needsUpdate = true;
  let saved = [];
  try { saved = JSON.parse(localStorage.getItem('wood-dig-' + seed) || '[]'); } catch (e) {}
  for (const [x, y, z, r] of saved) {
    const sp = [x, y, z, r]; DIG.strokes.push(sp);
    for (let cx = Math.floor((x - r) / 4); cx <= Math.floor((x + r) / 4); cx++) for (let cz = Math.floor((z - r) / 4); cz <= Math.floor((z + r) / 4); cz++) {
      const k = colKey(cx, cz);
      let c = DIG.cols.get(k);
      if (!c) DIG.cols.set(k, (c = { cx, cz, sph: [], ver: 0, done: -1, busy: false, block: null }));
      c.sph.push(sp); c.ver++;
      if (!DIG.queue.includes(c)) DIG.queue.push(c);
    }
  }
}
function digMark(c, on) {   // tell the ground shader this column is (or is no longer) drawn by its own splats
  const wx = ((c.cx % 128) + 128) % 128, wz = ((c.cz % 128) + 128) % 128;
  dugData[wz * 128 + wx] = on ? (Math.floor(c.cx / 128) + 512) * 1024 + (Math.floor(c.cz / 128) + 512) + 1 : 0;
  dugTex.needsUpdate = true;
}
function digReceive(m) {
  const c = DIG.cols.get(m.key);
  c && (c.busy = false);
  if (!c || m.gen !== gen) return;
  if (m.ver >= c.done) {
    c.done = m.ver;
    const b = place(m.pack, false, false);
    if (b) {
      setLod(b, 0);
      if (c.block && c.block !== b) { if (b.ready) unplace(c.block); else b.replaces = c.block; }
      c.block = b;
    }
  }
  if (c.ver > c.done && !DIG.queue.includes(c)) DIG.queue.push(c);
}
// each frame: show a column's splats in place of the ground once they are all uploaded; dig while the button is held
function digFrame(dt) {
  for (const c of DIG.cols.values()) if (c.block && c.block.ready && !c.marked) { c.marked = true; digMark(c, true); }
  DIG.t -= dt;
  if (!DIG.on || DIG.t > 0 || fly) return;
  DIG.t = DIG.every;
  // aim: along the view, through the air, to the first solid thing within reach
  const dir = new THREE.Vector3(); camera.getWorldDirection(dir);
  const o = camera.position, f = airDist(digNear(o.x, o.z, DIG.reach + 2));
  let t = 0.3, hit = null;
  for (let i = 0; i < 120 && t < DIG.reach; i++) {
    const x = o.x + dir.x * t, y = o.y + dir.y * t, z = o.z + dir.z * t, d = f(x, y, z);
    if (d < 0.02) { hit = [x, y, z]; break; }
    t += Math.max(0.04, Math.min(d * 0.8, 0.4));
  }
  if (!hit) return;
  // the sphere sits a little beyond the hit, so each bite goes into the ground; never so close it takes the floor from under you
  const R = DIG.R, cx = hit[0] + dir.x * R * 0.55, cy = hit[1] + dir.y * R * 0.55, cz = hit[2] + dir.z * R * 0.55;
  addStroke(cx, cy, cz, R);
  PL.trauma = Math.min(1, PL.trauma + 0.12);
}
function dispatch() {
  // a column just dug into goes first (it is what you are looking at)
  while (idle.length && DIG.queue.length) {
    const c = DIG.queue.shift();
    if (c.busy || c.ver <= c.done) continue;
    c.busy = true;
    const sph = digNear(c.cx * 4 + 2, c.cz * 4 + 2, 2 + DIG.R + 0.1).flat();
    idle.pop().postMessage({ job: 'dig', seed, cx: c.cx, cz: c.cz, key: colKey(c.cx, c.cz), ver: c.ver, gen, sph });
  }
  while (idle.length && (queue.length || pjobs.length)) {""")
rep("""  if (m.type === 'prefabs') receivePrefabs(m);""", """  if (m.type === 'prefabs') receivePrefabs(m);
  if (m.type === 'dig') digReceive(m);""")
# a new world: its own digging (and the old columns' splats let go)
rep("""  creLib = null; SHAPES = null;""", """  creLib = null; SHAPES = null;
  for (const c of DIG.cols.values()) if (c.block) unplace(c.block);""")
rep("""  startIsles();
  idle = [];""", """  startIsles();
  idle = [];
  digLoad();""")

# ================================================================== walking in what has been dug
rep("""  nearIsles(x, z, (w, c) => { if (c.shape) _near.push(c.shape.sdf, c.shape.res); });
  return _near;""", """  nearIsles(x, z, (w, c) => { if (c.shape) _near.push(c.shape.sdf, c.shape.res); });
  // where it has been dug, the ground itself is something to bump into (a tunnel's walls)
  const dl = digNear(x, z, reach + 1.5);
  if (dl.length) _near.push(airDist(dl), 0.06);
  return _near;""")
rep("""function floorAt(x, z, feet) {
  let h = groundH(seed, x, z);""", """function floorAt(x, z, feet) {
  let h = groundH(seed, x, z);
  const dl = digNear(x, z, DIG.R + 0.1);
  if (dl.length) {   // dug here: the first solid thing going down from a step above the feet (a tunnel's floor, a hole's bottom)
    const y = marchFloor(airDist(dl), x, z, feet + 0.7, 12, 0.06);
    h = y === 1e9 ? feet : y === -1e9 ? feet - 12 : y;
  }""")
rep("""    camera.position.y += vy * dt;
    const floor = floorAt(camera.position.x, camera.position.z, feet0) + EYE;""", """    camera.position.y += vy * dt;
    { // a tunnel has a roof: the head stops at it
      const dl = digNear(camera.position.x, camera.position.z, 2);
      if (dl.length) { const f = airDist(dl), top = camera.position.y + 0.15; if (f(camera.position.x, top, camera.position.z) < 0.1 && vy > 0) { vy = 0; } }
    }
    const floor = floorAt(camera.position.x, camera.position.z, feet0) + EYE;""")

# ================================================================== props whose foot has been dug away are gone
rep("""    for (const o of c.solids) {
      const pf = PF[2][o.k] && PF[2][o.k][o.v];
      if (!pf || !pf.ready) continue;""", """    for (const o of c.solids) {
      const pf = PF[2][o.k] && PF[2][o.k][o.v];
      if (!pf || !pf.ready) continue;
      if (DIG.cols.size && digNear(o.x, o.z, 0).some(sp => Math.hypot(o.x - sp[0], o.y - sp[1], o.z - sp[2]) < sp[3])) continue;   // (dug out from under it)""")

# ================================================================== input and the frame
rep("""addEventListener('mousedown', e => {
  if (document.pointerLockElement !== canvas) return;""", """addEventListener('mousedown', e => {
  if (document.pointerLockElement !== canvas) return;
  if (e.button === 0) { DIG.on = true; DIG.t = 0; }   // hold to dig""")
rep("""addEventListener('mouseup', e => { if (e.button === 2) { PL.aim = 0; zoomTag(); } });""", """addEventListener('mouseup', e => { if (e.button === 2) { PL.aim = 0; zoomTag(); } if (e.button === 0) DIG.on = false; });""")
rep("""  updateGround();
""", """  updateGround();
  digFrame(dt);
  { // the lantern: up as the eye goes below the ground's own surface, carried at the eye
    const under = groundH(seed, bodyPos.x, bodyPos.z) - (bodyPos.y - EYE);
    U.lamp.value.set(bodyPos.x, bodyPos.y, bodyPos.z, Math.max(0, Math.min(1, (under + 0.5) / 1.5)));
  }
""")
rep("""\\n${fly ? 'flying' : climbing ? 'climbing' : 'walking'}""", """${DIG.strokes.length ? '   dug ' + DIG.strokes.length : ''}\\n${fly ? 'flying' : climbing ? 'climbing' : 'walking'}""")
io.open(p, "w", encoding="utf-8", newline="\n").write(s)
print("main dig ok")
