import io
D = "C:\\Users\\User\\Documents\\_ink\\explorer\\forest\\"
p = D + "main.js"
s = io.open(p, encoding="utf-8").read()

def rep(a, b, cnt=1):
    global s
    assert a in s, a[:90]
    s = s.replace(a, b, cnt)

def cut(start, end_marker):
    """remove from `start` up to (not including) `end_marker`"""
    global s
    a = s.index(start); b = s.index(end_marker, a)
    s = s[:a] + s[b:]

rep("CAP = 3200000", "CAP = 4800000")
# shader: a draw may stride through its block (every k-th splat) and grow what it draws: the far level of detail is the near one, thinned
rep("fogMax, fat, skyCount, camY, base;", "fogMax, fat, skyCount, camY, base, stride, grow;")
rep("  int i = int(idx + 0.5) + int(base + 0.5);", "  int i = int(idx + 0.5) * int(stride + 0.5) + int(base + 0.5);")
rep("float K = sc * sc * fat;", "float K = sc * sc * fat * grow;")
rep("base: { value: 0 },", "base: { value: 0 }, stride: { value: 1 }, grow: { value: 1 },")

# solid draws take a stride and a growth
rep("function solidDraw(at, n, data) {", "function solidDraw(at, n, data, stride = 1, grow = 1) {\n  const m0 = Math.ceil(n / stride);")
rep("    geo.setDrawRange(0, n);\n    geo.instanceCount = n;   // (kept for the hud's count)", "    geo.setDrawRange(0, m0);\n    geo.instanceCount = m0;   // (kept for the hud's count)")
rep("    geo.setAttribute('idx', iota);\n    geo.instanceCount = n;\n  }", "    geo.setAttribute('idx', iota);\n    geo.instanceCount = m0;\n  }")
rep("uniforms: Object.assign({}, U, { base: { value: at } }), vertexShader: solidVS,", "uniforms: Object.assign({}, U, { base: { value: at }, stride: { value: stride }, grow: { value: grow } }), vertexShader: solidVS,")
rep("  splatScene.add(m);\n  SOLID.geo.instanceCount += n;\n  return m;", "  splatScene.add(m);\n  SOLID.geo.instanceCount += m0;\n  return m;")

# a placed block keeps two sets of draws over the same splats: near (all of them) and far (one in three, grown)
rep("""  const draws = [];
  for (let k = 0; k < nSolid; k += IOTA_N) draws.push(solidDraw(at + k, Math.min(IOTA_N, nSolid - k), noCull ? null : sphere));
  return { at, n, nSolid, draws };""",
"""  const draws = [], far = [];
  for (let k = 0; k < nSolid; k += IOTA_N) draws.push(solidDraw(at + k, Math.min(IOTA_N, nSolid - k), noCull ? null : sphere));
  if (!noCull) for (let k = 0; k < nSolid; k += IOTA_N * 3) { const d = solidDraw(at + k, Math.min(IOTA_N * 3, nSolid - k), sphere, 3, 2.6); d.visible = false; far.push(d); }
  return { at, n, nSolid, draws, far, lod: 0 };""")
rep("  for (const m of b.draws) dropDraw(m);\n}", "  for (const m of b.draws) dropDraw(m);\n  for (const m of b.far) dropDraw(m);\n}\nfunction setLod(b, lod) {\n  if (!b || b.lod === lod) return;\n  b.lod = lod;\n  for (const m of b.draws) m.visible = lod === 0;\n  for (const m of b.far) m.visible = lod === 1;\n}")

