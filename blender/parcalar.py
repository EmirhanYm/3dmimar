# 3D ev turu için parça kütüphanesi: mobilya, kapı, pencere, bitki ve ağaçlar.
#
# Çalıştırma (proje klasöründen):
#   blender -b --factory-startup -P blender/parcalar.py              → assets/parcalar.glb ve blender/parcalar.blend
#   blender -b blender/parcalar.blend -P blender/onizle.py -- a.png   → parçaların toplu resmi
#
# Her parça sahnede adıyla durur; "boy" özelliği (genişlik, yükseklik, derinlik) sitede plandaki ölçüye
# uydurmak için kullanılır. Köşe ve eşya altı gölgeleri Cycles ile hesaplanıp köşe renklerine yazılır,
# böylece telefonda ek hesap gerektirmeden görünür.
import math
import os
import sys

import bpy
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import geo as G  # noqa: E402

ROOT = os.path.dirname(HERE)
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene


# ───────── dokular (kenarları birleşen) ─────────
def fft_noise(n, sx, sy, seed, power=1.6):
    """Döşenebilir gürültü; sx, sy büyüdükçe o yönde uzar. 0–1 aralığında."""
    r = np.random.default_rng(seed)
    fx = np.fft.fftfreq(n)[None, :] * n * sx
    fy = np.fft.fftfreq(n)[:, None] * n * sy
    f = np.sqrt(fx ** 2 + fy ** 2)
    f[0, 0] = 1
    spec = np.fft.fft2(r.normal(size=(n, n))) / f ** power
    spec[0, 0] = 0
    a = np.real(np.fft.ifft2(spec))
    a = (a - a.mean()) / a.std()
    return np.clip(a * .2 + .5, 0, 1)


def image(name, rgb, srgb=True):
    h, w = rgb.shape[:2]
    im = bpy.data.images.new(name, w, h, alpha=False)
    if not srgb:
        im.colorspace_settings.name = 'Non-Color'
    px = np.ones((h, w, 4), np.float32)
    px[..., :3] = np.clip(rgb, 0, 1)
    im.pixels.foreach_set(px.ravel())
    im.pack()
    return im


def hexc(h):
    return np.array([int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)])


def wood(name, dark, mid, light, seed, n=512):
    grain = fft_noise(n, 9, .55, seed, 1.5)               # damar u boyunca uzar
    wide = fft_noise(n, 5, .9, seed + 1, 2.2)
    pores = fft_noise(n, 14, .12, seed + 2, .7)
    t = np.clip(.6 * wide + .4 * grain, 0, 1)[..., None]
    rings = (.5 + .5 * np.sin(wide * 34))[..., None]
    c = np.where(t < .5, hexc(dark) + (hexc(mid) - hexc(dark)) * t * 2, hexc(mid) + (hexc(light) - hexc(mid)) * (t * 2 - 1))
    c = c * (1 - .10 * rings) * (1 - .16 * np.clip(pores - .6, 0, 1)[..., None] * 2.5)
    return image(name, c)


def normal_map(name, height, strength):
    dx = (np.roll(height, -1, 1) - np.roll(height, 1, 1)) * strength
    dy = (np.roll(height, -1, 0) - np.roll(height, 1, 0)) * strength
    ln = np.sqrt(dx ** 2 + dy ** 2 + 1)
    return image(name, np.stack([-dx / ln * .5 + .5, -dy / ln * .5 + .5, 1 / ln * .5 + .5], -1), srgb=False)


def weave(n=256, threads=32):
    y, x = np.mgrid[0:n, 0:n] / n * threads * 2 * math.pi
    a, b = np.sin(x / 2) ** 2, np.sin(y / 2) ** 2
    over = (np.sin(x / 2 + math.pi / 4) * np.sin(y / 2 + math.pi / 4) > 0)
    return np.where(over, a, b) * .75 + fft_noise(n, 1, 1, 5, .6) * .25


def stone(name, base, spread, seed, n=512):
    a = fft_noise(n, 1, 1, seed, 1.9)[..., None]
    b = fft_noise(n, 1, 1, seed + 1, .35)[..., None]
    v = np.abs(fft_noise(n, 1, 1, seed + 2, 2.1) - .5)[..., None]
    c = hexc(base) + (a - .5) * spread + (b - .5) * spread * .8 + np.clip(.012 - v, 0, 1) * 9 * spread
    return image(name, c)


# ───────── malzemeler ─────────
MATS, TILE = {}, {}


def mat(name, color='ffffff', rough=.8, metal=0., tex=None, normal=None, nstr=1., tile=1., alpha=1., emit=None):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    p = nt.nodes['Principled BSDF']
    lin = [c / 12.92 if c <= .04045 else ((c + .055) / 1.055) ** 2.4 for c in hexc(color)]
    p.inputs['Base Color'].default_value = (*lin, 1)
    p.inputs['Roughness'].default_value = rough
    p.inputs['Metallic'].default_value = metal
    p.inputs['Alpha'].default_value = alpha
    if alpha < 1:
        m.surface_render_method = 'BLENDED'
    if tex:
        t = nt.nodes.new('ShaderNodeTexImage')
        t.image = tex
        nt.links.new(t.outputs[0], p.inputs['Base Color'])
    if normal:
        t = nt.nodes.new('ShaderNodeTexImage')
        t.image = normal
        nm = nt.nodes.new('ShaderNodeNormalMap')
        nm.inputs[0].default_value = nstr
        nt.links.new(t.outputs[0], nm.inputs[1])
        nt.links.new(nm.outputs[0], p.inputs['Normal'])
    if emit:
        p.inputs['Emission Color'].default_value = (*[c ** 2.2 for c in hexc(emit[0])], 1)
        p.inputs['Emission Strength'].default_value = emit[1]
    m.use_backface_culling = name not in ('yaprak', 'agac_yaprak')
    MATS[name], TILE[name] = m, tile
    return m


