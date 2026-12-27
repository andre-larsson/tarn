# The four neighbours. Heads face -Y. Every head is one function of its measurements and its mood.
from kit import *
SKIN = lin('#d9a184'); LIP = lin('#a8503f'); ROSE = lin('#cc6a52'); DARKM = lin('#160504')
def head_fn(c):
    w, l, n, j, f = c['w'], c['l'], c['nose'], c['jaw'], c['fat']
    def fn(P):
        Q = np.array(P); Q[..., 0] = np.abs(Q[..., 0]); 
        d = smin(ell(Q, (0, .014, .038), (.077 * w, .097, .086)), ell(Q, (0, -.02, -.022), (.066 * w, .074, .088 * l)), .03)
        d = smin(d, ell(Q, (0, -.048, -.088 * l), (.036 * j, .034, .026)), .035)
        d = smin(d, ell(Q, (.037 * w, -.058, -.026), (.028 * f, .027, .026 * f)), .022)
        if f > 1.1: d = smin(d, ell(Q, (0, -.02, -.105 * l), (.062 * w, .055, .034)), .03)
        d = smin(d, cap(Q, (0, -.08, .026), (.045, -.066, .024), .012), .016)
        d = smax(d, -ell(Q, (.032, -.101, .003), (.021, .02, .015)), .014)
        d = smin(d, cap(Q, (0, -.084, .014), (0, -.103 - .008 * n, -.024), .008, .011 * n), .012)
        d = smin(d, ell(Q, (0, -.106 - .010 * n, -.027), (.0135 * n, .014 * n, .0125 * n)), .008)
        d = smin(d, ell(Q, (.0125 * n, -.098, -.031), (.008 * n, .011 * n, .0075 * n)), .006)
        return d
    return fn
