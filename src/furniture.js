// Mobilya: planın tefriş katmanındaki çizimler bloklara ayrılır, her blok odanın türüne ve
// ölçüsüne göre sınıflanır ve plandaki yerinde, plandaki ölçüsünde, doğru yöne bakan bir modelle değiştirilir.
import * as THREE from 'three';
import { RES } from './analyze.js';
import { put, partMat, mergeStatic } from './parts.js';

function grp(g, x, y, z, rotY = 0) { const o = new THREE.Group(); o.position.set(x, y, z); o.rotation.y = rotY; g.add(o); return o; }
const FACE = { s: 0, e: Math.PI / 2, n: Math.PI, w: -Math.PI / 2 };   // yerel +z'nin baktığı yön

/* ───────── yerleşimler: Blender parçaları plandaki ölçülerle (yerel: arka -z, ön +z) ───────── */
function sofa(o, L, D, swap) { put(o, L > 1.9 ? 'koltuk3' : L > 1.25 ? 'koltuk2' : 'koltuk1', { w: L, d: Math.min(D, 1.0), swap }); }
function table(o, w, d) { w >= d ? put(o, 'masa', { w, d }) : put(o, 'masa', { w: d, d: w, rot: Math.PI / 2 }); }
function bed(o, W, L, own) {                    // own: komodinli çizimde yatağın plandaki kendi eni
  const bw = own ?? (W > 2.2 ? Math.min(1.8, W - 1.0) : W), side = (W - bw) / 2;
  put(o, bw > 1.25 ? 'yatak_cift' : 'yatak_tek', { w: bw, d: L });
  if (side > 0.35) for (const s of [-1, 1]) {
    const x = s * (bw / 2 + side / 2), z = -L / 2 + 0.23;
    put(o, 'komodin', { x, z, w: Math.min(0.48, side - 0.04) }); put(o, 'abajur', { x, y: 0.5, z: z - 0.03 });
  }
}
function wardrobe(o, L, D) {
  const n = Math.max(1, Math.round(L / 0.55));
  for (let i = 0; i < n; i++) put(o, i % 2 ? 'dolap_sag' : 'dolap_sol', { x: -L / 2 + (i + 0.5) * L / n, w: L / n, d: D });
}
function vanity(o, w, d) {
  const cw = Math.min(0.46, w * 0.86), cd = Math.min(0.36, d * 0.72);
  put(o, 'lavabo', { w, d });
  put(o, 'canak', { y: 0.805, z: 0.02, w: cw, d: cd });
  put(o, 'ayna', { y: 1.15, z: -d / 2 + 0.012, w: Math.max(0.4, w - 0.1) });
}
/** Kutu parça: kütüphanede modeli olmayan basit gövdeler için (y: tabanı). */
function box(o, mat, w, h, d, x, y, z) { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); m.position.set(x, y + h / 2, z); o.add(m); }
function fridge(o, x, w, d, z) {
  const H = 1.86, body = partMat('lake'), metal = partMat('krom'), cut = 1.18; if (!body) return;
  const g = grp(o, x, 0, z);
  box(g, partMat('siyah') ?? body, w - 0.04, 0.05, d - 0.06, 0, 0, -0.01);
  box(g, body, w, H - 0.05, d - 0.05, 0, 0.05, -0.025);
  box(g, body, w - 0.006, cut - 0.06, 0.045, 0, 0.055, d / 2 - 0.0225); box(g, body, w - 0.006, H - cut - 0.008, 0.045, 0, cut + 0.004, d / 2 - 0.0225);
  box(g, metal, 0.018, 0.5, 0.03, -w / 2 + 0.05, cut - 0.56, d / 2 + 0.02); box(g, metal, 0.018, 0.4, 0.03, -w / 2 + 0.05, cut + 0.06, d / 2 + 0.02);
}
/**
 * Mutfak tezgahı. items: planda çizilen cihazlar, yerel x aralığıyla ({ kind: 'ocak'|'evye'|'bulasik'|'buzdolabi', a, b, d }).
 * Cihazlar plandaki yerine konur, aralar dolapla dolar; planda cihaz çizilmemişse olağan bir dizilim kullanılır.
 */
function counter(o, L, D, items) {
  if (!items.length) {
    const n = Math.max(1, Math.round(L / 0.6)), mw = L / n, at = k => -L / 2 + k * mw, cook = Math.min(n - 1, Math.max(0, Math.round(n * 0.3 - 0.5))), sink = n > 2 ? (cook + 2 < n ? cook + 2 : cook - 2) : -1;
    items = [{ kind: 'ocak', a: at(cook), b: at(cook + 1) }]; if (sink >= 0) items.push({ kind: 'evye', a: at(sink), b: at(sink + 1) });
  }
  items = items.map(q => ({ ...q, a: Math.max(-L / 2, q.a), b: Math.min(L / 2, q.b) })).filter(q => q.b - q.a > 0.2).sort((p, q) => p.a - q.a);
  const base = (kind, a, b) => put(o, kind, { x: (a + b) / 2, w: b - a, d: D }), upper = (a, b) => put(o, 'ust_dolap', { x: (a + b) / 2, y: 1.45, z: -D / 2 + 0.175, w: b - a });
  const fill = (a, b) => { const n = Math.max(1, Math.round((b - a) / 0.6)), w = (b - a) / n; if (b - a > 0.03) for (let k = 0; k < n; k++) { base(k % 2 ? 'alt_kapak' : 'alt_cekmece', a + k * w, a + (k + 1) * w); upper(a + k * w, a + (k + 1) * w); } };
  const top = (a, b) => { if (b - a < 0.05) return; put(o, 'tezgah', { x: (a + b) / 2, y: 0.86, z: 0.015, w: b - a, d: D + 0.03, tileU: true }); put(o, 'arka_panel', { x: (a + b) / 2, y: 0.9, z: -D / 2 + 0.006, w: b - a, tileU: true }); };
  let at = -L / 2, from = at;
  for (const q of items) {
    const a = Math.max(at, q.a); if (q.b - a < 0.2) continue;
    fill(at, a);
    const w = q.b - a, x = (a + q.b) / 2;
    if (q.kind === 'buzdolabi') { top(from, a); from = q.b; const d = Math.max(0.58, Math.min(0.75, q.d ?? D)); fridge(o, x, Math.min(w, 0.95), d, -D / 2 + d / 2); }
    else {
      const n = Math.max(1, Math.round(w / 0.62));
      for (let k = 0; k < n; k++) { base(q.kind === 'ocak' && n === 1 ? 'firin' : 'alt_kapak', a + k * w / n, a + (k + 1) * w / n); upper(a + k * w / n, a + (k + 1) * w / n); }
      if (q.kind === 'ocak') put(o, 'ocak', { x, y: 0.9, w: Math.min(0.9, w) });
      if (q.kind === 'evye') put(o, 'evye', { x, y: 0.9, w: Math.min(1.15, w - 0.02), d: Math.min(0.5, D - 0.1) });
    }
    at = q.b;
  }
  fill(at, L / 2); top(from, L / 2);
}
function plant(o, s) { put(o, 'bitki', { w: 0.62 * s, h: 1.05 * s, d: 0.62 * s }); }
function tvUnit(o, L, D) { put(o, 'tv_unite', { w: L, d: D }); put(o, 'tv', { y: 0.95, z: -D / 2 + 0.05, w: Math.min(1.45, L * 0.6), h: Math.min(0.84, L * 0.35) }); }
function coffee(o, w, d) {
  put(o, 'sehpa', { w, d }); put(o, 'kitaplar', { x: -w * 0.18, y: 0.38, z: d * 0.08, rot: 0.3 });
}

