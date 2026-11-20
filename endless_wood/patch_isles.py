import io
p = r"C:\Users\User\Documents\_ink\explorer\forest\main.js"
s = io.open(p, encoding="utf-8").read()

def rep(a, b, cnt=1):
    global s
    assert a in s, a[:80]
    s = s.replace(a, b, cnt)

# capacity and the bigger palette
rep("CAP = 2400000", "CAP = 3200000")
rep("pal: { value: Array.from({ length: 48 }, () => new THREE.Vector3()) }", "pal: { value: Array.from({ length: 96 }, () => new THREE.Vector3()) }")
rep("uniform vec3 pal[48];", "uniform vec3 pal[96];")
rep("for (int k = 0; k < 48; k++) {", "for (int k = 0; k < 96; k++) {")
# haze thins looking upward: the islands overhead stay clear while the wood's horizon is swallowed
rep("fat: { value: fat }, skyCount: { value: 0 }, camXZ: { value: new THREE.Vector2() }",
    "fat: { value: fat }, skyCount: { value: 0 }, camXZ: { value: new THREE.Vector2() }, camY: { value: 0 }")
rep("fogMax, fat, skyCount; uniform vec2 camXZ; uniform vec3 fogColor;", "fogMax, fat, skyCount, camY; uniform vec2 camXZ; uniform vec3 fogColor;")
rep("  if (mod(floor(flags / 2.0), 2.0) < 0.5) col = mix(col, fogColor, smoothstep(fogNear, fogFar, -c.z) * fogMax);",
    "  float fd = -c.z * (1.0 - 0.8 * clamp((p.y - camY) / max(-c.z, 1.0), 0.0, 1.0));\n"
    "  if (mod(floor(flags / 2.0), 2.0) < 0.5) col = mix(col, fogColor, smoothstep(fogNear, fogFar, fd) * fogMax);")
rep("  U.camXZ.value.set(camera.position.x, camera.position.z);", "  U.camXZ.value.set(camera.position.x, camera.position.z);\n  U.camY.value = camera.position.y;\n  manageIsles();")
# islands join the solid list
rep("  for (const c of cells.values()) if (c.block) add(c.block);", "  for (const c of cells.values()) if (c.block) add(c.block);\n  for (const c of isles.values()) if (c.block) add(c.block);")
# start them with the wood
rep("  idle = [];\n  pool[0].postMessage({ job: 'sky', seed });", "  startIsles();\n  idle = [];\n  pool[0].postMessage({ job: 'sky', seed });")
# insert the islands section before the walking section
sec = io.open(r"C:\Users\User\Documents\_ink\isles_section.js", encoding="utf-8").read()
rep("// ------------------------------------------------------------------ walking (and flying)", sec + "\n// ------------------------------------------------------------------ walking (and flying)")
# the wood's own palette entries must not be reset to 48 after the islands' arrive
rep("    P.palN.value = m.pal.length;\n    m.pal.forEach((h, i) => P.pal.value[i].copy(hexv(h)));",
    "    P.palN.value = Math.max(P.palN.value, m.pal.length);\n    m.pal.forEach((h, i) => P.pal.value[i].copy(hexv(h)));")
# hud shows the islands
rep("${baking ? '   growing ' + baking : ''}", "${baking ? '   growing ' + baking : ''}   isles ${[...isles.values()].filter(c => c.block).length}/9")
io.open(p, "w", encoding="utf-8").write(s)
print("ok")
