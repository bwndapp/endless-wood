# Digital world -> Gaussian splats, by direct conversion (no training).
# Run: blender -b --factory-startup --python digital_splat.py -- <out.ply> [spacing_m] [samples]
# 1. builds an original procedural scene (a glade with a ruined colonnade, rocks and trees, physical sky and sun)
# 2. makes every surface evenly dense (about one vertex per `spacing`)
# 3. path-traces each vertex's light in Cycles (direct + bounced, diffuse) into a colour attribute
# 4. writes one flat Gaussian per vertex, lying on the surface, as a standard 3DGS .ply
import bpy, bmesh, sys, math, time, random
import numpy as np

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
OUT = argv[0] if argv else 'digital_glade.ply'
SP = float(argv[1]) if len(argv) > 1 else 0.07
SAMPLES = int(argv[2]) if len(argv) > 2 else 64
T0 = time.time()
log = lambda *a: print(f'[{time.time() - T0:6.1f}s]', *a, flush=True)
rng = random.Random(7)

# ------------------------------------------------------------------ an empty scene, Cycles on the graphics card
for o in list(bpy.data.objects): bpy.data.objects.remove(o, do_unlink=True)
sc = bpy.context.scene
sc.render.engine = 'CYCLES'
pref = bpy.context.preferences.addons['cycles'].preferences
for dev in ('OPTIX', 'CUDA'):
    try:
        pref.compute_device_type = dev; pref.get_devices()
        if any(d.type == dev for d in pref.devices): break
    except Exception: pass
for d in pref.devices: d.use = d.type != 'CPU'
sc.cycles.device = 'GPU'
sc.cycles.samples = SAMPLES
log('cycles on', pref.compute_device_type, [d.name for d in pref.devices if d.use])

# ------------------------------------------------------------------ materials (procedural: colour varies with noise, slope, height)
def mat(name, build):
    m = bpy.data.materials.new(name); m.use_nodes = True
    nt = m.node_tree; bsdf = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')
    build(nt, bsdf); return m
def ramp_noise(nt, bsdf, scale, cols, rough=0.8, by_up=None):
    tc = nt.nodes.new('ShaderNodeTexCoord'); nz = nt.nodes.new('ShaderNodeTexNoise')
    nz.inputs['Scale'].default_value = scale; nz.inputs['Detail'].default_value = 6
    nt.links.new(tc.outputs['Object'], nz.inputs['Vector'])
    cr = nt.nodes.new('ShaderNodeValToRGB'); e = cr.color_ramp
    for i, c in enumerate(cols):
        el = e.elements[i] if i < len(e.elements) else e.elements.new(i / (len(cols) - 1))
        el.position = i / (len(cols) - 1); el.color = (*c, 1)
    nt.links.new(nz.outputs['Fac'], cr.inputs['Fac'])
    out = cr.outputs['Color']
    if by_up:   # moss or grass where the surface faces up
        geo = nt.nodes.new('ShaderNodeNewGeometry'); sep = nt.nodes.new('ShaderNodeSeparateXYZ')
        nt.links.new(geo.outputs['Normal'], sep.inputs['Vector'])
        mr = nt.nodes.new('ShaderNodeMapRange'); mr.inputs['From Min'].default_value = by_up[0]; mr.inputs['From Max'].default_value = by_up[1]
        nt.links.new(sep.outputs['Z'], mr.inputs['Value'])
        mix = nt.nodes.new('ShaderNodeMix'); mix.data_type = 'RGBA'
        mix.inputs['B'].default_value = (*by_up[2], 1)
        nt.links.new(mr.outputs['Result'], mix.inputs['Factor']); nt.links.new(out, mix.inputs['A'])
        out = mix.outputs['Result']
    nt.links.new(out, bsdf.inputs['Base Color'])
    bsdf.inputs['Roughness'].default_value = rough
