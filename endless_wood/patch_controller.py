import io
p = r"C:\Users\User\Documents\_ink\explorer\forest\main.js"
s = io.open(p, encoding="utf-8").read()

def rep(a, b, cnt=1):
    global s
    assert a in s, a[:90]
    s = s.replace(a, b, cnt)

# ---- movement: replace the old block with the controller
a = s.index("  camera.rotation.set(pitch, yaw, 0);\n  let mf = driven")
b = s.index("  if (Q.has('trace') && window.__looked)")
s = s[:a] + io.open(r"C:\Users\User\Documents\_ink\controller.js", encoding="utf-8").read() + s[b:]

# ---- the visual camera, applied right before the frame's matrices are taken, and the body put back after drawing
rep("  if (Q.has('trace') && window.__looked) (window.__trace = window.__trace || []).push(+camera.position.y.toFixed(3));\n  camera.updateMatrixWorld();",
    "  if (Q.has('trace') && window.__looked) (window.__trace = window.__trace || []).push(+camera.position.y.toFixed(3));\n" +
    io.open(r"C:\Users\User\Documents\_ink\camfx.js", encoding="utf-8").read() + "  camera.updateMatrixWorld();")
rep("  renderer.render(blitScene, postCam);\n", "  renderer.render(blitScene, postCam);\n  camera.position.copy(bodyPos);   // (back to where the body really is)\n")
rep("  P.pitch.value = pitch;", "  P.pitch.value = camera.rotation.x;")

# ---- state, and a field of view that can change
rep("const EYE = 1.65;", """const EYE = 1.65, LOOK_EASE = +(Q.get('ease') || 24);   // higher is snappier; ~24 is a slight weight on the mouse
const PL = { vx: 0, vz: 0, fy: 0, climbV: 0, coyote: 0, jumpBuf: 0, fallV: 0, land: 0, landV: 0, trauma: 0, bob: 0, bobA: 0, roll: 0, crouch: 0, fov: 62, vYaw: 0, vPitch: 0 };
function setFov(f) {
  PL.fov = f;
  camera.fov = f; camera.updateProjectionMatrix();
  const th = Math.tan(THREE.MathUtils.degToRad(f) / 2);
  U.focal.value = U.Hpx.value / 2 / th; U.tp.value = 1 / th; P.tanHalf.value = th;
  U.Pm.value.copy(camera.projectionMatrix);
}""")
rep("let yaw = +(Q.get('yaw') || 0.9), pitch = Q.has('pitch') ? +Q.get('pitch') : -0.05, fly = Q.has('fly'), vy = 0, grounded = false;",
    "let yaw = +(Q.get('yaw') || 0.9), pitch = Q.has('pitch') ? +Q.get('pitch') : -0.05, fly = Q.has('fly'), vy = 0, grounded = false;\nlet _snapView = true;")
# the view starts where the aim is (and jumps there when the debug view teleports)
rep("  const bodyPos = camera.position.clone();", "  if (_snapView || window.__looked === 1) { PL.vYaw = yaw; PL.vPitch = pitch; _snapView = false; if (window.__looked === 1) window.__looked = 2; }\n  const bodyPos = camera.position.clone();")
# resize keeps whatever field of view is current
rep("  const th = Math.tan(THREE.MathUtils.degToRad(FOVY) / 2);\n  U.Wpx.value = W;", "  const th = Math.tan(THREE.MathUtils.degToRad(typeof PL !== 'undefined' ? PL.fov : FOVY) / 2);\n  U.Wpx.value = W;")
rep("  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();\n  U.Pm.value.copy(camera.projectionMatrix);",
    "  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();\n  U.Pm.value.copy(camera.projectionMatrix);\n  if (typeof P !== 'undefined') P.tanHalf.value = th;")
# keys: jump is buffered; F resets momentum
rep("  if (e.code === 'Space' && !fly && grounded) { vy = 6.2; grounded = false; }", "  if (e.code === 'Space' && !fly && !e.repeat) PL.jumpBuf = 0.15;")
rep("  if (e.code === 'KeyF') { fly = !fly; vy = 0; climbing = null; }", "  if (e.code === 'KeyF') { fly = !fly; vy = 0; climbing = null; PL.fy = 0; }")
io.open(p, "w", encoding="utf-8").write(s)
print("ok")
