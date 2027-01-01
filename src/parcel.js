// Parsel hesabı: koordinat çözme, kenar türleri, çekme mesafeleri, evi parsele oturtma ve bahçe yerleşimi.
// Çizim yapmaz; aynı sonucu hem harita ekranı hem 3D kullanır. Çokgenler [x, z] metre, dönüş yönü sabittir: iç taraf (-dz, dx).
import { frame, toMerc } from './geo.js';

/* ───────── ülke koordinatı (ITRF96 / TUREF, 3 derecelik Gauss-Krüger) → enlem, boylam ───────── */
const A = 6378137, F = 1 / 298.257222101, N = F / (2 - F), R0 = A / (1 + N) * (1 + N ** 2 / 4 + N ** 4 / 64), RAD = Math.PI / 180;
/** y: sağa (doğu), x: yukarı (kuzey), dom: dilim orta meridyeni (27, 30 … 45). */
export function fromTM(y, x, dom) {
  const b = [N / 2 - 2 / 3 * N ** 2 + 37 / 96 * N ** 3, N ** 2 / 48 + N ** 3 / 15, 17 / 480 * N ** 3], d = [2 * N - 2 / 3 * N ** 2 - 2 * N ** 3, 7 / 3 * N ** 2 - 8 / 5 * N ** 3, 56 / 15 * N ** 3];
  const xi = x / R0, eta = (y - 500000) / R0; let p = xi, q = eta;
  b.forEach((v, i) => { const k = 2 * (i + 1); p -= v * Math.sin(k * xi) * Math.cosh(k * eta); q -= v * Math.cos(k * xi) * Math.sinh(k * eta); });
  const chi = Math.asin(Math.sin(p) / Math.cosh(q)); let lat = chi; d.forEach((v, i) => { lat += v * Math.sin(2 * (i + 1) * chi); });
  return [lat / RAD, dom + Math.atan2(Math.sinh(q), Math.cos(p)) / RAD];
}
const num = s => { if (s.includes(',') && s.includes('.')) s = s.lastIndexOf(',') > s.lastIndexOf('.') ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, ''); else if ((s.match(/\./g) || []).length > 1) s = s.replace(/\./g, ''); else s = s.replace(',', '.'); return /^-?\d+(\.\d+)?$/.test(s) ? +s : NaN; };
const EAST = v => v > 1e5 && v < 9e5, ZONED = v => v > 9.1e6 && v < 15.9e6, NORTH = v => v > 3.9e6 && v < 4.75e6;
export const domOf = lon => Math.min(45, Math.max(27, Math.round(lon / 3) * 3));

/**
 * Yapıştırılan köşe listesi. Satır başında nokta adı, sonda kot olabilir; sıra (Y X / X Y) sayının büyüklüğünden anlaşılır.
 * dom verilmezse dilim önekinden, o da yoksa bakılan yerin boylamından (near) bulunur. Dönen: { pts: [[enlem, boylam]], tm, dom, sorted, k }
 * k: krokideki (izdüşüm) uzunluğun arazidekine oranı; ekranda krokinin kendi ölçüsü görünsün diye saklanır
 */
export function parseCoords(text, { dom = null, near = null } = {}) {
  const tm = [], deg = [];
  for (const line of text.split(/\r?\n/)) {
    let t = line.trim().split(/[\s;|]+|,(?=\s)/).filter(Boolean); if (t.length < 3) t = t.flatMap(s => (/^-?\d+\.\d+,-?\d+\.\d+/.test(s) ? s.split(',') : [s]));
    const v = t.map(s => num(s.replace(/^[A-Za-zÇĞİÖŞÜçğıöşü]+[=:]/, ''))).filter(Number.isFinite);
    const n = v.find(NORTH), e = v.find(a => EAST(a) || ZONED(a));
    if (n != null && e != null) { if (ZONED(e)) dom ??= Math.floor(e / 1e6) * 3; tm.push([e % 1e6, n]); continue; }
    const g = v.filter(a => a > 25 && a < 46 && !Number.isInteger(a)); if (g.length >= 2) deg.push(g[0] < 43 ? [g[0], g[1]] : [g[1], g[0]]);
  }
  if (tm.length < 3 && deg.length < 3) throw new Error(tm.length || deg.length ? 'En az 3 köşe gerekli.' : 'Koordinat bulunamadı. Her satıra bir köşenin Y ve X değerini yazın.');
  const isTm = tm.length >= deg.length; if (isTm) dom ??= near != null ? domOf(near) : 30;
  let pts = isTm ? tm.map(([e, n]) => fromTM(e, n, dom)) : deg, sorted = false;
  const same = (a, b) => Math.abs(a[0] - b[0]) < 1e-7 && Math.abs(a[1] - b[1]) < 1e-7;
  pts = pts.filter((p, i) => !i || !same(p, pts[i - 1])); if (pts.length > 3 && same(pts[0], pts.at(-1))) pts.pop();
  if (!isSimple(pts)) {                                       // köşeler karışık sırada verilmiş olabilir
    const c = [0, 1].map(k => pts.reduce((s, p) => s + p[k], 0) / pts.length); pts = pts.slice().sort((a, b) => Math.atan2(a[0] - c[0], a[1] - c[1]) - Math.atan2(b[0] - c[0], b[1] - c[1])); sorted = true;
  }
  if (pts.length < 3 || !isSimple(pts)) throw new Error('Köşeler sırayla dizilince kapalı bir şekil çıkmıyor.');
  const k = isTm ? 1 + ((tm[0][0] - 500000) / 6371000) ** 2 / 2 : 1;
  return { pts: orient(pts), tm: isTm, dom: isTm ? dom : null, sorted, k };
}