GROUND = mat('ground', lambda nt, b: ramp_noise(nt, b, 0.35, [(0.10, 0.16, 0.04), (0.22, 0.30, 0.07), (0.30, 0.25, 0.12)], by_up=(0.75, 0.95, (0.16, 0.30, 0.05))))
STONE = mat('stone', lambda nt, b: ramp_noise(nt, b, 3.0, [(0.30, 0.29, 0.27), (0.55, 0.53, 0.48), (0.42, 0.40, 0.36)], by_up=(0.55, 0.9, (0.18, 0.26, 0.07))))
ROCK = mat('rock', lambda nt, b: ramp_noise(nt, b, 2.0, [(0.16, 0.15, 0.14), (0.34, 0.33, 0.30), (0.25, 0.24, 0.22)], by_up=(0.6, 0.95, (0.15, 0.24, 0.06))))
BARK = mat('bark', lambda nt, b: ramp_noise(nt, b, 8.0, [(0.10, 0.07, 0.05), (0.22, 0.16, 0.10)]))
LEAF = mat('leaf', lambda nt, b: ramp_noise(nt, b, 1.5, [(0.05, 0.14, 0.03), (0.16, 0.32, 0.06), (0.30, 0.42, 0.10)], rough=0.6))

def obj_from_bm(name, bm, material):
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    o = bpy.data.objects.new(name, me); sc.collection.objects.link(o); me.materials.append(material)
    return o

# ------------------------------------------------------------------ the ground: rolling, with a clearing in the middle for the ruin
def height(x, y):
    h = 1.6 * math.sin(x * 0.11 + 0.7) * math.cos(y * 0.09) + 0.7 * math.sin(x * 0.31 + y * 0.23) + 0.25 * math.sin(x * 0.9) * math.sin(y * 1.1)
    r = math.hypot(x, y)
    return h * min(1, max(0, (r - 7) / 9)) + 0.04 * math.sin(x * 3.1) * math.sin(y * 2.7)
N, SIZE = int(56 / SP), 56
bpy.ops.mesh.primitive_grid_add(x_subdivisions=N, y_subdivisions=N, size=SIZE)
g = bpy.context.active_object; g.name = 'ground'
co = np.empty(len(g.data.vertices) * 3, np.float32); g.data.vertices.foreach_get('co', co); co = co.reshape(-1, 3)
X, Y = co[:, 0].astype(np.float64), co[:, 1].astype(np.float64)
H = 1.6 * np.sin(X * 0.11 + 0.7) * np.cos(Y * 0.09) + 0.7 * np.sin(X * 0.31 + Y * 0.23) + 0.25 * np.sin(X * 0.9) * np.sin(Y * 1.1)
co[:, 2] = H * np.clip((np.hypot(X, Y) - 7) / 9, 0, 1) + 0.04 * np.sin(X * 3.1) * np.sin(Y * 2.7)
g.data.vertices.foreach_set('co', co.ravel()); g.data.update(); g.data.materials.append(GROUND)
log('ground', (N + 1) ** 2, 'verts')

# ------------------------------------------------------------------ the ruin: a ring of columns (some broken), an arch, steps
def add(prim, **kw):
    getattr(bpy.ops.mesh, prim)(**kw); return bpy.context.active_object
ruin = []
for k in range(10):
    a = k / 10 * math.tau; x, y = math.cos(a) * 5.2, math.sin(a) * 5.2
    h = 4.2 if rng.random() > 0.35 else rng.uniform(1.0, 2.6)
    c = add('primitive_cylinder_add', radius=0.38, depth=h, location=(x, y, h / 2), vertices=24); ruin.append(c)
    b = add('primitive_cube_add', size=1, location=(x, y, 0.15)); b.scale = (0.95, 0.95, 0.3); ruin.append(b)
    if h > 4: t = add('primitive_cube_add', size=1, location=(x, y, h + 0.15)); t.scale = (0.9, 0.9, 0.3); ruin.append(t)
    if h < 3: f = add('primitive_cylinder_add', radius=0.38, depth=rng.uniform(1.2, 2.2), location=(x + math.cos(a) * 1.4, y + math.sin(a) * 1.4, 0.38), rotation=(math.pi / 2, 0, a + rng.uniform(-0.6, 0.6)), vertices=24); ruin.append(f)
arch = add('primitive_torus_add', major_radius=2.0, minor_radius=0.32, location=(0, -8.5, 2.6), rotation=(math.pi / 2, 0, 0)); ruin.append(arch)
for sx in (-2.0, 2.0): ruin.append(add('primitive_cube_add', size=1, location=(sx, -8.5, 1.3))); ruin[-1].scale = (0.7, 0.7, 2.6)
for s in range(4): st = add('primitive_cube_add', size=1, location=(0, 0, 0.12 + s * 0.24)); st.scale = (3.6 - s * 0.7, 3.6 - s * 0.7, 0.24); ruin.append(st)
for o in ruin: o.data.materials.append(STONE)

