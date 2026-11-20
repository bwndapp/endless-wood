import io
p = r"C:\Users\User\Documents\_ink\explorer\forest\main.js"
s = io.open(p, encoding="utf-8", newline="").read().replace("\r\n", "\n")
def rep(a, b, cnt=1):
    global s
    assert s.count(a) == cnt, (s.count(a), a[:100]); s = s.replace(a, b)

# ---- a copy carries what a draw would otherwise set as uniforms (where its prefab is in the store, how it is thinned, its ramps)
rep("""${inst ? 'in vec4 iA, iB;' : ''}""", """${inst ? 'in vec4 iA, iB, iC, iD;' : ''}""")
rep("""void main() {
  int i = int(idx + 0.5) * int(stride + 0.5) + int(base + 0.5);
  vec3 p, d1, d2, col;""", """void main() {
  ${inst ? 'float base = iC.w, stride = iD.x, grow = iD.y, rampBase = iD.z; vec3 origin = iC.xyz;   // (these copy-borne values stand in for the uniforms)' : ''}
  int i = int(idx + 0.5) * int(stride + 0.5) + int(base + 0.5);
  vec3 p, d1, d2, col;""")
rep("""in float idx; in vec4 iA, iB; uniform usampler2D solidTex;""", """in float idx; in vec4 iA, iB, iC, iD; uniform usampler2D solidTex;""")
rep("""  if (int(idx + 0.5) % int(shSkip + 0.5) != 0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  int i = int(idx + 0.5) * int(stride + 0.5) + int(base + 0.5), t = i * 2;""", """  if (int(idx + 0.5) % int(shSkip + 0.5) != 0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  float bs = inst > 0.5 ? iC.w : base, sd = inst > 0.5 ? iD.x : stride, gr = inst > 0.5 ? iD.y : grow;
  vec3 org = inst > 0.5 ? iC.xyz : origin;
  int i = int(idx + 0.5) * int(sd + 0.5) + int(bs + 0.5), t = i * 2;""")
rep("""float c22 = unpackHalf2x16(B.x).x, r = sqrt(max(q0.x, max(q0.y, c22)) * fat * grow * shSkip) * 1.25;""", """float c22 = unpackHalf2x16(B.x).x, r = sqrt(max(q0.x, max(q0.y, c22)) * fat * gr * shSkip) * 1.25;""")
rep("""  vec3 p = origin + vec3(h0, h1.x);
  if (inst > 0.5) {""", """  vec3 p = org + vec3(h0, h1.x);
  if (inst > 0.5) {""")

rep("""  const D = { geo, cap, k: 0, a: new Float32Array(cap * 4), b: new Float32Array(cap * 4) };
  D.ia = new THREE.InstancedBufferAttribute(D.a, 4).setUsage(THREE.DynamicDrawUsage); D.ib = new THREE.InstancedBufferAttribute(D.b, 4).setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('iA', D.ia); geo.setAttribute('iB', D.ib);
  geo.instanceCount = 0;
  const m = new THREE.Points(geo, INST_MAT);
  m.frustumCulled = false; m.matrixAutoUpdate = false; m.visible = false;
  m.userData.d = { base: pf.at, stride, grow, ox: pf.origin[0], oy: pf.origin[1], oz: pf.origin[2], sky: 0, ramp: pf.ra.r0 * 16, inst: 1 };
  m.onBeforeRender = perDraw;""", """  const D = { geo, cap: 0, k: 0, c4: [pf.origin[0], pf.origin[1], pf.origin[2], pf.at], d4: [stride, grow, pf.ra.r0 * 16, 0] };
  instGrow(D, cap);
  geo.instanceCount = 0;
  const m = new THREE.Points(geo, INST_MAT);
  m.frustumCulled = false; m.matrixAutoUpdate = false; m.visible = false;
  // nothing to set before drawing it (its copies carry it), so consecutive copies of prefabs re-send no uniforms; the shadow pass only says it is one
  m.onBeforeRender = (r, sc, cam, g, mat) => { if (mat === SH_MAT) { SH_U.inst.value = 1; mat.uniformsNeedUpdate = true; } };""")