/* ───────── çokgen araçları ───────── */
export const signedArea = r => r.reduce((s, p, i) => { const q = r[(i + 1) % r.length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0) / 2;
export const inPoly = ([x, z], r) => { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const [a, b] = r[i], [d, e] = r[j]; if ((b > z) !== (e > z) && x < (d - a) * (z - b) / (e - b) + a) c = !c; } return c; };
export const segDist = ([x, z], [ax, az], [bx, bz]) => { const dx = bx - ax, dz = bz - az, t = Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1))); return Math.hypot(ax + dx * t - x, az + dz * t - z); };
const side = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
const crosses = (a, b, c, d) => side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0;
const segSeg = (a, b, c, d) => (crosses(a, b, c, d) ? 0 : Math.min(segDist(a, c, d), segDist(b, c, d), segDist(c, a, b), segDist(d, a, b)));
const edges = r => r.map((p, i) => [p, r[(i + 1) % r.length]]);
export function isSimple(r) { const e = edges(r), n = e.length; for (let i = 0; i < n; i++) for (let j = i + 2; j < n; j++) if (!(i === 0 && j === n - 1) && crosses(...e[i], ...e[j])) return false; return n > 2; }
/** [enlem, boylam] listesini ortak dönüş yönüne getirir. */
export const orient = pts => (signedArea(pts.map(([a, b]) => [b, a])) > 0 ? pts.slice().reverse() : pts);
export const toLocal = (pts, f) => pts.map(([a, b]) => f.local(...toMerc(a, b)));
/** r'nin dışbükey k içinde kalan parçası (ikisi de ortak yönde). */
export function clip(r, k) {
  let out = r;
  for (const [a, b] of edges(k)) { const src = out; out = []; for (let i = 0; i < src.length; i++) { const p = src[i], q = src[(i + 1) % src.length], s = side(a, b, p), t = side(a, b, q); if (s >= 0) out.push(p); if ((s > 0 && t < 0) || (s < 0 && t > 0)) { const u = s / (s - t); out.push([p[0] + (q[0] - p[0]) * u, p[1] + (q[1] - p[1]) * u]); } } if (out.length < 3) return []; }
  return out;
}
const unit = (a, b) => { const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [(b[0] - a[0]) / l, (b[1] - a[1]) / l, l]; };
/** i. kenardan içeri d metrelik şerit. */
export function strip(poly, i, d) {
  const n = poly.length, a = poly[i], b = poly[(i + 1) % n], [ux, uz] = unit(a, b), convex = k => side(poly[(k + n - 1) % n], poly[k], poly[(k + 1) % n]) > 0;
  const p = convex(i) ? d * 3 : 0, q = convex((i + 1) % n) ? d * 3 : 0, A1 = [a[0] - ux * p, a[1] - uz * p], B1 = [b[0] + ux * q, b[1] + uz * q];
  return clip(poly, [A1, B1, [B1[0] - uz * d, B1[1] + ux * d], [A1[0] - uz * d, A1[1] + ux * d]]);
}