FAB = normal_map('kumas_n', weave(), 2.2)
mat('kumas', 'c2bcaf', .96, normal=FAB, nstr=.3, tile=.13)
mat('kumas_krem', 'e6dfd1', .96, normal=FAB, nstr=.3, tile=.13)
mat('kumas_koyu', '56657a', .96, normal=FAB, nstr=.35, tile=.13)
mat('keten', 'f3f0ea', .97, normal=FAB, nstr=.15, tile=.1)
mat('ortu', '8b9c8f', .97, normal=FAB, nstr=.45, tile=.16)
mat('mese', rough=.55, tex=wood('mese', 'a77d4e', 'c39a68', 'd8b586', 3), tile=.9)
mat('ceviz', rough=.48, tex=wood('ceviz', '3f2a1c', '64452f', '84604a', 9), tile=.9)
mat('mermer', rough=.22, tex=stone('mermer', 'e9e6e1', .10, 31), tile=1.2)
mat('lake', 'eae6de', .42)
mat('lake_koyu', '6d7469', .5)
mat('beyaz', 'f8f8f6', .16)
mat('siyah', '232427', .45, .3)
mat('krom', 'cfd3d6', .16, 1.)
mat('pirinc', 'b9955f', .28, 1.)
mat('siyah_cam', '0d0e10', .06, .1)
mat('ekran', '0b0c0f', .14, .2)
mat('ayna', 'e6edf2', .03, 1.)
mat('cam', 'dcecf5', .03, 0, alpha=.14)
mat('pvc', '34383c', .42, .2)
mat('kapi', 'f3f1ec', .4)
mat('toprak', 'b8795b', .85)
mat('humus', '33271d', 1.)
mat('yaprak', '557a45', .72)
mat('agac_yaprak', '7ba05a', .85)
mat('kabuk', '6d5642', .95)
mat('abajur', 'f3ead9', .9, emit=('ffe6bd', .35))
mat('lamba', 'ffffff', .6, emit=('fff2da', 1.))
GRAIN = {'mese', 'ceviz'}


# ───────── parça kurucu ─────────
class Asset:
    def __init__(self, name, size, floor=True, ao=True, **extra):
        self.name, self.size, self.floor, self.ao, self.extra = name, size, floor, ao, extra
        self.V, self.N, self.F, self.UV, self.M, self.C, self.mats = [], [], [], [], [], [], []

    def add(self, m, part, at=(0, 0, 0), rot=None, grain=None, alt=True):
        """alt=False: hiç görünmeyen alt yüzleri atar."""
        V, F, N = part[:3]
        C = part[3] if len(part) > 3 else None
        if not alt:
            F = [f for f in F if min(N[i][1] for i in f) > -.95 or max(N[i][1] for i in f) > -.6]
        local = V.copy()
        if alt and m not in ('yaprak', 'agac_yaprak') and G.signed_volume(V - V.mean(axis=0), F) < 0:
            F, N = [f[::-1] for f in F], (G.smooth_normals(V, [f[::-1] for f in F]) if part[2] is None else N)
        ext = local.max(axis=0) - local.min(axis=0)
        g = int(np.argmax(ext)) if grain is None else grain
        off = np.random.default_rng(len(self.F) + 1).uniform(0, 1, 3) if m in GRAIN else np.zeros(3)
        if rot is not None:
            V, N = V @ rot.T, N @ rot.T
        V = V + np.array(at, float)
        b = sum(len(v) for v in self.V)
        if m not in self.mats:
            self.mats.append(m)
        mi, tl = self.mats.index(m), TILE[m]
        for f in F:
            P = local[f]
            n = np.abs(np.cross(P[1] - P[0], P[2] - P[0]))
            ax = int(np.argmax(n))
            u, v = [a for a in range(3) if a != ax]
            if v == g:                       # damar her zaman u boyunca
                u, v = v, u
            if m not in GRAIN and v == 0:
                u, v = v, u
            self.UV += [((p[u] + off[u]) / tl, (p[v] + off[v]) / tl) for p in P]
            self.F.append([i + b for i in f])
            self.M.append(mi)
        self.V.append(V)
        self.N.append(N)
        self.C.append(C if C is not None else np.ones((len(V), 3)))
        return self

    def build(self, coll):
        V, N, C = np.concatenate(self.V), np.concatenate(self.N), np.concatenate(self.C)
        me = bpy.data.meshes.new(self.name)
        B = np.stack([V[:, 0], -V[:, 2], V[:, 1]], 1)
        me.from_pydata([tuple(p) for p in B], [], self.F)
        for m in self.mats:
            me.materials.append(MATS[m])
        me.polygons.foreach_set('material_index', self.M)
        me.polygons.foreach_set('use_smooth', [True] * len(self.F))
        me.uv_layers.new(name='UVMap').data.foreach_set('uv', np.array(self.UV, np.float32).ravel())
        col = me.color_attributes.new('Col', 'BYTE_COLOR', 'POINT')
        col.data.foreach_set('color', np.concatenate([C, np.ones((len(C), 1))], 1).astype(np.float32).ravel())
        NB = np.stack([N[:, 0], -N[:, 2], N[:, 1]], 1)
        me.normals_split_custom_set_from_vertices([tuple(n) for n in NB])
        ob = bpy.data.objects.new(self.name, me)
        ob['boy'] = [float(s) for s in self.size]
        for k, v in self.extra.items():
            ob[k] = v
        coll.objects.link(ob)
        return ob


