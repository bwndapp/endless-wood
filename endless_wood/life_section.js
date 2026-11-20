
// ------------------------------------------------------------------ life: deer, foxes and birds. Each kind is uploaded once; every animal is a
// draw of its kind's splats with its own place, heading and pose, which the shader applies part by part (legs, head, tail, wings)
const CRE_U = Object.assign({}, U, {
  base: { value: 0 }, stride: { value: 1 }, grow: { value: 1 }, origin: { value: new THREE.Vector3() }, isSky: { value: 0 },
  wpos: { value: new THREE.Vector3() }, yaw: { value: 0 }, phase: { value: 0 }, gait: { value: 0 }, headDown: { value: 0 }, walker: { value: 1 },
  flap: { value: 0 }, tailPh: { value: 0 }, scaleC: { value: 1 }, pivots: { value: Array.from({ length: 8 }, () => new THREE.Vector3()) }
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
  return at;
}
function receiveCreatures(lib) {
  creLib = {};
  for (const [kind, list] of Object.entries(lib)) creLib[kind] = list.map(pk => {
    const at = placeRaw(pk), geo = new THREE.BufferGeometry();
    geo.setAttribute(POINTS ? 'idx' : 'idx', POINTS ? ptIota : iota);
    if (!POINTS) { geo.setAttribute('corner', cornerAttr); geo.setIndex(quadIndex); }
    geo.setDrawRange(0, pk.nSolid);
    return { at, n: pk.nSolid, origin: pk.origin, pivots: pk.pivots, walker: pk.walker, geo };
  });
  for (const c of cells.values()) if (c.state === 'ready') spawnLife(c);
}
function animalDraw(a) {
  const m = POINTS ? new THREE.Points(a.v.geo, CRE_MAT) : new THREE.Mesh(a.v.geo, CRE_MAT);
  m.frustumCulled = false;
  m.matrixAutoUpdate = false;
  m.onBeforeRender = function (r, sc, cam, geo, mat) {
    const u = mat.uniforms, v = a.v;
    u.base.value = v.at; u.origin.value.set(v.origin[0], v.origin[1], v.origin[2]);
    u.wpos.value.set(a.x, a.y, a.z); u.yaw.value = a.yaw; u.phase.value = a.phase; u.gait.value = a.gait; u.headDown.value = a.head;
    u.walker.value = v.walker; u.flap.value = a.flap; u.tailPh.value = a.tail; u.scaleC.value = a.scale;
    for (let k = 0; k < 8; k++) { const q = v.pivots[k]; u.pivots.value[k].set(q[0], q[1], q[2]); }
    mat.uniformsNeedUpdate = true;
  };
  splatScene.add(m);
  return m;
}
function lifeRand(cx, cz, salt) { let s = (Math.imul(cx | 0, 0x27d4eb2d) ^ Math.imul(cz | 0, 0x165667b1) ^ Math.imul(salt, 0x9e3779b1) ^ seed) >>> 0; return () => ((s = (Math.imul(s ^ (s >>> 15), 0x2c1b3c6d) + 0x6d2b79f5) >>> 0) / 4294967296); }
function spawnLife(c) {
  if (!creLib || c.life) return;
  c.life = [];
  const R = lifeRand(c.cx, c.cz, 31), x0 = c.cx * CELL, z0 = c.cz * CELL;
  const add = (kind, x, z, extra) => {
    const list = creLib[kind], a = Object.assign({ kind, v: list[(R() * list.length) | 0], x, z, y: groundH(seed, x, z), yaw: R() * 6.28, phase: R() * 6.28, gait: 0, head: 0, flap: 0, tail: R() * 6.28, scale: 1, state: 'graze', t: R() * 4, speed: 0, cell: c }, extra || {});
    a.mesh = animalDraw(a);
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
  for (const a of c.life) { splatScene.remove(a.mesh); const i = animals.indexOf(a); if (i >= 0) animals.splice(i, 1); }
  c.life = null;
}
const turnTo = (a, want, rate, dt) => { let d = want - a.yaw; d = Math.atan2(Math.sin(d), Math.cos(d)); a.yaw += Math.max(-rate * dt, Math.min(rate * dt, d)); };
function updateLife(dt, t) {
  const px = camera.position.x, pz = camera.position.z, py = camera.position.y;
  for (const a of animals) {
    const dx = a.x - px, dz = a.z - pz, dist = Math.hypot(dx, dz);
    a.mesh.visible = dist < 110;
    if (!a.mesh.visible) continue;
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
