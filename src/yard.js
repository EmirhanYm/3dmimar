// Bahçe, 3D: parselin (ya da ev çevresindeki payın) zemini, ön bahçe, yürüme yolu, otopark, sınır ve ağaçlar. Yerleşimi parcel.js hesaplar.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { frame } from './geo.js';
import { planShape } from './map-picker.js';
import { YARD, defaultSetback, layoutYard, yardOf, solidParts, segDist, inPoly } from './parcel.js';
import { MAT, yardTexture } from './materials.js';
import { put, mergeStatic } from './parts.js';

const Y = -0.02, LOW = -0.13;                                // bahçe zemini, sınırın çevre zeminine gömülen altı
const WALL = { bordur: { t: 0.12, h: 0 }, duvar: { t: 0.2, h: 0.6 }, korkuluk: { t: 0.2, h: 0.5 } };

/** Çokgenleri tek düz yüzeye çevirir; doku metreye göre yayılır. */
function flat(polys, y, tile) {
  const gs = polys.map(r => { const g = new THREE.ShapeGeometry(new THREE.Shape(r.map(([x, z]) => new THREE.Vector2(x, -z)))), uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / tile, uv.getY(i) / tile); return g; });
  const g = mergeGeometries(gs); gs.forEach(q => q.dispose()); g.rotateX(-Math.PI / 2); g.translate(0, y, 0); return g;
}

