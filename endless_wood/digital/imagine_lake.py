# A world imagined straight into Gaussians: no mesh, no physics, no training. Every splat is placed and coloured by hand-written
# intent, and the light is painted (colours chosen as they look lit), as a painter would. Writes a 3DGS .ply.
# "Mountain lake at dusk": layered ranges fading into haze, a low sun and lit clouds, a still lake with painted reflections and a
# glittering sun path, a pine shore with rocks and grass, a small dock, low mist.
# Run: python imagine_lake.py out.ply
import sys, math
import numpy as np

OUT = sys.argv[1] if len(sys.argv) > 1 else 'lake.ply'
rng = np.random.default_rng(11)
P, S, Q, C, A = [], [], [], [], []   # positions (y up), scales (3 axes), rotations (w,x,y,z), colours (0..1, as seen), opacities

def quat_from_basis(a, b, c):
    """rotation whose columns are the unit vectors a, b, c (one per splat)"""
    M = np.stack([a, b, c], 2)
    w = np.sqrt(np.maximum(0, 1 + M[:, 0, 0] + M[:, 1, 1] + M[:, 2, 2])) / 2
    x = np.sqrt(np.maximum(0, 1 + M[:, 0, 0] - M[:, 1, 1] - M[:, 2, 2])) / 2 * np.sign(M[:, 2, 1] - M[:, 1, 2] + 1e-12)
    y = np.sqrt(np.maximum(0, 1 - M[:, 0, 0] + M[:, 1, 1] - M[:, 2, 2])) / 2 * np.sign(M[:, 0, 2] - M[:, 2, 0] + 1e-12)
    z = np.sqrt(np.maximum(0, 1 - M[:, 0, 0] - M[:, 1, 1] + M[:, 2, 2])) / 2 * np.sign(M[:, 1, 0] - M[:, 0, 1] + 1e-12)
    q = np.stack([w, x, y, z], 1); return q / np.linalg.norm(q, axis=1, keepdims=True)
def frame(n):
    """a frame whose third axis is n"""
    n = n / np.linalg.norm(n, axis=1, keepdims=True)
    up = np.where(np.abs(n[:, 1:2]) < 0.9, np.array([[0, 1.0, 0]]), np.array([[1.0, 0, 0]]))
    t = np.cross(up, n); t /= np.linalg.norm(t, axis=1, keepdims=True)
    return t, np.cross(n, t), n
import os
LAYER = ''
ONLY = set(filter(None, os.environ.get('ONLY', '').split(',')))
def put(p, s, n, c, a):
    if ONLY and LAYER not in ONLY: return
    """splats at p, sizes s: two across the splat (for one lying flat: toward -z/+z first, then across in x), then its thickness along n, facing n, colour c, opacity a"""
    k = len(p)
    s = np.broadcast_to(np.asarray(s, float), (k, 3)); c = np.broadcast_to(np.asarray(c, float), (k, 3)); a = np.broadcast_to(np.asarray(a, float), (k,))
    n = np.broadcast_to(np.asarray(n, float), (k, 3)).copy()
    P.append(np.asarray(p, float)); S.append(s.copy()); Q.append(quat_from_basis(*frame(n))); C.append(np.clip(c, 0, 1).copy()); A.append(a.copy())
def mix(a, b, t): t = np.asarray(t)[..., None]; return np.asarray(a) * (1 - t) + np.asarray(b) * t

# ------------------------------------------------------------------ the light I am painting with
SUN_AZ, SUN_EL = math.radians(14), math.radians(3.5)   # a little right of straight ahead (-z), just over the far ridge
sun = np.array([math.sin(SUN_AZ) * math.cos(SUN_EL), math.sin(SUN_EL), -math.cos(SUN_AZ) * math.cos(SUN_EL)])
ZEN, HOR, GLOW, SUNC = np.array([0.10, 0.12, 0.30]), np.array([0.98, 0.62, 0.42]), np.array([1.0, 0.80, 0.50]), np.array([1.0, 0.96, 0.82])
def sky_colour(d):
    el = np.clip(d[:, 1], 0, 1); toward = np.clip(d @ sun, 0, 1)
    c = mix(HOR, ZEN, np.clip(el * 2.6, 0, 1) ** 0.7)
    c = mix(c, np.array([0.55, 0.38, 0.55]), np.clip(1 - np.abs(el * 6 - 0.6), 0, 1) * 0.35 * (1 - toward))   # a violet band above the warm horizon
    return c + GLOW * (toward ** 12)[:, None] * 0.9
