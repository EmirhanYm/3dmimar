// 3D evin yapı geometrisini başka programlara (SketchUp vb.) aktarılabilir sade bir yapıya çevirir.
// Çıktı metre cinsindendir; SketchUp eksenleri: X doğu, Y kuzey (plan yukarısı), Z yukarı.
// Izgara maskeleri kapalı çokgenlere (dış sınır + delikler) dönüştürülür, böylece duvarlar
// tek parça, itilip çekilebilir katılar olarak kurulabilir.

/** Maske → bölgeler: [{ outer: [[x,y],…] (saat yönü tersi), holes: [[[x,y],…] (saat yönü)] }], ızgara köşe koordinatlarında. */
export function maskRegions(W, H, mask) {
  const m = new Uint8Array(W * H);
  for (let i = 0; i < W * H; i++) m[i] = mask[i] ? 1 : 0;
  // yalnızca köşeden değen hücreler (eyer noktası) çokgeni kendine değdirir: araya hücre eklenerek giderilir
  for (let pass = 0, changed = true; changed && pass < 12; pass++) {
    changed = false;
    for (let j = 0; j < H - 1; j++) for (let i = 0; i < W - 1; i++) {
      const a = m[j * W + i], b = m[j * W + i + 1], c = m[(j + 1) * W + i], d = m[(j + 1) * W + i + 1];
      if (a && d && !b && !c) { m[j * W + i + 1] = 1; changed = true; }
      else if (b && c && !a && !d) { m[j * W + i] = 1; changed = true; }
    }
  }
  const inside = (i, j) => i >= 0 && j >= 0 && i < W && j < H && m[j * W + i] === 1;
  const V = (x, y) => y * (W + 1) + x;
  const next = new Map();
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    if (!inside(i, j)) continue;
    if (!inside(i, j - 1)) next.set(V(i, j), V(i + 1, j));
    if (!inside(i + 1, j)) next.set(V(i + 1, j), V(i + 1, j + 1));
    if (!inside(i, j + 1)) next.set(V(i + 1, j + 1), V(i, j + 1));
    if (!inside(i - 1, j)) next.set(V(i, j + 1), V(i, j));
  }
  const loops = [];
  for (const start of [...next.keys()]) {
    if (!next.has(start)) continue;
    const pts = []; let v = start;
    while (next.has(v)) { const n = next.get(v); next.delete(v); pts.push([v % (W + 1), Math.floor(v / (W + 1))]); v = n; }
    // doğrusal ara noktaları at
    const s = [];
    for (let k = 0; k < pts.length; k++) {
      const p = pts[(k + pts.length - 1) % pts.length], q = pts[k], r = pts[(k + 1) % pts.length];
      if ((q[0] - p[0]) * (r[1] - q[1]) - (q[1] - p[1]) * (r[0] - q[0]) !== 0) s.push(q);
    }
    if (s.length >= 4) loops.push(s);
  }
  // ekran koordinatında (y aşağı) dış sınırlar saat yönünde döner; y yukarı eksende işaret tersine döner
  const area = l => { let a = 0; for (let k = 0; k < l.length; k++) { const p = l[k], q = l[(k + 1) % l.length]; a += p[0] * q[1] - q[0] * p[1]; } return a / 2; };
  const outers = [], holes = [];
  for (const l of loops) (area(l) > 0 ? outers : holes).push(l);
  const inPoly = (pt, l) => {
    let c = false; const [x, y] = pt;
    for (let k = 0, n = l.length, j = n - 1; k < n; j = k++) {
      const [xi, yi] = l[k], [xj, yj] = l[j];
      if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c;
    }
    return c;
  };
  const regions = outers.map(o => ({ outer: o, holes: [], a: Math.abs(area(o)) }));
  for (const h of holes) {
    const p = [h[0][0] + 0.5 * Math.sign(h[1][0] - h[0][0] || 0), h[0][1] + 0.5 * Math.sign(h[1][1] - h[0][1] || 0)];
    let best = null;
    for (const r of regions) if (inPoly(p, r.outer) && (!best || r.a < best.a)) best = r;
    if (best) best.holes.push(h);
  }
  return regions.map(({ outer, holes }) => ({ outer, holes }));
}

/** Kapalı çokgeni Douglas–Peucker ile sadeleştirir (eğik merdiven basamaklarının 2.5 cm'lik dişlerini düzeltir). */
export function simplifyLoop(pts, tol) {
  if (pts.length <= 4) return pts;
  const d2 = (p, a, b) => {
    const dx = b[0] - a[0], dy = b[1] - a[1], L = dx * dx + dy * dy;
    const t = L ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L)) : 0;
    const x = a[0] + t * dx - p[0], y = a[1] + t * dy - p[1]; return x * x + y * y;
  };
  const dp = (arr) => {
    let md = -1, mi = 0;
    for (let i = 1; i < arr.length - 1; i++) { const d = d2(arr[i], arr[0], arr[arr.length - 1]); if (d > md) { md = d; mi = i; } }
    if (md <= tol * tol) return [arr[0], arr[arr.length - 1]];
    const l = dp(arr.slice(0, mi + 1)), r = dp(arr.slice(mi));
    return l.slice(0, -1).concat(r);
  };
  // en uzak iki noktadan bölünür
  let far = 0, fd = -1; for (let i = 1; i < pts.length; i++) { const d = (pts[i][0] - pts[0][0]) ** 2 + (pts[i][1] - pts[0][1]) ** 2; if (d > fd) { fd = d; far = i; } }
  const a = dp(pts.slice(0, far + 1)), b = dp(pts.slice(far).concat([pts[0]]));
  const out = a.slice(0, -1).concat(b.slice(0, -1));
  return out.length >= 3 ? out : pts;
}

