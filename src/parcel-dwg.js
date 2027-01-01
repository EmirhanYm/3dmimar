// DWG'den parsel sınırı: parsel katmanındaki çizgilerin kapattığı alanlar, o katman yoksa kapalı çizgiler.
import { flatten } from './dwg-plans.js';

const PARCEL = /parsel|parcel|kadastro|arsa|m[üu]lkiyet|[çc]ap\b|imar\s*s[ıi]n|property|yap[ıi]\s*yakla/iu;
const area = r => r.reduce((s, p, i) => { const q = r[(i + 1) % r.length]; return s + (p[0] - r[0][0]) * (q[1] - r[0][1]) - (q[0] - r[0][0]) * (p[1] - r[0][1]); }, 0) / 2;
const isGeo = ([x, y]) => ((x > 1e5 && x < 9e5) || (x > 9.1e6 && x < 15.9e6)) && y > 3.9e6 && y < 4.75e6;

/** Çizgilerin kapattığı en küçük alanlar (komşu parseller ortak kenar kullanabilir). */
function faces(segs) {
  const lens = segs.map(([a, b]) => Math.hypot(a[0] - b[0], a[1] - b[1])).sort((a, b) => a - b), tol = (lens[lens.length >> 1] || 1) * 2e-3, ids = new Map(), P = [], out = [];
  const node = p => { const i = Math.round(p[0] / tol), j = Math.round(p[1] / tol); for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) { const v = ids.get((i + a) + ',' + (j + b)); if (v != null) return v; } ids.set(i + ',' + j, P.length); P.push(p); return P.length - 1; };
  const adj = []; for (const [a, b] of segs) { const i = node(a), j = node(b); if (i === j) continue; (adj[i] ??= new Set()).add(j); (adj[j] ??= new Set()).add(i); }
  const ring = adj.map((s, i) => [...s].sort((a, b) => Math.atan2(P[a][1] - P[i][1], P[a][0] - P[i][0]) - Math.atan2(P[b][1] - P[i][1], P[b][0] - P[i][0]))), seen = new Set();
  ring.forEach((l, i) => l?.forEach(j => {
    const r = []; let a = i, b = j; while (!seen.has(a + '>' + b)) { seen.add(a + '>' + b); r.push(P[a]); const n = ring[b], k = n.indexOf(a); [a, b] = [b, n[(k + n.length - 1) % n.length]]; }
    if (r.length > 2 && area(r) > 0) out.push(r);
  }));
  return out;
}
const tidy = r => r.filter((p, i) => { const a = r.at(i - 1), b = r[(i + 1) % r.length], u = [p[0] - a[0], p[1] - a[1]], v = [b[0] - p[0], b[1] - p[1]]; return Math.abs(u[0] * v[1] - u[1] * v[0]) > 4e-3 * Math.hypot(...u) * Math.hypot(...v); });

/** @returns {{ geo: boolean, list: [{ pts: [[y, x]] metre, area, layer, match }] }} geo: çizim ülke koordinatında */
export function extractParcels(db) {
  const { paths } = flatten(db), named = new Map(), loops = [];
  for (const p of paths) {
    const match = PARCEL.test(p.layer); if (match) { if (!named.has(p.layer)) named.set(p.layer, []); for (let i = 1; i < p.pts.length; i++) named.get(p.layer).push([p.pts[i - 1], p.pts[i]]); }
    else if (p.closed && !p.curve) { const r = p.pts.slice(); const a = r[0], b = r.at(-1); if (a[0] === b[0] && a[1] === b[1]) r.pop(); if (r.length > 2) loops.push({ r, layer: p.layer }); }
  }
  for (const [layer, segs] of named) if (segs.length < 40000) for (const r of faces(segs)) loops.push({ r, layer, match: true });
  const list = [];
  for (const { r, layer, match = false } of loops) {
    const q = tidy(r), S = Math.abs(area(q)); if (q.length < 3 || q.length > 80) continue;
    const geo = q.every(isGeo), k = geo ? 1 : [1, 0.01, 0.001].find(u => S * u * u >= 60 && S * u * u <= 60000); if (!k || (geo && (S < 40 || S > 200000))) continue;
    list.push({ pts: q.map(p => [p[0] * k, p[1] * k]), area: S * k * k, layer, match, geo });
  }
  const geo = list.some(l => l.geo && l.match) || (!list.some(l => l.match) && list.some(l => l.geo)), any = list.some(l => l.match && l.geo === geo);
  const out = list.filter(l => l.geo === geo && (!any || l.match)).sort((a, b) => a.area - b.area).filter((l, i, all) => !i || Math.abs(l.area - all[i - 1].area) > 1e-3 || Math.hypot(l.pts[0][0] - all[i - 1].pts[0][0], l.pts[0][1] - all[i - 1].pts[0][1]) > 200);
  if (!out.length) throw new Error('Bu DWG\'de kapalı bir parsel sınırı bulunamadı. Sınırın PARSEL gibi adlı bir katmanda ya da kapalı çizgi olması gerekiyor.');
  return { geo, list: out.slice(0, 400) };
}
