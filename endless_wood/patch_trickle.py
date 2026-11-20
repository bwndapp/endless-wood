import io
p = r"C:\Users\User\Documents\_ink\explorer\forest\main.js"
s = io.open(p, encoding="utf-8").read()

def rep(a, b, cnt=1):
    global s
    assert a in s, a[:90]
    s = s.replace(a, b, cnt)

# uploads go through a queue that sends at most a few megabytes a frame
rep("// copy n splats of `tpp` texels each to a store", """// texture uploads are queued and sent a slice at a time: a big square arriving never stalls one frame
const uploads = [];
function queueUpload(tex, tpp, at, data, n, block) { if (n > 0) { uploads.push({ tex, tpp, at, data, n, done: 0, block }); block.waiting++; } }
function uploadSome(budgetBytes) {
  while (uploads.length && budgetBytes > 0) {
    const u = uploads[0], per = u.tpp * 16, k = Math.max(1, Math.min(u.n - u.done, Math.floor(budgetBytes / per)));
    uploadRange(u.tex, u.tpp, u.at + u.done, u.data.subarray(u.done * u.tpp * 4), k);
    u.done += k; budgetBytes -= k * per;
    if (u.done >= u.n) {
      uploads.shift();
      if (--u.block.waiting === 0 && !u.block.gone) { u.block.ready = true; const l = u.block.lod; u.block.lod = -1; setLod(u.block, l); }
    }
  }
}
// copy n splats of `tpp` texels each to a store""")
# place: soft splats (few) go now, solids are queued; the block's draws stay hidden until its splats are all there
rep("""  uploadRange(solidTex, 2, at, pk.solid, pk.nSolid);
  if (pk.nSoft) {""", """  if (pk.nSoft) {""")
rep("""  if (!noCull) for (let k = 0; k < n; k += IOTA_N * 3) { const d = solidDraw(at + k, Math.min(IOTA_N * 3, n - k), pk.sphere, 3, 2.6, pk.origin, sky); d.visible = false; far.push(d); }
  return { at, nSolid: n, st, nSoft: pk.nSoft, draws, far, lod: 0 };""",
"""  if (!noCull) for (let k = 0; k < n; k += IOTA_N * 3) { const d = solidDraw(at + k, Math.min(IOTA_N * 3, n - k), pk.sphere, 3, 2.6, pk.origin, sky); d.visible = false; far.push(d); }
  for (const d of draws) d.visible = false;
  const block = { at, nSolid: n, st, nSoft: pk.nSoft, draws, far, lod: 0, waiting: 0, ready: false };
  queueUpload(solidTex, 2, at, pk.solid, n, block);
  if (!block.waiting) { block.ready = true; block.lod = -1; setLod(block, 0); }
  return block;""")
rep("""function setLod(b, lod) {
  if (!b || b.lod === lod) return;
  b.lod = lod;""", """function setLod(b, lod) {
  if (!b || b.lod === lod) return;
  b.lod = lod;
  if (!b.ready) return;   // shown when its upload finishes""")
rep("let unplace = function unplace(b) {\n  if (!b) return;", "let unplace = function unplace(b) {\n  if (!b) return;\n  b.gone = true;\n  for (let k = uploads.length - 1; k >= 0; k--) if (uploads[k].block === b) uploads.splice(k, 1);")
# a block that replaced nothing and is still uploading counts as not yet shown: keep 'ready' honest for the start screen
rep("for (const c of cells.values()) c.state === 'ready' && c.block ? ready++ : baking++;", "for (const c of cells.values()) c.state === 'ready' && c.block && c.block.ready ? ready++ : baking++;")
# run the queue each frame: generous while the first view fills in, then a few megabytes a frame
rep("  placeSome(firstFull ? 3 : 40);", "  placeSome(firstFull ? 3 : 40);\n  uploadSome(firstFull ? UPLOAD_MB * 1048576 : 64 * 1048576);")
rep("const pending = new Set();", "const UPLOAD_MB = +(Q.get('upmb') || 1.5);\nconst pending = new Set();")
io.open(p, "w", encoding="utf-8").write(s)
print("ok")
