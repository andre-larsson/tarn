# The clips of the feast, one Blender run per clip: 320 x 176, 15 frames a second.
# Started by tools/render/feast.mjs. By hand:
#   blender -b --factory-startup --python tools/render/feast/shots.py -- clip [first last step [scale]]
import sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from people import *; from table import *
argv = sys.argv[sys.argv.index('--') + 1:]; name = argv[0]; fr = [int(a) for a in argv[1:4]]; scale = int(argv[4]) if len(argv) > 4 else 1
FPS, TAU = 15, 2 * math.pi
# clip: (frames, first frame of the loop at its end or -1 if it is played to and fro, what is on the table, how full his bottle is)
CLIPS = {'table': (45, 0, 'sill', .62), 'tableEel': (45, 0, 'eel', .62), 'food': (48, -1, 'sill', .62), 'sill': (45, -1, 'sill', .62), 'nils': (30, 0, 'sill', .62), 'gosta': (36, 0, 'sill', .62), 'eel': (30, -1, 'one', .62), 'eels': (36, -1, 'six', .62), 'bottles': (24, -1, 'sill', .62),
         'quiet': (30, 0, 'sill', .62), 'look': (78, 54, 'sill', .62), 'turn': (48, 24, 'sill', 0), 'bottle': (24, -1, 'sill', 0), 'skal': (54, 30, 'sill', 0), 'play': (35, 0, 'sill', 0)}
N, FROM, FOOD, MALORT = CLIPS[name]; LOOP = (N - max(0, FROM)) / FPS; a, b, st = fr if fr else (0, N - 1, 1)

bpy.ops.wm.read_factory_settings(use_empty=True); sc = bpy.context.scene; r = sc.render; r.engine = 'CYCLES'; r.resolution_x = 320 * scale; r.resolution_y = 176 * scale; r.resolution_percentage = 100; r.image_settings.file_format = 'PNG'; r.use_persistent_data = True
# Light the way it was done then: straight from the lamps, one bounce, no caustics.
c = sc.cycles; c.device = 'GPU'; p = bpy.context.preferences.addons['cycles'].preferences; p.compute_device_type = 'OPTIX'; p.get_devices()
for d in p.devices: d.use = d.type == 'OPTIX'
c.samples = 128; c.use_adaptive_sampling = False; c.use_denoising = True; c.denoiser = 'OPENIMAGEDENOISE'; c.denoising_input_passes = 'RGB_ALBEDO_NORMAL'; c.denoising_prefilter = 'ACCURATE'
c.max_bounces = 10; c.diffuse_bounces = 1; c.glossy_bounces = 3; c.transmission_bounces = 10; c.transparent_max_bounces = 16; c.caustics_reflective = c.caustics_refractive = False; c.sample_clamp_indirect = 3; c.sample_clamp_direct = 12
sc.view_settings.view_transform = 'Standard'; sc.view_settings.exposure = .42
w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True; w.node_tree.nodes['Background'].inputs[0].default_value = (.10, .075, .07, 1); w.node_tree.nodes['Background'].inputs[1].default_value = .35
def light(kind, at, to, e, col, size, **k): l = bpy.data.lights.new('l', kind); l.energy = e; l.color = col; o = bpy.data.objects.new('l', l); bpy.context.collection.objects.link(o); o.location = at; o.rotation_euler = (Vector(to) - Vector(at)).to_track_quat('-Z', 'Y').to_euler(); setattr(l, 'size' if kind == 'AREA' else 'shadow_soft_size', size); [setattr(l, q, v) for q, v in k.items()]; return l
light('AREA', (-.6, -1.5, 2.35), (0, .9, 1.0), 26, (1, .74, .46), .5); light('AREA', (.1, .3, 2.42), (.1, .35, .75), 12, (1, .66, .36), .35); light('SPOT', (-2.4, -2.2, 1.9), (.4, 1.2, 1.1), 26, (.42, .55, 1.), .2, spot_size=1.2, spot_blend=.6); light('POINT', (-2.45, -2.0, .55), (0, 0, 0), 9, (1, .42, .12), .15); light('AREA', (1.9, 2.1, 2.3), (.2, 1.0, 1.1), 10, (1, .62, .34), .3)
photo = room(); lay(FOOD, MALORT)
KEY = ['inga', 'nils', 'gosta', 'britt']; P = dict(zip(KEY, [Person(at, WHO[k]) for k, at in zip(KEY, [(-.90, 1.02), (-.29, 1.03), (.36, 1.03), (.96, 1.02)])]))
SIDE = dict(inga=1, nils=-1, gosta=-1, britt=-1); REST = dict(inga=(.16, -.30, .285), nils=(.17, -.30, .27), gosta=(.17, -.31, .27), britt=(.15, -.29, .285)); TWIST = dict(inga=.18, nils=.05, gosta=-.06, britt=-.22); FACE = dict(inga=.34, nils=.22, gosta=-.22, britt=-.38); IDX = {k: i for i, k in enumerate(KEY)}
GL = {}; STAND = {}
for k, q in P.items():       # a glass in the hand, and the same one beside the plate
    n0 = len(bpy.data.objects); g = empty(q.arm[SIDE[k]][2][True].parent); snapsglass(g); GL[k] = [o for o in bpy.data.objects if o.parent == g]; g = empty(None, (q.seat.location.x + SIDE[k] * .15, .40, TOP + .053)); snapsglass(g); STAND[k] = [o for o in bpy.data.objects if o.parent == g]