/* ───────── tefriş çizimini bloklara ayır ───────── */
function blocks(f) {
  const { W, H, ox, oz } = f;
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d', { willReadFrequently: true }); g.strokeStyle = '#000'; g.lineWidth = 1.5;
  for (const p of f.furniture) {
    g.beginPath(); p.pts.forEach(([x, z], i) => { const X = (x - ox) / RES, Z = (z - oz) / RES; i ? g.lineTo(X, Z) : g.moveTo(X, Z); }); g.stroke();
  }
  const d = g.getImageData(0, 0, W, H).data, m = new Uint8Array(W * H);
  for (let i = 0; i < W * H; i++) m[i] = d[i * 4 + 3] > 40 ? 1 : 0;
  const comp = new Int32Array(W * H).fill(-1), out = [];
  for (let s = 0; s < W * H; s++) {
    if (!m[s] || comp[s] >= 0) continue;
    const q = [s]; comp[s] = out.length; let x0 = 1e9, x1 = -1, y0 = 1e9, y1 = -1, n = 0;
    while (q.length) {
      const i = q.pop(); n++; const x = i % W, y = (i / W) | 0;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const xx = x + dx, yy = y + dy; if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue;
        const j = yy * W + xx; if (m[j] && comp[j] < 0) { comp[j] = out.length; q.push(j); }
      }
    }
    out.push({ x0: ox + x0 * RES, x1: ox + (x1 + 1) * RES, z0: oz + y0 * RES, z1: oz + (y1 + 1) * RES, n });
  }
  // her bloğa düşen yollar (eğri sayısı, kapalı dikdörtgenler)
  for (const p of f.furniture) {
    const [x, z] = p.pts[0], i = Math.floor((z - oz) / RES) * W + Math.floor((x - ox) / RES), k = comp[i] ?? -1;
    let kk = k;
    if (kk < 0) for (const dd of [1, -1, W, -W, W + 1, W - 1, -W + 1, -W - 1]) if (comp[i + dd] >= 0) { kk = comp[i + dd]; break; }
    if (kk < 0) continue;
    const b = out[kk]; b.paths = b.paths || []; b.paths.push(p);
  }
  return out.filter(b => Math.max(b.x1 - b.x0, b.z1 - b.z0) >= 0.25);
}

const extent = ps => { let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9; for (const p of ps) for (const [x, z] of p.pts) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (z < z0) z0 = z; if (z > z1) z1 = z; } return { x0, x1, z0, z1 }; };
/** Bloğun gerçek ölçüsü: ızgaradaki iz, çizgi kalınlığı yüzünden ~5 cm büyüktür; yerleştirme çizginin kendisine göre yapılır. */
const exact = b => { const e = b.paths?.length ? extent(b.paths) : b, near = k => Math.abs(e[k] - b[k]) < 0.06; return Object.fromEntries(['x0', 'x1', 'z0', 'z1'].map(k => [k, near(k) ? e[k] : b[k]])); };

