// Plan analizi: PDF'ten okunan çizgi ve yazılardan duvar, kapı, pencere, oda ve merdiveni çıkarır.
// Koordinatlar: metre, x sağa, z aşağı (plan görünümü), y yukarı (3D).
// Yöntem: plan RES çözünürlüklü bir ızgaraya çizilir, bulma işlemleri ızgarada yapılır.

import { findStair } from './stairs.js';
import { classifyLayer } from './layers.js';
import { inferLayers } from './layerless.js';

export const RES = 0.025;                 // ızgara hücresi: 2.5 cm
// Duvar maskesi çizgi kalınlığı ve kenar yumuşatma yüzünden her yüzde ≈2 cm taşar.
// 171-8 planlarının 17 odasında (plan alanı − bulunan) / çevre ölçülerek bulundu: 0.015–0.027 m, ortanca 0.023.
const EDGE_FIX = 0.022;
export const DEFAULTS = { floorHeight: 3.0, clearHeight: 2.7, doorHead: 2.1, windowSill: 0.9, windowHeight: 1.5 };

/* ───────── yardımcılar ───────── */
const hyp = Math.hypot;
function bboxOf(pts) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of pts) { if (x < x0) x0 = x; if (y < y0) y0 = y; if (x > x1) x1 = x; if (y > y1) y1 = y; }
  return { x0, y0, x1, y1 };
}
function makeCanvas(w, h) {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h);
  const c = document.createElement('canvas'); c.width = w; c.height = h; return c;
}
// maske içinde BFS; barrier(i) true ise geçilmez. Döner: Int32Array hücre listesi, sınıra değdi mi
function flood(W, H, seeds, barrier, limit = Infinity, within = null) {
  const seen = new Uint8Array(W * H), q = new Int32Array(W * H);
  let qh = 0, qt = 0, border = false;
  for (const s of seeds) if (s >= 0 && !barrier(s) && !seen[s] && (!within || within(s))) { seen[s] = 1; q[qt++] = s; }
  while (qh < qt) {
    const i = q[qh++], x = i % W, y = (i / W) | 0;
    if (x === 0 || y === 0 || x === W - 1 || y === H - 1) border = true;
    if (qt > limit) break;
    const nb = [x > 0 ? i - 1 : -1, x < W - 1 ? i + 1 : -1, y > 0 ? i - W : -1, y < H - 1 ? i + W : -1];
    for (const j of nb) if (j >= 0 && !seen[j] && !barrier(j) && (!within || within(j))) { seen[j] = 1; q[qt++] = j; }
  }
  return { cells: q.subarray(0, qt), border, overflow: qt > limit, seen };
}
// ızgara maskesini dikdörtgenlere böl (3D kutular için)
export function maskRects(W, H, test) {
  const used = new Uint8Array(W * H), out = [];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x; if (used[i] || !test(i)) continue;
    let x1 = x; while (x1 + 1 < W && !used[i + x1 + 1 - x] && test(i + x1 + 1 - x)) x1++;
    let y1 = y;
    grow: while (y1 + 1 < H) { for (let k = x; k <= x1; k++) { const j = (y1 + 1) * W + k; if (used[j] || !test(j)) break grow; } y1++; }
    for (let yy = y; yy <= y1; yy++) for (let k = x; k <= x1; k++) used[yy * W + k] = 1;
    out.push({ x0: x, y0: y, x1, y1 });
  }
  return out;
}

/* ───────── ölçek: ölçü yazısı / ölçü çizgisi boyu ───────── */
function detectScale(page, kindOf) {
  const segsFrom = pred => {
    const out = [];
    for (const p of page.paths) if (pred(p)) for (let i = 1; i < p.pts.length; i++) {
      const [x1, y1] = p.pts[i - 1], [x2, y2] = p.pts[i], L = hyp(x2 - x1, y2 - y1);
      if (L > 2) out.push({ x1, y1, L, ux: (x2 - x1) / L, uy: (y2 - y1) / L });
    }
    return out;
  };
  const tryWith = (texts, segs) => {
    const ratios = [];
    for (const t of texts) {
      const v = parseFloat(t.s.replace(',', '.')); if (!(v > 0)) continue;
      const dx = Math.cos(t.rot), dy = Math.sin(t.rot), w = t.s.length * t.size * 0.55;
      const cx = t.x + dx * w / 2 - dy * t.size * 0.35, cy = t.y + dy * w / 2 + dx * t.size * 0.35;
      let best = null, bd = Infinity;
      for (const g of segs) {
        if (Math.abs(g.ux * dy - g.uy * dx) > 0.03) continue;
        const px = cx - g.x1, py = cy - g.y1, along = px * g.ux + py * g.uy, perp = Math.abs(px * g.uy - py * g.ux);
        if (along < -0.05 * g.L || along > 1.05 * g.L || perp > t.size * 2.2) continue;
        if (perp < bd) { bd = perp; best = g; }
      }
      if (best) ratios.push(v / best.L);
    }
    if (ratios.length < 3) return null;
    ratios.sort((a, b) => a - b);
    let bi = 0, bc = 0;
    for (let i = 0; i < ratios.length; i++) { let j = i; while (j < ratios.length && ratios[j] <= ratios[i] * 1.04) j++; if (j - i > bc) { bc = j - i; bi = i; } }
    const win = ratios.slice(bi, bi + bc);
    return { cmPerPt: win[win.length >> 1], votes: bc, total: ratios.length };
  };
  const num = t => /^\d{1,5}([.,]\d+)?$/.test(t.s);
  return tryWith(page.texts.filter(t => kindOf(t.layer) === 'dim' && num(t)), segsFrom(p => kindOf(p.layer) === 'dim'))
      || tryWith(page.texts.filter(num), segsFrom(p => !p.fill && !p.curve));
}