# ------------------------------------------------------------------ rocks and trees round the glade
others = []
for k in range(22):
    a = rng.uniform(0, math.tau); r = rng.uniform(8, 24); x, y = math.cos(a) * r, math.sin(a) * r
    s = rng.uniform(0.4, 1.6)
    o = add('primitive_ico_sphere_add', subdivisions=4, radius=1, location=(x, y, height(x, y) + s * 0.25)); o.scale = (s * rng.uniform(0.8, 1.5), s * rng.uniform(0.8, 1.4), s * rng.uniform(0.5, 0.9))
    dm = o.modifiers.new('d', 'DISPLACE'); dm.texture = bpy.data.textures.get('rocknoise') or bpy.data.textures.new('rocknoise', 'VORONOI'); dm.strength = 0.35
    o.data.materials.append(ROCK); others.append(o)
for k in range(14):
    a = rng.uniform(0, math.tau); r = rng.uniform(11, 25); x, y = math.cos(a) * r, math.sin(a) * r; z = height(x, y)
    h = rng.uniform(4.5, 7.5)
    t = add('primitive_cone_add', radius1=0.35, radius2=0.14, depth=h, location=(x, y, z + h / 2), vertices=16); t.data.materials.append(BARK); others.append(t)
    for c in range(6):
        cr = add('primitive_ico_sphere_add', subdivisions=3, radius=rng.uniform(1.2, 2.0), location=(x + rng.uniform(-1.3, 1.3), y + rng.uniform(-1.3, 1.3), z + h + rng.uniform(-1.2, 0.8)))
        dm = cr.modifiers.new('d', 'DISPLACE'); dm.texture = bpy.data.textures.get('leafnoise') or bpy.data.textures.new('leafnoise', 'CLOUDS'); dm.texture.noise_scale = 0.45; dm.strength = 0.7
        cr.data.materials.append(LEAF); others.append(cr)
log('ruin', len(ruin), 'parts; rocks and trees', len(others))

# ------------------------------------------------------------------ even density: remesh every shape to about one vertex per SP (the ground already is)
for o in ruin + others:
    rm = o.modifiers.new('r', 'REMESH'); rm.mode = 'VOXEL'; rm.voxel_size = SP; rm.use_smooth_shade = True
    bpy.context.view_layer.objects.active = o
    for m in list(o.modifiers): bpy.ops.object.modifier_apply(modifier=m.name)
log('remeshed')

# ------------------------------------------------------------------ light: a physical sky and a low-ish sun
world = bpy.data.worlds.new('sky'); sc.world = world; world.use_nodes = True
wn = world.node_tree; bg = next(n for n in wn.nodes if n.type == 'BACKGROUND')
sky = wn.nodes.new('ShaderNodeTexSky')
try: sky.sky_type = 'NISHITA'
except Exception: pass
try: sky.sun_elevation = math.radians(28); sky.sun_rotation = math.radians(-35)
except Exception: pass
wn.links.new(sky.outputs['Color'], bg.inputs['Color']); bg.inputs['Strength'].default_value = 0.35
sun = bpy.data.lights.new('sun', 'SUN'); sun.energy = 4.0; sun.angle = math.radians(2.5)
so = bpy.data.objects.new('sun', sun); sc.collection.objects.link(so); so.rotation_euler = (math.radians(62), 0, math.radians(145))

# ------------------------------------------------------------------ bake: each vertex's diffuse light (direct and bounced, times its colour)
meshes = [o for o in sc.objects if o.type == 'MESH']
# one object: Cycles bakes object by object, preparing the scene again for each (157 objects cost most of the time)
bpy.ops.object.select_all(action='DESELECT')
for o in meshes: o.select_set(True)
bpy.context.view_layer.objects.active = meshes[0]
bpy.ops.object.join()
meshes = [bpy.context.active_object]
for o in meshes:
    ca = o.data.color_attributes.new('light', 'FLOAT_COLOR', 'POINT'); o.data.color_attributes.active_color = ca
