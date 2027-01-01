// DWG içeriğini (LibreDWG çıktısı) kat planı sayfalarına çevirir. Çıktı biçimi PDF okuyucuyla aynıdır:
// { layers, paths, texts } ve ek olarak mPerUnit (çizim birimi), title (paftadaki başlık), kot.
// Bir DWG'de çoğu zaman bütün proje yan yana durur (planlar, kesitler, görünüşler); burada yalnızca kat planları ayrılır.
import { classifyLayer, PLAN, NOPLAN, up } from './layers.js';

/* ───────── çizim öğelerini çizgi ve yazıya indir ───────── */
const mul = (m, n) => [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3], m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]];
const at = (m, x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
const arcPts = (c, r, a0, a1) => { while (a1 <= a0) a1 += Math.PI * 2; const n = Math.max(4, Math.ceil((a1 - a0) / 0.2)), out = []; for (let i = 0; i <= n; i++) { const a = a0 + (a1 - a0) * i / n; out.push([c.x + r * Math.cos(a), c.y + r * Math.sin(a)]); } return out; };
function bulgeArc(p, q, b) {
  const dx = q.x - p.x, dy = q.y - p.y, d = Math.hypot(dx, dy); if (!d) return [];
  const th = 4 * Math.atan(b), r = d / 2 / Math.sin(th / 2), h = r * Math.cos(th / 2), cx = (p.x + q.x) / 2 - dy / d * h, cy = (p.y + q.y) / 2 + dx / d * h;
  const a0 = Math.atan2(p.y - cy, p.x - cx), n = Math.max(2, Math.ceil(Math.abs(th) / 0.25)), out = [];
  for (let i = 1; i < n; i++) { const a = a0 + th * i / n; out.push([cx + Math.abs(r) * Math.cos(a), cy + Math.abs(r) * Math.sin(a)]); }
  return out;
}
/** MTEXT biçim kodlarını temizler, satırlara böler. */
export function cleanText(s) {
  return String(s ?? '').replace(/\\U\+([0-9A-F]{4})/gi, (_, h) => String.fromCharCode(parseInt(h, 16))).replace(/%%178/g, '²').replace(/%%[cC]/g, 'Ø').replace(/%%[dDpP]/g, '').replace(/%%[uUoO]/g, '')
    .replace(/\\S([^;^/#]*)[\^/#]([^;]*);/g, '$1$2').replace(/\\~/g, ' ').replace(/\\P/g, '\n').replace(/\\[LlOoKkNX]/g, '').replace(/\\[ACcFfHTQWp][^;]*;/g, '').replace(/\\([\\{}])/g, '$1').replace(/[{}]/g, '')
    .split('\n').map(l => l.replace(/\s+/g, ' ').trim()).filter(Boolean);
}

export function flatten(db) {
  const blocks = new Map(db.tables.BLOCK_RECORD.entries.map(b => [b.name.toUpperCase(), b]));
  const hidden = new Set((db.tables.LAYER?.entries || []).filter(l => l.off || l.frozen).map(l => l.name));
  const paths = [], texts = [];
  let group = 0;
  const visit = (list, m, parent, depth) => {
    for (const e of list) {
      if (e.isVisible === false) continue;
      const layer = e.layer === '0' && parent ? parent : e.layer; if (hidden.has(layer)) continue;
      const M = e.extrusionDirection?.z < 0 ? mul(m, [-1, 0, 0, 1, 0, 0]) : m;            // ters bakan (aynalı) öğe
      const add = (pts, closed, curve) => { if (pts.length > 1 && pts.every(p => Number.isFinite(p[0]) && Number.isFinite(p[1]))) paths.push({ pts: pts.map(p => at(M, p[0], p[1])), closed, curve, layer, fill: false, group: ++group }); };
      const text = (s, p, h, rot, w, attach) => {
        const lines = cleanText(s); if (!lines.length || !p) return;
        const c = Math.cos(rot), d = Math.sin(rot), sc = Math.hypot(M[0], M[1]), q0 = at(M, 0, 0), q1 = at(M, c, d), H = h * sc, r = Math.atan2(q1[1] - q0[1], q1[0] - q0[0]);
        const o = at(M, p.x, p.y), col = attach ? (attach - 1) % 3 : 0, row = attach ? Math.floor((attach - 1) / 3) : 2, step = H * 1.6, tot = (lines.length - 1) * step + H;
        texts.push(...lines.map((l, i) => {
          const lw = l.length * H * 0.55, x = -lw * col / 2, y = (row === 0 ? 0 : row === 1 ? tot / 2 : tot) - H - i * step;
          return { s: l, x: o[0] + x * Math.cos(r) - y * Math.sin(r), y: o[1] + x * Math.sin(r) + y * Math.cos(r), size: H, rot: r, layer, block: lines.length > 1 ? texts.length : -1, line: i };
        }));
      };
      switch (e.type) {
        case 'LINE': add([[e.startPoint.x, e.startPoint.y], [e.endPoint.x, e.endPoint.y]], false, false); break;
        case 'LWPOLYLINE': case 'POLYLINE2D': case 'POLYLINE3D': {
          if (e.type !== 'LWPOLYLINE' && e.flag & 80) break;                                 // yüzey ağları plan çizgisi değildir
          const v = e.vertices || [], closed = !!(e.flag & (e.type === 'LWPOLYLINE' ? 513 : 1)), pts = [];
          v.forEach((p, i) => { pts.push([p.x, p.y]); const q = v[i + 1] || (closed ? v[0] : null); if (q && p.bulge) pts.push(...bulgeArc(p, q, p.bulge)); });
          if (closed && pts.length) pts.push(pts[0]);
          add(pts, closed, v.some(p => p.bulge)); break;
        }
        case 'ARC': add(arcPts(e.center, e.radius, e.startAngle, e.endAngle), false, true); break;
        case 'CIRCLE': add(arcPts(e.center, e.radius, 0, Math.PI * 2), true, true); break;
        case 'ELLIPSE': {
          const a = e.majorAxisEndPoint, k = e.axisRatio; if (!a) break; const pts = []; let t0 = e.startAngle ?? 0, t1 = e.endAngle ?? Math.PI * 2; if (t1 <= t0) t1 += Math.PI * 2;
          for (let i = 0; i <= 24; i++) { const t = t0 + (t1 - t0) * i / 24; pts.push([e.center.x + a.x * Math.cos(t) - a.y * k * Math.sin(t), e.center.y + a.y * Math.cos(t) + a.x * k * Math.sin(t)]); }
          add(pts, t1 - t0 > 6.28, true); break;
        }
        case 'SPLINE': { const p = e.fitPoints?.length ? e.fitPoints : e.controlPoints || []; add(p.map(q => [q.x, q.y]), false, true); break; }
        case 'TEXT': text(e.text, e.startPoint, e.textHeight, e.rotation || 0); break;
        case 'ATTRIB': if (e.text?.text) text(e.text.text, e.text.startPoint, e.text.textHeight, e.text.rotation || 0); break;
        case 'MTEXT': text(e.text, e.insertionPoint, e.textHeight, e.rotation || (e.direction ? Math.atan2(e.direction.y, e.direction.x) : 0), 0, e.attachmentPoint || 1); break;
        case 'INSERT': {
          const b = blocks.get(String(e.name).toUpperCase()); if (!b || depth > 6 || /^\*(model|paper)_space/i.test(b.name)) break;
          const c = Math.cos(e.rotation || 0), s = Math.sin(e.rotation || 0), sx = e.xScale || 1, sy = e.yScale || 1, bp = b.basePoint || { x: 0, y: 0 };
          for (let r = 0; r < Math.min(50, e.rowCount || 1); r++) for (let k = 0; k < Math.min(50, e.columnCount || 1); k++) {
            const ox = k * (e.columnSpacing || 0), oy = r * (e.rowSpacing || 0);
            const T = mul([c, s, -s, c, e.insertionPoint.x + ox * c - oy * s, e.insertionPoint.y + ox * s + oy * c], mul([sx, 0, 0, sy, 0, 0], [1, 0, 0, 1, -bp.x, -bp.y]));
            visit(b.entities, mul(M, T), layer, depth + 1);
          }
          visit(e.attribs || [], M, layer, depth + 1); break;
        }
      }
    }
  };
  const ms = db.tables.BLOCK_RECORD.entries.find(b => /^\*model_space$/i.test(b.name));
  visit(ms?.entities?.length ? ms.entities : db.entities, [1, 0, 0, 1, 0, 0], null, 0);
  return { paths, texts };
}

/* ───────── birim: duvar kalınlığı mm, cm ya da m olarak yalnızca tek birimde makul çıkar ───────── */
function drawingUnit(walls) {
  const segs = [];
  for (const p of walls) for (let i = 1; i < p.pts.length; i++) { const [x, y] = p.pts[i - 1], [X, Y] = p.pts[i], L = Math.hypot(X - x, Y - y); if (L > 0) segs.push({ x, y, L, ux: (X - x) / L, uy: (Y - y) / L }); }
  segs.sort((a, b) => b.L - a.L); const S = segs.slice(0, 500), d = [];
  for (const s of S) {
    let best = Infinity;
    for (const t of S) {
      if (s === t || Math.abs(s.ux * t.uy - s.uy * t.ux) > 0.02) continue;
      const dx = t.x - s.x, dy = t.y - s.y, off = Math.abs(dx * s.uy - dy * s.ux), a = dx * s.ux + dy * s.uy, b = a + (s.ux * t.ux + s.uy * t.uy) * t.L;
      if (off > s.L * 1e-3 && Math.min(s.L, Math.max(a, b)) - Math.max(0, Math.min(a, b)) > s.L * 0.3) best = Math.min(best, off);
    }
    if (best < s.L) d.push(best);
  }
  if (!d.length) return null;
  d.sort((a, b) => a - b); const med = d[d.length >> 1];
  return [[0.001, 'mm'], [0.01, 'cm'], [1, 'm']].map(([k, n]) => ({ k, n, e: Math.abs(Math.log(med * k / 0.17)) })).sort((a, b) => a.e - b.e)[0];
}

/* ───────── yazılar ───────── */
const AREA = /(?:^|[^\d])\d+(?:[.,]\d+)?\s*(?:m\s*(?:²|2)|[кk]\s*[вb]\.?\s*[мm])/iu;
const ROOM = /(^|[^\p{L}])(salon|oda|odas[ıi]|mutfak|banyo|wc|w\.c\.?|tuvalet|lavabo|hol|antre|koridor|teras[ıi]?|balkon|veranda|giyinme|gard[ı]?rop|gardolap|kiler|depo|[çc]ama[şs][ıi]rl[ıi]k|ofis|garaj|s[ıi][ğg][ıi]nak|giri[şs]|kitchen|living|bed ?room|bath ?room|toilet|hall|corridor|terrace|balcony|office|store|garage|магазин|склад|офис|коридор|баня|кухня|спалня|хол|тераса|балкон|антре)(?=$|[^\p{L}])/iu;

/** @returns {{pages: Array, skipped: string[]}} */
export function extractPlans(db) {
  const { paths, texts } = flatten(db);
  const kinds = new Map(), kind = l => { if (!kinds.has(l)) kinds.set(l, classifyLayer(l)); return kinds.get(l); };
  const walls = paths.filter(p => kind(p.layer) === 'wall');
  if (!walls.length) throw new Error('Bu DWG\'de duvar katmanı bulunamadı. Duvarların DUVAR ya da WALL gibi adlı bir katmanda olması gerekiyor.');
  const unit = drawingUnit(walls); if (!unit) throw new Error('Çizim birimi anlaşılamadı: duvar çizgileri çift çizgi olarak bulunamadı.');
  const u = 1 / unit.k;                                    // 1 metre kaç çizim birimi
  const box = pts => { let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (const [x, y] of pts) { if (x < x0) x0 = x; if (y < y0) y0 = y; if (x > x1) x1 = x; if (y > y1) y1 = y; } return { x0, y0, x1, y1 }; };

  // birbirinden 2.5 m'den uzak duvar kümeleri ayrı çizimlerdir
  const C = 1.25 * u, cells = new Map(), key = (x, y) => x + ',' + y;
  for (const p of walls) for (let i = 1; i < p.pts.length; i++) {
    const [x, y] = p.pts[i - 1], [X, Y] = p.pts[i], n = Math.min(400, Math.ceil(Math.hypot(X - x, Y - y) / C * 2) + 1);
    for (let k = 0; k <= n; k++) { const px = x + (X - x) * k / n, py = y + (Y - y) * k / n, c = key(Math.floor(px / C), Math.floor(py / C)); if (!cells.has(c)) cells.set(c, []); cells.get(c).push([px, py]); }
  }
  const seen = new Set(), clusters = [];
  for (const c0 of cells.keys()) {
    if (seen.has(c0)) continue; seen.add(c0); const q = [c0], pts = [];
    while (q.length) { const c = q.pop(); for (const p of cells.get(c)) pts.push(p); const [x, y] = c.split(',').map(Number); for (let dx = -2; dx <= 2; dx++) for (let dy = -2; dy <= 2; dy++) { const v = key(x + dx, y + dy); if (cells.has(v) && !seen.has(v)) { seen.add(v); q.push(v); } } }
    const b = box(pts), w = (b.x1 - b.x0) / u, h = (b.y1 - b.y0) / u;
    if (Math.min(w, h) > 2.5 && Math.max(w, h) > 4 && Math.max(w, h) < 90) clusters.push({ b, w, h });
  }
  const dist = (b, x, y) => Math.hypot(Math.max(b.x0 - x, 0, x - b.x1), Math.max(b.y0 - y, 0, y - b.y1)) / u;
  // pafta başlıkları: her başlık en yakın çizime aittir
  for (const t of texts) {
    const s = up(t.s); if (s.length > 60 || !(PLAN.test(s) || NOPLAN.test(s))) continue;
    let best = null, bd = 9; for (const c of clusters) { const d = dist(c.b, t.x, t.y); if (d < bd) { bd = d; best = c; } }
    const score = bd - Math.min(3, t.size / u * 8);         // yakın ve büyük yazı kazanır
    if (best && (best.score ?? Infinity) > score) Object.assign(best, { score, title: t.s, tp: t });
  }
  // ortası cam ya da boşluk olan plan iki parça görünebilir: başlıksız parça, yanında hizalı duran çizime katılır
  for (let i = 0; i < clusters.length; i++) {
    const c = clusters[i]; if (c.title) continue;
    const ov = (a0, a1, b0, b1) => (Math.min(a1, b1) - Math.max(a0, b0)) / Math.max(a1 - a0, b1 - b0);
    const o = clusters.find(o => {
      if (o === c) return false; const ox = ov(c.b.x0, c.b.x1, o.b.x0, o.b.x1), oy = ov(c.b.y0, c.b.y1, o.b.y0, o.b.y1);
      const gap = Math.max(c.b.x0 - o.b.x1, o.b.x0 - c.b.x1, c.b.y0 - o.b.y1, o.b.y0 - c.b.y1) / u; return gap < 8 && Math.max(ox, oy) > 0.9;
    });
    if (!o) continue;
    o.b = { x0: Math.min(o.b.x0, c.b.x0), y0: Math.min(o.b.y0, c.b.y0), x1: Math.max(o.b.x1, c.b.x1), y1: Math.max(o.b.y1, c.b.y1) }; o.w = (o.b.x1 - o.b.x0) / u; o.h = (o.b.y1 - o.b.y0) / u;
    clusters.splice(i, 1); i = -1;
  }
  for (const c of clusters) {
    c.rooms = texts.filter(t => (ROOM.test(t.s) || AREA.test(t.s)) && dist(c.b, t.x, t.y) < 0.5).length;
    const s = c.title ? up(c.title) : '';
    c.plan = s && NOPLAN.test(s) ? false : s && PLAN.test(s) ? true : c.rooms >= 3;
  }
  const chosen = clusters.filter(c => c.plan), skipped = clusters.filter(c => !c.plan).map(c => c.title || 'başlıksız çizim');
  if (!chosen.length) throw new Error('Bu DWG\'de kat planı ayırt edilemedi. Plan başlığında “KAT PLANI” yazması ya da odalarda ad ve alan bulunması gerekiyor.');

  const pages = chosen.map(c => {
    const pad = 2.8 * u, B = { x0: c.b.x0 - pad, y0: c.b.y0 - pad, x1: c.b.x1 + pad, y1: c.b.y1 + pad };
    const mine = (x, y) => x > B.x0 && x < B.x1 && y > B.y0 && y < B.y1 && !clusters.some(o => o !== c && dist(o.b, x, y) < dist(c.b, x, y));
    const P = paths.filter(p => { const b = box(p.pts); return (b.x1 - b.x0) < (B.x1 - B.x0) && (b.y1 - b.y0) < (B.y1 - B.y0) && mine((b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2); });
    const T = texts.filter(t => mine(t.x, t.y)), out = [], blocks = new Map();
    for (const t of T) if (t.block >= 0) { const k = t.block + '|' + t.layer; if (!blocks.has(k)) blocks.set(k, []); blocks.get(k).push(t); } else blocks.set(t, [t]);
    // oda yazıları hangi katmanda olursa olsun tanınır ve ortak 'mahal' katmanına alınır
    for (const g of blocks.values()) {
      const inline = g.length === 1 && AREA.test(g[0].s) ? g[0].s.match(/^(.*?)[\s,:;-]*(?:A\s*[:=]\s*)?(\d+(?:[.,]\d+)?\s*(?:m\s*(?:²|2)|[кk]\s*[вb]).*)$/iu) : null;
      const area = g.find(t => AREA.test(t.s)), name = inline ? inline[1].trim() : g.filter(t => t !== area && !/^\d+$/.test(t.s)).map(t => t.s).join(' ');
      const isRoom = !/merd[iİıI]ven|stair/iu.test(name) && name.length <= 40 && (ROOM.test(name) || (area && name));
      if (!isRoom) { out.push(...g); continue; }
      out.push({ ...g[0], s: name, layer: 'mahal' });
      if (area) out.push({ ...area, s: inline ? inline[2] : area.s, layer: 'mahal' });
    }
    const kot = texts.filter(t => /KOT/.test(up(t.s)) && c.tp && Math.hypot(t.x - c.tp.x, t.y - c.tp.y) < 1.5 * u).map(t => parseFloat((t.s.match(/[+-]?\d+[.,]\d+/) || [''])[0].replace(',', '.'))).find(Number.isFinite);
    return { layers: [...new Set([...P.map(p => p.layer), ...out.map(t => t.layer)])], paths: P, texts: out, mPerUnit: unit.k, unit: unit.n, title: c.title || '', kot, width: c.w, height: c.h };
  });
  return { pages, skipped };
}
