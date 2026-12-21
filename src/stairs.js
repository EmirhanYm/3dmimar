// Merdiven: planın basamak çizgilerinden rıhtları sırayla bulur, her basamağın gerçek biçimini ızgaraya işler
// ve 3D merdiveni (gövde, ahşap basamak, küpeşte) kurar.
// Basamak sırası iki yoldan bulunur: 1..n basamak numaraları ya da merdiven katmanındaki rıht çizgileri ve çıkış oku.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { maskRegions, simplifyLoop } from './export-geom.js';

const hyp = Math.hypot;
const mid = r => [(r.a[0] + r.b[0]) / 2, (r.a[1] + r.b[1]) / 2];
/** p→q ile a→b kesişimi: { t, u } (0..1 aralığında ise doğru parçaları kesişir) */
function cross(p, q, a, b) {
  const rx = q[0] - p[0], rz = q[1] - p[1], sx = b[0] - a[0], sz = b[1] - a[1], d = rx * sz - rz * sx;
  if (Math.abs(d) < 1e-9) return null;
  return { t: ((a[0] - p[0]) * sz - (a[1] - p[1]) * sx) / d, u: ((a[0] - p[0]) * rz - (a[1] - p[1]) * rx) / d };
}
const seg = (a, b) => { const L = hyp(b[0] - a[0], b[1] - a[1]); return { a, b, L, ux: (b[0] - a[0]) / (L || 1), uz: (b[1] - a[1]) / (L || 1) }; };

/** Ok ya da kesit çizgisiyle bölünmüş aynı doğrultudaki parçaları birleştirir. */
function joinCollinear(segs, gap = 0.15) {
  const out = segs.map(s => ({ ...s }));
  for (let i = 0; i < out.length; i++) for (let j = i + 1; j < out.length; j++) {
    const s = out[i], t = out[j];
    if (s.L < 0.08 || t.L < 0.08 || Math.abs(s.ux * t.uz - s.uz * t.ux) > 0.02) continue;
    const off = p => Math.abs((p[0] - s.a[0]) * s.uz - (p[1] - s.a[1]) * s.ux), al = p => (p[0] - s.a[0]) * s.ux + (p[1] - s.a[1]) * s.uz;
    if (off(t.a) > 0.012 || off(t.b) > 0.012) continue;
    const t0 = Math.min(al(t.a), al(t.b)), t1 = Math.max(al(t.a), al(t.b));
    if (t0 > s.L + gap || t1 < -gap) continue;
    const lo = Math.min(0, t0), hi = Math.max(s.L, t1), P = u => [s.a[0] + s.ux * u, s.a[1] + s.uz * u];
    out[i] = seg(P(lo), P(hi)); out.splice(j, 1); j = i;
  }
  return out;
}

// ── 1) basamak numaralarından
function fromNumbers(nums, segs) {
  let best = null;
  for (const s of nums.filter(n => n.v === 1)) {
    const chain = [s];
    for (;;) {
      const cur = chain[chain.length - 1];
      let nx = null, bd = 0.9;
      for (const n of nums) if (n.v === cur.v + 1) { const d = hyp(n.p[0] - cur.p[0], n.p[1] - cur.p[1]); if (d < bd) { bd = d; nx = n; } }
      if (!nx) break; chain.push(nx);
    }
    if (chain.length >= 5 && (!best || chain.length > best.length)) best = chain;
  }
  if (!best) return null;
  const digits = best.map(c => c.p), n = digits.length;
  const ext = (p, q) => [p[0] + (p[0] - q[0]) * 0.9, p[1] + (p[1] - q[1]) * 0.9];
  const ways = [[ext(digits[0], digits[1]), digits[0]], ...digits.slice(1).map((d, i) => [digits[i], d]), [digits[n - 1], ext(digits[n - 1], digits[n - 2])]];
  const risers = ways.map(([p, q]) => {
    const w = seg(p, q); let r = null;
    for (const s of segs) {
      if (s.L < 0.5 || s.L > 2.6 || Math.abs(s.ux * w.ux + s.uz * w.uz) > 0.7) continue;
      const c = cross(p, q, s.a, s.b);
      if (c && c.t >= 0 && c.t <= 1 && c.u >= 0 && c.u <= 1 && (!r || s.L > r.L)) r = s;
    }
    return r;
  });
  // ilk ve son çizgi iki kolun önünden boydan boya geçebilir: komşu rıhtın genişliğine indirilir
  for (const [i, j] of [[0, 1], [n, n - 1]]) {
    const r = risers[i], q = risers[j]; if (!r || !q || r.L < q.L * 1.2) continue;
    const at = p => { const u = Math.max(0, Math.min(r.L, (p[0] - r.a[0]) * r.ux + (p[1] - r.a[1]) * r.uz)); return [r.a[0] + r.ux * u, r.a[1] + r.uz * u]; };
    risers[i] = seg(at(q.a), at(q.b));
  }
  return { n, digits, risers };
}