/* ───────── çekme mesafesi. Kenar türü: on (yola bakan), arka (öne karşı duran), yan ───────── */
export const EDGE = { on: 'Ön bahçe', yan: 'Yan bahçe', arka: 'Arka bahçe' };
/** Planlı Alanlar İmar Yönetmeliği madde 23: plan aksini söylemiyorsa ön 5 m, yan ve arka 3 m; 4 kattan sonra yan ve arka her kat için +0,5 m. */
export const defaultSetback = floors => ({ on: 5, yan: 3 + 0.5 * Math.max(0, floors - 4), arka: 3 + 0.5 * Math.max(0, floors - 4) });
export function edgeTypes(poly, front) {
  const u = edges(poly).map(([a, b]) => unit(a, b));
  return u.map((e, i) => (front.includes(i) ? 'on' : front.length === 1 && e[0] * u[front[0]][0] + e[1] * u[front[0]][1] < -0.6 ? 'arka' : 'yan'));
}
/** Her kenar için evle arasındaki en kısa mesafe; ev parsel dışına taşıyorsa eksi. */
export function clearances(poly, loops) {
  return edges(poly).map(([a, b]) => {
    let d = Infinity, over = 0;
    for (const l of loops) for (const [p, q] of edges(l)) { d = Math.min(d, segSeg(a, b, p, q)); if (!inPoly(p, poly)) { const all = edges(poly).map(e => segDist(p, ...e)), m = Math.min(...all); if (segDist(p, a, b) <= m + 1e-6) over = Math.max(over, m); } }
    return over > 0.01 ? -over : d;
  });
}
export function violations(poly, types, setback, loops) {
  const c = clearances(poly, loops), out = {};
  c.forEach((d, i) => { const t = types[i], need = setback[t]; if (d < need - 0.005 && (!out[t] || d < out[t].d)) out[t] = { t, d, need, i }; });
  return Object.values(out);
}

const spin = (p, a) => { const c = Math.cos(a), s = Math.sin(a); return [p[0] * c - p[1] * s, p[0] * s + p[1] * c]; };
/** Evi çekme mesafelerine uyan yere, girişi mümkünse yola bakacak biçimde oturtur. pts: [enlem, boylam]. Dönen: { lat, lon, rot } */
export function fitHouse(pts, front, setback, shape) {
  const lat = pts.reduce((s, p) => s + p[0], 0) / pts.length, lon = pts.reduce((s, p) => s + p[1], 0) / pts.length, f = frame({ lat, lon, rot: 0 }), poly = toLocal(pts, f), types = edgeTypes(poly, front);
  const E = edges(poly), j = front.length ? front.reduce((a, b) => (unit(...E[b])[2] > unit(...E[a])[2] ? b : a)) : 0, [ux, uz] = unit(...E[j]), base = Math.atan2(uz, ux), out = [uz, -ux];
  const xs = poly.map(p => p[0]), zs = poly.map(p => p[1]), X0 = Math.min(...xs), X1 = Math.max(...xs), Z0 = Math.min(...zs), Z1 = Math.max(...zs), step = Math.max(0.5, Math.max(X1 - X0, Z1 - Z0) / 60);
  let best = null;
  for (let k = 0; k < 4; k++) {
    const rot = base + k * Math.PI / 2, P = shape.core.flat().map(p => spin(p, rot)), T = shape.loops.flat().map(p => spin(p, rot)), n = shape.door ? spin([shape.door.nx, shape.door.nz], rot) : [0, 0], face = n[0] * out[0] + n[1] * out[1];
    for (let x = X0; x <= X1; x += step) for (let z = Z0; z <= Z1; z += step) {
      let s = Infinity;
      for (const p of P) { const q = [x + p[0], z + p[1]], inside = inPoly(q, poly); for (let i = 0; i < E.length && s > (best ? best.min - 9 : -99); i++) { const d = segDist(q, ...E[i]); s = Math.min(s, inside ? d - setback[types[i]] : -setback[types[i]] - d); } }
      if (!best || s > best.min - 9) for (const p of T) { const q = [x + p[0], z + p[1]]; if (!inPoly(q, poly)) s = Math.min(s, -Math.min(...E.map(e => segDist(q, ...e)))); }      // teras da parselin içinde kalsın
      const v = Math.min(s, 0) * 50 + face * 0.8 + Math.min(Math.max(s, 0), 3) * 0.3;
      if (!best || v > best.v) best = { v, x, z, rot, min: s };
    }
  }
  const [la, lo] = f.latLon(best.x, best.z); return { lat: la, lon: lo, rot: ((best.rot / RAD) % 360 + 360) % 360 };
}

