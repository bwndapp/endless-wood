
// ------------------------------------------------------------------ the islands overhead: the floating-city world, baked by its own workers, lifted into the sky
const ISLE_ALT = +(Q.get('alt') || 55), ISLE_R = 1;
let ISLE_CELL = 70, isles = new Map(), isleQueue = [], islePool = [], isleIdle = [], islePal = false, lastIsleCam = '';
const isleCell = () => [Math.floor(camera.position.x / ISLE_CELL), Math.floor(camera.position.z / ISLE_CELL)];
// lift a square of islands into the sky, drop its cloud-sea mist (it would hide the islands from below), solids first
function liftIsles(data, n) {
  const keep = [];
  for (let i = 0; i < n; i++) if (!(data[i * 16 + 3] < 1 && data[i * 16 + 1] < -10)) keep.push(i);
  let nSolid = 0;
  for (const i of keep) if (data[i * 16 + 3] >= 1) nSolid++;
  const out = new Float32Array(keep.length * 16);
  let a = 0, b = nSolid;
  for (const i of keep) {
    const at = data[i * 16 + 3] >= 1 ? a++ : b++;
    out.set(data.subarray(i * 16, i * 16 + 16), at * 16);
    out[at * 16 + 1] += ISLE_ALT;
    if (Math.round(out[at * 16 + 11]) % 16 === 14) out[at * 16 + 15] += ISLE_ALT;   // sway pivots move up too
  }
  return { data: out, count: keep.length, nSolid };
}
function showIsle(c) {
  const [x, z] = isleCell(), lod = Math.max(Math.abs(c.cx - x), Math.abs(c.cz - z)) <= 0 ? 0 : 1;
  if (c.block && c.lod === lod) return;
  unplace(c.block);
  c.block = null;
  const d = lod ? (c.thin || (c.thin = thin(c.full))) : c.full;
  c.block = place(d.data, d.count, d.nSolid);
  c.lod = lod;
}
function evictIsle(k) { const c = isles.get(k); if (c) { unplace(c.block); isles.delete(k); } }
function dispatchIsles() {
  while (isleIdle.length && isleQueue.length) {
    const job = isleQueue.shift(), c = isles.get(job.key);
    if (!c || c.state !== 'queued') continue;
    c.state = 'baking';
    isleIdle.pop().postMessage({ job: 'cell', seed, cx: job.cx, cz: job.cz, key: job.key, gen });
  }
}
function manageIsles() {
  if (!islePal || !firstFull) return;   // the wood comes first
  const [ccx, ccz] = isleCell(), here = ccx + ',' + ccz;
  if (here === lastIsleCam && !isleQueue.length) return;
  lastIsleCam = here;
  for (const [k, c] of isles) if (Math.max(Math.abs(c.cx - ccx), Math.abs(c.cz - ccz)) > ISLE_R + 1) evictIsle(k);
  for (const c of isles.values()) if (c.full) showIsle(c);
  isleQueue = isleQueue.filter(j => isles.has(j.key));
  for (let dz = -ISLE_R; dz <= ISLE_R; dz++) for (let dx = -ISLE_R; dx <= ISLE_R; dx++) {
    const cx = ccx + dx, cz = ccz + dz, k = keyOf(cx, cz);
    if (!isles.has(k)) { isles.set(k, { cx, cz, state: 'queued', block: null, lod: -1 }); isleQueue.push({ cx, cz, key: k }); }
  }
  const px = camera.position.x / ISLE_CELL - 0.5, pz = camera.position.z / ISLE_CELL - 0.5;
  isleQueue.sort((a, b) => Math.hypot(a.cx - px, a.cz - pz) - Math.hypot(b.cx - px, b.cz - pz));
  dispatchIsles();
}
function onIsleWorker(w, e) {
  const m = e.data;
  if (m.type === 'sky') {
    // only its palette is wanted: the islands' colours join the wood's
    ISLE_CELL = m.cell;
    m.pal.forEach((h, i) => P.pal.value[48 + i].copy(hexv(h)));
    P.palN.value = 48 + m.pal.length;
    islePal = true;
  } else if (m.type === 'cell') {
    const c = isles.get(m.key);
    if (m.gen === gen && c && c.state === 'baking') {
      c.full = liftIsles(m.data, m.count);
      c.state = 'ready';
      showIsle(c);
    }
  }
  isleIdle.push(w);
  dispatchIsles();
}
function startIsles() {
  for (const k of [...isles.keys()]) evictIsle(k);
  isles.clear(); isleQueue = []; lastIsleCam = '';
  if (!islePool.length) {
    const n = Math.max(1, Math.min(3, Math.floor((navigator.hardwareConcurrency || 4) / 4)));
    for (let k = 0; k < n; k++) { const w = new Worker('../builder.js'); w.onmessage = e => onIsleWorker(w, e); islePool.push(w); }
  }
  isleIdle = islePool.slice(1);
  islePal = false;
  islePool[0].postMessage({ job: 'sky', seed });
}
