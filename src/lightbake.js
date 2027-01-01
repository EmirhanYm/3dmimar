// Sekme ışığının ana tarafı: evin yüzeylerini light-worker.js'e gönderir, dönen ışık hacmini dokuya koyar.
// Sonuç gelene kadar ve işçi çalışamazsa roomlight.js'in basit ışığı görünür.
import * as THREE from 'three';
import { roomLight as U } from './roomlight.js';

const CELL = 0.025, SAFE = 8;                              // yüzey yanında okuma noktasını duvardan uzaklaştıran ızgara (m) ve uzaklık (hücre)

/** Malzemenin ortalama rengi (doğrusal): boya rengi × doku ortalaması. */
const means = new WeakMap();
function albedo(m) {
  const c = m.color ? [m.color.r, m.color.g, m.color.b] : [0.6, 0.6, 0.6], img = m.map?.image; if (!img) return c;
  if (!means.has(img)) {
    const k = document.createElement('canvas'); k.width = k.height = 8; const g = k.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0, 8, 8);
    const d = g.getImageData(0, 0, 8, 8).data, s = [0, 0, 0], q = new THREE.Color(); for (let i = 0; i < 256; i += 4) { q.setRGB(d[i] / 255, d[i + 1] / 255, d[i + 2] / 255, THREE.SRGBColorSpace); s[0] += q.r / 64; s[1] += q.g / 64; s[2] += q.b / 64; }
    means.set(img, s);
  }
  return c.map((v, i) => v * means.get(img)[i]);
}
function surfaces(house) {
  const tris = [], v = new THREE.Vector3(); house.root.updateMatrixWorld(true);
  for (const g of [...house.levels, ...house.slabs, house.roof]) g.traverse(o => {
    if (!o.isMesh || o.material.transparent) return;
    const p = o.geometry.attributes.position, pos = new Float32Array(p.count * 3), idx = o.geometry.index ? Uint32Array.from(o.geometry.index.array) : null;
    for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i).applyMatrix4(o.matrixWorld); v.toArray(pos, i * 3); }
    tris.push({ pos, idx, albedo: albedo(o.material) });
  });
  return tris;
}
/** Duvara yakın her hücre için, aynı odanın duvardan uzak en yakın noktasına kayma: ışık yan odadan okunmaz. */
function pushTexture(house, X0, Z0, w, d) {
  const W = Math.ceil(w / CELL), H = Math.ceil(d / CELL), n = W * H, out = new Uint16Array(n * 2 * house.info.length), half = THREE.DataUtils.toHalfFloat, N8 = [1, -1, W, -W, W + 1, W - 1, 1 - W, -W - 1];
  house.info.forEach((L, li) => {
    const wall = new Uint8Array(n), gap = new Uint8Array(n), dist = new Int16Array(n).fill(-1), from = new Int32Array(n).fill(-1);
    for (let c = 0; c < n; c++) { const x = c % W, z = (c / W) | 0, i = L.cellAt(X0 + (x + 0.5) * CELL, Z0 + (z + 0.5) * CELL); wall[c] = x === 0 || z === 0 || x === W - 1 || z === H - 1 ? 2 : i >= 0 && L.f.wall[i] ? 1 : 0; if (!wall[c] && i >= 0 && L.f.opening[i]) gap[c] = 1; }
    let q = []; for (let c = 0; c < n; c++) if (wall[c] === 1 || gap[c]) { dist[c] = 0; q.push(c); }      // kapı boşluğu da duvar sayılır: üstündeki duvar öbür odayı okumasın
    for (let a = 0; a < q.length; a++) { const c = q[a]; if (dist[c] > SAFE) continue; for (const e of N8) { const k = c + e; if (k >= 0 && k < n && !wall[k] && dist[k] < 0) { dist[k] = dist[c] + 1; q.push(k); } } }
    q = []; for (let c = 0; c < n; c++) if (!wall[c] && (dist[c] < 0 || dist[c] >= SAFE)) { from[c] = c; if (dist[c] === SAFE) q.push(c); }
    for (let a = 0; a < q.length; a++) { const c = q[a]; for (const e of N8) { const k = c + e; if (k >= 0 && k < n && !wall[k] && from[k] < 0) { from[k] = from[c]; q.push(k); } } }
    // duvarın içine doğru birkaç hücre, önündekinin değerini alır (planda birkaç santimlik girintiler de doğru odayı okur)
    const dx = new Float32Array(n), dz = new Float32Array(n), set = new Uint8Array(n);
    for (let c = 0; c < n; c++) if (from[c] >= 0) { dx[c] = (from[c] % W - c % W) * CELL; dz[c] = (((from[c] / W) | 0) - ((c / W) | 0)) * CELL; set[c] = 1; }
    // kayma dış köşelerde birden yön değiştirmesin: duvarda dik çizgi görünür
    for (const A of [dx, dz]) for (let it = 0; it < 8; it++) { const p = A.slice(); for (let c = 0; c < n; c++) if (set[c]) { let v = p[c], m = 1; for (const e of [1, -1, W, -W]) if (set[c + e]) { v += p[c + e]; m++; } A[c] = v / m; } }
    for (let pass = 0; pass < 5; pass++) { const add = []; for (let c = 0; c < n; c++) if (wall[c] === 1 && !set[c]) for (const e of N8) { const k = c + e; if (k >= 0 && k < n && set[k]) { add.push(c, k); break; } }
      for (let a = 0; a < add.length; a += 2) { const c = add[a], k = add[a + 1]; dx[c] = dx[k] + (k % W - c % W) * CELL; dz[c] = dz[k] + (((k / W) | 0) - ((c / W) | 0)) * CELL; set[c] = 1; } }
    for (let c = 0; c < n; c++) { out[(li * n + c) * 2] = half(dx[c]); out[(li * n + c) * 2 + 1] = half(dz[c]); }
  });
  const t = new THREE.DataArrayTexture(out, W, H, house.info.length); t.format = THREE.RGFormat; t.type = THREE.HalfFloatType; t.minFilter = t.magFilter = THREE.LinearFilter; t.needsUpdate = true;
  U.giPushBox.value.set(X0, Z0, 1 / (W * CELL), 1 / (H * CELL)); return t;
}