bpy.ops.object.select_all(action='DESELECT')
for o in meshes: o.select_set(True)
bpy.context.view_layer.objects.active = meshes[0]
sc.render.bake.target = 'VERTEX_COLORS'
nv = sum(len(o.data.vertices) for o in meshes)
log('baking', nv, 'vertices at', SAMPLES, 'samples')
bpy.ops.object.bake(type='DIFFUSE', pass_filter={'DIRECT', 'INDIRECT', 'COLOR'}, target='VERTEX_COLORS')
log('baked')
# the sky: a far dome of splats, each the colour of the sky in its direction (made after the bake, so it hides no light)
bpy.ops.mesh.primitive_uv_sphere_add(segments=160, ring_count=80, radius=380, location=(0, 0, 0))
dome = bpy.context.active_object; dome.name = 'sky'
# its colours worked out here: haze at the horizon, deeper blue overhead, a warm glow toward the sun (linear, like the bake)
ca = dome.data.color_attributes.new('light', 'FLOAT_COLOR', 'POINT')
dco = np.empty(len(dome.data.vertices) * 3, np.float32); dome.data.vertices.foreach_get('co', dco); dco = dco.reshape(-1, 3)
dv = dco / np.linalg.norm(dco, axis=1, keepdims=True)
sd = np.array(so.matrix_world.to_3x3() @ __import__('mathutils').Vector((0, 0, 1)))   # (toward the sun)
el = np.clip(dv[:, 2], -0.2, 1)
horizon, zenith = np.array([0.80, 0.86, 0.95]), np.array([0.22, 0.40, 0.80])
t = np.clip(el, 0, 1) ** 0.55
col = horizon[None] * (1 - t[:, None]) + zenith[None] * t[:, None]
glow = np.clip(dv @ sd, 0, 1) ** 8
col = col + glow[:, None] * np.array([1.0, 0.75, 0.45])[None] * 0.9
col[el < 0] = horizon * 0.55   # (below the horizon: the haze over the far ground)
rgba = np.concatenate([col * 0.9, np.ones((len(col), 1))], 1).astype(np.float32)
ca.data.foreach_set('color', rgba.ravel())
meshes = meshes + [dome]
log('sky baked')

# ------------------------------------------------------------------ one Gaussian per vertex
P, Nn, C, S = [], [], [], []
for o in meshes:
    me = o.data; mw = np.array(o.matrix_world)
    n = len(me.vertices)
    co = np.empty(n * 3, np.float32); me.vertices.foreach_get('co', co); co = co.reshape(-1, 3)
    nr = np.empty(n * 3, np.float32); me.vertices.foreach_get('normal', nr); nr = nr.reshape(-1, 3)
    col = np.empty(n * 4, np.float32); me.color_attributes['light'].data.foreach_get('color', col); col = col.reshape(-1, 4)[:, :3]
    # spacing: the mean length of the edges at each vertex
    ed = np.empty(len(me.edges) * 2, np.int32); me.edges.foreach_get('vertices', ed); ed = ed.reshape(-1, 2)
    L = np.linalg.norm(co[ed[:, 0]] - co[ed[:, 1]], axis=1) * np.cbrt(abs(np.linalg.det(mw[:3, :3])))
    sm = np.bincount(ed.ravel(), np.repeat(L, 2), n); ct = np.bincount(ed.ravel(), None, n)
    sp = np.where(ct > 0, sm / np.maximum(ct, 1), SP)
    wco = co @ mw[:3, :3].T + mw[:3, 3]
    nm = nr @ np.linalg.inv(mw[:3, :3]); nm /= np.linalg.norm(nm, axis=1, keepdims=True) + 1e-9
    P.append(wco); Nn.append(nm); C.append(col); S.append(sp)
