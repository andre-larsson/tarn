#!/usr/bin/env python3
"""Turns source photos and drawn shapes into PS1 textures: 4 bits per texel,
a 16-colour palette of 15-bit colours each, packed into 256x256 texture pages.

Reads assets-src/raw/*.png, writes src/data/textures.js and a preview of video
memory in assets-src/preview/. Usage: tools/pack-textures.py
"""
import base64, json, os, sys
import numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageFilter

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW = os.path.join(ROOT, 'assets-src', 'raw')
rng = np.random.default_rng(7)
T = []           # (name, w, h, rgba float array, options)

def add(name, img, **o):
    a = np.asarray(img.convert('RGBA'), dtype=np.float64) if isinstance(img, Image.Image) else img.astype(np.float64)
    T.append(dict(name=name, w=a.shape[1], h=a.shape[0], a=a, **o))

def grade(a, sat=1.12, con=1.12, bright=1.0):
    rgb = a[..., :3]
    l = rgb @ np.array([.299, .587, .114])
    rgb = l[..., None] + (rgb - l[..., None]) * sat
    m = 110.0
    a[..., :3] = np.clip(((rgb - m) * con + m) * bright, 0, 255)
    return a

def raw(name):
    p = os.path.join(RAW, name + '.png')
    if not os.path.exists(p):
        print('missing', name, file=sys.stderr)
        return None
    return Image.open(p)

def tile(name, w, h, crop=None, seam=True, **g):
    im = raw(name)
    if im is None:
        im = Image.new('RGB', (256, 256), (128, 110, 90))
    im = im.convert('RGB')
    s = min(im.size)
    im = im.crop((0, 0, s, s))
    if crop: im = im.crop(tuple(int(c * s) for c in crop))
    a = np.asarray(im.resize((w, h), Image.BOX).filter(ImageFilter.UnsharpMask(1, 60, 0)), dtype=np.float64)
    if seam:   # fade the last few rows into the first ones so that repeats join up
        n = 6
        for k in range(n):
            t = (n - k) / (n + 1) * .5
            a[k], a[-1 - k] = a[k] * (1 - t) + a[-1 - k] * t, a[-1 - k] * (1 - t) + a[k] * t
            a[:, k], a[:, -1 - k] = a[:, k] * (1 - t) + a[:, -1 - k] * t, a[:, -1 - k] * (1 - t) + a[:, k] * t
    return grade(np.dstack([a, np.full(a.shape[:2], 255.)]), **g)

def cutout(name, w, h, pad=0, fit=True, thr=.42, keep=False, **g):
    im = raw(name)
    if im is None:
        im = Image.new('RGB', (128, 128), (60, 110, 60))
    a = np.asarray(im.convert('RGB'), dtype=np.float64)
    r, gg, b = a[..., 0], a[..., 1], a[..., 2]
    key = np.clip((np.minimum(r, b) - gg) / 110., 0, 1)     # how magenta a pixel is
    alpha = np.clip(1.25 - key * 1.6, 0, 1)
    # Take the magenta out of half-covered edge pixels.
    m = np.clip(np.minimum(r, b) - gg, 0, 255) * (alpha < .98)
    a[..., 0] -= m; a[..., 2] -= m
    a = np.clip(a, 0, 255)
    ys, xs = np.where(alpha > .5)
    y0, y1, x0, x1 = ys.min(), ys.max() + 1, xs.min(), xs.max() + 1
    if not fit: x0, x1 = 0, a.shape[1]
    a, alpha = a[y0:y1, x0:x1], alpha[y0:y1, x0:x1]
    iw, ih = w - pad * 2, h - pad * 2
    if keep:                      # keep the proportions, centred
        k = min(iw / a.shape[1], ih / a.shape[0])
        iw, ih = max(1, round(a.shape[1] * k)), max(1, round(a.shape[0] * k))
    pre = np.dstack([a * alpha[..., None], alpha * 255])
    ch = [np.asarray(Image.fromarray(pre[..., c].astype(np.float32)).resize((iw, ih), Image.BOX)) for c in range(4)]
    al = ch[3] / 255.
    rgb = np.dstack(ch[:3]) / np.maximum(al, .05)[..., None]
    out = np.zeros((h, w, 4))
    ox, oy = (w - iw) // 2, (h - ih) // 2 if keep else pad
    out[oy:oy + ih, ox:ox + iw, :3] = np.clip(rgb, 0, 255)
    out[oy:oy + ih, ox:ox + iw, 3] = np.where(al > thr, 255, 0)
    return grade(out, **g), (x1 - x0) / (y1 - y0)

def noise(w, h, f, seed):
    r = np.random.default_rng(seed)
    out = np.zeros((h, w))
    x, y = np.meshgrid(np.arange(w) / w, np.arange(h) / h)
    for _ in range(14):
        kx, ky = r.integers(-f, f + 1), r.integers(-f, f + 1)
        out += np.sin(2 * np.pi * (kx * x + ky * y) + r.random() * 6.28)
    return out / 14 ** .5

