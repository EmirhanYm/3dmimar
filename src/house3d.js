// Analiz sonucundan (assemble çıktısı) 3D ev kurar ve yürüme için gereken verileri döndürür.
// Hiçbir koordinat elle girilmez: her şey katların ızgara verisinden üretilir.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RES, maskRects } from './analyze.js';
import { MAT, FLOOR, FLOOR_TILE } from './materials.js';
import { furnishFloor } from './furniture.js';

const EXTERIOR = /teras|balkon|bah[çc]e|veranda|avlu/iu;

export function buildHouse(model) {
  const { floors, floorHeight: FH, clearHeight: H } = model;
  const root = new THREE.Group();
  const levels = floors.map(() => new THREE.Group());
  const slabs = floors.map(() => new THREE.Group());   // i. katın tavanı / bir üst katın döşemesi
  const roof = new THREE.Group(), out = new THREE.Group(), lamps = new THREE.Group();
  levels.forEach(g => root.add(g)); slabs.forEach(g => root.add(g)); root.add(roof, out, lamps);
  const colBoxes = [], floorMeshes = [], wallMeshes = [];

  // ── birleştirilmiş kutu çizimi (malzeme başına tek mesh)
  const makeBatch = () => new Map();
  const addBox = (batch, mat, x1, y1, z1, x2, y2, z2) => {
    if (x2 - x1 < 1e-4 || y2 - y1 < 1e-4 || z2 - z1 < 1e-4) return;
    const g = new THREE.BoxGeometry(x2 - x1, y2 - y1, z2 - z1); g.translate((x1 + x2) / 2, (y1 + y2) / 2, (z1 + z2) / 2);
    if (!batch.has(mat)) batch.set(mat, []); batch.get(mat).push(g);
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
    const isStair = i => f.stairMask[i] >= 0;
    const isFloor = i => !f.outside[i] && !f.wall[i] && !isStair(i) && (f.opening[i] !== 2 || isWalkWin(f, i));
    const interior = i => !f.outside[i] && !f.wall[i] && !isExt(i);
    const cx = x => (x - X0) / RES, cz = z => (z - Z0) / RES;
    const cellAt = (x, z) => { const i = Math.floor(cx(x)), j = Math.floor(cz(z)); return (i < 0 || j < 0 || i >= W || j >= Hh) ? -1 : j * W + i; };
    const wx = c => X0 + c * RES, wz = c => Z0 + c * RES;
    return { f, li, X0, Z0, W, Hh, y0, exteriorRoom, isExt, isStair, isFloor, interior, cellAt, wx, wz };
  });
  function isWalkWin(f, i) {
    for (const o of f.openings) if (o.kind === 'window' && o.sill === 0) {
      const x = i % f.W, y = (i / f.W) | 0;
      if (x >= o.gap.x0 && x <= o.gap.x1 && y >= o.gap.y0 && y <= o.gap.y1) return true;
    }
    return false;
  }

  for (const L of info) {
    const { f, li, W, Hh, y0, wx, wz, isExt, interior } = L;
    const g = levels[li], batch = makeBatch(), wallBatch = makeBatch();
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
      addBox(wallBatch, MAT.wall, x1, y0, z1, x2, y0 + H, z2);
      addBox(batch, MAT.skirt, x1 - 0.012, y0, z1 - 0.012, x2 + 0.012, y0 + 0.08, z2 + 0.012);
      colBoxes.push({ x1, x2, z1, z2, y1: y0, y2: y0 + H });
    }
    for (const r of maskRects(W, Hh, i => para[i])) {
      const x1 = wx(r.x0), x2 = wx(r.x1 + 1), z1 = wz(r.y0), z2 = wz(r.y1 + 1);
      if (li === 0) { addBox(batch, MAT.sill, x1, y0, z1, x2, y0 + 0.06, z2); continue; }   // zeminde bordür
      addBox(batch, MAT.wall, x1, y0, z1, x2, y0 + 0.12, z2);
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
      const a = ax ? x1 : z1, b = ax ? x2 : z2, n1 = ax ? z1 : x1, n2 = ax ? z2 : x2, c = (n1 + n2) / 2, t = n2 - n1;
      const col = (u1, u2, m1, m2, yb) => colBoxes.push(ax ? { x1: Math.min(u1, u2), x2: Math.max(u1, u2), z1: Math.min(m1, m2), z2: Math.max(m1, m2), y1: y0, y2: y0 + yb }
                                                         : { x1: Math.min(m1, m2), x2: Math.max(m1, m2), z1: Math.min(u1, u2), z2: Math.max(u1, u2), y1: y0, y2: y0 + yb });
      if (o.kind === 'pass') continue;
      const head = o.kind === 'door' ? o.height : o.sill + o.height;
      if (head < H - 0.01) U(a, b, n1, n2, head, H, MAT.wall, wallBatch);
      if (o.kind === 'window' && o.sill > 0) {
        U(a, b, n1, n2, 0, o.sill, MAT.wall, wallBatch); col(a, b, n1, n2, o.sill);
        U(a, b, c - 0.01, c + 0.01, o.sill, head, MAT.glass);
        U(a, b, c - 0.04, c + 0.04, o.sill, o.sill + 0.06, MAT.frame); U(a, b, c - 0.04, c + 0.04, head - 0.06, head, MAT.frame);
        U(a, a + 0.06, c - 0.04, c + 0.04, o.sill, head, MAT.frame); U(b - 0.06, b, c - 0.04, c + 0.04, o.sill, head, MAT.frame);
        if (b - a > 1.1) U((a + b) / 2 - 0.03, (a + b) / 2 + 0.03, c - 0.04, c + 0.04, o.sill, head, MAT.frame);
        U(a - 0.04, b + 0.04, n1 - 0.05, n2 + 0.05, o.sill - 0.03, o.sill, MAT.sill);       // denizlik
        col(a, b, c - 0.02, c + 0.02, head);
      } else if (o.kind === 'window') {          // sürgülü balkon kapısı
        const mid = (a + b) / 2;
        U(a, mid + 0.03, c - 0.03, c - 0.01, 0.03, head, MAT.glass);
        U(a, a + 0.06, c - 0.04, c + 0.04, 0, head, MAT.frame); U(mid - 0.03, mid + 0.03, c - 0.04, c + 0.04, 0, head, MAT.frame);
        U(b - 0.06, b, c - 0.04, c + 0.04, 0, head, MAT.frame); U(a, b, c - 0.04, c + 0.04, head - 0.06, head, MAT.frame);
        U(a, b, c - 0.05, c + 0.05, 0, 0.02, MAT.frame);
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
        U(hu, hu + du, m0, m1, 0.01, head - 0.01, MAT.doorLeaf);
        const mh = m1 - sw * 0.07;
        U(hu - 0.035 * Math.sign(du), hu + du + 0.035 * Math.sign(du), mh - 0.06, mh + 0.06, 1.0, 1.02, MAT.steel);
        if (leafCol) col(hu, hu + du, m0, m1, head);
      }
    }
    flush(wallBatch, g, { list: wallMeshes });

    // ── döşemeler: oda malzemesine göre, dünya koordinatlı doku
    const kindOf = i => { const r = f.roomId[i]; if (r < 0) return 'ser'; return L.exteriorRoom[r] ? 'ter' : (f.rooms[r].material === 'parke' ? 'par' : 'ser'); };
    for (const kind of ['par', 'ser', 'ter']) {
      const geos = [];
      for (const r of maskRects(W, Hh, i => L.isFloor(i) && kindOf(i) === kind)) {
        const x1 = wx(r.x0), x2 = wx(r.x1 + 1), z1 = wz(r.y0), z2 = wz(r.y1 + 1);
        const geo = new THREE.PlaneGeometry(x2 - x1, z2 - z1); geo.rotateX(-Math.PI / 2); geo.translate((x1 + x2) / 2, 0, (z1 + z2) / 2);
        const p = geo.attributes.position, uv = geo.attributes.uv, sc = FLOOR_TILE[kind];
        for (let k = 0; k < uv.count; k++) uv.setXY(k, p.getX(k) / sc, -p.getZ(k) / sc);
        geos.push(geo);
      }
      if (!geos.length) continue;
      const m = new THREE.Mesh(mergeGeometries(geos), FLOOR[kind]); m.position.y = y0 + 0.004; m.receiveShadow = true;
      g.add(m); floorMeshes.push(m); geos.forEach(x => x.dispose());
    }

    // ── merdiven basamakları (basamak numarasına göre yükseklik)
    if (f.stair) {
      const n = f.stair.n, rise = FH / n, sb = makeBatch(), treads = makeBatch();
      for (let k = 1; k <= n; k++) for (const r of maskRects(W, Hh, i => f.stairMask[i] === k)) {
        const x1 = wx(r.x0), x2 = wx(r.x1 + 1), z1 = wz(r.y0), z2 = wz(r.y1 + 1), top = y0 + k * rise;
        addBox(sb, MAT.wall, x1, y0, z1, x2, top - 0.04, z2);
        addBox(treads, MAT.oak, x1, top - 0.04, z1, x2, top, z2);
      }
      flush(sb, g); flush(treads, g, { list: floorMeshes });
      L.rise = rise;
    }

    // ── tavan lambaları (yalnızca turda)
    for (const r of f.rooms) if (r.cells && r.area > 2 && !L.exteriorRoom[r.id]) {
      let sx = 0, sz = 0; for (const i of r.cells) { sx += i % W; sz += (i / W) | 0; }
      const lx = wx(sx / r.cells.length + 0.5), lz = wz(sz / r.cells.length + 0.5);
      const m = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.05, 28), MAT.ceilLamp); m.position.set(lx, y0 + H - 0.025, lz); lamps.add(m);
    }

    // ── mobilya (planın tefriş katmanından)
    furnishFloor({ f, L, group: g, colBoxes, y0, H });
    flush(batch, g);
  }

  // ── katlar arası döşeme, çatı
  for (const L of info) {
    const { f, li, W, Hh, y0, wx, wz } = L;
    const up = info[li + 1];
    const sb = makeBatch();
    if (up) {
      // üst katın kapladığı her yer (merdiven boşluğu hariç) döşeme
      for (const r of maskRects(up.W, up.Hh, i => !up.f.outside[i] && !up.isStair(i))) {
        addBox(sb, MAT.slab, up.wx(r.x0), y0 + H, up.wz(r.y0), up.wx(r.x1 + 1), up.y0, up.wz(r.y1 + 1));
      }
      flush(sb, slabs[li]);
      // üst katta merdiven boşluğu korkuluğu: boşluğa komşu zemin hücreleri (alt merdivenin son iki basamağı hariç)
      const rail = new Uint8Array(up.W * up.Hh), n = f.stair?.n ?? 0;
      for (let j = 1; j < up.Hh - 1; j++) for (let i = 1; i < up.W - 1; i++) {
        const c = j * up.W + i; if (!up.isFloor(c)) continue;
        for (const d of [1, -1, up.W, -up.W]) {
          const v = c + d; if (!up.isStair(v)) continue;
          const vx = up.wx(v % up.W + 0.5), vz = up.wz(((v / up.W) | 0) + 0.5), lc = L.cellAt(vx, vz);
          const k = lc >= 0 ? f.stairMask[lc] : -1;
          if (k < n - 1) { rail[c] = 1; break; }
        }
      }
      const rb = makeBatch();
      for (const r of maskRects(up.W, up.Hh, i => rail[i])) {
        const x1 = up.wx(r.x0), x2 = up.wx(r.x1 + 1), z1 = up.wz(r.y0), z2 = up.wz(r.y1 + 1);
        addBox(rb, MAT.glass, x1, up.y0, z1, x2, up.y0 + 1.0, z2); addBox(rb, MAT.walnut, x1 - 0.01, up.y0 + 1.0, z1 - 0.01, x2 + 0.01, up.y0 + 1.05, z2 + 0.01);
        colBoxes.push({ x1, x2, z1, z2, y1: up.y0, y2: up.y0 + 1.05 });
      }
      flush(rb, levels[li + 1]);
    }
    // çatı: bu katın iç mekânı olup üst katın örtmediği yerler
    const covered = i => {
      if (!up) return false;
      const x = wx(i % W + 0.5), z = wz(((i / W) | 0) + 0.5), k = up.cellAt(x, z);
      return k >= 0 && !up.f.outside[k];
    };
    const roofCell = new Uint8Array(W * Hh);
    for (let i = 0; i < W * Hh; i++) roofCell[i] = !f.outside[i] && !L.isExt(i) && !covered(i) ? 1 : 0;
    // dış duvar hücreleri teras korkuluğu değilse çatıya dahil
    const rf = makeBatch(), ry = y0 + H;
    for (const r of maskRects(W, Hh, i => roofCell[i])) addBox(rf, MAT.slab, wx(r.x0), ry, wz(r.y0), wx(r.x1 + 1), ry + 0.3, wz(r.y1 + 1));
    const ring = Math.round(0.15 / RES);
    const edge = new Uint8Array(W * Hh);
    for (let j = 0; j < Hh; j++) for (let i = 0; i < W; i++) {
      const c = j * W + i; if (!roofCell[c]) continue;
      for (let s = 1; s <= ring && !edge[c]; s++) for (const [dx, dy] of [[s, 0], [-s, 0], [0, s], [0, -s]]) {
        const x = i + dx, y = j + dy; if (x < 0 || y < 0 || x >= W || y >= Hh || !roofCell[y * W + x]) { edge[c] = 1; break; }
      }
    }
    for (const r of maskRects(W, Hh, i => edge[i])) addBox(rf, MAT.wall, wx(r.x0), ry + 0.3, wz(r.y0), wx(r.x1 + 1), ry + 0.7, wz(r.y1 + 1));
    for (const r of maskRects(W, Hh, i => roofCell[i] && !edge[i])) addBox(rf, MAT.roofTop, wx(r.x0), ry + 0.3, wz(r.y0), wx(r.x1 + 1), ry + 0.32, wz(r.y1 + 1));
    flush(rf, roof);
  }

  // ── çevre
  const bb = bounds(info, FH, floors.length);
  {
    const grass = new THREE.Mesh(new THREE.PlaneGeometry(260, 260), MAT.grass); grass.rotation.x = -Math.PI / 2; grass.position.set(bb.cx, -0.02, bb.cz);
    grass.receiveShadow = true; out.add(grass); floorMeshes.push(grass);
    const g0 = info[0], ob = makeBatch();
    for (const r of maskRects(g0.W, g0.Hh, i => !g0.f.outside[i])) addBox(ob, MAT.slab, g0.wx(r.x0), -0.2, g0.wz(r.y0), g0.wx(r.x1 + 1), -0.015, g0.wz(r.y1 + 1));
    flush(ob, out, { cast: false });
    const trees = [[-8, -6, 1.4], [-9, 0.6, 1.2], [8, -5, 1.5], [9, 1.1, 1.3], [-3, 9, 1.2], [6, 9, 1.4], [-10, 0.3, 1.1], [3, -8, 1.3]];
    for (const [ex, ez, s] of trees) {
      const x = ex < 0 ? bb.x0 + ex : bb.x1 + ex - 1, z = bb.cz + ez * (bb.z1 - bb.z0) / 10;
      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.12 * s, 0.18 * s, 2.2 * s, 8), MAT.bark); trunk.position.set(x, 1.1 * s, z); trunk.castShadow = true; out.add(trunk);
      const crown = new THREE.Mesh(new THREE.IcosahedronGeometry(1.3 * s, 1), MAT.green); crown.position.set(x, 2.9 * s, z); crown.castShadow = true; out.add(crown);
    }
  }

  // ── yürüme: bir noktadaki olası zemin yükseklikleri
  function floorCandidates(x, z) {
    const c = [];
    for (const L of info) {
      const i = L.cellAt(x, z);
      if (i < 0) { if (L.li === 0) c.push(0); continue; }
      if (L.f.outside[i]) { if (L.li === 0) c.push(0); continue; }
      if (L.isFloor(i)) c.push(L.y0);
      const k = L.f.stairMask[i]; if (k >= 0 && L.rise) c.push(L.y0 + k * L.rise);
    }
    return c;
  }

  return { root, levels, slabs, roof, out, lamps, colBoxes, floorMeshes, wallMeshes, floorCandidates, info, bounds: bb, ...spotsAndLabels(info, FH) };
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
  if (entrance) spots.unshift(entrance);
  return { spots, labels };
}