# the old list rebuild and main-thread thinning are gone
cut("let rebuildSolids = function rebuildSolids() {", "// ------------------------------------------------------------------ placing squares")
# uploads: each square once, nearest first, a few milliseconds a frame; afterwards the page keeps no copy of it
a = s.index("// ------------------------------------------------------------------ placing squares")
b = s.index("// ------------------------------------------------------------------ the endless wood", a)
s = s[:a] + """// ------------------------------------------------------------------ uploading squares a few at a time, so no frame does all of it
const pending = new Set();   // squares baked but not yet on the graphics card
function placeSome(budgetMs) {
  const t0 = performance.now(), list = [...pending].sort((a, b) => (a.dist || 0) - (b.dist || 0));
  for (const c of list) {
    if (performance.now() - t0 > budgetMs) break;
    const d = c.data, b = place(d.data, d.count, d.nSolid, false, c.sphere);
    if (!b) break;
    c.block = b;
    c.data = null;   // the graphics card has it now
    setLod(b, c.lodWant || 0);
    pending.delete(c);
  }
}

""" + s[b:]
rep("""function show(c) {
  const r = ringOf(c);
  c.dist = r;
  wantLevel(c, r <= 1 ? 0 : 1);
}
function evict(k) { const c = cells.get(k); if (c) { want.delete(c); unplace(c.block); cells.delete(k); } }""",
"""function show(c) {
  const r = ringOf(c);
  c.dist = r;
  c.lodWant = r <= 1 ? 0 : 1;
  setLod(c.block, c.lodWant);
}
function evict(k) { const c = cells.get(k); if (c) { pending.delete(c); unplace(c.block); cells.delete(k); } }""")
rep("  for (const c of cells.values()) if (c.full) show(c);   // detail follows the eye", "  for (const c of cells.values()) if (c.state === 'ready') show(c);   // detail follows the eye")
rep("""      c.full = m.full; c.thin = m.thin; c.sphere = m.sphere;
      c.trees = m.trees;""", """      c.data = m.full; c.sphere = m.sphere;
      c.trees = m.trees;
      pending.add(c);""")
rep("""function showIsle(c) {
  const [x, z] = isleCell(), r = Math.max(Math.abs(c.cx - x), Math.abs(c.cz - z));
  c.dist = r * 1.8 + 0.5;   // the wood near the eye goes first
  wantLevel(c, r <= 0 ? 0 : 1);
}
function evictIsle(k) { const c = isles.get(k); if (c) { want.delete(c); unplace(c.block); isles.delete(k); } }""",
"""function showIsle(c) {
  const [x, z] = isleCell(), r = Math.max(Math.abs(c.cx - x), Math.abs(c.cz - z));
  c.dist = r * 1.8 + 0.5;   // the wood near the eye goes first
  c.lodWant = r <= 0 ? 0 : 1;
  setLod(c.block, c.lodWant);
}
function evictIsle(k) { const c = isles.get(k); if (c) { pending.delete(c); unplace(c.block); isles.delete(k); } }""")
rep("  for (const c of isles.values()) if (c.full) showIsle(c);", "  for (const c of isles.values()) if (c.state === 'ready') showIsle(c);")
rep("""      c.full = m.full; c.thin = m.thin; c.sphere = m.sphere;
      c.state = 'ready';
      showIsle(c);""", """      c.data = m.full; c.sphere = m.sphere;
      c.state = 'ready';
      showIsle(c);
      pending.add(c);""")
cut("// lift a square of islands into the sky, drop its cloud-sea mist", "function showIsle(c) {")
rep("place = timed(place); unplace = timed(unplace);", "place = timed(place); unplace = timed(unplace);\n// the graphics card can be taken away (sleep, a driver reset, switching cards): start again cleanly\nrenderer.domElement.addEventListener('webglcontextlost', e => { e.preventDefault(); hud.textContent = 'graphics reset, reloading...'; setTimeout(() => location.reload(), 600); });")
io.open(p, "w", encoding="utf-8").write(s)

# workers no longer need to make the far level
k = io.open(D + "splatkit.js", encoding="utf-8").read()
a = """  const thin = lodThin(data, n, nSolid, 3, 2.6), sphere = solidSphere(data, nSolid);
  return {
    msg: { full: { data, count: n, nSolid }, thin, sphere },
    transfer: [data.buffer, thin.data.buffer]
  };"""
assert a in k
k = k.replace(a, """  // (the far level of detail is drawn from the same splats, one in three, on the graphics card)
  return { msg: { full: { data, count: n, nSolid }, sphere: solidSphere(data, nSolid) }, transfer: [data.buffer] };""")
io.open(D + "splatkit.js", "w", encoding="utf-8").write(k)
print("ok")