def gray(v, tint=(1, 1, 1), alpha=None):
    v = np.clip(v, 0, 255)
    a = np.full(v.shape, 255.) if alpha is None else alpha
    return np.dstack([v * tint[0], v * tint[1], v * tint[2], a])

# --- World textures: palettes that fog with distance ---------------------------
def shift(a, k):                          # towards autumn: greens turn to straw
    r, g, b = a[..., 0].copy(), a[..., 1].copy(), a[..., 2].copy(); green = np.clip((g - np.maximum(r, b)) / 60., 0, 1) * k
    a[..., 0] = np.clip(r + (g * 1.04 - r) * green, 0, 255); a[..., 1] = g * (1 - .1 * green); a[..., 2] = np.clip(b * (1 - .15 * green), 0, 255)
    return a
add('sand', tile('t_sand', 128, 128, sat=.62, bright=.97), fog=1)
add('meadow', tile('t_meadow', 128, 128, sat=.95), fog=1)      # thin grass on sand
add('floor', tile('t_floor_wood', 128, 128, sat=.95), fog=1)    # needles and cones
# Where the grass gives way to sand: grass at the top, sand at the bottom, in ragged patches.
a, b = tile('t_meadow', 128, 128, sat=.95), tile('t_sand', 128, 128, sat=.62, bright=.97)
f = np.linspace(-.12, 1.12, 128)[:, None] + (noise(128, 128, 5, 21) * .30 + noise(128, 128, 14, 22) * .2 + noise(128, 128, 40, 23) * .12)
k = np.clip((f - .5) * 9 + .5, 0, 1)[..., None]; add('edge', a * (1 - k) + b * k, fog=1)
add('path', tile('t_path', 128, 128, bright=.95, sat=.62), fog=1)
add('bed', tile('t_bed', 128, 128, con=1.25), fog=1)
add('rock', tile('t_rock', 128, 128), fog=1)
add('plank', tile('t_plank', 64, 64), fog=1)
add('redwall', tile('t_redwall', 64, 64, sat=1.2), fog=1)
add('timber', tile('t_timber', 64, 64, seam=False), fog=1)
add('roof', tile('t_thatch', 64, 64), fog=1)
add('bark', tile('t_bark', 32, 64), fog=1)
# The wood pile: sawn ends of birch logs, four across, every other row half a log to the side.
im = Image.new('RGB', (32 * 8, 64 * 8), (38, 28, 24)); d = ImageDraw.Draw(im); rnd = np.random.default_rng(6)
for row in range(9):
    for q in range(-1, 5):
        i = q % 4; g = np.random.default_rng(row % 8 * 10 + i); x, y, r = (q * 8 + (4 if row % 2 else 0) + 4) * 8 + g.integers(-4, 5), row * 64 + 4 + g.integers(-4, 5), 31 - g.integers(0, 6)
        for k, c in [(1, (206, 200, 190)), (.84, (92, 66, 48)), (.77, (222, 180, 128)), (.5, (196, 146, 96)), (.42, (226, 186, 134)), (.16, (170, 118, 76))]:
            t = 1 - g.integers(0, 22) / 100 if k < .8 else 1; d.ellipse([x - r * k, y - r * k, x + r * k, y + r * k], fill=tuple(int(v * t) for v in c))
add('logs', np.dstack([np.asarray(im.resize((32, 64), Image.BOX), dtype=np.float64), np.full((64, 32), 255.)]), fog=1)
ASPECT = {}
PIC = dict(pinetall='pine_tall', birch='birch', birchbare='birch_bent', young='young_pine')
for n, w, h in [('pinetall', 64, 128), ('alder', 64, 128), ('pine', 64, 128), ('birch', 64, 128), ('birchbare', 64, 128), ('young', 64, 64), ('marram', 64, 64), ('rose', 64, 64), ('reeds', 64, 64), ('fern', 64, 64), ('weed', 64, 128), ('lily', 64, 64)]:
    a, ASPECT[n] = cutout('b_' + PIC.get(n, n), w, h, thr=.33 if n in ('birchbare', 'pinetall') else .38, sat=dict(pine=.62, alder=.72, rose=.66, birch=.6, marram=.8, reeds=.85).get(n, 1.), bright=dict(pinetall=1.08, birchbare=1.08, birch=.86).get(n, 1.))
    add(n, shift(a, dict(reeds=.75, fern=1., alder=.35, lily=.3, birch=.45).get(n, 0)), fog=1)

# The wall of forest, four pieces side by side. Only the skyline is ragged: nothing shows between the trunks.
a, _ = cutout('p_wood', 256, 96, fit=False, thr=.45)
for x in range(256):
    ys = np.where(a[:, x, 3] > 0)[0]
    if len(ys): a[ys[0]:, x, 3] = 255
    for y in range(1, 96):
        if a[y, x, :3].sum() < 6 and a[y, x, 3] > 0: a[y, x, :3] = a[y - 1, x, :3]
