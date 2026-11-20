import io
D = "C:\\Users\\User\\Documents\\_ink\\explorer\\forest\\"
p = D + "main.js"
s = io.open(p, encoding="utf-8").read()

def rep(a, b, cnt=1):
    global s
    assert a in s, a[:90]
    s = s.replace(a, b, cnt)

# --- no CPU mirror: the texture is allocated empty and ranges are uploaded straight from what the workers sent
rep("const cpu = new Float32Array(TEXW * TEXH * 4);\nconst dataTex = new THREE.DataTexture(cpu, TEXW, TEXH, THREE.RGBAFormat, THREE.FloatType);",
    "const dataTex = new THREE.DataTexture(null, TEXW, TEXH, THREE.RGBAFormat, THREE.FloatType);")
a0 = s.index("function upload(s0, n) {")
a1 = s.index("}\n", a0) + 2
s = s[:a0] + """// copy n splats (16 floats each, 4 texels) to the texture at splat `at`: a partial first row, whole rows, a partial last row
function uploadRange(at, data, n) {
  if (n <= 0) return;
  renderer.state.bindTexture(gl.TEXTURE_2D, renderer.properties.get(dataTex).__webglTexture);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
  let t = at * 4, left = n * 4, off = 0;
  while (left > 0) {
    const row = Math.floor(t / TEXW), col = t % TEXW;
    if (col || left < TEXW) {
      const w = Math.min(TEXW - col, left);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, col, row, w, 1, gl.RGBA, gl.FLOAT, data, off * 4);
      t += w; left -= w; off += w;
    } else {
      const rows = Math.floor(left / TEXW);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, row, TEXW, rows, gl.RGBA, gl.FLOAT, data, off * 4);
      t += rows * TEXW; left -= rows * TEXW; off += rows * TEXW;
    }
  }
}
""" + s[a1:]
rep("  cpu.set(data.subarray(0, n * 16), at * 16);\n  upload(at, n);", "  uploadRange(at, data, n);")

# --- the bounding sphere comes from the worker
rep("let place = function place(data, n, nSolid, noCull) {", "let place = function place(data, n, nSolid, noCull, sphere) {")
rep("noCull ? null : data.subarray(k * 16)));", "noCull ? null : sphere));")
a0 = s.index("  if (data) {   // a bounding sphere")
a1 = s.index("  } else m.frustumCulled = false;", a0)
s = s[:a0] + """  if (data) {   // a bounding sphere round its splats (worked out by the worker), so whole squares off screen are skipped
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(data[0], data[1], data[2]), data[3]);
    m.frustumCulled = true;
""" + s[a1:]

# --- a placement queue with a time budget: the newest wishes win, nothing is pulled out before its replacement is in
QUEUE = """
// ------------------------------------------------------------------ placing squares a few at a time, so no frame does all of it
const want = new Map();   // block owner -> the level it should show
function wantLevel(c, lod) { if (c.block && c.lod === lod) { want.delete(c); return; } want.set(c, lod); }
function placeSome(budgetMs) {
  const t0 = performance.now();
  // nearest first
  const list = [...want.keys()].filter(c => c.full).sort((a, b) => (a.dist || 0) - (b.dist || 0));
  for (const c of list) {
    if (performance.now() - t0 > budgetMs) break;
    const lod = want.get(c), d = lod ? c.thin : c.full, old = c.block;
    const b = place(d.data, d.count, d.nSolid, false, c.sphere);
    if (!b) break;
    unplace(old);
    c.block = b; c.lod = lod;
    want.delete(c);
  }
}
"""
rep("// ------------------------------------------------------------------ the endless wood: squares baked in workers, nearest first",
    QUEUE + "\n// ------------------------------------------------------------------ the endless wood: squares baked in workers, nearest first")
rep("""function show(c) {
  const lod = ringOf(c) <= 1 ? 0 : 1;
  if (c.block && c.lod === lod) return;
  unplace(c.block);
  c.block = null;
  const d = lod ? (c.thin || (c.thin = thin(c.full))) : c.full;
  c.block = place(d.data, d.count, d.nSolid);
  c.lod = lod;
}
function evict(k) { const c = cells.get(k); if (c) { unplace(c.block); cells.delete(k); } }""",
"""function show(c) {
  const r = ringOf(c);
  c.dist = r;
  wantLevel(c, r <= 1 ? 0 : 1);
}
function evict(k) { const c = cells.get(k); if (c) { want.delete(c); unplace(c.block); cells.delete(k); } }""")
rep("      c.full = { data: m.data, count: m.count, nSolid: m.nSolid };", "      c.full = m.full; c.thin = m.thin; c.sphere = m.sphere;")
rep("""function showIsle(c) {
  const [x, z] = isleCell(), lod = Math.max(Math.abs(c.cx - x), Math.abs(c.cz - z)) <= 0 ? 0 : 1;
  if (c.block && c.lod === lod) return;
  unplace(c.block);
  c.block = null;
  const d = lod ? (c.thin || (c.thin = thin(c.full))) : c.full;
  c.block = place(d.data, d.count, d.nSolid);
  c.lod = lod;
}
function evictIsle(k) { const c = isles.get(k); if (c) { unplace(c.block); isles.delete(k); } }""",
"""function showIsle(c) {
  const [x, z] = isleCell(), r = Math.max(Math.abs(c.cx - x), Math.abs(c.cz - z));
  c.dist = r * 1.8 + 0.5;   // the wood near the eye goes first
  wantLevel(c, r <= 0 ? 0 : 1);
}
function evictIsle(k) { const c = isles.get(k); if (c) { want.delete(c); unplace(c.block); isles.delete(k); } }""")
rep("      c.full = liftIsles(m.data, m.count);", "      c.full = m.full; c.thin = m.thin; c.sphere = m.sphere;")
rep("new Worker('../builder.js'); w.onmessage = e => onIsleWorker(w, e);", "new Worker('isles_builder.js'); w.onmessage = e => onIsleWorker(w, e);")
# ready only when the near squares are actually showing
rep("for (const c of cells.values()) c.state === 'ready' ? ready++ : baking++;", "for (const c of cells.values()) c.state === 'ready' && c.block ? ready++ : baking++;")
# run the queue every frame, before drawing
rep("  manageIsles();\n  P.pitch.value = pitch;", "  manageIsles();\n  placeSome(firstFull ? 3 : 40);\n  P.pitch.value = pitch;")
rep("place = timed(place); unplace = timed(unplace); thin = timed(thin);", "place = timed(place); unplace = timed(unplace);")
io.open(p, "w", encoding="utf-8").write(s)

# --- forest worker: send both levels
w = io.open(D + "world.js", encoding="utf-8").read()
a = "    self.postMessage({ type: 'cell', key: m.key, gen: m.gen, data: r.data, count: r.count, nSolid: r.nSolid, trees: r.trees }, [r.data.buffer]);"
assert a in w
w = w.replace(a, "    const pk = packLevels(r.data, r.count, r.nSolid);\n    self.postMessage(Object.assign({ type: 'cell', key: m.key, gen: m.gen, trees: r.trees }, pk.msg), pk.transfer);")
io.open(D + "world.js", "w", encoding="utf-8").write(w)
b = io.open(D + "builder.js", encoding="utf-8").read().replace("importScripts('../ink.bundle.js', 'terrain.js', 'world.js');", "importScripts('../ink.bundle.js', 'terrain.js', 'splatkit.js', 'world.js');")
io.open(D + "builder.js", "w", encoding="utf-8").write(b)
print("ok")
