import io
p = r"C:\Users\User\Documents\_ink\explorer\forest\main.js"
s = io.open(p, encoding="utf-8").read()

def rep(a, b, cnt=1):
    global s
    assert a in s, a[:90]
    s = s.replace(a, b, cnt)

# shader: solid instances index from a per-draw base
rep("uniform float focal, Wpx, Hpx, tp, asp, time, nearZ, fogNear, fogFar, fogMax, fat, skyCount, camY;",
    "uniform float focal, Wpx, Hpx, tp, asp, time, nearZ, fogNear, fogFar, fogMax, fat, skyCount, camY, base;")
rep("  int i = int(idx + 0.5);", "  int i = int(idx + 0.5) + int(base + 0.5);")
rep("fat: { value: fat }, skyCount: { value: 0 },", "fat: { value: fat }, skyCount: { value: 0 }, base: { value: 0 },")

# solid draws: one mesh per placed block, all sharing a counting index (0, 1, 2, ...) and the shader program
rep("const SOLID = splatMesh(true), SOFT = splatMesh(false);\nSOFT.mesh.renderOrder = 1;\nconst splatScene = new THREE.Scene();\nsplatScene.add(SOLID.mesh, SOFT.mesh);",
"""const SOFT = splatMesh(false);
SOFT.mesh.renderOrder = 1;
const splatScene = new THREE.Scene();
splatScene.add(SOFT.mesh);
const SOLID = { geo: { instanceCount: 0 } };   // (for the hud: how many solids are being drawn)
const IOTA_N = 600000, iota = new THREE.InstancedBufferAttribute(Float32Array.from({ length: IOTA_N }, (_, i) => i), 1);
const cornerAttr = new THREE.Float32BufferAttribute([-1, -1, 1, -1, 1, 1, -1, 1], 2), quadIndex = new THREE.Uint16BufferAttribute([0, 1, 2, 0, 2, 3], 1);
const solidVS = VS(true);
function solidDraw(at, n, data) {
  const geo = new THREE.InstancedBufferGeometry();
  geo.setAttribute('corner', cornerAttr);
  geo.setIndex(quadIndex);
  geo.setAttribute('idx', iota);
  geo.instanceCount = n;
  const mat = new THREE.RawShaderMaterial({
    glslVersion: THREE.GLSL3, uniforms: Object.assign({}, U, { base: { value: at } }), vertexShader: solidVS, fragmentShader: FS_SOLID,
    depthTest: true, depthWrite: true, blending: THREE.NoBlending
  });
  const m = new THREE.Mesh(geo, mat);
  if (data) {   // a bounding sphere round its splats, padded for their size and their sway, so whole squares off screen are skipped
    let x0 = 1e9, y0 = 1e9, z0 = 1e9, x1 = -1e9, y1 = -1e9, z1 = -1e9;
    for (let i = 0; i < n; i += 7) { const o = i * 16, x = data[o], y = data[o + 1], z = data[o + 2]; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; if (z < z0) z0 = z; if (z > z1) z1 = z; }
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2), Math.hypot(x1 - x0, y1 - y0, z1 - z0) / 2 + 4);
    m.frustumCulled = true;
  } else m.frustumCulled = false;
  splatScene.add(m);
  SOLID.geo.instanceCount += n;
  return m;
}
function dropDraw(m) {
  if (!m) return;
  splatScene.remove(m);
  SOLID.geo.instanceCount -= m.geometry.instanceCount;
  m.geometry.dispose();
  m.material.dispose();
}""")

# place/unplace make and drop the block's solid draw (chunked, as the counting index has a length)
rep("""  count += n; solidDirty = true;
  return { at, n, nSolid };
}""", """  count += n;
  const draws = [];
  for (let k = 0; k < nSolid; k += IOTA_N) draws.push(solidDraw(at + k, Math.min(IOTA_N, nSolid - k), noCull ? null : data.subarray(k * 16)));
  return { at, n, nSolid, draws };
}""")
rep("""  release(b.at, b.n);
  count -= b.n; solidDirty = true;
}""", """  release(b.at, b.n);
  count -= b.n;
  for (const m of b.draws) dropDraw(m);
}""")
# no more list to rebuild
rep("  if (solidDirty) rebuildSolids();\n", "")
rep("place = timed(place); unplace = timed(unplace); thin = timed(thin); rebuildSolids = timed(rebuildSolids);",
    "place = timed(place); unplace = timed(unplace); thin = timed(thin);")
rep("let place = function place(data, n, nSolid) {", "let place = function place(data, n, nSolid, noCull) {")
rep("    skyBlock = place(m.data, m.count, m.nSolid);", "    skyBlock = place(m.data, m.count, m.nSolid, true);")
io.open(p, "w", encoding="utf-8").write(s)
print("ok")
