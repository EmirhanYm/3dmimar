// Katmansız PDF (tarayıcıdan ya da "PDF olarak yazdır" ile alınmış): duvar, kapı, pencere, eşya ve oda adları
// katman adından değil çizimin kendisinden tanınır; sonuç, çözümlemenin beklediği katman adlarıyla geri verilir.
import { PLAN, NOPLAN, up } from './layers.js';

const hyp = Math.hypot;
const boxOf = pts => { const b = { x0: 1e9, y0: 1e9, x1: -1e9, y1: -1e9 }; for (const [x, y] of pts) { b.x0 = Math.min(b.x0, x); b.y0 = Math.min(b.y0, y); b.x1 = Math.max(b.x1, x); b.y1 = Math.max(b.y1, y); } return b; };
const join = (a, b) => ({ x0: Math.min(a.x0, b.x0), y0: Math.min(a.y0, b.y0), x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1) });
const gapOf = (a, b) => Math.max(a.x0 - b.x1, b.x0 - a.x1, a.y0 - b.y1, b.y0 - a.y1, 0);
const inPoly = (x, y, pts) => { let c = false; for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) { const [xi, yi] = pts[i], [xj, yj] = pts[j]; if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c; } return c; };
const NUM = /^\d{1,5}([.,]\d+)?$/, AREA = /\d+([.,]\d+)?\s*m\s*(²|2)/i;
const ROOM = /salon|oturma|ya[şs]am|mutfak|yatak|oda|banyo|wc|du[şs]|lavabo|hol|antre|koridor|teras|balkon|giri[şs]|kiler|depo|[çc]al[ıi][şs]ma|yemek|[çc]ama[şs]|ofis|gara[jg]|room|kitchen|bath|hall|living/iu;

// harf harf yazılmış metinleri satırlara birleştir
export function mergeTexts(texts) {
  const out = [];
  for (const t of texts) {
    const l = out[out.length - 1], dx = Math.cos(t.rot), dy = Math.sin(t.rot);
    if (l && l.layer === t.layer && Math.abs(l.rot - t.rot) < 0.02 && Math.abs(l.size - t.size) < 0.1 * t.size) {
      const u = (t.x - l.ex) * dx + (t.y - l.ey) * dy, v = Math.abs((t.y - l.ey) * dx - (t.x - l.ex) * dy);
      const gap = u - l.last;                                    // önceki parçanın bitişinden bu yazının başına
      if (v < 0.15 * t.size && gap > -0.3 * t.size && gap < 0.6 * t.size) { l.s += (gap > 0.14 * t.size ? ' ' : '') + t.s; l.ex = t.x; l.ey = t.y; l.last = t.adv; continue; }
    }
    out.push({ ...t, ex: t.x, ey: t.y, last: t.adv });
  }
  return out;
}