ALL = []


def asset(name, w, h, d, **k):
    a = Asset(name, (w, h, d), **k)
    ALL.append(a)
    return a


box, cyl, lathe, tube, loft, pillow = G.box, G.cyl, G.lathe, G.tube, G.loft, G.pillow
PI = math.pi


# ───────── oturma ─────────
def koltuk(name, W, n):
    D, a = .9, asset(name, W, .82, .9)
    arm = .17
    for sx in (-1, 1):
        for sz in (-1, 1):
            a.add('ceviz', cyl(.016, .13, 10, .024), (sx * (W / 2 - .09), 0, sz * (D / 2 - .09)))
    a.add('kumas', box(W - .04, .17, D - .06, .025), (0, .12, 0))
    for sx in (-1, 1):
        a.add('kumas', box(arm, .47, D - .02, .06, 2, (1, 2, 4), G.puff(.012, .002, 3)), (sx * (W / 2 - arm / 2), .13, 0))
    a.add('kumas', box(W - 2 * arm + .01, .6, .18, .06, 2, (4, 2, 1), G.puff(.012, .002, 4)), (0, .15, -D / 2 + .1), G.rot_x(-.06))
    cw = (W - 2 * arm) / n
    for i in range(n):
        x = -(W - 2 * arm) / 2 + cw * (i + .5)
        a.add('kumas', box(cw - .008, .17, D - .22, .05, 2, (4, 1, 4), G.puff(.035, .004, 11 + i)), (x, .28, .08), alt=False)
        a.add('kumas', box(cw - .02, .42, .17, .065, 2, (4, 3, 1), G.puff(.045, .006, 21 + i)), (x, .43, -D / 2 + .25), G.rot_x(-.2))
    if n > 1:
        for sx, m, t in ((-1, 'ortu', .35), (1, 'kumas_krem', -.3)):
            a.add(m, pillow(.44, .15, .44, 8, 5 + sx), (sx * (W / 2 - arm - .2), .62 - .22 + .22, -.06), G.rot_y(t) @ G.rot_x(PI / 2 - .38))


koltuk('koltuk1', .95, 1)
koltuk('koltuk2', 1.6, 2)
koltuk('koltuk3', 2.2, 3)

a = asset('dis_koltuk', .76, .78, .76)
for sx in (-1, 1):
    x = sx * .345
    a.add('mese', box(.045, .6, .045, .008), (x, 0, .33))
    a.add('mese', box(.045, .74, .045, .008), (x, 0, -.33), G.rot_x(-.05))
    a.add('mese', box(.065, .03, .74, .01), (x, .6, 0))
    a.add('mese', box(.03, .05, .64, .006), (x, .24, 0))
for z in (-.3, .3):
    a.add('mese', box(.66, .05, .03, .006), (0, .24, z))
for i in range(6):
    a.add('mese', box(.03, .42, .018, .004), (-.27 + i * .108, .3, -.345), G.rot_x(-.12))
a.add('mese', box(.66, .05, .03, .006), (0, .68, -.385))
a.add('kumas_krem', box(.62, .13, .62, .045, 2, (6, 1, 6), G.puff(.025, .003, 2)), (0, .29, .02))
a.add('kumas_krem', box(.6, .42, .13, .05, 2, (6, 5, 1), G.puff(.035, .004, 3)), (0, .41, -.26), G.rot_x(-.17))

a = asset('dis_sehpa', .55, .45, .55)
a.add('mese', cyl(.275, .03, 32, bevel=.006), (0, .42, 0))
for i in range(3):
    t = i * 2 * PI / 3
    a.add('siyah', tube([(.2 * math.cos(t), 0, .2 * math.sin(t)), (.1 * math.cos(t + .5), .42, .1 * math.sin(t + .5))], .01, 8))