// ── 2) merdiven katmanındaki rıht çizgilerinden
export function fromLines(raw) {
  let c = joinCollinear(raw).filter(s => s.L >= 0.35 && s.L <= 2.2);        // küpeştenin kestiği uç basamaklar kısa olabilir
  // çift çizilmiş rıhtları (burun payı) teke indir
  c = c.filter((s, i) => !c.some((t, j) => j < i && Math.abs(s.ux * t.uz - s.uz * t.ux) < 0.06 && hyp(mid(s)[0] - mid(t)[0], mid(s)[1] - mid(t)[1]) < 0.09));
  // yürüyüş ve kesit çizgileri rıhtları keser, rıhtlar birbirini kesmez: en çok kesişenden başlayarak at
  for (;;) {
    const hits = c.map((s, i) => c.filter((t, j) => { if (i === j) return false; const x = cross(s.a, s.b, t.a, t.b); return x && x.t > 0.04 && x.t < 0.96 && x.u > 0.04 && x.u < 0.96; }).length);
    const m = Math.max(0, ...hits); if (!m) break;
    let w = -1; hits.forEach((h, i) => { if (h === m && (w < 0 || c[i].L < c[w].L)) w = i; }); c.splice(w, 1);          // eşitse kısa olan (yürüyüş çizgisi parçası)
  }
  const next = (cur, used) => {
    let r = null, bd = 0.46; const p = mid(cur);
    for (const s of c) {
      if (used.has(s)) continue;
      const q = mid(s), d = hyp(q[0] - p[0], q[1] - p[1]);
      if (d < 0.18 || d > bd || Math.abs(s.ux * cur.ux + s.uz * cur.uz) < 0.76) continue;             // komşu rıht ≤ 40° döner
      if (Math.abs((q[0] - p[0]) * cur.ux + (q[1] - p[1]) * cur.uz) / d > 0.75) continue;               // rıhta dik yönde ilerler
      bd = d; r = s;
    }
    return r;
  };
  const grow = (start, ban) => { const ch = [start], used = new Set([...ban, start]); for (let r; (r = next(ch[ch.length - 1], used));) { ch.push(r); used.add(r); } return ch; };
  const longest = ban => { let b = []; for (const s of c) if (!ban.has(s)) { const ch = grow(s, ban); if (ch.length > b.length) b = ch; } return b; };
  let chain = longest(new Set());
  if (chain.length < 5) return null;
  // sahanlıkla ayrılmış ikinci kol
  for (let more = true; more;) {
    more = false;
    const add = longest(new Set(chain)); if (add.length < 3) break;
    const D = (r, s) => hyp(mid(r)[0] - mid(s)[0], mid(r)[1] - mid(s)[1]), E = [chain[0], chain[chain.length - 1]], F = [add[0], add[add.length - 1]];
    const opt = [[D(E[1], F[0]), 0], [D(E[1], F[1]), 1], [D(E[0], F[1]), 2], [D(E[0], F[0]), 3]].sort((a, b) => a[0] - b[0])[0];
    if (opt[0] > 2.4) break;
    const rev = [...add].reverse();
    chain = opt[1] === 0 ? [...chain, ...add] : opt[1] === 1 ? [...chain, ...rev] : opt[1] === 2 ? [...add, ...chain] : [...rev, ...chain]; more = true;
  }
  // çıkış yönü: ok ucu (küçük üçgen) hangi uca yakınsa merdiven oraya çıkar
  const small = raw.filter(s => s.L > 0.05 && s.L < 0.3), tips = [];
  for (const s of small) if (small.filter(t => t !== s && [t.a, t.b].some(p => hyp(p[0] - s.a[0], p[1] - s.a[1]) < 0.01 || hyp(p[0] - s.b[0], p[1] - s.b[1]) < 0.01)).length >= 2) tips.push(mid(s));
  if (tips.length) {
    const near = r => Math.min(...tips.map(t => hyp(t[0] - mid(r)[0], t[1] - mid(r)[1])));
    if (near(chain[0]) < near(chain[chain.length - 1])) chain.reverse();
  }
  const digits = chain.slice(1).map((r, i) => { const p = mid(chain[i]), q = mid(r); return [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2]; });
  return { n: chain.length, digits, risers: chain };          // son rıhtın üstü üst katın döşemesidir
}

