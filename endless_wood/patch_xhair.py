import io
p = r"C:\Users\User\Documents\_ink\explorer\forest\main.js"
s = io.open(p, encoding="utf-8").read()
def rep(a, b):
    global s
    assert a in s, a[:90]; s = s.replace(a, b, 1)

# crosshair: four ticks and a dot, inverted against whatever is behind; it opens up when you move or jump and tightens when you aim
rep("function zoomTag() {", """const xh = document.createElement('div');
xh.style.cssText = 'position:fixed;left:50%;top:50%;width:0;height:0;pointer-events:none;mix-blend-mode:difference;opacity:0;transition:opacity .25s';
const XT = [[0, -1], [0, 1], [-1, 0], [1, 0]].map(([x, y]) => {
  const d = document.createElement('div');
  d.style.cssText = `position:absolute;background:#fff;width:${x ? 6 : 2}px;height:${x ? 2 : 6}px;left:${x ? -3 : -1}px;top:${x ? -1 : -3}px`;
  xh.appendChild(d); return [d, x, y];
});
{ const dot = document.createElement('div'); dot.style.cssText = 'position:absolute;background:#fff;width:2px;height:2px;left:-1px;top:-1px'; xh.appendChild(dot); }
document.body.appendChild(xh);
let xhGap = -1, xhOn = !Q.has('noxhair');
document.addEventListener('pointerlockchange', () => { xh.style.opacity = xhOn && document.pointerLockElement === canvas ? 0.9 : 0; });
addEventListener('keydown', e => { if (e.code === 'KeyX') { xhOn = !xhOn; xh.style.opacity = xhOn && document.pointerLockElement === canvas ? 0.9 : 0; } });
function crosshair(spread) {
  const g = Math.round(spread * 2) / 2;
  if (g === xhGap) return;   // (only touch the page when it actually changes)
  xhGap = g;
  for (const [d, x, y] of XT) d.style.transform = `translate(${x * (g + 3)}px,${y * (g + 3)}px)`;
}
function zoomTag() {""")

rep("    const steady = 1 / mag;", """    const steady = 1 / mag;
    PL.spread += ((3 + (onFoot ? hs * 0.9 : 0) + (!grounded && !fly && !climbing ? 9 : 0) + (fly ? Math.hypot(PL.vx, PL.vz, PL.fy) * 0.15 : 0) + PL.crouch * -1.5 + sh * 14 + Math.max(0, -PL.land) * 40) / (1 + (mag - 1) * 0.6) - PL.spread) * Math.min(1, dt * 14);
    crosshair(PL.spread);""")
rep("zoomT: 0, zoom: 0, zoomV: 0, aim: 0 };", "zoomT: 0, zoom: 0, zoomV: 0, aim: 0, spread: 3 };")
io.open(p, "w", encoding="utf-8").write(s)
print("ok")
