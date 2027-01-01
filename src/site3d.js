// Evin gerçek çevresi, 1 km çapında bir daire: uydu görüntüsü ya da harita zemini, komşu binalar ve ağaçlar. Ev kendi ekseninde kalır, çevre ona göre döndürülür;
// böylece çarpışma, ışık ve tur hesapları değişmez.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { frame, loadImagery, loadFeatures, loadBuildings, inRing, RADIUS } from './geo.js';
import { drawGround, streetNames } from './osm-ground.js';
import { facadeTexture, grainTexture, roofTile } from './materials.js';
import { buildYard } from './yard.js';
import { put, mergeStatic } from './parts.js';

const GROUND = -0.12;                                        // çevre zemini; bahçe bunun üstünde alçak bir set gibi durur

function sheet(f, box, hole, map, round) {                   // düz zemin; dıştaki katın ortası delik, içteki kat oraya oturur
  const pos = [], uv = [], idx = [], [X0, Y0, X1, Y1] = box, h = hole;
  const quad = (a, b, c, d) => {
    if (c - a < 1e-12 || d - b < 1e-12) return; const n = pos.length / 3;
    for (const [X, Y] of [[a, b], [a, d], [c, d], [c, b]]) { const [x, z] = f.local(X, Y); pos.push(x, GROUND, z); uv.push((X - X0) / (X1 - X0), 1 - (Y - Y0) / (Y1 - Y0)); }
    idx.push(n, n + 1, n + 2, n, n + 2, n + 3);
  };
  if (!round) quad(...box);
  else {                                                     // en dış kat: alanın dairesi
    const r = RADIUS / f.metre, V = (X, Y) => new THREE.Vector2(X, Y), ring = Array.from({ length: 128 }, (_, i) => V(Math.cos(i / 64 * Math.PI) * r, Math.sin(i / 64 * Math.PI) * r));
    const q = h ? [V(h[0] - f.X0, h[1] - f.Y0), V(h[0] - f.X0, h[3] - f.Y0), V(h[2] - f.X0, h[3] - f.Y0), V(h[2] - f.X0, h[1] - f.Y0)] : null, all = [...ring, ...(q || [])];
    for (const p of all) { const X = p.x + f.X0, Y = p.y + f.Y0, [x, z] = f.local(X, Y); pos.push(x, GROUND, z); uv.push((X - X0) / (X1 - X0), 1 - (Y - Y0) / (Y1 - Y0)); }
    const k = 1 / r, S = a => a.map(p => p.clone().multiplyScalar(k));
    for (const [a, b, c] of THREE.ShapeUtils.triangulateShape(S(ring), q ? [S(q)] : [])) { const A = all[a], B = all[b], C = all[c]; idx.push(...((B.x - A.x) * (C.y - A.y) - (B.y - A.y) * (C.x - A.x) < 0 ? [a, b, c] : [a, c, b])); }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
  const m = new THREE.Mesh(g, map); m.receiveShadow = true; m.name = 'zemin'; return m;
}

const segDist = (x, z, [ax, az], [bx, bz]) => { const dx = bx - ax, dz = bz - az, t = Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1))); return Math.hypot(ax + dx * t - x, az + dz * t - z); };
/** Dört köşeli ize kırma çatı ekler; iz uygun değilse false. */
function hipRoof(ring, y, to) {
  const q = ring.filter((p, i) => { const a = ring.at(i - 1), b = ring[(i + 1) % ring.length], u = [p[0] - a[0], p[1] - a[1]], v = [b[0] - p[0], b[1] - p[1]]; return Math.abs(u[0] * v[1] - u[1] * v[0]) > 0.2 * Math.hypot(...u) * Math.hypot(...v); });
  if (q.length !== 4) return false;
  const len = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]); let [a, b, c, d] = q; if (len(a, b) < len(b, c)) [a, b, c, d] = [b, c, d, a];         // ab ve cd uzun kenarlar
  const w = (len(b, c) + len(d, a)) / 2, l = (len(a, b) + len(c, d)) / 2; if (w < 3 || w > 22 || l > 45) return false;
  const mid = (p, r) => [(p[0] + r[0]) / 2, (p[1] + r[1]) / 2], s = mid(d, a), e = mid(b, c), t = Math.min(0.48, w / 2 / l), h = y + w / 2 * 0.42;
  const R = [s[0] + (e[0] - s[0]) * t, h, s[1] + (e[1] - s[1]) * t], Q = [s[0] + (e[0] - s[0]) * (1 - t), h, s[1] + (e[1] - s[1]) * (1 - t)], K = p => [p[0], y, p[1]];
  for (const f of [[K(a), K(b), Q, R], [K(b), K(c), Q], [K(c), K(d), R, Q], [K(d), K(a), R]]) {
    const A = new THREE.Vector3(...f[0]), B = new THREE.Vector3(...f[1]), n = B.clone().sub(A).cross(new THREE.Vector3(...f[2]).sub(A)).normalize(), flip = n.y < 0; if (flip) n.negate();
    const dir = B.clone().sub(A).normalize(), T = 1.3, uv = p => { const v = new THREE.Vector3(...p).sub(A), u = v.dot(dir); return [u / T, Math.sqrt(Math.max(0, v.lengthSq() - u * u)) / T]; };
    for (let k = 1; k < f.length - 1; k++) for (const i of flip ? [0, k + 1, k] : [0, k, k + 1]) { to.p.push(...f[i]); to.n.push(n.x, n.y, n.z); to.u.push(...uv(f[i])); }
  }
  return true;
}

