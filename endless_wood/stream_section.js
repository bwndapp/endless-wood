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