class Head:
    N, M = 168, 220
    def __init__(s, c, parent):
        s.c = c; s.root = empty(parent); fn = s.fn = head_fn(c); O = A([0, -.012, -.012])
        # Rays from the middle of the head; more of them at the front, where the face is.
        th = np.linspace(.0, np.pi, s.N); ph = np.linspace(0, 2 * np.pi, s.M, endpoint=False); ph = ph + .55 * np.sin(ph); T, H = np.meshgrid(th, ph, indexing='ij')
        D = np.stack([np.sin(T) * np.sin(H), -np.sin(T) * np.cos(H), np.cos(T)], -1).reshape(-1, 3); lo, hi = np.full(len(D), .02), np.full(len(D), .2)
        for _ in range(26): m = (lo + hi) / 2; ins = fn(O + D * m[:, None]) < 0; lo = np.where(ins, m, lo); hi = np.where(ins, hi, m)
        s.V = O + D * lo[:, None]; s.D = D; i = np.arange(s.N - 1)[:, None] * s.M; k = np.arange(s.M)[None]; k2 = (k + 1) % s.M; F = np.stack([i + k, i + s.M + k, i + s.M + k2, i + k2], -1).reshape(-1, 4)
        x, y, z = s.V.T; ax = np.abs(x); front = ss(-.03, -.06, y); sk = c.get('skin', SKIN)
        C = np.tile(sk, (len(D), 1)); C = mix(C, ROSE, front * np.exp(-((ax - .042) / .02) ** 2 - ((z + .024) / .018) ** 2) * c.get('rosy', .6)); C = mix(C, ROSE, ss(-.104, -.114, y) * .55); C = mix(C, sk * .62, np.exp(-((ax - .032) / .02) ** 2 - ((z + .008) / .008) ** 2) * front * .5)
        C = C * (1 - .3 * ss(.45, .8, fbm(s.V, 45))[:, None] * .5)
        if c.get('beard'): C = mix(C, A([.13, .11, .10]), c['beard'] * front * ss(-.032, -.05, z) * .6)
        s.base = C; s.o = obj(s.V, F, mat(rough=.42, spec=.45), C, s.root, name='head')
        for sx in (-1, 1):      # ears
            V, G = mc(lambda P: smax(ell(P, (0, 0, 0), (.011, .02, .033)), -ell(P, (.012 * sx, -.003, .002), (.01, .012, .022)), .006), (-.02, -.03, -.04), (.02, .03, .04), .003); obj(V + A([sx * .077 * c['w'], .012, -.004]), G, mat(rough=.45, spec=.4), ROSE * .5 + sk * .5, s.root)
        s.eyes = []; s.lids = []
        for sx in (-1, 1):
            e = empty(s.root, (sx * .032, -.074, .003)); R = .0165; iris = lin(c.get('iris', '#4a6a80'))
            def eye(P): r = np.hypot(P[:, 0], P[:, 2]); f = P[:, 1] < 0; return mix(mix(np.tile(lin('#efe6da'), (len(P), 1)), iris, f * ss(.0088, .0078, r)), A([.004, .004, .004]), f * ss(.0046, .0038, r))
            ball((0, 0, 0), R, mat(rough=.08, spec=.8), eye, e, 40); s.eyes.append(e)
            for up in (1, -1):
                a = np.linspace(0, np.pi, 22); b = np.linspace(0, 2.2, 14); V = A([[math.cos(t) * math.cos(q), -math.sin(t) * math.cos(q), math.sin(q) * up] for q in b for t in a]) * R * 1.09
                G = [(i * 22 + k, i * 22 + k + 1, (i + 1) * 22 + k + 1, (i + 1) * 22 + k) for i in range(len(b) - 1) for k in range(21)]; o = obj(V, G, mat(rough=.45, spec=.4), sk * .86, empty(s.root, e.location)); s.lids.append((o, up))
        s.teeth = obj(*mc(lambda P: smax(np.abs(np.hypot(P[..., 0] / .024, (P[..., 1] + .058) / .034) - 1) * .024 - .002, np.abs(P[..., 2]) - .0045, .002) , (-.03, -.096, -.008), (.03, -.066, .008), .0015), mat(rough=.2, spec=.6), '#e9dfc8', s.root)
        s.brows = [obj(*mc(lambda P, q=q: tube(P, [(q * .012, -.0925, .0245), (q * .03, -.093, .031), (q * .05, -.078, .024)], [.005, .006, .0032]) + (noise(P, 260) - .5) * .003, (-.07, -.11, .005), (.07, -.06, .045), .002), mat(rough=.8, spec=.1), c['brow'], s.root) for q in (-1, 1)]
        s.mood()
    # o: how far the mouth is open, s: smile, lid: 0 open to 1 shut, wide: surprise, look: the eyes
    def mood(s, o=0., smile=.4, lid=.25, look=(0, 0), wide=0.):
        x, y, z = s.V.T; hw = .022 + .009 * smile - .008 * wide; zc = -.060 * s.c['l'] - .006 * o; hh = .0022 + .021 * o; front = ss(-.05, -.07, y); curve = smile * (x / .03) ** 2 * .010; zz = z - zc - curve + .35 * hh
        q = np.sqrt((x / hw) ** 2 + (zz / hh) ** 2); dist = (q - 1) * np.minimum(hw, hh * 1.6); lip = np.exp(-(dist / .0035) ** 2) * front * (np.abs(x) < hw * 1.25); inside = ss(1.0, .72, q) * front
        jaw = ss(-.045, -.09, z) * o * .017 * ss(.02, -.03, y); V = s.V + s.D * (lip * .0032 - inside * (.004 + .034 * min(1, o * 2.2)))[:, None]; V[:, 2] -= jaw; ck = np.exp(-((np.abs(x) - .042) / .017) ** 2 - ((z + .022) / .017) ** 2) * front * smile; V = V + s.D * ck[:, None] * .006; V[:, 2] += ck * .004
        C = mix(s.base, LIP, lip * .75); C = mix(C, DARKM, inside * (o > .03 and 1 or .7)); me = s.o.data; me.vertices.foreach_set('co', V.astype(np.float32).ravel()); me.color_attributes['Col'].data.foreach_set('color', np.c_[C, np.ones(len(C))].astype(np.float32).ravel()); me.update()
        s.teeth.location = (0, .010 if o > .12 else .05, zc - .35 * hh + hh * .62); 
        for e in s.eyes: e.rotation_euler = (look[1], 0, look[0])
        up = .62 - .72 * lid + .45 * wide; lo = -.50 - .25 * wide + .38 * smile * lid * 1.6
        for o_, u in s.lids: o_.rotation_euler = (-up if u > 0 else -lo, 0, 0)
        for b in s.brows: b.location = (0, 0, .011 * wide + .002 * smile)
