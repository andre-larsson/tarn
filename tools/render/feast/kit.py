# Modelling kit for the feast: distance fields turned into meshes, outlines turned on
# a lathe, and colours painted by formula, one per corner. Runs inside Blender only.
import bpy, math, numpy as np, openvdb
from mathutils import Matrix, Vector
A = np.array
def lin(c):
    if isinstance(c, str): c = [int(c[i:i+2], 16) / 255 for i in (1, 3, 5)]
    c = np.asarray(c, float); return np.where(c <= .04045, c / 12.92, ((c + .055) / 1.055) ** 2.4)
def ss(a, b, x): t = np.clip((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t)
def mix(a, b, k): k = np.asarray(k)[..., None]; return a * (1 - k) + b * k
def _h(i): n = (i[..., 0] * 374761393 + i[..., 1] * 668265263 + i[..., 2] * 2147483647) & 0xffffffff; n = ((n ^ (n >> 13)) * 1274126177) & 0xffffffff; return ((n ^ (n >> 16)) & 0xffff) / 65535.
def noise(P, f=1.):
    P = np.asarray(P, float) * f; i = np.floor(P).astype(np.int64); q = P - i; q = q * q * (3 - 2 * q); r = 0
    for dx in (0, 1):
        for dy in (0, 1):
            for dz in (0, 1): r = r + _h(i + A([dx, dy, dz])) * (q[..., 0] if dx else 1 - q[..., 0]) * (q[..., 1] if dy else 1 - q[..., 1]) * (q[..., 2] if dz else 1 - q[..., 2])
    return r
def fbm(P, f=1., n=4): return sum(noise(P + 7.3 * k, f * 2 ** k) * .5 ** (k + 1) for k in range(n))
def ell(P, c, r): p = P - A(c); r = A(r, float); k0 = np.linalg.norm(p / r, axis=-1); k1 = np.linalg.norm(p / r ** 2, axis=-1); return k0 * (k0 - 1) / np.maximum(k1, 1e-9)
def cap(P, a, b, ra, rb=None): rb = ra if rb is None else rb; a = A(a, float); d = A(b, float) - a; p = P - a; h = np.clip((p @ d) / max(d @ d, 1e-9), 0, 1); return np.linalg.norm(p - h[..., None] * d, axis=-1) - (ra + (rb - ra) * h)
def smin(a, b, k): h = np.maximum(k - np.abs(a - b), 0) / k; return np.minimum(a, b) - h * h * k * .25
def smax(a, b, k): return -smin(-a, -b, k)
def tube(P, pts, r, k=.004):
    r = r if hasattr(r, '__len__') else [r] * len(pts); d = 9.
    for i in range(len(pts) - 1): c = cap(P, pts[i], pts[i + 1], r[i], r[i + 1]); d = c if i == 0 else smin(d, c, k)
    return d
def mc(fn, lo, hi, res):         # the surface where the distance is zero
    ax = [np.arange(lo[i], hi[i] + res, res) for i in range(3)]; G = np.stack(np.meshgrid(*ax, indexing='ij'), -1); D = np.pad(fn(G) / res, 1, constant_values=3.)
    g = openvdb.FloatGrid(3.); g.copyFromArray(np.clip(D, -3, 3).astype(np.float32)); V, T, Q = g.convertToPolygons(0., 0.); return V * res + A(lo) - res, [tuple(f) for f in Q.tolist()] + [tuple(f) for f in T.tolist()]
MATS = {}
def mat(rough=.6, spec=.4, metal=0, emit=0, glass=0, tint=None, tex=None, coat=0, ior=1.45, bump=None):
    key = (rough, spec, metal, emit, glass, str(tint), tex, coat, ior, bump)
    if key in MATS: return MATS[key]
    m = bpy.data.materials.new('m%d' % len(MATS)); MATS[key] = m; m.use_nodes = True; N = m.node_tree.nodes; L = m.node_tree.links; b = next(n for n in N if n.type == 'BSDF_PRINCIPLED'); out = next(n for n in N if n.type == 'OUTPUT_MATERIAL')
    for k, v in {'Roughness': rough, 'Specular IOR Level': spec, 'Metallic': metal, 'Transmission Weight': glass, 'IOR': ior, 'Coat Weight': coat}.items(): b.inputs[k].default_value = v
    if tex:
        t = N.new('ShaderNodeTexImage'); t.image = bpy.data.images.load(tex, check_existing=True); src = t.outputs[0]
        if tint is not None: x = N.new('ShaderNodeMix'); x.data_type = 'RGBA'; x.blend_type = 'MULTIPLY'; x.inputs[0].default_value = 1; L.new(src, x.inputs[6]); x.inputs[7].default_value = (*tint, 1); src = x.outputs[2]
        L.new(src, b.inputs['Base Color'])
        if tex.endswith('pike.png'): L.new(t.outputs[1], b.inputs['Alpha'])
        if bump: u = N.new('ShaderNodeBump'); u.inputs['Strength'].default_value = bump; u.inputs['Distance'].default_value = .02; L.new(t.outputs[0], u.inputs['Height']); L.new(u.outputs[0], b.inputs['Normal'])
    elif tint is not None: b.inputs['Base Color'].default_value = (*tint, 1)
    else: a = N.new('ShaderNodeVertexColor'); a.layer_name = 'Col'; L.new(a.outputs[0], b.inputs['Base Color'])
    if emit: b.inputs['Emission Strength'].default_value = emit; b.inputs['Emission Color'].default_value = (*(tint if tint is not None else (1, 1, 1)), 1)
    if glass:       # no refraction: clear, with a reflection that grows towards the edge
        tc = tint if tint is not None else (1, 1, 1); t = N.new('ShaderNodeBsdfTransparent'); t.inputs[0].default_value = (*tc, 1); h = N.new('ShaderNodeBsdfGlossy'); h.inputs['Roughness'].default_value = .08; s = N.new('ShaderNodeEmission'); s.inputs[0].default_value = (1, .80, .58, 1); s.inputs[1].default_value = .16; g = N.new('ShaderNodeAddShader'); L.new(h.outputs[0], g.inputs[0]); L.new(s.outputs[0], g.inputs[1]); w = N.new('ShaderNodeLayerWeight'); w.inputs[0].default_value = .22; x = N.new('ShaderNodeMixShader'); p = N.new('ShaderNodeLightPath'); y = N.new('ShaderNodeMath'); y.operation = 'SUBTRACT'; y.use_clamp = True
        L.new(w.outputs['Fresnel'], y.inputs[0]); L.new(p.outputs['Is Shadow Ray'], y.inputs[1]); L.new(y.outputs[0], x.inputs[0]); L.new(t.outputs[0], x.inputs[1]); L.new(g.outputs[0], x.inputs[2]); src = x
        if emit: e = N.new('ShaderNodeEmission'); e.inputs[0].default_value = (*tc, 1); e.inputs[1].default_value = emit; q = N.new('ShaderNodeAddShader'); L.new(x.outputs[0], q.inputs[0]); L.new(e.outputs[0], q.inputs[1]); src = q
        L.new(src.outputs[0], out.inputs[0])
    return m
def obj(V, F, m, col=None, parent=None, smooth=True, uv=None, name='o'):
    V = np.asarray(V, np.float32); F = [tuple(f) for f in np.asarray(F).tolist()] if not isinstance(F, list) else F
    if len(F) > 8 and uv is None:
        Q = A([f[:3] for f in F]); a, b, c_ = V[Q[:, 0]].astype(float), V[Q[:, 1]].astype(float), V[Q[:, 2]].astype(float); o_ = V.mean(0)
        if np.einsum('ij,ij->i', a - o_, np.cross(b - o_, c_ - o_)).sum() < 0: F = [f[::-1] for f in F]
    me = bpy.data.meshes.new(name); me.from_pydata(V, [], F); me.update()
    if col is not None: c = col(V.astype(float)) if callable(col) else np.broadcast_to(lin(col) if isinstance(col, str) else np.asarray(col, float), (len(V), 3)); a = me.color_attributes.new('Col', 'FLOAT_COLOR', 'POINT'); a.data.foreach_set('color', np.c_[np.clip(c, 0, 1), np.ones(len(V))].astype(np.float32).ravel())
    if uv is not None: l = me.uv_layers.new(); l.data.foreach_set('uv', np.asarray(uv, np.float32).ravel())
    if smooth: me.polygons.foreach_set('use_smooth', [True] * len(me.polygons))
    me.materials.append(m); o = bpy.data.objects.new(name, me); bpy.context.collection.objects.link(o); o.parent = parent; return o
def empty(parent=None, at=(0, 0, 0)): o = bpy.data.objects.new('e', None); bpy.context.collection.objects.link(o); o.parent = parent; o.location = at; return o
def crisp_edges(prof):           # a ring close to each corner, or smooth shading rounds the corner off
    out = [prof[0]]
    for a, b in zip(prof, prof[1:]):
        if math.dist(a, b) > .006: out += [(a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f) for f in (.05, .95)]
        out.append(b)
    return out
def lathe(prof, n=40):
    p = A(crisp_edges(prof), float); a = np.arange(n) / n * 2 * np.pi; V = np.stack([np.outer(p[:, 0], np.cos(a)), np.outer(p[:, 0], np.sin(a)), np.repeat(p[:, 1:2], n, 1)], -1).reshape(-1, 3); m = len(p)
    return V, [(i * n + j, i * n + (j + 1) % n, (i + 1) * n + (j + 1) % n, (i + 1) * n + j) for i in range(m - 1) for j in range(n)]
def fine(prof, step=.004):       # more rings, so that painted stripes have an edge
    out = [prof[0]]
    for a, b in zip(prof, prof[1:]): n = max(1, int(math.dist(a, b) / step)); out += [(a[0] + (b[0] - a[0]) * i / n, a[1] + (b[1] - a[1]) * i / n) for i in range(1, n + 1)]
    return out
def ball(c, r, m, col, parent=None, n=24, rot=None):
    a = np.linspace(0, np.pi, n); V, F = lathe([(math.sin(t), -math.cos(t)) for t in a], n * 2); V = V * A(r); 
    if rot is not None: V = V @ np.array(rot.to_3x3()).T
    return obj(V + A(c), F, m, col, parent)