HAZE = lambda dist: np.clip(dist / 260, 0, 1) ** 0.8   # how much of the air's colour a thing far off takes

LAYER = 'sky'
# ------------------------------------------------------------------ sky: a dome of soft splats, the sun, lit clouds
n = 16000
d = rng.normal(size=(n, 3)); d[:, 1] = np.abs(d[:, 1]) * 0.9 + 0.01; d /= np.linalg.norm(d, axis=1, keepdims=True)
put(d * 320, (9.0, 9.0, 4.5), -d, sky_colour(d), 0.9)
k = 600; dd = sun[None] + rng.normal(scale=0.008, size=(k, 3)); dd /= np.linalg.norm(dd, axis=1, keepdims=True)
put(dd * 300, (1.4, 1.4, 1.4), -dd, SUNC, 0.95)
for cl in range(9):   # long low clouds, lit gold from below near the sun, rose and violet away from it
    az = math.radians(rng.uniform(-60, 75)); el = math.radians(rng.uniform(5, 16)); m = 2500
    cd = np.array([math.sin(az) * math.cos(el), math.sin(el), -math.cos(az) * math.cos(el)])
    spread = rng.normal(size=(m, 3)) * np.array([0.12, 0.012, 0.12]); along = rng.uniform(-1, 1, (m, 1)) * np.array([[math.cos(az), 0, math.sin(az)]]) * 0.35
    cdir = cd[None] + spread + along; cdir /= np.linalg.norm(cdir, axis=1, keepdims=True)
    lit = np.clip(cdir @ sun, 0, 1) ** 4
    under = rng.uniform(0, 1, m) ** 2   # the underside catches the light
    col = mix(np.array([0.45, 0.30, 0.45]), mix(np.array([0.95, 0.55, 0.45]), np.array([1.0, 0.82, 0.55]), lit), 0.35 + 0.65 * under)
    put(cdir * 280, np.stack([rng.uniform(5, 12, m), rng.uniform(1.0, 2.2, m), rng.uniform(5, 12, m)], 1), -cdir, col, rng.uniform(0.25, 0.6, m))

# ------------------------------------------------------------------ mountains: three ranges, each a silhouette filled with splats, paler with distance
def ridge(x, seed, base, amp):
    r = np.random.default_rng(seed); f = r.uniform(0.004, 0.012, 6); ph = r.uniform(0, 6.3, 6); w = r.uniform(0.3, 1, 6)
    return base + amp * sum(w[i] * np.sin(x * f[i] * (i + 1) + ph[i]) / (i + 1) for i in range(6))
LAYER = 'mountains'
mountain_splats = []
# backlit by the low sun behind them: each range a flat dark silhouette, paler and bluer with distance (haze), mistier toward its foot,
# with a thin bright rim along the ridge where the sun grazes it (strongest near the sun). Colour depends on height and distance only,
# so neighbouring columns agree; splats shrink toward the ridge so the line stays crisp
AIR = mix(HOR, ZEN, 0.35)
for z0, base, amp, col0, haze, seed, m in [(-250, 46, 30, np.array([0.34, 0.26, 0.40]), 0.62, 1, 26000), (-185, 30, 22, np.array([0.17, 0.14, 0.24]), 0.38, 2, 30000), (-130, 16, 15, np.array([0.06, 0.06, 0.10]), 0.16, 3, 34000)]:
    x = rng.uniform(-330, 330, m); top = ridge(x, seed, base, amp); y = top * (1 - rng.uniform(0, 1, m) ** 2.2)   # (most of them near the ridge, where the shape is)
    z = np.full(m, float(z0)) + rng.normal(scale=1.5, size=m)
    below = top - y
    az = np.arctan2(x, -z)
    near_sun = np.exp(-((az - SUN_AZ) / 0.35) ** 2)
    rim = np.exp(-below / 0.8) * (0.35 + 0.65 * near_sun)
    foot = np.clip(1 - y / np.maximum(top, 1), 0, 1) ** 2   # mist gathers low
    col = mix(col0, AIR, np.clip(haze + foot * 0.35, 0, 1))
    col = col + rim[:, None] * np.array([1.0, 0.62, 0.32]) * 0.85
    size = np.minimum(2.2 + np.hypot(x, z) / 60, 0.3 + below * 0.6)
    p = np.stack([x, y, z], 1)
    put(p, np.stack([size * 1.4, size, size * 0.4], 1), np.array([0, 0, 1.0]), col, 0.97)
    mountain_splats.append((p, size, col))

