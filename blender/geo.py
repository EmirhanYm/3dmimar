# Parça geometrisi yardımcıları.
# Eksenler sitedekiyle aynıdır: x sağ, y yukarı, z ön (metre). Blender'a yazarken (x, -z, y) olarak çevrilir.
import math
import numpy as np


def rot_y(a):
    c, s = math.cos(a), math.sin(a)
    return np.array([[c, 0, s], [0, 1, 0], [-s, 0, c]])


def rot_x(a):
    c, s = math.cos(a), math.sin(a)
    return np.array([[1, 0, 0], [0, c, -s], [0, s, c]])


def rot_z(a):
    c, s = math.cos(a), math.sin(a)
    return np.array([[c, -s, 0], [s, c, 0], [0, 0, 1]])


def smooth_normals(V, F):
    N = np.zeros_like(V)
    for f in F:
        n = np.zeros(3)
        for i in range(1, len(f) - 1):
            n += np.cross(V[f[i]] - V[f[0]], V[f[i + 1]] - V[f[0]])
        for i in f:
            N[i] += n
    ln = np.linalg.norm(N, axis=1, keepdims=True)
    return N / np.maximum(ln, 1e-12)


def signed_volume(V, F):
    v = 0.0
    for f in F:
        for i in range(1, len(f) - 1):
            v += np.dot(V[f[0]], np.cross(V[f[i]], V[f[i + 1]]))
    return v / 6


def noise(P, seed=0, freq=1.0, octaves=3):
    """Konuma bağlı yumuşak gürültü (sinüs toplamı), yaklaşık [-1, 1]."""
    r = np.random.default_rng(seed)
    out, amp, tot = np.zeros(len(P)), 1.0, 0.0
    for _ in range(octaves):
        for _ in range(3):
            d = r.normal(size=3)
            d /= np.linalg.norm(d)
            out += amp * np.sin(P @ d * freq * 2 * math.pi + r.uniform(0, 7)) / 3
        tot += amp
        amp *= 0.5
        freq *= 2.03
    return out / tot


# ───────── katı üreticiler: (V, F, N) döndürür ─────────
def box(w, h, d, r=0.0, seg=1, div=(1, 1, 1), warp=None):
    """Tabanı y=0'da, x/z'de ortalı kutu. r: kenar yuvarlaması. warp(P, N)->P: yüzeyi yumuşakça biçimlendirir."""
    H = np.array([w / 2, h / 2, d / 2])
    r = min(r, H.min() * 0.98)
    if r <= 0:
        V, F, N = [], [], []
        for ax in range(3):
            for s in (-1, 1):
                u, v = (ax + 1) % 3, (ax + 2) % 3
                b = len(V)
                for a, c in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
                    p = np.zeros(3)
                    p[ax], p[u], p[v] = s * H[ax], a * H[u], c * H[v]
                    n = np.zeros(3)
                    n[ax] = s
                    V.append(p)
                    N.append(n)
                F.append([b, b + 1, b + 2, b + 3] if s > 0 else [b + 3, b + 2, b + 1, b])
        V = np.array(V)
        V[:, 1] += h / 2
        return V, F, np.array(N)

    def coords(half, dv):
        edge = [half - r + r * math.tan(math.pi / 4 * k / seg) for k in range(seg + 1)]
        mid = list(np.linspace(-(half - r), half - r, dv + 1))[1:-1]
        return [-e for e in reversed(edge)] + mid + edge
    C = [coords(H[i], div[i]) for i in range(3)]
    key, V, F = {}, [], []

    def vid(p):
        k = tuple(np.round(p, 6))
        if k not in key:
            key[k] = len(V)
            V.append(p)
        return key[k]
    for ax in range(3):
        u, v = (ax + 1) % 3, (ax + 2) % 3
        for s in (-1, 1):
            grid = []
            for a in C[u]:
                row = []
                for c in C[v]:
                    p = np.zeros(3)
                    p[ax], p[u], p[v] = s * H[ax], a, c
                    row.append(vid(p))
                grid.append(row)
            for i in range(len(grid) - 1):
                for j in range(len(grid[0]) - 1):
                    q = [grid[i][j], grid[i + 1][j], grid[i + 1][j + 1], grid[i][j + 1]]
                    F.append(q if s > 0 else q[::-1])
    V = np.array(V)
    inner = np.clip(V, -(H - r), H - r)
    D = V - inner
    D /= np.maximum(np.linalg.norm(D, axis=1, keepdims=True), 1e-12)
    V, N = inner + D * r, D
    if warp is not None:
        V = warp(V, N, H)
        N = smooth_normals(V, F)
    V = V.copy()
    V[:, 1] += h / 2
    return V, F, N