/** Tam yuvarlak (ocak gözü, gider): kapalı eğri ya da başı sonuna değen çok noktalı eğri. */
const isRing = p => p.curve && (p.closed || (p.pts.length > 12 && Math.hypot(p.pts[0][0] - p.pts.at(-1)[0], p.pts[0][1] - p.pts.at(-1)[1]) < 0.02));
/** Uzun kenarlı açık çoklu çizgiler (L biçimli niş kenarı) tek tek parçalara ayrılır. */
const explode = paths => paths.flatMap(p => (p.curve || p.closed || p.pts.length < 3 || p.pts.length > 4 || Math.hypot(p.pts[0][0] - p.pts.at(-1)[0], p.pts[0][1] - p.pts.at(-1)[1]) < 0.02 || !p.pts.some((v, i) => i && Math.hypot(v[0] - p.pts[i - 1][0], v[1] - p.pts[i - 1][1]) >= 0.7)) ? [p] : p.pts.slice(1).map((v, i) => ({ ...p, pts: [p.pts[i], v] })));
/** Aynı yerde üst üste çizilmiş ayrı semboller (koltuğun önündeki bitki): çizim sırası atlayan yerden bölünür. */
function bySymbol(b) {
  const ps = [...b.paths].sort((p, q) => p.group - q.group), runs = [];
  for (const p of ps) { const r = runs.at(-1); if (r && p.group - r.at(-1).group <= 60) r.push(p); else runs.push([p]); }
  const out = runs.map(r => ({ ...extent(r), paths: r }));
  return out.length > 1 && out.every(q => Math.min(q.x1 - q.x0, q.z1 - q.z0) >= 0.2) ? out : [b];
}
/** Tezgah önü ya da niş kenarı gibi ayrı eşyaları birbirine bağlayan uzun düz çizgiler. */
function guides(paths, b) {
  const line = p => { if (p.pts.length !== 2) return null; const [[x0, z0], [x1, z1]] = p.pts, X = Math.abs(x1 - x0), Z = Math.abs(z1 - z0); return Math.min(X, Z) > 0.01 ? null : { p, v: X < Z, at: X < Z ? x0 : z0, len: Math.max(X, Z) }; };
  const all = paths.map(line).filter(Boolean), edge = l => (l.v ? Math.min(Math.abs(l.at - b.x0), Math.abs(l.at - b.x1)) : Math.min(Math.abs(l.at - b.z0), Math.abs(l.at - b.z1))) < 0.05;
  const main = all.filter(l => l.len >= 1.4 || (l.len >= 0.7 && edge(l)));
  return all.filter(l => main.some(m => m.v === l.v && Math.abs(m.at - l.at) < 0.01));
}
/** Çizgileri birbirine değen kümelere ayırır; biri ötekinin içinde kalan kümeler (dolabın içindeki evye gibi) birleşir. */
function pieces(paths) {
  const C = 0.012, cells = new Map(), up = paths.map((_, i) => i), root = i => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; };
  paths.forEach((p, k) => {
    const pts = p.closed ? [...p.pts, p.pts[0]] : p.pts;
    for (let i = 1; i < pts.length; i++) {
      const [x0, z0] = pts[i - 1], [x1, z1] = pts[i], n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, z1 - z0) / C));
      for (let t = 0; t <= n; t++) {
        const X = Math.floor((x0 + (x1 - x0) * t / n) / C), Z = Math.floor((z0 + (z1 - z0) * t / n) / C);
        for (let a = -1; a <= 1; a++) for (let c = -1; c <= 1; c++) { const o = cells.get((X + a) * 1e5 + Z + c); if (o !== undefined) up[root(o)] = root(k); }
        cells.set(X * 1e5 + Z, k);
      }
    }
  });
  const by = new Map(); paths.forEach((p, i) => { const r = root(i); if (!by.has(r)) by.set(r, []); by.get(r).push(p); });
  let list = [...by.values()].map(ps => ({ ...extent(ps), paths: ps }));
  for (let again = true; again;) {
    again = false;
    for (const a of list) for (const b of list) {
      if (a === b || again) continue;
      const w = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0), d = Math.min(a.z1, b.z1) - Math.max(a.z0, b.z0), area = Math.max(1e-4, (b.x1 - b.x0) * (b.z1 - b.z0));
      if (w >= 0 && d >= 0 && (b.x1 - b.x0) * (b.z1 - b.z0) <= (a.x1 - a.x0) * (a.z1 - a.z0) && (w * d) / area > 0.6 || (w >= -1e-6 && d >= -1e-6 && area <= 1e-4 && b.x0 >= a.x0 - 0.01 && b.x1 <= a.x1 + 0.01 && b.z0 >= a.z0 - 0.01 && b.z1 <= a.z1 + 0.01)) {
        const ps = [...a.paths, ...b.paths]; list = list.filter(q => q !== a && q !== b); list.push({ ...extent(ps), paths: ps }); again = true;
      }
    }
  }
  return list;
}
/** Eğik çizilmiş koltuk: çizgilerin baskın açısı ve arkalığın (çizgilerin yoğun olduğu kenar) yönü. */
const straight = b => {                                   // uzun düz çizgileri olan çizim (koltuk); yapraklar kısa ve dağınıktır
  let long = 0, sum = 0; for (const p of b.paths) for (let i = 1; i < p.pts.length; i++) { const l = Math.hypot(p.pts[i][0] - p.pts[i - 1][0], p.pts[i][1] - p.pts[i - 1][1]); sum += l; if (l > 0.18) long += l; }
  return long / sum > 0.2;
};
function tilt(b) {
  let c = 0, s = 0, mx = 0, mz = 0, m = 0;
  for (const p of b.paths) for (let i = 1; i < p.pts.length; i++) {
    const dx = p.pts[i][0] - p.pts[i - 1][0], dz = p.pts[i][1] - p.pts[i - 1][1], l = Math.hypot(dx, dz), a = Math.atan2(dz, dx) * 4;
    c += Math.cos(a) * l * l; s += Math.sin(a) * l * l; m += l; mx += (p.pts[i][0] + p.pts[i - 1][0]) / 2 * l; mz += (p.pts[i][1] + p.pts[i - 1][1]) / 2 * l;
  }
  const a = Math.atan2(s, c) / 4, ca = Math.cos(a), sa = Math.sin(a);                          // -45°…45°
  let u0 = 1e9, u1 = -1e9, v0 = 1e9, v1 = -1e9; for (const p of b.paths) for (const [x, z] of p.pts) { const u = x * ca + z * sa, v = -x * sa + z * ca; u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v); }
  const cu = (u0 + u1) / 2, cv = (v0 + v1) / 2, ou = (mx * ca + mz * sa) / m - cu, ov = (-mx * sa + mz * ca) / m - cv;
  // ön: yoğunluğun tersi; yerel +z bu yöne döner
  const [fu, fv] = Math.abs(ou) > Math.abs(ov) ? [-Math.sign(ou), 0] : [0, -Math.sign(ov) || 1], fx = fu * ca - fv * sa, fz = fu * sa + fv * ca;
  return { x: cu * ca - cv * sa, z: cu * sa + cv * ca, w: u1 - u0, d: v1 - v0, rot: Math.atan2(fx, fz) };
}

/* ───────── sınıflandırma ve yerleştirme ───────── */
const TYPE = [
  ['bed', /yatak|misafir|[çc]ocuk|ebeveyn/iu], ['dress', /giyinme|vestiyer|dolap/iu], ['living', /salon|oturma|ya[şs]am/iu],
  ['kitchen', /mutfak/iu], ['bath', /banyo|wc|du[şs]|lavabo|tuvalet/iu], ['ext', /teras|balkon|bah[çc]e/iu], ['hall', /hol|antre|koridor/iu]
];
const roomType = name => (TYPE.find(([, re]) => re.test(name)) || ['other'])[0];