LAYER = 'water'
# ------------------------------------------------------------------ the lake: dark water, the far world mirrored in it (painted: flipped, darker, stretched, rippled), a glittering path to the sun
WATER = np.array([0.05, 0.07, 0.12])
EYE = np.array([0.0, 2.3, -15.0])   # (where the painting is seen from: the end of the dock)
def water(x, z, size, alpha):
    # still water at dusk shows the sky it mirrors toward the eye (more of it at a glancing angle), over its own dark colour,
    # broken by fine ripples
    k = len(x); p = np.stack([x, np.full(k, -0.02), z], 1)
    v = p - EYE; v /= np.linalg.norm(v, axis=1, keepdims=True)
    r = v * np.array([1, -1, 1])   # the mirrored ray
    fres = 0.25 + 0.75 * (1 - np.clip(-v[:, 1], 0, 1)) ** 4
    rip = 1 + 0.12 * np.sin(x * 2.3 + np.sin(z * 0.7) * 3) * np.sin(z * 3.1)
    col = mix(WATER, sky_colour(r) * 0.8, fres) * rip[:, None]
    put(p, np.stack([np.broadcast_to(size, (k,)), np.broadcast_to(size, (k,)) * 1.8, np.full(k, 0.03)], 1), np.array([0, 1.0, 0]), col, alpha)
m = 70000
x = rng.uniform(-260, 260, m); z = -rng.uniform(14, 128, m); water(x, z, 0.8 + np.abs(z + 14) / 40, 0.98)
m = 60000   # finer close in, round the dock
x = rng.normal(scale=14, size=m); z = -15 - np.abs(rng.normal(scale=16, size=m)); ok = (z < -14) & (z > -128); water(x[ok], z[ok], np.full(ok.sum(), 0.3), 0.98)
for p, size, col in mountain_splats:   # the ranges, upside down in the water
    k = len(p) // 3; sel = rng.choice(len(p), k, replace=False); pr = p[sel].copy(); pr[:, 1] = -pr[:, 1] - 0.05; pr[:, 0] += rng.normal(scale=0.6, size=k)
    pr[:, 2] = np.maximum(pr[:, 2], -128)   # (the reflection lies on the water, not beyond it)
    sz = np.broadcast_to(size, (len(p),))[sel] if np.ndim(size) else np.full(k, size)
    put(pr, np.stack([sz * 0.7, sz * 2.2, np.full(k, 0.05)], 1), np.array([0, 1.0, 0]), col[sel] * 0.62 + WATER * 0.4, 0.55)
LAYER = 'skyglow'
k = 8000   # the sky's glow in the water
x = rng.uniform(-200, 200, k); z = -rng.uniform(40, 128, k); dproj = np.stack([x, -np.full(k, 20.0), z], 1); dproj /= np.linalg.norm(dproj, axis=1, keepdims=True)
dproj[:, 1] = -dproj[:, 1]
put(np.stack([x, np.full(k, -0.015), z], 1), np.stack([np.full(k, 0.6), np.full(k, 2.5), np.full(k, 0.05)], 1), np.array([0, 1.0, 0]), sky_colour(dproj) * 0.55, 0.35)
LAYER = 'sunpath'
k = 22000   # the sun's path: short bright dashes, densest in the middle of the path, fading toward the shore
t = rng.uniform(0, 1, k) ** 0.6; z = -14 - t * 114; spreadx = (1 - t) * 10 + 2
x = z * (sun[0] / -sun[2]) + rng.normal(size=k) * spreadx * rng.uniform(0.3, 1, k)
put(np.stack([x, np.full(k, 0.0), z], 1), np.stack([np.full(k, 0.04) * (1 + t * 2), rng.uniform(0.15, 0.6, k) * (1 + t * 2), np.full(k, 0.02)], 1), np.array([0, 1.0, 0]), mix(np.array([1.0, 0.7, 0.4]), SUNC, rng.uniform(0, 1, k)), rng.uniform(0.5, 1, k) * (0.4 + 0.6 * t))