/* ───────── bahçe yerleşimi ───────── */
export const YARD = { zemin: 'cim', on: 'cim', sinir: 'bordur', cevre: 0.6, yol: true, oto: 0, agac: 'az' };
export const YARD_CHOICES = {
  zemin: ['Bahçe', { cim: 'Çim', parke: 'Kilit parke', cakil: 'Çakıl', toprak: 'Toprak' }],
  on: ['Ön bahçe', { cim: 'Çim', parke: 'Kilit parke', cakil: 'Çakıl', toprak: 'Toprak' }],
  sinir: ['Sınır', { yok: 'Yok', bordur: 'Bordür', duvar: 'Alçak duvar', korkuluk: 'Duvar ve korkuluk' }],
  agac: ['Ağaç', { yok: 'Yok', az: 'Az', cok: 'Çok' }]
};
const PATH_W = 1.4, CAR = [2.5, 5];
const quad = (a, b, w) => { const [ux, uz] = unit(a, b), h = w / 2; return [[a[0] + uz * h, a[1] - ux * h], [b[0] + uz * h, b[1] - ux * h], [b[0] - uz * h, b[1] + ux * h], [a[0] - uz * h, a[1] + ux * h]]; };
const disc = ([x, z], r) => Array.from({ length: 12 }, (_, i) => [x + Math.cos(i * Math.PI / 6) * r, z + Math.sin(i * Math.PI / 6) * r]);

/**
 * poly: bahçenin sınırı, front: yola bakan kenarlar, o: YARD seçenekleri, setback: ön bahçe derinliği için, shape: { loops, door }.
 * Dönen parçalar aynı düzlemde çizilecek çokgenlerdir: { on, sert, oto (her araç ayrı), gaps: kenar başına açıklıklar, trees, cars }
 */