def puff(amount, wrinkle=0.0, seed=0, freq=2.0):
    """Minder şişkinliği: yüz ortası dışa kabarır, isteğe bağlı kırışık."""
    def f(V, N, H):
        t = V / H
        k = np.ones(len(V))
        out = V.copy()
        for ax in range(3):
            u, v = (ax + 1) % 3, (ax + 2) % 3
            b = np.clip(1 - t[:, u] ** 2, 0, 1) ** .7 * np.clip(1 - t[:, v] ** 2, 0, 1) ** .7
            area = min(H[u], H[v]) / max(H)          # dar yüzler az kabarır
            out[:, ax] += N[:, ax] * b * amount * (0.35 + 0.65 * area)
        if wrinkle:
            out += N * (noise(V, seed, freq) * wrinkle * k)[:, None]
        return out
    return f


def lathe(profile, n=24):
    """Döner gövde. profile: [(r, y)…] alttan üste; None sert kenar verir."""
    parts, cur = [], []
    for p in profile:
        if p is None:
            parts.append(cur)
            cur = [cur[-1]]
        else:
            cur.append(p)
    parts.append(cur)
    V, F, N = [], [], []
    for seg in parts:
        if len(seg) < 2:
            continue
        b = len(V)
        for i, (r, y) in enumerate(seg):
            a = seg[max(0, i - 1)]
            c = seg[min(len(seg) - 1, i + 1)]
            tr, ty = c[0] - a[0], c[1] - a[1]
            ln = math.hypot(tr, ty) or 1
            nr, ny = ty / ln, -tr / ln
            for k in range(n):
                t = 2 * math.pi * k / n
                V.append([r * math.cos(t), y, r * math.sin(t)])
                N.append([nr * math.cos(t), ny, nr * math.sin(t)])
        for i in range(len(seg) - 1):
            for k in range(n):
                k2 = (k + 1) % n
                q = [b + i * n + k, b + (i + 1) * n + k, b + (i + 1) * n + k2, b + i * n + k2]
                if seg[i][0] < 1e-6:
                    q = [q[0], q[1], q[2]]
                elif seg[i + 1][0] < 1e-6:
                    q = [q[0], q[1], q[3]]
                F.append(q)
    return np.array(V, float), F, np.array(N, float)


def cyl(r, h, n=20, r2=None, bevel=0.0):
    r2 = r if r2 is None else r2
    if bevel:
        return lathe([(0, 0), (r - bevel, 0), (r, bevel), None, (r2, h - bevel), (r2 - bevel, h), None, (0, h)], n)
    return lathe([(0, 0), (r, 0), None, (r2, h), None, (0, h)], n)