add('wood', a, fog=1)
# Stenshuvud from the north: the sea on the left, a steep wooded head, a long back inland.
x = np.linspace(0, 1, 128); top = np.interp(x, [0, .05, .11, .2, .3, .38, .47, .54, .62, .74, .87, 1], [0, .06, .42, .82, 1, .97, .78, .84, .72, .42, .2, .1])
top = np.maximum(top + (noise(128, 1, 40, 5)[0] * .012 + noise(128, 1, 12, 8)[0] * .014) * (top > .1), 0)
yy = (31.5 - np.arange(32)[:, None]) / 30.
lit = 1 - np.clip(yy / np.maximum(top[None], .05), 0, 1) * .25 + noise(128, 32, 14, 3) * .07
a = np.dstack([58 * lit, 74 * lit, 62 * lit, np.where(yy < top[None], 255., 0)]); add('stens', a, fog=1)

FISH = ['perch', 'roach', 'bream', 'tench', 'zander', 'pike', 'trout', 'berta']
SHAPE = {}
for n in FISH:
    a, asp = cutout('f_' + n, 128, 64, pad=1, sat=1.15, con=1.1, bright=1.08)
    top = [int(np.where(a[:, x, 3] > 0)[0].min()) if (a[:, x, 3] > 0).any() else 32 for x in range(128)]
    bot = [int(np.where(a[:, x, 3] > 0)[0].max()) if (a[:, x, 3] > 0).any() else 32 for x in range(128)]
    SHAPE[n] = dict(aspect=round(float(asp), 3), top=top[::4] + [top[-1]], bot=bot[::4] + [bot[-1]])
    add(n, a, fog=1)
a, asp = cutout('f_eel', 128, 64, pad=1, sat=1.1, con=1.15, bright=1.12); on = a[..., 3] > 0
SHAPE['eel'] = dict(aspect=round(float(asp), 3), top=[int(np.where(on[:, min(x, 126)])[0].min()) for x in range(1, 128, 4)] + [int(np.where(on[:, 126])[0].min())],
                    bot=[int(np.where(on[:, min(x, 126)])[0].max()) for x in range(1, 128, 4)] + [int(np.where(on[:, 126])[0].max())])
add('eel', a)                             # only ever seen close by, so it needs no fogged palettes
# The eel trap: netting with a hoop on its left edge, and netting under a line of corks.
a = np.zeros((32, 64, 4))
for y in range(32):
    for x in range(64):
        mesh = (x + y) % 8 == 0 or (x - y) % 8 == 0; k = 1 + ((x * 7 + y * 5) % 5 - 2) * .07
        if x < 4: a[y, x] = (*(np.array([168, 132, 86.]) * (1.15 if x < 2 else .7)), 255)
        elif x >= 32 and y < 5 and (x - 32) % 16 < 9: a[y, x] = (*(np.array([196, 142, 84.]) * (1.1 if y < 2 else .8)), 255)
        elif x >= 32 and y in (2, 3) or mesh: a[y, x] = (*(np.array([150, 134, 98.]) * k), 255)
add('net', a, fog=1)

# Linda: a face, and one shared atlas of cloth.
# The picture is cropped from the brows to the lips. On the head it needs a forehead, cheeks and
# a chin round it, so it is set into a larger piece of the same skin, with a soft border.
def face(w=54, h=46, x=5, y=10, soft=3.0):
    im = raw('c_face').convert('RGB').resize((w, h), Image.BOX).filter(ImageFilter.UnsharpMask(1, 60, 0)); a = np.asarray(im, dtype=np.float64)
    skin = np.median(a[int(h * .55):int(h * .72), :int(w * .3)].reshape(-1, 3), axis=0); yy, xx = np.mgrid[0:64, 0:64]
    d = np.minimum(np.minimum(xx - x, x + w - 1 - xx), np.minimum(yy - y, y + h - 1 - yy)); k = np.clip((d + 1) / soft, 0, 1)[..., None]
    big = a[np.clip(yy - y, 0, h - 1), np.clip(xx - x, 0, w - 1)]; out = skin * (1 - k) + big * k
    return grade(np.dstack([out, np.full((64, 64), 255.)]), sat=1.12, con=1.22, bright=1.05)