/** Bahçeyi kurar. mat: çevre malzemesi üretici. Dönen: { group, poly (dünya ekseninde), blocked(x, z, R) } ya da bahçe yoksa null. */
export function buildYard(house, site, mat, { light = false } = {}) {
  const bb = house.bounds, shape = planShape({ floors: house.info.map(L => L.f) }), y = yardOf(site, shape, frame(site)); if (!y) return null;
  const o = { ...YARD, ...site.yard }, P = layoutYard(y.poly, y.front, o, site.parcel?.setback || defaultSetback(house.info.length), shape);
  const group = new THREE.Group(); group.name = 'bahce'; group.position.set(bb.cx, 0, bb.cz);
  const mats = {}, surface = k => mats[k] ??= k === 'cim' ? MAT.grass : mat(yardTexture(k)), TILE = { cim: 260, parke: 1.2, cakil: 1.5, toprak: 3, beton: 3 };
  const lay = (polys, k, lift) => { if (!polys.length) return; const M = new THREE.Mesh(flat(polys, Y + lift, TILE[k]), surface(k).clone()); M.material.polygonOffset = true; M.material.polygonOffsetFactor = -lift * 250; M.material.polygonOffsetUnits = -lift * 1000; M.receiveShadow = true; group.add(M); };

  // ana zemin yürünebilir çimenliğin yerini alır (tıklanan yere yürüme bu yüzeyi kullanır)
  const g = flat([y.poly], 0, TILE[o.zemin]); g.rotateX(Math.PI / 2); house.grass.geometry.dispose(); house.grass.geometry = g; house.grass.material = surface(o.zemin);
  lay(P.on, o.on, 0.002); lay(P.sert, 'parke', 0.004); lay(P.oto, 'beton', 0.006);
  const lines = P.oto.flatMap(([a, b, c, d]) => [[a, d], [b, c]].map(([p, q]) => { const L = Math.hypot(q[0] - p[0], q[1] - p[1]), n = [(q[1] - p[1]) / L * 0.05, -(q[0] - p[0]) / L * 0.05]; return [[p[0] + n[0], p[1] + n[1]], [q[0] + n[0], q[1] + n[1]], [q[0] - n[0], q[1] - n[1]], [p[0] - n[0], p[1] - n[1]]]; }));
  if (lines.length) { const M = new THREE.Mesh(flat(lines, Y + 0.008, 1), mat({ color: 0xf2f2ee, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -8 })); M.receiveShadow = true; group.add(M); }

  // sınır: kenarın iç tarafında, yol ve otopark girişinde açık
  const W = WALL[o.sinir], body = [], iron = [], cap = [], solid = [];
  y.poly.forEach((p, i) => {
    const q = y.poly[(i + 1) % y.poly.length], dx = q[0] - p[0], dz = q[1] - p[1], L = Math.hypot(dx, dz), ux = dx / L, uz = dz / L, rot = -Math.atan2(uz, ux);
    const box = (to, a, b, y0, y1, t, off = 0) => { const G = new THREE.BoxGeometry(b - a, y1 - y0, t), c = (a + b) / 2, k = (W?.t ?? 0.12) / 2 + off; G.rotateY(rot); G.translate(p[0] + ux * c - uz * k, (y0 + y1) / 2, p[1] + uz * c + ux * k); to.push(G); };
    const gaps = W ? P.gaps[i] : [[0, L]];
    for (const [a, b] of gaps) box(body, Math.max(0, a), Math.min(L, b), LOW, Y - 0.004, W?.t ?? 0.12);        // girişte alçak bordür: bahçe ile yol arasındaki basamağı kapatır
    if (W) for (const [a, b] of solidParts(L, gaps)) {
      box(body, a, b, LOW, W.h, W.t); if (!W.h) continue;
      box(cap, a, b, W.h, W.h + 0.05, W.t + 0.08); solid.push([[p[0] + ux * a, p[1] + uz * a], [p[0] + ux * b, p[1] + uz * b]]);
      if (o.sinir !== 'korkuluk') continue;
      const y0 = W.h + 0.05, n = Math.max(1, Math.round((b - a) / 0.13)), posts = Math.max(1, Math.round((b - a) / 2)), at = (k, m) => a + 0.03 + (b - a - 0.06) * k / m;
      box(iron, a, b, y0 + 0.06, y0 + 0.1, 0.03); box(iron, a, b, y0 + 0.92, y0 + 0.96, 0.04);
      for (let k = 0; k <= n; k++) box(iron, at(k, n) - 0.008, at(k, n) + 0.008, y0 + 0.1, y0 + 0.92, 0.016);
      for (let k = 0; k <= posts; k++) box(iron, at(k, posts) - 0.03, at(k, posts) + 0.03, y0, y0 + 1, 0.06);
    }
  });
  const add = (gs, m) => { if (!gs.length) return; const M = new THREE.Mesh(mergeGeometries(gs), m); gs.forEach(q => q.dispose()); M.castShadow = M.receiveShadow = true; group.add(M); };
  add(body, W?.h ? mat({ color: 0xe9e4da, roughness: 0.95 }) : mat({ color: 0xbdb8ae, roughness: 0.9 })); add(cap, mat({ color: 0xcfc9be, roughness: 0.8 })); add(iron, mat({ color: 0x2b2f33, roughness: 0.5, metalness: 0.4 }));

  const wood = new THREE.Group();
  P.trees.forEach(([x, z], i) => { const s = 1 + (i * 37 % 10) / 28; put(wood, (i % 3 === 1 ? 'agac2' : 'agac1') + (light || P.trees.length > 8 ? '_hafif' : ''), { x, y: Y, z, rot: i * 1.7, w: 3 * s, h: 4 * s, d: 3 * s }); });
  if (P.trees.length) group.add(mergeStatic(wood));

  const open = P.gaps.some(q => q.length);                    // çıkışı olmayan duvar geçişi kapatmaz: gezen bahçede hapsolmasın
  return {
    group, inside: (x, z) => inPoly([x - bb.cx, z - bb.cz], y.poly), near: (x, z, R) => y.poly.some((p, i) => segDist([x - bb.cx, z - bb.cz], p, y.poly[(i + 1) % y.poly.length]) < R),
    blocked: (x, z, R) => open && solid.some(([a, b]) => segDist([x - bb.cx, z - bb.cz], a, b) < R)
  };
}