/**
 * @returns {{n, digits, risers, cells}|null} n: rıht sayısı, digits: basamak ortaları, cells: [hücre, basamak no]
 *   basamak no 0 = kolların arasındaki boşluk (kova)
 */
export function findStair({ nums, lines, stairLines, wall, opening, W, H, ox, oz, RES }) {
  const near = nums.length ? lines : [];
  const byNum = fromNumbers(nums, near), byLine = stairLines.length ? fromLines(stairLines) : null;
  // ikisi de varsa: rıhtları eksik okunan numaralar yerine merdiven katmanının çizgileri kullanılır, yönü numaralar belirler
  let st = byNum;
  if (byLine && (!byNum || (!byNum.risers.every(Boolean) && Math.abs(byLine.n - byNum.n) <= 2))) {
    st = byLine;
    if (byNum) { const D = p => hyp(p[0] - byNum.digits[0][0], p[1] - byNum.digits[0][1]); if (D(st.digits[0]) > D(st.digits[st.digits.length - 1])) { st.digits.reverse(); st.risers.reverse(); } }
  }
  if (!st) return null;
  const { digits, risers } = st;
  // yalnızca merdivenin çevresi işlenir
  const xs = digits.map(p => p[0]), zs = digits.map(p => p[1]), PAD = 1.7;
  const X0 = Math.max(0, Math.floor((Math.min(...xs) - PAD - ox) / RES)), Y0 = Math.max(0, Math.floor((Math.min(...zs) - PAD - oz) / RES));
  const w = Math.min(W, Math.ceil((Math.max(...xs) + PAD - ox) / RES)) - X0, h = Math.min(H, Math.ceil((Math.max(...zs) + PAD - oz) / RES)) - Y0;
  const G = i => (Y0 + ((i / w) | 0)) * W + X0 + i % w, solid = i => wall[G(i)] || opening[G(i)];
  const label = byLines() || byDistance();
  // kova: karşılıklı iki kolun arasında kalan dar boşluk
  const reach = Math.round(0.7 / RES), well = [];
  for (let i = 0; i < w * h; i++) {
    if (label[i] || solid(i)) continue;
    const look = d => { for (let s = 1, c = i; s <= reach; s++) { c += d; if (c < 0 || c >= w * h || (Math.abs(d) === 1 && ((c / w) | 0) !== ((i / w) | 0))) return 0; if (solid(c)) return 0; if (label[c]) return label[c]; } return 0; };
    const l = look(-1), r = look(1), u = look(-w), b = look(w);
    if ((l && r && Math.abs(l - r) > 2) || (u && b && Math.abs(u - b) > 2)) well.push(i);
  }
  const cells = [];
  for (let i = 0; i < w * h; i++) if (label[i]) cells.push([G(i), label[i]]);
  // son rıhtın önü merdiven boşluğu değil, üst katta çıkılan sahanlıktır
  const end = risers.length === digits.length + 1 && risers[risers.length - 1], last = digits[digits.length - 1];
  const landing = c => {
    if (!end) return false; const mx = (end.a[0] + end.b[0]) / 2, mz = (end.a[1] + end.b[1]) / 2, len = hyp(end.b[0] - end.a[0], end.b[1] - end.a[1]);
    let nx = -(end.b[1] - end.a[1]) / len, nz = (end.b[0] - end.a[0]) / len; if ((mx - last[0]) * nx + (mz - last[1]) * nz < 0) { nx = -nx; nz = -nz; }
    const dx = ox + (c % W + 0.5) * RES - mx, dz = oz + (Math.floor(c / W) + 0.5) * RES - mz, along = dx * nx + dz * nz; return along > 0 && along < 1.3 && Math.abs(dx * nz - dz * nx) < len / 2 + 0.15;
  };
  for (const i of well) if (!landing(G(i))) cells.push([G(i), 0]);
  return { n: st.n, digits, risers: risers.every(Boolean) ? risers.map(r => [r.a, r.b]) : null, cells };

  // her basamak, rıht çizgileri ve limonluk arasında kalan alandır
  function byLines() {
    if (!risers.every(Boolean)) return null;
    const inBox = s => [s.a, s.b].every(([x, z]) => x > ox + X0 * RES && z > oz + Y0 * RES && x < ox + (X0 + w) * RES && z < oz + (Y0 + h) * RES);
    const crossesRiser = s => risers.some(r => { const c = cross(s.a, s.b, r.a, r.b); return c && c.t > 0.02 && c.t < 0.98 && c.u > 0.06 && c.u < 0.94; });
    const twin = s => risers.some(r => Math.abs(s.ux * r.uz - s.uz * r.ux) < 0.06 && hyp(mid(s)[0] - mid(r)[0], mid(s)[1] - mid(r)[1]) < 0.09 && s.L > r.L * 0.6);
    // yürüyüş çizgisi parça parça çizilmiş olabilir: rıhtı kesen parçaya uç uca bağlı olanlar da atılır
    const raw = (nums.length ? lines : stairLines).filter(inBox), drop = new Set(raw.filter(crossesRiser));
    for (let grew = true; grew;) {
      grew = false;
      for (const s of raw) if (!drop.has(s) && [s.a, s.b].some(p => digits.some(d => hyp(d[0] - p[0], d[1] - p[1]) < 0.6)) && [...drop].some(t => [t.a, t.b].some(p => hyp(p[0] - s.a[0], p[1] - s.a[1]) < 0.012 || hyp(p[0] - s.b[0], p[1] - s.b[1]) < 0.012))
        && !risers.some(r => [r.a, r.b].some(p => hyp(p[0] - s.a[0], p[1] - s.a[1]) < 0.04 || hyp(p[0] - s.b[0], p[1] - s.b[1]) < 0.04))) { drop.add(s); grew = true; }
    }
    const line = new Uint8Array(w * h);
    const plot = (s, ext) => {
      const n = Math.ceil((s.L + 2 * ext) / (RES * 0.3));
      for (let k = 0; k <= n; k++) {
        const u = -ext + (s.L + 2 * ext) * k / n, x = Math.floor((s.a[0] + s.ux * u - ox) / RES) - X0, y = Math.floor((s.a[1] + s.uz * u - oz) / RES) - Y0;
        if (x >= 0 && y >= 0 && x < w && y < h) line[y * w + x] = 1;
      }
    };
    for (const s of raw) if (!drop.has(s) && !twin(s)) plot(s, 0);
    for (const r of risers) plot(r, 0.05);
    const lab = new Uint8Array(w * h), max = Math.round(2.4 / (RES * RES)), sizes = [];
    for (let k = 0; k < digits.length; k++) {
      const cx = Math.floor((digits[k][0] - ox) / RES) - X0, cy = Math.floor((digits[k][1] - oz) / RES) - Y0;
      let s = -1;
      for (let r = 0; r <= 3 && s < 0; r++) for (let dy = -r; dy <= r && s < 0; dy++) for (let dx = -r; dx <= r; dx++) { const i = (cy + dy) * w + cx + dx; if (!line[i] && !lab[i] && !solid(i)) { s = i; break; } }
      if (s < 0) return null;
      const q = [s]; lab[s] = k + 1;
      for (let a = 0; a < q.length; a++) {
        const i = q[a], x = i % w; if (q.length > max) return null;                 // sızdı: çizgiler kapalı alan oluşturmuyor
        for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) if (j >= 0 && j < w * h && !lab[j] && !line[j] && !solid(j)) { lab[j] = k + 1; q.push(j); }
      }
      sizes.push(q.length);
    }
    const med = [...sizes].sort((a, b) => a - b)[sizes.length >> 1];
    if (med * RES * RES < 0.08 || sizes.some(s => s < med * 0.25)) return null;
    for (let it = 0; it < 4; it++) {                                                 // çizgi hücrelerini komşu basamağa kat
      const add = [];
      for (let i = w; i < w * h - w; i++) if (line[i] && !lab[i] && !solid(i)) { const v = lab[i - 1] || lab[i + 1] || lab[i - w] || lab[i + w]; if (v) add.push([i, v]); }
      for (const [i, v] of add) lab[i] = v;
    }
    return lab;
  }
  // yedek yol: çizgiler okunamazsa basamaklar numaraların çevresinden kurulur
  function byDistance() {
    const CAP = 0.15, half = 0.62, lab = new Uint8Array(w * h), n = digits.length;
    const dist = (x, z) => {
      let d = Infinity;
      for (let i = 1; i < n; i++) {
        const [ax, az] = digits[i - 1], [bx, bz] = digits[i], dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz || 1e-9, L = Math.sqrt(L2), raw = ((x - ax) * dx + (z - az) * dz) / L2;
        if ((i === 1 && raw < 0 && -raw * L > CAP) || (i === n - 1 && raw > 1 && (raw - 1) * L > CAP)) continue;
        const t = Math.max(0, Math.min(1, raw)); d = Math.min(d, hyp(x - ax - t * dx, z - az - t * dz));
      }
      return d;
    };
    const at = i => [ox + (X0 + i % w + 0.5) * RES, oz + (Y0 + ((i / w) | 0) + 0.5) * RES];
    const q = digits.map(p => (Math.floor((p[1] - oz) / RES) - Y0) * w + Math.floor((p[0] - ox) / RES) - X0).filter(i => !solid(i));
    q.forEach(i => (lab[i] = 1));
    for (let a = 0; a < q.length; a++) { const i = q[a], x = i % w; for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) if (j >= 0 && j < w * h && !lab[j] && !solid(j) && dist(...at(j)) <= half) { lab[j] = 1; q.push(j); } }
    for (const i of q) { const [x, z] = at(i); let bd = Infinity; digits.forEach((p, k) => { const d = hyp(p[0] - x, p[1] - z); if (d < bd) { bd = d; lab[i] = k + 1; } }); }
    return lab;
  }
}