def tube(path, r, n=10):
    P = np.array(path, float)
    T = np.gradient(P, axis=0)
    T /= np.linalg.norm(T, axis=1, keepdims=True)
    up = np.array([0, 1, 0]) if abs(T[0][1]) < .9 else np.array([1, 0, 0])
    rs = np.full(len(P), r) if np.isscalar(r) else np.array(r, float)
    V, N, F = [], [], []
    for p, t, rr in zip(P, T, rs):
        a = np.cross(up, t)
        a /= np.linalg.norm(a)
        b = np.cross(t, a)
        up = b
        for k in range(n):
            th = 2 * math.pi * k / n
            d = a * math.cos(th) + b * math.sin(th)
            V.append(p + d * rr)
            N.append(d)
    for i in range(len(P) - 1):
        for k in range(n):
            k2 = (k + 1) % n
            F.append([i * n + k, i * n + k2, (i + 1) * n + k2, (i + 1) * n + k])
    for end, s in ((0, -1), (len(P) - 1, 1)):
        b = len(V)
        for k in range(n):
            V.append(V[end * n + k])
            N.append(T[end] * s)
        F.append(list(range(b, b + n)) if s > 0 else list(range(b + n - 1, b - 1, -1)))
    return np.array(V), F, np.array(N)


def arc(c, r, a0, a1, n, plane='yz'):
    out = []
    for i in range(n + 1):
        a = math.radians(a0 + (a1 - a0) * i / n)
        u, v = r * math.cos(a), r * math.sin(a)
        out.append((c[0], c[1] + v, c[2] + u) if plane == 'yz' else (c[0] + u, c[1] + v, c[2]))
    return out


def loft(rings, n=32, cap0=True, cap1=True):
    """Süper-elips kesitlerden gövde. rings: (y, rx, rz, us[, cz]); None sert kenar."""
    groups, cur = [], []
    for r in rings:
        if r is None:
            groups.append(cur)
            cur = [cur[-1]]
        else:
            cur.append(r)
    groups.append(cur)
    V, F, N = [], [], []

    def ring(y, rx, rz, p, cz=0.0):
        out = []
        for k in range(n):
            t = 2 * math.pi * k / n
            c, s = math.cos(t), math.sin(t)
            out.append([math.copysign(abs(c) ** (2 / p), c) * rx, y, cz + math.copysign(abs(s) ** (2 / p), s) * rz])
        return out
    for gi, g in enumerate(groups):
        v, f = [], []
        for r in g:
            v += ring(*r)
        for i in range(len(g) - 1):
            for k in range(n):
                k2 = (k + 1) % n
                f.append([i * n + k, (i + 1) * n + k, (i + 1) * n + k2, i * n + k2])
        if gi == 0 and cap0:
            v.append(list(np.mean(v[:n], axis=0)))
            c = len(v) - 1
            f += [[c, k, (k + 1) % n] for k in range(n)]
        if gi == len(groups) - 1 and cap1:
            b = (len(g) - 1) * n
            v.append(list(np.mean(v[b:b + n], axis=0)))
            c = len(v) - 1
            f += [[c, b + (k + 1) % n, b + k] for k in range(n)]
        v = np.array(v, float)
        nn = smooth_normals(v, f)
        b0 = len(V)
        V += list(v)
        N += list(nn)
        F += [[i + b0 for i in q] for q in f]
    return np.array(V), F, np.array(N)


def pillow(w, h, d, n=12, seed=0):
    """Köşeleri çekik yastık. y: kalınlık, tabanı y=0."""
    u = np.sin(np.linspace(-math.pi / 2, math.pi / 2, n + 1))
    key, V, F = {}, [], []

    def vid(i, j, s):
        k = (i, j, 0 if i in (0, n) or j in (0, n) else s)
        if k not in key:
            a, b = u[i], u[j]
            t = (max(0, 1 - a ** 4) * max(0, 1 - b ** 4)) ** .55
            pinch = 1 - .07 * (1 - abs(a) ** 2) * abs(b) ** 3
            pinch2 = 1 - .07 * (1 - abs(b) ** 2) * abs(a) ** 3
            key[k] = len(V)
            V.append([a * w / 2 * pinch2, s * h / 2 * t if k[2] else 0, b * d / 2 * pinch])
        return key[k]
    for s in (1, -1):
        for i in range(n):
            for j in range(n):
                q = [vid(i, j, s), vid(i, j + 1, s), vid(i + 1, j + 1, s), vid(i + 1, j, s)]
                F.append(q if s > 0 else q[::-1])
    V = np.array(V, float)
    N = smooth_normals(V, F)
    V += N * (noise(V, seed + 1, 2.4) * h * .035)[:, None]
    N = smooth_normals(V, F)
    V[:, 1] += h / 2
    return V, F, N


