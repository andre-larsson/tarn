# The room she walks around in, and the table that is laid in it.
from kit import *
import json, os
ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', '..')); T = ROOT + '/assets-src/raw/'; OUT = ROOT + '/assets-src/render/feast/'; TEXN = ['t_plaster', 't_floor', 't_rug', 't_plank', 'i_photo', 't_bark', 't_redwall', 'f_pike']
def pikepng():                   # the stuffed pike, cut out of its magenta background
    p = OUT + 'pike.png'
    if not os.path.exists(p):
        im = bpy.data.images.load(T + 'f_pike.png'); w, h = im.size; q = np.empty(w * h * 4, np.float32); im.pixels.foreach_get(q); q = q.reshape(-1, 4); q[:, 3] = np.minimum(q[:, 0], q[:, 2]) - q[:, 1] < .031; o = bpy.data.images.new('pike', w, h, alpha=True); o.pixels.foreach_set(q.ravel()); o.filepath_raw = p; o.file_format = 'PNG'; o.save()
    return p
def room():
    photo = empty(None, (-.7, 2.5, 1.88)); fire = []
    for b in json.load(open(OUT + 'room.json')):
        x0, y0, z0, x1, y1, z1, t, s, r, g, bl, grp, e = b
        if grp in (3, 4): continue                        # desk and chair stand behind the camera
        t = int(t); C = [(x0, z0, y0), (x1, z0, y0), (x1, z1, y0), (x0, z1, y0), (x0, z0, y1), (x1, z0, y1), (x1, z1, y1), (x0, z1, y1)]; F = [(0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (2, 3, 7, 6), (1, 2, 6, 5), (3, 0, 4, 7)]; ax = [2, 2, 1, 1, 0, 0]; uv = []
        for f, n in zip(F, ax):
            for i in f:
                X, Zz, Y = C[i]; k = s
                if t in (4, 7) or (t == 2 and s == 1): q = ((X - x0) / (x1 - x0), (Y - y0) / max(y1 - y0, 1e-6), (Zz - z0) / (z1 - z0)); u = (q[2], q[0]) if n == 2 else (q[0], q[1]); u = (u[0], .1 + u[1] * .8) if t == 7 else u
                else: u = (X * k, Zz * k) if n == 2 else (Zz * k, Y * k) if n == 0 else (X * k, Y * k); u = u[::-1] if t == 3 and x1 - x0 < z1 - z0 and n == 2 else u
                uv.append(u)
        col = (r, g, bl)
        if e == 1: m = mat(tint=(.006, .012, .035), emit=1, rough=1, spec=0)
        elif e == 2: m = mat(tint=(1, .34, .07), emit=5, rough=1)
        elif e == 3: m = mat(tint=(1, .6, .3), emit=8)
        elif t == 7: m = mat(tex=pikepng(), rough=.3, spec=.5)
        elif t >= 0: m = mat(tex=T + TEXN[t] + '.png', tint=col, rough=.9 if t != 1 else .5, spec=.2, bump=.5 if t in (0, 2) else None)
        else: m = mat(tint=col, rough=.6, spec=.3)
        P = A(C, float); o = obj(P, F, m, None, None, False, uv, 'box')
        if t == 4 or (abs(x0 + 1.06) < .001 and abs(y0 - 1.19) < .001): P -= A([-.7, 2.5, 1.88]); o.data.vertices.foreach_set('co', P.astype(np.float32).ravel()); o.data.update(); o.parent = photo
    obj(*lathe([(0, 0), (.006, 0), (.006, .03), (0, .03)], 8), mat(tint=(.05, .05, .05), metal=1, rough=.4)).matrix_world = Matrix.Translation((-.7, 2.5, 1.90)) @ Matrix.Rotation(math.pi / 2, 4, 'X')
    return photo
TOP = .75
def cloth(cx=0., cy=.22, w=2.75, d=1.0):
    nx, ny = 560, 250; u = np.linspace(-w / 2 - .22, w / 2 + .22, nx); v = np.linspace(-d / 2 - .22, d / 2 + .22, ny); U, Vv = np.meshgrid(u, v, indexing='ij'); ox = np.maximum(np.abs(U) - w / 2, 0); oy = np.maximum(np.abs(Vv) - d / 2, 0)
    f = .012 * np.sin(U * 21) * ss(0, .15, oy) + .012 * np.sin(Vv * 23) * ss(0, .15, ox); X = np.sign(U) * (np.minimum(np.abs(U), w / 2) + .03 * ss(0, .05, ox)) + cx; Y = np.sign(Vv) * (np.minimum(np.abs(Vv), d / 2) + .03 * ss(0, .05, oy)) + cy + np.sign(Vv) * f; X = X + f * (ox > 0); Zz = TOP - ox - oy
    P = np.stack([X, Y, Zz], -1).reshape(-1, 3); a, b = np.abs(U).ravel(), np.abs(Vv).ravel(); st = np.zeros(len(P))
    for e, c in ((d / 2 + .10, b), (w / 2 + .10, a)):
        for o, h in ((0, .016), (-.035, .006), (.035, .006)): st = np.maximum(st, np.abs(c - e - o) < h)
    st = np.maximum(st, sum((np.abs(np.abs(U.ravel()) - .98 - o) < h) for o, h in ((0, .014), (-.03, .005), (.03, .005)))); wv = .93 + .07 * ((np.floor(U.ravel() * 260) + np.floor(Vv.ravel() * 260)) % 2); C = mix(np.tile(lin('#e2d6c4'), (len(P), 1)), lin('#9c2320'), st * .85) * wv[:, None]; I = np.arange(nx * ny).reshape(nx, ny); F = np.stack([I[:-1, :-1], I[1:, :-1], I[1:, 1:], I[:-1, 1:]], -1).reshape(-1, 4); obj(P, F, mat(rough=.9, spec=.1), C)
CHINA = dict(rough=.12, spec=.7)
def put(o, x, y, z=TOP + .001, r=0): o.location = (x, y, z); o.rotation_euler = (0, 0, r); return o
def ring(c, k, a, b): return lambda P: mix(np.tile(lin(c), (len(P), 1)), lin(k), ((P[:, 2] > a) & (P[:, 2] < b)) * 1.)
def plate(x, y, r=.115): put(obj(*lathe(fine([(0, .004), (r * .6, .004), (r * .68, .008), (r, .020), (r + .002, .022), (r, .023), (r * .66, .012), (r * .6, .009), (0, .009)])), mat(**CHINA), lambda P: mix(np.tile(lin('#e9e4d8'), (len(P), 1)), lin('#3a5a94'), (np.abs(np.hypot(P[:, 0], P[:, 1]) - r * .93) < .004) * 1.)), x, y)
def bowl(x, y, r=.15, h=.1): put(obj(*lathe(fine([(0, 0), (r * .5, 0), (r * .52, .008), (r * .85, h * .5), (r, h), (r - .006, h), (r * .8, h * .5), (r * .45, .014), (0, .014)])), mat(**CHINA), ring('#ebe5d8', '#34548f', h * .80, h * .90)), x, y)
def potatoes(x, y, z, n, R, seed=1):
    g = np.random.default_rng(seed)
    for i in range(n):
        a = i * 2.4; q = R * math.sqrt(i / n); r = .030 + .007 * g.random(); V, F = lathe([(math.sin(t), -math.cos(t)) for t in np.linspace(0, np.pi, 18)], 30); V = V * A([r * 1.2, r, r * .95]); V = V * (1 + .16 * (noise(V + i, 38) - .5))[:, None]; V = V @ A(Matrix.Rotation(g.random() * 6, 3, 'Z') @ Matrix.Rotation(g.random(), 3, 'X'))
        obj(V + A([x + q * math.cos(a), y + q * math.sin(a), z + .055 * (1 - q / R) + .01 * g.random()]), F, mat(rough=.3, spec=.5), lambda P: mix(mix(np.tile(lin('#e3bd55'), (len(P), 1)), lin('#c08e2e'), noise(P, 70)), lin('#3f6a1e'), ss(.70, .74, noise(P, 330)) * (P[:, 2] > z + .01)))
def dill(x, y, z, n=26, r=.05, seed=2):
    g = np.random.default_rng(seed); ps = []
    for i in range(n): a = g.random() * 6.28; b = .3 + g.random() * .9; L = r * (.5 + g.random() * .6); p = A([math.cos(a) * math.cos(b), math.sin(a) * math.cos(b), math.sin(b)]) * L; ps.append(p)
    def fn(P):
        d = np.full(P.shape[:-1], 9.)
        for p in ps: d = np.minimum(d, cap(P, (0, 0, 0), p, .0014, .0030))
        return d
    V, F = mc(fn, (-r * 1.2,) * 2 + (-.004,), (r * 1.2,) * 3, .002); obj(V + A([x, y, z]), F, mat(rough=.7, spec=.2), lambda P: mix(np.tile(lin('#4f7a22'), (len(P), 1)), lin('#24400f'), noise(P, 300)))
def fillet(x, y, z, L, a, tip=0., seed=0):
    def fn(P): t = np.clip(P[..., 0] / L, -1, 1); w = .030 * np.sqrt(np.maximum(1e-4, 1 - np.abs(t) ** 2.4)) * (1 - .25 * t); return (np.sqrt((P[..., 1] / w) ** 2 + ((P[..., 2] - .012 * t * t) / (.011 * (w / .03) + .001)) ** 2) - 1) * .009 + (noise(P + seed, 170) - .5) * .004
    V, F = mc(fn, (-L * 1.02, -.04, -.02), (L * 1.02, .04, .035), .0028); C = lambda P: mix(mix(np.tile(lin('#b06a22'), (len(P), 1)), lin('#6b3310'), ss(.35, .7, fbm(P + seed, 55))), lin('#3b2a22'), ss(.012, .002, np.abs(P[:, 1])) * .55); o = obj(V, F, mat(rough=.45, spec=.4), C); o.location = (x, y, z); o.rotation_euler = (tip, 0, a)
def platter(x, y):
    V, F = lathe(fine([(0, .004), (.13, .004), (.17, .014), (.205, .030), (.208, .033), (.2, .034), (.165, .020), (.125, .011), (0, .011)])); o = obj(V * A([1.35, .72, 1]), F, mat(**CHINA), lambda P: mix(np.tile(lin('#e9e4d8'), (len(P), 1)), lin('#3a5a94'), (np.abs(np.hypot(P[:, 0] / 1.35, P[:, 1] / .72) - .193) < .004) * 1.)); put(o, x, y)
    for i in range(9): fillet(x - .16 + .04 * i, y + .006 * (i % 3 - 1), TOP + .030 + .011 * (i % 2) + .004 * (i % 3), .092, 1.05 + .1 * math.sin(i * 2), .22, i)
    for i, (dx, dy) in enumerate(((-.225, .03), (.225, -.03))): dill(x + dx, y + dy, TOP + .02, seed=i + 3)
    for dx, dy, r in ((-.17, -.085, .4), (-.11, -.108, -.2), (.16, -.09, .9)): lemon(x + dx, y + dy, TOP + .03, r)
def lemon(x, y, z, r):
    def fn(P): return smax(np.linalg.norm(P * A([1, 1, 1]), axis=-1) - .030, smax(-P[..., 2] * .5 + P[..., 1] * .86, -P[..., 2] * .5 - P[..., 1] * .86, .001), .001)
    V, F = mc(fn, (-.033, -.033, -.004), (.033, .033, .033), .002); C = lambda P: mix(np.tile(lin('#f0cf4a'), (len(P), 1)), lin('#e3a90f'), (np.linalg.norm(P, axis=1) > .0275) * 1.); V[:, 2] = V[:, 2] * -1; o = obj(V, F, mat(rough=.3, spec=.5), C); o.location = (x, y, z + .022); o.rotation_euler = (0, 0, r)
def sill(x, y, sauce, bits, rings=None, seed=0):
    r, h = .082, .062; put(obj(*lathe([(0, 0), (.04, 0), (.046, .005), (r * .86, h * .5), (r, h), (r - .004, h), (r * .82, h * .5), (.038, .009), (0, .009)]), mat(glass=1, tint=(1, 1, 1), rough=.02)), x, y); g = np.random.default_rng(seed)
    V, F = lathe([(0, .011), (.034, .011), (r * .79, h * .5), (r * .88, h * .78), (r * .6, h * .84), (r * .3, h * .86), (0, h * .86)]); V[:, 2] += (noise(V, 60) - .5) * .008 * (V[:, 2] > h * .6); put(obj(V, F, mat(rough=.22, spec=.5), lambda P: mix(np.tile(lin(sauce), (len(P), 1)), lin(sauce) * .55, noise(P, 90))), x, y)
    for i in range(7):
        a, q = i * 2.4, .016 + .007 * i; R = Matrix.Rotation(g.random() * 6, 3, 'Z') @ Matrix.Rotation((g.random() - .5) * 1.2, 3, 'X'); V, F = mc(lambda P: np.max(np.abs(P) / A([.013, .009, .005]), axis=-1) * .006 - .006 + 0 * P[..., 0], (-.02, -.014, -.009), (.02, .014, .009), .002); obj(V @ A(R) + A([x + q * math.cos(a), y + q * math.sin(a), TOP + h * .92]), F, mat(rough=.2, spec=.6), lambda P: mix(np.tile(lin('#aab0bc'), (len(P), 1)), lin(sauce), noise(P, 160) * .5))
    if rings:
        for i in range(6):
            a = i * 1.9; t = np.linspace(0, 2 * np.pi, 13); c = A([x + .04 * math.cos(a), y + .04 * math.sin(a), TOP + h * 1.0]); V, F = mc(lambda P: tube(P, [(.014 * math.cos(k), .014 * math.sin(k), 0) for k in t], .0025), (-.018, -.018, -.004), (.018, .018, .004), .0016); obj(V @ A(Matrix.Rotation(.5, 3, 'X') @ Matrix.Rotation(i, 3, 'Z')) + c, F, mat(rough=.2, spec=.6), rings)
    o = obj(*mc(lambda P: smin(ell(P, (0, 0, 0), (.012, .018, .004)), cap(P, (0, .012, 0), (0, .11, .06), .0028), .004), (-.02, -.03, -.01), (.02, .12, .07), .002), mat(metal=1, tint=(.75, .72, .66), rough=.2)); o.location = (x + .02, y + .01, TOP + h * .85); o.rotation_euler = (0, 0, -.7)
def snaps(x, y, tint, level=.62):
    r, h = .032, .135; put(obj(*lathe([(0, 0), (r, 0), (r, h), (r * .8, h + .018), (.0125, h + .038), (.0125, h + .072), (.015, h + .074), (.015, h + .080), (.0095, h + .080), (.0095, h + .036), (r * .72, h + .014), (r - .0035, h - .002), (r - .0035, .006), (0, .006)]), mat(glass=1, tint=(1, 1, 1), rough=.01)), x, y)
    if level: put(obj(*lathe([(0, .0075), (r - .005, .0075), (r - .005, h * level), (0, h * level)]), mat(glass=1, tint=tint, rough=0, ior=1.33, emit=.10)), x, y)
    put(obj(*lathe([(0, .0), (.0095, 0), (.0135, .022), (.0135, .034), (0, .034)]), mat(tint=tuple(lin('#a87b46')), rough=.9)), x, y, TOP + h + .062)
def beer(x, y): put(obj(*lathe([(0, 0), (.031, 0), (.032, .004), (.032, .13), (.027, .158), (.014, .19), (.0128, .225), (.0145, .227), (.0145, .236), (0, .236)]), mat(tint=(.020, .006, .002), rough=.05, spec=.9)), x, y)
CANDLES = []
def candle(x, y, h=.13):
    V, F = lathe([(0, 0), (.052, 0), (.055, .004), (.05, .010), (.02, .013), (.013, .02), (.013, .032), (.019, .038), (.019, .056), (0, .056)]); put(obj(V, F, mat(metal=1, tint=tuple(lin('#b98a3c')), rough=.22)), x, y)
    z = TOP + .05; put(obj(*lathe([(0, 0), (.0125, 0), (.0122, h), (.010, h + .001), (0, h - .003)]), mat(rough=.5, spec=.4), lambda P: mix(np.tile(lin('#e8dcc0'), (len(P), 1)), A([1., .62, .25]), ss(h - .05, h, P[:, 2]) * .8)), x, y, z)
    f = obj(*lathe([(0, 0), (.0045, .006), (.0068, .015), (.0052, .028), (.0022, .042), (0, .052)], 16), mat(tint=(1, .62, .2), emit=16)); put(f, x, y, z + h + .003); f.visible_shadow = False
    l = bpy.data.lights.new('candle', 'POINT'); l.energy = 3.2; l.color = (1, .55, .22); l.shadow_soft_size = .015; o = bpy.data.objects.new('candle', l); bpy.context.collection.objects.link(o); o.location = (x, y, z + h + .035); CANDLES.append((f, l))
def snapsglass(parent=None):
    obj(*lathe([(0, -.052), (.024, -.052), (.024, -.049), (.005, -.044), (.0035, .012), (.008, .022), (.023, .082), (.0215, .082), (.0068, .025), (0, .025)], 28), mat(glass=1, tint=(1, 1, 1), rough=.01), None, parent); return obj(*lathe([(0, .0265), (.0062, .0265), (.0185, .070), (0, .070)], 28), mat(glass=1, tint=(.98, .97, .9), rough=0, ior=1.33), None, parent)
def chair(x, y):
    m = mat(tint=tuple(lin('#4b3524')), rough=.6)
    for q in (-1, 1): obj(*mc(lambda P: tube(P, [(q * .19, 0, .0), (q * .18, .03, .95)], .017), (-.24, -.04, -.02), (.24, .07, .98), .008), m, None, empty(None, (x, y, 0)))
    for z in (.62, .76, .90): obj(*mc(lambda P: np.max(np.abs(P - A([0, .025, z])) / A([.18, .008, .03]), axis=-1) * .008 - .008, (-.2, 0, z - .05), (.2, .05, z + .05), .006), m, None, empty(None, (x, y, 0)))

# --- What was brought, and what was made of the eel -----------------------------------------
def disc(V, C, m, x, y, z, r=0, tip=0): o = obj(*V, m, C); o.location = (x, y, z); o.rotation_euler = (tip, 0, r); return o
def two(a, b, f, lo=.35, hi=.7): return lambda P: mix(np.tile(lin(a), (len(P), 1)), lin(b), ss(lo, hi, fbm(P, f)))
def board(x, y, w, d, r=0):
    V, F = mc(lambda P: np.maximum(np.maximum(np.abs(P[..., 0]) - w, np.abs(P[..., 1]) - d), np.abs(P[..., 2]) - .007) * .8 - .004, (-w - .02, -d - .02, -.02), (w + .02, d + .02, .02), .005); disc((V, F), lambda P: mix(np.tile(lin('#7a4a26'), (len(P), 1)), lin('#4a2a14'), noise(P * A([8, 60, 8]), 1)), mat(rough=.6, spec=.3), x, y, TOP + .012, r)
def flounder(x, y, r):
    def fn(P): t = np.clip(P[..., 0] / .135, -1, 1); w = .070 * np.sqrt(np.maximum(1e-4, 1 - np.abs(t) ** 2.1)); body = (np.sqrt((P[..., 1] / w) ** 2 + (P[..., 2] / .013) ** 2) - 1) * .010; fin = np.maximum(np.abs(P[..., 1]) - w * 1.3 - .003 * np.sin(P[..., 0] * 420), np.abs(P[..., 2]) - .0022); tail = smax(np.abs(P[..., 1]) - .012 - (P[..., 0] - .12) * .55, np.maximum(np.abs(P[..., 0] - .155) - .03, np.abs(P[..., 2]) - .003), .004); return smin(smin(body, fin, .008), tail, .008) + (noise(P, 140) - .5) * .002
    disc(mc(fn, (-.15, -.11, -.02), (.2, .11, .02), .003), two('#c07a1e', '#6a3a10', 40), mat(rough=.28, spec=.6), x, y, TOP + .036, r); board(x, y, .19, .10, r)
def crisp(x, y, n=6):
    for i in range(n): V, F = lathe(fine([(.017, 0), (.105, 0), (.107, .004), (.105, .008), (.017, .008), (.017, 0)], .006), 60); V[:, 2] += (noise(V + i, 55) - .5) * .006 + (V[:, 2] > .004) * .0015 * np.sin(V[:, 0] * 520) * np.sin(V[:, 1] * 520); disc((V, F), two('#b98a55', '#6e4522', 70), mat(rough=.9, spec=.1), x + .006 * math.sin(i * 3), y + .006 * math.cos(i * 2), TOP + .002 + .0105 * i, i)
def straw(x, y, w, d, z, n, seed=5):
    g = np.random.default_rng(seed); V, F = [], []
    for i in range(n):
        a = g.normal(0, .45); L = w * (.5 + .5 * g.random()); u = A([math.cos(a), math.sin(a), 0]) * L; v = A([-math.sin(a), math.cos(a), 0]) * .0016; c = A([(g.random() - .5) * w * .8, (g.random() - .5) * 2 * d, .003 + .010 * g.random()]); k = len(V); up = A([0, 0, .0022])
        for e in (-1, 1): V += [c + u * e + v, c + u * e + up, c + u * e - v]
        F += [(k, k + 3, k + 4, k + 1), (k + 1, k + 4, k + 5, k + 2)]
    C = np.repeat(mix(np.tile(lin('#e2bd62'), (n, 1)), lin('#a87a2c'), g.random(n)), 6, 0); disc((A(V), F), lambda P: C, mat(rough=.7, spec=.2), x, y, z)
def eelbit(x, y, z, L, r0, r1, bend, C, m, r=0, seed=0):      # a length of eel: round, tapering, cut at the ends
    n, k = 34, 20; t = np.linspace(-1, 1, n); cx = t * L; cy = bend * np.sin(t * 2.6); V = []; a = np.linspace(0, 2 * np.pi, k, endpoint=False); ring_ = lambda i, q, dx=0: [(cx[i] + dx, cy[i] + q * math.cos(b), q * .9 * math.sin(b)) for b in a]; R = r0 + (r1 - r0) * (t + 1) / 2
    for i in range(n): V += ring_(i, R[i] * min(1, .86 + 6 * (1 - abs(t[i]))))
    V += ring_(0, R[0] * .80, -.0006) + ring_(n - 1, R[-1] * .80, .0006); F = [(i * k + j, i * k + (j + 1) % k, (i + 1) * k + (j + 1) % k, (i + 1) * k + j) for i in range(n - 1) for j in range(k)] + [(i * k + j, i * k + (j + 1) % k, e * k + (j + 1) % k, e * k + j) for i, e in ((0, n), (n - 1, n + 1)) for j in range(k)] + [tuple(range(e * k, e * k + k)) for e in (n, n + 1)]
    V = A(V); V *= (1 + .05 * (noise(V + seed, 120) - .5))[:, None]; col = C(V); col[n * k:] = lin('#e6cda2'); disc((V, F), lambda P: col, m, x, y, z + max(r0, r1) * .9, r)
SMOKED = dict(rough=.36, spec=.5)
def skin_c(P): return mix(mix(np.tile(lin('#7a4a1c'), (len(P), 1)), lin('#d08e38'), ss(.010, -.010, P[:, 2])), lin('#e0a848'), .45 * ss(.45, .7, fbm(P, 60)))
def wholeeel(x, y, z, r=0, cuts=4):                       # smoked, on the platter, the first slices cut
    n, k = 120, 22; t = np.linspace(0, 1, n); a = np.linspace(0, 2 * np.pi, k, endpoint=False); X = -.235 + .47 * t; Y = .035 * np.sin(t * 7.2); R = .0245 * np.sqrt(np.clip(t * 14, .1, 1)) * (1 - .72 * np.clip((t - .35) / .65, 0, 1) ** 1.3); V = A([(X[i], Y[i] + R[i] * math.cos(b), R[i] * .92 * math.sin(b)) for i in range(n) for b in a])
    c0 = [.30 + .055 * i for i in range(cuts)]; gone = lambda i: any(c < t[i] < c + .018 for c in c0); F = [(i * k + j, i * k + (j + 1) % k, (i + 1) * k + (j + 1) % k, (i + 1) * k + j) for i in range(n - 1) if not gone(i) for j in range(k)]
    disc((V, F), skin_c, mat(**SMOKED), x, y, z + .023, r)
    for c in c0:
        for e in (0, .021): q = int((c + e) * (n - 1)); W, G = lathe([(0, 0), (R[q] * .97, 0), (R[q] * .97, .001), (0, .001)], 20); W = W @ A(Matrix.Rotation(math.pi / 2, 3, 'Y')).T + A([X[q], Y[q], 0]); disc((W, G), '#e3c9a0', mat(rough=.4, spec=.4), x, y, z + .023, r)
def eelplatter(x, y):
    V, F = lathe(fine([(0, .004), (.13, .004), (.17, .014), (.205, .030), (.208, .033), (.2, .034), (.165, .020), (.125, .011), (0, .011)])); put(obj(V * A([1.35, .72, 1]), F, mat(**CHINA), lambda P: mix(np.tile(lin('#e9e4d8'), (len(P), 1)), lin('#3a5a94'), (np.abs(np.hypot(P[:, 0] / 1.35, P[:, 1] / .72) - .193) < .004) * 1.)), x, y); wholeeel(x, y, TOP + .014)
    for i, (dx, dy) in enumerate(((-.19, .075), (.21, -.05), (.05, .09))): dill(x + dx, y + dy, TOP + .02, seed=i + 3)
def pot(x, y, r=.13, h=.12):
    E = dict(rough=.12, spec=.7); put(obj(*lathe(fine([(0, 0), (r * .92, 0), (r, .012), (r, h), (r + .006, h + .004), (r - .003, h + .006), (r - .006, h), (r - .006, h * .6), (0, h * .6)])), mat(**E), ring('#ece6d6', '#23457f', h - .003, h + .02)), x, y)
    for q in (-1, 1): disc(mc(lambda P: tube(P, [(q * r, -.035, h * .8), (q * (r + .032), -.03, h * .84), (q * (r + .032), .03, h * .84), (q * r, .035, h * .8)], .0065), (min(q * (r - .02), q * (r + .05)), -.05, h * .6), (max(q * (r - .02), q * (r + .05)), .05, h), .004), '#23457f', mat(**E), x, y, TOP)
    z = h * .84; V, F = lathe(fine([(0, z), (r - .007, z)], .006), 60); V[:, 2] += (noise(V, 60) - .5) * .003; disc((V, F), lambda P: mix(mix(np.tile(lin('#c98f2c'), (len(P), 1)), lin('#8a5a14'), noise(P, 45)), lin('#3f6a1e'), ss(.72, .76, noise(P + 3, 240))), mat(rough=.08, spec=.8), x, y, TOP); g = np.random.default_rng(3)
    for i in range(17):
        a, q = i * 2.4, (r - .03) * math.sqrt(i / 17); c, s = [('#e0701a', (.013, .013, .005)), ('#e8cf80', (.013, .012, .010)), ('#d9c2a0', (.014, .011, .009))][i % 3]; V, F = mc(lambda P: ell(P, (0, 0, 0), s) if i % 3 == 0 else np.max(np.abs(P) / A(s), axis=-1) * .008 - .007, (-.02, -.02, -.015), (.02, .02, .015), .0025); disc((V, F), c, mat(rough=.3, spec=.5), x + q * math.cos(a), y + q * math.sin(a), TOP + z + .002, g.random() * 6, (g.random() - .5) * .8)
    disc(mc(lambda P: smin(smax(ell(P, (0, 0, 0), (.034, .034, .022)), P[..., 2] - .004, .002), cap(P, (0, .03, 0), (0, .15, .16), .0045), .006), (-.04, -.04, -.03), (.04, .17, .18), .004), None, mat(metal=1, tint=(.7, .68, .64), rough=.2), x + .03, y + .01, TOP + z + .014, -.6)
def mash(x, y, r=.045, seed=0):                            # potatoes in cream, with dill
    V, F = mc(lambda P: smax(ell(P, (0, 0, 0), (r, r * .9, .024)), -P[..., 2], .003) + (noise(P + seed, 95) - .5) * .016, (-r - .02, -r - .02, -.004), (r + .02, r + .02, .04), .003); disc((V, F), lambda P: mix(mix(np.tile(lin('#efe0b0'), (len(P), 1)), lin('#d6bd78'), noise(P, 60)), lin('#4c7a26'), ss(.70, .74, noise(P, 260))), mat(rough=.4, spec=.4), x, y, TOP + .011)
FRIED = two('#c17a28', '#6b3510', 90); CHAR = two('#a5642a', '#3a1e0e', 80, .42, .58); PALE = two('#d8d2c4', '#8f8f96', 60)
def dish(kind, x, y, n, k=1.):
    m = mat(rough=.4, spec=.45)
    if kind == 'smoked':
        board(x, y, .06 + .13 * (n > 2), .055 + .02 * (n > 2), .15)
        if n > 2: wholeeel(x, y, TOP + .022, .15)
        else: [eelbit(x - .024 + .05 * i, y, TOP + .022, .020, .021, .019, 0, skin_c, mat(**SMOKED), 1.2, i) for i in range(n)]
    elif kind == 'fried':
        plate(x, y, .09 + .05 * (n > 2)); w = .05 + .02 * (n > 2)
        for i in range(n): eelbit(x - .03 - .026 * (i % 3) * (n > 2), y - .03 * (n > 2) + .034 * (i // 3 if n > 2 else i) - .01, TOP + .014 + .012 * (i % 2), .030, .015, .014, .003, FRIED, m, .35 + .2 * i, i)
        mash(x + w, y + .01, .030 + .018 * (n > 2)); lemon(x + .01, y - w - .012, TOP + .008, .4); lemon(x + w * .9, y - w, TOP + .008, 1.4)
    elif kind == 'halmad':
        plate(x, y, .09 + .05 * (n > 2)); straw(x, y, .075 + .05 * (n > 2), .045 + .03 * (n > 2), TOP + .012, 90 + 130 * (n > 2))
        for i in range(n): eelbit(x + (.038 * (i - (n - 1) / 2) if n > 2 else 0), y, TOP + .024, .046 if n > 2 else .034, .016, .014, .006, CHAR, m, 1.2, i)
    elif kind == 'luad':
        board(x, y, .16, .075, -.1); straw(x, y, .13, .055, TOP + .024, 40, 8)
        for i in range(n): eelbit(x - .085 + .042 * i, y, TOP + .030, .055, .017, .015, .004, two('#6a4220', '#2c1a0e', 70), mat(rough=.34, spec=.5), 1.45, i)
    elif kind == 'boiled':
        bowl(x, y, .125, .06); V, F = lathe(fine([(0, .040), (.107, .040)], .008), 50); V[:, 2] += (noise(V, 50) - .5) * .006; disc((V, F), lambda P: mix(np.tile(lin('#d9a92a'), (len(P), 1)), lin('#4c7a26'), ss(.72, .75, noise(P, 230))), mat(rough=.2, spec=.6), x, y, TOP)
        for i in range(n): eelbit(x + .055 * math.cos(i * 1.4), y + .05 * math.sin(i * 1.4), TOP + .030, .022, .017, .017, 0, PALE, m, i * 1.1, i)
    else: pot(x, y, .125 + .02 * (n > 2), .115)
def accordion(parent):                                    # two boxes and the bellows between them
    red = mat(rough=.18, spec=.8); dark = mat(rough=.6, spec=.3); box = lambda w: mc(lambda P: np.max(np.abs(P) - A([w, .075, .135]), axis=-1) * .9 - .006, (-w - .02, -.10, -.16), (w + .02, .10, .16), .006); pearl = two('#8e1420', '#c8404a', 30)
    L, R = empty(parent), empty(parent); obj(*box(.030), red, pearl, L); obj(*box(.034), red, pearl, R)
    for i in range(15): obj(*mc(lambda P: np.max(np.abs(P) - A([.017, .004, .0072]), axis=-1), (-.024, -.01, -.012), (.024, .01, .012), .0025), mat(rough=.2, spec=.6), '#efe8d8' if i % 7 not in (1, 3, 5) else '#15110f', empty(R, (.044, -.066, -.12 + .0172 * i)))
    n = 19; x = np.linspace(-1, 1, n); V = []; [V.extend([(x[i], -q, -r), (x[i], q, -r), (x[i], q, r), (x[i], -q, r)]) for i in range(n) for q, r in [((.066, .124) if i % 2 else (.080, .138))]]; F = [(i * 4 + j, i * 4 + (j + 1) % 4, i * 4 + 4 + (j + 1) % 4, i * 4 + 4 + j) for i in range(n - 1) for j in range(4)]
    b = obj(A(V), F, dark, lambda P: np.where((np.abs(P[:, 1]) > .07)[:, None], lin('#c9a04a'), lin('#1c1416')), parent, False); return L, R, b
GREEN = (.55, .75, .06)
def lay(kind='sill', malort=.62):
    cloth(); candle(-.92, -.02); candle(.06, .40, .15); candle(1.05, .02)
    for x in (-.90, -.29, .36, .96): plate(x, .55); chair(x, 1.27)
    snaps(.62, .20, (.97, .98, .98)); snaps(.73, .16, GREEN, malort); snaps(.84, .21, (.75, .02, .04)); beer(-1.12, .20); beer(-.18, .46); beer(.66, .47); beer(-.72, .44); potatoes(-.52, .16, TOP + .075, 11, .10); bowl(-.52, .16)
    if kind in ('one', 'six'):
        n = 1 if kind == 'one' else 5
        for k, x, y in ([('smoked', -.36, -.12), ('fried', -.12, -.14), ('halmad', .12, -.12), ('soup', .32, .10)] if n == 1 else [('smoked', -.44, -.13), ('boiled', -.02, .16), ('halmad', -.09, -.13), ('luad', .28, .18), ('fried', .24, -.13), ('soup', .58, -.06)]): dish(k, x, y, 2 if n == 1 else n)
        return
    (eelplatter if kind == 'eel' else platter)(.16, .15)
    for x, s, r, k in ((-.52, '#d3a01c', None, 1), (-.20, '#f4edd8', None, 2), (.14, '#ddd6bf', '#efe2e6', 3), (.48, '#b2301a', None, 4)): sill(x, -.14, s, None, r, k)
    flounder(-.93, .27, .35); crisp(1.08, .28)