def knit(P, k=1.): return (.88 + .12 * np.sin(P[:, 2] * 900 * k) * np.sin(np.arctan2(P[:, 0], -P[:, 1]) * 110 * k))[:, None]
def along(P): return np.arctan2(P[:, 0], -P[:, 1]) * .16          # metres round the body
def plaid(P, base, a, b, s=.045):
    u, v = along(P) / s % 1, P[:, 2] / s % 1; c = np.tile(lin(base), (len(P), 1)); c = mix(c, lin(a), .5 * (u < .42)); c = mix(c, lin(a), .5 * (v < .42)); return mix(c, lin(b), .7 * ((np.abs(u - .72) < .04) | (np.abs(v - .72) < .04)))
STAR = ['..#...#..', '#.##.##.#', '.###.###.', '..##.##..', '#...#...#', '..##.##..', '.###.###.', '#.##.##.#', '..#...#..']
def nordic(P, ground, ink, z0, h=.0085, u0=None):
    u = along(P) if u0 is None else u0; i = np.floor((P[:, 2] - z0) / h).astype(int); k = np.floor(u / h).astype(int) % 9; T = A([[ch == '#' for ch in r] for r in STAR]); on = np.zeros(len(P), bool); m = (i >= 0) & (i < 9); on[m] = T[i[m], k[m]]; on |= ((i == -2) | (i == 10)) & (k % 2 == 0); on |= (i == -4) | (i == 12); return mix(np.tile(lin(ground), (len(P), 1)), lin(ink), on * 1.) * knit(P)
def torso_fn(w, b):
    return lambda P: smin(smin(smin(ell(P, (0, .005, .36), (.17 * w, .118, .22)), ell(P, (0, -.045 * b + .02, .14), (.165 * b, .135 * b, .19)), .08), cap(P, (-.135 * w, .012, .515), (.135 * w, .012, .515), .062), .07), cap(P, (0, .012, .5), (0, .008, .6), .058), .05)
def ik(S, H, l1, l2, pole):
    S, H = Vector(S), Vector(H); d = H - S; n = min(d.length, (l1 + l2) * .999); u = d.normalized(); a = (l1 * l1 - l2 * l2 + n * n) / (2 * n); h = math.sqrt(max(0, l1 * l1 - a * a)); p = Vector(pole); p = (p - u * p.dot(u)).normalized(); return S + u * a + p * h, S + u * n
def aim(o, a, b, roll=Vector((0, -1, 0))):
    z = (Vector(b) - Vector(a)).normalized(); x = roll.cross(z); x = x.normalized() if x.length > 1e-4 else Vector((1, 0, 0)); y = z.cross(x); m = Matrix((x, y, z)).transposed().to_4x4(); m.translation = Vector(a); o.matrix_local = m
def hand_fn(P, grip=True):
    if grip == 'point': return smin(hand_fn(P, True), tube(P, [(.040, .014, .012), (.030, -.004, .045), (.026, -.006, .092)], [.0105, .0098, .0085]), .006)
    if grip:        # a snaps glass between the thumb and the fingers, the stem along z at the origin
        d = ell(P, (.012, .040, -.012), (.036, .021, .043)); 
        for j in range(4): z = .018 - .0185 * j; d = smin(d, tube(P, [(.044, .034, z), (.040, .004, z + .002), (.016, -.017, z + .002), (-.010, -.0165 + .002 * j, z)], [.0105, .0102, .0095, .008], .003), .005)
        d = smin(d, tube(P, [(-.018, .042, -.03), (-.034, .02, -.002), (-.020, -.010, .010)], [.013, .0115, .009]), .008); return smin(d, cap(P, (.012, .05, -.03), (.02, .085, -.085), .026, .027), .02)
    d = ell(P, (0, 0, .018), (.042, .05, .019))
    for j in range(4): x = -.030 + .0205 * j; d = smin(d, tube(P, [(x, -.035, .02), (x * 1.08, -.068, .022), (x * 1.1, -.092 - .006 * (j in (1, 2)), .009)], [.0105, .0098, .0082], .003), .006)
    return smin(smin(d, tube(P, [(.03, .015, .015), (.055, -.02, .013), (.05, -.05, .010)], [.013, .011, .009]), .01), cap(P, (0, .03, .02), (0, .09, .032), .027), .02)