# ───────── yatak ─────────
def yatak(name, W, n):
    L, a = 2.08, asset(name, W, 1.05, 2.08)
    for sx in (-1, 1):
        for sz in (-1, 1):
            a.add('ceviz', box(.06, .12, .06, .008), (sx * (W / 2 - .08), 0, sz * (L / 2 - .1)))
    a.add('ceviz', box(W, .2, L - .06, .02), (0, .1, .03))
    # kumaş başlık: dikey dilimli
    k = max(3, round(W / .27))
    for i in range(k):
        cw = W / k
        a.add('kumas', box(cw - .004, .92, .09, .03, 1, (2, 4, 1), G.puff(.014, .001, i)), (-W / 2 + cw * (i + .5), .12, -L / 2 + .045))
    a.add('keten', box(W - .06, .24, L - .14, .05, 2, (2, 1, 2)), (0, .28, .05))

    def drape(V, N, H):
        t = V / H
        out = V.copy()
        top = np.clip(N[:, 1], 0, 1)
        out[:, 1] += top * (G.noise(V * [1, 0, 1.5], 7, .9, 4) * .017 + .018 * np.clip(1 - t[:, 0] ** 2, 0, 1))
        side = np.clip(np.maximum(np.abs(N[:, 0]), np.abs(N[:, 2])), 0, 1)
        fold = np.sin(V[:, 2] * 13 + np.sin(V[:, 2] * 5) * 1.4) * np.abs(N[:, 0]) + np.sin(V[:, 0] * 14 + 1) * np.abs(N[:, 2])
        out += N * [[1, 0, 1]] * (side * fold * .011 * np.clip(.65 - t[:, 1], 0, 1.65) / 1.65)[:, None]
        low = t[:, 1] < -.6
        out[low, 1] += np.sin(V[low, 2] * 9 + V[low, 0] * 7) * .012
        return out
    a.add('keten', box(W + .03, .27, L * .7, .055, 2, (9, 3, 13), drape), (0, .3, L / 2 - L * .35), alt=False)
    a.add('ortu', box(W + .05, .26, L * .26, .055, 2, (9, 3, 5), drape), (0, .322, L / 2 - L * .2), alt=False)
    # yorganın katlanmış üst kenarı
    a.add('keten', box(W + .035, .06, .24, .028, 1, (9, 1, 2), G.puff(.006, .006, 9, 1.3)), (0, .55, -L / 2 + L * .3))
    pw = (W - .1) / n
    for i in range(n):
        x = -(W - .1) / 2 + pw * (i + .5)
        a.add('keten', pillow(min(.72, pw - .03), .19, .46, 9, i), (x, .53, -L / 2 + .36), G.rot_x(-.35))
        a.add('kumas_krem' if n > 1 else 'ortu', pillow(min(.55, pw - .12), .16, .38, 8, 9 + i), (x, .62, -L / 2 + .47), G.rot_x(-.75) @ G.rot_y(.06 * (i * 2 - 1)))


yatak('yatak_cift', 1.65, 2)
yatak('yatak_tek', .95, 1)

a = asset('komodin', .48, .5, .42)
for sx in (-1, 1):
    for sz in (-1, 1):
        a.add('siyah', cyl(.01, .12, 8), (sx * .19, 0, sz * .16))
a.add('ceviz', box(.48, .38, .4, .008), (0, .12, -.01))
for y in (.135, .315):
    a.add('ceviz', box(.45, .168, .014, .004), (0, y, .195), grain=0)
    a.add('pirinc', cyl(.011, .02, 12), (0, y + .084, .2), G.rot_x(PI / 2))
a = asset('abajur', .26, .44, .26)
a.add('pirinc', lathe([(0, 0), (.065, 0), (.068, .008), (.06, .016), None, (.012, .02), (.009, .06), (.009, .26), (0, .26)], 20))
a.add('abajur', lathe([(.13, .2), (.098, .42), None, (.094, .42), (.126, .2), None, (.13, .2)], 28))


# ───────── dolap ─────────
for name, side in (('dolap_sol', 1), ('dolap_sag', -1)):
    a = asset(name, .55, 2.4, .6, dilim=True)
    a.add('siyah', box(.55, .07, .54), (0, 0, -.03))
    a.add('lake', box(.55, 2.33, .575), (0, .07, -.0125))
    # kapak: çerçeveli, orta panel içeride
    fw, y0, hh = .07, .08, 2.3
    z = .2875
    a.add('lake', box(.544, hh, .012, .002, 1, (3, 8, 1)), (0, y0, z - .004))
    for sx in (-1, 1):
        a.add('lake', box(fw, hh, .02), (sx * (.272 - fw / 2), y0, z))
    for y in (y0, y0 + hh * .42, y0 + hh - fw):
        a.add('lake', box(.544 - 2 * fw - .002, fw, .019, .002, 1, (3, 1, 1)), (0, y, z))
    a.add('pirinc', box(.012, .34, .012, .004), (side * .235, .98, z + .032))
    for y in (1.02, 1.27):
        a.add('pirinc', cyl(.004, .03, 8), (side * .235, y, z + .008), G.rot_x(PI / 2))

# ───────── yemek, sehpa, TV ─────────
a = asset('masa', 1.8, .75, .95, dilim=True, kose=.2)
a.add('mese', box(1.8, .032, .95, .008), (0, .718, 0), grain=0)
for sx in (-1, 1):
    for sz in (-1, 1):
        a.add('mese', box(.06, .72, .06, .012), (sx * .82, 0, sz * .4))
    a.add('mese', box(.022, .07, .74, .003), (sx * .82, .645, 0), grain=2)
for sz in (-1, 1):
    a.add('mese', box(1.58, .07, .022, .003), (0, .645, sz * .4), grain=0)

