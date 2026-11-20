import io
p = r"C:\Users\User\Documents\_ink\explorer\forest\main.js"
s = io.open(p, encoding="utf-8").read()

def rep(a, b, cnt=1):
    global s
    assert a in s, a[:90]
    s = s.replace(a, b, cnt)

# three.js must only allocate the splat texture, not upload its (absent) contents
rep("renderer.initTexture(dataTex);", "dataTex.source.dataReady = false;\nrenderer.initTexture(dataTex);")

# the vertex shader takes a mode: quad corners (instanced) or one point sprite per splat
rep("const VS = solid => /* glsl */ `", "const POINTS = Q.get('points') !== '0';\nconst MAXPT = gl.getParameter(gl.ALIASED_POINT_SIZE_RANGE)[1];\nconst VS = (solid, pts) => /* glsl */ `")
rep("in vec2 corner; in float idx;", "${pts ? 'in float idx;' : 'in vec2 corner; in float idx;'}")
rep("out vec2 vd; out vec3 vk; out vec4 vcol;", "${pts ? 'out vec3 vk; out vec4 vcol; out float vsz;' : 'out vec2 vd; out vec3 vk; out vec4 vcol;'}")
rep("""  vd = corner * e;
  float wq = -c.z, zc = Pm[2][2] * c.z + Pm[3][2];
  gl_Position = vec4((ndc + vd * 2.0 / vec2(Wpx, Hpx)) * wq, zc, wq);""",
"""  float wq = -c.z, zc = Pm[2][2] * c.z + Pm[3][2];
  ${pts ? `float sz = 2.0 * max(e.x, e.y);
  if (sz > ${'${MAXPT.toFixed(1)}'}) { cull(); return; }   // (too big for a point sprite: drawn as a quad instead, see the big list)
  vsz = sz; gl_PointSize = sz;
  gl_Position = vec4(ndc * wq, zc, wq);` : `vd = corner * e;
  gl_Position = vec4((ndc + vd * 2.0 / vec2(Wpx, Hpx)) * wq, zc, wq);`}""")
rep("""const FS_SOFT = /* glsl */ `""", """const FS_SOLID_PT = /* glsl */ `
precision highp float;
in vec3 vk; in vec4 vcol; in float vsz; out vec4 o;
void main() {
  vec2 vd = (gl_PointCoord - 0.5) * vec2(vsz, -vsz);
  float pw = -0.5 * (vk.x * vd.x * vd.x + vk.z * vd.y * vd.y) - vk.y * vd.x * vd.y;
  if (pw > 0.0 || pw < -4.5) discard;
  if (smoothstep(0.38, 0.62, vcol.a * exp(pw)) < 0.5) discard;
  o = vec4(vcol.rgb, 1.0);
}`;
const FS_SOFT = /* glsl */ `""")
rep("vertexShader: VS(solid), fragmentShader:", "vertexShader: VS(solid, false), fragmentShader:")
rep("const solidVS = VS(true);", "const solidVS = VS(true, POINTS);\nconst ptIota = new THREE.BufferAttribute(Float32Array.from({ length: 600000 }, (_, i) => i), 1);")
rep("""  const geo = new THREE.InstancedBufferGeometry();
  geo.setAttribute('corner', cornerAttr);
  geo.setIndex(quadIndex);
  geo.setAttribute('idx', iota);
  geo.instanceCount = n;
  const mat = new THREE.RawShaderMaterial({
    glslVersion: THREE.GLSL3, uniforms: Object.assign({}, U, { base: { value: at } }), vertexShader: solidVS, fragmentShader: FS_SOLID,
    depthTest: true, depthWrite: true, blending: THREE.NoBlending
  });
  const m = new THREE.Mesh(geo, mat);""",
"""  let geo;
  if (POINTS) {
    geo = new THREE.BufferGeometry();
    geo.setAttribute('idx', ptIota);
    geo.setDrawRange(0, n);
    geo.instanceCount = n;   // (kept for the hud's count)
  } else {
    geo = new THREE.InstancedBufferGeometry();
    geo.setAttribute('corner', cornerAttr);
    geo.setIndex(quadIndex);
    geo.setAttribute('idx', iota);
    geo.instanceCount = n;
  }
  const mat = new THREE.RawShaderMaterial({
    glslVersion: THREE.GLSL3, uniforms: Object.assign({}, U, { base: { value: at } }), vertexShader: solidVS, fragmentShader: POINTS ? FS_SOLID_PT : FS_SOLID,
    depthTest: true, depthWrite: true, blending: THREE.NoBlending
  });
  const m = POINTS ? new THREE.Points(geo, mat) : new THREE.Mesh(geo, mat);""")
io.open(p, "w", encoding="utf-8").write(s)
print("ok")
