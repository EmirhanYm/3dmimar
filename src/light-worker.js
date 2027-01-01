// Evin içinde ışığın sekmesini hesaplar (ayrı iş parçacığında; tur bu sırada sürer).
// Ev ve eşyalar küçük küplere (voksel) bölünür, havadaki ölçüm noktalarından ışınlar atılır. Her nokta, çevresinden gelen
// ışığın rengini ve ağırlıklı yönünü tutar. Üç kaynak ayrı hesaplanır: gök (pencerelerden), güneşin değdiği yüzeyler, lambalar.
// Işınların çarptığı yerler saklanır: saat değişince yalnızca güneş yeniden hesaplanır.
const PI = Math.PI, GROUND = 0.4, BOUNCES = 5;
let G = null;

/** Yüzey vokselleri: her birinin ortalama rengi vardır; yönü, ışının girdiği yüzden bilinir. */
function voxelize({ box, vs, tris }) {
  const nx = Math.ceil((box[3] - box[0]) / vs), ny = Math.ceil((box[4] - box[1]) / vs), nz = Math.ceil((box[5] - box[2]) / vs);
  const cell = new Int32Array(nx * ny * nz).fill(-1); let n = 0, cap = 1 << 18, col = new Float32Array(cap * 4);
  const h = vs * 0.5, [X, Y, Z] = box;
  for (const { pos, idx, albedo } of tris) for (let t = 0, m = idx ? idx.length : pos.length / 3; t < m; t += 3) {
    const a = (idx ? idx[t] : t) * 3, b = (idx ? idx[t + 1] : t + 1) * 3, c = (idx ? idx[t + 2] : t + 2) * 3;
    const ax = pos[a] - X, ay = pos[a + 1] - Y, az = pos[a + 2] - Z, ux = pos[b] - X - ax, uy = pos[b + 1] - Y - ay, uz = pos[b + 2] - Z - az, vx = pos[c] - X - ax, vy = pos[c + 1] - Y - ay, vz = pos[c + 2] - Z - az;
    const nu = Math.max(1, Math.ceil(Math.hypot(ux, uy, uz) / h)), nv = Math.max(1, Math.ceil(Math.hypot(vx, vy, vz) / h));
    for (let i = 0; i <= nu; i++) for (let j = 0; j <= nv; j++) {
      const u = i / nu, v = j / nv; if (u + v > 1.0001) break;
      const x = ((ax + ux * u + vx * v) / vs) | 0, y = ((ay + uy * u + vy * v) / vs) | 0, z = ((az + uz * u + vz * v) / vs) | 0;
      if (x < 0 || y < 0 || z < 0 || x >= nx || y >= ny || z >= nz) continue;
      const k = (z * ny + y) * nx + x; let s = cell[k];
      if (s < 0) { s = cell[k] = n++; if (n > cap) { cap *= 2; const q = new Float32Array(cap * 4); q.set(col); col = q; } }
      col[s * 4] += albedo[0]; col[s * 4 + 1] += albedo[1]; col[s * 4 + 2] += albedo[2]; col[s * 4 + 3]++;
    }
  }
  return { nx, ny, nz, cell, n, col };
}

/** Işın: çarptığı yüzey * 6 + girilen yüz; dışarı çıkarsa -1. max: bu uzaklıktan sonrası açık sayılır. Başladığı voksel sayılmaz. */
function cast(px, py, pz, dx, dy, dz, max = 1e9) {
  const { nx, ny, nz, cell, vs, box } = G;
  const ox = (px - box[0]) / vs, oy = (py - box[1]) / vs, oz = (pz - box[2]) / vs, end = max / vs;
  let x = Math.floor(ox), y = Math.floor(oy), z = Math.floor(oz);
  const sx = dx > 0 ? 1 : -1, sy = dy > 0 ? 1 : -1, sz = dz > 0 ? 1 : -1, ix = dx ? Math.abs(1 / dx) : 1e9, iy = dy ? Math.abs(1 / dy) : 1e9, iz = dz ? Math.abs(1 / dz) : 1e9;
  let tx = (dx > 0 ? x + 1 - ox : ox - x) * ix, ty = (dy > 0 ? y + 1 - oy : oy - y) * iy, tz = (dz > 0 ? z + 1 - oz : oz - z) * iz;
  for (;;) {
    let f, t;
    if (tx < ty && tx < tz) { t = tx; x += sx; tx += ix; f = dx > 0 ? 0 : 1; if (x < 0 || x >= nx) return -1; }
    else if (ty < tz) { t = ty; y += sy; ty += iy; f = dy > 0 ? 2 : 3; if (y < 0 || y >= ny) return -1; }
    else { t = tz; z += sz; tz += iz; f = dz > 0 ? 4 : 5; if (z < 0 || z >= nz) return -1; }
    if (t > end) return -1;
    if (x < 0 || y < 0 || z < 0 || x >= nx || y >= ny || z >= nz) continue;
    const s = cell[(z * ny + y) * nx + x]; if (s >= 0) return s * 6 + f;
  }
}
const NX = [-1, 1, 0, 0, 0, 0], NY = [0, 0, -1, 1, 0, 0], NZ = [0, 0, 0, 0, -1, 1];      // girilen yüzün dışa bakan yönü