if name == 'play': ACC = accordion(P['nils'].hip)
cam = bpy.data.cameras.new('cam'); co = bpy.data.objects.new('cam', cam); bpy.context.collection.objects.link(co); sc.camera = co; cam.sensor_width = 36
def look(at, to, lens): co.location = at; co.rotation_euler = (Vector(to) - Vector(at)).to_track_quat('-Z', 'Y').to_euler(); cam.lens = lens
def wide(x=0., y=0.): look((.02 + x, -1.95 + y, 1.60), (.0, .9, 1.10), 36)
E3 = lambda a, b, t: float(ss(a, b, t))
S = lambda n, t, ph=0.: math.sin(TAU * n * t / LOOP + ph)          # n whole turns in one loop, so that the end meets the start
per = lambda hz: max(1, round(hz * LOOP))                           # about so many turns a second

# One pose: how far the body and the head turn (0 is towards us, 1 is the wall behind), the mood, and the hands.
BACK = dict(inga=(1.15, 1.5), nils=(-1.15, -1.45), gosta=(-1.15, -1.35), britt=(-1.15, -1.25))
def sit(k, t, back=0., headback=None, face=None, pitch=-.05, roll=0., lean=0., bob=0., mood=(.0, .3, .36), eyes=(0, 0), wide=0., hold=None, rest=None, twist=None, tilt=-.05, turnto=None):
    q = P[k]; s = SIDE[k]; hb = back if headback is None else headback; f = FACE[k] if face is None else face; tw = TWIST[k] if twist is None else twist; bt, bh = BACK[k]
    q.hip.rotation_euler = (-.03 + lean, 0, tw * (1 - back) + bt * back); q.hip.location = (0, 0, bob); q.hd.rotation_euler = (pitch, roll, f * (1 - hb) + bh * hb); q.head.mood(*mood, eyes, wide)
    for o in GL[k]: o.hide_render = hold is None
    for o in STAND[k]: o.hide_render = hold is not None
    x, y, z = REST[k]
    if hold is not None: q.reach(s, hold, True, tilt, 0)
    else: q.reach(s, (s * (x + .02 + .03 * back), y + .20 * back, z - .12 * back), False)
    if rest is None: q.reach(-s, (-s * (x + .04 * back), y + .22 * back, z - .12 * back), False)
    else: q.reach(-s, *rest)
def flicker(t):
    for i, (f, l) in enumerate(CANDLES): k = 1 + .10 * S(per(1.7), t, i * 2) + .06 * S(per(3.6), t, i); l.energy = 3.2 * k; f.scale = (1, 1, .90 + .13 * k); f.rotation_euler = (.06 * S(per(1.1), t, i), .07 * S(per(.8), t, i * 3), 0)
def breathe(k, t): i = IDX[k]; return .010 * S(1, t, i * 1.7)
def nailed(tilt=0., drop=0.): photo.rotation_euler = (0, tilt, 0); photo.location = (-.7, 2.5 - (.05 if drop else 0), 1.88 - drop)

def toast(t):                    # glasses up, a laugh, and down again
    wide(.03 * S(1, t), 0)
    for i, k in enumerate(KEY):
        a = E3(.25 + .10 * i, .85 + .10 * i, t) * (1 - E3(2.25 + .06 * i, 2.8, t)); lau = .5 + .5 * S(5, t, i * 1.7); s = SIDE[k]
        sit(k, t, face=FACE[k] * (.6 + .6 * a), pitch=-.04 - .15 * a - .05 * lau * a, roll=[.05, -.07, .07, -.08][i] * a, lean=.05 * a + .012 * lau * a, bob=.005 * lau * a, mood=(.10 + a * (.42 + .35 * lau), .5 + .5 * a, .28 + .40 * a * [1, 1, .7, 1][i]), hold=(s * (.13 + .03 * a), -.27 - .06 * a, .40 + .19 * a))