/* ───────── bir kat planının analizi ───────── */
export function analyzeFloor(page, { fileName = '' } = {}) {
  const warnings = [];
  // duvar katmanı yoksa katmanlar çizimin kendisinden çıkarılır
  let known = null;
  if (!page.mPerUnit && !page.layers.some(l => classifyLayer(l) === 'wall')) ({ page, sc: known } = inferLayers(page, p => detectScale(p, () => 'none')));
  const kinds = {}; for (const l of page.layers) kinds[l] = classifyLayer(l);
  const kindOf = l => (l == null ? 'none' : (kinds[l] ?? classifyLayer(l)));
  const hasLayer = k => Object.values(kinds).includes(k);
  if (!hasLayer('wall')) throw new Error('Duvar katmanı bulunamadı. Katmanlarıyla dışa aktarılmış vektör PDF ya da DWG gerekiyor.');

  // 1) yön: oda yazıları yatay okunacak şekilde döndür
  const rotSrc = page.texts.filter(t => kindOf(t.layer) === 'room').length ? page.texts.filter(t => kindOf(t.layer) === 'room') : page.texts;
  const votes = [0, 0, 0, 0];
  for (const t of rotSrc) votes[((Math.round(t.rot / (Math.PI / 2)) % 4) + 4) % 4]++;
  const q = votes.indexOf(Math.max(...votes)), R = -q * Math.PI / 2, cR = Math.cos(R), sR = Math.sin(R);

  // 2) ölçek
  const sc = known ?? (page.mPerUnit ? { cmPerPt: page.mPerUnit * 100, votes: 0, total: 0 } : detectScale(page, kindOf));     // DWG gerçek ölçüyle çizilir
  if (!sc) throw new Error('Ölçek bulunamadı: planda ölçü yazısı ve ölçü çizgisi eşleşmedi.');
  const mPerPt = sc.cmPerPt / 100;
  const M = ([x, y]) => [(x * cR - y * sR) * mPerPt, -(x * sR + y * cR) * mPerPt];
  const textCenter = t => {
    const dx = Math.cos(t.rot), dy = Math.sin(t.rot), w = t.s.length * t.size * 0.55;
    return M([t.x + dx * w / 2 - dy * t.size * 0.35, t.y + dy * w / 2 + dx * t.size * 0.35]);
  };

  // 3) sınırlar ve ızgara
  const geomPaths = page.paths.filter(p => ['wall', 'door', 'window', 'furniture', 'hatch', 'other', 'none'].includes(kindOf(p.layer)));
  const wallPaths = page.paths.filter(p => kindOf(p.layer) === 'wall');
  let bb = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
  const grow = ([x, z]) => { if (x < bb.x0) bb.x0 = x; if (z < bb.y0) bb.y0 = z; if (x > bb.x1) bb.x1 = x; if (z > bb.y1) bb.y1 = z; };
  for (const p of wallPaths) p.pts.forEach(pt => grow(M(pt)));
  const wallBB = { ...bb };
  for (const p of geomPaths) if (kindOf(p.layer) !== 'other' && kindOf(p.layer) !== 'none') p.pts.forEach(pt => { const m = M(pt); if (m[0] > wallBB.x0 - 8 && m[0] < wallBB.x1 + 8 && m[1] > wallBB.y0 - 8 && m[1] < wallBB.y1 + 8) grow(m); });
  for (const t of page.texts) if (kindOf(t.layer) === 'room') grow(textCenter(t));
  const ox = bb.x0 - 1.0, oz = bb.y0 - 1.0;
  const W = Math.ceil((bb.x1 - bb.x0 + 2) / RES), H = Math.ceil((bb.y1 - bb.y0 + 2) / RES);
  if (W * H > 6e6) throw new Error('Plan beklenenden çok büyük çıktı; ölçek yanlış okunmuş olabilir.');
  const toCell = ([x, z]) => [(x - ox) / RES, (z - oz) / RES];
  const cellOf = ([x, z]) => { const cx = Math.floor((x - ox) / RES), cz = Math.floor((z - oz) / RES); return (cx < 0 || cz < 0 || cx >= W || cz >= H) ? -1 : cz * W + cx; };

  // 4) duvar maskesi
  const cv = makeCanvas(W, H), g = cv.getContext('2d', { willReadFrequently: true });
  g.fillStyle = '#000'; g.strokeStyle = '#000'; g.lineWidth = 1.2; g.lineCap = 'round';
  const groups = new Map();
  for (const p of wallPaths) { if (!groups.has(p.group)) groups.set(p.group, []); groups.get(p.group).push(p); }
  const subPath = (path, p) => p.pts.forEach((pt, i) => { const [cx, cz] = toCell(M(pt)); i ? path.lineTo(cx, cz) : path.moveTo(cx, cz); });
  for (const subs of groups.values()) {
    const mPts = subs.flatMap(p => p.pts.map(M)), b = bboxOf(mPts), minSide = Math.min(b.x1 - b.x0, b.y1 - b.y0);
    if (subs[0].fill && (subs.length > 1 || minSide <= 1.0)) {
      const path = new Path2D(); subs.forEach(p => { subPath(path, p); path.closePath(); }); g.fill(path, 'evenodd');
    } else for (const p of subs) {
      const pb = bboxOf(p.pts.map(M));
      if (p.closed && Math.min(pb.x1 - pb.x0, pb.y1 - pb.y0) <= 0.6) { const path = new Path2D(); subPath(path, p); path.closePath(); g.fill(path); }
    }
    for (const p of subs) { const path = new Path2D(); subPath(path, p); g.stroke(path); }
  }
  // paralel çizgi çiftleri arasını doldur (dolgusuz çizilmiş duvarlar)
  const segs = [];
  for (const p of wallPaths) for (let i = 1; i < p.pts.length; i++) {
    const a = M(p.pts[i - 1]), b = M(p.pts[i]), L = hyp(b[0] - a[0], b[1] - a[1]);
    if (L >= 0.15) segs.push({ a, L, ux: (b[0] - a[0]) / L, uz: (b[1] - a[1]) / L });
  }
  for (let i = 0; i < segs.length; i++) for (let j = i + 1; j < segs.length; j++) {
    const s = segs[i], t = segs[j];
    if (Math.abs(s.ux * t.uz - s.uz * t.ux) > 0.035) continue;
    const dx = t.a[0] - s.a[0], dz = t.a[1] - s.a[1], perp = Math.abs(dx * s.uz - dz * s.ux);
    if (perp < 0.04 || perp > 0.42) continue;
    const dot = s.ux * t.ux + s.uz * t.uz;
    const t0 = dx * s.ux + dz * s.uz, t1 = t0 + dot * t.L;
    const lo = Math.max(0, Math.min(t0, t1)), hi = Math.min(s.L, Math.max(t0, t1));
    if (hi - lo < 0.08) continue;
    const nx = -s.uz, nz = s.ux, side = Math.sign(dx * nx + dz * nz);
    const P = (u, off) => toCell([s.a[0] + s.ux * u + nx * off * side, s.a[1] + s.uz * u + nz * off * side]);
    const path = new Path2D(); const c1 = P(lo, 0), c2 = P(hi, 0), c3 = P(hi, perp), c4 = P(lo, perp);
    path.moveTo(...c1); path.lineTo(...c2); path.lineTo(...c3); path.lineTo(...c4); path.closePath(); g.fill(path);
  }
  // eğik duvardaki doğrama: boşluk bulma yatay/dikey duvarlarda çalışır, bu yüzden eğik pencere duvar sayılıp kapatılır (oda dışarı sızmasın)
  if (page.mPerUnit) {
    const ob = [];
    for (const p of page.paths) if (['window', 'door'].includes(kindOf(p.layer)) && !p.curve) for (let i = 1; i < p.pts.length; i++) {
      const a = M(p.pts[i - 1]), b = M(p.pts[i]), L = hyp(b[0] - a[0], b[1] - a[1]), ux = (b[0] - a[0]) / L, uz = (b[1] - a[1]) / L;
      if (L >= 0.3 && Math.min(Math.abs(ux), Math.abs(uz)) > 0.12) ob.push({ a, b, L, ux, uz });
    }
    for (const s of ob) for (const t of ob) {
      if (s === t || Math.abs(s.ux * t.uz - s.uz * t.ux) > 0.03) continue;
      const dx = t.a[0] - s.a[0], dz = t.a[1] - s.a[1], perp = Math.abs(dx * s.uz - dz * s.ux), al = dx * s.ux + dz * s.uz;
      if (perp < 0.04 || perp > 0.45 || Math.abs(al) > s.L * 1.2) continue;
      const same = s.ux * t.ux + s.uz * t.uz > 0, q = [s.a, s.b, same ? t.b : t.a, same ? t.a : t.b], path = new Path2D(); q.forEach((p, i) => { const c = toCell(p); i ? path.lineTo(...c) : path.moveTo(...c); }); path.closePath(); g.fill(path);
    }
  }
  const img = g.getImageData(0, 0, W, H).data;
  let wall = new Uint8Array(W * H);
  for (let i = 0; i < W * H; i++) wall[i] = img[i * 4 + 3] > 90 ? 1 : 0;
  wall = morphClose(wall, W, H);
  removeStrayWalls(wall, W, H);

  // 5) kapı ve pencere boşlukları
  const opening = new Uint8Array(W * H);     // 1 kapı, 2 pencere
  const openings = findOpenings({ page, hasDoorLayer: hasLayer('door'), kindOf, M, wall, W, H, ox, oz, opening, warnings });

  // etiketler (K2 90/210, P9 + 200 150)
  const tagTexts = page.texts.filter(t => kindOf(t.layer) === 'tag' || /^[KP]\d*\s*\d*\s*\/?/.test(t.s) && /^[KP]\d/i.test(t.s));
  const tagNums = page.texts.filter(t => kindOf(t.layer) === 'tag' && /^\d{2,3}$/.test(t.s)).map(t => ({ v: +t.s, p: textCenter(t) }));
  // etiket ↔ boşluk eşleşmesi: tüm çiftler mesafeye göre sıralanıp en yakından başlayarak atanır
  const tagList = [];
  for (const t of tagTexts) {
    const m = t.s.match(/^([KP])\s*(\d*)\s*(?:(\d{2,3})\s*\/\s*(\d{2,3}))?/i); if (!m) continue;
    const kind = m[1].toUpperCase() === 'K' ? 'door' : 'window', p = textCenter(t);
    const nums = m[3] ? [+m[3], +m[4]] : tagNums.filter(n => hyp(n.p[0] - p[0], n.p[1] - p[1]) < 0.7).map(n => n.v);
    tagList.push({ m, kind, p, nums });
  }
  const pairs = [];
  tagList.forEach((t, ti) => openings.forEach((o, oi) => {
    if (o.kind !== t.kind && !(t.kind === 'door' && o.kind === 'pass')) return;
    const d = hyp(o.cx - t.p[0], o.cz - t.p[1]); if (d < 2.0) pairs.push({ d, ti, oi });
  }));
  pairs.sort((a, b) => a.d - b.d);
  const usedT = new Set();
  for (const { ti, oi } of pairs) {
    const best = openings[oi]; if (usedT.has(ti) || best.tag) continue;
    usedT.add(ti);
    const { m, kind, nums } = tagList[ti];
    if (best.kind === 'pass') best.kind = 'door';      // kanadı çizilmemiş ama etiketli kapı
    best.tag = m[1].toUpperCase() + (m[2] || '');
    if (nums.length >= 2) {
      const wcm = best.width * 100;
      if (kind === 'door') best.height = nums[1] / 100;
      else best.height = (Math.abs(nums[0] - wcm) > Math.abs(nums[1] - wcm) ? nums[0] : nums[1]) / 100;
      best.labelSize = nums.join('/');
    }
  }
  // planda kapılar etiketliyse, etiketsiz kalan "kapı" komşu kapının kanadını yanlış almıştır: kapısız geçiş say
  const doorTags = tagList.filter(t => t.kind === 'door').length, doors = openings.filter(o => o.kind === 'door');
  if (doorTags >= 3 && doors.filter(o => o.tag).length >= doorTags * 0.8)
    for (const o of doors) if (!o.tag) { o.kind = 'pass'; delete o.hinge; delete o.swing; for (let y = o.gap.y0; y <= o.gap.y1; y++) for (let x = o.gap.x0; x <= o.gap.x1; x++) opening[y * W + x] = 3; }
  for (const o of openings) {
    if (o.kind === 'pass') { o.sill = 0; o.height = null; continue; }
    if (o.kind === 'door') { o.height = Math.min(o.height ?? DEFAULTS.doorHead, DEFAULTS.clearHeight - 0.1); o.sill = 0; }
    else {
      o.height = o.height ?? DEFAULTS.windowHeight;
      if (o.height >= 1.95) { o.sill = 0; o.walkable = true; o.height = Math.min(o.height, DEFAULTS.clearHeight - 0.1); }   // balkon/teras kapısı
      else { o.sill = Math.min(DEFAULTS.windowSill, DEFAULTS.clearHeight - 0.1 - o.height); }
    }
  }

  // 6) merdiven: 1..n basamak numaraları
  const stairNums = page.texts.filter(t => /^\d{1,2}$/.test(t.s) && !['dim', 'tag', 'frame', 'room', 'material'].includes(kindOf(t.layer))).map(t => ({ v: +t.s, p: textCenter(t) }));
  const segsOf = kinds => page.paths.filter(p => !p.fill && kinds.includes(kindOf(p.layer))).flatMap(p => p.pts.slice(1).map((q, i) => {
    const a = M(p.pts[i]), b = M(q), L = hyp(b[0] - a[0], b[1] - a[1]); return { a, b, L, ux: (b[0] - a[0]) / (L || 1), uz: (b[1] - a[1]) / (L || 1) };
  }));
  // merdivenin üstünden geçen "geçiş" bandı kapı boşluğu değildir (karşılıklı iki duvar ucunun arası): kaldırılır
  if (page.mPerUnit || page.layerless) {
    const treads = segsOf(['stair']).filter(s => s.L > 0.5);
    for (let k = openings.length - 1; k >= 0; k--) {
      const o = openings[k]; if (o.kind !== 'pass') continue;
      const inside = s => { for (let t = 0.1; t <= 0.9; t += 0.1) { const x = s.a[0] + (s.b[0] - s.a[0]) * t, z = s.a[1] + (s.b[1] - s.a[1]) * t; if (x > o.x0 && x < o.x1 && z > o.z0 && z < o.z1) return true; } return false; };
      if (treads.filter(inside).length < 2) continue;
      for (let y = o.gap.y0; y <= o.gap.y1; y++) for (let x = o.gap.x0; x <= o.gap.x1; x++) if (opening[y * W + x] === 3) opening[y * W + x] = 0;
      openings.splice(k, 1);
    }
  }
  const stair = findStair({ nums: stairNums, lines: segsOf(['stair', 'other', 'none']), stairLines: segsOf(['stair']), wall, opening, W, H, ox, oz, RES });
  const stairMask = new Int16Array(W * H).fill(-1);
  if (stair) for (const [i, k] of stair.cells) stairMask[i] = k;

  // 7) odalar
  const barrier = i => wall[i] || opening[i] || stairMask[i] >= 0;
  const roomTexts = page.texts.filter(t => kindOf(t.layer) === 'room');
  const areaRe = page.mPerUnit ? /(?:A\s*[:=]?\s*)?(\d+(?:[.,]\d+)?)\s*(?:m\s*(?:²|2)|[кk]\s*[вb])/iu : /(?:A\s*[:=]?\s*)?(\d+[.,]\d+)\s*m(?:²|2)/i;
  const areaTexts = roomTexts.filter(t => areaRe.test(t.s)).map(t => ({ v: parseFloat(t.s.match(areaRe)[1].replace(',', '.')), p: textCenter(t), used: false }));
  const nameTexts = roomTexts.filter(t => !areaRe.test(t.s) && !/^N-?\d+$/i.test(t.s) && !/^\d+$/.test(t.s) && t.s.length > 1);
  const matTexts = page.texts.filter(t => /d[öo][şs]eme\s*:/iu.test(t.s)).map(t => ({ m: t.s.split(':')[1].trim().toLowerCase(), p: textCenter(t) }));
  const roomId = new Int16Array(W * H).fill(-1);
  const rooms = [];
  // engel olarak kullanılabilecek ek çizgiler (açık alanlar için ikinci deneme)
  let softBarrier = null;
  const getSoft = () => {
    if (softBarrier) return softBarrier;
    const c2 = makeCanvas(W, H), g2 = c2.getContext('2d', { willReadFrequently: true }); g2.strokeStyle = '#000'; g2.lineWidth = 1.5;
    for (const p of page.paths) if (['other', 'none', 'window', 'door'].includes(kindOf(p.layer)) && !p.fill) { const path = new Path2D(); subPath(path, p); g2.stroke(path); }
    const d = g2.getImageData(0, 0, W, H).data; softBarrier = new Uint8Array(W * H); for (let i = 0; i < W * H; i++) softBarrier[i] = d[i * 4 + 3] > 60 ? 1 : 0;
    return softBarrier;
  };
  for (const nt of nameTexts) {
    const p = textCenter(nt);
    let area = null, bd = 1.2;
    for (const a of areaTexts) { const d = hyp(a.p[0] - p[0], a.p[1] - p[1]); if (!a.used && d < bd) { bd = d; area = a; } }
    if (area) area.used = true;
    const seedCell = nearestFree(cellOf(p), W, H, barrier, Math.round(0.6 / RES));
    rooms.push({ id: rooms.length, name: nt.s, labelArea: area ? area.v : null, seed: p, seedCell, material: null, area: 0, leaked: false, cells: null });
  }
  // kapısız geçişler (pass) önce engel sayılmaz: odanın etiketsiz uzantıları (merdiven önü, giriş nişi) odaya katılır.
  // Bölge başka bir odanın etiketine ulaşırsa geçişler engel olarak yeniden denenir.
  // Arada duvar olmayan odalar (açık mutfak, yemek ve oturma bölümü): ortak alan, yazılı büyüklükleri gözetilerek en yakın etikete paylaştırılır
  const shareOpenPlan = () => {
    for (const room of rooms) {
      if (room.cells || room.seedCell < 0 || roomId[room.seedCell] >= 0) continue;
      const f = flood(W, H, [room.seedCell], i => hard(i) || roomId[i] >= 0), group = rooms.filter(r => !r.cells && r.seedCell >= 0 && f.seen[r.seedCell]);
      if (f.border || group.length < 2) continue;
      const rate = group.map(r => Math.sqrt(r.labelArea ?? 10)), want = group.map(r => r.labelArea ?? 10), sumW = want.reduce((x, y) => x + y, 0);
      let owner = null, bestErr = Infinity;
      for (let it = 0; it < 14; it++) {                                // yayılma hızı, pay yazılı alana yaklaşana dek ayarlanır
        const own = new Int16Array(W * H).fill(-1), cost = group.map(() => 0), front = group.map(r => [r.seedCell]), got = group.map(() => 1);
        group.forEach((r, k) => (own[r.seedCell] = k));
        for (;;) {
          let k = -1; for (let j = 0; j < group.length; j++) if (front[j].length && (k < 0 || cost[j] < cost[k])) k = j;
          if (k < 0) break; cost[k] += 1 / rate[k]; const nx = [];
          for (const i of front[k]) for (const v of [i - 1, i + 1, i - W, i + W]) if (f.seen[v] && own[v] < 0) { own[v] = k; nx.push(v); }
          got[k] += nx.length; front[k] = nx;
        }
        const err = Math.max(...group.map((r, k) => Math.abs(Math.log((got[k] / f.cells.length) / (want[k] / sumW))))); if (err < bestErr) { bestErr = err; owner = own; }
        group.forEach((r, k) => (rate[k] *= ((want[k] / sumW) / (got[k] / f.cells.length)) ** 0.9));
      }
      group.forEach((r, k) => (r.shared = f.cells.filter(i => owner[i] === k)));
    }
  };
  const hard = i => wall[i] || opening[i] === 1 || opening[i] === 2 || stairMask[i] >= 0;
  if (page.mPerUnit) shareOpenPlan();
  for (const room of rooms) {
    const { seedCell } = room, area = room.labelArea != null ? { v: room.labelArea } : null;
    const limit = Math.round(((area ? area.v * 3 + 6 : 120)) / (RES * RES));
    let f = room.shared ? { cells: room.shared } : null;
    if (!f && seedCell >= 0) {
      const f0 = flood(W, H, [seedCell], i => hard(i) || roomId[i] >= 0, limit);
      const others = rooms.some(r => r !== room && r.seedCell >= 0 && f0.seen[r.seedCell]);
      f = (!others && !f0.border && !f0.overflow) ? f0 : flood(W, H, [seedCell], i => barrier(i) || roomId[i] >= 0, limit);
    }
    if (f && (f.border || f.overflow)) {
      const soft = getSoft();
      const f2 = flood(W, H, [seedCell], i => barrier(i) || soft[i] || roomId[i] >= 0, limit);
      if (!f2.border && !f2.overflow && f2.cells.length * RES * RES > 0.5) f = f2; else room.leaked = true;
    }
    if (f && !room.leaked) {
      room.cells = Int32Array.from(f.cells);
      for (const i of f.cells) roomId[i] = room.id;
      // çizgi kalınlığı yüzünden duvar maskesi her yüzde biraz taşar: oda kenarındaki duvar yüzlerini say
      let edges = 0;
      const solidAt = j => wall[j] || opening[j] === 1 || opening[j] === 2;
      for (const i of f.cells) { if (solidAt(i - 1)) edges++; if (solidAt(i + 1)) edges++; if (solidAt(i - W)) edges++; if (solidAt(i + W)) edges++; }
      room.rawArea = f.cells.length * RES * RES;
      room.edgeLen = edges * RES;
      room.area = room.rawArea + room.edgeLen * EDGE_FIX;
    }
    let mt = null, md = 2.5;
    const p = room.seed;
    for (const m of matTexts) { const d = hyp(m.p[0] - p[0], m.p[1] - p[1]); if (d < md) { md = d; mt = m; } }
    room.material = mt ? (/parke|ah[şs]ap|laminat/i.test(mt.m) ? 'parke' : /seramik|granit|mermer|porselen|karo/i.test(mt.m) ? 'seramik' : 'parke')
      : (/banyo|wc|mutfak|hol|antre|teras|balkon|[çc]ama[şs][ıi]r/iu.test(room.name) ? 'seramik' : 'parke');
    room.check = room.leaked ? 'leaked' : room.labelArea == null ? 'nolabel' : (Math.abs(room.area - room.labelArea) / room.labelArea <= 0.08 ? 'ok' : 'mismatch');
  }
  if (!rooms.length) warnings.push('Oda adı yazısı bulunamadı; odalar ayrılamadı.');
  // terasa açılan, parapeti yazılmamış doğrama balkon kapısıdır (öbür pencerelerde "pr" yazılıysa)
  const sills = page.texts.filter(t => /^\s*pr\s*[.:]?\s*\d{2,3}/i.test(t.s)).map(textCenter);
  if (page.mPerUnit && sills.length >= 2) for (const o of openings) {
    if (o.kind !== 'window' || o.width < 0.7 || sills.some(p => hyp(o.cx - p[0], o.cz - p[1]) < 1.8)) continue;
    const d = o.thick / 2 + 0.35, side = [-1, 1].map(s => { const i = cellOf(o.axis === 'x' ? [o.cx, o.cz + s * d] : [o.cx + s * d, o.cz]); return i >= 0 ? rooms[roomId[i]] : null; });
    if (side.some(r => r && /teras|balkon|veranda/iu.test(r.name))) { o.sill = 0; o.height = DEFAULTS.clearHeight - 0.4; o.walkable = true; }
  }
  // kapısı çizilmemiş odalar (etüt planlarında sık görülür): turda içine yalnızca oda düğmesiyle girilebilir
  const walkOpen = new Uint8Array(W * H);
  for (const o of openings) if (o.kind === 'door' || o.kind === 'pass' || (o.kind === 'window' && o.sill === 0))
    for (let y = o.gap.y0; y <= o.gap.y1; y++) for (let x = o.gap.x0; x <= o.gap.x1; x++) walkOpen[y * W + x] = 1;
  for (const r of rooms) {
    if (!r.cells) continue;
    let touches = !!r.shared;
    for (const i of r.cells) if (walkOpen[i - 1] || walkOpen[i + 1] || walkOpen[i - W] || walkOpen[i + W]) { touches = true; break; }
    // aynı bölgeye bağlı başka oda varsa (kapısız geçişle) yine ulaşılabilir sayılır
    if (!touches) { r.noDoor = true; warnings.push(`“${r.name}” odasının planda kapısı çizilmemiş. 3D'de kapalı oda olarak kurulur; tur düğmesiyle içine girilebilir.`); }
  }

  // 8) dış alan ve bina izi
  const borderSeeds = [];
  for (let x = 0; x < W; x++) borderSeeds.push(x, (H - 1) * W + x);
  for (let y = 0; y < H; y++) borderSeeds.push(y * W, y * W + W - 1);
  const out = flood(W, H, borderSeeds, i => wall[i] || opening[i]);
  const outside = out.seen;   // 1 = bina dışı
  if (page.mPerUnit) for (const r of rooms) if (r.cells) for (const i of r.cells) outside[i] = 0;      // duvarsız teras da binanın parçasıdır
  // "pr: 93 cm" yazısı pencerenin parapet yüksekliğidir
  for (const t of page.texts) {
    const m = t.s.match(/^\s*pr\s*[.:]?\s*(\d{2,3})\s*(?:cm)?\s*$/i); if (!m) continue;
    const p = textCenter(t); let best = null, bd = 1.8; for (const o of openings) if (o.kind === 'window') { const d = hyp(o.cx - p[0], o.cz - p[1]); if (d < bd) { bd = d; best = o; } }
    if (best) { const top = Math.min(DEFAULTS.clearHeight - 0.1, Math.max(2.3, +m[1] / 100 + 0.5)); best.sill = Math.min(+m[1] / 100, top - 0.4); best.height = top - best.sill; best.walkable = false; }
  }

  // başlık
  const titleText = page.title ?? page.texts.filter(t => kindOf(t.layer) === 'frame').map(t => t.s).join(' | ');

  return {
    fileName, title: titleText, res: RES, W, H, ox, oz, wall, opening, openings, outside, roomId, rooms, stair, stairMask,
    scale: { mPerPt, ...sc, ratio: Math.round(mPerPt / (0.0254 / 72)) },
    unit: page.unit, kot: page.kot, rotationQuarter: q, layers: kinds, wallBB, warnings, rejected: openings.rejected,
    tags: tagTexts.map(t => ({ s: t.s, p: textCenter(t) })),
    furniture: page.paths.filter(p => kindOf(p.layer) === 'furniture').map(p => ({ pts: p.pts.map(M), closed: p.closed, curve: p.curve, fill: p.fill, group: p.group })),
    furnitureTexts: page.texts.filter(t => kindOf(t.layer) === 'material' && !/:/.test(t.s) && !/^N-?\d+$/i.test(t.s)).map(t => ({ s: t.s, p: textCenter(t) })),
    lines: page.paths.filter(p => !['frame', 'dim', 'hatch'].includes(kindOf(p.layer))).map(p => ({ k: kindOf(p.layer), pts: p.pts.map(M) })),
    texts: page.texts.filter(t => ['room', 'tag'].includes(kindOf(t.layer))).map(t => ({ s: t.s, p: textCenter(t), k: kindOf(t.layer) }))
  };
}