/** Eşyanın ya da duvarın içinde kalan noktalar ölçmez (yanlarındaki yüzeyde leke yapar). Hava dışarıdan ve lambalardan yayılır; ulaşamadığı yer içerisidir. */
function dropBuried(at, P) {
  const { nx, ny, nz, cell, vs, box, kind, room, rooms, lamps } = G, air = new Uint8Array(cell.length), q = new Int32Array(cell.length); let n = 0;
  const vox = ([x, y, z]) => { const i = ((x - box[0]) / vs) | 0, j = ((y - box[1]) / vs) | 0, k = ((z - box[2]) / vs) | 0; return i < 0 || j < 0 || k < 0 || i >= nx || j >= ny || k >= nz ? -1 : (k * ny + j) * nx + i; };
  const add = c => { if (c >= 0 && cell[c] < 0 && !air[c]) { air[c] = 1; q[n++] = c; } };
  for (let i = 0; i < P; i++) if (kind[i] === 2) add(vox(at(i))); for (const l of lamps) add(vox([l.x, l.y - 0.3, l.z]));
  for (let a = 0; a < n; a++) { const c = q[a], x = c % nx, y = ((c / nx) | 0) % ny, z = (c / (nx * ny)) | 0; if (x) add(c - 1); if (x < nx - 1) add(c + 1); if (y) add(c - nx); if (y < ny - 1) add(c + nx); if (z) add(c - nx * ny); if (z < nz - 1) add(c + nx * ny); }
  const all = new Uint32Array(rooms), lost = new Uint32Array(rooms), bad = []; for (let i = 0; i < P; i++) if (kind[i] === 1) { const r = room[i], out = !air[vox(at(i))]; if (r >= 0) { all[r]++; if (out) lost[r]++; } if (out) bad.push(i); }
  for (const i of bad) if (room[i] < 0 || lost[room[i]] < all[room[i]] * 0.5) kind[i] = 0;      // tümüyle kapalı oda: ulaşılamaması eşyadan değildir
}