/** @param detectScale (page) => {cmPerPt,votes,total}|null */
export function inferLayers(page, detectScale) {
  const texts = mergeTexts(page.texts), titles = texts.map(t => up(t.s)).filter(s => s.length <= 60);
  const title = titles.find(s => PLAN.test(s) && !NOPLAN.test(s));
  const other = titles.find(s => NOPLAN.test(s));
  if (!title && other) { const e = new Error(`“${texts.find(t => up(t.s) === other).s}” kat planı değil, atlandı.`); e.skip = true; throw e; }

  const P = page.paths.map(p => ({ ...p, layer: null, b: boxOf(p.pts) })), T = texts.map(t => ({ ...t, layer: null }));
  // ölçek: ölçü yazıları; "1/50" yazısı varsa birimi (m, cm, mm) onunla doğrula
  let sc = detectScale({ ...page, texts: T });
  const r = texts.map(t => t.s.match(/(?:^|[^\d])1\s*[/:]\s*(20|25|50|75|100|125|200)(?!\d)/)).find(Boolean), hint = r ? 2.54 / 72 * +r[1] : null;
  if (sc && hint) { const k = [1, 100, 0.1, 10].find(k => Math.abs(sc.cmPerPt * k / hint - 1) < 0.06); if (k) sc = { ...sc, cmPerPt: sc.cmPerPt * k }; }
  // ölçü çizgisi tiklerden dışarı taşabilir: gerçek ölçü uçtaki iki tikin arasıdır
  const ticked = sc && tickScale(sc.cmPerPt); if (ticked) sc = { ...sc, cmPerPt: ticked };
  if (sc && hint && Math.abs(sc.cmPerPt / hint - 1) < 0.03) sc = { ...sc, cmPerPt: hint };
  if (!sc && hint) sc = { cmPerPt: hint, votes: 0, total: 0 };
  if (!sc) throw new Error('Ölçek bulunamadı: planda ölçü yazısı ve ölçü çizgisi eşleşmedi.');
  const cm = 1 / sc.cmPerPt;                                              // 1 cm kaç PDF noktası
  const pageBox = b => b.x1 - b.x0 > page.width * 0.8 || b.y1 - b.y0 > page.height * 0.9;
  const labels = T.filter(t => AREA.test(t.s) || (ROOM.test(t.s) && t.s.length < 25)).map(t => [t.x, t.y]);
  const labelsIn = b => labels.filter(([x, y]) => x > b.x0 && x < b.x1 && y > b.y0 && y < b.y1).length;

  const walls = findWalls();
  if (!walls) throw new Error('Bu PDF\'te katman bilgisi yok ve duvarlar çizimden de ayırt edilemedi. Planı DWG olarak ya da katmanlarıyla dışa aktarılmış PDF olarak yükleyin.');
  const { shapes, B } = walls;
  const inWall = (x, y) => shapes.some(s => x >= s.b.x0 && x <= s.b.x1 && y >= s.b.y0 && y <= s.b.y1 && s.subs.reduce((c, q) => c !== inPoly(x, y, q), false));
  const nearWall = (x, y, d) => { for (let r = 0; r <= d; r += 3 * cm) for (let a = 0; a < 6.28; a += 0.52) if (inWall(x + r * Math.cos(a), y + r * Math.sin(a))) return true; return false; };
  // noktadan geçen duvarın (dx,dy) yönündeki kalınlığı 60 cm'den az mı
  const thinAt = (x, y, dx, dy) => { let n = 0; for (const s of [-1, 1]) for (let r = 2 * cm; r < 62 * cm; r += 3 * cm) { if (!inWall(x + s * r * dx, y + s * r * dy)) break; n += 3; } return n < 60; };

  // ── ölçü çizgileri: üzerinde sayı yazan çizgi ve onunla aynı boyamadaki tikler
  const dimGroups = new Set();
  for (const t of T) {
    if (!NUM.test(t.s)) continue;
    const dx = Math.cos(t.rot), dy = Math.sin(t.rot), w = t.s.length * t.size * 0.55, cx = t.x + dx * w / 2 - dy * t.size * 0.35, cy = t.y + dy * w / 2 + dx * t.size * 0.35;
    for (const p of P) {
      if (p.layer || p.fill || p.pts.length !== 2) continue;
      const [a, b] = p.pts, L = hyp(b[0] - a[0], b[1] - a[1]), ux = (b[0] - a[0]) / L, uy = (b[1] - a[1]) / L, al = (cx - a[0]) * ux + (cy - a[1]) * uy;
      if (Math.abs(ux * dy - uy * dx) > 0.03 || al < 0 || al > L || Math.abs((cx - a[0]) * uy - (cy - a[1]) * ux) > t.size * 1.6 || Math.abs(L * sc.cmPerPt / parseFloat(t.s.replace(',', '.')) - 1) > 0.25) continue;
      t.layer = 'olcu'; p.layer = 'olcu'; dimGroups.add(p.group);
    }
  }
  for (const p of P) if (!p.layer && dimGroups.has(p.group)) p.layer = 'olcu';

  // ── kapılar: menteşesi duvarda olan çeyrek daire ve kanadı
  const doors = [];
  for (const { pts, src } of arcs()) {
    let run = [pts[0]]; const runs = [run];
    for (let i = 1; i < pts.length; i++) { if (hyp(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]) > 45 * cm) runs.push(run = []); run.push(pts[i]); }
    for (const q of runs) {
      if (q.length < 5) continue; const a = q[0], m = q[q.length >> 1], b = q[q.length - 1], c = circle(a, m, b); if (!c || c.r < 50 * cm || c.r > 140 * cm) continue;
      if (q.some(v => Math.abs(hyp(v[0] - c.x, v[1] - c.y) - c.r) > 0.04 * c.r)) continue;
      const sweep = Math.acos(Math.max(-1, Math.min(1, ((a[0] - c.x) * (b[0] - c.x) + (a[1] - c.y) * (b[1] - c.y)) / c.r / c.r)));
      if (sweep < 0.9 || sweep > 2.2 || !nearWall(c.x, c.y, 15 * cm)) continue;
      src.forEach(p => (p.layer = 'kapi')); doors.push({ c, ends: [a, b] }); break;
    }
  }
  for (const p of P) if (!p.layer && !p.fill && !p.curve && p.pts.length <= 6) for (const { c, ends } of doors) {
    const D = (v, x, y) => hyp(v[0] - x, v[1] - y), tol = 8 * cm;
    if (p.pts.some(v => D(v, c.x, c.y) < tol) && ends.some(e => p.pts.some(v => D(v, ...e) < tol)) && p.pts.every(v => D(v, c.x, c.y) < c.r + tol)) { p.layer = 'kapi'; break; }
  }

  // ── pencereler: iki duvar parçasını birbirine bağlayan, duvar kalınlığı içinde kalan çizgi ve çerçeveler
  for (const p of P) {
    if (p.layer || p.fill || p.curve || p.pts.length > 6 || pageBox(p.b)) continue;
    const w = p.b.x1 - p.b.x0, h = p.b.y1 - p.b.y0; let a, b;
    if (p.pts.length === 2) [a, b] = p.pts;
    else if (Math.min(w, h) > 45 * cm) continue;
    else [a, b] = w > h ? [[p.b.x0, (p.b.y0 + p.b.y1) / 2], [p.b.x1, (p.b.y0 + p.b.y1) / 2]] : [[(p.b.x0 + p.b.x1) / 2, p.b.y0], [(p.b.x0 + p.b.x1) / 2, p.b.y1]];
    const L = hyp(b[0] - a[0], b[1] - a[1]); if (L < 30 * cm || L > 600 * cm) continue;
    const ux = (b[0] - a[0]) / L, uy = (b[1] - a[1]) / L, e = 4 * cm, A = [a[0] - ux * e, a[1] - uy * e], C = [b[0] + ux * e, b[1] + uy * e];
    if (inWall((a[0] + b[0]) / 2, (a[1] + b[1]) / 2) || !inWall(...A) || !inWall(...C)) continue;
    if (thinAt(...A, -uy, ux) && thinAt(...C, -uy, ux)) p.layer = 'pencere';
  }

  // ── merdiven: eşit aralıklı, eşit boylu en az beş paralel çizgi
  const lines = P.filter(p => !p.layer && !p.fill && p.pts.length === 2).map(p => { const [a, b] = p.pts, L = hyp(b[0] - a[0], b[1] - a[1]); return { p, L, ux: (b[0] - a[0]) / L, uy: (b[1] - a[1]) / L, x: (a[0] + b[0]) / 2, y: (a[1] + b[1]) / 2 }; }).filter(s => s.L > 65 * cm && s.L < 220 * cm && s.x > B.x0 && s.x < B.x1 && s.y > B.y0 && s.y < B.y1);
  const next = s => lines.filter(t => t !== s && Math.abs(s.ux * t.uy - s.uy * t.ux) < 0.03 && Math.abs(t.L - s.L) < 0.12 * s.L && Math.abs((t.x - s.x) * s.ux + (t.y - s.y) * s.uy) < 10 * cm).filter(t => { const d = Math.abs((t.x - s.x) * s.uy - (t.y - s.y) * s.ux); return d > 21 * cm && d < 36 * cm; });
  const seen = new Set();
  for (const s of lines) { if (seen.has(s)) continue; const c = [s]; seen.add(s); for (let i = 0; i < c.length; i++) for (const t of next(c[i])) if (!seen.has(t)) { seen.add(t); c.push(t); } if (c.length >= 5) c.forEach(t => (t.p.layer = 'merdiven')); }

  // ── eşya: binanın içinde kalan öbür şekiller (kesit çizgisi gibi dışarı taşanlar ve ince dolgular değil)
  const thinFill = p => p.fill && Math.min(p.b.x1 - p.b.x0, p.b.y1 - p.b.y0) < 4 * cm;
  const inside = b => b.x0 > B.x0 - cm && b.x1 < B.x1 + cm && b.y0 > B.y0 - cm && b.y1 < B.y1 + cm;
  const outGroup = new Set(P.filter(p => !p.layer && !inside(p.b)).map(p => p.group));
  for (const p of P) if (!p.layer && !thinFill(p)) { if (inside(p.b) && !outGroup.has(p.group)) p.layer = 'tefris'; } else if (thinFill(p) && !p.layer) p.layer = 'cerceve';

  // ── yazılar: alan yazısı ve ona en yakın ad, oda; bina dışındakiler pafta
  const inB = t => t.x > B.x0 && t.x < B.x1 && t.y > B.y0 && t.y < B.y1;
  const word = t => /\p{L}{2,}/u.test(t.s) && !(PLAN.test(up(t.s)) && !ROOM.test(t.s)) && !/PLANI?\b/.test(up(t.s)) && !AREA.test(t.s) && !/:/.test(t.s);
  const mid = t => { const w = t.s.length * t.size * 0.55; return [t.x + Math.cos(t.rot) * w / 2, t.y + Math.sin(t.rot) * w / 2]; };
  for (const t of T) if (AREA.test(t.s) && inB(t)) {
    t.layer = 'mahal'; let best = null, bd = 110 * cm; const m = mid(t);
    for (const n of T) if (!n.layer && word(n)) { const q = mid(n), d = hyp(q[0] - m[0], q[1] - m[1]); if (d < bd) { bd = d; best = n; } }
    if (best) best.layer = 'mahal';
  }
  for (const t of T) if (!t.layer) t.layer = inB(t) ? (word(t) && ROOM.test(t.s) && t.s.length < 25 ? 'mahal' : null) : NUM.test(t.s) ? 'olcu' : 'cerceve';

  const label = title ? texts.find(t => up(t.s) === title).s.replace(/\s*Pafta.*$/iu, '') : undefined;
  return { page: { ...page, paths: P, texts: T, layers: [...new Set([...P, ...T].map(o => o.layer).filter(Boolean))], title: label, layerless: true }, sc };

  // yay adayları: çok noktalı yollar ve uç uca eklenmiş kısa çizgilerden kurulan zincirler
  function arcs() {
    const out = [], short = [], key = (x, y) => Math.round(x / cm) + ',' + Math.round(y / cm), ends = new Map();
    for (const p of P) {
      if (p.layer || p.fill) continue;
      if (p.pts.length >= 5) out.push({ pts: p.pts, src: [p] });
      else if (hyp(p.b.x1 - p.b.x0, p.b.y1 - p.b.y0) < 30 * cm) short.push(p);
    }
    for (const p of short) for (const v of [p.pts[0], p.pts[p.pts.length - 1]]) { const k = key(...v); if (!ends.has(k)) ends.set(k, []); ends.get(k).push(p); }
    const at = v => { const x = Math.round(v[0] / cm), y = Math.round(v[1] / cm), r = []; for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) r.push(...(ends.get((x + i) + ',' + (y + j)) || [])); return r; };
    const used = new Set();
    for (const s of short) {
      if (used.has(s)) continue; used.add(s); let pts = s.pts.slice(); const src = [s];
      for (let side = 0; side < 2; side++, pts.reverse()) for (let n = 0; n < 80; n++) {
        const e = pts[pts.length - 1], q = pts[pts.length - 2], a0 = Math.atan2(e[1] - q[1], e[0] - q[0]); let best = null, bd = 0.6;     // dönüş en çok ≈ 34°
        for (const t of at(e)) { if (used.has(t)) continue; const v = hyp(t.pts[0][0] - e[0], t.pts[0][1] - e[1]) < 1.5 * cm ? t.pts : t.pts.slice().reverse(); if (hyp(v[0][0] - e[0], v[0][1] - e[1]) >= 1.5 * cm) continue; const d = Math.abs(Math.atan2(Math.sin(Math.atan2(v[1][1] - v[0][1], v[1][0] - v[0][0]) - a0), Math.cos(Math.atan2(v[1][1] - v[0][1], v[1][0] - v[0][0]) - a0))); if (d < bd) { bd = d; best = { t, v }; } }
        if (!best) break; used.add(best.t); src.push(best.t); pts.push(...best.v.slice(1));
      }
      if (pts.length >= 5) out.push({ pts, src });
    }
    return out;
  }
  function tickScale(c0) {
    const by = new Map(), rs = []; for (const p of P) if (!p.fill && p.pts.length === 2) { if (!by.has(p.group)) by.set(p.group, []); by.get(p.group).push(p); }
    for (const g of by.values()) {
      if (g.length < 3) continue; const len = p => hyp(p.pts[1][0] - p.pts[0][0], p.pts[1][1] - p.pts[0][1]), m = g.reduce((a, b) => len(b) > len(a) ? b : a), [a, b] = m.pts, L = len(m), ux = (b[0] - a[0]) / L, uy = (b[1] - a[1]) / L;
      const at = g.filter(p => p !== m && Math.abs((p.pts[1][0] - p.pts[0][0]) * ux + (p.pts[1][1] - p.pts[0][1]) * uy) < 0.1 * len(p)).map(p => ((p.pts[0][0] + p.pts[1][0]) / 2 - a[0]) * ux + ((p.pts[0][1] + p.pts[1][1]) / 2 - a[1]) * uy);
      if (at.length < 2) continue; const d = Math.max(...at) - Math.min(...at);
      for (const t of T) { const v = parseFloat(t.s.replace(',', '.')); if (!NUM.test(t.s) || hyp(t.x - (a[0] + b[0]) / 2, t.y - (a[1] + b[1]) / 2) > L / 2 + t.size * 2) continue; if (Math.abs(v / d / c0 - 1) < 0.2 || Math.abs(v * 100 / d / c0 - 1) < 0.2) rs.push(Math.abs(v / d / c0 - 1) < 0.2 ? v / d : v * 100 / d); }
    }
    rs.sort((a, b) => a - b); return rs.length >= 3 ? rs[rs.length >> 1] : null;
  }
  /* ── duvarlar ── */
  function findWalls() {
    const groups = new Map(); for (const p of P) if (!pageBox(p.b)) { if (!groups.has(p.group)) groups.set(p.group, []); groups.get(p.group).push(p); }
    // A) dolgulu ya da taramalı duvar: şerit kalınlığı (2·alan/çevre) 6–60 cm olan dolgular
    const fills = new Map();
    for (const g of groups.values()) {
      const f = g[0]; if (!f.fill || g.some(p => p.curve) || (!f.pattern && lum(f.color) > 0.93)) continue;
      let area = 0, per = 0;
      for (const p of g) { let a = 0; for (let i = 0; i < p.pts.length; i++) { const u = p.pts[i], v = p.pts[(i + 1) % p.pts.length]; a += u[0] * v[1] - v[0] * u[1]; per += hyp(v[0] - u[0], v[1] - u[1]); } const hole = g.some(q => q !== p && q.b.x0 <= p.b.x0 && q.b.x1 >= p.b.x1 && q.b.y0 <= p.b.y0 && q.b.y1 >= p.b.y1 && inPoly(...p.pts[0], q.pts)); area += (hole ? -1 : 1) * Math.abs(a) / 2; }
      const th = 2 * area / per / cm; if (th < 5 || th > 60) continue;
      const key = f.pattern ? 'desen' : f.color, s = { paths: g, subs: g.map(p => p.pts), b: g.map(p => p.b).reduce(join), len: per / 2 / cm, dark: f.pattern || lum(f.color) < 0.55 };
      if (!fills.has(key)) fills.set(key, []); fills.get(key).push(s);
    }
    let best = null;
    for (const list of fills.values()) { const c = cluster(list); if (c && (!best || c.score > best.score)) best = c; }
    if (best) {
      // başka dolguyla çizilmiş kolon ve perdeler: duvara değen koyu dolgular
      for (const list of fills.values()) for (const s of list) if (s.dark && !best.list.includes(s) && best.list.some(w => gapOf(w.b, s.b) < 3 * cm)) best.list.push(s);
      return done(best.list);
    }
    // B) dolgusuz duvar: aynı kalem kalınlığı ve rengiyle çizilmiş, 7–45 cm aralıklı paralel çizgi çiftleri
    const pens = new Map();
    for (const p of P) if (!p.fill && !p.curve && !pageBox(p.b)) { const k = p.lw.toFixed(2) + (p.stroke ?? ''); if (!pens.has(k)) pens.set(k, []); pens.get(k).push(p); }
    const penQuads = [], maxLw = Math.max(...[...pens.values()].map(v => v[0].lw));
    for (const list of pens.values()) {
      const segs = []; for (const p of list) for (let i = 1; i < p.pts.length; i++) { const a = p.pts[i - 1], b = p.pts[i], L = hyp(b[0] - a[0], b[1] - a[1]); if (L > 12 * cm) segs.push({ p, a, L, ux: (b[0] - a[0]) / L, uy: (b[1] - a[1]) / L, hit: 0 }); }
      if (segs.length > 6000) continue;
      const quads = [];
      for (let i = 0; i < segs.length; i++) for (let j = i + 1; j < segs.length; j++) {
        const s = segs[i], t = segs[j]; if (Math.abs(s.ux * t.uy - s.uy * t.ux) > 0.03) continue;
        const dx = t.a[0] - s.a[0], dy = t.a[1] - s.a[1], off = dy * s.ux - dx * s.uy, d = Math.abs(off) / cm; if (d < 7 || d > 45) continue;
        const t0 = dx * s.ux + dy * s.uy, t1 = t0 + (s.ux * t.ux + s.uy * t.uy) * t.L, lo = Math.max(0, Math.min(t0, t1)), hi = Math.min(s.L, Math.max(t0, t1)); if (hi - lo < Math.max(25 * cm, 1.2 * Math.abs(off))) continue;
        s.hit += hi - lo; t.hit += hi - lo;
        const pt = (u, v) => [s.a[0] + s.ux * u - s.uy * v, s.a[1] + s.uy * u + s.ux * v], q = [pt(lo, 0), pt(hi, 0), pt(hi, off), pt(lo, off)];
        quads.push({ paths: [s.p, t.p], subs: [q], b: boxOf(q), len: (hi - lo) / cm });
      }
      const total = segs.reduce((x, s) => x + s.L, 0), paired = segs.reduce((x, s) => x + Math.min(s.hit, s.L), 0), c = cluster(quads); penQuads.push({ lw: list[0].lw, quads }); if (!c) continue;
      // duvar kalın kalemle ve uzun çiftler hâlinde çizilir; eşya çizgisi çoktur ama kısa ve incedir
      const len = c.list.reduce((x, s) => x + s.len, 0), mean = c.list.reduce((x, s) => x + s.len * s.len, 0) / len;
      c.score = Math.min(len, 6000) / 6000 * (0.2 + labelsIn(c.list.map(s => s.b).reduce(join))) * (paired / total) ** 2 * (list[0].lw / maxLw) ** 2 * Math.min(mean, 300) / 300; c.lw = list[0].lw;
      if (!best || c.score > best.score) best = c;
    }
    if (!best) return null;
    // daha kalın kalemle çizilmiş kolon ve perdeler
    for (const { lw, quads } of penQuads) if (lw > best.lw * 1.05) for (const s of quads) if (best.list.some(w => gapOf(w.b, s.b) < 3 * cm)) best.list.push(s);
    return done(best.list);
  }
  function done(list) {
    // aynı duvarın hem dolgusu hem dış çizgisi olabilir: duvar şekliyle çakışan çizgiler de duvardır
    for (const s of list) for (const p of s.paths) p.layer = 'duvar';
    const same = (a, b) => Math.abs(a.x0 - b.x0) + Math.abs(a.x1 - b.x1) + Math.abs(a.y0 - b.y0) + Math.abs(a.y1 - b.y1) < 4 * cm;
    for (const p of P) if (!p.layer && !p.fill && p.closed && list.some(s => same(s.b, p.b))) p.layer = 'duvar';
    return { shapes: list, B: list.map(s => s.b).reduce(join) };
  }
  // birbirine 2.5 m'den yakın parçalar tek bina; oda yazısı en çok olan küme seçilir
  function cluster(list) {
    const seen = new Set(); let best = null;
    for (const s of list) {
      if (seen.has(s)) continue; const c = [s]; seen.add(s);
      for (let i = 0; i < c.length; i++) for (const t of list) if (!seen.has(t) && gapOf(c[i].b, t.b) < 250 * cm) { seen.add(t); c.push(t); }
      const b = c.map(s => s.b).reduce(join), len = c.reduce((x, s) => x + s.len, 0);
      if (len < 800 || Math.min(b.x1 - b.x0, b.y1 - b.y0) < 250 * cm) continue;
      const score = len * (0.2 + labelsIn(b)); if (!best || score > best.score) best = { list: c, score };
    }
    return best;
  }
}
const lum = c => { const m = /^#(..)(..)(..)/.exec(c ?? '#000000'); return m ? (0.3 * parseInt(m[1], 16) + 0.59 * parseInt(m[2], 16) + 0.11 * parseInt(m[3], 16)) / 255 : 0; };
function circle(a, m, b) {
  const d = 2 * (a[0] * (m[1] - b[1]) + m[0] * (b[1] - a[1]) + b[0] * (a[1] - m[1])); if (Math.abs(d) < 1e-6) return null;
  const A = a[0] ** 2 + a[1] ** 2, M = m[0] ** 2 + m[1] ** 2, B = b[0] ** 2 + b[1] ** 2, x = (A * (m[1] - b[1]) + M * (b[1] - a[1]) + B * (a[1] - m[1])) / d, y = (A * (b[0] - m[0]) + M * (a[0] - b[0]) + B * (m[0] - a[0])) / d;
  return { x, y, r: hyp(a[0] - x, a[1] - y) };
}
