import io
p = r"C:\Users\User\Documents\_ink\explorer\forest\main.js"
s = io.open(p, encoding="utf-8", newline="").read().replace("\r\n", "\n")
def rep(a, b, cnt=1):
    global s
    assert s.count(a) == cnt, (s.count(a), a[:100]); s = s.replace(a, b)

rep("""import * as THREE from 'three';""", """import * as THREE from 'three';
import { solidQuery, marchFloor } from './solid.js';""")

# ---- the prefab shapes arrive once, with a warm worker; each square says where its copies stand
rep("""  if (m.type === 'warm') { warm++; lastCam = ''; }""", """  if (m.type === 'warm') {
    warm++; lastCam = '';
    if (!SHAPES && m.shapes) SHAPES = m.kinds.map(k => m.shapes[k].map(F => (F ? solidQuery(F) : null)));
  }""")
rep("""      c.data = m.pack;
      c.trees = m.trees;""", """      c.data = m.pack;
      c.trees = m.trees;
      // the things here you can bump into or stand on: [kind, variant, x, y, z, sx, sy, sz, yaw], with the turn worked out once
      c.solids = (m.solids || []).map(o => ({ k: o[0], v: o[1], x: o[2], y: o[3], z: o[4], sx: o[5], sy: o[6], sz: o[7], c: Math.cos(o[8]), s: Math.sin(o[8]), m: Math.min(o[5], o[6], o[7]), r: 0 }));""")
rep("""    if (m.gen === gen && c && m.hi && c.hiState === 'baking') {
      c.hiState = 'done';
      c.data = m.pack; c.walk = m.walk;""", """    if (m.gen === gen && c && m.hi && c.hiState === 'baking') {
      c.hiState = 'done';
      c.data = m.pack; c.walk = m.walk;
      if (m.shape) c.shape = solidQuery(m.shape);""")
rep("""      c.data = m.pack;
      c.walk = m.walk;
      c.state = 'ready';
      showIsle(c);""", """      c.data = m.pack;
      c.walk = m.walk;
      if (m.shape) c.shape = solidQuery(m.shape);
      c.state = 'ready';
      showIsle(c);""")

# ---- walking on the sculpted shapes
rep("""// ------------------------------------------------------------------ walking (and flying)""", """// ------------------------------------------------------------------ walking (and flying)
// What is solid round a place: the island squares' shapes, and the forest's prefab copies (each a shape of its own, turned, stretched
// and moved; its distances are scaled by its smallest stretch, which errs on the side of solid). Each is a distance function.
let SHAPES = null;
function instSdf(o) {
  const q = SHAPES[o.k][o.v];
  return (X, Y, Z) => { const dx = X - o.x, dz = Z - o.z; return q.sdf((o.c * dx - o.s * dz) / o.sx, (Y - o.y) / o.sy, (o.s * dx + o.c * dz) / o.sz) * o.m; };
}
const _near = [];
function solidsNear(x, y, z, reach) {
  _near.length = 0;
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
        _near.push(o.f || (o.f = instSdf(o)), 0.2);
      }
    }
  }
  nearIsles(x, z, (w, c) => { if (c.shape) _near.push(c.shape.sdf, c.shape.res); });
  return _near;
}
const fieldAt = (list, x, y, z) => { let d = 1e9; for (let i = 0; i < list.length; i += 2) { const v = list[i](x, y, z); if (v < d) d = v; } return d; };""")
rep("""  for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) { const c = isles.get(keyOf(icx + dx, icz + dz)); if (c && c.walk && c.block && c.block.ready) fn(c.walk); }""",
"""  for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) { const c = isles.get(keyOf(icx + dx, icz + dz)); if (c && c.walk && c.block && c.block.ready) fn(c.walk, c); }""")
rep("""function floorAt(x, z, feet) {
  let h = groundH(seed, x, z);
  nearIsles(x, z, w => {
    if (w.domes) for""", """function floorAt(x, z, feet) {
  let h = groundH(seed, x, z);
  // the top of whatever is under the feet, if it is no more than a step up
  const top = feet + 0.7, list = solidsNear(x, feet, z, 1);
  for (let i = 0; i < list.length; i += 2) {
    const y = marchFloor(list[i], x, z, top, 4, list[i + 1]);
    if (y <= top && y > h) h = y;
  }
  nearIsles(x, z, (w, c) => {
    if (w.domes && !c.shape) for""")
rep("""// houses and towers up on the islands: pushed out of, like trunks on the forest floor
function bumpSolids() {""", """// walls, trunks, rocks: the body is pushed out of whatever it sinks into, sideways only, at knee height and above (anything lower is a step)
function bumpField() {
  const P = camera.position, feet = P.y - EYE, list = solidsNear(P.x, feet + 1, P.z, 1.5);
  if (!list.length) return false;
  const R = 0.38, h = 0.06;
  for (let it = 0; it < 2; it++) for (const up of [0.75, 1.35]) {
    const y = feet + up, d = fieldAt(list, P.x, y, P.z);
    if (d >= R) continue;
    let gx = fieldAt(list, P.x + h, y, P.z) - fieldAt(list, P.x - h, y, P.z), gz = fieldAt(list, P.x, y, P.z + h) - fieldAt(list, P.x, y, P.z - h);
    const gl = Math.hypot(gx, gz);
    if (gl < 1e-6) continue;
    P.x += (gx / gl) * (R - d); P.z += (gz / gl) * (R - d);
  }
  return true;
}
// houses and towers up on the islands: pushed out of, like trunks on the forest floor
function bumpSolids() {""")
# the walk uses the shapes when it has them
rep("""    if (feet0 < groundH(seed, camera.position.x, camera.position.z) + 3) bumpTrees();   // (trunks are on the forest floor, not up on an island)
    else bumpSolids();""", """    if (!bumpField()) { if (feet0 < groundH(seed, camera.position.x, camera.position.z) + 3) bumpTrees(); else bumpSolids(); }   // (the old circles and boxes until the shapes are in)""")
rep("""  creLib = null;
  if (skyBlock) { unplace(skyBlock); skyBlock = null; }""", """  creLib = null; SHAPES = null;
  if (skyBlock) { unplace(skyBlock); skyBlock = null; }""")
io.open(p, "w", encoding="utf-8", newline="\n").write(s)
print("solid walk ok")
