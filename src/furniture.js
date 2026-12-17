// Mobilya: planın tefriş katmanındaki çizimler bloklara ayrılır, her blok odanın türüne ve
// ölçüsüne göre sınıflanır ve plandaki yerinde, plandaki ölçüsünde, doğru yöne bakan bir modelle değiştirilir.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { RES } from './analyze.js';
import { MAT } from './materials.js';

/* ───────── model yardımcıları ───────── */
const geoCache = new Map();
function rgeo(w, h, d, r) {
  r = Math.min(r, w / 2 - 0.002, h / 2 - 0.002, d / 2 - 0.002);
  const key = [w, h, d, r].map(v => v.toFixed(3)).join('|');
  let g = geoCache.get(key);
  if (!g) { g = r > 0.003 ? new RoundedBoxGeometry(w, h, d, 2, r) : new THREE.BoxGeometry(w, h, d); geoCache.set(key, g); }
  return g;
}
function B(g, mat, cx, y, cz, w, h, d, cast = true) {
  const m = new THREE.Mesh(rgeo(w, h, d, 0), mat); m.position.set(cx, y + h / 2, cz); m.castShadow = cast; m.receiveShadow = true; g.add(m); return m;
}
function RB(g, mat, cx, y, cz, w, h, d, r = 0.03) {
  const m = new THREE.Mesh(rgeo(w, h, d, r), mat); m.position.set(cx, y + h / 2, cz); m.castShadow = m.receiveShadow = true; g.add(m); return m;
}
function cyl(g, mat, x, y, z, r, h, seg = 20, rt = r) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(rt, r, h, seg), mat); m.position.set(x, y + h / 2, z); m.castShadow = m.receiveShadow = true; g.add(m); return m;
}
function grp(g, x, y, z, rotY = 0) { const o = new THREE.Group(); o.position.set(x, y, z); o.rotation.y = rotY; g.add(o); return o; }
const FACE = { s: 0, e: Math.PI / 2, n: Math.PI, w: -Math.PI / 2 };   // yerel +z'nin baktığı yön

