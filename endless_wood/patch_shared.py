import io
p = r"C:\Users\User\Documents\_ink\explorer\forest\main.js"
s = io.open(p, encoding="utf-8").read()

def rep(a, b, cnt=1):
    global s
    assert a in s, a[:90]
    s = s.replace(a, b, cnt)

# one material for every solid draw: each draw sets its own few numbers just before it is drawn
rep("""  const mat = new THREE.RawShaderMaterial({
    glslVersion: THREE.GLSL3, uniforms: Object.assign({}, U, { base: { value: at }, stride: { value: stride }, grow: { value: grow }, origin: { value: new THREE.Vector3(origin[0], origin[1], origin[2]) }, isSky: { value: sky ? 1 : 0 } }), vertexShader: solidVS, fragmentShader: POINTS ? FS_SOLID_PT : FS_SOLID,
    depthTest: true, depthWrite: true, blending: THREE.NoBlending
  });
  const m = POINTS ? new THREE.Points(geo, mat) : new THREE.Mesh(geo, mat);""",
"""  const m = POINTS ? new THREE.Points(geo, SOLID_MAT) : new THREE.Mesh(geo, SOLID_MAT);
  m.userData.d = { base: at, stride, grow, ox: origin[0], oy: origin[1], oz: origin[2], sky: sky ? 1 : 0 };
  m.onBeforeRender = perDraw;
  m.matrixAutoUpdate = false;   // (nothing here moves: three need not recompute it every frame)""")
rep("function solidDraw(at, n, data, stride = 1, grow = 1, origin = [0, 0, 0], sky = false) {",
"""const SOLID_MAT = new THREE.RawShaderMaterial({
  glslVersion: THREE.GLSL3, uniforms: Object.assign({}, U, { base: { value: 0 }, stride: { value: 1 }, grow: { value: 1 }, origin: { value: new THREE.Vector3() }, isSky: { value: 0 } }),
  vertexShader: solidVS, fragmentShader: POINTS ? FS_SOLID_PT : FS_SOLID, depthTest: true, depthWrite: true, blending: THREE.NoBlending
});
function perDraw(r, sc, cam, geo, mat) {
  const d = this.userData.d, u = mat.uniforms;
  u.base.value = d.base; u.stride.value = d.stride; u.grow.value = d.grow; u.origin.value.set(d.ox, d.oy, d.oz); u.isSky.value = d.sky;
  mat.uniformsNeedUpdate = true;
}
function solidDraw(at, n, data, stride = 1, grow = 1, origin = [0, 0, 0], sky = false) {""")
rep("  m.geometry.dispose();\n  m.material.dispose();\n}", "  m.geometry.dispose();\n}")
# workers: never more than the machine has room for, and the islands share the budget
rep("    const n = Math.max(2, Math.min(8, (navigator.hardwareConcurrency || 4) - 2));\n    for (let k = 0; k < n; k++) { const w = new Worker('builder.js');",
    "    const n = Math.max(2, Math.min(6, (navigator.hardwareConcurrency || 4) - 3));\n    for (let k = 0; k < n; k++) { const w = new Worker('builder.js');")
rep("    const n = Math.max(1, Math.min(3, Math.floor((navigator.hardwareConcurrency || 4) / 4)));", "    const n = (navigator.hardwareConcurrency || 4) >= 12 ? 2 : 1;")
io.open(p, "w", encoding="utf-8").write(s)
print("ok")