LAYER = 'shore'
# ------------------------------------------------------------------ the near shore: earth and grass, rocks, a dock, pines on both sides
m = 110000
x = rng.uniform(-60, 60, m); z = -rng.uniform(-30, 16, m)
edge = -14 - 2.5 * np.sin(x * 0.11) - 1.2 * np.sin(x * 0.37)   # where the water starts
keep = z > edge - 0.6; x, z, edge = x[keep], z[keep], edge[keep]; m = len(x)
y = np.clip((z - edge) * 0.08, 0, None) ** 1.2 + 0.08 * np.sin(x * 0.7) * np.sin(z * 0.9)
grass = mix(np.array([0.10, 0.12, 0.05]), np.array([0.26, 0.22, 0.10]), rng.uniform(0, 1, m))
grass = mix(grass, np.array([0.30, 0.26, 0.20]), np.clip(1 - (z - edge) / 1.5, 0, 1))   # wet pale earth at the waterline
grass *= (0.7 + 0.3 * np.clip(np.sin(x * 0.05 + 1), 0, 1))[:, None]
put(np.stack([x, y, z], 1), np.stack([np.full(m, 0.3), np.full(m, 0.3), np.full(m, 0.02)], 1), np.array([0, 1.0, 0]), grass, 0.97)
k = 90000   # grass blades: thin, upright, dark with warm tips where the low sun reaches through
gx = rng.uniform(-60, 60, k); gz = -rng.uniform(-30, 16, k); ge = -14 - 2.5 * np.sin(gx * 0.11) - 1.2 * np.sin(gx * 0.37)
ok = gz > ge + 0.4; gx, gz = gx[ok], gz[ok]; k = len(gx)
gy = np.clip((gz - (-14 - 2.5 * np.sin(gx * 0.11) - 1.2 * np.sin(gx * 0.37))) * 0.08, 0, None) ** 1.2
hgt = rng.uniform(0.15, 0.55, k); tilt = np.stack([rng.normal(scale=0.2, size=k), np.ones(k), rng.normal(scale=0.2, size=k)], 1)
tip = rng.uniform(0, 1, k)
gcol = mix(np.array([0.08, 0.11, 0.04]), np.array([0.62, 0.45, 0.20]), tip ** 2 * 0.8)
put(np.stack([gx, gy + hgt * 0.5, gz], 1), np.stack([np.full(k, 0.012), hgt * 0.5, np.full(k, 0.012)], 1), np.array([0, 0, 1.0]), gcol, 0.95)
def rock(cx, cz, r, k):
    d = rng.normal(size=(k, 3)); d[:, 1] = np.abs(d[:, 1]) * 0.6; d /= np.linalg.norm(d, axis=1, keepdims=True)
    lump = 1 + 0.15 * np.sin(d[:, 0] * 7) * np.sin(d[:, 2] * 5)
    p = np.array([cx, 0, cz]) + d * r * lump[:, None] * np.array([1, 0.6, 1])
    lit = np.clip(d @ sun * 1.6 + 0.2, 0, 1)
    col = mix(np.array([0.07, 0.07, 0.08]), np.array([0.78, 0.52, 0.34]), lit * 0.75)
    col = mix(col, np.array([0.14, 0.18, 0.08]), np.clip(d[:, 1] - 0.7, 0, 1) * 2)   # moss on top
    put(p, (r * 0.07, r * 0.07, 0.01), d, col, 0.98)
