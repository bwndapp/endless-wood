import io
E = "C:\\Users\\User\\Documents\\_ink\\explorer\\"
# islands recipe: an overall splat-spacing factor the forest page can turn down for a close-up bake (default 1: the islands app is unchanged)
w = io.open(E + "world.js", encoding="utf-8").read()
a = "  const RESK = { city: 1.45, village: 1.2, wild: 1.0 }[district(seed, cx, cz)];"
assert a in w
w = w.replace(a, "  const RESK = { city: 1.45, village: 1.2, wild: 1.0 }[district(seed, cx, cz)] * (self.RES_MUL || 1);")
io.open(E + "world.js", "w", encoding="utf-8").write(w)

D = E + "forest\\"
ib = io.open(D + "isles_builder.js", encoding="utf-8").read()
def r1(s, a, b):
    assert a in s, a[:80]; return s.replace(a, b, 1)
ib = r1(ib, "self.onmessage = e => { SEED = e.data.seed >>> 0; JOB = e.data; _onmsg(e); };",
        "self.onmessage = e => { SEED = e.data.seed >>> 0; JOB = e.data; self.RES_MUL = e.data.hi ? 0.5 : 1; _onmsg(e); };")
# trees on the islands are solid too: a column as wide as most of the crown, so you don't walk into the leaves
ib = r1(ib, "const _build = buildCell;", "firstShape('tree', 'tube', ([pts, r0]) => WALK.solids.push([1, pts[0][0], pts[0][1], pts[0][2], 0, 0, 0, 0, Math.max(0.5, r0 * 4.5), 3.5, 0]));\nconst _build = buildCell;")
ib = r1(ib, "    post(Object.assign({ type: 'cell', key: m.key, gen: m.gen, walk: lifted }, pk.msg), pk.transfer);",
        "    post(Object.assign({ type: 'cell', key: m.key, gen: m.gen, hi: !!JOB.hi, walk: lifted }, pk.msg), pk.transfer);")
io.open(D + "isles_builder.js", "w", encoding="utf-8").write(ib)

p = D + "main.js"
s = io.open(p, encoding="utf-8").read()
def rep(a, b):
    global s
    assert a in s, a[:90]; s = s.replace(a, b, 1)
# a block can replace another: the old one goes only once the new one is all uploaded (no gap, no flash)
rep("      if (--u.block.waiting === 0 && !u.block.gone) { u.block.ready = true; const l = u.block.lod; u.block.lod = -1; setLod(u.block, l); }",
    "      if (--u.block.waiting === 0 && !u.block.gone) { u.block.ready = true; const l = u.block.lod; u.block.lod = -1; setLod(u.block, l); if (u.block.replaces) { unplace(u.block.replaces); u.block.replaces = null; } }")
rep("    c.block = b;", "    if (c.block && c.block !== b) { if (b.ready) unplace(c.block); else b.replaces = c.block; }\n    c.block = b;")
# the island square you are up in gets a second, finer bake
rep("    isleIdle.pop().postMessage({ job: 'cell', seed, cx: job.cx, cz: job.cz, key: job.key, gen });",
    "    isleIdle.pop().postMessage({ job: 'cell', seed, cx: job.cx, cz: job.cz, key: job.key, gen, hi: !!job.hi });")
rep("    if (!c || c.state !== 'queued') continue;\n    c.state = 'baking';\n    isleIdle.pop()",
    "    if (!c || (job.hi ? c.state !== 'ready' || c.hiState !== 'queued' : c.state !== 'queued')) continue;\n    if (job.hi) c.hiState = 'baking'; else c.state = 'baking';\n    isleIdle.pop()")
rep("  const px = camera.position.x / ISLE_CELL - 0.5, pz = camera.position.z / ISLE_CELL - 0.5;\n  isleQueue.sort(",
    """  // up among the islands, the square you are in is worth seeing close: ask for its fine bake (after the ordinary ones)
  const here0 = isles.get(keyOf(ccx, ccz)), high = camera.position.y - groundH(seed, camera.position.x, camera.position.z) > 25;
  if (high && here0 && here0.state === 'ready' && !here0.hiState) { here0.hiState = 'queued'; isleQueue.push({ cx: ccx, cz: ccz, key: keyOf(ccx, ccz), hi: true, late: 1 }); }
  const px = camera.position.x / ISLE_CELL - 0.5, pz = camera.position.z / ISLE_CELL - 0.5;
  isleQueue.sort((a, b) => (a.late || 0) - (b.late || 0) || Math.hypot(a.cx - px, a.cz - pz) - Math.hypot(b.cx - px, b.cz - pz));
  if (false) isleQueue.sort(""")
rep("""    if (m.gen === gen && c && c.state === 'baking') {
      c.data = m.pack;
      c.walk = m.walk;
      c.state = 'ready';
      showIsle(c);
      pending.add(c);
    }""", """    if (m.gen === gen && c && m.hi && c.hiState === 'baking') {
      c.hiState = 'done';
      c.data = m.pack; c.walk = m.walk;
      pending.add(c);   // uploaded like any square; the coarse one stays until this is all there
    } else if (m.gen === gen && c && !m.hi && c.state === 'baking') {
      c.data = m.pack;
      c.walk = m.walk;
      c.state = 'ready';
      showIsle(c);
      pending.add(c);
    }""")
# the high-detail check runs every frame we're up there, not only on crossing a square
rep("  if (here === lastIsleCam && !isleQueue.length) return;", "  const hereC = isles.get(here);\n  if (here === lastIsleCam && !isleQueue.length && !(hereC && hereC.state === 'ready' && !hereC.hiState && camera.position.y - groundH(seed, camera.position.x, camera.position.z) > 25)) return;")
io.open(p, "w", encoding="utf-8").write(s)
print("ok")
