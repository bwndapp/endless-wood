import io
D = "C:\\Users\\User\\Documents\\_ink\\explorer\\forest\\"
p = D + "main.js"
s = io.open(p, encoding="utf-8").read()

def rep(a, b, cnt=1):
    global s
    assert a in s, a[:90]
    s = s.replace(a, b, cnt)

# islands bring what can be walked on and climbed
rep("      c.data = m.pack;\n      c.state = 'ready';\n      showIsle(c);", "      c.data = m.pack;\n      c.walk = m.walk;\n      c.state = 'ready';\n      showIsle(c);")

# ground under the feet: the wood, island tops, plank bridges (whichever is highest but still below the feet)
rep("// ------------------------------------------------------------------ walking (and flying)", """// ------------------------------------------------------------------ walking (and flying)
function nearIsles(x, z, fn) {
  const icx = Math.floor(x / ISLE_CELL), icz = Math.floor(z / ISLE_CELL);
  for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) { const c = isles.get(keyOf(icx + dx, icz + dz)); if (c && c.walk && c.block && c.block.ready) fn(c.walk); }
}
function floorAt(x, z, feet) {
  let h = groundH(seed, x, z);
  nearIsles(x, z, w => {
    for (const [ix, iz, r, top] of w.islands) if (top <= feet + 0.7 && top > h && (x - ix) * (x - ix) + (z - iz) * (z - iz) < r * r) h = top;
    for (const [ax, ay, az, bx, by, bz] of w.bridges) {
      const ux = bx - ax, uz = bz - az, L2 = ux * ux + uz * uz;
      if (L2 < 1e-6) continue;
      const t = Math.max(0, Math.min(1, ((x - ax) * ux + (z - az) * uz) / L2));
      if (Math.hypot(x - (ax + ux * t), z - (az + uz * t)) > 0.68) continue;
      const L = Math.hypot(ux, by - ay, uz), sag = Math.min(2.2, L * 0.06), y = ay + (by - ay) * t - sag * 4 * t * (1 - t) + 0.06;
      if (y <= feet + 0.7 && y > h) h = y;
    }
  });
  return h;
}
let climbing = null;   // the vine or ladder being climbed: [x, z, bottom, top]
function grabNear(feet) {
  let got = null;
  nearIsles(camera.position.x, camera.position.z, w => {
    for (const c of w.climbs) if (Math.hypot(camera.position.x - c[0], camera.position.z - c[1]) < 0.95 && feet > c[2] - 0.4 && feet < c[3] - 0.3) got = c;
  });
  return got;
}
""")
rep("""  } else {
    const sp = (fast ? 8.5 : 4.2) * dt, fx = -Math.sin(yaw), fz = -Math.cos(yaw);
    camera.position.x += (fx * mf + Math.cos(yaw) * mr) * sp;
    camera.position.z += (fz * mf - Math.sin(yaw) * mr) * sp;
    bumpTrees();
    if (!driven) vy -= 18 * dt;
    camera.position.y += vy * dt;
    const floor = groundH(seed, camera.position.x, camera.position.z) + EYE;
    if (camera.position.y <= floor) { camera.position.y = floor; vy = 0; grounded = true; }
  }""", """  } else if (climbing) {
    // on a vine or ladder: up and down, held close to it
    const c = climbing, up = (keys.KeyW || keys.Space ? 1 : 0) - (keys.KeyS ? 1 : 0);
    let ox = camera.position.x - c[0], oz = camera.position.z - c[1];
    const ol = Math.hypot(ox, oz) || 1;
    camera.position.x = c[0] + (ox / ol) * 0.5; camera.position.z = c[1] + (oz / ol) * 0.5;
    camera.position.y += up * (fast ? 5 : 2.8) * dt;
    const feet = camera.position.y - EYE;
    if (feet >= c[3] - 0.25) {
      // over the top: step onto whatever is there, inward from the edge
      let best = null, bd = 1e9;
      nearIsles(c[0], c[1], w => { for (const i of w.islands) { const d = Math.hypot(i[0] - c[0], i[1] - c[1]) - i[2]; if (d < bd) { bd = d; best = i; } } });
      if (best) { const dx = best[0] - c[0], dz = best[1] - c[1], d = Math.hypot(dx, dz) || 1; camera.position.x = c[0] + (dx / d) * 1.8; camera.position.z = c[1] + (dz / d) * 1.8; }
      camera.position.y = c[3] + EYE + 0.1; vy = 0; climbing = null;
    } else if (feet <= c[2] + 0.05 && up < 0) { climbing = null; vy = 0; }
  } else {
    const sp = (fast ? 8.5 : 4.2) * dt, fx = -Math.sin(yaw), fz = -Math.cos(yaw);
    camera.position.x += (fx * mf + Math.cos(yaw) * mr) * sp;
    camera.position.z += (fz * mf - Math.sin(yaw) * mr) * sp;
    const feet0 = camera.position.y - EYE;
    if (feet0 < groundH(seed, camera.position.x, camera.position.z) + 3) bumpTrees();   // (trunks are on the forest floor, not up on an island)
    if (!driven) vy -= 18 * dt;
    camera.position.y += vy * dt;
    const floor = floorAt(camera.position.x, camera.position.z, feet0) + EYE;
    if (camera.position.y <= floor) { camera.position.y = floor; vy = 0; grounded = true; } else grounded = camera.position.y - floor < 0.05;
    if (!driven && mf > 0) { const g = grabNear(camera.position.y - EYE); if (g) { climbing = g; vy = 0; } }
  }""")
rep("  if (e.code === 'KeyF') { fly = !fly; vy = 0; }", "  if (e.code === 'KeyF') { fly = !fly; vy = 0; climbing = null; }")
rep("${fly ? 'flying' : 'walking'}", "${fly ? 'flying' : climbing ? 'climbing' : 'walking'}")
rep("WASD walk &middot;", "WASD walk &middot;") if False else None
# debug: stand at the foot of the nearest vine, facing it
rep("    const a = animals.find(x => x.kind === Q.get('look'));", """    if (Q.get('look') === 'vine') {
      let v = null; for (const c of isles.values()) if (c.walk && c.block && c.block.ready) for (const q of c.walk.climbs) if (q[3] - q[2] > 20 && !v) v = q;
      if (v) { window.__looked = 1; camera.position.set(v[0] + 1.6, v[2] + EYE, v[1] + 1.2); yaw = Math.atan2(1.6, 1.2); pitch = 0.35; }
    }
    const a = Q.get('look') === 'vine' ? null : animals.find(x => x.kind === Q.get('look'));""")
io.open(p, "w", encoding="utf-8").write(s)

w = io.open(D + "world.js", encoding="utf-8").read()
for a, b in [("const ORANGE = { r: [9, 11, 36, 36] }", "const ORANGE = { r: [9, 11, 35, 35] }"), ("{ r: [0, 9, 36] }", "{ r: [0, 9, 35] }")]:
    assert a in w; w = w.replace(a, b)
io.open(D + "world.js", "w", encoding="utf-8").write(w)
h = io.open(D + "index.html", encoding="utf-8").read()
h = h.replace("Space jump &middot;", "Space jump &middot; walk into a vine to climb (W/S) &middot;")
io.open(D + "index.html", "w", encoding="utf-8").write(h)
print("ok")
