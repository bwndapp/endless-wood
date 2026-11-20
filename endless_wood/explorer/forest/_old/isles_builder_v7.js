// Worker for the islands overhead: the floating-city world's own recipe, then lifted into the sky and packed like a square of wood.
importScripts('../ink.bundle.js', '../world.js', 'splatkit.js');
const ISLE_ALT = 55;
const post = self.postMessage.bind(self);
// lift a square into the sky, drop its cloud-sea mist (it would hide the islands from below), solids first
function lift(data, n) {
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
    if (Math.round(out[at * 16 + 11]) % 16 === 14) out[at * 16 + 15] += ISLE_ALT;   // sway pivots go up too
  }
  return { data: out, count: keep.length, nSolid };
}
self.postMessage = (m, transfer) => {
  if (m && m.type === 'cell') {
    const l = lift(m.data, m.count), pk = packLevels(l.data, l.count, l.nSolid);
    post(Object.assign({ type: 'cell', key: m.key, gen: m.gen }, pk.msg), pk.transfer);
  } else post(m, transfer);
};