/** Hesabı başlatır. light: telefon için daha az ışın. Dönen: { update(ışıklar), ready, level(kat, oda), dispose() } */
export function startLightBake(house, { floorHeight: FH, clearHeight: CH, light = false, onReady }) {
  const ps = light ? 0.25 : 0.2, bb = house.bounds, m = 0.8, X0 = bb.x0 - m, Z0 = bb.z0 - m, F = house.info.length;
  const px = Math.ceil((bb.x1 - bb.x0 + 2 * m) / ps), pz = Math.ceil((bb.z1 - bb.z0 + 2 * m) / ps), py = Math.ceil((F * FH + 0.4) / ps), P = px * py * pz;
  const kind = new Uint8Array(P), room = new Int16Array(P).fill(-1), lampOf = new Int16Array(P).fill(-1), base = []; let rooms = 0;
  house.info.forEach(L => { base.push(rooms); rooms += L.f.rooms.length; });
  const lampAt = new Map(house.lampSpots.map((l, i) => [l.l + '|' + l.room, i]));
  for (let i = 0; i < P; i++) {
    const x = X0 + (i % px + 0.5) * ps, y = (((i / px) | 0) % py + 0.5) * ps, z = Z0 + (((i / (px * py)) | 0) + 0.5) * ps, li = Math.floor(y / FH); if (li >= F) continue;
    const L = house.info[li], c = L.cellAt(x, z), rel = y - li * FH;
    if (c < 0 || L.f.outside[c] || L.isExt(c)) { kind[i] = 2; continue; }
    if (L.f.wall[c]) continue;
    const up = house.info[li + 1], uc = up ? up.cellAt(x, z) : -1; if (rel > CH - 0.08 && !(uc >= 0 && up.isStair(uc))) continue;      // tavanın içine denk gelen nokta ölçmez
    kind[i] = 1; const r = L.f.roomId[c]; if (r >= 0) { room[i] = base[li] + r; lampOf[i] = lampAt.get(li + '|' + r) ?? -1; }
  }
  const worker = new Worker(new URL('./light-worker.js', import.meta.url)), api = { ready: false, ms: 0, levels: [], ref: 1 };
  let id = 0, wait = 0, alive = true, first = null;
  const tex = data => { const t = new THREE.Data3DTexture(data, px, py, pz); t.format = THREE.RGBAFormat; t.type = THREE.HalfFloatType; t.minFilter = t.magFilter = THREE.LinearFilter; t.unpackAlignment = 1; t.needsUpdate = true; return t; };
  const free = () => { for (const k of ['giA', 'giB']) { U[k].value?.dispose(); U[k].value = null; } };
  worker.onmessage = ({ data }) => {
    if (!alive || data.id !== id) return;
    free(); U.giA.value = tex(data.A); U.giB.value = tex(data.B); U.giBox.value.set(X0, 0, Z0); U.giSize.value.set(1 / (px * ps), 1 / (py * ps), 1 / (pz * ps));
    api.levels = data.level; const s = data.level.filter(v => v > 0).sort((a, b) => a - b); api.ref = s[s.length >> 1] || 1; api.ms = data.ms; api.n = data.n; const was = api.ready; api.ready = true; onReady(!was);
  };
  worker.onerror = e => { console.warn('Işık hesabı yapılamadı, basit oda ışığı kullanılıyor:', e.message); alive = false; worker.terminate(); };
  U.giPush.value?.dispose(); U.giPush.value = pushTexture(house, X0, Z0, px * ps, pz * ps);
  const scene = { box: [X0, 0, Z0, X0 + px * ps, py * ps, Z0 + pz * ps], vs: light ? 0.08 : 0.06, ps, px, py, pz, kind, room, rooms, lampOf, rays: light ? 64 : 128, tris: surfaces(house), portals: house.portals.map(({ l, p, u, v }) => ({ l, p, u, v })), lamps: house.lampSpots.map(({ x, y, z }) => ({ x, y, z })) };
  api.update = lights => {
    clearTimeout(wait); if (!alive) return;
    if (!first) { first = lights; worker.postMessage({ scene, id: ++id, ...lights }, scene.tris.flatMap(t => t.idx ? [t.pos.buffer, t.idx.buffer] : [t.pos.buffer])); scene.tris = null; return; }
    wait = setTimeout(() => worker.postMessage({ id: ++id, ...lights }), 120);
  };
  api.level = (li, r) => (r >= 0 && api.levels[base[li] + r]) || api.ref;
  api.dispose = () => { alive = false; clearTimeout(wait); worker.terminate(); free(); U.giPush.value?.dispose(); U.giPush.value = null; U.giOn.value = 0; };
  return api;
}