export function exportHouse(house, model) {
  const { info, bounds } = house, FH = model.floorHeight, H = model.clearHeight;
  const OX = bounds.x0, OY = bounds.z1;
  const mm = v => Math.round(v * 1000);            // milimetre, tam sayı
  const smooth = rs => rs.map(r => ({ o: simplifyLoop(r.o, 20), h: r.h.map(h => simplifyLoop(h, 20)) }));
  const levelOut = [];
  for (const L of info) {
    const { f, li, W, Hh, y0, wx, wz } = L;
    const P = ([x, y]) => [mm(wx(x) - OX), mm(OY - wz(y))];
    const regs = mask => maskRegions(W, Hh, mask).map(r => ({ o: r.outer.map(P).reverse(), h: r.holes.map(h => h.map(P).reverse()) }));
    const rect = (x1, x2, z1, z2) => [mm(x1 - OX), mm(x2 - OX), mm(OY - z2), mm(OY - z1)];   // x0,x1,y0,y1
    const up = info[li + 1];
    const rooms = f.rooms.map(r => {
      const mk = new Uint8Array(W * Hh); for (const i of r.cells) mk[i] = 1;
      return { name: r.name, label: r.labelArea, area: +r.area.toFixed(2), mat: L.exteriorRoom[r.id] ? 'teras' : r.material, ext: !!L.exteriorRoom[r.id], reg: regs(mk) };
    });
    const openings = f.openings.map(o => ({
      kind: o.kind, axis: o.axis === 'x' ? 'x' : 'y', sill: o.sill, head: o.kind === 'door' ? o.height : o.sill + o.height, w: +o.width.toFixed(3), tag: o.tag || null,
      r: rect(o.x0 + f.shift[0], o.x1 + f.shift[0], o.z0 + f.shift[1], o.z1 + f.shift[1])
    }));
    const steps = [];
    if (f.stair && L.climbs) for (let k = 1; k <= f.stair.digits.length; k++) {
      const mk = new Uint8Array(W * Hh); for (let i = 0; i < W * Hh; i++) mk[i] = f.stairMask[i] === k ? 1 : 0;
      steps.push({ k, reg: smooth(regs(mk)) });
    }
    // bu katın tavanı: üst katın kapladığı yer (merdiven boşluğu hariç)
    let slab = null, rail = null;
    if (up) {
      const mk = new Uint8Array(up.W * up.Hh); for (let i = 0; i < mk.length; i++) mk[i] = !up.f.outside[i] && !up.isStair(i) ? 1 : 0;
      const P2 = ([x, y]) => [mm(up.wx(x) - OX), mm(OY - up.wz(y))];
      slab = maskRegions(up.W, up.Hh, mk).map(r => ({ o: r.outer.map(P2).reverse(), h: r.holes.map(h => h.map(P2).reverse()) }));
      const rl = new Uint8Array(up.W * up.Hh), n = f.stair?.n ?? 0;
      for (let j = 1; j < up.Hh - 1; j++) for (let i = 1; i < up.W - 1; i++) {
        const c = j * up.W + i; if (!up.isFloor(c)) continue;
        for (const d of [1, -1, up.W, -up.W]) {
          const v = c + d; if (!up.isStair(v)) continue;
          const lc = L.cellAt(up.wx(v % up.W + 0.5), up.wz(((v / up.W) | 0) + 0.5)), k = lc >= 0 ? f.stairMask[lc] : -1;
          if (k < n - 1) { rl[c] = 1; break; }
        }
      }
      rail = smooth(maskRegions(up.W, up.Hh, rl).map(r => ({ o: r.outer.map(P2).reverse(), h: r.holes.map(h => h.map(P2).reverse()) })));
    }
    // çatı: iç mekânı olup üst katın örtmediği yerler
    const roofCell = new Uint8Array(W * Hh);
    for (let i = 0; i < W * Hh; i++) {
      if (f.outside[i] || L.isExt(i)) continue;
      let cov = false;
      if (up) { const k = up.cellAt(wx(i % W + 0.5), wz(((i / W) | 0) + 0.5)); cov = k >= 0 && !up.f.outside[k]; }
      if (!cov) roofCell[i] = 1;
    }
    const ground = new Uint8Array(W * Hh); for (let i = 0; i < W * Hh; i++) ground[i] = f.outside[i] ? 0 : 1;
    const furn = (house.levels[li].userData.furniture || []).map(p => ({ ...p, at: [mm(p.at[0] - OX), mm(OY - p.at[1])] }));
    levelOut.push({
      li, z0: y0, walls: regs(L.full), parapets: regs(L.para), rooms, openings, steps, rise: f.stair ? FH / f.stair.n : null,
      slab, rail, roof: regs(roofCell), base: li === 0 ? regs(ground) : null, furniture: furn
    });
  }
  return { units: 'm', floorHeight: FH, clearHeight: H, size: [mm(bounds.x1 - bounds.x0), mm(bounds.z1 - bounds.z0)], levels: levelOut };
}