P = np.concatenate(P); Nn = np.concatenate(Nn); C = np.concatenate(C); S = np.concatenate(S)
# (a few remeshed vertices have no normal: they lie flat, facing up, rather than making an undefined frame)
badn = np.linalg.norm(Nn, axis=1) < 0.5; Nn[badn] = (0, 0, 1)
S = np.clip(S, SP * 0.3, None)
# from the scene's light to the screen's: exposure, a gentle filmic shoulder, then the sRGB curve
x = C * 0.8; x = x / (1 + 0.3 * x)
srgb = np.where(x <= 0.0031308, 12.92 * x, 1.055 * np.power(np.clip(x, 0, None), 1 / 2.4) - 0.055).clip(0, 1)
# orientation: the flat axis (third) along the normal
up = np.where(np.abs(Nn[:, 2:3]) < 0.9, np.array([[0, 0, 1.0]]), np.array([[1.0, 0, 0]]))
t1 = np.cross(up, Nn); t1 /= np.linalg.norm(t1, axis=1, keepdims=True); t2 = np.cross(Nn, t1)
R = np.stack([t1, t2, Nn], axis=2)   # columns
# to the usual splat-file frame (y down, z forward, as cameras see): Blender (x, y, z) -> (x, -z, y)
F = np.array([[1, 0, 0], [0, 0, -1], [0, 1, 0]], np.float64)
Pf = P @ F.T; Rf = np.einsum('ij,njk->nik', F, R)
def mat2quat(M):
    m00, m11, m22 = M[:, 0, 0], M[:, 1, 1], M[:, 2, 2]
    w = np.sqrt(np.maximum(0, 1 + m00 + m11 + m22)) / 2
    x = np.sqrt(np.maximum(0, 1 + m00 - m11 - m22)) / 2 * np.sign(M[:, 2, 1] - M[:, 1, 2])
    y = np.sqrt(np.maximum(0, 1 - m00 + m11 - m22)) / 2 * np.sign(M[:, 0, 2] - M[:, 2, 0])
    z = np.sqrt(np.maximum(0, 1 - m00 - m11 + m22)) / 2 * np.sign(M[:, 1, 0] - M[:, 0, 1])
    q = np.stack([w, x, y, z], 1); return q / np.linalg.norm(q, axis=1, keepdims=True)
q = mat2quat(Rf); q[~np.isfinite(q).all(1)] = (1, 0, 0, 0)
tan = S * 0.6; thin = np.maximum(S * 0.06, 0.002)
dt = np.dtype([(k, '<f4') for k in ['x', 'y', 'z', 'nx', 'ny', 'nz', 'f_dc_0', 'f_dc_1', 'f_dc_2', 'opacity', 'scale_0', 'scale_1', 'scale_2', 'rot_0', 'rot_1', 'rot_2', 'rot_3']])
a = np.empty(len(P), dt)
a['x'], a['y'], a['z'] = Pf[:, 0], Pf[:, 1], Pf[:, 2]
nf = Nn @ F.T; a['nx'], a['ny'], a['nz'] = nf[:, 0], nf[:, 1], nf[:, 2]
for k in range(3): a[f'f_dc_{k}'] = (srgb[:, k] - 0.5) / 0.28209479
a['opacity'] = 4.0   # logit: about 0.98, nearly solid
a['scale_0'] = np.log(tan); a['scale_1'] = np.log(tan); a['scale_2'] = np.log(thin)
for k in range(4): a[f'rot_{k}'] = q[:, k]
with open(OUT, 'wb') as f:
    f.write(('ply\nformat binary_little_endian 1.0\nelement vertex %d\n' % len(a) + ''.join('property float %s\n' % k for k in dt.names) + 'end_header\n').encode())
    f.write(a.tobytes())
log('wrote', len(a), 'splats to', OUT)

# ------------------------------------------------------------------ a path-traced reference from where the viewer starts
dome.hide_render = True   # (the splat sky is for the viewer; the reference sees Blender's own)
cam = bpy.data.cameras.new('ref'); cam.lens_unit = 'FOV'; cam.sensor_fit = 'VERTICAL'; cam.angle = math.radians(70)
co = bpy.data.objects.new('ref', cam); sc.collection.objects.link(co); sc.camera = co
co.location = (0, -14, 1.7); co.rotation_euler = (math.radians(90), 0, 0)   # (the viewer's start: 14 m back, through the gate)
sc.render.resolution_x, sc.render.resolution_y = 1280, 720
import os
sc.render.filepath = os.path.abspath(OUT.rsplit('.', 1)[0] + '_cycles.png')
sc.view_settings.view_transform = 'Standard'
bpy.ops.render.render(write_still=True)
log('reference', sc.render.filepath)
