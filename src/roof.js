// Kiremit çatı: üst katın izi en fazla birkaç büyük dikdörtgenle örtülür, her birine aynı eğim ve saçakla çatı kurulur.
// Eğim ortak olduğu için L ya da T planda çatılar kendiliğinden dere çizgisinde birleşir.
import * as THREE from 'three';
import { MAT, TILE } from './materials.js';

const SLOPE = 0.42, EAVE = 0.55, STEP = 0.1;

/** Maskeyi örten büyük dikdörtgenler (birbirinin üstüne binebilir). Hücre: STEP. */
function cover(W, H, on) {
  const left = Uint8Array.from({ length: W * H }, (_, i) => (on(i) ? 1 : 0)), all = left.slice(), total = all.reduce((a, b) => a + b, 0), out = [];
  for (let pass = 0; pass < 5; pass++) {
    const S = new Int32Array((W + 1) * (H + 1)); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) S[(y + 1) * (W + 1) + x + 1] = left[y * W + x] + S[y * (W + 1) + x + 1] + S[(y + 1) * (W + 1) + x] - S[y * (W + 1) + x];
    if (S[(W + 1) * (H + 1) - 1] < total * 0.04) break;
    const sum = (a, b, c, d) => S[d * (W + 1) + c] - S[b * (W + 1) + c] - S[d * (W + 1) + a] + S[b * (W + 1) + a], up = new Int32Array(W); let best = null;
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) up[x] = all[y * W + x] ? up[x] + 1 : 0;
      const st = [];
      for (let x = 0; x <= W; x++) {
        let at = x; const h = x < W ? up[x] : 0;
        while (st.length && st.at(-1)[1] >= h) { const [a, k] = st.pop(); at = a; const n = sum(a, y - k + 1, x, y + 1); if (k && (!best || n > best.n)) best = { n, x0: a, y0: y - k + 1, x1: x, y1: y + 1 }; }
        st.push([at, h]);
      }
    }
    if (!best || (best.x1 - best.x0) * STEP < 1.2 || (best.y1 - best.y0) * STEP < 1.2) break;
    out.push(best); for (let y = best.y0; y < best.y1; y++) left.fill(0, y * W + best.x0, y * W + best.x1);
  }
  return out;
}