def quiet(t):                    # they look at their plates
    wide()
    for i, k in enumerate(KEY): sit(k, t, face=FACE[k] * .5, pitch=.20 + .03 * S(1, t, i * 2), lean=breathe(k, t), mood=(0, .08, .34), eyes=(.12 * S(1, t, i), .25))
def lookback(t):                 # the photograph swings, falls, and everybody turns round
    wide(); T = t - .45; F = T - .75; land = 1.12
    if T < 0: nailed()
    elif F < 0: nailed(.32 * (1 - math.exp(-T * 9) * math.cos(T * 15)))
    else: d = min(land, 4.9 * F * F); u = max(0., F - .478); nailed(.32 + min(F, .478) * 1.1 - .10 * (1 - math.exp(-u * 12)), max(1e-3, d - .05 * math.exp(-u * 9) * abs(math.sin(u * 22))))
    for i, k in enumerate(KEY):
        go = 1.78 + [.0, .10, .22, .14][i]; b_ = E3(go, go + .6, t); h = E3(go - .08, go + .34, t); jump = math.exp(-((t - 1.74) / .08) ** 2); m = .02 * S(1, t, i * 1.9) * (t > FROM / FPS)
        sit(k, t, back=b_, headback=h, face=FACE[k] * .5, pitch=.20 * (1 - max(h, jump)) - .10 * h + m, roll=m, lean=-.05 * jump + breathe(k, t) * b_, bob=.018 * jump, mood=(.35 * max(h, jump), .08 * (1 - h), .34 * (1 - max(h, jump)) + .02), wide=max(h, jump))
def turn(t):                     # and round again, to an empty bottle
    wide(); nailed(.70, 1.12); AT = dict(inga=1.0, nils=.80, gosta=.36, britt=-.24); slow = t > FROM / FPS
    for i, k in enumerate(KEY):
        go = .30 + [.0, .12, .05, .20][i]; h = E3(go, go + .45, t); b_ = E3(go + .05, go + .65, t); m = .025 * S(1, t, i * 1.9) * slow
        sit(k, t, back=1 - b_, headback=1 - h, face=AT[k] * .75, twist=AT[k] * .30, pitch=.16 * h - .10 * (1 - h) + m, roll=[.05, -.05, .06, -.05][i] * h, lean=.10 * b_ + breathe(k, t) * b_, mood=([.30, .42, .22, .36][i], 0, .0), eyes=(AT[k] * .2, .2), wide=[.8, 1, .7, 1][i])
def skal(t):                     # Inga, to the wall
    nailed(.70, 1.12); up = E3(.35, 1.2, t); slow = t > FROM / FPS; look((-.10 - .03 * up, -1.35, 1.46), (-.32, 1.0, 1.24), 38)
    for i, k in enumerate(KEY):
        if k == 'inga': sit(k, t, back=.72, headback=.62, pitch=-.12 - .10 * up + .02 * S(1, t) * slow, lean=.02, mood=(.10 + .12 * up, .75, .30), hold=(.10, -.28 - .04 * up, .42 + .30 * up + .008 * S(1, t) * slow), tilt=0)
        else: h = E3(.6 + .15 * i, 1.3 + .15 * i, t); sit(k, t, back=.10 * h, headback=.50 * h, face=[0, -.5, -.6, -.7][i], pitch=.08 - .12 * h + .015 * S(1, t, i) * slow, lean=breathe(k, t), mood=(.05, .35 * h, .25), wide=.35 * (1 - h))
def play(t):                     # he hangs again, a little crooked, and Nils plays
    wide(.03 * S(1, t)); nailed(-.05); x = .165 + .050 * S(1, t); L, R, B = ACC; z = .30; L.location = (-x, -.255, z); R.location = (x, -.255, z); B.location = (0, -.255, z); B.scale = (x - .03, 1, 1); L.rotation_euler = (0, .10 * S(1, t), 0); R.rotation_euler = (0, -.10 * S(1, t), 0)
    for i, k in enumerate(KEY):
        sway = S(1, t, 0 if i % 2 else .5); s = SIDE[k]
        if k == 'nils': sit(k, t, face=-.18 + .12 * S(1, t), pitch=.06 + .05 * S(2, t), roll=.12 * S(1, t), lean=.02, bob=.004 * S(2, t), mood=(.12, .8, .62)); q = P[k]; [o.__setattr__('hide_render', True) for o in GL[k]]; q.reach(-1, (-x - .035, -.27, z + .02), True, 0, .4); q.reach(1, (x + .045, -.27, z + .03 + .02 * S(4, t)), True, 0, -.4)
        else: sit(k, t, face=FACE[k] * .9, pitch=-.06 + .04 * S(2, t, i), roll=.10 * sway, lean=.03 * S(1, t, i), bob=.006 * S(2, t, i), mood=(.18 + .20 * (.5 + .5 * S(2, t, i)), .9, .40), hold=(s * .13, -.29, .46 + .02 * S(2, t, i)))