a = asset('sandalye', .47, .82, .5)
for sx in (-1, 1):
    a.add('mese', tube([(sx * .2, 0, .21), (sx * .185, .43, .19)], [.013, .018], 8))
    a.add('mese', tube([(sx * .2, 0, -.23), (sx * .185, .43, -.19), (sx * .18, .62, -.21), (sx * .175, .8, -.245)], [.013, .018, .016, .012], 8))
a.add('mese', box(.4, .05, .4, .01), (0, .395, 0))
a.add('kumas', box(.45, .055, .44, .024, 1, (3, 1, 3), G.puff(.014, .001, 1)), (0, .435, .01))


def curve_back(V, N, H):
    out = V.copy()
    out[:, 2] += (V[:, 0] / H[0]) ** 2 * .045
    return out


a.add('kumas', box(.43, .2, .035, .015, 1, (6, 1, 1), curve_back), (0, .62, -.235), G.rot_x(-.14))

a = asset('sehpa', 1.1, .38, .7, dilim=True, kose=.2)
a.add('ceviz', box(1.1, .035, .7, .01), (0, .345, 0), grain=0)
a.add('ceviz', box(.96, .02, .56, .005), (0, .11, 0), grain=0)
for sx in (-1, 1):
    for sz in (-1, 1):
        a.add('siyah', box(.028, .345, .028, .004), (sx * .49, 0, sz * .29))
a = asset('kitaplar', .3, .1, .24)
a.add('kumas_koyu', box(.3, .035, .22, .003))
a.add('kumas_krem', box(.26, .03, .2, .003), (0, .035, 0), G.rot_y(.15))
a.add('beyaz', lathe([(0, .065), (.035, .065), (.05, .09), (.045, .13), (.02, .155), (.022, .17), None, (.016, .17), (.016, .14)], 20), (.02, 0, 0))

a = asset('tv_unite', 2.0, .52, .45, dilim=True)
a.add('siyah', box(1.8, .1, .34, .004), (0, 0, -.02))
a.add('ceviz', box(2.0, .42, .43, .008), (0, .1, -.01), grain=0)
for i in (-1, 0, 1):
    a.add('ceviz' if i else 'lake', box(.65, .38, .014, .003), (i * .657, .12, .2085), grain=0)
a = asset('tv', 1.45, .84, .05, floor=False)
a.add('siyah', box(1.45, .84, .035, .006))
a.add('ekran', box(1.43, .82, .004), (0, .01, .0175))

# ───────── mutfak ─────────
KW, KD = .6, .6
F_Z = KD / 2


def govde(a, m='lake_koyu'):
    a.add('siyah', box(KW, .1, KD - .07), (0, 0, -.035))
    a.add(m, box(KW, .76, KD - .02), (0, .1, -.01))


def kulp(a, y, w=.3, x=0):
    a.add('siyah', box(w, .012, .012), (x, y, F_Z + .026))
    for s in (-1, 1):
        a.add('siyah', cyl(.004, .026, 8), (x + s * (w / 2 - .03), y + .006, F_Z + .002), G.rot_x(PI / 2))


a = asset('alt_cekmece', KW, .86, KD, dilim=True)
govde(a)
for y, h in ((.105, .29), (.4, .25), (.655, .175)):
    a.add('lake_koyu', box(KW - .006, h, .02, .003), (0, y, F_Z - .01))
    kulp(a, y + h - .045)
a = asset('alt_kapak', KW, .86, KD, dilim=True)
govde(a)
a.add('lake_koyu', box(KW - .006, .725, .02, .003), (0, .105, F_Z - .01))
kulp(a, .785)
a = asset('firin', KW, .86, KD, dilim=True)
govde(a)
a.add('lake_koyu', box(KW - .006, .12, .02, .003), (0, .105, F_Z - .01))
a.add('siyah_cam', box(KW - .008, .595, .022, .004), (0, .235, F_Z - .01))
a.add('krom', box(KW - .1, .014, .014, .005), (0, .695, F_Z + .034))
for s in (-1, 1):
    a.add('krom', cyl(.005, .035, 8), (s * .22, .702, F_Z), G.rot_x(PI / 2))
    a.add('krom', cyl(.018, .02, 16, bevel=.003), (s * .2, .775, F_Z + .01), G.rot_x(PI / 2))
a = asset('ust_dolap', KW, .75, .35, dilim=True, floor=False)
a.add('lake', box(KW, .75, .33), (0, 0, -.01))
a.add('lake', box(KW - .005, .744, .02, .003), (0, .003, .165))
a = asset('tezgah', 1., .04, .63, dilim=True, floor=False)
a.add('mermer', box(1., .04, .63, .004), grain=0)
a = asset('arka_panel', 1., .55, .012, floor=False)
a.add('mermer', box(1., .55, .012))
a = asset('ocak', .6, .012, .51, floor=False)
a.add('siyah_cam', box(.6, .008, .51, .003))
for x, z, r in ((-.16, -.11, .085), (.16, -.11, .07), (-.16, .12, .07), (.16, .12, .1)):
    a.add('krom', lathe([(r, .0082), (r, .0088), (r - .003, .0088), (r - .003, .0082)], 32), (x, 0, z))