class Person:
    L1, L2 = .285, .265
    def __init__(s, at, c):
        s.c = c; s.seat = empty(None, (*at, .47)); s.hip = empty(s.seat); s.w = c['bw']; k = c.get('size', 1); s.hip.scale = (k,) * 3
        V, F = mc(torso_fn(c['bw'], c['belly']), (-.34, -.28, -.08), (.34, .24, .62), .006); V = V + A([0, 0, 0]); n = V + 0; s.tor = obj(n + (noise(n, 60)[:, None] - .5) * .006, F, mat(rough=.85, spec=.15), c['cloth'], s.hip, name='torso')
        s.neck = obj(*mc(lambda P: cap(P, (0, .012, .5), (0, .0, .74), .052 * c.get('neck', 1), .05 * c.get('neck', 1)), (-.09, -.09, .42), (.09, .09, .82), .006), mat(rough=.45, spec=.4), c.get('skin', SKIN) * .9, s.hip); s.hd = empty(s.hip, (0, -.012, .775)); s.head = Head(c, s.hd)
        s.arm = {}
        for q in (-1, 1):
            r1, r2, r3 = c.get('arm', (.058, .048, .037)); up = obj(*mc(lambda P: cap(P, (0, 0, 0), (0, 0, s.L1), r1, r2) , (-.08, -.08, -.08), (.08, .08, s.L1 + .08), .006), mat(rough=.85, spec=.15), c['sleeve'], s.hip); fo = obj(*mc(lambda P: smax(cap(P, (0, 0, 0), (0, 0, s.L2), r2, r3), P[..., 2] - s.L2 + .035, .01), (-.08, -.08, -.08), (.08, .08, s.L2 + .05), .006), mat(rough=.85, spec=.15), lambda P: np.where((P[:, 2] > s.L2 - .062)[:, None], lin(c['cuff']), c['sleeve'](P)), s.hip)
            g = {}; 
            for kind in (True, False, 'point'):
                V, F = mc(lambda P: hand_fn(P, kind), (-.08, -.12, -.12), (.08, .13, .11), .0028); V = V * A([-q, 1, 1]); o = obj(V, F, mat(rough=.45, spec=.4), c.get('skin', SKIN), empty(s.hip)); g[kind] = o
            s.arm[q] = (up, fo, g)
        s.wear = c['wear'](s) or []
    # hand: where it is, in the body's own frame; grip: holding a glass or flat on the table
    def reach(s, q, to, grip, tilt=0., yaw=0.):
        up, fo, g = s.arm[q]; w = Vector(to) + (Vector((-q * -.02, .085, -.085)) if grip else Vector((0, .09, .032))); S = Vector((q * .150 * s.w, .012, .512)); E, W = ik(S, w, s.L1, s.L2, (q * .55, .10, -.9)); aim(up, S, E); aim(fo, E, W)
        for kind, o in g.items(): o.hide_render = kind != grip; e = o.parent; e.location = to; e.rotation_euler = (tilt, 0, yaw)
        return g[grip].parent
def hairshell(fn, off, where, lo, hi, f, amp, res=.004):       # hair: the skull again, thicker, only where it grows
    return mc(lambda P: smax(fn(P) - off - (noise(P, f) - .5) * amp * 2 - (noise(P, f * 2.3) - .5) * amp, where(P), .012), lo, hi, res)
HB = ((-.14, -.14, -.12), (.14, .17, .19))
def streak(col, col2, f=160): return lambda P: mix(np.tile(lin(col), (len(P), 1)), lin(col2), ss(.35, .7, noise(P * A([1, .25, .25]), f)))
# --- Inga: white bun, round glasses, a cardigan with stars ----------------------------------
def inga_wear(s):
    H = s.head.root; fn = s.head.fn; m = mat(rough=.6, spec=.25); col = streak('#b9b4ae', '#7d7974')
    obj(*hairshell(fn, .013, lambda P: smax(-(P[..., 2] - .052 - (P[..., 1] + .085) * -1.0), -(P[..., 1] + .098 + 0 * P[..., 0]), .01), *HB, 60, .003), m, col, H)
    obj(*mc(lambda P: ell(P, (0, .092, .085), (.048, .044, .044)) + .005 * np.sin(np.arctan2(P[..., 0], P[..., 2] - .085) * 3 + np.hypot(P[..., 0], P[..., 2] - .085) * 190), (-.07, .03, .02), (.07, .16, .15), .004), m, col, H)
    gl = mat(rough=.25, spec=.6, metal=1, tint=(.35, .25, .12))
    for q in (-1, 1):
        t = np.linspace(0, 2 * np.pi, 21); P0 = [(q * .034 + .0225 * math.cos(a), -.1135, .002 + .0205 * math.sin(a)) for a in t]; obj(*mc(lambda P: tube(P, P0, .0019, .001), (q * .034 - .03, -.12, -.025), (q * .034 + .03, -.105, .03), .0014), gl, None, H); obj(*mc(lambda P: tube(P, [(q * .056, -.113, .005), (q * .083, .01, .012)], .0018), (min(q * .05, q * .09), -.12, -.005), (max(q * .05, q * .09), .02, .022), .0014), gl, None, H)
    obj(*mc(lambda P: tube(P, [(-.012, -.1135, .004), (0, -.117, .008), (.012, -.1135, .004)], .0018), (-.016, -.122, -.002), (.016, -.108, .014), .0014), gl, None, H)
    collar(s, '#6d1f2a', .060, .588)