a = face()
add('face', a, fog=1)
im = Image.new('RGB', (64, 64))
px = np.zeros((64, 64, 3))
for y in range(32):                       # knitted hat, 32 x 32
    for x in range(32):
        rib = 1.12 if x % 4 < 2 else .82
        v = rib * (1 if (y + (x // 4) % 2 * 2) % 4 else .86)
        c = np.array([226, 120, 38.]) if y < 22 else np.array([232, 214, 178.])
        px[y, x] = c * v
for y in range(64):                       # rain jacket front, 32 x 64
    for x in range(32):
        c = np.array([70, 104, 74.]) * (1 + rng.normal(0, .03))
        if x in (15, 16): c = np.array([198, 184, 120.]) if y % 6 < 3 else c * .62
        if 36 < y < 52 and (4 < x < 12 or 20 < x < 28):
            c = c * (.72 if y in (37, 51) or x in (5, 11, 21, 27) else 1.12 if y < 41 else .96)
        if y < 5: c = np.array([206, 150, 60.])
        if y > 60: c = c * .7
        px[y, 32 + x] = c
for y in range(32):                       # denim and rubber boot
    for x in range(32):
        if y < 16: c = np.array([62, 78, 116.]) * (1 + .1 * ((x + y) % 2) + rng.normal(0, .04)) * (.8 if x % 16 == 0 else 1)
        else: c = np.array([58, 66, 44.]) * (1.35 if y in (18, 19) else .8 if y > 29 else 1) * (1.2 if x % 16 in (4, 5) else 1)
        px[32 + y, x] = c
add('cloth', np.dstack([px, np.full((64, 64), 255.)]), fog=1)

# Things from the workshop: cabin parts, the flag, lures.
im = Image.new('RGBA', (64, 64), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
d.rectangle((0, 0, 31, 31), fill=(236, 230, 214)); d.rectangle((3, 3, 28, 28), fill=(38, 52, 66))
d.rectangle((14, 0, 17, 31), fill=(236, 230, 214)); d.rectangle((0, 14, 31, 16), fill=(236, 230, 214))
d.polygon([(4, 4), (13, 4), (13, 9), (8, 13), (4, 13)], fill=(150, 170, 176)); d.polygon([(18, 18), (27, 18), (27, 22), (20, 27), (18, 27)], fill=(92, 112, 124))
d.rectangle((32, 0, 63, 63), fill=(64, 88, 74))
for x in (32, 63): d.line((x, 0, x, 63), fill=(236, 230, 214), width=3)
d.rectangle((32, 0, 63, 2), fill=(236, 230, 214))
for x in range(40, 62, 6): d.line((x, 3, x, 63), fill=(44, 62, 52))
d.rectangle((56, 32, 58, 36), fill=(200, 180, 110))
d.rectangle((0, 32, 31, 47), fill=(186, 28, 36)); d.rectangle((9, 32, 13, 47), fill=(244, 196, 40)); d.rectangle((0, 38, 31, 41), fill=(244, 196, 40))
d.rectangle((0, 48, 31, 63), fill=(108, 112, 118))
for x in range(0, 32, 4): d.line((x, 48, x, 63), fill=(74, 78, 84))
for y in (48, 56, 63): d.line((0, y, 31, y), fill=(74, 78, 84))
add('parts', im, fog=1)
im = Image.new('RGBA', (64, 64), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
def lure(y, body, belly, eye=True, spots=None):
    d.ellipse((2, y + 1, 29, y + 13), fill=body); d.chord((2, y + 1, 29, y + 13), 10, 170, fill=belly)
    if spots:
        for x in range(10, 28, 5): d.ellipse((x, y + 4, x + 2, y + 6), fill=spots)
    if eye: d.ellipse((5, y + 4, 9, y + 8), fill=(250, 240, 120)); d.point((7, y + 6), fill=(10, 10, 10))
lure(0, (206, 210, 216), (120, 128, 140), False)                       # spinner blade
lure(16, (190, 126, 40), (236, 190, 92), False, (120, 50, 20))         # spoon
lure(32, (44, 106, 78), (232, 224, 196), True, (20, 50, 40))           # plug
lure(48, (236, 226, 90), (244, 130, 60), True)                         # jig
for y, c1, c2 in ((0, (214, 40, 30), (244, 244, 236)), (16, (176, 24, 22), (228, 84, 60))):   # float, grandfather's spoon
    d.ellipse((34, y + 1, 61, y + 13), fill=c2); d.chord((34, y + 1, 61, y + 13), 180, 360, fill=c1)
d.ellipse((34, 17, 61, 29), fill=(176, 24, 22)); d.arc((36, 19, 59, 27), 190, 300, fill=(246, 150, 120)); d.line((44, 26, 52, 26), fill=(246, 214, 120))
d.rectangle((32, 32, 63, 63), fill=(150, 104, 60))                     # rod cork and lacquer
d.rectangle((32, 48, 63, 63), fill=(92, 40, 30))
for x in (36, 48, 60): d.line((x, 48, x, 63), fill=(214, 180, 90))
add('lures', im, fog=1)

# --- Effects: palettes that never fog ------------------------------------------
x, y = np.meshgrid(np.arange(64), np.arange(64))
# Ripples: wave crests long in one direction, so they read as wind on water.
v = np.zeros((64, 64)); r = np.random.default_rng(3)
for _ in range(18):
    kx, ky = r.integers(-2, 3), r.integers(2, 9)
    v += np.sin(2 * np.pi * (kx * x + ky * y) / 64 + r.random() * 6.28) / ky ** .35
v /= np.abs(v).max()
add('water', gray(np.clip((v - .12) / .7, 0, 1) ** 1.3 * 245), stp=1, ramp='water')
v = noise(64, 64, 2, 11) * .7 + noise(64, 64, 4, 12) * .45
add('caustic', gray((1 - np.minimum(1, np.abs(v) * 1.7)) ** 3 * 220), stp=1, ramp='caustic')
def radial(n, fn):
    X, Y = np.meshgrid(np.arange(n) - (n - 1) / 2, np.arange(n) - (n - 1) / 2)
    return fn(np.hypot(X, Y) / (n / 2), np.arctan2(Y, X))
add('glow', gray(radial(32, lambda r, a: np.clip(1 - r, 0, 1) ** 1.7 * 255)), stp=1)
add('flare', gray(radial(32, lambda r, a: (np.abs(r - .8) < .13) * 90 + (r < .7) * 34)), stp=1)
add('ring', gray(radial(32, lambda r, a: np.clip(1 - np.abs(r - .8) * 6, 0, 1) * 220)), stp=1)
add('shadow', gray(radial(32, lambda r, a: np.clip(1.15 - r * 1.15, 0, 1) * 120)), stp=1)
s = np.zeros((32, 32)); r = np.random.default_rng(5)
for _ in range(46):
    px_, py_ = r.normal(16, 6), 31 - abs(r.normal(0, 13)); rad = r.uniform(.6, 2.2)
    X, Y = np.meshgrid(np.arange(32), np.arange(32)); s = np.maximum(s, (np.hypot(X - px_, Y - py_) < rad) * r.uniform(130, 250))
add('splash', gray(s, (.92, .97, 1)), stp=1)
X, Y = np.meshgrid(np.arange(32) - 15.5, np.arange(32) - 15.5)
puff = np.clip(1.05 - np.hypot(X, Y) / 15 + noise(32, 32, 3, 9) * .12, 0, 1) ** 1.3 * 210
add('puff', gray(puff), stp=1)
b = np.zeros((16, 16)); X, Y = np.meshgrid(np.arange(16) - 7.5, np.arange(16) - 7.5); q = np.hypot(X, Y)
b = np.where(np.abs(q - 5.5) < 1, 190, np.where(q < 5, 40, 0)); b[4:6, 4:6] = 255
add('bubble', gray(b), stp=1)
cw = np.clip(noise(128, 64, 3, 21) * .55 + noise(128, 64, 7, 22) * .3 + .2, 0, 1)
fall = np.clip(1 - np.abs(np.linspace(-1, 1, 64)) ** 2.2, 0, 1)[:, None] * np.clip(1 - np.abs(np.linspace(-1, 1, 128)) ** 4, 0, 1)[None]
add('cloud', gray(cw * fall * 235), stp=1)
m = radial(32, lambda r, a: (r < .82) * 226.)
for (cx, cy, rr) in ((11, 12, 4), (19, 18, 5), (17, 8, 2.5), (10, 20, 2.5)):
    X, Y = np.meshgrid(np.arange(32), np.arange(32)); m -= (np.hypot(X - cx, Y - cy) < rr) * 42 * (m > 0)
add('moon', gray(m, (1, .98, .9)), stp=1)
im = raw('i_photo')
if im is not None:
    a = tile('i_photo', 128, 128, seam=False, sat=.9, con=1.2); add('photo', a)

# --- Lettering -------------------------------------------------------------------
CH = ''.join(chr(c) for c in range(33, 127)) + 'åäöÅÄÖé°×·–…'
def find(*names):
    for n in names:
        for base in ('/usr/share/fonts/truetype', '/usr/share/fonts/opentype'):
            for dp, _, fs in os.walk(base):
                if n in fs: return os.path.join(dp, n)
    raise SystemExit('no font: ' + ', '.join(names))
def font_sheet(path, size, width, height, space, squash=1.0, up=0):
    f = ImageFont.truetype(path, size * 4)
    asc, desc = f.getmetrics()
    lh = size + 4
    out = np.zeros((height, width, 4)); G = {}
    x = y = 0
    for ch in CH + ' ':
        if ch == ' ': G[ch] = [0, 0, 0, 0, space]; continue
        w4 = f.getlength(ch); w = max(1, int(round(w4 / 4 * squash)))
        im = Image.new('L', (int(w4) + 32, lh * 4), 0)
        ImageDraw.Draw(im).text((8, (lh * 4 - (asc + desc)) // 2 + up), ch, font=f, fill=255)
        cw_ = w + 3
        g = np.asarray(im.crop((4, 0, 4 + int(cw_ * 4 / squash), lh * 4)).resize((cw_, lh), Image.BOX), dtype=np.float64) / 255
        g = np.clip(g * 1.55 - .16, 0, 1)
        if x + cw_ + 1 > width: x = 0; y += lh + 1
        assert y + lh + 1 <= height, 'font sheet is too small'
        sh = np.zeros((lh + 1, cw_ + 1)); sh[1:, 1:] = g; bd = np.zeros_like(sh); bd[:-1, :-1] = g
        # A one-pixel drop shadow, baked in: cheaper than drawing the text twice.
        cell = out[y:y + lh + 1, x:x + cw_ + 1]
        cell[..., :3] = np.where(bd[..., None] > .12, 40 + 215 * bd[..., None], 12)
        cell[..., 3] = np.where((bd > .12) | (sh > .45), 255, 0)
        G[ch] = [x, y, cw_ + 1, lh + 1, w + 1]
        x += cw_ + 1
    return out[:y + lh + 1], G
FONTS = {}
a, FONTS['small'] = font_sheet(find('DejaVuSansCondensed-Bold.ttf'), 9, 256, 200, 3)
add('small', a, ramp='gray')
a, FONTS['big'] = font_sheet(find('GenBasB.ttf', 'GentiumBasic-Bold.ttf', 'FreeSerifBold.ttf', 'DejaVuSerif-Bold.ttf'), 17, 256, 200, 5)
add('big', a, ramp='gray')

def icon(fn, w=13, h=13):
    im = Image.new('RGBA', (w * 8, h * 8), (0, 0, 0, 0)); fn(ImageDraw.Draw(im))
    pre = np.asarray(im, dtype=np.float64); al = pre[..., 3:] / 255
    pre = np.dstack([pre[..., :3] * al, al * 255]).reshape(h, 8, w, 8, 4).mean((1, 3))
    q = pre[..., 3:] / 255
    return np.dstack([pre[..., :3] / np.maximum(q, .05), np.where(q > .5, 255, 0)])
def btn(sym):
    def f(d):
        d.ellipse((2, 2, 101, 101), fill=(16, 18, 24)); d.ellipse((8, 6, 95, 93), fill=(58, 62, 74))
        if sym == 'x': d.line((32, 30, 71, 69), fill=(140, 176, 255), width=12); d.line((71, 30, 32, 69), fill=(140, 176, 255), width=12)
        if sym == 'o': d.ellipse((27, 25, 76, 74), outline=(255, 104, 96), width=11)
        if sym == 's': d.rectangle((30, 28, 73, 71), outline=(255, 150, 214), width=10)
        if sym == 't': d.polygon([(51, 22), (78, 68), (24, 68)], outline=(90, 226, 160), width=10)
    return icon(f)
for n in 'xost': add('b_' + n, btn(n))
def arrow(rot):
    def f(d):
        d.rounded_rectangle((4, 4, 99, 99), 18, fill=(16, 18, 24)); d.rounded_rectangle((10, 8, 93, 91), 14, fill=(70, 74, 86))
        p = np.array([(0, -26), (24, 16), (-24, 16)]); t = rot * np.pi / 2
        q = [(51 + px * np.cos(t) - py * np.sin(t), 50 + px * np.sin(t) + py * np.cos(t)) for px, py in p]
        d.polygon(q, fill=(236, 236, 226))
    return icon(f)
for i, n in enumerate(('up', 'right', 'down', 'left')): add('b_' + n, arrow(i))

# Window skin: a dark timber frame, cut into 8 x 8 corners, edges and a fill.
f8 = np.zeros((24, 24, 4)); f8[..., 3] = 255
for yy in range(24):
    for xx in range(24):
        e = min(xx, yy, 23 - xx, 23 - yy)
        c = [(14, 12, 12), (150, 116, 70), (206, 170, 110), (120, 86, 50), (40, 28, 22)][e] if e < 5 else (26, 34, 40)
        f8[yy, xx, :3] = np.array(c) * (1 if e >= 5 else (1.1 if yy < xx else .85))
for (cx, cy) in ((0, 0), (23, 0), (0, 23), (23, 23)): f8[cy, cx, 3] = 0
add('frame', f8)

# The title, in letters that look like polished metal over water.
fp = find('GenBasB.ttf', 'GentiumBasic-Bold.ttf', 'DejaVuSerif-Bold.ttf')
f = ImageFont.truetype(fp, 84 * 4)
im = Image.new('L', (256 * 4, 80 * 4), 0); d = ImageDraw.Draw(im)
cx = 26.
for ch in 'TARN':
    d.text((cx * 4, -22 * 4), ch, font=f, fill=255); cx += f.getlength(ch) / 4 + 3
bb = im.getbbox(); im = im.crop((bb[0] - 12, bb[1] - 12, bb[2] + 12, bb[3] + 12)).resize((248 * 4, 72 * 4), Image.LANCZOS)
g = np.asarray(im.resize((248, 72), Image.BOX), dtype=np.float64) / 255
sh = np.zeros((72, 256)); sh[:, 2:250] = g
out = np.zeros((72, 256, 4))
yy = np.arange(72)[:, None] / 72.
hor = .56 + .035 * np.sin(np.arange(256) / 11.) + .02 * np.sin(np.arange(256) / 4.3)
sky = np.array([70, 118, 178.]) + (np.array([255, 240, 205.]) - np.array([70, 118, 178.])) * np.clip(yy / .56, 0, 1)[..., None] ** 1.6
deep = np.array([54, 32, 26.]) + (np.array([232, 158, 78.]) - np.array([54, 32, 26.])) * np.clip((yy - .5) / .5, 0, 1)[..., None]
face = np.where((yy < hor[None])[..., None], sky, deep)
from_l = np.roll(sh, (1, 1), (0, 1)); edge = np.clip(sh - from_l, 0, 1); dark = np.clip(from_l - sh, 0, 1)
face = face * (1 - edge[..., None]) + np.array([255, 255, 246.]) * edge[..., None]
drop = np.maximum(np.roll(sh, (2, 2), (0, 1)), np.roll(sh, (1, 1), (0, 1)))
out[..., :3] = np.where(sh[..., None] > .4, face, 10)
out[..., 3] = np.where((sh > .4) | (drop > .5), 255, 0)
add('logo', out)

# --- Palettes -------------------------------------------------------------------
def to15(c):
    q = np.clip(np.round(c / 255 * 31), 0, 31).astype(int)
    return q[..., 0] | q[..., 1] << 5 | q[..., 2] << 10
def from15(v):
    v = np.asarray(v)
    return np.dstack([(v & 31), (v >> 5) & 31, (v >> 10) & 31]).reshape(-1, 3) * 255. / 31

def palettise(t):
    a = t['a']; mask = a[..., 3] > 127
    px = a[mask][:, :3]
    clear = not mask.all()
    n = 15 if clear else 16
    if t.get('ramp') == 'gray':
        pal = np.array([[0, 0, 0], [12, 12, 12]] + [[40 + 215 * i / 13.] * 3 for i in range(14)])
        idx = np.zeros(mask.shape, int); l = a[..., 0]
        idx[mask] = np.where(l[mask] < 30, 1, 2 + np.clip(np.round((l[mask] - 40) / 215 * 13), 0, 13)).astype(int)
        return pal, idx, True
    if t.get('stp'):
        # Effects use evenly spaced shades, dark to light: easy to cycle.
        l = a[..., :3].max(-1); top = max(1., l.max()); tint = a[..., :3].reshape(-1, 3)[l.argmax()] / top
        pal = np.array([[top * i / 15.] * 3 for i in range(16)]) * tint
        return pal, np.clip(np.round(l / top * 15), 0, 15).astype(int), False
    # k-means in plain RGB from a spread-out start
    u, cnt = np.unique((px / 8).astype(int), axis=0, return_counts=True); u = u * 8 + 4.
    cen = [u[cnt.argmax()]]
    for _ in range(n - 1):
        d2 = np.min([((u - c) ** 2).sum(1) for c in cen], 0) * cnt ** .45
        cen.append(u[d2.argmax()])
    cen = np.array(cen, float)
    for _ in range(24):
        k = ((u[:, None] - cen[None]) ** 2).sum(2).argmin(1)
        for i in range(len(cen)):
            s_ = k == i
            if s_.any(): cen[i] = (u[s_] * cnt[s_, None]).sum(0) / cnt[s_].sum()
    cen = cen[np.argsort(cen @ np.array([.3, .59, .11]))]
    idx = np.zeros(mask.shape, int)
    idx[mask] = ((px[:, None] - cen[None]) ** 2).sum(2).argmin(1) + (1 if clear else 0)
    pal = np.vstack([[[0, 0, 0]], cen]) if clear else cen
    return pal, idx, clear

# --- Layout ---------------------------------------------------------------------
pages = [(x, y) for x in (320, 384, 448, 512, 576) for y in (0, 256)] + [(x, 256) for x in (640, 704, 768, 832, 896)]
free = {p: [(0, 0, 256, 256)] for p in pages}
def place(w, h, only=None):
    best = None
    for p in ([only] if only else pages):
        for r in free[p]:
            x0, y0 = r[0], r[1]
            if r[2] >= w and r[3] >= h:
                k = (pages.index(p), y0, x0)
                if best is None or k < best[0]: best = (k, p, r)
        if best: break
    if not best: raise SystemExit('out of texture pages')
    _, p, r = best
    free[p].remove(r)
    if r[2] - w: free[p].append((r[0] + w, r[1], r[2] - w, h))
    if r[3] - h: free[p].append((r[0], r[1] + h, r[2], r[3] - h))
    return p, r[0], r[1]
UI = (640, 256)
ui_names = ['small', 'big', 'b_x', 'b_o', 'b_s', 'b_t', 'b_up', 'b_right', 'b_down', 'b_left', 'frame']
order = sorted(T, key=lambda t: (t['name'] not in ui_names, -t['h'], -t['w']))
fogn = fixn = 0
meta = {}; blob = bytearray()
vram = np.zeros((512, 1024), np.uint16)
for t in T:
    pal, idx, clear = palettise(t)
    v = to15(np.asarray(pal, float))
    v = np.where(v == 0, 0x0421, v)              # colour 0 means "transparent", so true black is not allowed
    if clear: v[0] = 0
    v = np.concatenate([v, np.zeros(16 - len(v), int)])[:16]
    if t.get('stp'): v[1:] |= 0x8000; v[0] = 0   # the darkest effect shade is transparent
    t['pal'], t['idx'] = v, idx
for t in order:
    w4 = (t['w'] + 3) // 4 * 4
    p, u, vv = place(w4, t['h'], UI if t['name'] in ui_names else None)
    if t.get('fog'): t['slot'] = fogn; fogn += 1
    else: t['slot'] = fixn; fixn += 1
    idx = np.zeros((t['h'], w4), int); idx[:, :t['w']] = t['idx']
    words = idx[:, 0::4] | idx[:, 1::4] << 4 | idx[:, 2::4] << 8 | idx[:, 3::4] << 12
    vram[p[1] + vv:p[1] + vv + t['h'], p[0] + u // 4:p[0] + u // 4 + w4 // 4] = words
    m = t['a'][..., 3] > 127
    avg = t['a'][m][:, :3].mean(0) if m.any() else np.zeros(3)
    if t.get('fog'):
        s_ = t['slot']; t['cl'] = ((480 + (16 if s_ >= 20 else 0)) << 6) | (s_ % 20)
    else:
        s_ = t['slot']; t['cl'] = ((480 + s_ // 4) << 6) | (60 + s_ % 4)
        vram[480 + s_ // 4, 960 + (s_ % 4) * 16:976 + (s_ % 4) * 16] = t['pal']
    meta[t['name']] = dict(x=p[0], y=p[1], u=u, v=vv, w=t['w'], h=t['h'], clut=int(t['cl']), fog=1 if t.get('fog') else 0,
                           avg=[int(c) for c in avg], pal=[int(c) for c in t['pal']], o=len(blob))
    blob += words.astype('<u2').tobytes()
# The same lake-bed texels under a second palette whose colours allow blending.
b = next(t for t in T if t['name'] == 'bed'); q = np.where(b['pal'] > 0, b['pal'] | 0x8000, 0)
cl = ((480 + fixn // 4) << 6) | (60 + fixn % 4); fixn += 1
# Standing pictures are drawn as two pieces, each as narrow as what it shows: a tree is
# mostly air beside its trunk, and the chip has to walk through all of it.
for t in T:
    if t['name'] not in ASPECT: continue
    on = t['a'][..., 3] > 127; h, w = on.shape
    def span(a, b):
        c = np.where(on[a:b].any(0))[0]; return (int(c[0]), int(c[-1]) + 1) if len(c) else (0, 1)
    best = min(range(4, h - 3), key=lambda v: v * np.diff(span(0, v))[0] + (h - v) * np.diff(span(v, h))[0])
    meta[t['name']]['cut'] = [best, *span(0, best), *span(best, h)]
meta['bedadd'] = dict(meta['bed'], clut=int(cl), fog=0, pal=[int(c) for c in q])
assert fogn <= 40, fogn
assert fixn <= 128
out = dict(tex=meta, fonts=FONTS, fish=SHAPE)
with open(os.path.join(ROOT, 'src', 'data', 'textures.js'), 'w') as fh:
    fh.write('// Generated by tools/pack-textures.py. Do not edit.\n')
    fh.write('export const PACK = ' + json.dumps(out, separators=(',', ':'), ensure_ascii=False) + ';\n')
    fh.write("export const TEXELS = '" + base64.b64encode(bytes(blob)).decode() + "';\n")
# Preview: every texture page decoded through its palette.
os.makedirs(os.path.join(ROOT, 'assets-src', 'preview'), exist_ok=True)
sheet = Image.new('RGB', (256 * 5, 256 * 3), (40, 0, 40))
for t in T:
    mt = meta[t['name']]; pi = pages.index((mt['x'], mt['y']))
    c = from15(t['pal'] & 0x7fff).reshape(16, 3)[t['idx']]
    if not t.get('stp'): c[t['pal'][t['idx']] == 0] = (90, 0, 90)
    sheet.paste(Image.fromarray(c.astype(np.uint8)), (pi % 5 * 256 + mt['u'], pi // 5 * 256 + mt['v']))
sheet.save(os.path.join(ROOT, 'assets-src', 'preview', 'pages.png'))
used = sum(256 * 256 - sum(r[2] * r[3] for r in free[p]) for p in pages)
print(f'{len(T)} textures, {fogn} fogged palettes, {fixn} fixed, {used // 2 // 1024} KB of texels, pack {len(blob) // 1024} KB')
