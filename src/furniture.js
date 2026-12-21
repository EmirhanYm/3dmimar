// Mobilya: planın tefriş katmanındaki çizimler bloklara ayrılır, her blok odanın türüne ve
// ölçüsüne göre sınıflanır ve plandaki yerinde, plandaki ölçüsünde, doğru yöne bakan bir modelle değiştirilir.
import * as THREE from 'three';
import { RES } from './analyze.js';
import { put, mergeStatic } from './parts.js';

function grp(g, x, y, z, rotY = 0) { const o = new THREE.Group(); o.position.set(x, y, z); o.rotation.y = rotY; g.add(o); return o; }
const FACE = { s: 0, e: Math.PI / 2, n: Math.PI, w: -Math.PI / 2 };   // yerel +z'nin baktığı yön

/* ───────── yerleşimler: Blender parçaları plandaki ölçülerle (yerel: arka -z, ön +z) ───────── */
function sofa(o, L, D, swap) { put(o, L > 1.9 ? 'koltuk3' : L > 1.25 ? 'koltuk2' : 'koltuk1', { w: L, d: Math.min(D, 1.0), swap }); }
function table(o, w, d) { w >= d ? put(o, 'masa', { w, d }) : put(o, 'masa', { w: d, d: w, rot: Math.PI / 2 }); }
const chair = (o, x, z, rot) => put(o, 'sandalye', { x, z, rot });
function bed(o, W, L) {
  const bw = W > 2.2 ? Math.min(1.8, W - 1.0) : W, side = (W - bw) / 2;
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
function counter(o, L, D) {
  const n = Math.max(1, Math.round(L / 0.6)), mw = L / n, at = i => -L / 2 + (i + 0.5) * mw;
  const cook = Math.min(n - 1, Math.max(0, Math.round(n * 0.3 - 0.5))), sink = n > 2 ? (cook + 2 < n ? cook + 2 : cook - 2) : -1;
  for (let i = 0; i < n; i++) {
    put(o, i === cook ? 'firin' : i === sink || i % 3 === 0 ? 'alt_kapak' : 'alt_cekmece', { x: at(i), w: mw, d: D });
    put(o, 'ust_dolap', { x: at(i), y: 1.45, z: -D / 2 + 0.175, w: mw });
  }
  put(o, 'tezgah', { y: 0.86, z: 0.015, w: L, d: D + 0.03, tileU: true });
  put(o, 'arka_panel', { y: 0.9, z: -D / 2 + 0.006, w: L, tileU: true });
  put(o, 'ocak', { x: at(cook), y: 0.9 });
  if (sink >= 0) put(o, 'evye', { x: at(sink), y: 0.9 });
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

  const all = blocks(f);
  for (const b of all) {
    const w = b.x1 - b.x0, d = b.z1 - b.z0, cx = (b.x0 + b.x1) / 2, cz = (b.z0 + b.z1) / 2;
    const room = roomOf(cx, cz); if (!room) continue;
    const type = roomType(room.name), Lg = Math.max(w, d), Sh = Math.min(w, d), alongX = w >= d;
    const curves = (b.paths || []).filter(p => p.curve).length;
    const rings = f.furniture.filter(p => { if (!p.curve || !p.closed) return false; const [x, z] = p.pts[0]; return x > b.x0 && x < b.x1 && z > b.z0 && z < b.z1; }).length;      // blok içindeki kapalı yuvarlaklar (ocak gözü, evye)
    const walls = { n: sideWall(b, 'n'), s: sideWall(b, 's'), e: sideWall(b, 'e'), w: sideWall(b, 'w') };
    const wx = cx + sx, wz = cz + sz;
    const near = re => texts.some(t => re.test(t.s) && Math.hypot(t.p[0] - cx, t.p[1] - cz) < 0.9);
    const longSides = alongX ? ['n', 's'] : ['w', 'e'], shortSides = alongX ? ['w', 'e'] : ['n', 's'];
    const best = sides => (walls[sides[0]] >= walls[sides[1]] ? sides[0] : sides[1]);
    const maxWall = sides => Math.max(...sides.map(s => walls[s]));
    let kind = null;
    // uzun banyo tezgahının içine çizilmiş lavabo ayrı blok çıkar: tezgah kendi lavabosuyla gelir
    if (type === 'bath' && all.some(o => o !== b && Math.max(o.x1 - o.x0, o.z1 - o.z0) > 1.9 && cx > o.x0 && cx < o.x1 && cz > o.z0 && cz < o.z1)) continue;

    if (type === 'bath') {
      if (near(/[çc]ama[şs][ıi]r/iu) && Sh > 0.5 && Lg < 0.75) kind = 'washer';
      else if (Lg > 1.9 && Sh <= 0.85) kind = 'bathCounter';
      else if (Sh >= 0.62 && Sh <= 0.95 && Lg >= 1.3) kind = 'tub';
      else if (Sh >= 0.68 && Lg <= 1.25) kind = 'shower';
      else if (Lg <= 0.9 && Sh >= 0.28) {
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
    const o = grp(furn, wx, y0, wz, rot);
    let tw = 0, td = 0;
    const local = (a, b2) => (face === 'n' || face === 's') ? [a, b2] : [b2, a];   // (uzun, kısa) → yerel genişlik/derinlik
    const [LL, DD] = local(w, d);
    switch (kind) {
      case 'bed': bed(o, LL, DD); break;
      case 'wardrobe': wardrobe(o, LL, DD); break;
      case 'sofa': sofa(o, LL, DD, type === 'living' && Lg >= 1.1 ? null : { kumas: 'kumas_koyu' }); break;
      case 'armchair': put(o, 'dis_koltuk'); break;
      case 'tv': tvUnit(o, LL, DD); break;
      case 'coffee': coffee(o, LL * 0.85, DD * 0.85); break;
      case 'counter': counter(o, LL, DD); break;
      case 'plant': plant(o, Math.max(0.8, Lg / 0.5)); break;
      case 'toilet': put(o, 'klozet', { z: -DD / 2 + 0.31 }); break;
      case 'vanity': vanity(o, Math.min(LL, 0.9), Math.min(DD, 0.55)); break;
      case 'washer': put(o, 'camasir'); break;
      case 'shower': put(o, 'dus', { w: LL, d: DD }); break;
      case 'tub': put(o, 'kuvet', { w: LL, d: DD }); break;
      case 'bathCounter': {          // uzun banyo tezgahı; yazısı varsa bir ucunda çamaşır makinesi
        const wt = texts.find(t => /[çc]ama[şs][ıi]r/iu.test(t.s) && Math.hypot(t.p[0] - cx, t.p[1] - cz) < Lg / 2 + 0.6);
        let vw = LL, vx = 0;
        if (wt) {
          const along = (face === 'n' || face === 's') ? wt.p[0] - cx : wt.p[1] - cz;
          const sgn = (face === 's' || face === 'w') ? 1 : -1;                    // yerel x'in dünya yönü
          const end = Math.sign(along * sgn) || 1;
          put(o, 'camasir', { x: end * (LL / 2 - 0.31), z: -DD / 2 + 0.3 });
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
  const free = clearDoorways(f, colBoxes.splice(firstBox), sx, sz); colBoxes.push(...free);
  group.userData.furniture = placed;
  mergeStatic(furn);
}