def inga_cloth(P):
    a = nordic(P, '#e4d8c0', '#28407e', .36); v = np.abs(P[:, 0]) < .022 + .11 * ss(.2, .55, P[:, 2]); return np.where((v & (P[:, 1] < 0))[:, None], lin('#6d1f2a') * (1 - .25 * (np.abs(P[:, 0]) < .003))[:, None], a)
def collar(s, col, r=.062, z=.585, th=.012):
    obj(*mc(lambda P: np.hypot(np.hypot(P[..., 0], (P[..., 1] - .005) * 1.0) - r - (z + .015 - P[..., 2]) * .55, (P[..., 2] - z) * .55) - th + 9 * np.maximum(0, .016 - np.abs(P[..., 0]) - (P[..., 2] - z) * .4) * (P[..., 1] < 0), (-.12, -.12, z - .04), (.12, .12, z + .04), .004), mat(rough=.8, spec=.15), col, s.hip)
# --- Nils: big, bald on top, the moustache, plaid, braces -------------------------------------
def nils_wear(s):
    H = s.head.root; fn = s.head.fn; m = mat(rough=.65, spec=.2); col = streak('#8d8a86', '#5f5c59')
    obj(*hairshell(fn, .010, lambda P: smax(P[..., 2] - .058, -(P[..., 1] - .012 + .25 * np.minimum(0, P[..., 2])), .012), *HB, 90, .003), m, col, H)
    for q in (-1, 1): obj(*mc(lambda P: tube(P, [(q * -.002, -.114, -.0445), (q * .02, -.113, -.049), (q * .042, -.094, -.060), (q * .056, -.076, -.057)], [.0105, .0145, .0095, .003], .006) + (noise(P * A([.3, 1, 1]), 330) - .5) * .004, (-.075, -.14, -.09), (.075, -.055, -.025), .0022), m, streak('#a7a29b', '#6e6a65', 260), H)
    collar(s, '#7c1c1a', .070, .588, .013)
def nils_cloth(P):
    c = plaid(P, '#8f1f1c', '#241c2c', '#c9a04a'); br = (np.abs(np.abs(P[:, 0]) - .085) < .015); return np.where(br[:, None], lin('#6b5326'), c)
# --- Gosta: thin, flat cap, tweed over a jumper ------------------------------------------------
def gosta_wear(s):
    H = s.head.root; fn = s.head.fn; tw = lambda P: mix(np.tile(lin('#5b5a3a'), (len(P), 1)), lin('#34331f'), noise(P, 420)); 
    obj(*hairshell(fn, .007, lambda P: smax(P[..., 2] - .07, -(P[..., 1] - .02), .012), *HB, 90, .002), mat(rough=.65, spec=.2), streak('#97918a', '#5c5853'), H)
    obj(*mc(lambda P: smin(smax(ell(P, (0, .008, .072), (.099, .125, .056)), .056 - P[..., 2] - P[..., 1] * .10, .01), smax(ell(P, (0, -.085, .056), (.078, .078, .016)), P[..., 1] + .055, .01), .012), (-.13, -.19, .02), (.13, .16, .15), .004), mat(rough=.9, spec=.1), tw, H); collar(s, '#b8bcc6', .056, .592, .010)
def gosta_cloth(P):
    j = nordic(P, '#262c38', '#cfc8b8', .36); v = (np.abs(P[:, 0]) < .03 + .15 * ss(.08, .55, P[:, 2])) & (P[:, 1] < 0); t = mix(np.tile(lin('#5a3b22'), (len(P), 1)), lin('#3a2415'), noise(P, 380)); e = (np.abs(np.abs(P[:, 0]) - .03 - .15 * ss(.08, .55, P[:, 2])) < .008) & (P[:, 1] < 0); return np.where(v[:, None], j, np.where(e[:, None], t * .55, t))