// ───────── 3D ─────────
const RAIL = 0.9, TREAD = 0.04, NOSE = 0.025;

const V3 = (x, y, z) => new THREE.Vector3(x, y, z);
function rod(p, q, r, list) {
  const v = new THREE.Vector3().subVectors(q, p), len = v.length(); if (len < 0.004) return;
  const g = new THREE.CylinderGeometry(r, r, len, 8, 1); g.translate(0, len / 2, 0);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(V3(0, 1, 0), v.normalize())); g.translate(p.x, p.y, p.z); list.push(g);
}
const knob = (v, list) => { const g = new THREE.SphereGeometry(0.022, 10, 6); g.translate(v.x, v.y, v.z); list.push(g); };
function addMerged(list, mat, group) {
  if (!list.length) return null;
  const m = new THREE.Mesh(mergeGeometries(list, false), mat); m.castShadow = m.receiveShadow = true; group.add(m); list.forEach(g => g.dispose()); return m;
}

/** Üst katta merdiven boşluğunun korkuluğu: boşluk ile döşeme arasındaki sınır boyunca, merdiven küpeştesiyle aynı biçimde. */
export function buildVoidRail({ L, up, group, colBoxes, mats }) {
  const { W, Hh } = up, n = L.f.stair?.n ?? 0, next = new Map(), key = (x, y) => y * (W + 1) + x;
  const edge = (i, j, d) => {
    const c = j * W + i, v = c + d; if (!up.isStair(c) || !up.isFloor(v)) return false;
    const lc = L.cellAt(up.wx(i + 0.5), up.wz(j + 0.5)), k = lc >= 0 ? L.f.stairMask[lc] : -1;
    return k < n - 1 && !(up.climbs && up.f.stairMask[c] === 1);          // çıkılan yer ve bir üst kata başlanan basamak açık kalır
  };
  for (let j = 1; j < Hh - 1; j++) for (let i = 1; i < W - 1; i++) {
    if (edge(i, j, -W)) next.set(key(i, j), key(i + 1, j));
    if (edge(i, j, 1)) next.set(key(i + 1, j), key(i + 1, j + 1));
    if (edge(i, j, W)) next.set(key(i + 1, j + 1), key(i, j + 1));
    if (edge(i, j, -1)) next.set(key(i, j + 1), key(i, j));
  }
  const ends = new Set(next.values()), wood = [], metal = [], y0 = up.y0;
  const starts = [...next.keys()].filter(k => !ends.has(k));
  for (const s of [...starts, ...next.keys()]) {
    if (!next.has(s)) continue;
    const raw = [s]; for (let v = s; next.has(v);) { const q = next.get(v); next.delete(v); raw.push(q); v = q; }
    if (raw.length * 0.025 < 0.2) continue;
    const P = raw.map(k => [up.wx(k % (W + 1)), up.wz(Math.floor(k / (W + 1)))]), pts = simplifyLine(P, 0.03);
    // merdiven küpeştesinin üst ucuna bağlan
    const E = L.railEnd, D = p => E ? Math.hypot(p[0] - E.x, p[1] - E.z) : 9;
    if (E && D(pts[0]) < 0.45 && D(pts[0]) <= D(pts[pts.length - 1])) pts.unshift([E.x, E.z]); else if (E && D(pts[pts.length - 1]) < 0.45) pts.push([E.x, E.z]);
    pts.forEach(([x, z], i) => {
      const v = V3(x, y0 + RAIL, z); knob(v, wood); rod(V3(x, y0, z), v, 0.018, metal);
      if (!i) return;
      const [px, pz] = pts[i - 1], len = Math.hypot(x - px, z - pz), m = Math.max(1, Math.round(len / 0.12));
      rod(V3(px, y0 + RAIL, pz), v, 0.022, wood);
      for (let a = 1; a < m; a++) { const q = V3(px + (x - px) * a / m, y0, pz + (z - pz) * a / m); rod(q, V3(q.x, y0 + RAIL, q.z), 0.008, metal); }
      for (let a = 0; a < m; a++) { const x1 = px + (x - px) * a / m, x2 = px + (x - px) * (a + 1) / m, z1 = pz + (z - pz) * a / m, z2 = pz + (z - pz) * (a + 1) / m; colBoxes.push({ x1: Math.min(x1, x2) - 0.01, x2: Math.max(x1, x2) + 0.01, z1: Math.min(z1, z2) - 0.01, z2: Math.max(z1, z2) + 0.01, y1: y0, y2: y0 + RAIL + 0.1 }); }
    });
  }
  addMerged(wood, mats.walnut, group); addMerged(metal, mats.frame, group);
}
function simplifyLine(p, tol) {
  if (p.length < 3) return p;
  const [ax, az] = p[0], [bx, bz] = p[p.length - 1], L = Math.hypot(bx - ax, bz - az) || 1e-9; let md = 0, mi = 0;
  for (let i = 1; i < p.length - 1; i++) { const d = Math.abs((p[i][0] - ax) * (bz - az) - (p[i][1] - az) * (bx - ax)) / L; if (d > md) { md = d; mi = i; } }
  return md <= tol ? [p[0], p[p.length - 1]] : [...simplifyLine(p.slice(0, mi + 1), tol).slice(0, -1), ...simplifyLine(p.slice(mi), tol)];
}

