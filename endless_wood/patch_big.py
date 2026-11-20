import io
p = r"C:\Users\User\Documents\_ink\explorer\forest\main.js"
s = io.open(p, encoding="utf-8").read()

def rep(a, b, cnt=1):
    global s
    assert a in s, a[:90]
    s = s.replace(a, b, cnt)

# a third shader mode, 'big': quads, but only for splats too large for a point sprite (and those are always close)
rep("const VS = (solid, pts) => /* glsl */ `", "const VS = (solid, pts, big) => /* glsl */ `")
rep("  vec4 c = V * vec4(p, 1.0);\n  if (c.z > -nearZ || al <= 0.0) { cull(); return; }",
    "  vec4 c = V * vec4(p, 1.0);\n  if (c.z > -nearZ || al <= 0.0) { cull(); return; }\n  ${big ? 'if (-c.z > 3.5) { cull(); return; }' : ''}")
rep("""  ${pts ? `float sz = 2.0 * max(e.x, e.y);""", """  ${big ? `if (2.0 * max(e.x, e.y) <= ${MAXPT.toFixed(1)}) { cull(); return; }` : ''}
  ${pts ? `float sz = 2.0 * max(e.x, e.y);""")
rep("const solidVS = VS(true, POINTS);", "const solidVS = VS(true, POINTS), bigVS = VS(true, false, true);")
# each pointed block also gets a quad pass for its oversized splats, switched on only when the eye is close to it
rep("  splatScene.add(m);\n  SOLID.geo.instanceCount += n;\n  return m;",
"""  splatScene.add(m);
  SOLID.geo.instanceCount += n;
  if (POINTS && data) {
    const g2 = new THREE.InstancedBufferGeometry();
    g2.setAttribute('corner', cornerAttr);
    g2.setIndex(quadIndex);
    g2.setAttribute('idx', iota);
    g2.instanceCount = n;
    const m2 = new THREE.Mesh(g2, new THREE.RawShaderMaterial({
      glslVersion: THREE.GLSL3, uniforms: mat.uniforms, vertexShader: bigVS, fragmentShader: FS_SOLID, depthTest: true, depthWrite: true, blending: THREE.NoBlending
    }));
    m2.frustumCulled = false;
    m2.visible = false;
    m.userData.big = m2;
    m.userData.sphere = geo.boundingSphere;
    splatScene.add(m2);
    bigDraws.add(m);
  }
  return m;""")
rep("function dropDraw(m) {\n  if (!m) return;", """function dropDraw(m) {
  if (!m) return;
  if (m.userData.big) { splatScene.remove(m.userData.big); m.userData.big.geometry.dispose(); m.userData.big.material.dispose(); bigDraws.delete(m); }""")
rep("function solidDraw(at, n, data) {", "const bigDraws = new Set();\nfunction nearBlocks() {   // switch on the close-up pass for blocks the eye is within reach of\n  for (const m of bigDraws) m.userData.big.visible = m.userData.sphere.distanceToPoint(camera.position) < 3.5;\n}\nfunction solidDraw(at, n, data) {")
rep("  placeSome(firstFull ? 3 : 40);", "  placeSome(firstFull ? 3 : 40);\n  nearBlocks();")
io.open(p, "w", encoding="utf-8").write(s)
print("ok")