/* ───────── modeller (standart ölçüler; boylar plandan) ───────── */
function sofa(o, L, D, mat = MAT.fabric) {                 // yerel: arka -z, oturma +z
  const n = L > 1.7 ? 3 : L > 1.15 ? 2 : 1, d = Math.min(D, 1.0);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) B(o, MAT.dark, sx * (L / 2 - 0.1), 0, sz * (d / 2 - 0.09), 0.04, 0.08, 0.04);
  RB(o, mat, 0, 0.08, 0, L, 0.22, d, 0.03);
  RB(o, mat, 0, 0.08, -d / 2 + 0.08, L, 0.74, 0.16, 0.05);
  for (const sx of [-1, 1]) RB(o, mat, sx * (L / 2 - 0.08), 0.08, 0.02, 0.16, 0.54, d - 0.04, 0.06);
  const inner = L - 0.32, cw = inner / n;
  for (let i = 0; i < n; i++) {
    const x = -inner / 2 + cw * (i + .5);
    RB(o, mat, x, 0.30, 0.07, cw - 0.012, 0.14, d - 0.2, 0.05);
    RB(o, mat, x, 0.44, -d / 2 + 0.21, cw - 0.02, 0.36, 0.15, 0.07);
  }
}
function chair(o, x, z, rot, mat = MAT.oak) {
  const c = grp(o, x, 0, z, rot);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) B(c, MAT.dark, sx * 0.19, 0, sz * 0.19, 0.03, 0.43, 0.03);
  RB(c, mat, 0, 0.43, 0, 0.45, 0.035, 0.45, 0.01);
  RB(c, mat, 0, 0.47, -0.21, 0.44, 0.38, 0.025, 0.01);
}
function table(o, w, d, h = 0.75, mat = MAT.oak, legs = MAT.dark) {
  RB(o, mat, 0, h - 0.035, 0, w, 0.035, d, 0.008);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) B(o, legs, sx * (w / 2 - 0.08), 0, sz * (d / 2 - 0.08), 0.045, h - 0.035, 0.045);
}
function lamp(o, x, y, z) { cyl(o, MAT.brass, x, y, z, 0.06, 0.03); cyl(o, MAT.brass, x, y + 0.03, z, 0.012, 0.28); cyl(o, MAT.lampShade, x, y + 0.26, z, 0.13, 0.2, 20, 0.1); }
function bed(o, W, L) {                                     // yerel: başucu -z
  const bw = W > 2.2 ? Math.min(1.8, W - 1.0) : W, ns = W - bw > 0.7;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) B(o, MAT.dark, sx * (bw / 2 - 0.02), 0, sz * (L / 2 - 0.05), 0.05, 0.08, 0.05);
  RB(o, MAT.walnut, 0, 0.08, 0.02, bw + 0.08, 0.24, L + 0.04, 0.02);
  RB(o, MAT.linen, 0, 0.32, 0.03, bw - 0.02, 0.22, L - 0.02, 0.06);
  RB(o, MAT.accent, 0, 0.5, L * 0.2, bw + 0.06, 0.07, L * 0.64, 0.03);
  RB(o, MAT.cream, 0, 0.08, -L / 2 - 0.02, bw + 0.2, 1.05, 0.09, 0.03);
  const pw = bw > 1.2 ? 2 : 1;
  for (let i = 0; i < pw; i++) RB(o, MAT.linen, pw === 2 ? (i ? 1 : -1) * bw * 0.25 : 0, 0.54, -L / 2 + 0.28, bw / pw - 0.18, 0.13, 0.4, 0.06);
  if (ns) for (const sx of [-1, 1]) {
    const x = sx * (bw / 2 + (W - bw) / 4);
    RB(o, MAT.walnut, x, 0, -L / 2 + 0.24, Math.min(0.5, (W - bw) / 2 - 0.04), 0.48, 0.42, 0.012); lamp(o, x, 0.48, -L / 2 + 0.2);
  }
}
function wardrobe(o, L, D) {                                 // yerel: kapaklar +z
  B(o, MAT.wardrobe, 0, 0, 0, L, 2.4, D);
  const n = Math.max(2, Math.round(L / 0.55)), fz = D / 2;
  for (let i = 0; i <= n; i++) {
    const u = -L / 2 + (i / n) * L;
    if (i > 0 && i < n) B(o, MAT.dark, u, 0.06, fz, 0.006, 2.3, 0.004, false);
    if (i < n) { const hu = u + (i % 2 ? 0.05 : L / n - 0.05); B(o, MAT.brass, hu, 0.9, fz + 0.015, 0.016, 0.4, 0.02, false); }
  }
}
function toilet(o) { RB(o, MAT.white, 0, 0, 0.06, 0.24, 0.32, 0.32, 0.05); RB(o, MAT.white, 0, 0.3, 0.08, 0.37, 0.1, 0.52, 0.05); RB(o, MAT.white, 0, 0.1, -0.22, 0.38, 0.72, 0.16, 0.03); }
function vanity(o, w, d) {
  RB(o, MAT.walnut, 0, 0.35, 0, w, 0.46, d, 0.01);
  RB(o, MAT.white, 0, 0.81, 0.01, w + 0.02, 0.05, d + 0.02, 0.015);
  B(o, MAT.steel, 0, 0.86, -d / 2 + 0.06, 0.03, 0.2, 0.03); B(o, MAT.steel, 0, 1.03, -d / 2 + 0.11, 0.03, 0.03, 0.12);
  B(o, MAT.mirror, 0, 1.15, -d / 2 - 0.005, w - 0.05, 0.75, 0.012);
}
function shower(o, w, d) {                                   // yerel: cam kenarlar +x ve +z
  B(o, MAT.white, 0, 0, 0, w, 0.05, d);
  B(o, MAT.glass, 0, 0.05, d / 2 - 0.006, w, 1.95, 0.012, false);
  B(o, MAT.glass, w / 2 - 0.006, 0.05, 0, 0.012, 1.95, d, false);
  B(o, MAT.steel, w / 2 - 0.012, 0.05, d / 2 - 0.012, 0.024, 1.95, 0.024);
  cyl(o, MAT.steel, -w / 2 + 0.04, 0.9, -d / 2 + 0.04, 0.012, 1.2); cyl(o, MAT.steel, -w / 2 + 0.04, 2.08, -d / 2 + 0.04, 0.1, 0.015);
}
function bathtub(o, w, d) {                                  // yerel: uzun kenar x
  RB(o, MAT.white, 0, 0, 0, w, 0.55, d, 0.04);
  B(o, MAT.mirror, 0, 0.5, 0, w - 0.14, 0.06, d - 0.14, false);
  cyl(o, MAT.steel, -w / 2 + 0.08, 0.55, 0, 0.015, 0.18);
}
function washer(o) {
  RB(o, MAT.white, 0, 0, 0, 0.6, 0.85, 0.58, 0.02);
  const d = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.17, 0.02, 28), MAT.blackGlass); d.rotation.x = Math.PI / 2; d.position.set(0, 0.45, 0.29); o.add(d);
}
function counter(o, L, D, cook) {                            // mutfak tezgahı, yerel: ön +z
  B(o, MAT.dark, 0, 0, -0.03, L, 0.1, D - 0.06);
  B(o, MAT.cabinet, 0, 0.1, 0, L, 0.76, D);
  B(o, MAT.stone, 0, 0.86, 0.015, L, 0.04, D + 0.03);
  const n = Math.max(1, Math.round(L / 0.6));
  for (let i = 1; i < n; i++) B(o, MAT.dark, -L / 2 + i * L / n, 0.12, D / 2, 0.004, 0.72, 0.004, false);
  for (let i = 0; i < n; i++) B(o, MAT.steel, -L / 2 + (i + 0.5) * L / n, 0.76, D / 2 + 0.01, 0.16, 0.015, 0.02, false);
  const cx = cook ?? -L * 0.2;
  B(o, MAT.blackGlass, cx, 0.9, 0, 0.6, 0.006, 0.5, false);
  B(o, MAT.steel, cx + (cx < 0 ? 1.1 : -1.1), 0.895, 0, 0.7, 0.012, 0.42, false);
  B(o, MAT.cabinet, 0, 1.45, -D / 2 + 0.175, L, 0.75, 0.35);       // üst dolaplar
}
function plant(o, s) {
  cyl(o, MAT.terra, 0, 0, 0, 0.15 * s, 0.34 * s, 16, 0.2 * s);
  const b = new THREE.Mesh(new THREE.IcosahedronGeometry(0.3 * s, 1), MAT.green); b.position.set(0, 0.62 * s, 0); b.scale.y = 1.25; b.castShadow = true; o.add(b);
}
function tvUnit(o, L, D) {
  RB(o, MAT.walnut, 0, 0.12, 0, L, 0.4, D, 0.01); B(o, MAT.dark, 0, 0, 0, L - 0.2, 0.12, D - 0.1);
  B(o, MAT.screen, 0, 0.95, -D / 2 + 0.05, Math.min(1.45, L * 0.6), 0.75, 0.04);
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

/* ───────── sınıflandırma ve yerleştirme ───────── */
const TYPE = [
  ['bed', /yatak|misafir|[çc]ocuk|ebeveyn/iu], ['dress', /giyinme|vestiyer|dolap/iu], ['living', /salon|oturma|ya[şs]am/iu],
  ['kitchen', /mutfak/iu], ['bath', /banyo|wc|du[şs]|lavabo|tuvalet/iu], ['ext', /teras|balkon|bah[çc]e/iu], ['hall', /hol|antre|koridor/iu]
];
const roomType = name => (TYPE.find(([, re]) => re.test(name)) || ['other'])[0];

export function furnishFloor({ f, L, group, colBoxes, y0 }) {
  if (!f.furniture?.length) return;
  const sx = f.shift[0], sz = f.shift[1];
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
  const OPP = { n: 's', s: 'n', e: 'w', w: 'e' };

  for (const b of blocks(f)) {
    const w = b.x1 - b.x0, d = b.z1 - b.z0, cx = (b.x0 + b.x1) / 2, cz = (b.z0 + b.z1) / 2;
    const room = roomOf(cx, cz); if (!room) continue;
    const type = roomType(room.name), Lg = Math.max(w, d), Sh = Math.min(w, d), alongX = w >= d;
    const curves = (b.paths || []).filter(p => p.curve).length;
    const walls = { n: sideWall(b, 'n'), s: sideWall(b, 's'), e: sideWall(b, 'e'), w: sideWall(b, 'w') };
    const wx = cx + sx, wz = cz + sz;
    const near = re => texts.some(t => re.test(t.s) && Math.hypot(t.p[0] - cx, t.p[1] - cz) < 0.9);
    const longSides = alongX ? ['n', 's'] : ['w', 'e'], shortSides = alongX ? ['w', 'e'] : ['n', 's'];
    const best = sides => (walls[sides[0]] >= walls[sides[1]] ? sides[0] : sides[1]);
    const maxWall = sides => Math.max(...sides.map(s => walls[s]));
    let kind = null;

    if (type === 'bath') {
      if (near(/[çc]ama[şs][ıi]r/iu) && Sh > 0.5 && Lg < 0.75) kind = 'washer';
      else if (Lg > 1.9 && Sh <= 0.85) kind = 'bathCounter';
      else if (Sh >= 0.62 && Sh <= 0.95 && Lg >= 1.3) kind = 'tub';
      else if (Sh >= 0.68 && Lg <= 1.25) kind = 'shower';
      else if (Lg <= 0.9 && Sh >= 0.28) {
        // klozet duvara dik (kısa kenarı duvarda), lavabo duvar boyunca (uzun kenarı duvarda)
        const sW = maxWall(shortSides), lW = maxWall(longSides);
        kind = (Lg / Sh >= 1.2 && sW > lW + 0.1) || (Lg / Sh >= 1.2 && Math.abs(sW - lW) <= 0.1 && Lg >= 0.55 && curves) ? 'toilet' : 'vanity';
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
      if (Sh >= 1.1 && Lg >= 1.5) kind = 'dining';
      else if (Sh >= 0.6 && Sh <= 1.05 && Lg >= 0.6 && Lg <= 3.0) kind = 'sofa';
      else if (Sh >= 0.3 && Sh < 0.6 && Lg >= 1.2) kind = 'tv';
      else if (Sh >= 0.8 && Lg <= 1.4) kind = 'coffee';
    } else if (type === 'ext') {
      if (curves >= 1 && Lg <= 0.75 && Math.abs(w - d) < 0.12) kind = 'plant';
      else if (Sh >= 0.75 && Sh <= 1.1 && Lg >= 1.2 && Lg <= 2.3) kind = 'terraceSet';
      else if (Lg <= 1.0 && Sh >= 0.35) kind = 'armchair';
    }
    if (!kind && curves >= 1 && Lg <= 0.75 && Math.abs(w - d) < 0.12 && type !== 'bath') kind = 'plant';
    if (!kind) { (group.userData.skipped ||= []).push(`${room.name} ${w.toFixed(2)}x${d.toFixed(2)} c${curves} @${(cx + sx).toFixed(1)},${(cz + sz).toFixed(1)}`); continue; }

    // yön: arkası duvara dayanan taraf
    let back;
    const [rx, rz] = centerOf(room);
    const towardCenter = axisX => axisX ? (rz > cz ? 'n' : 's') : (rx > cx ? 'w' : 'e');
    if (kind === 'bed') {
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
    const o = grp(group, wx, y0, wz, rot);
    let tw = 0, td = 0;
    const local = (a, b2) => (face === 'n' || face === 's') ? [a, b2] : [b2, a];   // (uzun, kısa) → yerel genişlik/derinlik
    const [LL, DD] = local(w, d);
    switch (kind) {
      case 'bed': bed(o, LL, DD); break;
      case 'wardrobe': wardrobe(o, LL, DD); break;
      case 'sofa': sofa(o, LL, DD, type === 'living' ? (Lg < 1.1 ? MAT.fabric2 : MAT.fabric) : MAT.fabric2); break;
      case 'armchair': sofa(o, Math.max(0.6, LL), Math.max(0.6, DD), MAT.cream); break;
      case 'tv': tvUnit(o, LL, DD); break;
      case 'coffee': table(o, LL * 0.85, DD * 0.85, 0.38, MAT.walnut, MAT.walnut); break;
      case 'counter': counter(o, LL, DD); break;
      case 'plant': plant(o, Math.max(0.8, Lg / 0.5)); break;
      case 'toilet': toilet(o); break;
      case 'vanity': vanity(o, Math.min(LL, 0.9), Math.min(DD, 0.55)); break;
      case 'washer': washer(o); break;
      case 'shower': shower(o, LL, DD); break;
      case 'tub': bathtub(o, LL, DD); break;
      case 'bathCounter': {          // uzun banyo tezgahı; yazısı varsa bir ucunda çamaşır makinesi
        const wt = texts.find(t => /[çc]ama[şs][ıi]r/iu.test(t.s) && Math.hypot(t.p[0] - cx, t.p[1] - cz) < Lg / 2 + 0.6);
        let vw = LL, vx = 0;
        if (wt) {
          const along = (face === 'n' || face === 's') ? wt.p[0] - cx : wt.p[1] - cz;
          const sgn = (face === 's' || face === 'w') ? 1 : -1;                    // yerel x'in dünya yönü
          const end = Math.sign(along * sgn) || 1;
          const wg = grp(o, end * (LL / 2 - 0.31), 0, -DD / 2 + 0.3); washer(wg);
          vw = LL - 0.66; vx = -end * 0.33;
        }
        const vg = grp(o, vx, 0, 0); vanity(vg, vw, Math.min(DD, 0.55));
        break;
      }
      case 'wardrobeL': {            // köşeye oturan iki kollu dolap: duvara dayanan kenarlar boyunca
        o.rotation.y = 0;
        const D = 0.55, sides = ['n', 's', 'e', 'w'].filter(s => walls[s] >= 0.5);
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
          sofa(g2, 0.75, 0.75, MAT.cream);
          colBoxes.push({ x1: wx + px - 0.33, x2: wx + px + 0.33, z1: wz + pz - 0.33, z2: wz + pz + 0.33, y1: y0, y2: y0 + 0.8 });
        }
        const tg = grp(o, 0, 0, 0); cyl(tg, MAT.white, 0, 0.43, 0, 0.27, 0.03, 28); cyl(tg, MAT.dark, 0, 0, 0, 0.03, 0.43, 10);
        break;
      }
      case 'dining': {
        // masa: bloğun içindeki en büyük kapalı dikdörtgen; yoksa sandalye payı düşülür
        for (const p of b.paths || []) if (p.pts.length >= 4) {
          let a0 = 1e9, a1 = -1e9, c0 = 1e9, c1 = -1e9; for (const [x, z] of p.pts) { a0 = Math.min(a0, x); a1 = Math.max(a1, x); c0 = Math.min(c0, z); c1 = Math.max(c1, z); }
          if ((a1 - a0) * (c1 - c0) > tw * td && Math.min(a1 - a0, c1 - c0) >= 0.6) { tw = a1 - a0; td = c1 - c0; }
        }
        if (!tw) { tw = Math.max(0.8, w - 0.9); td = Math.max(0.8, d - 0.9); }
        o.rotation.y = 0;
        table(o, tw, td);
        const longX = tw >= td, Lt = Math.max(tw, td), n = Math.max(1, Math.floor(Lt / 0.6));
        for (let i = 0; i < n; i++) {
          const u = -Lt / 2 + (i + 0.5) * Lt / n;
          for (const s of [-1, 1]) {
            if (longX) chair(o, u, s * (td / 2 + 0.12), s > 0 ? Math.PI : 0);
            else chair(o, s * (tw / 2 + 0.12), u, s > 0 ? -Math.PI / 2 : Math.PI / 2);
          }
        }
        if ((longX ? w - tw : d - td) > 0.5) for (const s of [-1, 1]) longX ? chair(o, s * (tw / 2 + 0.12), 0, s > 0 ? -Math.PI / 2 : Math.PI / 2) : chair(o, 0, s * (td / 2 + 0.12), s > 0 ? Math.PI : 0);
        break;
      }
    }
    // çarpışma: plandaki blok izi (masa bloğunda yalnız masa)
    // (omuz yarıçapı 0.22 m olduğundan kutular birkaç cm içeriden alınır: insan eşyanın kenarına sürtünerek geçebilir)
    const shrink = 0.05;
    if (kind === 'dining') {
      colBoxes.push({ x1: wx - tw / 2 + shrink, x2: wx + tw / 2 - shrink, z1: wz - td / 2 + shrink, z2: wz + td / 2 - shrink, y1: y0, y2: y0 + 0.75 });
    } else if (kind === 'wardrobeL' || kind === 'terraceSet') {
      // çarpışma kutuları yukarıda, parça parça eklendi
    } else if (kind !== 'plant' || Lg > 0.4) {
      colBoxes.push({ x1: b.x0 + sx + shrink, x2: b.x1 + sx - shrink, z1: b.z0 + sz + shrink, z2: b.z1 + sz - shrink, y1: y0, y2: y0 + (kind === 'wardrobe' ? 2.4 : 0.9) });
    }
    const r2 = v => +v.toFixed(3);
    placed.push({ kind, room: room.name, w: r2(w), d: r2(d), face, at: [r2(wx), r2(wz)], LL: r2(LL), DD: r2(DD),
      ...(kind === 'dining' ? { tw: r2(tw), td: r2(td) } : {}),
      ...(kind === 'wardrobeL' ? { sides: ['n', 's', 'e', 'w'].filter(s => walls[s] >= 0.5) } : {}) });
  }
  group.userData.furniture = placed;
}
