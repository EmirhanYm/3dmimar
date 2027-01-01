// Analiz sonucundan (assemble çıktısı) 3D ev kurar ve yürüme için gereken verileri döndürür.
// Hiçbir koordinat elle girilmez: her şey katların ızgara verisinden üretilir.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RES, maskRects } from './analyze.js';
import { MAT, FLOOR, TILE, CLAD, roofTile } from './materials.js';
import { buildRoof } from './roof.js';
import { furnishFloor } from './furniture.js';
import { put, mergeStatic } from './parts.js';
import { buildStair, buildVoidRail } from './stairs.js';

export const EXTERIOR = /teras|balkon|bah[çc]e|veranda|avlu/iu;
const paints = new Map();                              // boya rengi → duvar malzemesi
const paintMat = hex => {
  if (!hex) return MAT.wall;
  if (!paints.has(hex)) { const m = MAT.wall.clone(); m.userData = {}; m.color.set(hex); m.name = 'boya ' + hex; paints.set(hex, m); }
  return paints.get(hex);
};

/** Çimenin iri açıklı koyulu lekeleri: doku tekrarı uzaktan dama gibi görünmesin. */
function patchy(g) {
  const p = g.attributes.position, c = new Float32Array(p.count * 3), h = (x, y) => { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); };
  const noise = (x, y) => { const i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j, a = u * u * (3 - 2 * u), b = v * v * (3 - 2 * v); return (h(i, j) * (1 - a) + h(i + 1, j) * a) * (1 - b) + (h(i, j + 1) * (1 - a) + h(i + 1, j + 1) * a) * b; };
  for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), n = 0.55 * noise(x / 23, y / 23) + 0.3 * noise(x / 9 + 7, y / 9) + 0.15 * noise(x / 3.5, y / 3.5 + 3), k = 0.62 + 0.62 * n; c[i * 3] = k * (1.12 - 0.3 * n); c[i * 3 + 1] = k; c[i * 3 + 2] = k * 0.96; }
  g.setAttribute('color', new THREE.BufferAttribute(c, 3)); return g;
}
const DRAPED = /salon|oturma|ya[şs]am|yatak|[çc]ocuk|misafir|living|bed/iu;
/** Oturma ve yatak odasında dış pencerenin iki yanına fon perdesi asar; duvarı olmayan ya da önünde eşya duran yana asmaz. */
function curtains({ ax, a, b, face, dir, rot }, L, bar, group, colBoxes, H) {
  const { f, y0 } = L, W = 0.42, at = (u, n) => (ax ? { x: u, z: n } : { x: n, z: u }), cell = (u, n) => { const q = at(u, n); return L.cellAt(q.x, q.z); };
  const r = f.roomId[cell((a + b) / 2, face + dir * 0.3)]; if (b - a < 0.8 || !(r >= 0) || !DRAPED.test(f.rooms[r].name)) return;
  const ends = [];
  for (const s of [-1, 1]) {
    const m = s < 0 ? a - W / 2 + 0.05 : b + W / 2 - 0.05; let ok = true;
    for (let t = 0; t <= 1; t += 0.1) { const u = s < 0 ? a - 0.03 - t * (W - 0.1) : b + 0.03 + t * (W - 0.1); if (!f.wall[cell(u, face - dir * 0.04)] || f.roomId[cell(u, face + dir * 0.13)] !== r) ok = false; }
    const p = at(m, face + dir * 0.08), hx = (ax ? W : 0.14) / 2, hz = (ax ? 0.14 : W) / 2;
    if (!ok || colBoxes.some(c => c.y1 < y0 + 2 && c.y2 > y0 + 0.1 && c.x1 < p.x + hx && c.x2 > p.x - hx && c.z1 < p.z + hz && c.z2 > p.z - hz && !(ax ? c.z1 < face && c.z2 > face : c.x1 < face && c.x2 > face))) continue;
    put(group, 'perde', { ...p, y: y0 + 0.02, rot, h: H - 0.17 }); ends.push(m - W / 2, m + W / 2);
  }
  if (!ends.length) return;
  const u1 = Math.min(a, ...ends) - 0.05, u2 = Math.max(b, ...ends) + 0.05, n1 = face + dir * 0.07, n2 = face + dir * 0.09, p = at(u1, Math.min(n1, n2)), q = at(u2, Math.max(n1, n2));
  bar(p.x, y0 + H - 0.155, p.z, q.x, y0 + H - 0.135, q.z);                // korniş
}