def blade(length, width, bend, lift, fold=.25, seg=6):
    """Bitki yaprağı: kökten çıkıp yay çizerek eğilen, ortası katlı ince şerit (+z yönünde)."""
    V, F = [], []
    y = z = 0.0
    ang = lift
    st = length / seg
    for i in range(seg + 1):
        t = i / seg
        wd = width * math.sin(math.pi * min(1, .12 + t * .88)) ** .8 * (1 if t < 1 else .05)
        V += [[-wd / 2, y + wd * fold, z], [0, y, z], [wd / 2, y + wd * fold, z]]
        z += math.cos(ang) * st
        y += math.sin(ang) * st
        ang -= bend / seg
    for i in range(seg):
        b = i * 3
        F += [[b, b + 3, b + 4, b + 1], [b + 1, b + 4, b + 5, b + 2]]
    V = np.array(V, float)
    return V, F, smooth_normals(V, F)


def leaf_cloud(blobs, count, size, seed=0):
    """Ağaç tacı: küme yüzeylerine dağılmış, dışa bakan küçük yapraklar. (V, F, N, C) döndürür."""
    r = np.random.default_rng(seed)
    vol = np.array([b[3] ** 2 for b in blobs])
    pick = r.choice(len(blobs), count, p=vol / vol.sum())
    allc = np.array([b[:3] for b in blobs], float)
    ctr = allc.mean(axis=0)
    top, bot = max(b[1] + b[3] for b in blobs), min(b[1] - b[3] for b in blobs)
    V, F, N, C = [], [], [], []
    for k in pick:
        c, rad = np.array(blobs[k][:3], float), blobs[k][3]
        d = r.normal(size=3)
        d /= np.linalg.norm(d)
        p = c + d * rad * r.uniform(.72, 1.03) * np.array([1, .85, 1])
        # başka bir kümenin derinindeki yaprak görünmez: at
        if any(np.linalg.norm(p - np.array(o[:3])) < o[3] * .68 for i, o in enumerate(blobs) if i != k):
            continue
        t = np.cross(d + r.normal(size=3) * .4, r.normal(size=3))
        t /= np.linalg.norm(t)
        b = np.cross(t, d + r.normal(size=3) * .35)
        b /= np.linalg.norm(b)
        s = size * r.uniform(.7, 1.25)
        i0 = len(V)
        V += [p - t * s, p - b * s * .55, p + t * s, p + b * s * .55]
        out = np.dot(np.cross(b, t), d) < 0
        F.append([i0, i0 + 1, i0 + 2, i0 + 3] if out else [i0 + 3, i0 + 2, i0 + 1, i0])
        nn = (p - ctr) / np.linalg.norm(p - ctr) * .55 + d * .45 + np.array([0, .25, 0])
        nn /= np.linalg.norm(nn)
        N += [nn] * 4
        hgt = (p[1] - bot) / (top - bot)
        ton = (.5 + .5 * hgt) * r.uniform(.78, 1.12)
        C += [[ton * r.uniform(.92, 1.1), ton, ton * r.uniform(.8, 1.0)]] * 4
    # tacın içini dolduran koyu, kaba çekirdek (yaprak aralarından gökyüzü görünmesin)
    for c in blobs:
        v, f, n = lathe([(math.sin(a) * c[3] * .78, c[1] - math.cos(a) * c[3] * .68) for a in np.linspace(0, math.pi, 6)], 8)
        i0 = len(V)
        V += list(v + np.array([c[0], 0, c[2]]))
        N += list(n)
        F += [[i + i0 for i in q] for q in f]
        C += [[.34, .36, .3]] * len(v)
    return np.array(V), F, np.array(N), np.clip(np.array(C), 0, 1)