/** Nokta ızgarası, ışınlar ve pencereden doğrudan gelen gök ışığı. */
function prepare(d) {
  G = { ...d, ...voxelize(d) }; G.tris = null;
  const { box, vs, ps, px, py, pz, kind, rays: R, portals, lamps, nx, ny } = G, P = px * py * pz;
  const at = i => [box[0] + (i % px + 0.5) * ps, box[1] + (((i / px) | 0) % py + 0.5) * ps, box[2] + (((i / (px * py)) | 0) + 0.5) * ps];
  const dirs = new Float32Array(R * 3); for (let k = 0; k < R; k++) { const y = 1 - 2 * (k + 0.5) / R, r = Math.sqrt(1 - y * y), a = k * 2.399963; dirs.set([Math.cos(a) * r, y, Math.sin(a) * r], k * 3); }
  dropBuried(at, P);
  const live = []; for (let i = 0; i < P; i++) if (kind[i]) live.push(i);
  const hit = new Int32Array(live.length * R), rot = new Float32Array(live.length * 2), entry = new Int32Array(G.n * 6).fill(-1), ids = [];
  const fixed = new Float32Array(P * 4), lampVis = new Float32Array(P);
  live.forEach((i, q) => {
    const [x, y, z] = at(i), a = ((i * 2654435761) >>> 0) / 4294967296 * 2 * PI, c = Math.cos(a), s = Math.sin(a), o = i * 4; rot[q * 2] = c; rot[q * 2 + 1] = s;
    const add = (dx, dy, dz, w) => { const L = (dy > 0 ? 1 : GROUND) * w; fixed[o] += L; fixed[o + 1] += L * dx; fixed[o + 2] += L * dy; fixed[o + 3] += L * dz; };
    for (let k = 0; k < R; k++) {
      const dx = dirs[k * 3] * c - dirs[k * 3 + 2] * s, dy = dirs[k * 3 + 1], dz = dirs[k * 3] * s + dirs[k * 3 + 2] * c, h = cast(x, y, z, dx, dy, dz);
      if (h < 0) { hit[q * R + k] = -1; if (kind[i] === 2) add(dx, dy, dz, 1 / R); continue; }
      let e = entry[h]; if (e < 0) { e = entry[h] = ids.length; ids.push(h); } hit[q * R + k] = e;
    }
    // içeride gök yalnızca pencerelerden görünür: pencere yüzeyine dağılmış noktalara bakılır (az ışınla lekesiz sonuç)
    if (kind[i] === 1) for (const p of portals) {
      const w = Math.hypot(p.u[0], p.u[2]), h = p.v[1], mx = p.p[0] + p.u[0] / 2 - x, mz = p.p[2] + p.u[2] / 2 - z, d2 = mx * mx + mz * mz + (p.p[1] + h / 2 - y) ** 2;
      if (Math.abs(p.p[1] + h / 2 - y) > 4 || w * h / d2 < 0.004) continue;
      const nu = d2 > 9 ? 3 : 5, nv = d2 > 9 ? 3 : 5, A = w * h / (nu * nv), ax = p.u[2] / w, az = -p.u[0] / w;
      for (let j = 0; j < nu * nv; j++) {
        const u = (j % nu + 0.5) / nu, v = (((j / nu) | 0) + 0.5) / nv; let dx = p.p[0] + p.u[0] * u - x, dy = p.p[1] + h * v - y, dz = p.p[2] + p.u[2] * u - z;
        const r2 = dx * dx + dy * dy + dz * dz, r = Math.sqrt(r2) || 1e-3; dx /= r; dy /= r; dz /= r;
        if (cast(x, y, z, dx, dy, dz) < 0) add(dx, dy, dz, Math.min(0.12, A * Math.abs(dx * ax + dz * az) / (r2 + 0.02) / (4 * PI)));
      }
    }
    const l = lamps[G.lampOf[i]];
    if (l) for (const [ox, oz] of [[-0.15, 0], [0.15, 0], [0, -0.15], [0, 0.15]]) { const dx = l.x + ox - x, dy = l.y - 0.12 - y, dz = l.z + oz - z, r = Math.hypot(dx, dy, dz) || 1e-3; if (cast(x, y, z, dx / r, dy / r, dz / r, r - vs) < 0) lampVis[i] += 0.25; }
  });
  // ışınların gördüğü yüzeyler: renk, yön, önlerindeki ölçüm noktası
  const E = ids.length, alb = new Float32Array(E * 3), pos = new Float32Array(E * 3), face = new Uint8Array(E), probe = new Int32Array(E), where = new Int32Array(G.n);
  for (let k = 0; k < G.cell.length; k++) if (G.cell[k] >= 0) where[G.cell[k]] = k;
  const near = (x, y, z) => { const i = Math.floor((x - box[0]) / ps), j = Math.floor((y - box[1]) / ps), k = Math.floor((z - box[2]) / ps); return i < 0 || j < 0 || k < 0 || i >= px || j >= py || k >= pz ? -1 : (k * py + j) * px + i; };
  ids.forEach((h, e) => {
    const s = (h / 6) | 0, f = h % 6, k = where[s], w = G.col[s * 4 + 3]; face[e] = f;
    for (let c = 0; c < 3; c++) alb[e * 3 + c] = Math.min(0.88, G.col[s * 4 + c] / w);
    const x = box[0] + (k % nx + 0.5) * vs, y = box[1] + (((k / nx) | 0) % ny + 0.5) * vs, z = box[2] + (((k / (nx * ny)) | 0) + 0.5) * vs; pos.set([x, y, z], e * 3);
    probe[e] = -1; for (const r of [0.2, 0.12, 0.3]) { const q = near(x + NX[f] * r, y + NY[f] * r, z + NZ[f] * r); if (q >= 0 && kind[q]) { probe[e] = q; break; } }
  });
  Object.assign(G, { P, live, dirs, hit, rot, fixed, lampVis, E, alb, pos, face, probe });
  // komşu noktalar arasında duvar var mı (yumuşatma duvardan geçmesin)
  const step = [1, px, px * py]; G.link = new Uint8Array(P);
  for (const i of live) { const [x, y, z] = at(i), c = [i % px, ((i / px) | 0) % py, (i / (px * py)) | 0]; step.forEach((s, k) => { if (c[k] + 1 < [px, py, pz][k] && kind[i + s] && cast(x, y, z, k === 0 ? 1 : 0, k === 1 ? 1 : 0, k === 2 ? 1 : 0, ps) < 0) G.link[i] |= 1 << k; }); }
  G.sky = solve(new Float32Array(E * 3), fixed);
  const dl = new Float32Array(E * 3), by = new Map(); lamps.forEach((l, i) => by.set(i, l));
  for (let e = 0; e < E; e++) {
    const q = probe[e], l = q >= 0 && lamps[G.lampOf[q]]; if (!l) continue;
    const f = face[e], x = pos[e * 3] + NX[f] * vs, y = pos[e * 3 + 1] + NY[f] * vs, z = pos[e * 3 + 2] + NZ[f] * vs, dx = l.x - x, dy = l.y - 0.1 - y, dz = l.z - z, r = Math.hypot(dx, dy, dz) || 1e-3, c = (dx * NX[f] + dy * NY[f] + dz * NZ[f]) / r;
    if (c <= 0 || cast(x, y, z, dx / r, dy / r, dz / r, r - vs) >= 0) continue;
    const I = c * Math.min(1, Math.max(0, dy / r * 0.85 + 0.25)) / Math.max(r * r, 0.06) / PI; for (let k = 0; k < 3; k++) dl[e * 3 + k] = alb[e * 3 + k] * I;
  }
  G.lamp = solve(dl, null);
}