/** Bir katın merdivenini kurar. maxTop: bu kottan yüksek basamak kurulmaz (üstünde kat yoksa tavan). */
export function buildStair({ L, FH, group, floorMeshes, colBoxes, mats, maxTop = Infinity }) {
  const { f, li, W, Hh, y0, wx, wz } = L, st = f.stair, n = st.n, rise = FH / n;
  const body = [], treads = [], wood = [], metal = [];
  const R = st.risers?.map(([a, b]) => [[a[0] + f.shift[0], a[1] + f.shift[1]], [b[0] + f.shift[0], b[1] + f.shift[1]]]);
  const C = st.digits.map(p => [p[0] + f.shift[0], p[1] + f.shift[1]]);
  const mask = new Uint8Array(W * Hh);
  const slab = (poly, holes, y1, y2, list) => {
    const S = new THREE.Shape(poly.map(([x, z]) => new THREE.Vector2(x, -z)));
    for (const h of holes) S.holes.push(new THREE.Path(h.map(([x, z]) => new THREE.Vector2(x, -z))));
    const g = new THREE.ExtrudeGeometry(S, { depth: y2 - y1, bevelEnabled: false }); g.rotateX(-Math.PI / 2); g.translate(0, y1, 0); list.push(g);
  };
  let last = 0;
  for (let k = 1; k <= C.length; k++) {
    const top = y0 + k * rise; if (top > maxTop) break;
    last = k;
    for (let i = 0; i < W * Hh; i++) mask[i] = f.stairMask[i] === k ? 1 : 0;
    for (const r of maskRegions(W, Hh, mask)) {
      const P = l => simplifyLoop(l, 1.1).map(([x, y]) => [wx(x), wz(y)]), outer = P(r.outer), holes = r.holes.map(P);
      if (outer.length < 3) continue;
      slab(outer, holes, li === 0 ? y0 : top - rise - 0.16, top - TREAD, body);
      // basamağın ön kenarı rıhtın biraz önüne taşar (burun)
      let nosed = outer;
      if (R) {
        const s = seg(...R[k - 1]), side = Math.sign((C[k - 1][0] - s.a[0]) * -s.uz + (C[k - 1][1] - s.a[1]) * s.ux) || 1;
        nosed = outer.map(([x, z]) => Math.abs((x - s.a[0]) * -s.uz + (z - s.a[1]) * s.ux) < 0.045 ? [x + s.uz * side * NOSE, z - s.ux * side * NOSE] : [x, z]);
      }
      slab(nosed, holes, top - TREAD, top, treads);
    }
  }
  if (R) {
    // küpeşte: rıht uçlarının duvara değmediği taraf açık taraftır
    const nearWall = ([x, z]) => { const r = 6; for (let dy = -r; dy <= r; dy += 2) for (let dx = -r; dx <= r; dx += 2) { const i = L.cellAt(x + dx * 0.025, z + dy * 0.025); if (i >= 0 && f.wall[i]) return true; } return false; };
    const sides = [[], []];
    R.forEach(([a, b], k) => {
      const m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], q = C[Math.min(k, C.length - 1)], p = C[Math.max(0, k - 1)], d = k === 0 ? [q[0] - m[0], q[1] - m[1]] : k >= C.length ? [m[0] - p[0], m[1] - p[1]] : [q[0] - p[0], q[1] - p[1]];
      const left = (a[0] - m[0]) * d[1] - (a[1] - m[1]) * d[0] > 0;
      const into = p2 => { const e = left === (p2 === a) ? 1 : -1; const u = seg(p2, m); return [p2[0] + u.ux * 0.035, p2[1] + u.uz * 0.035, e]; };
      sides[0].push({ p: into(left ? a : b), w: nearWall(left ? a : b), k }); sides[1].push({ p: into(left ? b : a), w: nearWall(left ? b : a), k });
    });
    for (const sd of sides) {
      if (sd.filter(e => e.w).length > sd.length * 0.4) continue;
      const run = sd.filter(e => !e.w && e.k <= last), pts = [];
      for (const e of run) {
        const y = y0 + Math.min(e.k + 1, n) * rise, v = V3(e.p[0], y + RAIL, e.p[1]);
        rod(V3(v.x, y - (e.k ? TREAD : 0), v.z), v, e === run[0] || e === run[run.length - 1] ? 0.018 : 0.008, metal);
        pts.push(v);
      }
      for (let i = 1; i < pts.length; i++) {
        const a = pts[i - 1], b = pts[i];
        rod(a, b, 0.022, wood);
        if (hyp(b.x - a.x, b.z - a.z) > 0.16) { const m = a.clone().lerp(b, 0.5), ky = y0 + (run[i - 1].k + 1) * rise; rod(V3(m.x, ky, m.z), m, 0.008, metal); }
        colBoxes.push({ x1: Math.min(a.x, b.x) - 0.01, x2: Math.max(a.x, b.x) + 0.01, z1: Math.min(a.z, b.z) - 0.01, z2: Math.max(a.z, b.z) + 0.01, y1: Math.min(a.y, b.y) - RAIL, y2: Math.max(a.y, b.y) });
      }
      for (const v of pts) knob(v, wood);
      if (run.length && run[run.length - 1].k === R.length - 1) L.railEnd = pts[pts.length - 1];
    }
  }
  for (const [list, mat, pick] of [[body, mats.wall], [treads, mats.oak, true], [wood, mats.walnut], [metal, mats.frame]]) {
    const m = addMerged(list, mat, group); if (m && pick) floorMeshes.push(m);
  }
  L.rise = rise; L.lastStep = last;
}