/** cell(x, z): bu nokta çatının altında mı. y: döşemenin üstü. Eklenen parçalar group'a girer. */
export function buildRoof({ bounds: bb, cell, y, kind, tile, face, group }) {
  const W = Math.ceil((bb.x1 - bb.x0) / STEP), H = Math.ceil((bb.z1 - bb.z0) / STEP);
  const rects = cover(W, H, i => cell(bb.x0 + (i % W + 0.5) * STEP, bb.z0 + (((i / W) | 0) + 0.5) * STEP));
  const top = y + 0.03 - EAVE * SLOPE;                       // saçak ucu: duvar hizasında döşemenin hemen üstüne gelir
  const tiles = { p: [], n: [], u: [] }, gable = { p: [], n: [], u: [] }, under = { p: [], n: [], u: [] }, trim = [], caps = [];
  const poly = (to, pts, uv) => {                             // dışbükey çokgen, dışarıdan bakınca saat yönünün tersine
    const [a, b, c] = pts.map(q => new THREE.Vector3(...q)), n = b.clone().sub(a).cross(c.clone().sub(a)).normalize();
    for (let k = 1; k < pts.length - 1; k++) for (const i of [0, k, k + 1]) { to.p.push(...pts[i]); to.n.push(n.x, n.y, n.z); to.u.push(...uv(pts[i])); }
  };
  const box = (x0, y0, z0, x1, y1, z1) => { const g = new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0); g.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2); return g; };
  const L = Math.hypot(1, SLOPE), T = tile.userData.tile;
  for (const r of rects) {
    const x0 = bb.x0 + r.x0 * STEP - EAVE, x1 = bb.x0 + r.x1 * STEP + EAVE, z0 = bb.z0 + r.y0 * STEP - EAVE, z1 = bb.z0 + r.y1 * STEP + EAVE;
    const wide = x1 - x0 >= z1 - z0, half = Math.min(x1 - x0, z1 - z0) / 2, yr = top + half * SLOPE, inset = kind === 'kirma' ? half : 0;
    // mahya uçları
    const A = wide ? [x0 + inset, yr, (z0 + z1) / 2] : [(x0 + x1) / 2, yr, z0 + inset], B = wide ? [x1 - inset, yr, (z0 + z1) / 2] : [(x0 + x1) / 2, yr, z1 - inset];
    const c00 = [x0, top, z0], c10 = [x1, top, z0], c11 = [x1, top, z1], c01 = [x0, top, z1];
    const uz = s => q => [q[0] / T, (s > 0 ? z1 - q[2] : q[2] - z0) * L / T], ux = s => q => [q[2] / T, (s > 0 ? x1 - q[0] : q[0] - x0) * L / T];
    if (wide) { poly(tiles, [c01, c11, B, A], uz(1)); poly(tiles, [c10, c00, A, B], uz(-1)); } else { poly(tiles, [c11, c10, A, B], ux(1)); poly(tiles, [c00, c01, B, A], ux(-1)); }
    caps.push([A, B]);
    if (kind === 'kirma') {
      if (wide) { poly(tiles, [c11, c10, B], ux(1)); poly(tiles, [c00, c01, A], ux(-1)); caps.push([c00, A], [c01, A], [c10, B], [c11, B]); }
      else { poly(tiles, [c01, c11, B], uz(1)); poly(tiles, [c10, c00, A], uz(-1)); caps.push([c00, A], [c10, A], [c01, B], [c11, B]); }
    } else {                                                  // beşik çatının üçgen duvarları, cephe malzemesiyle
      const F = face.userData.tile || TILE.wall, yw = y + 0.03, h = yr - 0.02;
      if (wide) for (const [x, s] of [[x0 + EAVE, -1], [x1 - EAVE, 1]]) { const p = [[x, yw, z1 - EAVE], [x, yw, z0 + EAVE], [x, h, (z0 + z1) / 2]]; poly(gable, s > 0 ? p : [p[1], p[0], p[2]], q => [q[2] / F, q[1] / F]); }
      else for (const [z, s] of [[z0 + EAVE, -1], [z1 - EAVE, 1]]) { const p = [[x0 + EAVE, yw, z], [x1 - EAVE, yw, z], [(x0 + x1) / 2, h, z]]; poly(gable, s > 0 ? p : [p[1], p[0], p[2]], q => [q[0] / F, q[1] / F]); }
    }
    // saçak altı ve alın tahtası + oluk
    const f = 0.16, gx = kind === 'besik' && wide ? EAVE : 0.02, gz = kind === 'besik' && !wide ? EAVE : 0.02; trim.push(box(x0 + gx, top - 0.03, z0 + gz, x1 - gx, top - 0.01, z1 - gz));
    const long = kind === 'kirma' || wide, cross = kind === 'kirma' || !wide;
    if (long) for (const z of [z0 - 0.09, z1]) trim.push(box(x0, top - f + 0.04, z, x1, top + 0.03, z + 0.09));
    if (cross) for (const x of [x0 - 0.09, x1]) trim.push(box(x, top - f + 0.04, z0, x + 0.09, top + 0.03, z1));
    if (kind === 'besik') {                                    // çatının alttan görünen yüzü ve eğik kenar tahtaları
      const dn = q => [q[0], q[1] - 0.05, q[2]], flat = () => [0, 0];
      for (const q of wide ? [[c01, A, B, c11], [c10, B, A, c00]] : [[c11, B, A, c10], [c00, A, B, c01]]) poly(under, q.map(dn), flat);
      const rise = Math.atan(SLOPE), len = half * L;
      for (const e of wide ? [x0, x1] : [z0, z1]) for (const s of [-1, 1]) {
        const g = new THREE.BoxGeometry(wide ? 0.05 : len, 0.16, wide ? len : 0.05); if (wide) g.rotateX(s * rise); else g.rotateZ(-s * rise);
        g.translate(wide ? e : (x0 + x1) / 2 + s * half / 2, top + half * SLOPE / 2 - 0.07, wide ? (z0 + z1) / 2 + s * half / 2 : e); trim.push(g);
      }
    }
  }
  const mesh = (d, m) => { if (!d.p.length) return; const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(d.p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(d.n, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(d.u, 2)); g.setIndex([...Array(d.p.length / 3).keys()]); const o = new THREE.Mesh(g, m); o.castShadow = o.receiveShadow = true; group.add(o); };
  mesh(tiles, tile); mesh(gable, face); mesh(under, MAT.trim);
  for (const g of trim) { const o = new THREE.Mesh(g, MAT.trim); o.castShadow = o.receiveShadow = true; group.add(o); }
  for (const [a, b] of caps) {                                 // mahya kiremitleri
    const p = new THREE.Vector3(...a), q = new THREE.Vector3(...b), len = p.distanceTo(q); if (len < 0.2) continue;
    const g = new THREE.CylinderGeometry(0.1, 0.1, len, 10, 1), uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 0.3, uv.getY(i) * len / T);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), q.clone().sub(p).normalize())); g.translate((p.x + q.x) / 2, (p.y + q.y) / 2 - 0.02, (p.z + q.z) / 2);
    const o = new THREE.Mesh(g, tile); o.castShadow = o.receiveShadow = true; group.add(o);
  }
  return rects.length;
}
