import io
p = r"C:\Users\User\Documents\_ink\explorer\forest\main.js"
s = io.open(p, encoding="utf-8").read()
def rep(a, b):
    global s
    assert a in s, a[:90]; s = s.replace(a, b, 1)

# state: zoom is a magnification on a spring in log space (even steps, a touch of overshoot, so it lags and settles like a lens)
rep("fov: 62, vYaw: 0, vPitch: 0 };", "fov: 62, vYaw: 0, vPitch: 0, base: 62, zoomT: 0, zoom: 0, zoomV: 0, aim: 0 };")

# input: wheel steps the zoom, right button holds a quick aim, middle button snaps back
rep("""addEventListener('mousemove', e => {
  if (document.pointerLockElement !== canvas) return;
  yaw -= e.movementX * 0.0022; pitch = Math.max(-1.5, Math.min(1.5, pitch - e.movementY * 0.0022));
});""", """const ZMAX = Math.log(8);
addEventListener('mousemove', e => {
  if (document.pointerLockElement !== canvas) return;
  const sens = 0.0022 / Math.exp(PL.zoom);   // zoomed in, the mouse slows with it so aiming stays steady
  yaw -= e.movementX * sens; pitch = Math.max(-1.5, Math.min(1.5, pitch - e.movementY * sens));
});
addEventListener('wheel', e => {
  if (document.pointerLockElement !== canvas) return;
  e.preventDefault();
  const notches = Math.max(-3, Math.min(3, e.deltaY / (e.deltaMode === 1 ? 3 : 100)));
  PL.zoomT = Math.max(0, Math.min(ZMAX, PL.zoomT - notches * Math.log(1.3)));
  zoomTag();
}, { passive: false });
addEventListener('mousedown', e => {
  if (document.pointerLockElement !== canvas) return;
  if (e.button === 2) { PL.aim = 1; zoomTag(); }
  if (e.button === 1) { e.preventDefault(); PL.zoomT = 0; zoomTag(); }
});
addEventListener('mouseup', e => { if (e.button === 2) { PL.aim = 0; zoomTag(); } });
addEventListener('contextmenu', e => e.preventDefault());
// a small readout that shows while zooming and fades out
const zEl = document.createElement('div');
zEl.style.cssText = 'position:fixed;left:50%;top:58%;transform:translateX(-50%);font:600 12px ui-monospace,monospace;color:#fff;opacity:0;transition:opacity .4s;pointer-events:none;text-shadow:0 1px 2px #000;letter-spacing:.08em';
document.body.appendChild(zEl);
let zT = 0;
function zoomTag() { zEl.style.opacity = 1; clearTimeout(zT); zT = setTimeout(() => zEl.style.opacity = 0, 900); }""")

# view: the spring, the lens, and steadier aim when zoomed
rep("    const k = 1 - Math.exp(-dt * LOOK_EASE);",
    """    // zoom: the target eases in behind the wheel; a slightly underdamped spring gives the lens its lag and settle
    const zGoal = Math.max(PL.zoomT, PL.aim ? Math.log(2.5) : 0) * (fast && !fly && Math.hypot(PL.vx, PL.vz) > 6 ? 0.4 : 1);
    { const w = 13, zeta = 0.72; PL.zoomV += ((zGoal - PL.zoom) * w * w - 2 * zeta * w * PL.zoomV) * dt; PL.zoom += PL.zoomV * dt; if (PL.zoom < 0 && zGoal === 0) { PL.zoom = Math.max(PL.zoom, -0.04); } }
    const mag = Math.exp(PL.zoom);
    zEl.textContent = mag.toFixed(1) + '\\u00d7';
    const k = 1 - Math.exp(-dt * LOOK_EASE / (1 + (mag - 1) * 0.12));""")
rep("    if (Math.abs(wantFov - PL.fov) > 0.01) setFov(PL.fov + (wantFov - PL.fov) * Math.min(1, dt * 6));",
    """    PL.base += (wantFov - PL.base) * Math.min(1, dt * 6);
    const lensFov = 2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(PL.base) / 2) / mag) * 180 / Math.PI;
    if (Math.abs(lensFov - PL.fov) > 0.002) setFov(lensFov);
    const steady = 1 / mag;   // the head's wobble is magnified by the lens; tone it down to match""")
rep("camera.rotation.set(Math.max(-1.55, Math.min(1.55, PL.vPitch + PL.land * 0.35 + sh * 0.045 * n(27, 7))), PL.vYaw + sh * 0.04 * n(21, 2), PL.roll + sh * 0.06 * n(17, 9));",
    "camera.rotation.set(Math.max(-1.55, Math.min(1.55, PL.vPitch + (PL.land * 0.35 + sh * 0.045 * n(27, 7)) * steady)), PL.vYaw + sh * 0.04 * n(21, 2) * steady, PL.roll * (0.4 + 0.6 * steady) + sh * 0.06 * n(17, 9));")
rep("    camera.position.y += bobY + PL.land", "    camera.position.y += bobY * (0.3 + 0.7 * steady) + PL.land")
io.open(p, "w", encoding="utf-8").write(s)
print("ok")