rep("""function instPut(D, o) {
  if (D.k >= D.cap) {   // room for more copies: twice as much
    D.cap *= 2;
    const a = new Float32Array(D.cap * 4), b = new Float32Array(D.cap * 4); a.set(D.a); b.set(D.b); D.a = a; D.b = b;
    D.ia = new THREE.InstancedBufferAttribute(a, 4).setUsage(THREE.DynamicDrawUsage); D.ib = new THREE.InstancedBufferAttribute(b, 4).setUsage(THREE.DynamicDrawUsage);
    D.geo.setAttribute('iA', D.ia); D.geo.setAttribute('iB', D.ib);
  }""", """function instGrow(D, cap) {
  const a = new Float32Array(cap * 4), b = new Float32Array(cap * 4), c = new Float32Array(cap * 4), d = new Float32Array(cap * 4);
  if (D.a) { a.set(D.a); b.set(D.b); }
  for (let k = 0; k < cap; k++) { c.set(D.c4, k * 4); d.set(D.d4, k * 4); }   // (the same for every copy of this draw: written once)
  D.a = a; D.b = b; D.cap = cap;
  D.ia = new THREE.InstancedBufferAttribute(a, 4).setUsage(THREE.DynamicDrawUsage); D.ib = new THREE.InstancedBufferAttribute(b, 4).setUsage(THREE.DynamicDrawUsage);
  D.geo.setAttribute('iA', D.ia); D.geo.setAttribute('iB', D.ib);
  D.geo.setAttribute('iC', new THREE.InstancedBufferAttribute(c, 4)); D.geo.setAttribute('iD', new THREE.InstancedBufferAttribute(d, 4));
}
function instPut(D, o) {
  if (D.k >= D.cap) instGrow(D, D.cap * 2);   // room for more copies: twice as much""")

# ---- choose copies only when the view has changed enough to matter (or now and then, for squares coming and going)
rep("""let instDrawn = 0, instLods = [0, 0, 0, 0];
function updateInstances() {
  if (!INST || !PF[2]) return;""", """let instDrawn = 0, instLods = [0, 0, 0, 0], instAge = 99, budget = BUDGET, slowT = 0, fastT = 0;
const instLast = new Float32Array(6);
function updateInstances(dt) {
  if (!INST || !PF[2]) return;
  // the budget finds its own level: frames that come late make the wood coarser; a long run of easy ones lets it grow back
  const fr = 1 / Math.max(dt, 1e-3);
  if (fr < 52) { slowT += dt; fastT = 0; if (slowT > 0.6) { budget = Math.max(1.2e6, budget * 0.8); slowT = 0; instAge = 99; } }
  else if (fr > 58) { fastT += dt; slowT = 0; if (fastT > 3 && budget < BUDGET) { budget = Math.min(BUDGET, budget * 1.15); fastT = 0; instAge = 99; } }
  const cp = camera.position, rot = camera.rotation;
  const moved = Math.abs(cp.x - instLast[0]) + Math.abs(cp.y - instLast[1]) + Math.abs(cp.z - instLast[2]) > 0.3 || Math.abs(rot.y - instLast[3]) + Math.abs(rot.x - instLast[4]) > 0.025 || Math.abs(PL.fov - instLast[5]) > 0.5;
  if (!moved && ++instAge < 12) return;
  instAge = 0; instLast[0] = cp.x; instLast[1] = cp.y; instLast[2] = cp.z; instLast[3] = rot.y; instLast[4] = rot.x; instLast[5] = PL.fov;""")
rep("""    if (cost <= BUDGET) break;""", """    if (cost <= budget) break;""")
rep("""  updateInstances();
  manageCells();""", """  updateInstances(dt);
  manageCells();""")
rep("""prefab copies ${(instDrawn / 1e6).toFixed(2)}M (""", """prefab copies ${(instDrawn / 1e6).toFixed(2)}M of ${(budget / 1e6).toFixed(1)}M (""")
io.open(p, "w", encoding="utf-8", newline="\n").write(s)
print("inst2 ok")