a = asset('evye', .76, .32, .45, floor=False)
a.add('krom', loft([(-.034, .37, .215, 9), (-.002, .38, .225, 9), None, (-.002, .38, .225, 9), (.006, .38, .225, 9), (.007, .355, .2, 9), (-.0, .345, .19, 9), None, (-.004, .34, .185, 9), (-.03, .335, .18, 9), None, (-.03, .335, .18, 9), (-.03, .2, .1, 6)], 48))
a.add('siyah', cyl(.03, .004, 20), (0, -.029, 0))
a.add('krom', cyl(.024, .03, 20, bevel=.004), (0, .006, -.19))
a.add('krom', tube([(0, .03, -.19), (0, .22, -.19)] + G.arc((0, .22, -.11), .08, 180, 0, 10) + [(0, .19, -.03)], .011, 12))
a.add('krom', tube([(.02, .05, -.19), (.075, .075, -.19)], .006, 8))

# ───────── banyo ─────────
a = asset('klozet', .38, .82, .62)
a.add('beyaz', loft([(0, .11, .19, 3, -.04), (.03, .11, .19, 3, -.04), (.2, .125, .21, 2.6, -.02), (.33, .175, .25, 2.4, .035), (.385, .185, .262, 2.4, .04), (.4, .18, .257, 2.4, .04)], 36))
a.add('beyaz', loft([(.402, .182, .235, 2.4, .062), (.408, .188, .241, 2.4, .062), (.425, .186, .238, 2.4, .062), (.434, .165, .215, 2.4, .062)], 36))
a.add('beyaz', box(.37, .4, .165, .028, 2), (0, .38, -.225))
a.add('beyaz', box(.385, .03, .18, .012, 2), (0, .78, -.222))
a.add('krom', cyl(.022, .008, 20, bevel=.002), (0, .81, -.222))

a = asset('lavabo', .8, .87, .5, dilim=True, kose=.3)
a.add('ceviz', box(.78, .46, .46, .006), (0, .32, -.015), grain=0)
for y in (.33, .56):
    a.add('ceviz', box(.77, .215, .016, .003), (0, y, .221), grain=0)
    a.add('siyah', box(.2, .01, .012, .003), (0, y + .19, .234))
a.add('mermer', box(.8, .025, .5, .005), (0, .78, 0), grain=0)
a = asset('canak', .46, .3, .36, floor=False)
a.add('beyaz', loft([(0, .15, .11, 2.3), (.03, .19, .14, 2.3), (.115, .23, .18, 2.3), (.125, .228, .178, 2.3), (.125, .216, .166, 2.3), (.1, .2, .152, 2.3), (.04, .14, .1, 2.3), (.03, .05, .04, 2)], 40))
a.add('krom', cyl(.02, .006, 16), (0, .031, 0))
a.add('krom', tube([(0, 0, -.2), (0, .2, -.2)] + G.arc((0, .2, -.15), .05, 180, 60, 6), .012, 12))
a.add('krom', tube([(0, .2, -.2), (.0, .25, -.215)], .007, 8))
a = asset('ayna', .7, .8, .03, floor=False, dilim=True)
a.add('siyah', box(.7, .8, .018, .004), (0, 0, -.004))
a.add('ayna', box(.68, .78, .006), (0, .01, .008))

a = asset('dus', .85, 2.1, .85, dilim=True, kose=.3)
a.add('beyaz', box(.85, .05, .85, .01), (0, 0, 0))
a.add('cam', box(.83, 1.95, .008), (0, .05, .415))
a.add('cam', box(.008, 1.95, .82), (.415, .05, 0))
a.add('krom', box(.022, 1.95, .022, .003), (.414, .05, .414))
for y in (.05, 1.985):
    a.add('krom', box(.83, .02, .02, .003), (0, y, .415))
    a.add('krom', box(.02, .02, .82, .003), (.415, y, 0))
a.add('krom', box(.016, .24, .02, .005), (-.05, .95, .436))
a.add('krom', tube([(-.38, 1.0, -.3), (-.38, 2.05, -.3)] + G.arc((-.33, 2.05, -.3), .05, 180, 90, 5, 'xy') + [(-.12, 2.1, -.3)], .009, 10))
a.add('krom', cyl(.11, .012, 28, bevel=.003), (-.12, 2.075, -.3))
a.add('krom', box(.05, .035, .2, .01, 2), (-.385, 1.05, -.3))
a.add('siyah', cyl(.045, .004, 20), (0, .05, 0))

a = asset('kuvet', 1.65, .57, .75)
a.add('beyaz', loft([(0, .74, .30, 5), (.05, .77, .32, 5), (.5, .82, .37, 6), (.555, .825, .375, 6), (.57, .818, .368, 6), (.57, .765, .315, 5), (.55, .75, .3, 5), (.25, .68, .25, 4), (.16, .6, .2, 3.4), (.14, .4, .12, 3)], 56))
a.add('krom', cyl(.022, .01, 16), (-.45, .145, 0))
a.add('krom', tube([(-.79, .57, 0), (-.79, .68, 0)] + G.arc((-.74, .68, 0), .05, 180, 90, 5, 'xy') + [(-.62, .725, 0)], .013, 12))