// Kapı ağzını kapatan eşyanın içinden geçilebilir: kapının iki yanında 85 cm derinlikte
// en az 55 cm açık yol kalmıyorsa yolu kesen eşyaların çarpışması kaldırılır (görüntüsü kalır).
function clearDoorways(f, boxes, sx, sz) {
  const pass = new Set();
  for (const o of f.openings) {
    if (o.kind === 'window' && !o.walkable) continue;
    const ax = o.axis === 'x', c = ax ? o.cx + sx : o.cz + sz, m = ax ? o.cz + sz : o.cx + sx, lo = c - o.width / 2, hi = c + o.width / 2;
    for (const s of [-1, 1]) {
      const d0 = m, d1 = m + s * (o.thick / 2 + 0.85), a = Math.min(d0, d1), b = Math.max(d0, d1);
      const hit = boxes.filter(q => { const [u0, u1, v0, v1] = ax ? [q.x1, q.x2, q.z1, q.z2] : [q.z1, q.z2, q.x1, q.x2]; return u1 > lo && u0 < hi && v1 > a && v0 < b; });
      if (!hit.length) continue;
      const iv = hit.map(q => ax ? [q.x1, q.x2] : [q.z1, q.z2]).sort((p, q) => p[0] - q[0]);
      let at = lo, gap = 0; for (const [u0, u1] of iv) { gap = Math.max(gap, u0 - at); at = Math.max(at, u1); } gap = Math.max(gap, hi - at);
      if (gap < Math.min(0.55, o.width - 0.1)) hit.forEach(q => pass.add(q));
    }
  }
  return boxes.filter(q => !pass.has(q));
}

/** Tezgaha çizilmiş cihazlar: tezgahı boydan boya kesen çizgiler arasında kalan, içi çizilmiş bölmeler. */
function appliances(b, horiz, skip) {
  const A = horiz ? 0 : 1, cuts = [], paths = (b.paths || []).filter(p => !skip.has(p));
  for (const p of paths) for (let i = 1; i < p.pts.length; i++) { const u = p.pts[i - 1], v = p.pts[i]; if (Math.abs(u[A] - v[A]) < 0.01 && Math.abs(u[1 - A] - v[1 - A]) >= 0.42) cuts.push(u[A]); }
  cuts.sort((p, q) => p - q);
  const at = []; for (const c of cuts) { const l = at.at(-1); if (l && c - l[1] <= 0.05) l[1] = c; else at.push([c, c]); }
  const out = [];
  for (let i = 1; i < at.length; i++) {
    const a = at[i - 1][0], c = at[i][1]; if (c - a < 0.35 || c - a > 1.3) continue;
    const own = paths.filter(p => { const e = extent([p]), [q0, q1] = horiz ? [e.x0, e.x1] : [e.z0, e.z1], m = (q0 + q1) / 2; return m > a + 0.04 && m < c - 0.04 && q1 - q0 < c - a + 0.03; });
    if (own.length) out.push({ ...extent(own), ...(horiz ? { x0: a, x1: c } : { z0: a, z1: c }), paths: own });
  }
  return out.length ? out : pieces(paths).filter(q => Math.min(q.x1 - q.x0, q.z1 - q.z0) >= 0.3);
}
/** Köşe dolabının kolları: duvara dayanan ve planda askı/raf çizilmiş kenarlar. */
function armSides(b, walls) {
  const E = exact(b), N = 24, got = { n: new Set(), s: new Set(), e: new Set(), w: new Set() };
  for (const p of b.paths || []) for (let i = 1; i < p.pts.length; i++) {
    const [x0, z0] = p.pts[i - 1], [x1, z1] = p.pts[i], n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, z1 - z0) / 0.03));
    for (let t = 0; t <= n; t++) {
      const x = x0 + (x1 - x0) * t / n, z = z0 + (z1 - z0) * t / n, u = Math.floor((x - E.x0) / (E.x1 - E.x0) * N), v = Math.floor((z - E.z0) / (E.z1 - E.z0) * N), on = q => q > 0.08 && q < 0.5;
      if (on(z - E.z0)) got.n.add(u); if (on(E.z1 - z)) got.s.add(u); if (on(x - E.x0)) got.w.add(v); if (on(E.x1 - x)) got.e.add(v);
    }
  }
  const wall = ['n', 's', 'e', 'w'].filter(s => walls[s] >= 0.5), drawn = wall.filter(s => got[s].size >= N * 0.4);
  return drawn.length ? drawn : wall;
}