for cx, cz, r in [(-7, -12.5, 1.4), (-9.5, -11, 0.8), (6, -13.5, 1.1), (11, -12, 2.0), (3, -9, 0.5), (-14, -10, 1.7)]: rock(cx, cz, r, int(4000 * r * r))
# the dock: boards on two rails, out over the water, its reflection beneath
for b in range(26):
    zb = -12 - b * 0.45; k = 1300
    bx = rng.uniform(-1.1, 1.1, k); bz = zb + rng.uniform(-0.18, 0.18, k)
    wood = mix(np.array([0.16, 0.10, 0.07]), np.array([0.62, 0.40, 0.24]), np.clip(0.3 + 0.7 * np.abs(np.sin(bx * 9 + b)), 0, 1) * 0.6 + 0.2)
    put(np.stack([bx, np.full(k, 0.45), bz], 1), (0.05, 0.05, 0.01), np.array([0, 1.0, 0]), wood, 1.0)
    put(np.stack([bx, np.full(k // 2, -0.45)[:1].repeat(k), bz], 1)[: k // 2], (0.08, 0.05, 0.01), np.array([0, 1.0, 0]), wood[: k // 2] * 0.5 + WATER * 0.4, 0.5)
for px in (-1.0, 1.0):
    for b in range(0, 26, 5):
        k = 300; t = rng.uniform(-0.6, 0.45, k)
        put(np.stack([np.full(k, px) + rng.normal(scale=0.05, size=k), t, np.full(k, -12 - b * 0.45) + rng.normal(scale=0.05, size=k)], 1), (0.05, 0.05, 0.05), np.array([0, 0, 1.0]), np.array([0.09, 0.06, 0.04]), 1.0)
def pine(cx, cz, h, k):
    gy = np.clip((cz - (-14 - 2.5 * math.sin(cx * 0.11) - 1.2 * math.sin(cx * 0.37))) * 0.08, 0, None) ** 1.2
    t = rng.uniform(0, 1, k // 12); put(np.stack([cx + rng.normal(scale=0.08, size=len(t)), gy + t * h * 0.9, cz + rng.normal(scale=0.08, size=len(t))], 1), (0.07, 0.07, 0.07), np.array([0, 0, 1.0]), np.array([0.07, 0.05, 0.04]), 1.0)
    u = rng.uniform(0.18, 1, k) ** 0.8; a = rng.uniform(0, 6.283, k); rad = (1 - u) * h * 0.28 * rng.uniform(0.2, 1, k) ** 0.5
    droop = np.sin(u * 40 * h / 10) * 0.15 * (1 - u)   # the tiers
    p = np.stack([cx + np.cos(a) * rad, gy + u * h - rad * 0.35 + droop, cz + np.sin(a) * rad], 1)
    out = np.stack([np.cos(a), np.full(k, 0.3), np.sin(a)], 1)
    lit = np.clip(out @ sun, 0, 1) * np.clip(rad / (h * 0.2), 0, 1)
    col = mix(np.array([0.03, 0.06, 0.05]), np.array([0.55, 0.40, 0.18]), lit ** 1.5 * 0.75)
    put(p, np.stack([rng.uniform(0.14, 0.3, k), np.full(k, 0.05), rng.uniform(0.07, 0.14, k)], 1), out, col, 0.95)
for cx, cz, h in [(-16, -6, 11), (-19, -1, 14), (-23, -9, 9), (-12, 2, 8), (-27, 3, 16), (15, -4, 12), (19, 1, 15), (24, -8, 10), (13, 4, 9), (29, 0, 17), (-33, -5, 12), (34, -6, 11)]:
    pine(cx, cz, h, int(1800 * h))

LAYER = 'mist'
# ------------------------------------------------------------------ mist lying on the water, warm toward the sun
k = 900
x = rng.uniform(-150, 150, k); z = -rng.uniform(18, 125, k); toward = np.clip(1 - np.abs(np.arctan2(x, -z) - SUN_AZ) / 0.6, 0, 1)
put(np.stack([x, rng.uniform(0.2, 2.2, k), z], 1), np.stack([rng.uniform(4, 8, k), rng.uniform(10, 22, k), rng.uniform(0.3, 0.6, k)], 1), np.array([0, 1.0, 0]), mix(np.array([0.55, 0.45, 0.55]), np.array([1.0, 0.75, 0.55]), toward), 0.12)

# ------------------------------------------------------------------ write: y up -> the usual splat-file frame (y down, z forward): (x, y, z) -> (x, -y, -z)
P = np.concatenate(P); S = np.concatenate(S); Qa = np.concatenate(Q); Cc = np.concatenate(C); Aa = np.concatenate(A)
F = np.diag([1.0, -1.0, -1.0])
Pf = P @ F
qf = np.stack([-Qa[:, 1], Qa[:, 0], -Qa[:, 3], Qa[:, 2]], 1)   # F is a half turn about x: q' = (0,1,0,0) * q
qf /= np.linalg.norm(qf, axis=1, keepdims=True)
names = ['x', 'y', 'z', 'nx', 'ny', 'nz', 'f_dc_0', 'f_dc_1', 'f_dc_2', 'opacity', 'scale_0', 'scale_1', 'scale_2', 'rot_0', 'rot_1', 'rot_2', 'rot_3']
a = np.zeros((len(P), len(names)), np.float32)
a[:, 0:3] = Pf
a[:, 6:9] = (Cc - 0.5) / 0.28209479
a[:, 9] = np.log(np.clip(Aa, 1e-4, 0.9999) / (1 - np.clip(Aa, 1e-4, 0.9999)))
a[:, 10:13] = np.log(np.maximum(S, 1e-4))
a[:, 13:17] = qf
with open(OUT, 'wb') as f:
    f.write(('ply\nformat binary_little_endian 1.0\nelement vertex %d\n' % len(a) + ''.join('property float %s\n' % k for k in names) + 'end_header\n').encode())
    f.write(a.tobytes())
print(len(a), 'splats imagined into', OUT)