function nearestFree(c, W, H, barrier, maxR) {
  if (c < 0) return -1;
  if (!barrier(c)) return c;
  const cx = c % W, cy = (c / W) | 0;
  for (let r = 1; r <= maxR; r++) for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
    if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
    const x = cx + dx, y = cy + dy; if (x < 0 || y < 0 || x >= W || y >= H) continue;
    if (!barrier(y * W + x)) return y * W + x;
  }
  return -1;
}
// binadan kopuk küçük duvar parçalarını (kuzey oku, logo vb.) at; binanın içindeki kolonlar kalır
function removeStrayWalls(wall, W, H) {
  const comp = new Int32Array(W * H).fill(-1), list = [];
  for (let s = 0; s < W * H; s++) {
    if (!wall[s] || comp[s] >= 0) continue;
    const id = list.length, q = [s], cells = []; comp[s] = id;
    let x0 = 1e9, x1 = -1, y0 = 1e9, y1 = -1;
    while (q.length) {
      const i = q.pop(); cells.push(i); const x = i % W, y = (i / W) | 0;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      for (const j of [x > 0 ? i - 1 : -1, x < W - 1 ? i + 1 : -1, i - W, i + W]) if (j >= 0 && j < W * H && wall[j] && comp[j] < 0) { comp[j] = id; q.push(j); }
    }
    list.push({ cells, x0, x1, y0, y1 });
  }
  if (!list.length) return;
  const main = list.reduce((a, b) => (b.cells.length > a.cells.length ? b : a));
  const pad = Math.round(1.0 / RES);
  for (const c of list) {
    if (c === main || c.cells.length > main.cells.length * 0.25) continue;
    const inside = c.x1 >= main.x0 - pad && c.x0 <= main.x1 + pad && c.y1 >= main.y0 - pad && c.y0 <= main.y1 + pad;
    if (!inside) for (const i of c.cells) wall[i] = 0;
  }
}
function morphClose(m, W, H) {
  const d = new Uint8Array(W * H), e = new Uint8Array(W * H);
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) { const i = y * W + x; d[i] = m[i] | m[i - 1] | m[i + 1] | m[i - W] | m[i + W]; }
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) { const i = y * W + x; e[i] = d[i] & d[i - 1] & d[i + 1] & d[i - W] & d[i + W]; }
  for (let i = 0; i < W * H; i++) e[i] |= m[i];
  return e;
}