/** light: telefon için hafif ağaçlar */
export function buildHouse(model, { light = false } = {}) {
  const { floors, floorHeight: FH, clearHeight: H } = model;
  const paint = model.paint || {}, outside = { cephe: 'boya', cati: 'duz', ...model.outside };
  const faceMat = li => (outside.cephe === 'boya' || (outside.cephe === 'tas-zemin' && li > 0) ? paintMat(paint.facade) : CLAD[outside.cephe.split('-')[0]]());
  const root = new THREE.Group();
  const levels = floors.map(() => new THREE.Group());
  const slabs = floors.map(() => new THREE.Group());   // i. katın tavanı / bir üst katın döşemesi
  const roof = new THREE.Group(), out = new THREE.Group(), lamps = new THREE.Group();
  levels.forEach(g => root.add(g)); slabs.forEach(g => root.add(g)); root.add(roof, out, lamps);
  const colBoxes = [], floorMeshes = [], wallMeshes = [];
  const portals = [], lampSpots = [];                  // gün ışığının girdiği boşluklar (köşe + iki kenar) ve tavan lambaları

  // ── birleştirilmiş kutu çizimi (malzeme başına tek mesh)
  const makeBatch = () => new Map();
  const size = mat => mat.userData.tile || TILE.wall;
  const addBox = (batch, mat, x1, y1, z1, x2, y2, z2) => {
    if (x2 - x1 < 1e-4 || y2 - y1 < 1e-4 || z2 - z1 < 1e-4) return;
    const g = new THREE.BoxGeometry(x2 - x1, y2 - y1, z2 - z1); g.translate((x1 + x2) / 2, (y1 + y2) / 2, (z1 + z2) / 2);
    if (mat.normalMap) {                                // sıva dokusu dünya ölçüsünde: parçalar arasında kesilmez
      const p = g.attributes.position, nr = g.attributes.normal, uv = g.attributes.uv;
      for (let k = 0; k < uv.count; k++) { const side = Math.abs(nr.getX(k)) > 0.5, flat = Math.abs(nr.getY(k)) > 0.5; uv.setXY(k, (side ? p.getZ(k) : p.getX(k)) / size(mat), (flat ? p.getZ(k) : p.getY(k)) / size(mat)); }
    }
    if (!batch.has(mat)) batch.set(mat, []); batch.get(mat).push(g);
  };
  // Boyalı duvar kutusu: her yüz, hemen önündeki odanın (dışarıda cephenin) rengine göre parçalara ayrılır.
  const quad = (batch, mat, p, n) => {                  // p: dört köşe, n'ye dışarıdan bakınca saat yönünün tersine
    const g = new THREE.BufferGeometry(), side = Math.abs(n[0]) > 0.5, flat = Math.abs(n[1]) > 0.5;
    g.setAttribute('position', new THREE.Float32BufferAttribute(p.flat(), 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute([...n, ...n, ...n, ...n], 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(p.flatMap(v => [(side ? v[2] : v[0]) / size(mat), (flat ? v[2] : v[1]) / size(mat)]), 2));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    if (!batch.has(mat)) batch.set(mat, []); batch.get(mat).push(g);
  };
  const FACE = 'cephe';                                 // dışarıya bakan yüz: malzemesi kata göre faceMat'tan gelir
  const painted = !!(outside.cephe !== 'boya' || paint.walls || paint.facade || floors.some(f => f.rooms.some(r => r.paint)));
  const colorAt = (L, x, z, nx, nz) => {                // yüzün önündeki ilk belli hücre: oda, teras ya da dışarısı
    for (let k = 0; k < 8; k++) {
      const c = L.cellAt(x + nx * RES * (k + 0.5), z + nz * RES * (k + 0.5));
      if (c < 0 || L.f.outside[c]) return FACE;
      if (L.f.wall[c]) break;
      const r = L.f.roomId[c]; if (r >= 0) return L.exteriorRoom[r] ? FACE : L.f.rooms[r].paint || paint.walls;
    }
    return paint.walls;
  };
  const addWall = (batch, L, x1, y1, z1, x2, y2, z2, base = null) => {   // base: rengi yalnızca dış yüzde değişen parçalar (döşeme kenarı)
    const plain = base || MAT.wall;
    if (!painted) return addBox(batch, plain, x1, y1, z1, x2, y2, z2);
    if (x2 - x1 < 1e-4 || y2 - y1 < 1e-4 || z2 - z1 < 1e-4) return;
    quad(batch, plain, [[x1, y2, z1], [x1, y2, z2], [x2, y2, z2], [x2, y2, z1]], [0, 1, 0]);
    quad(batch, plain, [[x1, y1, z2], [x1, y1, z1], [x2, y1, z1], [x2, y1, z2]], [0, -1, 0]);
    for (const [nx, nz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const [a, b] = nx ? [z1, z2] : [x1, x2], at = nx > 0 ? x2 : nx < 0 ? x1 : nz > 0 ? z2 : z1, n = Math.max(1, Math.round((b - a) / RES));
      const col = k => { const u = a + (k + 0.5) * (b - a) / n, c = nx ? colorAt(L, at, u, nx, nz) : colorAt(L, u, at, nx, nz); return base ? (c === FACE ? c : null) : c; };
      for (let k = 0; k < n;) {
        const c = col(k); let e = k + 1; while (e < n && col(e) === c) e++;
        const u = a + k * (b - a) / n, v = a + e * (b - a) / n, m = c === FACE ? faceMat(L.li) : c ? paintMat(c) : plain;
        if (nx > 0) quad(batch, m, [[at, y1, v], [at, y1, u], [at, y2, u], [at, y2, v]], [1, 0, 0]);
        else if (nx < 0) quad(batch, m, [[at, y1, u], [at, y1, v], [at, y2, v], [at, y2, u]], [-1, 0, 0]);
        else if (nz > 0) quad(batch, m, [[u, y1, at], [v, y1, at], [v, y2, at], [u, y2, at]], [0, 0, 1]);
        else quad(batch, m, [[v, y1, at], [u, y1, at], [u, y2, at], [v, y2, at]], [0, 0, -1]);
        k = e;
      }
    }
  };
  const flush = (batch, group, { cast = true, receive = true, list = null } = {}) => {
    for (const [mat, geos] of batch) {
      for (let i = 0; i < geos.length; i += 4000) {
        const geo = mergeGeometries(geos.slice(i, i + 4000), false);
        const m = new THREE.Mesh(geo, mat); m.castShadow = cast && !mat.transparent; m.receiveShadow = receive; group.add(m);
        if (list) list.push(m);
      }
      geos.forEach(g => g.dispose());
    }
    batch.clear();
  };

  const info = floors.map((f, li) => {
    const X0 = f.ox + f.shift[0], Z0 = f.oz + f.shift[1], W = f.W, Hh = f.H, y0 = li * FH;
    const exteriorRoom = f.rooms.map(r => EXTERIOR.test(r.name));
    const isExt = i => f.roomId[i] >= 0 && exteriorRoom[f.roomId[i]];
    const hole = new Uint8Array(W * Hh);
    const isStair = i => hole[i] === 1;            // merdivenin ya da merdiven boşluğunun kapladığı yer: burada döşeme yok
    const isFloor = i => !f.outside[i] && !f.wall[i] && !isStair(i) && (f.opening[i] !== 2 || isWalkWin(f, i));
    const interior = i => !f.outside[i] && !f.wall[i] && !isExt(i);
    const cx = x => (x - X0) / RES, cz = z => (z - Z0) / RES;
    const cellAt = (x, z) => { const i = Math.floor(cx(x)), j = Math.floor(cz(z)); return (i < 0 || j < 0 || i >= W || j >= Hh) ? -1 : j * W + i; };
    const wx = c => X0 + c * RES, wz = c => Z0 + c * RES;
    return { f, li, X0, Z0, W, Hh, y0, top: li === floors.length - 1, hole, exteriorRoom, isExt, isStair, isFloor, interior, cellAt, wx, wz };
  });
  // Bir kattaki merdiven çizimi, üstünde kat varsa oraya çıkan basamaklardır. En üst katta ise alttan gelen merdivenin
  // yukarıdan görünüşüdür: basamak kurulmaz, yalnızca boşluk bırakılır.
  for (const L of info) {
    const { f, li, W, Hh, hole } = L, dn = info[li - 1], up = dn?.f.stair ? dn : null;
    L.climbs = !!f.stair && (!L.top || li === 0);
    for (let i = 0; i < W * Hh; i++) {
      const k = f.stairMask[i];
      if (k >= (li === 0 ? 1 : 0) && (L.climbs || !up)) hole[i] = li === 0 && L.top && k * FH / f.stair.n > H ? 0 : 1;
      else if (up && !f.wall[i]) { const c = up.cellAt(L.wx(i % W + 0.5), L.wz(((i / W) | 0) + 0.5)); if (c >= 0 && up.f.stairMask[c] >= 0) hole[i] = 1; }
    }
  }
  for (const L of info) if (L.li > 0) {
    const { W, Hh, hole } = L, seen = new Uint8Array(W * Hh), max = 0.3 / (RES * RES);
    for (let s = 0; s < W * Hh; s++) {
      if (seen[s] || !L.isFloor(s)) continue;
      const q = [s]; seen[s] = 1; let near = false;
      for (let a = 0; a < q.length; a++) for (const d of [1, -1, W, -W]) { const v = q[a] + d; if (v < 0 || v >= W * Hh) continue; if (hole[v]) near = true; else if (!seen[v] && L.isFloor(v)) { seen[v] = 1; q.push(v); } }
      if (near && q.length < max) for (const i of q) hole[i] = 1;
    }
  }
  function isWalkWin(f, i) {
    for (const o of f.openings) if (o.kind === 'window' && o.sill === 0) {
      const x = i % f.W, y = (i / f.W) | 0;
      if (x >= o.gap.x0 && x <= o.gap.x1 && y >= o.gap.y0 && y <= o.gap.y1) return true;
    }
    return false;
  }

  for (const L of info) {
    const { f, li, W, Hh, y0, wx, wz, isExt, interior } = L;
    const g = levels[li], batch = makeBatch(), wallBatch = makeBatch(), fixtures = new THREE.Group(), windows = [];   // kapı ve pencereler
    const top = li === floors.length - 1;

    // ── duvar hücrelerini sınıfla: iç mekâna değen tam duvar, yalnızca teras/dış alana değen korkuluk
    const full = new Uint8Array(W * Hh), para = new Uint8Array(W * Hh);
    const reach = Math.round(0.5 / RES);
    for (let j = 0; j < Hh; j++) for (let i = 0; i < W; i++) {
      const c = j * W + i; if (!f.wall[c]) continue;
      let inner = false;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        for (let s = 1; s <= reach; s++) {
          const x = i + dx * s, y = j + dy * s; if (x < 0 || y < 0 || x >= W || y >= Hh) break;
          const k = y * W + x; if (f.wall[k]) continue;
          if (interior(k)) inner = true;
          break;
        }
        if (inner) break;
      }
      if (inner) full[c] = 1; else para[c] = 1;
    }
    // dış köşelerde kalan birkaç hücrelik "korkuluk" kırıntıları duvarda çentik bırakır: tam duvara katılır
    {
      const seen = new Uint8Array(W * Hh), minCells = Math.round(0.04 / (RES * RES));
      for (let s = 0; s < W * Hh; s++) {
        if (!para[s] || seen[s]) continue;
        const comp = [s], q = [s]; seen[s] = 1;
        while (q.length) {
          const c = q.pop(), x = c % W;
          for (const d of [1, -1, W, -W]) {
            const v = c + d; if (v < 0 || v >= W * Hh || (d === 1 && x === W - 1) || (d === -1 && x === 0)) continue;
            if (para[v] && !seen[v]) { seen[v] = 1; q.push(v); comp.push(v); }
          }
        }
        if (comp.length < minCells) for (const c of comp) { para[c] = 0; full[c] = 1; }
      }
    }
    L.full = full; L.para = para;
    for (const r of maskRects(W, Hh, i => full[i])) {
      const x1 = wx(r.x0), x2 = wx(r.x1 + 1), z1 = wz(r.y0), z2 = wz(r.y1 + 1);
      addWall(wallBatch, L, x1, y0, z1, x2, y0 + H, z2);
      // süpürgelik yalnızca içeride: dışarıya ya da terasa bakan yüzde duvarın içinde kalır
      const open = (x, z, nx, nz) => { const c = L.cellAt(x + nx * RES / 2, z + nz * RES / 2); return c < 0 || !!f.outside[c] || isExt(c); };
      const lip = (nx, nz) => { for (const t of [0.1, 0.3, 0.5, 0.7, 0.9]) if (!open(nx ? (nx > 0 ? x2 : x1) : x1 + (x2 - x1) * t, nz ? (nz > 0 ? z2 : z1) : z1 + (z2 - z1) * t, nx, nz)) return 0.012; return -0.002; };
      addBox(batch, MAT.skirt, x1 - lip(-1, 0), y0, z1 - lip(0, -1), x2 + lip(1, 0), y0 + 0.08, z2 + lip(0, 1));
      colBoxes.push({ x1, x2, z1, z2, y1: y0, y2: y0 + H });
    }
    for (const r of maskRects(W, Hh, i => para[i])) {
      const x1 = wx(r.x0), x2 = wx(r.x1 + 1), z1 = wz(r.y0), z2 = wz(r.y1 + 1);
      if (li === 0) { addBox(batch, MAT.sill, x1, y0, z1, x2, y0 + 0.06, z2); continue; }   // zeminde bordür
      addWall(batch, L, x1, y0, z1, x2, y0 + 0.12, z2);
      addBox(batch, MAT.glass, x1 + (x2 - x1) * 0.3, y0 + 0.12, z1 + (z2 - z1) * 0.3, x2 - (x2 - x1) * 0.3, y0 + 1.0, z2 - (z2 - z1) * 0.3);
      addBox(batch, MAT.frame, x1, y0 + 1.0, z1, x2, y0 + 1.04, z2);
      colBoxes.push({ x1, x2, z1, z2, y1: y0, y2: y0 + 1.04 });
    }

    // ── boşluklar
    for (const o of f.openings) {
      const x1 = o.x0 + f.shift[0], x2 = o.x1 + f.shift[0], z1 = o.z0 + f.shift[1], z2 = o.z1 + f.shift[1];
      const ax = o.axis === 'x';
      const U = (u1, u2, n1, n2, ya, yb, mat, b = batch) => ax ? addBox(b, mat, Math.min(u1, u2), y0 + ya, Math.min(n1, n2), Math.max(u1, u2), y0 + yb, Math.max(n1, n2))
                                                              : addBox(b, mat, Math.min(n1, n2), y0 + ya, Math.min(u1, u2), Math.max(n1, n2), y0 + yb, Math.max(u1, u2));
      const wall = (ya, yb) => addWall(wallBatch, L, x1, y0 + ya, z1, x2, y0 + yb, z2);
      const a = ax ? x1 : z1, b = ax ? x2 : z2, n1 = ax ? z1 : x1, n2 = ax ? z2 : x2, c = (n1 + n2) / 2, t = n2 - n1;
      const col = (u1, u2, m1, m2, yb) => colBoxes.push(ax ? { x1: Math.min(u1, u2), x2: Math.max(u1, u2), z1: Math.min(m1, m2), z2: Math.max(m1, m2), y1: y0, y2: y0 + yb }
                                                         : { x1: Math.min(m1, m2), x2: Math.max(m1, m2), z1: Math.min(u1, u2), z2: Math.max(u1, u2), y1: y0, y2: y0 + yb });
      // boşluğun ortası (duvar boyunca m, duvara dik n) ve doğramanın iç mekâna bakan yönü
      const P = (n, m = (a + b) / 2) => (ax ? { x: m, z: n } : { x: n, z: m });
      const isOut = n => { const q = P(n), i = L.cellAt(q.x, q.z); return i < 0 || !!f.outside[i] || isExt(i); };
      const inward = (ax ? 0 : Math.PI / 2) + (isOut(n2 + 0.15) ? Math.PI : 0);
      const head = o.kind === 'pass' ? H : o.kind === 'door' ? o.height : o.sill + o.height;
      if (isOut(n1 - 0.15) !== isOut(n2 + 0.15)) {
        const y = o.kind === 'window' ? o.sill : 0;
        if (o.kind === 'window') windows.push({ ax, a, b, face: isOut(n2 + 0.15) ? n1 : n2, dir: isOut(n2 + 0.15) ? -1 : 1, rot: inward });
        portals.push({ l: li, p: ax ? [a, y0 + y, c] : [c, y0 + y, a], u: ax ? [b - a, 0, 0] : [0, 0, b - a], v: [0, head - y, 0] });
      }
      if (o.kind === 'pass') continue;
      if (head < H - 0.01) wall(head, H);
      if (o.kind === 'window' && o.sill > 0) {
        wall(0, o.sill); col(a, b, n1, n2, o.sill);
        put(fixtures, b - a > 1.1 ? 'pencere' : 'pencere_tek', { ...P(c), y: y0 + o.sill, rot: inward, w: b - a, h: o.height });
        U(a - 0.04, b + 0.04, n1 - 0.05, n2 + 0.05, o.sill - 0.03, o.sill, MAT.sill);       // denizlik
        col(a, b, c - 0.02, c + 0.02, head);
      } else if (o.kind === 'window') {          // sürgülü balkon kapısı
        put(fixtures, 'surgulu', { ...P(c), y: y0, rot: inward, w: b - a, h: head });
      } else {                                   // kapı: pervaz + 90° açık kanat
        U(a - 0.05, a, n1 - 0.015, n2 + 0.015, 0, head + 0.05, MAT.skirt); U(b, b + 0.05, n1 - 0.015, n2 + 0.015, 0, head + 0.05, MAT.skirt);
        U(a - 0.05, b + 0.05, n1 - 0.015, n2 + 0.015, head, head + 0.05, MAT.skirt);
        const hingeU = o.hinge != null ? o.hinge + (ax ? f.shift[0] : f.shift[1]) : a;
        const atA = Math.abs(hingeU - a) <= Math.abs(hingeU - b);
        const lw = b - a - 0.02, hu = atA ? a + 0.01 : b - 0.01, du = atA ? 0.04 : -0.04;
        // açık kanat başka bir boşluğun önünü (0.8 m) kapatıyorsa öbür yöne açılır
        const blocksOther = s => {
          const q0 = c + s * (t / 2 + 0.005), q1 = q0 + s * lw;
          const r = ax ? { x1: Math.min(hu, hu + du), x2: Math.max(hu, hu + du), z1: Math.min(q0, q1), z2: Math.max(q0, q1) }
                       : { x1: Math.min(q0, q1), x2: Math.max(q0, q1), z1: Math.min(hu, hu + du), z2: Math.max(hu, hu + du) };
          return f.openings.some(p => {
            if (p === o || (p.kind === 'window' && p.sill > 0)) return false;
            const px = p.axis === 'x' ? 0 : 0.8, pz = p.axis === 'x' ? 0.8 : 0;
            const X1 = p.x0 + f.shift[0] - px, X2 = p.x1 + f.shift[0] + px, Z1 = p.z0 + f.shift[1] - pz, Z2 = p.z1 + f.shift[1] + pz;
            return r.x1 < X2 && r.x2 > X1 && r.z1 < Z2 && r.z2 > Z1;
          });
        };
        let sw = o.swing || 1, leafCol = true;
        if (blocksOther(sw)) { if (!blocksOther(-sw)) sw = -sw; else leafCol = false; }
        const m0 = c + sw * (t / 2 + 0.005), m1 = m0 + sw * lw;
        put(fixtures, 'kapi', { ...P((m0 + m1) / 2, hu + du / 2), y: y0 + 0.01, rot: ax ? -sw * Math.PI / 2 : sw > 0 ? 0 : Math.PI, w: lw, h: head - 0.02 });
        if (leafCol) col(hu, hu + du, m0, m1, head);
      }
    }
    flush(wallBatch, g, { list: wallMeshes });

    // ── eşya ve duvar diplerinin yumuşak gölgesi: bir kez hesaplanır, telefonda da ek yük getirmez
    const contact = contactShadow(L);

    // ── döşemeler: oda malzemesine göre, dünya koordinatlı doku
    const kindOf = i => { const r = f.roomId[i]; if (r < 0) return 'ser'; return L.exteriorRoom[r] ? 'ter' : (f.rooms[r].material === 'parke' ? 'par' : 'ser'); };
    for (const kind of ['par', 'ser', 'ter']) {
      const geos = [];
      for (const r of maskRects(W, Hh, i => L.isFloor(i) && kindOf(i) === kind)) {
        const x1 = wx(r.x0), x2 = wx(r.x1 + 1), z1 = wz(r.y0), z2 = wz(r.y1 + 1);
        const geo = new THREE.PlaneGeometry(x2 - x1, z2 - z1); geo.rotateX(-Math.PI / 2); geo.translate((x1 + x2) / 2, 0, (z1 + z2) / 2);
        const p = geo.attributes.position, uv = geo.attributes.uv, sc = TILE[kind];
        for (let k = 0; k < uv.count; k++) uv.setXY(k, p.getX(k) / sc, -p.getZ(k) / sc);
        const uv1 = new Float32Array(uv.count * 2);
        for (let k = 0; k < uv.count; k++) { uv1[k * 2] = (p.getX(k) - L.X0) / (W * RES); uv1[k * 2 + 1] = (p.getZ(k) - L.Z0) / (Hh * RES); }
        geo.setAttribute('uv1', new THREE.BufferAttribute(uv1, 2));
        geos.push(geo);
      }
      if (!geos.length) continue;
      const fm = FLOOR[kind].clone(); fm.aoMap = contact; fm.aoMapIntensity = light ? 1 : 0.6;   // masaüstünde GTAO da çalışır
      const m = new THREE.Mesh(mergeGeometries(geos), fm); m.position.y = y0 + 0.004; m.receiveShadow = true;
      g.add(m); floorMeshes.push(m); geos.forEach(x => x.dispose());
    }

    // ── merdiven: üstünde kat yoksa (yalnızca zemin kat yüklenmişse) tavana kadar
    if (L.climbs) buildStair({ L, FH, group: g, floorMeshes, colBoxes, mats: MAT, maxTop: L.top ? y0 + H : Infinity });

    // ── tavan lambaları (yalnızca turda)
    for (const r of f.rooms) if (r.cells && r.area > 2 && !L.exteriorRoom[r.id]) {
      let sx = 0, sz = 0; for (const i of r.cells) { sx += i % W; sz += (i / W) | 0; }
      const lx = wx(sx / r.cells.length + 0.5), lz = wz(sz / r.cells.length + 0.5);
      put(lamps, 'tavan_lamba', { x: lx, y: y0 + H - 0.07, z: lz });
      lampSpots.push({ x: lx, y: y0 + H - 0.075, z: lz, l: li, room: r.id });
    }

    // ── mobilya (planın tefriş katmanından)
    furnishFloor({ f, L, group: g, colBoxes, y0, H });
    for (const w of windows) curtains(w, L, (...p) => addBox(batch, MAT.frame, ...p), fixtures, colBoxes, H);
    flush(batch, g);
    g.add(mergeStatic(fixtures));
  }
  mergeStatic(lamps);

  // ── katlar arası döşeme, çatı
  for (const L of info) {
    const { f, li, W, Hh, y0, wx, wz } = L;
    const up = info[li + 1];
    const sb = makeBatch();
    if (up) {
      // üst katın kapladığı her yer (merdiven boşluğu hariç) döşeme
      for (const r of maskRects(up.W, up.Hh, i => !up.f.outside[i] && !up.isStair(i))) {
        addWall(sb, up, up.wx(r.x0), y0 + H, up.wz(r.y0), up.wx(r.x1 + 1), up.y0, up.wz(r.y1 + 1), MAT.slab);
      }
      flush(sb, slabs[li]);
      buildVoidRail({ L, up, group: levels[li + 1], colBoxes, mats: MAT });
    }
    // çatı: bu katın iç mekânı olup üst katın örtmediği yerler
    const covered = i => {
      if (!up) return false;
      const x = wx(i % W + 0.5), z = wz(((i / W) | 0) + 0.5), k = up.cellAt(x, z);
      return k >= 0 && !up.f.outside[k];
    };
    const roofCell = new Uint8Array(W * Hh);
    for (let i = 0; i < W * Hh; i++) roofCell[i] = !f.outside[i] && !L.isExt(i) && !L.para[i] && !covered(i) ? 1 : 0;
    const rf = makeBatch(), ry = y0 + H;
    for (const r of maskRects(W, Hh, i => roofCell[i])) addWall(rf, L, wx(r.x0), ry, wz(r.y0), wx(r.x1 + 1), ry + 0.3, wz(r.y1 + 1), MAT.slab);
    if (!up && outside.cati !== 'duz') {
      flush(rf, roof);
      buildRoof({ bounds: f.footprintBB, cell: (x, z) => { const i = L.cellAt(x, z); return i >= 0 && !!roofCell[i]; }, y: ry + 0.3, kind: outside.cati, tile: roofTile(outside.kiremit), face: faceMat(li), group: roof });
      mergeStatic(roof); continue;
    }
    const ring = Math.round(0.15 / RES);
    const edge = new Uint8Array(W * Hh);
    for (let j = 0; j < Hh; j++) for (let i = 0; i < W; i++) {
      const c = j * W + i; if (!roofCell[c]) continue;
      for (let s = 1; s <= ring && !edge[c]; s++) for (const [dx, dy] of [[s, 0], [-s, 0], [0, s], [0, -s]]) {
        const x = i + dx, y = j + dy; if (x < 0 || y < 0 || x >= W || y >= Hh || !roofCell[y * W + x]) { edge[c] = 1; break; }
      }
    }
    for (const r of maskRects(W, Hh, i => edge[i])) addBox(rf, faceMat(li), wx(r.x0), ry + 0.3, wz(r.y0), wx(r.x1 + 1), ry + 0.7, wz(r.y1 + 1));
    for (const r of maskRects(W, Hh, i => roofCell[i] && !edge[i])) addBox(rf, MAT.roofTop, wx(r.x0), ry + 0.3, wz(r.y0), wx(r.x1 + 1), ry + 0.32, wz(r.y1 + 1));
    flush(rf, roof);
  }

  // ── çevre
  const bb = bounds(info, FH, floors.length);
  let grass;
  {
    grass = new THREE.Mesh(patchy(new THREE.PlaneGeometry(260, 260, 120, 120)), MAT.grass.clone()); grass.material.vertexColors = true; grass.rotation.x = -Math.PI / 2; grass.position.set(bb.cx, -0.02, bb.cz);
    grass.receiveShadow = true; out.add(grass); floorMeshes.push(grass);
    const g0 = info[0], ob = makeBatch();
    for (const r of maskRects(g0.W, g0.Hh, i => !g0.f.outside[i])) addBox(ob, MAT.slab, g0.wx(r.x0), -0.2, g0.wz(r.y0), g0.wx(r.x1 + 1), -0.015, g0.wz(r.y1 + 1));
    flush(ob, out, { cast: false });
    const trees = [[-8, -6, 1.4], [-9, 0.6, 1.2], [8, -5, 1.5], [9, 1.1, 1.3], [-3, 9, 1.2], [6, 9, 1.4], [-10, 0.3, 1.1], [3, -8, 1.3]];
    const wood = new THREE.Group(), spots = model.site ? [] : trees.map(([ex, ez, s]) => [ex < 0 ? bb.x0 + ex : bb.x1 + ex - 1, bb.cz + ez * (bb.z1 - bb.z0) / 10, s]);      // gerçek arsada ağaçları bahçe yerleşimi koyar (yard.js)
    spots.forEach(([x, z, s], i) => {
      put(wood, (i % 3 === 1 ? 'agac2' : 'agac1') + (light ? '_hafif' : ''), { x, y: -0.02, z, rot: i * 1.7, w: 3.2 * s, h: 4.1 * s, d: 3.2 * s });
    });
    out.add(mergeStatic(wood));
  }

  // ── yürüme: bir noktadaki olası zemin yükseklikleri
  function floorCandidates(x, z) {
    const c = [];
    for (const L of info) {
      const i = L.cellAt(x, z);
      if (i < 0) { if (L.li === 0) c.push(0); continue; }
      if (L.f.outside[i]) { if (L.li === 0) c.push(0); continue; }
      if (L.isFloor(i)) c.push(L.y0);
      const k = L.f.stairMask[i]; if (k >= 1 && L.rise && k <= L.lastStep) c.push(L.y0 + k * L.rise);
    }
    return c;
  }

  return { root, levels, slabs, roof, out, grass, lamps, lampSpots, portals, colBoxes, floorMeshes, wallMeshes, floorCandidates, info, bounds: bb, ...spotsAndLabels(info, FH) };
}

/** Duvar ve eşya izlerinin bulanıklaştırılmış hâli: zeminde temas gölgesi (R kanalı, 1 = açık). */
function contactShadow({ f, W, Hh }) {
  const occ = new Float32Array(W * Hh);
  for (let i = 0; i < W * Hh; i++) if (f.wall[i]) occ[i] = 0.75;
  const c = document.createElement('canvas'); c.width = W; c.height = Hh;
  const g = c.getContext('2d', { willReadFrequently: true });
  for (const p of f.furniture || []) {
    if (!p.closed && p.pts.length < 4) continue;
    g.beginPath(); p.pts.forEach(([x, z], i) => { const X = (x - f.ox) / RES, Z = (z - f.oz) / RES; i ? g.lineTo(X, Z) : g.moveTo(X, Z); }); g.fill();
  }
  const d = g.getImageData(0, 0, W, Hh).data;
  for (let i = 0; i < W * Hh; i++) if (d[i * 4 + 3] > 40) occ[i] = 1;
  // üç kutu bulanıklığı ≈ gauss (yarıçap ~15 cm)
  const tmp = new Float32Array(W * Hh), r = 4, n = 2 * r + 1;
  const pass = (src, dst, len, rows, step, stride) => {
    for (let y = 0; y < rows; y++) {
      const b = y * stride; let s = 0;
      for (let k = -r; k <= r; k++) s += src[b + Math.min(len - 1, Math.max(0, k)) * step];
      for (let x = 0; x < len; x++) {
        dst[b + x * step] = s / n;
        s += src[b + Math.min(len - 1, x + r + 1) * step] - src[b + Math.max(0, x - r) * step];
      }
    }
  };
  for (let k = 0; k < 3; k++) { pass(occ, tmp, W, Hh, 1, W); pass(tmp, occ, Hh, W, W, 1); }
  const px = new Uint8Array(W * Hh * 4);
  for (let i = 0; i < W * Hh; i++) px[i * 4] = 255 * (1 - 0.8 * Math.min(1, occ[i]));
  const t = new THREE.DataTexture(px, W, Hh); t.magFilter = t.minFilter = THREE.LinearFilter; t.channel = 1; t.needsUpdate = true;
  return t;
}

function bounds(info) {
  let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
  for (const L of info) {
    const b = L.f.footprintBB;
    x0 = Math.min(x0, b.x0); z0 = Math.min(z0, b.z0); x1 = Math.max(x1, b.x1); z1 = Math.max(z1, b.z1);
  }
  return { x0, z0, x1, z1, cx: (x0 + x1) / 2, cz: (z0 + z1) / 2, top: info.length * 3 };
}

// odalara giriş noktaları (kapıdan 0.7 m içeride, odanın ortasına bakarak) ve etiketler
function spotsAndLabels(info) {
  const spots = [], labels = [];
  let entrance = null;
  for (const L of info) {
    const { f, li, W, y0, wx, wz } = L;
    const roomCenter = f.rooms.map(r => {
      if (!r.cells) return null;
      let sx = 0, sz = 0; for (const i of r.cells) { sx += i % W; sz += (i / W) | 0; }
      return [wx(sx / r.cells.length + 0.5), wz(sz / r.cells.length + 0.5)];
    });
    const sideRooms = o => {
      const res = [];
      for (const s of [-1, 1]) {
        const d = 0.45 + (o.axis === 'x' ? (o.z1 - o.z0) : (o.x1 - o.x0)) / 2;
        const x = o.cx + f.shift[0] + (o.axis === 'x' ? 0 : s * d), z = o.cz + f.shift[1] + (o.axis === 'x' ? s * d : 0);
        const i = L.cellAt(x, z);
        res.push({ s, x, z, room: i >= 0 ? f.roomId[i] : -1, out: i < 0 || f.outside[i] });
      }
      return res;
    };
    const entry = new Map();
    for (const o of f.openings) {
      if (o.kind === 'window' && o.sill > 0) continue;
      const sides = sideRooms(o);
      for (const sd of sides) if (sd.room >= 0 && !entry.has(sd.room)) {
        const other = sides.find(q => q !== sd);
        // odanın içine 0.7 m
        const d = 0.7 + (o.axis === 'x' ? (o.z1 - o.z0) : (o.x1 - o.x0)) / 2;
        const px = o.cx + f.shift[0] + (o.axis === 'x' ? 0 : sd.s * d), pz = o.cz + f.shift[1] + (o.axis === 'x' ? sd.s * d : 0);
        entry.set(sd.room, { p: [px, pz], fromExt: other.out });
      }
      if (li === 0 && o.kind === 'door' && sides.some(s => s.out) && sides.some(s => s.room >= 0 && !L.exteriorRoom[s.room])) {
        const inS = sides.find(s => !s.out), d = 0.9 + (o.axis === 'x' ? (o.z1 - o.z0) : (o.x1 - o.x0)) / 2;
        entrance = { n: 'Giriş', l: 0, y: 0, p: [o.cx + f.shift[0] + (o.axis === 'x' ? 0 : inS.s * d), o.cz + f.shift[1] + (o.axis === 'x' ? inS.s * d : 0)],
          t: [o.cx + f.shift[0] + (o.axis === 'x' ? 0 : inS.s * 5), o.cz + f.shift[1] + (o.axis === 'x' ? inS.s * 5 : 0)] };
      }
    }
    const lvlSpots = [];
    f.rooms.forEach((r, ri) => {
      if (!r.cells) return;
      const c = roomCenter[ri];
      labels.push({ n: r.name, a: r.labelArea, small: r.area < 3, l: li, pos: [r.seed[0] + f.shift[0], y0 + 0.3, r.seed[1] + f.shift[1]] });
      if (r.area < 3) return;      // küçük ıslak hacimler için ayrı düğme yok
      const e = entry.get(ri);
      const p = e ? e.p : c;
      lvlSpots.push({ n: r.name, l: li, y: y0, p, t: c, room: ri });
    });
    // aynı adlı odaları numarala
    const cnt = {}; lvlSpots.forEach(s => (cnt[s.n] = (cnt[s.n] || 0) + 1));
    const idx = {}; lvlSpots.forEach(s => { if (cnt[s.n] > 1) s.n += ' ' + (idx[s.n] = (idx[s.n] || 0) + 1); });
    if (lvlSpots.length) spots.push({ sep: li === 0 ? 'ZEMİN KAT' : `${li}. KAT` }, ...lvlSpots);
  }
  if (entrance) {
    const { p, t } = entrance, d = Math.hypot(t[0] - p[0], t[1] - p[1]);
    spots.unshift({ n: 'Evin önü', l: 0, y: 0, p, t, back: [(t[0] - p[0]) / d, (t[1] - p[1]) / d, 11] });
    spots.unshift(entrance);
  }
  return { spots, labels };
}
