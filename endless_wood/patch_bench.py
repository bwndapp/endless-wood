import io
p = r"C:\Users\User\Documents\_ink\explorer\forest\main.js"
s = io.open(p, encoding="utf-8").read()

def rep(a, b, cnt=1):
    global s
    assert a in s, a[:80]
    s = s.replace(a, b, cnt)

sec = io.open(r"C:\Users\User\Documents\_ink\bench_section.js", encoding="utf-8").read()
rep("// ------------------------------------------------------------------ loop\n", sec + "\n// ------------------------------------------------------------------ loop\n")
# time the main-thread streaming work
rep("addEventListener('resize', resize);\nresize();\nstartWorld(seed);",
    "place = timed(place); unplace = timed(unplace); thin = timed(thin); rebuildSolids = timed(rebuildSolids);\naddEventListener('resize', resize);\nresize();\nstartWorld(seed);")
# the frame: bench drives the eye; measure cpu and gpu
rep("function frame(now) {\n  const dt = Math.min(0.05, (now - last) / 1000); last = now; t += dt;",
    "function frame(now) {\n  const fStart = performance.now();\n  workT = 0;\n  const dt = Math.min(0.05, (now - last) / 1000); last = now; t += dt;\n  const driven = benchDrive(dt, now);")
rep("  if (sticks.R) { yaw -= sticks.R.dx * dt * 1.8;", "  if (!driven && sticks.R) { yaw -= sticks.R.dx * dt * 1.8;")
rep("  let mf = (keys.KeyW ? 1 : 0) - (keys.KeyS ? 1 : 0), mr = (keys.KeyD ? 1 : 0) - (keys.KeyA ? 1 : 0);",
    "  let mf = driven ? 0 : (keys.KeyW ? 1 : 0) - (keys.KeyS ? 1 : 0), mr = driven ? 0 : (keys.KeyD ? 1 : 0) - (keys.KeyA ? 1 : 0);")
rep("    vy -= 18 * dt;", "    if (!driven) vy -= 18 * dt;")
rep("  renderer.setRenderTarget(rt);\n  renderer.setClearColor(0x000000, 0);",
    "  const q = tq && bench.on && !bench.done ? tq.begin() : null;\n  renderer.setRenderTarget(rt);\n  renderer.setClearColor(0x000000, 0);")
rep("  renderer.render(postScene, postCam);\n", "  renderer.render(postScene, postCam);\n  if (q) tq.end(q);\n  if (tq) tq.poll(ms => bench.gpu.push(ms));\n")
rep("  requestAnimationFrame(frame);\n}\nplace = timed(place);",
    "  if (bench.on && !bench.done) { bench.frames.push(dt * 1000); bench.work += workT; bench.workFrames.push(workT); bench.maxSplats = Math.max(bench.maxSplats, count); }\n  requestAnimationFrame(frame);\n}\nplace = timed(place);")
# count streamed squares
rep("      c.trees = m.trees;\n      c.state = 'ready';", "      c.trees = m.trees;\n      c.state = 'ready';\n      if (bench.on) bench.streamed++;")
# place/unplace/thin/rebuildSolids must be reassignable
for fn in ["function place(", "function unplace(", "function thin(", "function rebuildSolids("]:
    name = fn[len("function "):-1]
    rep(fn, "let " + name + " = function " + name + "(")
io.open(p, "w", encoding="utf-8").write(s)
print("ok")