# --- Britt: curls and a red scarf ---------------------------------------------------------------
def britt_wear(s):
    H = s.head.root; fn = s.head.fn; R = np.random.default_rng(4); pts = []
    while len(pts) < 105:
        d = R.normal(size=3); d /= np.linalg.norm(d)
        if d[2] < -.55 or (d[1] < -.25 and d[2] < .55 - .35 * abs(d[0])): continue
        r = .02
        while fn(A([d * r]))[0] < .010: r += .003
        p = d * r
        if all(np.linalg.norm(p - q) > .019 for q in pts) or R.random() < .02: pts.append(p)
    obj(*hairshell(fn, .012, lambda P: smax(-(P[..., 2] - .062 - (P[..., 1] + .085) * -1.35), -(P[..., 1] + .09), .01), *HB, 60, .003), mat(rough=.55, spec=.3), '#4c2c17', H)
    P0 = A(pts); r0 = .0165 + .006 * R.random(len(pts))
    def curls(P):
        d = np.full(P.shape[:-1], 9.)
        for p, r in zip(P0, r0): d = np.minimum(d, np.linalg.norm(P - p, axis=-1) - r)
        return d
    obj(*mc(curls, (-.15, -.14, -.13), (.15, .17, .2), .004), mat(rough=.5, spec=.35), streak('#7a4a26', '#472913', 200), H)
    red = lambda P: np.tile(lin('#a3161c'), (len(P), 1)) * knit(P, .8)
    obj(*mc(lambda P: np.hypot(np.hypot(P[..., 0], P[..., 1] - .0) - .078 - .008 * np.sin(np.arctan2(P[..., 0], P[..., 1]) * 3), (P[..., 2] - .595 - .012 * P[..., 1] / .08 + .006 * np.sin(np.arctan2(P[..., 0], P[..., 1]) * 5)) * .72) - .030 + .004 * np.sin((P[..., 2] * 3 + P[..., 0]) * 160), (-.14, -.14, .53), (.14, .14, .66), .004), mat(rough=.9, spec=.1), red, s.hip)
    obj(*mc(lambda P: smax(ell(P, (.055, -.125, .43), (.036, .022, .16)) + .003 * np.sin(P[..., 0] * 420), .33 - P[..., 2], .004), (0, -.17, .3), (.11, -.08, .62), .004), mat(rough=.9, spec=.1), red, s.hip)
def britt_cloth(P):
    k = np.tile(lin('#ddd0b6'), (len(P), 1)) * knit(P); v = (np.abs(P[:, 0]) < .055 + .05 * ss(.1, .5, P[:, 2])) & (P[:, 1] < 0); return np.where(v[:, None], plaid(P, '#27365c', '#141b30', '#a9b4c8', .03), k)
kn = lambda c: (lambda P: np.tile(lin(c), (len(P), 1)) * knit(P))
WHO = {
    'inga': dict(w=.95, l=.96, nose=.95, jaw=1., fat=1.08, rosy=.7, brow='#9a948c', iris='#4f7286', bw=.94, belly=1.0, size=.95, cloth=inga_cloth, sleeve=kn('#e4d8c0'), cuff='#28407e', wear=inga_wear, neck=.88),
    'nils': dict(w=1.10, l=1.0, nose=1.28, jaw=1.35, fat=1.25, rosy=1., brow='#7b7772', iris='#5a4a30', bw=1.24, belly=1.32, size=1.05, cloth=nils_cloth, sleeve=lambda P: plaid(P, '#8f1f1c', '#241c2c', '#c9a04a'), cuff='#6d1715', wear=nils_wear, neck=1.25, arm=(.070, .058, .044), beard=.5),
    'gosta': dict(w=.92, l=1.16, nose=1.2, jaw=1.0, fat=.88, rosy=.4, brow='#5a5047', iris='#5b6b4a', bw=.98, belly=.90, size=1.05, cloth=gosta_cloth, sleeve=lambda P: mix(np.tile(lin('#5a3b22'), (len(P), 1)), lin('#3a2415'), noise(P, 380)), cuff='#b8bcc6', wear=gosta_wear, neck=.92, beard=.5),
    'britt': dict(w=1.0, l=.95, nose=.9, jaw=1.05, fat=1.12, rosy=.9, brow='#4c2f1b', iris='#4a6b3a', bw=.98, belly=1.05, size=.96, cloth=britt_cloth, sleeve=kn('#ddd0b6'), cuff='#c9bb9d', wear=britt_wear, neck=.92),
}
