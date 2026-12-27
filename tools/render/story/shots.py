# The story film, one shot per run: 320 x 176, 15 frames a second. Linda finds the house and the logbook,
# and her grandfather, young, loses his red spoon to Old Berta. Started by tools/render/story.mjs. By hand:
#   blender -b --factory-startup --python tools/render/story/shots.py -- shot first last step out.rgb
import sys, os
sys.dont_write_bytecode = True; sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'feast'))
from people import *; from table import *
argv = sys.argv[sys.argv.index('--') + 1:]; shot = argv[0]; FR = [int(a) for a in argv[1:4]]; OUTF = argv[4]; TX = ROOT + '/assets-src/render/story/pages/'
bpy.ops.wm.read_factory_settings(use_empty=True); sc = bpy.context.scene; r = sc.render; r.engine = 'CYCLES'; r.resolution_x = 320; r.resolution_y = 176; r.resolution_percentage = 100; r.image_settings.file_format = 'PNG'; r.use_persistent_data = True
c = sc.cycles; c.device = 'GPU'; p = bpy.context.preferences.addons['cycles'].preferences; p.compute_device_type = 'OPTIX'; p.get_devices()
for d in p.devices: d.use = d.type == 'OPTIX'
c.samples = int(os.environ.get('SPP', 96)); c.use_denoising = True; c.denoiser = 'OPENIMAGEDENOISE'; c.denoising_input_passes = 'RGB_ALBEDO_NORMAL'; c.max_bounces = 8; c.diffuse_bounces = 1; c.glossy_bounces = 3; c.transparent_max_bounces = 16; c.caustics_reflective = c.caustics_refractive = False; c.sample_clamp_indirect = 3
sc.view_settings.view_transform = 'Standard'
w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True; BG = w.node_tree.nodes['Background']
def light(kind, at, to, e, col, size, **k): l = bpy.data.lights.new('l', kind); l.energy = e; l.color = col; o = bpy.data.objects.new('l', l); bpy.context.collection.objects.link(o); o.location = at; o.rotation_euler = (Vector(to) - Vector(at)).to_track_quat('-Z', 'Y').to_euler(); setattr(l, 'size' if kind == 'AREA' else 'angle' if kind == 'SUN' else 'shadow_soft_size', size); [setattr(l, a, b) for a, b in k.items()]; return o
cam = bpy.data.cameras.new('cam'); co = bpy.data.objects.new('cam', cam); bpy.context.collection.objects.link(co); sc.camera = co; cam.sensor_width = 36; cam.clip_end = 2000
def look(at, to, lens): co.location = at; co.rotation_euler = (Vector(to) - Vector(at)).to_track_quat('-Z', 'Y').to_euler(); cam.lens = lens
def cube(a, b, m, col=None): C = [(a[0], a[1], a[2]), (b[0], a[1], a[2]), (b[0], b[1], a[2]), (a[0], b[1], a[2]), (a[0], a[1], b[2]), (b[0], a[1], b[2]), (b[0], b[1], b[2]), (a[0], b[1], b[2])]; return obj(C, [(0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (2, 3, 7, 6), (1, 2, 6, 5), (3, 0, 4, 7)], m, col, None, False)
def paperquad(tex, at, w, h, rot, bend=0., m=None):                 # a sheet lying on the table, its foot towards -t
    n = 24; u = np.linspace(0, 1, n); V = [((a - .5) * w, (b - .5) * h, bend * math.sin(math.pi * a) + .0008) for b in u for a in u]; F = [(i * n + j, i * n + j + 1, (i + 1) * n + j + 1, (i + 1) * n + j) for i in range(n - 1) for j in range(n - 1)]
    uv = [((q % n) / (n - 1), (q // n) / (n - 1)) for f in F for q in f]; o = obj(V, F, m or mat(tex=TX + tex + '.png', rough=.9, spec=.1), None, None, True, uv); o.location = at; o.rotation_euler = (0, 0, rot); return o
def book(at, rot, left, right, turning=None, a=1.1):
    e = empty(None, at); e.rotation_euler = (0, 0, rot); W, H, TH = .15, .20, .014
    o = cube((-W - .006, -H / 2 - .005, 0), (W + .006, H / 2 + .005, .004), mat(rough=.5, spec=.3), '#4a1812'); o.parent = e
    def page(tex, side, ang=None):          # u: 0 at the spine
        n = 30; u = np.linspace(0, 1, n); V = []; 
        for b in (0, 1):
            for t in u:
                if ang is None: x, z = t * W, TH * (1 - .5 * t ** 3) * min(1, .35 + t * 9) + .004
                else: k = ang - .55 * math.sin(math.pi * t) * (1 if ang < 1.57 else -1); x, z = 0, 0; x = W * sum(math.cos(ang + .9 * (q / n - .4)) for q in range(int(t * (n - 1)) + 1)) / n; z = .016 + W * sum(math.sin(ang + .9 * (q / n - .4)) for q in range(int(t * (n - 1)) + 1)) / n
                V.append((x * side, (b - .5) * H, z))
        F = [(i, i + 1, n + i + 1, n + i) for i in range(n - 1)]; uv = [(((q % n) / (n - 1)) if side > 0 else 1 - (q % n) / (n - 1), q // n) for f in F for q in f]; obj(V, F, mat(tex=TX + tex + '.png', rough=.95, spec=.05), None, e, True, uv)
        if ang is None:
            for k in range(6): z = .004 + TH * .5 * k / 6; o = cube((min(0, side * W), -H / 2, z), (max(0, side * W), H / 2, z + .0012), mat(rough=.9, spec=.1), '#d9c79c'); o.parent = e
    page(left, -1); page(right, 1)
    if turning: page(turning, 1, a)
    return e
def desk(day):                              # the table by the window, out of the same list of boxes
    for b in json.load(open(OUT + 'room.json')):
        x0, y0, z0, x1, y1, z1, t, s, r_, g, bl, grp, e = b
        if grp not in (3, 4): continue
        if y0 >= .745: continue                 # its painted book and cup: made properly below
        o = cube((x0, z0, y0), (x1, z1, y1), mat(tint=(1, .72, .4), emit=(.4 if day else 9)) if e == 3 else mat(tex=T + TEXN[int(t)] + '.png', tint=(r_, g, bl), rough=.7, spec=.2) if t >= 0 else mat(tint=(r_, g, bl), rough=.5))
        if t >= 0: me = o.data; l = me.uv_layers.new(); me2 = [((me.vertices[q].co.x) * .6 * 1, (me.vertices[q].co.y + me.vertices[q].co.z) * .6) for f in me.polygons for q in f.vertices]; l.data.foreach_set('uv', np.asarray(me2, np.float32)[:, ::-1].ravel())
def mug(x, y): put(obj(*lathe([(0, 0), (.040, 0), (.042, .004), (.042, .095), (.038, .095), (.038, .075), (0, .075)]), mat(rough=.25, spec=.5), lambda P: mix(np.tile(lin('#9c2a20'), (len(P), 1)), lin('#1c0e06'), ((P[:, 2] > .07) & (np.hypot(P[:, 0], P[:, 1]) < .0385)) * 1.)), x, y); put(obj(*mc(lambda P: np.hypot(np.hypot(P[..., 0], P[..., 2]) - .026, P[..., 1]) - .006, (-.05, -.02, -.05), (.05, .02, .05), .003), mat(rough=.25, spec=.5), '#9c2a20'), x + .055, y, TOP + .05)

def lamp(x, y, on=False):       # a paraffin lamp: brass, a glass chimney
    put(obj(*lathe([(0, 0), (.055, 0), (.058, .008), (.030, .020), (.022, .040), (.050, .062), (.056, .085), (.044, .108), (.022, .116), (.022, .128), (0, .128)]), mat(tint=(.62, .40, .12), metal=1, rough=.28)), x, y)
    put(obj(*lathe([(.022, 0), (.036, .035), (.034, .06), (.019, .12), (.019, .17), (.017, .17), (.017, .12), (.032, .06), (.034, .035), (.020, 0)]), mat(glass=1, tint=(.95, .95, .92))), x, y, TOP + .128)
# --- Linda, as she looks in the game -------------------------------------------------------------
def beanie(s, col, rib, pom=None):
    H = s.head.root; fn = s.head.fn; ribs = lambda P: .0022 * np.sin(np.arctan2(P[..., 0], P[..., 1]) * 34)
    obj(*mc(lambda P: smin(smax(fn(P * A([1, 1, .93])) - .013 - ribs(P), .062 - P[..., 2] + P[..., 1] * .22, .006), smax(fn(P * A([1, 1, .95])) - .021 - ribs(P) * 1.4, np.abs(P[..., 2] - .058 - P[..., 1] * .22 * -1 * -1) - .020, .008), .006), (-.13, -.15, .0), (.13, .16, .17), .0035), mat(rough=.95, spec=.05), lambda P: mix(np.tile(lin(col), (len(P), 1)), lin(rib), (P[:, 2] - P[:, 1] * .22 < .080) * 1.) * (.8 + .2 * np.sin(np.arctan2(P[:, 0], P[:, 1]) * 34))[:, None], H)
    if pom: ball((0, .02, .145), .026, mat(rough=1, spec=0), lambda P: np.tile(lin(pom), (len(P), 1)) * (.6 + .5 * noise(P, 160))[:, None], H)
def linda_wear(s):
    H = s.head.root; fn = s.head.fn; hair = lambda P: mix(np.tile(lin('#7a4c2a'), (len(P), 1)), lin('#5a361c'), .5 + .5 * np.sin(np.arctan2(P[:, 0], P[:, 1] - .02) * 46 + 5 * noise(P, 30)))
    obj(*hairshell(fn, .012, lambda P: smax(P[..., 2] - .075, -(P[..., 1] + .035), .012), *HB, 70, .003), mat(rough=.5, spec=.35), hair, H)
    obj(*mc(lambda P: tube(P, [(0, .10, -.02), (.004, .135, -.07), (.0, .135, -.15), (-.006, .115, -.23)], [.030, .034, .028, .010], .02) + .003 * np.sin(P[..., 0] * 700), (-.06, .04, -.26), (.06, .19, .03), .004), mat(rough=.5, spec=.35), hair, H)
    beanie(s, '#d8701f', '#b9551a', '#eab070'); collar(s, '#c08c3c', .066, .590, .014)
def linda_cloth(P): return np.tile(lin('#3f6b46'), (len(P), 1)) * (.8 + .2 * (np.sin(P[:, 2] * 95) > -.85))[:, None] * (.92 + .16 * fbm(P, 30))[:, None]
LINDA = dict(w=.94, l=.96, nose=.9, jaw=.95, fat=1.0, rosy=.6, brow='#5a3a22', iris='#4a6a50', bw=.96, belly=.92, size=.97, cloth=linda_cloth, sleeve=lambda P: np.tile(lin('#3f6b46'), (len(P), 1)) * (.8 + .2 * (np.sin(P[:, 2] * 95) > -.85))[:, None], cuff='#c08c3c', wear=linda_wear, neck=.88, arm=(.062, .054, .043))
FPS = 15; E3 = lambda a, b, t: float(ss(a, b, t)); V3 = lambda *a: A(a, float)
def lerp(a, b, k): return A(a, float) * (1 - k) + A(b, float) * k
def setco(o, V): o.data.vertices.foreach_set('co', np.asarray(V, np.float32).ravel()); o.data.update()
class Cord:                                  # a rod or a line: a curve with a thickness at every point
    def __init__(s, n, rad, m, col=None):
        c = bpy.data.curves.new('c', 'CURVE'); c.dimensions = '3D'; c.bevel_depth = 1; c.bevel_resolution = 3; c.use_fill_caps = True; s.sp = c.splines.new('POLY'); s.sp.points.add(n - 1); s.n = n; s.rad = np.broadcast_to(rad, (n,)); c.materials.append(m); s.c = c; s.o = bpy.data.objects.new('cord', c); bpy.context.collection.objects.link(s.o)
    def set(s, P): s.sp.points.foreach_set('co', np.c_[P, np.ones(len(P))].astype(np.float32).ravel()); s.sp.points.foreach_set('radius', s.rad.astype(np.float32)); s.c.update_tag()
class Leg:                                   # thigh, shin and boot, each turning where it should
    def __init__(s, parent, q, col, boot, k=1.):
        s.hip = empty(parent, (q * .09, 0, 0)); s.hip.scale = (k,) * 3; s.knee = empty(s.hip, (0, 0, -.43)); m = mat(rough=.9, spec=.1); bm = mat(rough=.35, spec=.5)
        obj(*mc(lambda P: cap(P, (0, 0, .02), (0, 0, -.43), .092, .066), (-.12, -.12, -.53), (.12, .12, .14), .008), m, col, s.hip); obj(*mc(lambda P: cap(P, (0, 0, 0), (0, 0, -.36), .066, .052), (-.1, -.1, -.45), (.1, .1, .1), .008), m, col, s.knee)
        obj(*mc(lambda P: smax(smin(cap(P, (0, .0, -.20), (0, 0, -.36), .072, .062), cap(P, (0, 0, -.415), (0, -.15, -.425), .050, .044), .03), -P[..., 2] - .46, .01), (-.1, -.24, -.48), (.1, .1, -.1), .007), bm, boot, s.knee)
    def set(s, a, b): s.hip.rotation_euler = (-a, 0, 0); s.knee.rotation_euler = (b, 0, 0)
def handworld(q, side): bpy.context.view_layer.update(); return A(q.arm[side][2][True].parent.matrix_world.translation[:])

if shot in ('door', 'book', 'photo', 'letter'): photo = room(); desk(True)
# --- She comes in. The door opens on a bright morning; the book has been waiting ------------------
if shot == 'door':
    BG.inputs[0].default_value = (.30, .36, .46, 1); BG.inputs[1].default_value = .14; sc.view_settings.exposure = .5
    for o in list(bpy.data.objects):
        if o.type != 'MESH' or o.name[:3] != 'box': continue
        v = A([q.co[:] for q in o.data.vertices]); lo, hi = v.min(0), v.max(0)
        if lo[0] > 3.35 and hi[0] < 3.53 and lo[1] > -.52 and hi[1] < .52 and hi[2] < 2.02: bpy.data.objects.remove(o)
        elif abs(lo[0] - 3.5) < .01 and hi[0] > 3.6 and hi[1] - lo[1] > 4:
            bpy.data.objects.remove(o)
            for a, b in (((3.5, lo[1], 0), (3.7, -.5, 2.5)), ((3.5, .5, 0), (3.7, hi[1], 2.5)), ((3.5, -.5, 2.0), (3.7, .5, 2.5))): cube(a, b, mat(tint=(.72, .68, .60), rough=.9))
    leaf = empty(None, (3.47, .49, 0)); gm = mat(tint=(.045, .15, .095), rough=.5)
    for a, b in (((-.03, -.98, 0), (.03, 0, 1.99)), ((-.045, -.86, 1.08), (-.03, -.12, 1.84)), ((-.045, -.86, .18), (-.03, -.12, .94))): cube(a, b, gm).parent = leaf
    cube((-.09, -.92, .98), (-.03, -.80, 1.02), mat(tint=(.6, .42, .14), metal=1, rough=.3)).parent = leaf
    for a, b, t_, e in (((13, -16, -1), (13.1, 16, 1.15), (.50, .60, .60), 1.25), ((13, -16, 1.15), (13.1, 16, 9), (.98, .93, .82), 1.7)): o = cube(a, b, mat(tint=t_, emit=e)); o.visible_shadow = False
    R = np.random.default_rng(5)
    for y in (-2.6, -1.5, -.55, .9, 1.35, 2.2): o = cube((12, y, 0), (12.1, y + R.uniform(.12, .26), 8), mat(tint=(.55, .58, .54), emit=1.15)); o.visible_shadow = False
    cube((3.7, -7, -.2), (13, 7, -.02), mat(tint=(.62, .55, .40), rough=1))
    light('SUN', (9, -1.2, 5.2), (0, .1, 0), 7.5, (1, .84, .62), .02); a = light('AREA', (5.6, 0, 2.6), (2.2, 0, .6), 150, (.86, .93, 1.), 1.2); a.visible_camera = False; light('AREA', (-.3, -2.45, 1.5), (-.3, 0, .7), 13, (.72, .84, 1.), 1.0)
    q = Person((0, 0), LINDA); root = q.seat; root.rotation_euler = (0, 0, -math.pi / 2 - .05); L_ = [Leg(root, s_, '#33456a', '#3a4030') for s_ in (-1, 1)]; q.head.mood(.0, .25, .35)
    book((-.62, -1.90, TOP + .001), -.75, 'perch', 'roach'); mug(-.02, -2.12); lamp(.22, -1.86); cam.dof.use_dof = True; cam.dof.aperture_fstop = 6
    def pose(t):
        leaf.rotation_euler = (0, 0, -1.72 * E3(.9, 2.3, t) + .06 * math.sin(max(0, t - 2.3) * 5) * math.exp(-max(0, t - 2.3) * 3)); T0, T1 = 1.55, 3.55; k = np.clip((t - T0) / (T1 - T0), 0, 1); x = 5.0 - 1.95 * (k - .12 * math.sin(math.pi * k) * k); go = min(1, max(0, (T1 + .1 - t) * 4)); ph = k * math.pi * 3.5
        root.location = (x, .02, .915 + .018 * abs(math.cos(ph)) * go - .01); w = math.sin(ph) * go
        for l_, s_ in zip(L_, (-1, 1)): a_ = w * s_ * .42; l_.set(a_, .10 + .55 * max(0, math.cos(ph) * s_) * go)
        look_ = E3(4.1, 4.9, t); look2 = E3(5.9, 6.7, t); q.hip.rotation_euler = (.04, 0, .06 * w); q.hd.rotation_euler = (.05 + .16 * look2, 0, .45 * look_ * (1 - look2) + .10 * look2)
        for s_ in (-1, 1): q.reach(s_, (s_ * .185, -.075 - .17 * w * s_, -.055 + .03 * abs(w)), False)
        z = E3(3.6, 8., t); look(lerp((-1.50, -2.42, 1.38), (-1.42, -2.39, 1.34), z), lerp((1.25, -.92, .78), (1.10, -.99, .75), z), 23 + 1.2 * z); cam.dof.focus_distance = 4.4
# --- The book: the draught from the open door turns three leaves, and leaves it at the eighth page -------
if shot == 'book':
    BG.inputs[0].default_value = (.4, .46, .55, 1); BG.inputs[1].default_value = .3; sc.view_settings.exposure = .62
    light('AREA', (-.3, -2.42, 1.75), (-.55, -1.8, .75), 13, (.88, .93, 1.), .5); light('SUN', (-2.2, -4.6, 2.9), (-.5, -1.8, .75), 2.9, (1, .87, .68), .03); mug(-.875, -1.70); light('AREA', (1.6, -1.5, 1.5), (-.5, -1.84, .75), 9, (1, .85, .64), .6)
    W, H, TH, N_ = .15, .20, .014, 30; e = empty(None, (-.55, -1.84, TOP + .001)); u = np.linspace(0, 1, N_)
    o = cube((-W - .006, -H / 2 - .005, 0), (W + .006, H / 2 + .005, .004), mat(rough=.5, spec=.3), '#4a1812'); o.parent = e
    for side in (-1, 1):
        for k in range(6): z = .004 + TH * .5 * k / 6; o = cube((min(0, side * W), -H / 2, z), (max(0, side * W), H / 2, z + .0012), mat(rough=.9, spec=.1), '#d9c79c'); o.parent = e
    flat = np.stack([u * W, TH * (1 - .5 * u ** 3) * np.minimum(1, .35 + u * 9) + .004], -1)
    def sheet(tex, left):                    # as a surface of two rows; `left`: read from the free edge to the spine
        F = [(i, i + 1, N_ + i + 1, N_ + i) for i in range(N_ - 1)]; uv = [((1 - (q % N_) / (N_ - 1)) if left else (q % N_) / (N_ - 1), q // N_) for f in F for q in f]; return obj(np.zeros((2 * N_, 3)), F, mat(tex=TX + tex + '.png', rough=.95, spec=.05), None, e, True, uv)
    def shape(o, xz, up=0.): setco(o, [(x, (b - .5) * H, z + up) for b in (0, 1) for x, z in xz])
    PG = [('perch', 'roach'), ('bream', 'tench'), ('trout', 'pike'), ('zander', 'berta')]; Ls = [sheet(a, True) for a, _ in PG]; Rs = [sheet(b, False) for _, b in PG]; Fr = [sheet(PG[i][1], False) for i in range(3)]; Bk = [sheet(PG[i + 1][0], True) for i in range(3)]
    for o in Ls: shape(o, flat * A([-1, 1]))
    for o in Rs: shape(o, flat)
    AT = [1.45, 2.95, 4.25]; DUR = [.95, .80, 1.05]; LIFT = [(.75, .30), (.55, .22), (.40, .26)]; GAP = .0013
    def angle(i, t):                         # it lifts a little, sinks back, and then the draught has it
        pre, h = LIFT[i]; k = (t - (AT[i] - pre)) / (pre * .95); return max(h * math.sin(math.pi * k) ** 2 if 0 < k < 1 else 0., math.pi * float(ss(0, 1, (t - AT[i]) / DUR[i])))
    def leafshape(a):
        th = np.maximum(0, a + 1.5 * math.sin(a) * math.cos(a) * (u - .45)); c_ = np.stack([np.cumsum(np.cos(th)), np.cumsum(np.sin(th))], -1) * W / N_ + A([0, .012]); st = flat if a < math.pi / 2 else flat * A([-1, 1]); w_ = min(1, math.sin(a) ** .6 * 1.25); c_ = c_ * w_ + st * (1 - w_)
        c_[:, 1] = np.maximum(c_[:, 1], np.interp(np.abs(c_[:, 0]), flat[:, 0], flat[:, 1]) + GAP); return c_      # never below the page it lies on
    def pose(t):
        n = sum(t >= a + d for a, d in zip(AT, DUR)); a = angle(n, t) if n < 3 else 0.; i = n if a > .004 else -1
        for k in range(4): Ls[k].hide_render = k != n; Rs[k].hide_render = k != (i + 1 if i >= 0 else n)
        for k in range(3): Fr[k].hide_render = Bk[k].hide_render = k != i
        if i >= 0: c_ = leafshape(a); d_ = np.gradient(c_, axis=0); d_ /= np.linalg.norm(d_, axis=1)[:, None]; nr = np.stack([-d_[:, 1], d_[:, 0]], -1); shape(Fr[i], c_ + nr * .0004); shape(Bk[i], c_ - nr * .0004)
        z = E3(5.4, 7.5, t); z2 = E3(7.5, 10.6, t); look(lerp(lerp((-.55, -2.225, 1.205), (-.488, -2.025, 1.005), z), (-.482, -1.990, .955), z2), lerp(lerp((-.55, -1.868, .765), (-.476, -1.842, .768), z), (-.474, -1.842, .768), z2), 36)
# --- The evening he lost her ------------------------------------------------------------------------------
if shot in ('fight', 'under', 'snap', 'laugh'):
    N = w.node_tree.nodes; L = w.node_tree.links; g = N.new('ShaderNodeTexCoord'); s_ = N.new('ShaderNodeSeparateXYZ'); rp = N.new('ShaderNodeValToRGB'); L.new(g.outputs['Generated'], s_.inputs[0]); L.new(s_.outputs[2], rp.inputs[0]); e = rp.color_ramp.elements
    e[0].position = 0; e[0].color = (*lin('#f0b088'), 1); e[1].position = .5; e[1].color = (*lin('#6a74a0'), 1); q = e.new(.10); q.color = (*lin('#eaaa90'), 1); q = e.new(.24); q.color = (*lin('#b996a8'), 1); BG.inputs[1].default_value = .95
    SUN = Vector((-.03, 1, .085)).normalized(); sg = N.new('ShaderNodeVectorMath'); sg.operation = 'DOT_PRODUCT'; L.new(g.outputs['Generated'], sg.inputs[0]); sg.inputs[1].default_value = SUN; r2 = N.new('ShaderNodeValToRGB'); mr = N.new('ShaderNodeMapRange'); mr.inputs[1].default_value = .96; mr.inputs[2].default_value = 1; L.new(sg.outputs['Value'], mr.inputs[0]); L.new(mr.outputs[0], r2.inputs[0]); f = r2.color_ramp.elements; f[0].position = 0; f[0].color = (0, 0, 0, 1); f[1].position = 1; f[1].color = (3.4, 2.7, 1.7, 1)
    for a_, c_ in ((.985, (.07, .05, .03)), (.9965, (.20, .15, .08)), (.9990, (.45, .36, .22)), (.9995, (2.6, 2.2, 1.5))): k = f.new((a_ - .96) / .04); k.color = (*c_, 1)
    ad = N.new('ShaderNodeMix'); ad.data_type = 'RGBA'; ad.blend_type = 'ADD'; ad.inputs[0].default_value = 1; L.new(rp.outputs[0], ad.inputs[6]); L.new(r2.outputs[0], ad.inputs[7]); L.new(ad.outputs[2], BG.inputs[0])
    light('SUN', SUN * 50, (0, 0, 0), 2.6, (1, .70, .44), .03); sc.view_settings.exposure = .1
    m = bpy.data.materials.new('water'); m.use_nodes = True; n = m.node_tree.nodes; l = m.node_tree.links; b = n['Principled BSDF']; b.inputs['Base Color'].default_value = (.012, .022, .030, 1); b.inputs['Roughness'].default_value = .05; b.inputs['Specular IOR Level'].default_value = .6
    tc = n.new('ShaderNodeTexCoord'); mp = n.new('ShaderNodeMapping'); mp.inputs['Scale'].default_value = (.55, 1.5, 1); ns = n.new('ShaderNodeTexNoise'); ns.noise_dimensions = '4D'; ns.inputs['Scale'].default_value = 1.3; ns.inputs['Detail'].default_value = 3; bp = n.new('ShaderNodeBump'); bp.inputs['Strength'].default_value = .35; bp.inputs['Distance'].default_value = .12; l.new(tc.outputs['Object'], mp.inputs[0]); l.new(mp.outputs[0], ns.inputs[0]); l.new(ns.outputs[0], bp.inputs['Height']); l.new(bp.outputs[0], b.inputs['Normal'])
    back = shot == 'laugh'; top_ = shot == 'under'; x = np.linspace(-1, 1, 240); y = np.linspace(0, 1, 400); X, Y = np.meshgrid(np.sign(x) * (np.abs(x) ** 2.6) * 400, (y ** 3 * 600 - 6) * (-1 if back else 1), indexing='ij')
    if top_:                                 # from above one looks into the water: clear, with a reflection, over the deep
        X, Y = np.meshgrid(np.linspace(-7, 7, 300), np.linspace(-6, 8, 300), indexing='ij'); mp.inputs['Scale'].default_value = (1.1, 1.3, 1); bp.inputs['Strength'].default_value = 1.; bp.inputs['Distance'].default_value = .30; ns.inputs['Detail'].default_value = 4; tr = n.new('ShaderNodeBsdfTransparent'); tr.inputs[0].default_value = (.72, .86, .84, 1); gl = n.new('ShaderNodeBsdfGlossy'); gl.inputs['Roughness'].default_value = .06; l.new(bp.outputs[0], gl.inputs['Normal']); mx = n.new('ShaderNodeMixShader'); mx.inputs[0].default_value = .22; l.new(tr.outputs[0], mx.inputs[1]); l.new(gl.outputs[0], mx.inputs[2]); l.new(mx.outputs[0], next(q for q in n if q.type == 'OUTPUT_MATERIAL').inputs[0])
        bx, by = np.meshgrid(np.linspace(-9, 9, 160), np.linspace(-8, 10, 160), indexing='ij'); BP = np.stack([bx, by, bx * 0 - 3], -1).reshape(-1, 3); BI = np.arange(25600).reshape(160, 160); bm_ = bpy.data.materials.new('deep'); bm_.use_nodes = True; bn = bm_.node_tree.nodes; bl_ = bm_.node_tree.links; vc = bn.new('ShaderNodeVertexColor'); vc.layer_name = 'Col'; em_ = bn.new('ShaderNodeEmission'); bl_.new(vc.outputs[0], em_.inputs[0]); bl_.new(em_.outputs[0], next(q for q in bn if q.type == 'OUTPUT_MATERIAL').inputs[0]); obj(BP, np.stack([BI[:-1, :-1], BI[1:, :-1], BI[1:, 1:], BI[:-1, 1:]], -1).reshape(-1, 4), bm_, lambda P: mix(np.tile(A([.012, .050, .052]), (len(P), 1)), A([.040, .098, .078]), ss(.35, .7, fbm(P, .55))) * (1.15 - .06 * np.hypot(P[:, 0], P[:, 1] - .6))[:, None].clip(.4, 1.2))
    I = np.arange(X.size).reshape(X.shape); sea = obj(np.stack([X, Y, X * 0], -1).reshape(-1, 3), np.stack([I[:-1, :-1], I[1:, :-1], I[1:, 1:], I[:-1, 1:]], -1).reshape(-1, 4), m)
    def water(t, rings):                     # rings: (x, y, when, how high)
        ns.inputs['W'].default_value = t * .42; Z = X * 0
        for rx, ry, t0, h in rings:
            if t < t0: continue
            d = np.hypot(X - rx, Y - ry); a_ = t - t0; Z = Z + h * np.sin(d * 8. - a_ * 9) * np.exp(-((d - a_ * 1.0) / (.5 + .55 * a_)) ** 2) * math.exp(-a_ * .55)
        v_ = np.clip((Y + 1.0) / 3.3, 0, 1); hull = .52 * (1 - np.maximum(0, (v_ - .45) / .55) ** 2.4); Z = np.where((np.abs(X - bt.location[0]) < hull) & (Y > -1.0) & (Y < 2.2), -.22, Z)      # no water inside the boat
        setco(sea, np.stack([X, Y, Z], -1).reshape(-1, 3))
    R = np.random.default_rng(8)
    def shore(y0, x0, x1, n, col, h0, sand=None):
        cc = lin(col); em = mat(tint=tuple(cc), emit=1., rough=1, spec=0); d_ = -1 if y0 < 0 else 1; xs = np.linspace(x0, x1, 80); ed = np.minimum(1, np.minimum(xs - x0, x1 - xs) / 14); V = [(a, y0, -.1) for a in xs] + [(a, y0, max(0., .9 * k + .25 * math.sin(a * .3))) for a, k in zip(xs, ed)]; obj(V, [(i, i + 1, 81 + i, 80 + i) for i in range(79)], mat(tint=tuple(lin(sand)), emit=1., rough=1, spec=0) if sand else em, None, None, False)
        for _ in range(n):
            a = R.uniform(x0 + 6, x1 - 4); h = h0 * R.uniform(.55, 1.1); yy = y0 + .1 * d_; cube((a - .16, min(yy, yy + .2 * d_), 0), (a + .16, max(yy, yy + .2 * d_), h * .8), em)
            for _ in range(9): ball((a + R.normal() * h * .13, y0 + .2 * d_, h * R.uniform(.50, 1.0)), (h * R.uniform(.08, .20), .2, h * R.uniform(.05, .11)), em, None, None, 8)
    if back: shore(-62, -70, 70, 130, '#5c4a44', 8, '#d0a07c')
    elif not top_: shore(150, -190, -26, 90, '#8a6a74', 10); shore(230, 44, 260, 80, '#a88088', 13); shore(118, 62, 200, 60, '#6e545f', 9)
    # The boat, and everything that moves with it.
    bt = empty(None); n_ = 40; k_ = 15; VV = []
    for a in np.linspace(0, 1, n_):
        wd = .62 * (1 - max(0, (a - .45) / .55) ** 2.4) * (1 - .18 * (1 - min(1, a / .45)) ** 2); tp = .46 + .16 * max(0, (a - .4) / .6) ** 2
        for q in np.linspace(-1, 1, k_): VV.append((wd * np.sign(q) * abs(q) ** .62, -1.1 + 3.5 * a, -.10 + (tp + .10) * abs(q) ** 2.2 + .18 * max(0, (a - .75) / .25) ** 2 * (1 - abs(q))))
    F = [(i * k_ + j, i * k_ + j + 1, (i + 1) * k_ + j + 1, (i + 1) * k_ + j) for i in range(n_ - 1) for j in range(k_ - 1)]; wood = mat(tex=T + 't_plank.png', tint=(.62, .42, .28), rough=.7, spec=.3); uv = [(VV[q][1] * .5, (q % k_) * .12) for f in F for q in f]; o = obj(VV, F, wood, None, bt, True, uv); sm = o.modifiers.new('s', 'SOLIDIFY'); sm.thickness = .03
    tr_ = [(i, i + 1, k_ + i + 1, k_ + i) for i in range(k_ - 1)]; o = obj([VV[j] for j in range(k_)] + [(VV[j][0], -1.1, .46) for j in range(k_)], tr_, wood, None, bt, False, [(VV[i % k_][0], i // k_ * .3) for f in tr_ for i in f])
    for side in (0, k_ - 1): obj(*mc(lambda P: np.min([cap(P, VV[i * k_ + side], VV[(i + 3) * k_ + side], .022) for i in range(0, n_ - 3, 3)], 0), (-.75, -1.2, .3), (.75, 2.5, .8), .014), mat(rough=.6, spec=.3), '#6a4028', bt)
    for yy in (-.35, .75, 1.6): o = cube((-.56 + .2 * (yy > 1), yy - .13, .26 + .06 * (yy > 1)), (.56 - .2 * (yy > 1), yy + .13, .30 + .06 * (yy > 1)), wood); o.parent = bt
    fy = np.linspace(-1.05, 2.1, 30); fw = [.46 * (1 - max(0, ((a + 1.1) / 3.5 - .45) / .55) ** 2.4) for a in fy]; ft = [(2 * i, 2 * i + 1, 2 * i + 3, 2 * i + 2) for i in range(29)]; o = obj([v_ for a, b_ in zip(fy, fw) for v_ in ((-b_, a, .085), (b_, a, .085))], ft, wood, None, bt, False, [((fy[i // 2]) * .5, (1 if i % 2 else -1) * fw[i // 2]) for f in ft for i in f])      # floorboards
    # Grandfather, forty years younger: the same cap, braces, moustache and laugh.
    def young_wear(s):
        H = s.head.root; fn = s.head.fn; hair = streak('#4a2f1c', '#2a190e', 240); m_ = mat(rough=.6, spec=.25); obj(*hairshell(fn, .010, lambda P: smax(P[..., 2] - .06, -(P[..., 1] - .012), .012), *HB, 80, .003), m_, hair, H); beanie(s, '#5a4632', '#463524'); collar(s, '#d8ccb0', .062, .588, .008)
        for q in (-1, 1): obj(*mc(lambda P: tube(P, [(q * -.002, -.114, -.0445), (q * .018, -.113, -.047), (q * .036, -.099, -.053), (q * .047, -.086, -.050)], [.0072, .0098, .0066, .0022], .006) + (noise(P * A([.3, 1, 1]), 330) - .5) * .003, (-.075, -.14, -.09), (.075, -.055, -.025), .0022), m_, streak('#4e331f', '#2c1a0f', 260), H)
        for q in (-1, 1):                    # sleeves rolled to the elbow
            fo = s.arm[q][1]; P = A([v.co[:] for v in fo.data.vertices]); C = np.where((P[:, 2] > .055)[:, None], SKIN * .92, np.where((P[:, 2] > .02)[:, None], lin('#cfc2a4'), lin('#e2d8c2'))); fo.data.color_attributes['Col'].data.foreach_set('color', np.c_[C, np.ones(len(C))].astype(np.float32).ravel()); obj(*mc(lambda P: np.hypot(np.hypot(P[..., 0], P[..., 1]) - .054, (P[..., 2] - .040) * .6) - .012, (-.09, -.09, .0), (.09, .09, .08), .005), mat(rough=.9, spec=.1), '#d6caae', fo)
    def shirt(P):
        c = np.tile(lin('#e2d8c2'), (len(P), 1)) * (.90 + .16 * fbm(P, 24))[:, None]; x = np.abs(P[:, 0]); bk = P[:, 1] > 0; br = np.where(bk, np.abs(x - .02 - .10 * ss(.22, .56, P[:, 2])), np.abs(x - .085)) < .015; c = np.where(br[:, None], lin('#3a2114'), c); return np.where((P[:, 2] < .10)[:, None], lin('#3c342c'), c)
    YNG = dict(w=1.02, l=1.02, nose=1.18, jaw=1.2, fat=.98, rosy=.5, brow='#3a2415', iris='#4f7286', bw=1.08, belly=.92, size=1.05, cloth=shirt, sleeve=lambda P: np.tile(lin('#e2d8c2'), (len(P), 1)) * (.92 + .12 * fbm(P, 30))[:, None], cuff='#d9a184', wear=young_wear, neck=1.22, arm=(.064, .054, .042))
    q = Person((0, 0), YNG); q.seat.parent = bt; q.seat.location = (-.02, -.30, .33); LG = [Leg(q.seat, s2, '#3c342c', '#2a2119', 1.02) for s2 in (-1, 1)]
    for l_ in LG: l_.set(1.28, 1.05)
    rod = Cord(26, .0125 * (1 - np.linspace(0, 1, 26)) + .0035, mat(rough=.4, spec=.4, tint=tuple(lin('#4a2410')))); line_ = Cord(60, .0036 if shot != 'under' else .006, mat(tint=(1., .93, .82), emit=.75, rough=.3)); LINE = line_.o
    def rodline(H, d0, pull, bend, P=None):       # the rod gives along its length, most at the tip
        d0 = d0 / np.linalg.norm(d0); pull = pull / np.linalg.norm(pull); p_ = H - d0 * .34; out = [p_]
        for k in range(1, 26): v = min(1, bend * (k / 25) ** 1.5); d = d0 * (1 - v) + pull * v; p_ = p_ + d / np.linalg.norm(d) * 2.95 / 25; out.append(p_)
        rod.set(A(out)); return out[-1]
if shot in ('fight', 'snap'):
    SNAP = 1.15 if shot == 'snap' else 99.; TN = np.linspace(0, 1, 60)
    def pose(t):
        u_ = t if shot == 'fight' else t + 3.2; hold = 1. if t < SNAP else 0.; a = t - SNAP; Q = V3(3.35 - .55 * math.sin(u_ * .8) + .09 * math.sin(u_ * 5.1), 2.7 + .5 * math.sin(u_ * .7), 0); jerk = .5 + .5 * math.sin(u_ * 7.3) * math.sin(u_ * 2.1 + 1)
        if a > 0: Q = pose.Q
        else: pose.Q = Q
        deep = E3(.35, 1.05, t) if shot == 'snap' else 0.; fall = 0. if a < 0 else (1 - math.cos(min(1, a / .30) * math.pi)) / 2; up = E3(1.35, 2.5, a) if a > 0 else 0.; rock = 0. if a < 0 else math.exp(-a * .9) * math.sin(a * 6.2)
        bt.rotation_euler = (.030 * hold + .02 * math.sin(u_ * 2.3) + .05 * rock, .035 * hold * (1 + deep) + .02 * math.sin(u_ * 1.7) + .07 * rock, -.10 - .05 * math.sin(u_ * .62) * hold); bt.location = (.05 * u_ if a < 0 else .05 * (SNAP + 3.2), .06 * min(u_, SNAP + 3.2), -.02 - .02 * hold + .012 * math.sin(u_ * 2.9))
        lean = -.30 - .10 * jerk + .52 * deep if a < 0 else (.22 * (1 - fall) - .74 * fall) * (1 - up) - .12 * up; q.seat.rotation_euler = (0, 0, math.pi - .30 * hold - .12); q.hip.rotation_euler = (lean, .06 * hold, 0); q.hip.location = (0, 0, .03 * hold)
        q.hd.rotation_euler = (-.05 - .30 * lean - .15 * up, 0, -.12 * hold); kick = fall * (1 - up)
        for l_, s_ in zip(LG, (-1, 1)): l_.set(1.28 + .55 * kick + .05 * s_ * kick, 1.05 - .75 * kick)
        hy = -.30 - .07 * deep; q.reach(-1, (-.20 - .08 * fall, hy, .36 + .20 * fall * (1 - up) + .06 * up), True, -.3); q.reach(1, (.02 - .02 * hold + .34 * kick, hy - .09 * hold, .33 + .24 * kick - .10 * up), True if hold else False, -.3)
        H = handworld(q, -1); ring_ = [(Q[0], Q[1], -1 + k * .5, .030) for k in range(0, 14)] if a < 0 else [(Q[0], Q[1], SNAP - .5, .04), (Q[0], Q[1], SNAP, .10), (Q[0] - .3, Q[1] + .2, SNAP + .22, .05)]; ring_ += [(.3, .4, SNAP + .25, .05), (.3, .4, SNAP + .8, .035)]
        d0 = lerp(V3(.34, .42, .86), V3(.62, .50, .52), deep) if a < 0 else V3(.40, .40, .82); tgt = Q - H; dn = V3(tgt[0], tgt[1], tgt[2] - 3.2)
        b_ = .92 + .14 * jerk * (1 - deep) + .40 * deep if a < 0 else -.34 * math.exp(-a * 4.2) * math.cos(a * 25) if a < 1.6 else 0.
        tip = rodline(H, d0, dn, b_) if b_ >= 0 else rodline(H, d0, -dn, -b_)
        if a < 0: line_.set(tip + (Q - tip) * TN[:, None])
        else:                                # it flies back over him and settles on the water
            fl = min(1, a / .55); L0 = tip + (pose.tip0 - tip) * 0; far = lerp(Q, tip + V3(-1.5, -.2, .75), E3(0, .42, a)); far = lerp(far, V3(tip[0] - .55, tip[1] + .15, .02), E3(.42, 1.7, a)); W_ = math.sin(math.pi * fl) * .55 + .16 * math.exp(-a) ; P = tip + (far - tip) * TN[:, None]
            env_ = np.sin(np.pi * TN) ; P = P + np.stack([.55 * W_ * np.sin(TN * 9 + a * 5) * env_, .3 * W_ * np.cos(TN * 7) * env_, .55 * W_ * np.sin(TN * 7.5 - a * 6 + 1) * env_ - .25 * E3(.4, 1.6, a) * env_], -1); P[:, 2] = np.maximum(P[:, 2], .02); line_.set(P)
        pose.tip0 = tip; water(t, ring_); z = t * .02; look((-.95 + z, -3.55, 1.34), (.92 + z, 2.0, 1.10), 31)
# --- From above: a shadow half as long as the boat, with something red in its mouth ----------------------------
if shot == 'under':
    import re; src = open(ROOT + '/tools/render/fmv.html').read()
    arr = lambda n: A([float(v) for v in re.search(n + r'\[33\]=float\[33\]\(([^)]*)\)', src).group(1).split(',')]); WID, TOPA, BOTA = arr('WID'), arr('TOP'), arr('BOT'); LEN = 2.0; ns_ = 65; sv = np.linspace(0, 1, ns_); wd = np.interp(sv, np.linspace(0, 1, 33), WID) * 1.18; hh = np.interp(sv, np.linspace(0, 1, 33), TOPA - BOTA) * .5; ph = np.arange(14) / 14 * 2 * np.pi
    dark = mat(tint=(.0016, .0065, .0075), emit=1, rough=1, spec=0); F = [(i * 14 + j, i * 14 + (j + 1) % 14, (i + 1) * 14 + (j + 1) % 14, (i + 1) * 14 + j) for i in range(ns_ - 1) for j in range(14)]; fish = obj(np.random.rand(ns_ * 14, 3), F, dark); fins = obj(np.random.rand(4 * 5 + 6, 3), [(i * 5, i * 5 + 1, i * 5 + 2, i * 5 + 3, i * 5 + 4) for i in range(4)] + [(20, 21, 22, 23, 24, 25)], dark, None, None, False)
    red = ball((0, 0, 0), (.045, .020, .012), mat(tint=(.75, .035, .02), emit=1.5, rough=.3), None)
    def spine(s, t):                         # where she is, s from the nose to the tail
        k = t / 3.; hx = lerp((2.35, 1.95), (-2.35, -.15), k); d = V3(-4.7, -2.1) / math.hypot(4.7, 2.1); nrm = V3(-d[1], d[0]); s = np.asarray(s)[:, None]; return hx - d * s * LEN + nrm * (.035 + .13 * s ** 1.6) * np.sin(6.2 * s - t * 7.5 + .6) * 1.1 + nrm * .5 * np.sin((k - s * .25) * 2.6)
    def pose(t):
        S_ = spine(sv, t); dS = np.gradient(S_, axis=0); dS /= np.linalg.norm(dS, axis=1)[:, None]; nr = np.stack([-dS[:, 1], dS[:, 0]], -1); D_ = -.62
        setco(fish, np.concatenate([np.c_[S_[i] + nr[i] * np.cos(ph)[:, None] * wd[i] * LEN, D_ + np.sin(ph) * hh[i] * LEN * .8] for i in range(ns_)])); fv = []
        for at, ln in ((.255, .115), (.545, .10)):
            for sd in (-1, 1): i = int(at * (ns_ - 1)); b_ = S_[i] + nr[i] * sd * wd[i] * LEN * .8; bk = dS[i]; o_ = nr[i] * sd; w_ = 1 + .12 * math.sin(t * 6 + at * 9 + sd); fv += [b_ - bk * .05, b_ + o_ * ln * LEN * .62 * w_ + bk * .06, b_ + o_ * ln * LEN * .78 * w_ + bk * .13, b_ + o_ * ln * LEN * .50 * w_ + bk * .19, b_ + bk * .07]
        i = ns_ - 5; b_ = S_[i]; bk = dS[-1]; o_ = nr[-1]; fv += [b_ - o_ * .03, b_ + bk * .16 - o_ * .055, b_ + bk * .27 - o_ * .045, b_ + bk * .27 + o_ * .045, b_ + bk * .16 + o_ * .055, b_ + o_ * .03]; setco(fins, [(x_, y_, D_ - .02) for x_, y_ in fv])
        nose = S_[0] + nr[0] * .05 - dS[0] * .02; red.location = (nose[0], nose[1], D_ + .10); red.rotation_euler = (0, 0, math.atan2(dS[0][1], dS[0][0]) + .5)
        go = E3(.5, 2.2, t); jk = math.sin(t * 9) * .02; bt.rotation_euler = (.02 * math.sin(t * 2.3), .04 + .07 * go + jk * .4, .10 - .16 * go); q.seat.rotation_euler = (0, 0, math.pi - .62 - .22 * go); q.hip.rotation_euler = (.16 + .12 * go + jk, .0, 0); q.hd.rotation_euler = (.30, 0, .10 - .5 * go)
        q.reach(-1, (-.16, -.34, .40 - .05 * go), True, -.3); q.reach(1, (.04, -.42, .34 - .05 * go), True, -.3); H = handworld(q, -1); tg = V3(nose[0], nose[1], D_)
        tip = rodline(H, V3(.62, .46 - .10 * go, .66), V3(.25 - .32 * go, .20 - .22 * go, -1.), .70 + .20 * go + jk); a_ = tg - tip; ent = tip + a_ * min(.5, max(.05, tip[2]) / max(.2, tip[2] - D_)); ent = V3(max(ent[0], tip[0] - .16), max(ent[1], tip[1] - .10), 0.); line_.rad = np.r_[np.full(14, .0055), np.full(46, .0036)]
        k1 = np.linspace(0, 1, 14)[:, None]; k2 = np.linspace(0, 1, 47)[1:, None]; wet = ent + (tg - ent) * k2; wet[:, 2] = D_ * np.minimum(1, k2[:, 0] * 2.6); line_.set(np.concatenate([tip + (ent - tip) * k1, wet])); pose.tip = tip
        water(t, [(ent[0], ent[1], t - .45, .012), (ent[0], ent[1], t - .9, .010)]); look((.35 - .12 * t, -.35, 6.3), (.12 - .04 * t, .62, 0), 34)
# --- And then he laughs: the line in his hands, as in the photograph -------------------------------------------------
if shot == 'laugh':
    line2 = Cord(24, .0014, mat(tint=(1., .93, .82), emit=.75, rough=.3)); line_.sp.points.foreach_set('radius', np.full(60, .0014, np.float32)); line_.rad = np.full(60, .0014); rod.o.hide_render = True; light('AREA', (-.8, 2.6, 1.9), (0, -.3, 1.0), 34, (1, .78, .55), .8); sc.view_settings.exposure = .16
    def pose(t):
        see = E3(.15, .8, t); lift = E3(1.0, 1.9, t); la = E3(1.55, 2.3, t); ha = (.5 + .5 * math.sin((t - 1.6) * 15.5)) * la; rock = math.exp(-t * .5) * math.sin(t * 3.2 + 1)
        bt.rotation_euler = (.012 * rock, .035 * rock, .0); bt.location = (0, 0, .01 * math.sin(t * 2.1)); q.seat.rotation_euler = (0, 0, math.pi); q.hip.rotation_euler = (.05 * (1 - la) - .13 * la - .020 * ha, -.05 * la, 0); q.hip.location = (0, 0, .005 * ha)
        q.hd.rotation_euler = (.30 * (1 - lift) - .10 * lift - .13 * la - .045 * ha, .16 * la, (.10 * (1 - lift) + .30 * lift) * (1 - la) - .06 * la); blink = math.exp(-((t - .75) / .06) ** 2)
        q.head.mood(.10 + .10 * see * (1 - la) + la * (.52 + .36 * ha), .05 + .95 * la, max(blink, .30 * (1 - see) + .58 * la), (0, .15 * (1 - lift)), .8 * see * (1 - la))
        for l_ in LG: l_.set(1.28, 1.05)
        q.reach(-1, tuple(lerp((-.10, -.36, .40), (-.285, -.27, .815), lift) + V3(0, 0, .010) * ha), True, -.15 - .35 * lift, .3 * lift); q.reach(1, tuple(lerp((.09, -.35, .38), (.085, -.30, .46), lift)), True, -.2)
        R_, L__ = handworld(q, -1), handworld(q, 1); tt = np.linspace(0, 1, 60)[:, None]; sw = .03 * math.sin(t * 5) * lift; e1 = R_ + V3(-.055 + sw, .02, -.24 - .02 * lift); P = R_ * (1 - tt) + e1 * tt + V3(1, 0, 0) * (.035 * np.sin(tt * 5.5)); line_.set(P)
        t2 = np.linspace(0, 1, 24)[:, None]; e2 = L__ + V3(-.10 - sw, .05, .13 * lift + .04); line2.set(L__ * (1 - t2) + e2 * t2 + V3(1, 0, 0) * (-.030 * np.sin(t2 * 4)) ); water(t, []); z = E3(0, 4.4, t); look(lerp((-.03, 1.46, 1.16), (-.03, 1.32, 1.17), z), (.02, -.30, 1.055), 36)
# --- Out of the photograph and back to her --------------------------------------------------------------------------------
if shot in ('photo', 'letter'):
    BG.inputs[0].default_value = (.4, .46, .55, 1); BG.inputs[1].default_value = .3; sc.view_settings.exposure = .85
    light('SUN', (-3.6, -5.2, 3.2), (-.6, 2.4, 1.3), 3.0, (1, .84, .62), .03); light('AREA', (-.2, -2.3, 1.7), (-.4, 1.5, 1.2), 60, (.85, .92, 1.), 1.0); q = Person((0, 0), LINDA); q.seat.location = (-.66, .50, .90); q.seat.rotation_euler = (0, 0, math.pi); cam.dof.use_dof = True
    l = paperquad('letter', (0, 0, 0), .145, .185, 0, .008); l.parent = q.seat
def bez(p, t): a, b, c_, d = [A(v, float) for v in p]; return a * (1 - t) ** 3 + 3 * b * t * (1 - t) ** 2 + 3 * c_ * t * t * (1 - t) + d * t ** 3
if shot == 'photo':
    def pose(t):
        k = E3(.9, 4.6, t); up = E3(3.7, 4.8, t); q.hip.rotation_euler = (.01 * math.sin(t * 1.6), 0, 0); q.hd.rotation_euler = (.02 + .16 * up, 0, -.12 - .10 * up); q.reach(1, (.18, -.12, .06), False)
        h = lerp((-.24, -.20, .13), (-.27, -.38, .44), up); q.reach(-1, tuple(h), True, .2); l.location = h + V3(.045, -.005, .10); l.rotation_euler = (1.12, .06, math.pi)
        look(bez([(-.70, 1.845, 1.655), (-.62, 1.0, 1.66), (.10, .6, 1.70), (-.22, -.42, 1.76)], k), lerp((-.70, 2.5, 1.655), (-.50, 2.5, 1.42), k), 37); cam.dof.focus_distance = .63 * (1 - k) + 2.6 * k; cam.dof.aperture_fstop = 9
if shot == 'letter':
    def pose(t):
        dn = E3(4.8, 5.8, t); q.hip.rotation_euler = (.008 * math.sin(t * 1.6), 0, 0); q.hd.rotation_euler = (.24 - .22 * dn, 0, -.10); h = lerp((-.215, -.39, .465), (-.215, -.36, .20), dn) + V3(.003 * math.sin(t * 2.3), 0, .003 * math.sin(t * 1.7)); q.reach(-1, tuple(h), True, .2); q.reach(1, (.18, -.12, .06), False)
        l.location = h + V3(.045, -.005, .115); l.rotation_euler = (1.12, .05, math.pi); look((-.42, .39, 1.70), lerp((-.52, 1.05, 1.415), (-.565, 1.05, 1.61), E3(4.8, 5.8, t)), 34); cam.dof.focus_distance = .52 + 1.7 * E3(4.8, 5.6, t); cam.dof.aperture_fstop = 5.6

film = []; tmp = OUTF + '.png'
for f in range(FR[0], FR[1] + 1, FR[2]):
    if shot == 'snap' and f == FR[0]: [pose(a / FPS) for a in range(0, f)] if f > 0 else pose(0.)
    pose(f / FPS); c.seed = f; r.filepath = tmp; bpy.ops.render.render(write_still=True); im = bpy.data.images.load(tmp); q_ = np.empty(320 * 176 * 4, np.float32); im.pixels.foreach_get(q_); film.append((q_.reshape(176, 320, 4)[::-1, :, :3] * 255 + .5).astype(np.uint8)); bpy.data.images.remove(im)
os.remove(tmp); np.concatenate(film).tofile(OUTF); print('CLIP', shot, len(film))