a = asset('camasir', .6, .85, .58)
a.add('beyaz', box(.6, .84, .56, .012), (0, .01, -.01))
a.add('siyah', box(.594, .1, .01, .003), (0, .735, .269))
a.add('krom', lathe([(.0, 0), (.215, 0), (.22, .012), (.2, .03), (.17, .034), None, (.165, .02)], 40), (0, .4, .268), G.rot_x(PI / 2))
a.add('siyah_cam', lathe([(.17, .018), (.13, .036), (.07, .044), (0, .046)], 36), (0, .4, .268), G.rot_x(PI / 2))
a.add('krom', cyl(.028, .022, 24, bevel=.004), (.02, .785, .274), G.rot_x(PI / 2))

# ───────── kapı, pencere ─────────
# kapı kanadı: menteşe x=0'da, kanat +x yönünde uzanır; yüzler ±z. Dilimli uydurma için ortalı ölçü verilir.
a = asset('kapi', .9, 2.1, .04, dilim=True, kose=.3, ao=False)
a.add('kapi', box(.9, 2.1, .03, .003))
for z in (-1, 1):
    for x0, y0_, w, h in ((-.34, .16, .68, .72), (-.34, 1.12, .68, .84)):     # kabartma çıta
        for q in ((x0, y0_, w, .022), (x0, y0_ + h - .022, w, .022)):
            a.add('kapi', box(q[2], q[3], .012), (q[0] + q[2] / 2, q[1], z * .018))
        for q in ((x0, y0_), (x0 + w - .022, y0_)):
            a.add('kapi', box(.022, h, .012), (q[0] + .011, q[1], z * .018))
    a.add('siyah', box(.045, .16, .008, .003), (.385, .93, z * .019))
    a.add('siyah', cyl(.008, .045, 10), (.385, 1.02, z * .02 if z > 0 else -.065), G.rot_x(PI / 2) if z > 0 else G.rot_x(PI / 2))
    a.add('siyah', box(.13, .018, .014, .006), (.33, 1.011, z * .062))


def cerceve(a, m, w, h, fw, d, z=0., x=0., y=0.):
    """Köşeleri pahlı dikdörtgen çerçeve."""
    for s in (-1, 1):
        a.add(m, box(fw, h, d, .005), (x + s * (w / 2 - fw / 2), y, z))
    a.add(m, box(w - 2 * fw + .004, fw, d - .001, .005), (x, y, z))
    a.add(m, box(w - 2 * fw + .004, fw, d - .001, .005), (x, y + h - fw, z))


a = asset('pencere', 1.8, 1.5, .08, dilim=True, kose=.2, orta=.16, floor=False, ao=False)
cerceve(a, 'pvc', 1.8, 1.5, .055, .08)
for s in (-1, 1):
    cerceve(a, 'pvc', .85, 1.4, .06, .05, .008, s * .425, .05)
a.add('cam', box(1.62, 1.3, .012), (0, .1, .004))
a.add('krom', box(.014, .12, .02, .005), (.03, .68, .045))
a = asset('pencere_tek', .8, 1.5, .08, dilim=True, kose=.2, floor=False, ao=False)
cerceve(a, 'pvc', .8, 1.5, .055, .08)
cerceve(a, 'pvc', .7, 1.4, .06, .05, .008, 0, .05)
a.add('cam', box(.6, 1.3, .012), (0, .1, .004))
a.add('krom', box(.014, .12, .02, .005), (.318, .68, .045))
# sürgülü balkon kapısı: sabit çerçeve, solda üst üste açılmış iki kanat (geçiş sağda açık)
a = asset('surgulu', 1.95, 2.2, .1, dilim=True, kose=.2, orta=.16, floor=False, ao=False)
for s in (-1, 1):
    a.add('pvc', box(.05, 2.2, .1, .005), (s * .95, 0, 0))
a.add('pvc', box(1.86, .05, .1, .005), (0, 2.15, 0))
a.add('pvc', box(1.86, .018, .1, .004), (0, 0, 0))
for z in (-.022, .024):
    w = .93 + .06
    for x in (-.93 + .035, .035):
        a.add('pvc', box(.065, 2.125, .038, .005), (x, .022, z))
    a.add('pvc', box(w - .15, .08, .037, .005), (-.93 / 2 + .035, .022, z))
    a.add('pvc', box(w - .15, .065, .037, .005), (-.93 / 2 + .035, 2.082, z))
    a.add('cam', box(w - .16, 1.98, .01), (-.93 / 2 + .035, .102, z))
a.add('krom', box(.016, .26, .024, .006), (.035, .95, .05))

# ───────── bitki, ağaç, lamba ─────────
a = asset('bitki', .62, 1.05, .62)
a.add('toprak', lathe([(0, 0), (.12, 0), (.125, .01), (.16, .3), (.165, .31), None, (.165, .33), None, (.145, .33), (.14, .29)], 28))
a.add('humus', cyl(.142, .01, 20), (0, .285, 0))
rr = np.random.default_rng(4)
for i in range(26):
    t = i * 2.399 + rr.uniform(-.2, .2)
    inner = 1 - i / 26
    lf = G.blade(rr.uniform(.42, .66) * (.75 + .35 * inner), rr.uniform(.07, .1), rr.uniform(.9, 1.7) * (1.15 - .6 * inner), 1.05 + .42 * inner, seg=6)
    tone = rr.uniform(.72, 1.1)
    up = np.repeat(np.linspace(.5, 1, 7), 3)[:, None]
    a.add('yaprak', (*lf, np.clip(np.ones((21, 3)) * tone * up, 0, 1)), (.02 * math.sin(t), .3, .02 * math.cos(t)), G.rot_y(t))