def chat(t):                     # what they do behind the food
    for i, k in enumerate(KEY): sit(k, t, face=FACE[k] * (1 + .3 * S(1, t, i)), pitch=.02 + .03 * S(1, t, i * 2), lean=breathe(k, t), mood=(.12 + .12 * S(per(2.2), t, i * 2), .6, .35))
# The camera glides over the food, one way in the clip and back when it is played backwards.
glide = lambda t: -math.cos(math.pi * t * FPS / (N - 1))
def food(t): chat(t); x = .28 * glide(t); look((x, -.98, 1.62), (.9 * x, .10, .78), 33)
def sill(t): chat(t); x = -.02 + .18 * glide(t); look((x, -.84, 1.18), (x, -.09, .795), 34)
def eel(t): chat(t); x = -.02 + .10 * glide(t); look((x, -.92, 1.34), (-.01 + .5 * x, .02, .79), 38)
def eels(t): chat(t); x = .02 + .16 * glide(t); look((x, -1.02, 1.50), (.03 + .8 * x, .04, .78), 34)
def bottles(t): chat(t); x = .022 * glide(t); look((.70 + x, -.62, .93), (.73, .20, .868), 60)
def nils(t):                     # proud of his fish
    look((-.06 + .015 * S(1, t), -.92, 1.38), (-.30, 1.0, 1.13), 40); chat(t); lau = .5 + .5 * S(per(2.6), t); sit('nils', t, face=.12 + .10 * S(1, t), pitch=-.12 - .05 * lau, roll=-.05, lean=.03 + .012 * lau, bob=.005 * lau, mood=(.35 + .35 * lau, 1., .60), hold=(-.15, -.29, .47 + .01 * lau)); sit('inga', t, face=.75, pitch=.0, mood=(.05, .5, .30), lean=breathe('inga', t)); sit('gosta', t, face=-.7, pitch=-.02, mood=(.0, .1, .45), lean=breathe('gosta', t))
def gosta(t):                    # and the other one, about the name of it
    look((.14 + .015 * S(1, t), -.92, 1.38), (.06, 1.0, 1.15), 40); chat(t); talk = .5 + .5 * S(per(3.2), t) * S(per(1.1), t, 1); sit('gosta', t, face=-.45, pitch=-.06 + .04 * S(per(1.4), t), roll=.05, lean=.04, mood=(.08 + .35 * talk, .2, .12), eyes=(-.2, 0), rest=((.15, -.30, .52 + .02 * S(per(1.4), t)), 'point', 0, 0)); sit('nils', t, face=.42 + .22 * S(per(1.0), t), pitch=.05, mood=(.0, .0, .42), lean=-.02, wide=0); sit('inga', t, face=.7, pitch=.02, mood=(0, .6, .4)); sit('britt', t, face=-.8, pitch=.0, mood=(.2 + .15 * S(per(2.2), t), .9, .5))
DO = dict(table=toast, tableEel=toast, food=food, sill=sill, nils=nils, gosta=gosta, eel=eel, eels=eels, bottles=bottles, bottle=bottles, quiet=quiet, look=lookback, turn=turn, skal=skal, play=play)

tmp = OUT + '%s_%d.png' % (name, os.getpid()); film = []
for f in range(a, b + 1, st):
    t = f / FPS; flicker(t); DO[name](t); c.seed = f; r.filepath = tmp; bpy.ops.render.render(write_still=True); im = bpy.data.images.load(tmp); q = np.empty(320 * scale * 176 * scale * 4, np.float32); im.pixels.foreach_get(q); film.append((q.reshape(176 * scale, 320 * scale, 4)[::-1, :, :3] * 255 + .5).astype(np.uint8)); bpy.data.images.remove(im)
os.remove(tmp); np.concatenate(film).tofile(OUT + name + ('.rgb' if not fr else '.test.rgb')); print('CLIP', name, len(film), 'frames', FROM)