export function layoutYard(poly, front, o, setback, { loops, door }) {
  const E = edges(poly), U = E.map(([a, b]) => unit(a, b)), walls = loops.flatMap(edges), near = p => Math.min(...walls.map(w => segDist(p, ...w))), onHouse = p => loops.some(l => inPoly(p, l));
  const on = [], sert = [], oto = [], gaps = E.map(() => []), trees = [], keep = (r, list) => { const c = clip(poly, r); if (c.length) list.push(c); };
  if (o.on !== o.zemin) for (const i of front) { const s = strip(poly, i, setback.on); if (s.length) on.push(s); }
  if (o.cevre > 0) for (const l of loops) { const r = signedArea(l) > 0 ? l : l.slice().reverse(), n = r.length; r.forEach((p, i) => { const q = r[(i + 1) % n], [ux, uz] = unit(p, q), h = o.cevre, e = side(r[(i + n - 1) % n], p, q) > 0 ? h : 0; keep([[p[0] - ux * e, p[1] - uz * e], [p[0] - ux * e + uz * h, p[1] - uz * e - ux * h], [q[0] + uz * h, q[1] - ux * h], q], sert); }); }

  // girişten yola: evin köşelerinden dolaşan en kısa yol
  let route = null;
  if (o.yol && door && front.length) {
    const a = [door.x, door.z], b = [door.x + door.nx * 1.3, door.z + door.nz * 1.3], xs = loops.flat().map(p => p[0]), zs = loops.flat().map(p => p[1]), m = 1.1, [x0, x1, z0, z1] = [Math.min(...xs) - m, Math.max(...xs) + m, Math.min(...zs) - m, Math.max(...zs) + m];
    const free = (p, q) => walls.every(w => segSeg(p, q, ...w) > 0.5) && [0, 0.25, 0.5, 0.75].every(t => inPoly([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t], poly)), nodes = [b, [x0, z0], [x1, z0], [x1, z1], [x0, z1]].filter((p, i) => !i || inPoly(p, poly));
    const cost = nodes.map((_, i) => (i ? Infinity : 0)), prev = nodes.map(() => -1), len = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]);
    for (let k = 0; k < nodes.length; k++) nodes.forEach((p, i) => nodes.forEach((q, j) => { if (i !== j && cost[i] + len(p, q) < cost[j] - 1e-9 && free(p, q)) { cost[j] = cost[i] + len(p, q); prev[j] = i; } }));
    let best = null;
    nodes.forEach((p, i) => { if (cost[i] < Infinity) for (const e of front) { const [s, t] = E[e], [ux, uz, L] = U[e]; if (L < 2) continue; const u = Math.min(L - 1, Math.max(1, (p[0] - s[0]) * ux + (p[1] - s[1]) * uz)), g = [s[0] + ux * u, s[1] + uz * u], c = cost[i] + len(p, g); if ((!best || c < best.c) && free(p, [g[0] - uz * 0.05, g[1] + ux * 0.05])) best = { c, i, g, e, u }; } });
    if (best) {
      route = [best.g]; for (let i = best.i; i >= 0; i = prev[i]) route.push(nodes[i]); route.push(a); gaps[best.e].push([best.u - PATH_W / 2 - 0.1, best.u + PATH_W / 2 + 0.1]);
      for (let i = 1; i < route.length; i++) { keep(quad(route[i - 1], route[i], PATH_W), sert); if (i < route.length - 1) keep(disc(route[i], PATH_W / 2), sert); }
    }
  }
  // otopark: yol kenarına dik, evden ve yürüme yolundan uzak
  let cars = 0;
  for (let n = o.oto; n > 0 && !cars; n--) {
    let best = null; const w = CAR[0] * n;
    for (const e of front) {
      const [s] = E[e], [ux, uz, L] = U[e], at = (u, v) => [s[0] + ux * u - uz * v, s[1] + uz * u + ux * v];
      for (let u = 0.25; u + w <= L - 0.25; u += 0.25) {
        const r = [at(u, 0.02), at(u + w, 0.02), at(u + w, CAR[1]), at(u, CAR[1])], R = edges(r); if (!r.every(p => inPoly(p, poly)) || r.some(onHouse) || loops.some(l => l.some(p => inPoly(p, r)))) continue;
        const d = Math.min(...R.map(k => Math.min(...walls.map(q => segSeg(...k, ...q))))), y = route ? Math.min(...R.map(k => Math.min(...route.slice(1).map((q, i) => segSeg(...k, route[i], q))))) - PATH_W / 2 : 9;
        if (d < 0.02 || y < 0.1) continue; const v = Math.min(d, 2) + Math.min(y, 1.5) - 0.05 * Math.min(u, L - u - w); if (!best || v > best.v) best = { v, e, u, at };
      }
    }
    if (best) { cars = n; gaps[best.e].push([best.u, best.u + w]); for (let k = 0; k < n; k++) oto.push([best.at(best.u + k * CAR[0], 0), best.at(best.u + (k + 1) * CAR[0], 0), best.at(best.u + (k + 1) * CAR[0], CAR[1]), best.at(best.u + k * CAR[0], CAR[1])]); }
  }
  // ağaçlar: köşelerde ve uzun kenarlarda, yollardan ve evden uzak
  if (o.agac !== 'yok') {
    const max = o.agac === 'az' ? 5 : 16, IN = 1.9, cand = [];
    poly.forEach((p, i) => { const a = U[(i + poly.length - 1) % poly.length], b = U[i], v = [-a[1] - b[1], a[0] + b[0]], l = Math.hypot(...v), k = IN / Math.max(0.35, l / 2); if (l > 0.1) cand.push([p[0] + v[0] / l * k, p[1] + v[1] / l * k]); });
    E.forEach(([p], i) => { const [ux, uz, L] = U[i], n = Math.floor(L / 6); for (let k = 1; k < n; k++) cand.push([p[0] + ux * L * k / n - uz * IN, p[1] + uz * L * k / n + ux * IN]); });
    for (const p of cand) if (trees.length < max && inPoly(p, poly) && !onHouse(p) && near(p) > 2.3 && E.every(e => segDist(p, ...e) > 1.1) && ![...sert, ...oto].some(r => inPoly(p, r) || edges(r).some(e => segDist(p, ...e) < 0.8)) && trees.every(t => Math.hypot(t[0] - p[0], t[1] - p[1]) > 3.4)) trees.push(p);
  }
  return { on, sert, oto, gaps, trees, cars, route: !!route };
}
/** Kenarın açıklıklar dışında kalan parçaları: [[başlangıç, bitiş] metre]. */
export function solidParts(L, gaps) { let at = 0; const out = []; for (const [a, b] of gaps.slice().sort((p, q) => p[0] - q[0])) { if (a > at + 0.05) out.push([at, a]); at = Math.max(at, b); } if (L > at + 0.05) out.push([at, L]); return out; }
/** Bahçenin sınırı: parsel, yoksa evin çevresinde payı kadar dikdörtgen (ön kenarı girişe bakan). shape evin ortasına göredir. */
export function yardOf(site, shape, f) {
  if (site.parcel) return { poly: toLocal(site.parcel.pts, f), front: site.parcel.front };
  if (!site.garden) return null;
  const w = shape.w / 2 + site.garden, d = shape.d / 2 + site.garden, [cx, cz] = f.local(f.X0, f.Y0), n = shape.door || { nx: 0, nz: 1 };
  return { poly: [[cx - w, cz - d], [cx + w, cz - d], [cx + w, cz + d], [cx - w, cz + d]], front: [n.nz < 0 ? 0 : n.nx > 0 ? 1 : n.nz > 0 ? 2 : 3] };
}