export function furnishFloor({ f, L, group, colBoxes, y0 }) {
  if (!f.furniture?.length) return;
  const sx = f.shift[0], sz = f.shift[1], firstBox = colBoxes.length;
  const wallNear = (x, z) => { const i = L.cellAt(x + sx, z + sz); return i < 0 || f.wall[i] || f.outside[i]; };
  // bir kenarın duvara yakınlığı: kenar boyunca örnek noktaların kaçı 25 cm içinde duvar görüyor
  const sideWall = (b, side) => {
    let hit = 0, n = 0;
    for (let t = 0.15; t <= 0.85; t += 0.1) {
      n++;
      for (let e = 0.02; e <= 0.25; e += 0.025) {
        const x = side === 'w' ? b.x0 - e : side === 'e' ? b.x1 + e : b.x0 + (b.x1 - b.x0) * t;
        const z = side === 'n' ? b.z0 - e : side === 's' ? b.z1 + e : b.z0 + (b.z1 - b.z0) * t;
        if (wallNear(x, z)) { hit++; break; }
      }
    }
    return hit / n;
  };
  const roomOf = (x, z) => {
    for (let r = 0; r < 0.6; r += 0.05) for (const [dx, dz] of [[0, 0], [r, 0], [-r, 0], [0, r], [0, -r]]) {
      const i = L.cellAt(x + dx + sx, z + dz + sz); if (i >= 0 && f.roomId[i] >= 0) return f.rooms[f.roomId[i]];
    }
    return null;
  };
  const centerOf = room => {
    let ax = 0, az = 0; for (const i of room.cells) { ax += i % f.W; az += (i / f.W) | 0; }
    return [f.ox + (ax / room.cells.length + 0.5) * RES, f.oz + (az / room.cells.length + 0.5) * RES];
  };
  const texts = f.furnitureTexts || [];
  const placed = [];
  const furn = new THREE.Group(); group.add(furn); group.userData.furn = furn;
  const OPP = { n: 's', s: 'n', e: 'w', w: 'e' };

  // Banyo ve terasta birbirine değen eşyalar (dolap + makine, koltuk + sehpa) tek blok çıkar: çizgilerine göre ayrılır.
  const typeAt = b => { const r = roomOf((b.x0 + b.x1) / 2, (b.z0 + b.z1) / 2); return r ? roomType(r.name) : null; };
  const raw = blocks(f), size = b => [b.x1 - b.x0, b.z1 - b.z0], inside = (a, b) => b.x0 > a.x0 - 0.03 && b.x1 < a.x1 + 0.03 && b.z0 > a.z0 - 0.03 && b.z1 < a.z1 + 0.03;
  // dolabın içindeki askı çizimi ve yataktaki yastık ayrı eşya değildir: içinde durduğu çizime katılır
  const eaten = new Set();
  for (const b of raw) if (['bed', 'dress'].includes(typeAt(b))) {
    const host = raw.filter(a => a !== b && !eaten.has(a) && inside(a, b) && size(a)[0] * size(a)[1] < 9).sort((p, q) => size(p)[0] * size(p)[1] - size(q)[0] * size(q)[1])[0];
    if (host) { host.paths = [...(host.paths || []), ...(b.paths || [])]; eaten.add(b); }
  }
  const all = raw.filter(b => !eaten.has(b)).flatMap(b => {
    const t = typeAt(b); if ((t !== 'bath' && t !== 'ext') || !b.paths?.length) return [b];
    const paths = explode(b.paths), g = guides(paths, b), gp = new Set(g.map(l => l.p));
    let sub = pieces(paths.filter(p => !gp.has(p))); if (t === 'ext') sub = sub.flatMap(bySymbol);
    sub = sub.filter(q => Math.min(...size(q)) >= 0.2 && Math.max(...size(q)) >= 0.28).map(q => ({ ...q, split: true }));
    if (!sub.length) return [b];
    // tezgah çizgisi boyunca eşya çizilmemiş aralıklar da dolaptır
    const all = extent(paths), run = g.filter(l => l.len >= 1.4 && (l.v ? Math.max(l.at - all.x0, all.x1 - l.at) : Math.max(l.at - all.z0, all.z1 - l.at)) > 0.3)[0];
    if (t === 'bath' && run) {
      const same = g.filter(l => l.v === run.v && Math.abs(l.at - run.at) < 0.01).flatMap(l => l.p.pts.map(q => q[run.v ? 1 : 0])), lo = Math.min(...same), hi = Math.max(...same);
      const far = (run.v ? [all.x0, all.x1] : [all.z0, all.z1]).filter(e => Math.abs(e - run.at) >= 0.4 && Math.abs(e - run.at) <= 0.7)[0];
      if (far !== undefined) {
        const n0 = Math.min(far, run.at), n1 = Math.max(far, run.at), used = [...sub, ...raw.filter(o => o !== b && Math.min(...size(o)) >= 0.24)].map(q => (run.v ? [q.z0, q.z1, q.x0, q.x1] : [q.x0, q.x1, q.z0, q.z1])).filter(q => q[3] > n0 + 0.1 && q[2] < n1 - 0.1).sort((p, q) => p[0] - q[0]);
        let at = lo; for (const [a, c] of [...used, [hi, hi]]) { if (a - at >= 0.3) sub.push({ ...(run.v ? { x0: n0, x1: n1, z0: at, z1: a } : { x0: at, x1: a, z0: n0, z1: n1 }), paths: [], split: true, back: run.v ? (far < run.at ? 'w' : 'e') : far < run.at ? 'n' : 's' }); at = Math.max(at, c); }
      }
    }
    return sub;
  });
  // makine adı yazısı, içinde ya da en yakınında durduğu çizime aittir
  const gap = (b, t) => Math.hypot(Math.max(b.x0 - t.p[0], 0, t.p[0] - b.x1), Math.max(b.z0 - t.p[1], 0, t.p[1] - b.z1));
  const named = (list, b, re) => texts.some(t => re.test(t.s) && gap(b, t) < 0.4 && list.every(o => o === b || gap(o, t) >= gap(b, t)));
  for (const b of all) {
    const w = b.x1 - b.x0, d = b.z1 - b.z0, cx = (b.x0 + b.x1) / 2, cz = (b.z0 + b.z1) / 2;
    const room = roomOf(cx, cz); if (!room) continue;
    const type = roomType(room.name), Lg = Math.max(w, d), Sh = Math.min(w, d), alongX = w >= d;
    const E = exact(b), ew = E.x1 - E.x0, ed = E.z1 - E.z0;
    const curves = (b.paths || []).filter(p => p.curve).length;
    const rings = f.furniture.filter(p => { if (!isRing(p)) return false; const [x, z] = p.pts[0]; return x > b.x0 && x < b.x1 && z > b.z0 && z < b.z1; }).length;      // blok içindeki kapalı yuvarlaklar (ocak gözü, evye)
    const walls = { n: sideWall(b, 'n'), s: sideWall(b, 's'), e: sideWall(b, 'e'), w: sideWall(b, 'w') };
    const wx = (E.x0 + E.x1) / 2 + sx, wz = (E.z0 + E.z1) / 2 + sz;
    const longSides = alongX ? ['n', 's'] : ['w', 'e'], shortSides = alongX ? ['w', 'e'] : ['n', 's'];
    const best = sides => (walls[sides[0]] >= walls[sides[1]] ? sides[0] : sides[1]);
    const maxWall = sides => Math.max(...sides.map(s => walls[s]));
    let kind = null;
    // uzun banyo tezgahının içine çizilmiş lavabo ayrı blok çıkar: tezgah kendi lavabosuyla gelir
    if (type === 'bath' && !b.split && all.some(o => o !== b && Math.max(o.x1 - o.x0, o.z1 - o.z0) > 1.9 && cx > o.x0 && cx < o.x1 && cz > o.z0 && cz < o.z1)) continue;

    if (type === 'bath') {
      if (Sh > 0.5 && Lg < 0.75 && named(all, b, /[çc]ama[şs][ıi]r/iu)) kind = 'washer';
      else if (b.split && Sh >= 0.3 && Sh < 0.68 && (b.paths || []).length <= 2) kind = 'cabinet';       // içi boş çizilmiş dolap
      else if (Lg > 0.9 && Lg <= 1.9 && Sh >= 0.35 && Sh < 0.62) kind = 'vanity';
      else if (Lg > 1.9 && Sh <= 0.85) kind = 'bathCounter';
      else if (Sh >= 0.62 && Sh <= 0.95 && Lg >= 1.3) kind = 'tub';
      else if (Sh >= 0.68 && Lg <= 1.25) kind = 'shower';
      else if (Lg <= 0.9 && Sh >= 0.24) {
        // klozet duvara dik (kısa kenarı duvarda), lavabo duvar boyunca (uzun kenarı duvarda)
        const sW = maxWall(shortSides), lW = maxWall(longSides);
        // iki kenarı da duvarda (köşede) ise: yuvarlağı bloğun ortasında duran lavabodur, kaçık duran klozettir
        const bowl = (b.paths || []).filter(p => p.curve).map(p => { let a = 1e9, z = -1e9; for (const v of p.pts) { const q = alongX ? v[0] : v[1]; a = Math.min(a, q); z = Math.max(z, q); } return Math.abs((a + z) / 2 - (alongX ? cx : cz)); });
        if (bowl.length === 1 && bowl[0] < 0.06 && sW > 0.5 && lW > 0.5) kind = 'vanity';
        else kind = (Lg / Sh >= 1.2 && sW > lW + 0.1) || (Lg / Sh >= 1.2 && Math.abs(sW - lW) <= 0.1 && Lg >= 0.55 && curves) ? 'toilet' : 'vanity';
      }
    } else if (type === 'kitchen') {
      if (Sh >= 0.5 && Sh <= 0.9 && Lg >= 1.2) kind = 'counter';
      else if (Sh >= 1.1 && Lg >= 1.5) kind = 'dining';
    } else if (type === 'bed' || type === 'dress') {
      if (Sh >= 0.4 && Sh <= 0.75 && Lg >= 0.9) kind = 'wardrobe';
      else if ([[w, d], [d, w]].some(([p, q]) => p >= 1.85 && p <= 2.35 && q >= 0.85 && q <= 3.2)) kind = 'bed';
      else if (Sh > 1.0 && !curves) kind = 'wardrobeL';
      else if (Sh >= 0.6 && Lg <= 2.4 && Sh <= 1.0) kind = 'sofa';
    } else if (type === 'living') {
      // açık mutfaklı yaşama alanı: ocak gözleri çizilmiş duvar boyu tezgah; çevresinde sandalye kareleri olan masa
      const seats = all.filter(o => { const a = o.x1 - o.x0, c = o.z1 - o.z0; return o !== b && Math.max(a, c) <= 0.55 && Math.min(a, c) >= 0.3 && Math.max(o.x0 - b.x1, b.x0 - o.x1, o.z0 - b.z1, b.z0 - o.z1) < 0.25; }).length;
      if (Sh >= 0.5 && Sh <= 0.75 && Lg >= 1.6 && rings >= 3 && maxWall(longSides) >= 0.6) kind = 'counter';
      else if (seats >= 2 && Sh >= 0.6 && Lg >= 0.8) kind = 'dining';
      else if (Sh >= 1.1 && Lg >= 1.5) kind = 'dining';
      else if (Sh >= 0.6 && Sh <= 1.05 && Lg >= 0.6 && Lg <= 3.0) kind = 'sofa';
      else if (Sh >= 0.3 && Sh < 0.6 && Lg >= 1.2) kind = 'tv';
      else if (Sh >= 0.8 && Lg <= 1.4) kind = 'coffee';
    } else if (type === 'ext') {
      const round = (b.paths || []).length <= 3 && (b.paths || []).some(isRing);
      if (round && Lg <= 1.1 && Math.abs(w - d) < 0.12) kind = 'roundTable';
      else if (Lg <= 0.75 && Math.abs(w - d) < 0.12 && curves >= 1) kind = 'plant';
      else if (b.split && Sh >= 0.5 && Lg <= 1.15) kind = straight(b) ? 'garden' : 'plant';
      else if (b.split && Lg <= 0.75) kind = 'plant';
      else if (Sh >= 0.75 && Sh <= 1.1 && Lg >= 1.2 && Lg <= 2.3) kind = 'terraceSet';
      else if (Lg <= 1.0 && Sh >= 0.35) kind = 'armchair';
    }
    if (!kind && curves >= 1 && Lg <= 0.75 && Math.abs(w - d) < 0.12 && type !== 'bath') kind = 'plant';
    if (!kind) { (group.userData.skipped ||= []).push(`${room.name} ${w.toFixed(2)}x${d.toFixed(2)} c${curves} @${(cx + sx).toFixed(1)},${(cz + sz).toFixed(1)}`); continue; }

    // yön: arkası duvara dayanan taraf
    let back;
    const [rx, rz] = centerOf(room);
    const towardCenter = axisX => axisX ? (rz > cz ? 'n' : 's') : (rx > cx ? 'w' : 'e');
    if (b.back) back = b.back;
    else if (kind === 'bed') {
      // boy ekseni 1.85–2.35 m olan kenar; başucu bu eksene dik iki kenardan duvara dayananı
      const lenAlongZ = d >= 1.85 && d <= 2.35 && !(w >= 1.85 && w <= 2.35 && w < d);
      back = best(lenAlongZ ? ['n', 's'] : ['w', 'e']);
    } else if (kind === 'toilet') back = best(shortSides);
    else if (['washer', 'plant', 'armchair'].includes(kind)) back = ['n', 's', 'e', 'w'].reduce((p, q) => (walls[q] > walls[p] ? q : p));
    else back = maxWall(longSides) >= 0.3 ? best(longSides) : towardCenter(alongX);
    let face = OPP[back];
    if (kind === 'shower') {        // köşe duş: camlar duvarsız iki kenarda
      let bs = -1;
      for (const fc of ['s', 'e', 'n', 'w']) {
        const t = FACE[fc], c = Math.cos(t), s = Math.sin(t);
        const dirSide = (lx, lz) => { const X = lx * c + lz * s, Z = -lx * s + lz * c; return Math.abs(X) > Math.abs(Z) ? (X > 0 ? 'e' : 'w') : (Z > 0 ? 's' : 'n'); };
        const sc = walls[dirSide(-1, 0)] + walls[dirSide(0, -1)];
        if (sc > bs) { bs = sc; face = fc; }
      }
    }

    const rot = FACE[face];
    const o = grp(furn, wx, y0, wz, rot);
    let tw = 0, td = 0, tx = (E.x0 + E.x1) / 2, tz = (E.z0 + E.z1) / 2;
    const local = (a, b2) => (face === 'n' || face === 's') ? [a, b2] : [b2, a];   // (uzun, kısa) → yerel genişlik/derinlik
    const [LL, DD] = local(ew, ed);
    const dirX = face === 's' || face === 'w' ? 1 : -1, horiz = face === 'n' || face === 's';      // yerel x'in dünya yönü
    let turned = null;
    switch (kind) {
      case 'bed': {
        const own = (b.paths || []).map(p => { const q = extent([p]), [a, c] = local(q.x1 - q.x0, q.z1 - q.z0); return c >= DD * 0.6 && a >= 0.8 && a <= LL - 0.5 ? a : 0; });
        bed(o, LL, DD, LL > 2.2 && Math.max(...own) > 0 ? Math.max(...own) : undefined); break;
      }
      case 'wardrobe': wardrobe(o, LL, DD); break;
      case 'sofa': sofa(o, LL, DD, type === 'living' && Lg >= 1.1 ? null : { kumas: 'kumas_koyu' }); break;
      case 'armchair': put(o, 'dis_koltuk'); break;
      case 'tv': tvUnit(o, LL, DD); break;
      case 'coffee': coffee(o, LL, DD); break;
      case 'counter': {
        // tezgah derinliği ön çizgisinden okunur: öne taşan buzdolabı derinliği büyütmesin
        const g = guides(b.paths || [], b), wall = back === 'n' ? E.z0 : back === 's' ? E.z1 : back === 'w' ? E.x0 : E.x1;
        const front = g.filter(l => l.v !== horiz).map(l => ({ d: Math.abs(l.at - wall), len: l.len })).filter(l => l.d >= 0.45 && l.d <= 0.8).sort((p, q) => q.len - p.len)[0];
        const D = front?.d ?? Math.min(DD, 0.68), gp = new Set(g.map(l => l.p)), mid = horiz ? (E.x0 + E.x1) / 2 : (E.z0 + E.z1) / 2;
        const items = appliances(b, horiz, gp).map(q => {
          const [a0, a1, n] = horiz ? [q.x0, q.x1, q.z1 - q.z0] : [q.z0, q.z1, q.x1 - q.x0], u = [(a0 - mid) * dirX, (a1 - mid) * dirX].sort((p, r) => p - r);
          const says = re => texts.some(t => re.test(t.s) && gap(q, t) < 0.05), rings = q.paths.filter(isRing).map(p => extent([p]));
          const quad = new Set(rings.map(r => (r.x0 + r.x1 > q.x0 + q.x1 ? 1 : 0) + (r.z0 + r.z1 > q.z0 + q.z1 ? 2 : 0)));
          const kind = says(/bula[şs][ıi]k/iu) ? 'bulasik' : says(/buzdolab/iu) ? 'buzdolabi' : rings.length >= 3 && quad.size >= 3 ? 'ocak'
            : q.paths.length > 6 || q.paths.some(p => p.curve) ? 'evye' : n >= 0.55 && a1 - a0 >= 0.5 && a1 - a0 <= 1.1 ? 'buzdolabi' : null;
          return kind && { kind, a: u[0], b: u[1], d: n };
        }).filter(Boolean);
        o.position.add(horiz ? new THREE.Vector3(0, 0, (back === 'n' ? -1 : 1) * (DD - D) / 2) : new THREE.Vector3((back === 'w' ? -1 : 1) * (DD - D) / 2, 0, 0));
        counter(o, LL, D, items); b.items = items; b.depth = D;
        break;
      }
      case 'plant': plant(o, Math.max(0.7, Math.min(1.3, Math.max(ew, ed) / 0.6))); break;
      case 'toilet': put(o, 'klozet', { z: -DD / 2 + 0.31 }); break;
      case 'vanity': vanity(o, Math.min(LL, 1.9), Math.min(DD, 0.65)); break;
      case 'cabinet': put(o, 'alt_kapak', { w: LL, d: DD }); put(o, 'tezgah', { y: 0.86, w: LL, d: DD }); break;
      case 'roundTable': put(o, 'dis_sehpa', { w: LL, d: DD }); break;
      case 'garden': { turned = tilt(b); o.position.set(turned.x + sx, y0, turned.z + sz); o.rotation.y = turned.rot; const k = Math.max(0.6, Math.min(0.9, Math.min(turned.w, turned.d))); put(o, 'dis_koltuk', { w: k, d: k }); break; }
      case 'washer': put(o, 'camasir'); break;
      case 'shower': put(o, 'dus', { w: LL, d: DD }); break;
      case 'tub': put(o, 'kuvet', { w: LL, d: DD }); break;
      case 'bathCounter': {          // uzun banyo tezgahı; yazısı varsa bir ucunda çamaşır makinesi
        const wt = texts.find(t => /[çc]ama[şs][ıi]r/iu.test(t.s) && Math.hypot(t.p[0] - cx, t.p[1] - cz) < Lg / 2 + 0.6);
        let vw = LL, vx = 0;
        if (wt) {
          const end = Math.sign((horiz ? wt.p[0] - cx : wt.p[1] - cz) * dirX) || 1;
          put(o, 'camasir', { x: end * (LL / 2 - 0.31), z: -DD / 2 + 0.3 });
          vw = LL - 0.66; vx = -end * 0.33;
        }
        const vg = grp(o, vx, 0, 0); vanity(vg, vw, Math.min(DD, 0.55));
        break;
      }
      case 'wardrobeL': {            // köşeye oturan iki kollu dolap: duvara dayanan kenarlar boyunca
        o.rotation.y = 0;
        const D = 0.55, sides = armSides(b, walls);
        for (const s of sides) {
          const horiz = s === 'n' || s === 's';
          const len = horiz ? w : d - (sides.some(t => t === 'n' || t === 's') ? D : 0);
          const off = horiz ? 0 : (sides.includes('n') ? D / 2 : sides.includes('s') ? -D / 2 : 0);
          const px = horiz ? 0 : (s === 'w' ? -w / 2 + D / 2 : w / 2 - D / 2), pz = horiz ? (s === 'n' ? -d / 2 + D / 2 : d / 2 - D / 2) : off;
          const g2 = grp(o, px, 0, pz, FACE[OPP[s]]); wardrobe(g2, len, D);
          const hx = horiz ? w / 2 : D / 2, hz = horiz ? D / 2 : len / 2;
          colBoxes.push({ x1: wx + px - hx, x2: wx + px + hx, z1: wz + pz - hz, z2: wz + pz + hz, y1: y0, y2: y0 + 2.4 });
        }
        break;
      }
      case 'terraceSet': {           // iki koltuk ve aralarında sehpa
        o.rotation.y = 0;
        const ax = w >= d;
        for (const s of [-1, 1]) {
          const px = ax ? s * (w / 2 - 0.4) : 0, pz = ax ? 0 : s * (d / 2 - 0.4);
          const g2 = grp(o, px, 0, pz, ax ? (s > 0 ? FACE.w : FACE.e) : (s > 0 ? FACE.n : FACE.s));
          put(g2, 'dis_koltuk');
          colBoxes.push({ x1: wx + px - 0.33, x2: wx + px + 0.33, z1: wz + pz - 0.33, z2: wz + pz + 0.33, y1: y0, y2: y0 + 0.8 });
        }
        put(o, 'dis_sehpa');
        break;
      }
      case 'dining': {
        // masa: bloğun içindeki en büyük kapalı dikdörtgen; yoksa sandalye payı düşülür
        for (const p of b.paths || []) if (p.pts.length >= 4) {
          let a0 = 1e9, a1 = -1e9, c0 = 1e9, c1 = -1e9; for (const [x, z] of p.pts) { a0 = Math.min(a0, x); a1 = Math.max(a1, x); c0 = Math.min(c0, z); c1 = Math.max(c1, z); }
          if ((a1 - a0) * (c1 - c0) > tw * td && Math.min(a1 - a0, c1 - c0) >= 0.6) { tw = a1 - a0; td = c1 - c0; tx = (a0 + a1) / 2; tz = (c0 + c1) / 2; }
        }
        if (!tw) { tw = Math.max(0.8, w - 0.9); td = Math.max(0.8, d - 0.9); }
        o.rotation.y = 0;
        // sandalyeler: planda çizildiği yerde, çizildiği kadar masadan dışarıda; çizilmemişse masanın çevresine dizilir
        const T = { x0: tx - tw / 2, x1: tx + tw / 2, z0: tz - td / 2, z1: tz + td / 2 };
        o.position.set(tx + sx, y0, tz + sz); table(o, tw, td);
        const inTable = p => { const q = extent([p]); return q.x1 - q.x0 > 0.75 && q.z1 - q.z0 > 0.75 || (q.x0 > T.x0 - 0.02 && q.x1 < T.x1 + 0.02 && q.z0 > T.z0 - 0.02 && q.z1 < T.z1 + 0.02); };
        const beside = q => Math.max(q.x1 - q.x0, q.z1 - q.z0) <= 0.7 && Math.max(q.x1 - q.x0, q.z1 - q.z0) >= 0.3 && Math.max(q.x0 - T.x1, T.x0 - q.x1, q.z0 - T.z1, T.z0 - q.z1) < 0.25;
        let seats = [...pieces((b.paths || []).filter(p => !inTable(p))), ...all.filter(q => q !== b)].filter(beside).map(q => {
          const px = (q.x0 + q.x1) / 2, pz = (q.z0 + q.z1) / 2, side = [[T.x0 - px, 'w'], [px - T.x1, 'e'], [T.z0 - pz, 'n'], [pz - T.z1, 's']].sort((m, n) => n[0] - m[0])[0][1];
          return side === 'w' ? { u: pz, side, out: T.x0 - q.x0, w: q.z1 - q.z0 } : side === 'e' ? { u: pz, side, out: q.x1 - T.x1, w: q.z1 - q.z0 } : side === 'n' ? { u: px, side, out: T.z0 - q.z0, w: q.x1 - q.x0 } : { u: px, side, out: q.z1 - T.z1, w: q.x1 - q.x0 };
        });
        if (seats.length < 2) {
          const longX = tw >= td, Lt = Math.max(tw, td), n = Math.max(1, Math.floor(Lt / 0.6)), out = 0.3; seats = [];
          for (let i = 0; i < n; i++) for (const side of longX ? ['n', 's'] : ['w', 'e']) seats.push({ u: (longX ? T.x0 : T.z0) + (i + 0.5) * Lt / n, side, out, w: 0.45 });
          if ((longX ? w - tw : d - td) > 0.5) for (const side of longX ? ['w', 'e'] : ['n', 's']) seats.push({ u: longX ? tz : tx, side, out, w: 0.45 });
        }
        for (const q of seats) {
          const cw = Math.max(0.4, Math.min(0.52, q.w)), cd = cw * 1.06, at = Math.max(0.12, Math.min(0.75, q.out)) - cd / 2;                       // yerel -z: arkalık, dışarı bakar
          const [x, z] = q.side === 'w' ? [T.x0 - at, q.u] : q.side === 'e' ? [T.x1 + at, q.u] : q.side === 'n' ? [q.u, T.z0 - at] : [q.u, T.z1 + at];
          put(o, 'sandalye', { x: x - tx, z: z - tz, w: cw, d: cd, rot: { w: Math.PI / 2, e: -Math.PI / 2, n: 0, s: Math.PI }[q.side] });
        }
        b.seats = seats.length;
        break;
      }
    }
    // çarpışma: plandaki blok izi (masa bloğunda yalnız masa)
    // (omuz yarıçapı 0.22 m olduğundan kutular birkaç cm içeriden alınır: insan eşyanın kenarına sürtünerek geçebilir)
    const shrink = 0.05;
    if (kind === 'dining') {
      colBoxes.push({ x1: tx + sx - tw / 2 + shrink, x2: tx + sx + tw / 2 - shrink, z1: tz + sz - td / 2 + shrink, z2: tz + sz + td / 2 - shrink, y1: y0, y2: y0 + 0.75 });
    } else if (kind === 'wardrobeL' || kind === 'terraceSet') {
      // çarpışma kutuları yukarıda, parça parça eklendi
    } else if (kind !== 'plant' || Lg > 0.4) {
      colBoxes.push({ x1: E.x0 + sx + shrink, x2: E.x1 + sx - shrink, z1: E.z0 + sz + shrink, z2: E.z1 + sz - shrink, y1: y0, y2: y0 + (kind === 'wardrobe' ? 2.4 : 0.9) });
    }
    const r2 = v => +v.toFixed(3);
    placed.push({ kind, room: room.name, w: r2(ew), d: r2(ed), face, at: [r2(wx), r2(wz)], LL: r2(LL), DD: r2(DD),
      ...(kind === 'dining' ? { tw: r2(tw), td: r2(td), seats: b.seats } : {}), ...(turned ? { rot: r2(turned.rot) } : {}),
      ...(kind === 'counter' ? { depth: r2(b.depth), items: b.items.map(q => ({ kind: q.kind, a: r2(q.a), b: r2(q.b) })) } : {}),
      ...(kind === 'wardrobeL' ? { sides: armSides(b, walls) } : {}) });
  }
  const free = clearDoorways(f, colBoxes.splice(firstBox), sx, sz); colBoxes.push(...free);
  group.userData.furniture = placed;
  mergeStatic(furn);
}