/** Yüzeylerin yaydığı ışıktan noktaların gördüğü ışığa, oradan yine yüzeylere: birkaç sekme. Nokta başına 4 katsayı × 3 renk. */
function solve(direct, fixed) {
  const { P, live, rays: R, dirs, hit, rot, E, alb, face, probe, px, py, link, kind } = G, sh = new Float32Array(P * 12), rad = direct.slice();
  for (let b = 0; b < BOUNCES; b++) {
    for (let q = 0; q < live.length; q++) {
      const i = live[q], o = i * 12, c = rot[q * 2], s = rot[q * 2 + 1]; let r0 = 0, g0 = 0, b0 = 0, rx = 0, gx = 0, bx = 0, ry = 0, gy = 0, by = 0, rz = 0, gz = 0, bz = 0;
      for (let k = 0, h = q * R; k < R; k++, h++) {
        const e = hit[h]; if (e < 0) continue; const r = rad[e * 3], g = rad[e * 3 + 1], l = rad[e * 3 + 2]; if (r + g + l < 1e-9) continue;
        const ux = dirs[k * 3], uz = dirs[k * 3 + 2], dx = ux * c - uz * s, dy = dirs[k * 3 + 1], dz = ux * s + uz * c;
        r0 += r; g0 += g; b0 += l; rx += r * dx; gx += g * dx; bx += l * dx; ry += r * dy; gy += g * dy; by += l * dy; rz += r * dz; gz += g * dz; bz += l * dz;
      }
      const w = 1 / R, F = fixed ? i * 4 : -1, f0 = fixed ? fixed[F] : 0, fx = fixed ? fixed[F + 1] : 0, fy = fixed ? fixed[F + 2] : 0, fz = fixed ? fixed[F + 3] : 0;
      sh[o] = r0 * w + f0; sh[o + 1] = g0 * w + f0; sh[o + 2] = b0 * w + f0; sh[o + 3] = rx * w + fx; sh[o + 4] = gx * w + fx; sh[o + 5] = bx * w + fx;
      sh[o + 6] = ry * w + fy; sh[o + 7] = gy * w + fy; sh[o + 8] = by * w + fy; sh[o + 9] = rz * w + fz; sh[o + 10] = gz * w + fz; sh[o + 11] = bz * w + fz;
    }
    if (b === BOUNCES - 1) break;
    for (let e = 0; e < E; e++) {
      const q = probe[e]; if (q < 0) continue; const f = face[e], o = q * 12, n = (f >> 1) * 3 + 3, s = f & 1 ? 1 : -1;
      for (let k = 0; k < 3; k++) rad[e * 3 + k] = direct[e * 3 + k] + alb[e * 3 + k] * Math.max(0.1 * sh[o + k], sh[o + k] + 2 * s * sh[o + n + k]);
    }
  }
  // ışın sayısından gelen lekeler: duvardan geçmeyen komşularla yumuşatılır
  const step = [1, px, px * py];
  for (let it = 0; it < 4; it++) {
    const p = sh.slice();
    for (const i of live) { const o = i * 12, nb = []; step.forEach((s, k) => { if (link[i] >> k & 1) nb.push(i + s); if (i - s >= 0 && link[i - s] >> k & 1) nb.push(i - s); }); const w = 1 / (2 + nb.length); for (let c = 0; c < 12; c++) { let v = 2 * p[o + c]; for (const q of nb) v += p[q * 12 + c]; sh[o + c] = v * w; } }
  }
  return sh;
}