def agac(name, h, blobs, count, size, seed):
    a = asset(name, 3.2, h, 3.2, ao=False)
    top = min(b[1] for b in blobs) + .5
    a.add('kabuk', tube([(0, -.1, 0), (.03, .5, .02), (-.02, top * .6, .03), (.05, top, 0), (.02, top + .7, .02)], [.15, .11, .09, .07, .03], 9))
    for b in blobs[:4]:
        a.add('kabuk', tube([(.02, top * .62, .02), (b[0] * .45, (top * .62 + b[1]) / 2 + .1, b[2] * .45), (b[0] * .9, b[1], b[2] * .9)], [.055, .04, .015], 6))
    a.add('agac_yaprak', G.leaf_cloud(blobs, count, size, seed))


B1 = [(-.62, 2.35, .2, .72), (.6, 2.3, -.25, .75), (.1, 2.45, .7, .66), (-.1, 2.4, -.72, .68), (0, 3.05, 0, .85), (.35, 3.55, .2, .5), (-.35, 3.45, -.2, .52)]
B2 = [(-.4, 2.3, .15, .6), (.42, 2.4, .1, .58), (0, 2.35, -.45, .55), (.05, 2.6, .42, .55), (0, 3.1, 0, .68), (.05, 3.7, 0, .52), (0, 4.15, .02, .3)]
agac('agac1', 4.05, B1, 2600, .1, 1)
agac('agac2', 4.4, B2, 2200, .095, 2)
agac('agac1_hafif', 4.05, B1, 800, .17, 1)
agac('agac2_hafif', 4.4, B2, 700, .16, 2)

a = asset('tavan_lamba', .42, .07, .42, floor=False, ao=False)
a.add('pirinc', cyl(.21, .02, 36, bevel=.004), (0, .05, 0))
a.add('lamba', lathe([(0, 0), (.17, 0), (.195, .012), (.198, .05), (.0, .05)], 36))

# ───────── Blender'a kur, köşe gölgesini pişir ─────────
coll = bpy.data.collections.new('Parcalar')
scene.collection.children.link(coll)
obs = [(a, a.build(coll)) for a in ALL]

scene.render.engine = 'CYCLES'
scene.cycles.samples = 32
scene.cycles.use_denoising = False
world = bpy.data.worlds.new('W')
scene.world = world
world.light_settings.distance = .45
scene.render.bake.target = 'VERTEX_COLORS'
bpy.ops.mesh.primitive_plane_add(size=8, location=(0, 0, -.001))
ground = bpy.context.object
for a, ob in obs:
    ob.hide_render = True
for a, ob in obs:
    if not a.ao:
        continue
    ob.hide_render = False
    ground.hide_render = not a.floor
    me = ob.data
    base = np.zeros(len(me.vertices) * 4, np.float32)
    me.color_attributes['Col'].data.foreach_get('color', base)
    bpy.ops.object.select_all(action='DESELECT')
    ob.select_set(True)
    bpy.context.view_layer.objects.active = ob
    me.color_attributes.active_color_index = 0
    me.color_attributes.render_color_index = 0
    bpy.ops.object.bake(type='AO')
    ao = np.zeros_like(base)
    me.color_attributes['Col'].data.foreach_get('color', ao)
    ao, base = ao.reshape(-1, 4), base.reshape(-1, 4)
    v = np.clip(ao[:, :3], 0, 1) ** .8 * .72 + .28          # tamamen kararmasın
    # cam ve ışıyan yüzler gölgelenmez
    skip = {i for i, m in enumerate(a.mats) if m in ('cam', 'abajur', 'ayna')}
    for p in me.polygons:
        if p.material_index in skip:
            for i in p.vertices:
                v[i] = 1
    base[:, :3] *= v
    me.color_attributes['Col'].data.foreach_set('color', base.ravel())
    ob.hide_render = True
bpy.data.objects.remove(ground)

# ───────── dışa aktar ─────────
os.makedirs(os.path.join(ROOT, 'assets'), exist_ok=True)
out = os.path.join(ROOT, 'assets', 'parcalar.glb')
for a, ob in obs:
    ob.hide_render = False
bpy.ops.export_scene.gltf(filepath=out, export_format='GLB', export_extras=True, export_yup=True, export_image_format='JPEG',
                          export_jpeg_quality=82, export_vertex_color='ACTIVE', export_all_vertex_colors=False, export_animations=False,
                          export_cameras=False, export_lights=False)
tot = 0
for a, ob in obs:
    ob.data.calc_loop_triangles()
    n = len(ob.data.loop_triangles)
    tot += n
    V = np.concatenate(a.V)
    e = V.max(axis=0) - V.min(axis=0)
    print(f'PARCA {a.name:14s} ucgen {n:6d}  olcu {e[0]:.2f} x {e[1]:.2f} x {e[2]:.2f}  beyan {a.size}')
print('TOPLAM', tot, 'ucgen', round(os.path.getsize(out) / 1e6, 2), 'MB')

bpy.ops.wm.save_as_mainfile(filepath=os.path.join(HERE, 'parcalar.blend'), compress=True)
