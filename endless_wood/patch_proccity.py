import io, shutil
F = "C:/Users/User/Documents/_ink/explorer/forest/"
shutil.copy(F + "terrain.js", F + "_old/terrain.pre_proccity.js")
shutil.copy(F + "main.js", F + "_old/main.pre_proccity.js")
p = F + "terrain.js"; s = io.open(p, encoding="utf-8").read()
a = s.index("/* A city's monoliths, as boxes"); b = s.index("// is (x, z) inside a monolith")
s = s[:a] + io.open("C:/Users/User/Documents/_ink/proccity_city.js", encoding="utf-8").read() + s[b:]
io.open(p, "w", encoding="utf-8", newline="\n").write(s)

p = F + "main.js"; s = io.open(p, encoding="utf-8").read()
def rep(a, b):
    global s
    assert s.count(a) == 1, a
    s = s.replace(a, b)
rep("  bool top = t4.w > 0.5;", "  bool top = t4.w > 0.5 && t4.w < 1.5, bot = t4.w > 1.5;   // (a roof, or the underside of a bridge)")
rep("float along = t1.w + du, y = top ? H : t2.w + dv;", "float along = t1.w + du, y = top ? H : bot ? 0.0 : t2.w + dv;")
rep("plain = style >= 7.5;", "plain = mod(style, 16.0) >= 7.5;")
rep("    for (let fi = 0; fi < 5; fi++) {", "    for (let fi = 0, nf = style >= 16 ? 6 : 5; fi < nf; fi++) {")
rep("""  (hx, H, hz) => [[-hx, H, -hz], [1, 0, 0], 2 * hx, [0, 0, 1], 2 * hz, [0, 1, 0], 1]
];""", """  (hx, H, hz) => [[-hx, H, -hz], [1, 0, 0], 2 * hx, [0, 0, 1], 2 * hz, [0, 1, 0], 1],
  (hx, H, hz) => [[-hx, 0, hz], [1, 0, 0], 2 * hx, [0, 0, -1], 2 * hz, [0, -1, 0], 2]   // (underneath: only for a box held up off the ground)
];""")
rep("""  return BIOMES[i].name + (o[1]""", """  let nm = BIOMES[i].name;
  if (BIOMES[i].id === 'city') { const cn = globalThis.cityNear(seed, camera.position.x, camera.position.z); if (cn) { const g = globalThis.cityGenome(seed, cn); nm += ' [' + g.kind + ', ' + g.sky + ' skyline, ' + g.core + ']'; } }
  return nm + (o[1]""")
io.open(p, "w", encoding="utf-8", newline="\n").write(s)
print("ok")
