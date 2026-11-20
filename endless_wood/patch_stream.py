import io
p = r"C:\Users\User\Documents\_ink\explorer\main.js"
s = io.open(p, encoding="utf-8").read()
a = s.index("// ------------------------------------------------------------------ sorting")
b = s.index("// ------------------------------------------------------------------ controls")
new = io.open(r"C:\Users\User\Documents\_ink\stream_section.js", encoding="utf-8").read()
s = s[:a] + new + "\n" + s[b:]

def rep(x, y):
    global s
    assert x in s, x[:70]
    s = s.replace(x, y)

rep("fat: { value: 1.8 },", "fat: { value: 1.8 }, skyCount: { value: 0 }, camXZ: { value: new THREE.Vector2() },")
rep("uniform float focal, Wpx, Hpx, tp, asp, time, nearZ, fogNear, fogFar, fogMax, fat;",
    "uniform float focal, Wpx, Hpx, tp, asp, time, nearZ, fogNear, fogFar, fogMax, fat, skyCount; uniform vec2 camXZ;")
rep("  vec3 p = t0.xyz; float al = t0.w, sc = 1.0, add = 0.0;",
    "  vec3 p = t0.xyz; float al = t0.w, sc = 1.0, add = 0.0;\n  if (float(i) < skyCount) p.xz += camXZ;")
rep("fogNear: { value: 45 }, fogFar: { value: 260 }, fogMax: { value: 0.6 }",
    "fogNear: { value: 60 }, fogFar: { value: 165 }, fogMax: { value: 0.95 }")
rep("  U.time.value = t;", "  U.time.value = t;\n  U.camXZ.value.set(camera.position.x, camera.position.z);\n  manageCells();")
i0 = s.index("  const loading = readyAt")
i1 = s.index("  requestAnimationFrame(frame);\n}")
s = s[:i0] + """  let ready = 0, baking = 0;
  for (const c of cells.values()) c.state === 'ready' ? ready++ : baking++;
  if (!firstFull && skyCount && !baking && ready) { firstFull = performance.now(); document.title = 'READY ' + ((firstFull - tStart) / 1000).toFixed(1) + 's'; }
  const [ccx, ccz] = camCell();
  hud.textContent = `${fpsS.toFixed(0)} fps   ${(count / 1e6).toFixed(2)}M splats   ${ready} squares${baking ? '  baking ' + baking : ''}\\nseed ${seed}   square ${ccx},${ccz}   art pixel ${artPx}px   dab ${fat.toFixed(1)}`;
""" + s[i1:]
io.open(p, "w", encoding="utf-8").write(s)
print("left:", [w for w in ("readyAt", "chunksIn", "islandsTotal", "builders") if w in s], "manageCells calls:", s.count("manageCells();"))