function sunlight([sx, sy, sz]) {
  const { E, alb, pos, face, vs } = G, d = new Float32Array(E * 3);
  if (sy > 0.01) for (let e = 0; e < E; e++) {
    const f = face[e], c = sx * NX[f] + sy * NY[f] + sz * NZ[f]; if (c <= 0.02) continue;
    if (cast(pos[e * 3] + NX[f] * vs, pos[e * 3 + 1] + NY[f] * vs, pos[e * 3 + 2] + NZ[f] * vs, sx, sy, sz) >= 0) continue;
    for (let k = 0; k < 3; k++) d[e * 3 + k] = alb[e * 3 + k] * c / PI;
  }
  return solve(d, null);
}

const f32 = new Float32Array(1), u32 = new Uint32Array(f32.buffer);
const half = v => { f32[0] = v; const x = u32[0], s = x >>> 16 & 0x8000, e = (x >>> 23 & 255) - 112; return e <= 0 ? s : e >= 31 ? s | 0x7bff : s | e << 10 | x >>> 13 & 0x3ff; };

/** Üç kaynağı renkleriyle toplar; duvar içindeki noktaları komşularından doldurur; odaların ortalama aydınlığını da verir. */
function combine({ sky, sun, lamp }) {
  const { P, px, py, pz, kind, lampVis, room, rooms } = G, A = new Uint16Array(P * 4), B = new Uint16Array(P * 4), v = new Float32Array(P * 7), ok = new Uint8Array(P), lum = Array.from({ length: rooms }, () => []);
  for (const i of G.live) {
    const o = i * 12, q = i * 7; let l = 0;
    for (let c = 0; c < 3; c++) { const y = c === 1 ? 0.7152 : c ? 0.0722 : 0.2126, e = k => G.sky[o + k * 3 + c] * sky[c] + G.sun[o + k * 3 + c] * sun[c] + G.lamp[o + k * 3 + c] * lamp[c]; v[q + c] = e(0); l += y * v[q + c]; for (let k = 1; k < 4; k++) v[q + 2 + k] += y * e(k); }
    v[q + 6] = lampVis[i]; ok[i] = 1; if (room[i] >= 0) lum[room[i]].push(l * PI);
  }
  const mid = lum.map(a => { a.sort((p, q) => p - q); return a.length ? a[a.length >> 1] : 0; });
  for (let pass = 0; pass < 5; pass++) { const add = []; for (let i = 0; i < P; i++) if (!ok[i]) { const x = i % px, y = ((i / px) | 0) % py, z = (i / (px * py)) | 0, nb = [x && i - 1, x < px - 1 && i + 1, z && i - px * py, z < pz - 1 && i + px * py, y && i - px, y < py - 1 && i + px].filter(k => k !== false && k !== 0 && ok[k] && (pass > 2 || kind[k] !== 2));      // önce içeriden: dışarının parlaklığı tavan kenarına sızmasın
         if (nb.length) add.push([i, nb]); }
    for (const [i, nb] of add) for (const k of nb) for (let c = 0; c < 7; c++) v[i * 7 + c] += v[k * 7 + c] / nb.length; for (const [i] of add) ok[i] = 1; }
  for (let i = 0; i < P; i++) { const q = i * 7, o = i * 4; A[o] = half(v[q]); A[o + 1] = half(v[q + 1]); A[o + 2] = half(v[q + 2]); A[o + 3] = half(v[q + 6]); B[o] = half(v[q + 3]); B[o + 1] = half(v[q + 4]); B[o + 2] = half(v[q + 5]); B[o + 3] = kind[i] === 2 ? 0x3c00 : 0; }
  return { A, B, level: mid };
}

onmessage = ({ data }) => {
  const t = performance.now();
  if (data.scene) prepare(data.scene);
  if (!G) return;
  if (!G.sunKey || G.sunKey !== data.dir.join()) { G.sun = sunlight(data.dir); G.sunKey = data.dir.join(); }
  const r = combine(data); postMessage({ ...r, id: data.id, ms: Math.round(performance.now() - t), n: [G.P, G.live.length, G.n, G.E] }, [r.A.buffer, r.B.buffer]);
};