/** Çevreyi kurar. Dönen nesne: { group, ground (tıklanabilir zeminler), count, tallest, streets, setGround('harita' | 'uydu'), blocked(x, z), dispose() } */
export async function buildSite(house, site, sky, { light = false } = {}) {
  // gök ışığı sabit dokudan gelir: turda sahneye takılan oda yansıması dışarıya bulaşmasın
  const mat = o => { const m = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0, envMap: sky, ...o }); m.envMapIntensity = 0.5; return m; };
  const bb = house.bounds, f = frame(site, bb.cx, bb.cz), group = new THREE.Group(), textures = [], ground = []; group.name = 'arsa';
  // zemin pikseli göz hizasında bulanık kalmasın diye ayak altına ince pürüz eklenir, uzakta kaybolur; alanın kenarı ufkun rengine karışır
  const grainy = (M, k) => { M.onBeforeCompile = s => {
    s.uniforms.grain = { value: grainTexture() };
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vGr;').replace('#include <fog_vertex>', '#include <fog_vertex>\nvGr = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vGr; uniform sampler2D grain;')
      .replace('#include <map_fragment>', `#include <map_fragment>\nfloat grF = 1.0 - smoothstep( 6.0, 70.0, distance( cameraPosition, vGr ) );\nfloat grV = texture2D( grain, vGr.xz * 0.9 ).g * 0.6 + texture2D( grain, vGr.zx * 0.21 ).g * 0.4;\ndiffuseColor.rgb *= mix( 1.0, ${(1 - k / 2).toFixed(2)} + ${k.toFixed(2)} * grV, grF );`)
      .replace('#include <fog_fragment>', `#include <fog_fragment>\n#ifdef USE_FOG\ngl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor, smoothstep( ${(RADIUS * 0.84).toFixed(1)}, ${RADIUS.toFixed(1)}, distance( vGr.xz, vec2( ${bb.cx.toFixed(2)}, ${bb.cz.toFixed(2)} ) ) ) );\n#endif`);
  }; M.customProgramCacheKey = () => 'zemin' + k + bb.cx.toFixed(2) + bb.cz.toFixed(2); return M; };
  const makeGround = (layers, k) => {
    const g = new THREE.Group(), mats = layers.map(({ canvas }) => { const t = new THREE.CanvasTexture(canvas); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; textures.push(t); return grainy(mat({ map: t }), k); });
    layers.forEach((l, i) => { const m = sheet(f, l.box, layers[i - 1]?.box, mats[i], i === layers.length - 1); ground.push(m); g.add(m); }); group.add(g);
    return { g, mats, layers };
  };

  const square = r => [f.X0 - r / f.metre, f.Y0 - r / f.metre, f.X0 + r / f.metre, f.Y0 + r / f.metre];
  const feats = await loadFeatures(site, 14, RADIUS), list = await loadBuildings(feats, site), town = list.length > 600;       // sık yapılı yerde boşluklar beton, seyrek yerde kır zemini
  const map = makeGround([[150, light ? 2048 : 4096], [RADIUS, 2048]].map(([r, S]) => ({ canvas: drawGround(feats, square(r), S, f.metre, town), box: square(r) })), 1.1);
  const roofsMap = new THREE.Group(); group.add(roofsMap);

  // bahçe: büyük çimenlik yerine parselin ya da ev çevresindeki payın kendisi
  const yard = buildYard(house, site, mat, { light }); if (yard) group.add(yard.group); else house.grass.visible = false;

  const solids = [], roofParts = []; let tallest = 0;
  const boxes = site => ({ x0: bb.x0 - site, x1: bb.x1 + site, z0: bb.z0 - site, z1: bb.z1 + site });
  {
    const H = boxes(0.3), wall = [], tint = new THREE.Color(), tiled = { p: [], n: [], u: [] }, flatRoof = [];
    for (const b of list) {
      const rings = b.rings.map(r => r.map(p => f.local(...p))), o = rings[0];
      const cx = o.reduce((s, p) => s + p[0], 0) / o.length, cz = o.reduce((s, p) => s + p[1], 0) / o.length;
      // arsanın üstündeki bugünkü yapı yeni evin yerindedir: gösterilmez
      let over = !!yard?.inside(cx, cz);
      if (yard && !over && Math.hypot(cx - bb.cx, cz - bb.cz) < 150) {          // dörtte birinden çoğu parselin içindeyse o da eski yapıdır; daha azı veri kaymasıdır, komşu sayılır
        const X = o.map(p => p[0]), Z = o.map(p => p[1]), x0 = Math.min(...X), z0 = Math.min(...Z), w = Math.max(...X) - x0, d = Math.max(...Z) - z0; let n = 0, k = 0;
        for (let i = 0.5; i < 10; i++) for (let j = 0.5; j < 10; j++) { const x = x0 + w * i / 10, z = z0 + d * j / 10; if (inRing(x, z, o)) { n++; if (yard.inside(x, z)) k++; } }
        over = k > n * 0.25;
      }
      for (let i = 0; i <= 4 && !over; i++) for (let j = 0; j <= 4 && !over; j++) over = inRing(H.x0 + (H.x1 - H.x0) * i / 4, H.z0 + (H.z1 - H.z0) * j / 4, o);
      if (over) continue;
      if (Math.hypot(cx - bb.cx, cz - bb.cz) < 70) tallest = Math.max(tallest, b.h);
      const seed = Math.abs(Math.round(cx * 7.3) * 31 + Math.round(cz * 5.1) * 17), floors = Math.max(1, Math.round((b.h - b.base) / 3)), y0 = GROUND + b.base, y1 = GROUND + b.h;
      tint.set(TINTS[seed % TINTS.length]);
      const pos = [], nor = [], uv = [], col = [];
      for (const [ri, r] of rings.entries()) {
        const A = r.reduce((s, p, i) => { const q = r[(i + 1) % r.length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0), s = (A > 0) === (ri === 0) ? 1 : -1;       // yüzler dışarı baksın
        for (let i = 0; i < r.length; i++) {
          const p = r[i], q = r[(i + 1) % r.length], dx = q[0] - p[0], dz = q[1] - p[1], len = Math.hypot(dx, dz); if (len < 0.05) continue;
          const n = [s * dz / len, 0, -s * dx / len], bays = len < 2 ? 0 : Math.max(1, Math.round(len / 3.2)), u0 = (seed + i) % 4;
          const quad = [[p, y0, u0, 0], [q, y0, u0 + bays, 0], [q, y1, u0 + bays, floors], [p, y1, u0, floors]];
          for (const k of s > 0 ? [1, 0, 3, 1, 3, 2] : [0, 1, 2, 0, 2, 3]) { const [v, y, a, c] = quad[k]; pos.push(v[0], y, v[1]); nor.push(...n); uv.push(a / 4, c / 4); col.push(tint.r, tint.g, tint.b); }
        }
      }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); wall.push(g);
      const V = r => r.map(p => new THREE.Vector2(p[0], p[1])), flat = rings.flat(), merc = b.rings.flat(), rp = [], rm = [];
      for (const t of THREE.ShapeUtils.triangulateShape(V(o), rings.slice(1).map(V))) {
        const [a, c, d] = t.map(i => flat[i]), up = (c[0] - a[0]) * (d[1] - a[1]) - (c[1] - a[1]) * (d[0] - a[0]) < 0;
        for (const i of up ? t : [t[0], t[2], t[1]]) { rp.push(flat[i][0], y1, flat[i][1]); rm.push(merc[i]); }
      }
      roofParts.push({ rp, rm });
      // dört köşeli, çok büyük olmayan binaya kırma çatı (temsili: çatı biçimi bu veride yok), ötekilere düz çatı
      if (!(rings.length === 1 && seed % 4 && b.h < 24 && hipRoof(o, y1, tiled))) flatRoof.push(rp);
      const xs = o.map(p => p[0]), zs = o.map(p => p[1]);
      if (b.base < 2) solids.push({ o, x0: Math.min(...xs), x1: Math.max(...xs), z0: Math.min(...zs), z1: Math.max(...zs) });
    }
    const add = (g, material, to = group) => { const M = new THREE.Mesh(g, material); M.castShadow = M.receiveShadow = true; M.name = 'komsu'; to.add(M); };
    if (wall.length) { const F = facadeTexture(); add(mergeGeometries(wall), mat({ map: F.map, roughnessMap: F.roughnessMap, vertexColors: true, color: 0xcfcfcf })); wall.forEach(g => g.dispose()); }
    const geo = (p, n, u) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(u, 2)); return g; };
    if (tiled.p.length) { const T = roofTile('kirmizi'); add(geo(tiled.p, tiled.n, tiled.u), mat({ map: T.map, normalMap: T.normalMap, color: 0xa08c84, roughness: 0.95 }), roofsMap); }
    const fp = flatRoof.flat(); if (fp.length) add(geo(fp, fp.map((_, i) => (i % 3 === 1 ? 1 : 0)), Array.from({ length: fp.length / 3 * 2 }, (_, i) => fp[(i >> 1) * 3 + (i % 2) * 2] / 3)), mat({ map: grainTexture(), color: 0xb9b4aa }), roofsMap);
  }
  // ağaçlar: orman ve parkların içine serpilir (tek tek yerleri bu veride yok)
  {
    const wood = new THREE.Group(), rnd = (s => () => (s = (s * 16807) % 2147483647) / 2147483647)(91), max = light ? 25 : 70; let n = 0;
    const paths = feats.filter(q => q.layer === 'transportation' && q.p.brunnel !== 'tunnel').flatMap(q => q.geom.map(r => r.map(p => f.local(...p))));
    const nearRoad = (x, z) => paths.some(r => r.some((p, i) => i && segDist(x, z, r[i - 1], p) < 4.5));
    const areas = feats.filter(q => q.layer === 'landcover' && (q.p.class === 'wood' || /park|garden|orchard/.test(q.p.subclass || ''))).map(q => q.geom.map(r => r.map(p => f.local(...p))));
    for (let k = 0; k < 6000 && n < max && areas.length; k++) {
      const a = rnd() * Math.PI * 2, d = 12 + rnd() * 210, x = bb.cx + Math.cos(a) * d, z = bb.cz + Math.sin(a) * d;
      if (yard?.inside(x, z) || yard?.near(x, z, 2) || (x > bb.x0 - 2 && x < bb.x1 + 2 && z > bb.z0 - 2 && z < bb.z1 + 2)) continue;
      if (!areas.some(r => inRing(x, z, r[0]) && !r.slice(1).some(h => inRing(x, z, h))) || blocked(x, z, 1.8) || nearRoad(x, z)) continue;
      const s = 1.1 + rnd() * 0.9; put(wood, n % 3 === 1 ? 'agac2_hafif' : 'agac1_hafif', { x, y: GROUND, z, rot: rnd() * 6, w: 3.2 * s, h: 4.3 * s, d: 3.2 * s }); n++;
    }
    if (n) group.add(mergeStatic(wood));
  }

  // ── uydu görüntüsü
  let photo = null;
  async function setGround(kind) {
    if (kind === 'uydu' && !photo) {
      const P = makeGround(await loadImagery(site), 1.1), L = P.layers, parts = L.map(() => []), R = new THREE.Group();       // çatılar görüntünün o binaya düşen parçasını taşır
      for (const { rp, rm } of roofParts) if (rp.length) {
        const near = rm.every(([X, Y]) => X > L[0].box[0] && X < L[0].box[2] && Y > L[0].box[1] && Y < L[0].box[3]) ? 0 : L.length - 1, B = L[near].box, g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(rp, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(rp.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
        g.setAttribute('uv', new THREE.Float32BufferAttribute(rm.flatMap(([X, Y]) => [(X - B[0]) / (B[2] - B[0]), 1 - (Y - B[1]) / (B[3] - B[1])]), 2)); parts[near].push(g);
      }
      parts.forEach((gs, i) => { if (gs.length) { const M = new THREE.Mesh(mergeGeometries(gs), P.mats[i]); M.castShadow = M.receiveShadow = true; R.add(M); gs.forEach(g => g.dispose()); } });
      group.add(R); photo = { ...P, R };
    }
    const sat = kind === 'uydu'; map.g.visible = roofsMap.visible = !sat; if (photo) photo.g.visible = photo.R.visible = sat;
  }

  /** Komşu binanın içi ya da duvar dibi mi, gezilebilen alanın dışı mı? */
  function blocked(x, z, R = 0.35) {
    if (Math.hypot(x - bb.cx, z - bb.cz) > RADIUS - 60 || yard?.blocked(x, z, R)) return true;
    for (const s of solids) {
      if (x < s.x0 - R || x > s.x1 + R || z < s.z0 - R || z > s.z1 + R) continue;
      if (inRing(x, z, s.o)) return true;
      for (let i = 0; i < s.o.length; i++) if (segDist(x, z, s.o[i], s.o[(i + 1) % s.o.length]) < R) return true;
    }
    return false;
  }
  const streets = streetNames(feats, f.X0, f.Y0, f.metre).map(q => { const [x, z] = f.local(q.X, q.Y); return { n: q.n, x, z }; });
  return { group, ground, frame: f, count: solids.length, tallest, streets, setGround, blocked, dispose() { textures.forEach(t => t.dispose()); } };
}
const TINTS = ['#efe9dd', '#e6dccb', '#f3efe8', '#e2d3bd', '#d9d6cf', '#ead9c6', '#dfe0dc', '#e8cfb8', '#f1e6c8', '#cfd4d2'];