/* ───────── boşluk bulma ───────── */
// Önce duvardaki tüm boşlukları bul, sonra her boşluğu çevresindeki kapı/pencere çizgilerine göre sınıflandır:
// kapı kanadı varsa kapı, pencere çizgisi varsa pencere, hiçbiri yoksa kapısız geçiş.
function findOpenings({ page, exact = !!(page.mPerUnit || page.layerless), hasDoorLayer, kindOf, M, wall, W, H, ox, oz, opening, warnings }) {
  const segs = [];
  for (const p of page.paths) {
    // katmansız planda yayı tanınmamış kapının kanadı ve kasası sıradan çizgidir ('line')
    let k = kindOf(p.layer); if (page.layerless && k === 'furniture' && !p.fill && !p.curve) k = 'line';
    if (k !== 'door' && k !== 'window' && k !== 'line') continue;
    const pts = p.pts.map(M);
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1], c = pts[i];
      segs.push({ k, a, c, L: hyp(c[0] - a[0], c[1] - a[1]), x0: Math.min(a[0], c[0]), x1: Math.max(a[0], c[0]), z0: Math.min(a[1], c[1]), z1: Math.max(a[1], c[1]), curve: p.curve });
    }
  }
  const inBox = (s, b) => s.x1 >= b.x0 && s.x0 <= b.x1 && s.z1 >= b.z0 && s.z0 <= b.z1;
  // DWG'de duvar mm'sine kadar bellidir: 7 cm'den ince bantlar eğik duvarların basamaklanmasıdır, atılır.
  // Kesişen iki banttan içinde doğrama çizgisi yoğun olan gerçek boşluktur (öbürü iki kolon arasındaki açıklıktır).
  const evidence = g => { const b = { x0: ox + g.x0 * RES - 0.06, x1: ox + (g.x1 + 1) * RES + 0.06, z0: oz + g.y0 * RES - 0.06, z1: oz + (g.y1 + 1) * RES + 0.06 }; let n = 0; for (const s of segs) if (s.x0 >= b.x0 && s.x1 <= b.x1 && s.z0 >= b.z0 && s.z1 <= b.z1) n++; return n / ((g.x1 - g.x0 + 1) * (g.y1 - g.y0 + 1)); };
  const gaps = exact ? findGaps(wall, W, H, { minThick: 3, evidence }) : findGaps(wall, W, H);
  const out = [], rejected = [];
  out.rejected = rejected;
  for (const gap of gaps) {
    if (gap.slit) { for (let y = gap.y0; y <= gap.y1; y++) for (let x = gap.x0; x <= gap.x1; x++) wall[y * W + x] = 1; continue; }
    for (let y = gap.y0; y <= gap.y1; y++) for (let x = gap.x0; x <= gap.x1; x++) wall[y * W + x] = 0;   // kasa çizgilerini temizle
    const x0 = ox + gap.x0 * RES, x1 = ox + (gap.x1 + 1) * RES, z0 = oz + gap.y0 * RES, z1 = oz + (gap.y1 + 1) * RES;
    const o = { axis: gap.axis, x0, x1, z0, z1, cx: (x0 + x1) / 2, cz: (z0 + z1) / 2, width: gap.axis === 'x' ? x1 - x0 : z1 - z0, thick: gap.axis === 'x' ? z1 - z0 : x1 - x0, gap };
    const w = o.width;
    // kanat arama kutusu: duvarın iki yanına kapı genişliği kadar
    const swingBox = gap.axis === 'x' ? { x0: x0 - 0.05, x1: x1 + 0.05, z0: z0 - w * 1.1, z1: z1 + w * 1.1 } : { x0: x0 - w * 1.1, x1: x1 + w * 1.1, z0: z0 - 0.05, z1: z1 + 0.05 };
    const tight = { x0: x0 + 0.03, x1: x1 - 0.03, z0: z0 + 0.01, z1: z1 - 0.01 };
    if (gap.axis === 'z') Object.assign(tight, { x0: x0 + 0.01, x1: x1 - 0.01, z0: z0 + 0.03, z1: z1 - 0.03 });
    const along = gap.axis === 'x' ? [1, 0] : [0, 1];
    const wc = gap.axis === 'x' ? (z0 + z1) / 2 : (x0 + x1) / 2;
    const perpOf = p => (gap.axis === 'x' ? p[1] : p[0]) - wc;
    const alongOf = p => (gap.axis === 'x' ? p[0] : p[1]);
    const lo = gap.axis === 'x' ? x0 : z0, hi = gap.axis === 'x' ? x1 : z1;
    let leaf = null, bl = 0, doorHits = 0, winHits = 0, tip = null;
    for (const s of segs) {
      if (!inBox(s, swingBox)) continue;
      if (s.k === 'door') doorHits++;
      if (s.k === 'window' && inBox(s, tight)) winHits++;
      // kapı ve pencere aynı "doğrama" katmanındaysa: duvardan odaya doğru uzanan çizgi (kanat ya da açılış üçgeni) kapıdır
      if (!hasDoorLayer && s.k !== 'line' && w < 2.3 && s.L > w * 0.6 && s.L < w * 1.5) {
        const [h, f] = Math.abs(perpOf(s.a)) < Math.abs(perpOf(s.c)) ? [s.a, s.c] : [s.c, s.a], out = Math.abs(perpOf(f)) - o.thick / 2, ha = alongOf(h);
        if (out > w * 0.38 && out < w * 1.2 && Math.abs(perpOf(h)) < o.thick / 2 + 0.15 && ha > lo - 0.15 && ha < hi + 0.15 && (!tip || out > tip.out)) tip = { h, f, out };
      }
      if ((s.k === 'line' ? w > 1.4 : s.k !== 'door' && (hasDoorLayer || w > 1.4)) || s.L < w * 0.75 || s.L > w * 1.2) continue;
      if (Math.abs((s.c[0] - s.a[0]) / s.L * along[0] + (s.c[1] - s.a[1]) / s.L * along[1]) > 0.2) continue;   // duvara dik olmalı
      const [h, f] = Math.abs(perpOf(s.a)) < Math.abs(perpOf(s.c)) ? [s.a, s.c] : [s.c, s.a];
      if (Math.abs(perpOf(h)) > o.thick / 2 + 0.12) continue;         // menteşe duvarın yanında olmalı
      const ha = alongOf(h);
      if (ha < lo - 0.12 || ha > hi + 0.12) continue;
      if (s.k === 'line' && Math.min(Math.abs(ha - lo), Math.abs(ha - hi)) > 0.15) continue;
      if (s.L > bl) { bl = s.L; leaf = { h, f }; }
    }
    leaf ??= tip;
    // gerçek pencerede boşluk boyunca uzanan, birbirine yakın en az iki cam/kasa çizgisi vardır (kiriş izi tek çizgidir)
    const glazed = () => {
      const rows = [];
      for (const s of segs) {
        if (s.k !== 'window' || !inBox(s, tight)) continue; const p = perpOf(s.a), q = perpOf(s.c); if (Math.abs(p - q) > 0.02 || Math.abs(p) > o.thick / 2) continue;
        const u0 = Math.max(lo, Math.min(alongOf(s.a), alongOf(s.c))), u1 = Math.min(hi, Math.max(alongOf(s.a), alongOf(s.c))); if (u1 - u0 < 0.03) continue;
        let r = rows.find(r => Math.abs(r.p - p) < 0.008); if (!r) rows.push(r = { p, len: 0 }); r.len += u1 - u0;
      }
      const full = rows.filter(r => r.len > w * 0.5); return full.some(r => full.some(t => t !== r && Math.abs(t.p - r.p) < 0.16));
    };
    if (leaf) {
      o.kind = 'door';
      o.hinge = alongOf(leaf.h);                        // duvar boyunca menteşe konumu
      o.swing = Math.sign(perpOf(leaf.f)) || 1;         // kanadın açıldığı taraf
    } else if (exact ? glazed() : winHits) o.kind = 'window';
    else o.kind = 'pass';
    for (let y = gap.y0; y <= gap.y1; y++) for (let x = gap.x0; x <= gap.x1; x++) opening[y * W + x] = o.kind === 'door' ? 1 : o.kind === 'window' ? 2 : 3;
    out.push(o);
  }
  if (!out.some(o => o.kind === 'door')) warnings.push('Hiç kapı boşluğu bulunamadı.');
  return out;
}
// tüm duvar boşlukları: iki duvar ucu arasında, duvar kalınlığında, 30 cm–3.2 m genişlikte bantlar
function findGaps(wall, W, H, { minThick = 0, evidence = null } = {}) {
  const maxRun = Math.round(3.2 / RES), minRun = Math.round(0.3 / RES), maxThick = Math.round(0.62 / RES);
  const found = [];
  for (const axis of ['x', 'z']) {
    const at = axis === 'x' ? (r, u) => wall[r * W + u] : (r, u) => wall[u * W + r];
    const [R, U] = axis === 'x' ? [H, W] : [W, H];
    let active = [];
    const bands = [];
    for (let r = 0; r <= R; r++) {
      const runs = [];
      if (r < R) {
        let u = 0;
        while (u < U) {
          if (at(r, u)) { u++; continue; }
          let v = u; while (v < U && !at(r, v)) v++;
          if (u > 0 && v < U && v - u >= minRun && v - u <= maxRun) runs.push([u, v - 1]);
          u = v;
        }
      }
      const next = [];
      for (const run of runs) {
        const prev = active.find(b => Math.abs(b.a - run[0]) <= 1 && Math.abs(b.b - run[1]) <= 1);
        if (prev) { prev.r1 = r; next.push(prev); active = active.filter(x => x !== prev); }
        else next.push({ a: run[0], b: run[1], r0: r, r1: r });
      }
      bands.push(...active); active = next;
    }
    // kasa çizgileriyle bölünmüş boşlukları birleştir: aynı genişlikte, arada en çok 3 hücre duvar
    const cand = bands.filter(b => b.r1 - b.r0 + 1 <= maxThick);
    const wallFrac = (r, a, b) => { if (r < 0 || r >= R) return 1; let n = 0; for (let u = a; u <= b; u++) n += at(r, u) ? 1 : 0; return n / (b - a + 1); };
    const endWall = (r, u, dir) => at(r, u) || at(r, u + dir);
    const evalBand = b => {
      const thick = b.r1 - b.r0 + 1;
      if (thick > maxThick || thick < minThick) return null;
      // bandın iki ucunda duvar ucu bulunmalı: uçlardaki duvar kalınlık boyunca sürmeli
      let solid = 0;
      for (let r = b.r0; r <= b.r1; r++) if (endWall(r, b.a - 1, -1) && endWall(r, b.b + 1, 1)) solid++;
      if (solid < thick * 0.6) return null;
      const rect = axis === 'x' ? { axis, x0: b.a, x1: b.b, y0: b.r0, y1: b.r1 } : { axis, x0: b.r0, x1: b.r1, y0: b.a, y1: b.b };
      const s0 = wallFrac(b.r0 - 1, b.a, b.b), s1 = wallFrac(b.r1 + 1, b.a, b.b);
      if (s0 > 0.6 && s1 > 0.6) { rect.slit = true; return rect; }       // içi boş çizilmiş duvar
      if (s0 > 0.3 || s1 > 0.3 || thick < 2) return null;                 // niş / girinti
      return rect;
    };
    // kasa çizgileriyle bölünmüş boşluklar: benzer genişlikte, arada en çok 3 hücre duvar olan bantları grupla
    const par = cand.map((_, i) => i), fnd = i => (par[i] === i ? i : (par[i] = fnd(par[i])));
    for (let i = 0; i < cand.length; i++) for (let j = 0; j < cand.length; j++) {
      const p = cand[i], q = cand[j];
      if (i === j || q.r0 <= p.r1 || q.r0 - p.r1 - 1 > 3) continue;
      const ov = Math.min(p.b, q.b) - Math.max(p.a, q.a) + 1, big = Math.max(p.b - p.a, q.b - q.a) + 1;
      if (ov >= big * 0.7) par[fnd(j)] = fnd(i);
    }
    const groups = new Map();
    cand.forEach((b, i) => { const r = fnd(i); if (!groups.has(r)) groups.set(r, []); groups.get(r).push(b); });
    for (const g of groups.values()) {
      if (g.length > 1) {
        const u = { a: Math.min(...g.map(b => b.a)), b: Math.max(...g.map(b => b.b)), r0: Math.min(...g.map(b => b.r0)), r1: Math.max(...g.map(b => b.r1)) };
        const r = evalBand(u);
        if (r && !r.slit) { r.parts = g.length; found.push(r); continue; }
      }
      for (const b of g) { const r = evalBand(b); if (r) found.push(r); }
    }
  }
  // kesişen x ve z bantlarından küçüğünü at (köşe artıkları)
  return found.filter(g => !found.some(h => h !== g && h.axis !== g.axis && h.x0 <= g.x1 && h.x1 >= g.x0 && h.y0 <= g.y1 && h.y1 >= g.y0 &&
    (evidence && evidence(h) !== evidence(g) ? evidence(h) > evidence(g) : (h.x1 - h.x0 + 1) * (h.y1 - h.y0 + 1) > (g.x1 - g.x0 + 1) * (g.y1 - g.y0 + 1))));
}
/* ───────── katları birleştir ───────── */
export function floorOrderFromTitle(title, fileName) {
  const s = (title + ' ' + fileName).toLocaleUpperCase('tr');
  if (/BODRUM/.test(s)) return -1;
  if (/ZEM[İI]N|G[İI]R[İI][ŞS] KAT/.test(s)) return 0;
  const nth = ['B[İI]R[İI]NC[İI]', '[İI]K[İI]NC[İI]', '[ÜU][ÇC][ÜU]NC[ÜU]', 'D[ÖO]RD[ÜU]NC[ÜU]', 'BE[ŞS][İI]NC[İI]'].findIndex(n => new RegExp(n + '\\s*(NORMAL\\s*)?KAT').test(s)); if (nth >= 0) return nth + 1;
  const et = s.match(/(\d+)\s*ЕТАЖ/); if (et) return +et[1] - 1;
  const m = s.match(/(\d+)\s*\.?\s*(NORMAL|KAT)/); if (m) return +m[1];
  if (/NORMAL/.test(s)) return 1;
  if (/[ÇC]ATI/.test(s)) return 50;
  return null;
}
export function footprintBB(f) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let i = 0; i < f.W * f.H; i++) if (!f.outside[i]) { const x = i % f.W, y = (i / f.W) | 0; if (x < x0) x0 = x; if (y < y0) y0 = y; if (x > x1) x1 = x; if (y > y1) y1 = y; }
  return { x0: f.ox + x0 * RES, z0: f.oz + y0 * RES, x1: f.ox + (x1 + 1) * RES, z1: f.oz + (y1 + 1) * RES };
}
// tüm katları ortak koordinata taşı: zemin katın bina izi köşesi = (0,0)
export function assemble(floors, { floorHeight = DEFAULTS.floorHeight } = {}) {
  const base = footprintBB(floors[0]);
  floors.forEach((f, i) => {
    const bb = footprintBB(f);
    f.shift = i ? alignTo(floors[i - 1], f, bb) : [-bb.x0, -bb.z0];
    f.elevation = i * floorHeight;
    f.level = i;
    f.footprintBB = { x0: bb.x0 + f.shift[0], z0: bb.z0 + f.shift[1], x1: bb.x1 + f.shift[0], z1: bb.z1 + f.shift[1] };
  });
  // merdiven uyumu kontrolü
  const warnings = [];
  for (let i = 1; i < floors.length; i++) {
    const a = floors[i - 1].stair, b = floors[i].stair;
    if (a && b) {
      const ca = centroid(a.digits).map((v, k) => v + floors[i - 1].shift[k]), cb = centroid(b.digits).map((v, k) => v + floors[i].shift[k]);
      const d = hyp(ca[0] - cb[0], ca[1] - cb[1]);
      if (d > 0.35) warnings.push(`${i}. ve ${i + 1}. kat merdivenleri ${d.toFixed(2)} m kaymış görünüyor.`);
    }
  }
  return { floors, floorHeight, clearHeight: DEFAULTS.clearHeight, warnings };
}
// Üst katı alt kata oturt: önce bina köşeleri, sonra (kat izleri farklıysa: çıkma, teras) duvarların en çok örtüştüğü yer
function alignTo(low, f, bb) {
  const lb = footprintBB(low), base = [lb.x0 + low.shift[0] - bb.x0, lb.z0 + low.shift[1] - bb.z0];
  const lw = i => i >= 0 && low.wall[i], pts = [], step = 3;
  for (let y = 0; y < f.H; y += step) for (let x = 0; x < f.W; x += step) if (f.wall[y * f.W + x]) pts.push([f.ox + (x + 0.5) * RES, f.oz + (y + 0.5) * RES]);
  const score = (sx, sz) => { let n = 0; for (const [x, z] of pts) { const cx = Math.floor((x + sx - low.shift[0] - low.ox) / RES), cz = Math.floor((z + sz - low.shift[1] - low.oz) / RES); if (cx >= 0 && cz >= 0 && cx < low.W && cz < low.H && lw(cz * low.W + cx)) n++; } return n; };
  const s0 = score(...base); let best = [s0, base];
  for (let dx = -4; dx <= 4.001; dx += 0.1) for (let dz = -4; dz <= 4.001; dz += 0.1) { const s = score(base[0] + dx, base[1] + dz); if (s > best[0]) best = [s, [base[0] + dx, base[1] + dz]]; }
  const c = best[1]; for (let dx = -0.1; dx <= 0.101; dx += RES) for (let dz = -0.1; dz <= 0.101; dz += RES) { const s = score(c[0] + dx, c[1] + dz); if (s > best[0]) best = [s, [c[0] + dx, c[1] + dz]]; }
  return best[0] > s0 * 1.15 ? best[1] : base;            // belirgin biçimde daha iyi değilse köşe hizası korunur
}
const centroid = pts => [pts.reduce((s, p) => s + p[0], 0) / pts.length, pts.reduce((s, p) => s + p[1], 0) / pts.length];
