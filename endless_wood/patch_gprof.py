import io
p = r"C:\Users\User\Documents\_ink\explorer\forest\main.js"
s = io.open(p, encoding="utf-8", newline="").read().replace("\r\n", "\n")
def rep(a, b, cnt=1):
    global s
    assert s.count(a) == cnt, (s.count(a), a[:100]); s = s.replace(a, b)

rep("""function benchDrive(dt, now) {""", """/* ?gpuprof: graphics-card time by pass, and the main scene by kind of thing (each drawn alone, for measuring only).
   window.__gprof = { label: [sum ms, samples] } */
const GPROF = Q.has('gpuprof') && tq ? (() => {
  const ext = gl.getExtension('EXT_disjoint_timer_query_webgl2'), pend = [], acc = (window.__gprof = {});
  return {
    time(label, fn) { const q = gl.createQuery(); gl.beginQuery(ext.TIME_ELAPSED_EXT, q); fn(); gl.endQuery(ext.TIME_ELAPSED_EXT); pend.push([label, q]); },
    poll() {
      while (pend.length && gl.getQueryParameter(pend[0][1], gl.QUERY_RESULT_AVAILABLE)) {
        const [l, q] = pend.shift();
        if (!gl.getParameter(ext.GPU_DISJOINT_EXT)) { const a = acc[l] || (acc[l] = [0, 0]); a[0] += gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6; a[1]++; }
        gl.deleteQuery(q);
      }
    }
  };
})() : null;
function profScene() {
  // the main scene a kind at a time: ground, grass, prefab copies, squares (cells and islands), soft splats, animals
  const all = splatScene.children, vis = all.map(o => o.visible);
  const groups = {
    ground: o => GROUND && o === GROUND.m, grass: o => GRASS && o === GRASS.m, copies: o => o === PULL,
    soft: o => o === SOFT.mesh, animals: o => o.material === CRE_MAT
  };
  const isOther = o => !Object.values(groups).some(f => f(o));
  groups.squares = isOther;
  for (const [label, f] of Object.entries(groups)) {
    all.forEach((o, i) => { o.visible = vis[i] && f(o); });
    GPROF.time('scene:' + label, () => renderer.render(splatScene, camera));
  }
  all.forEach((o, i) => { o.visible = vis[i]; });
}
function benchDrive(dt, now) {""")
rep("""  ttUpdate();
  if (lutDirty) { lutDirty = false; renderer.setRenderTarget(lutRT); renderer.render(lutScene, postCam); }
  shadowPass(bodyPos);
""", """  if (GPROF) { GPROF.time('terrain', ttUpdate); GPROF.time('shadow', () => shadowPass(bodyPos)); }
  else { ttUpdate(); shadowPass(bodyPos); }
  if (lutDirty) { lutDirty = false; renderer.setRenderTarget(lutRT); renderer.render(lutScene, postCam); }
""")
rep("""  renderer.render(splatScene, camera);
  renderer.setRenderTarget(rtPost);
  renderer.render(postScene, postCam);""", """  if (GPROF) profScene(); else renderer.render(splatScene, camera);
  renderer.setRenderTarget(rtPost);
  if (GPROF) GPROF.time('post', () => renderer.render(postScene, postCam)); else renderer.render(postScene, postCam);
  if (GPROF) GPROF.poll();""")
io.open(p, "w", encoding="utf-8", newline="\n").write(s)
print("gprof ok")
