
// ------------------------------------------------------------------ benchmark: ?bench=walk|fly drives the eye along a fixed path and measures
const BENCH = Q.get('bench'), BENCH_SECS = +(Q.get('secs') || 12);
const bench = { on: false, t0: 0, frames: [], gpu: [], work: 0, workFrames: [], streamed: 0, done: false, maxSplats: 0 };
let workT = 0;   // main-thread time spent placing and removing squares this frame
const timed = f => function (...a) { const t = performance.now(); try { return f.apply(this, a); } finally { workT += performance.now() - t; } };
const tq = (() => {
  const ext = gl.getExtension('EXT_disjoint_timer_query_webgl2');
  if (!ext) return null;
  const pending = [];
  return {
    begin() { const q = gl.createQuery(); gl.beginQuery(ext.TIME_ELAPSED_EXT, q); return q; },
    end(q) { gl.endQuery(ext.TIME_ELAPSED_EXT); pending.push(q); },
    poll(sink) {
      while (pending.length && gl.getQueryParameter(pending[0], gl.QUERY_RESULT_AVAILABLE)) {
        const q = pending.shift();
        if (!gl.getParameter(ext.GPU_DISJOINT_EXT)) sink(gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6);
        gl.deleteQuery(q);
      }
    }
  };
})();
function benchDrive(dt, now) {
  if (!BENCH || bench.done) return false;
  if (!bench.on) {
    if (!firstFull || now - firstFull < 1500 || (islePool.length && [...isles.values()].some(c => c.state !== 'ready'))) return true;
    bench.on = true; bench.t0 = now;
  }
  const bt = (now - bench.t0) / 1000;
  if (BENCH === 'fly') {
    fly = true;
    yaw = 0.9 + 0.18 * bt; pitch = -0.08;
    camera.position.x += -Math.sin(yaw) * 26 * dt; camera.position.z += -Math.cos(yaw) * 26 * dt;
    camera.position.y = groundH(seed, camera.position.x, camera.position.z) + 58;
  } else {
    fly = false;
    yaw = 0.9 + 0.22 * Math.sin(bt * 0.5); pitch = 0.04 * Math.sin(bt * 1.3);
    camera.position.x += -Math.sin(yaw) * 9 * dt; camera.position.z += -Math.cos(yaw) * 9 * dt;
    camera.position.y = groundH(seed, camera.position.x, camera.position.z) + EYE;
  }
  if (bt >= BENCH_SECS) {
    bench.done = true;
    const f = bench.frames.slice().sort((a, b) => a - b), g = bench.gpu.slice().sort((a, b) => a - b), w = bench.workFrames.slice().sort((a, b) => a - b);
    const avg = a => a.reduce((s, x) => s + x, 0) / Math.max(1, a.length), pct = (a, p) => a[Math.min(a.length - 1, Math.floor(a.length * p))] || 0;
    window.__bench = {
      mode: BENCH, secs: BENCH_SECS, frames: f.length, fps: +(f.length / BENCH_SECS).toFixed(1),
      frameMs: { avg: +avg(f).toFixed(2), p50: +pct(f, 0.5).toFixed(2), p95: +pct(f, 0.95).toFixed(2), max: +(f[f.length - 1] || 0).toFixed(1) },
      gpuMs: g.length ? { avg: +avg(g).toFixed(2), p95: +pct(g, 0.95).toFixed(2) } : 'n/a',
      mainWorkMs: { total: +bench.work.toFixed(0), p99frame: +pct(w, 0.99).toFixed(1), max: +(w[w.length - 1] || 0).toFixed(1) },
      hitches25: f.filter(x => x > 25).length, splatsMax: bench.maxSplats, squaresStreamed: bench.streamed,
      readyS: +((firstFull - tStart) / 1000).toFixed(2)
    };
    document.title = 'BENCH DONE';
  }
  return true;
}
