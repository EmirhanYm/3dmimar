// Malzemeler ve tuvalde üretilen dokular (dış dosya yok).
// Zeminlerde renk dokusunun yanında kabartı (normal) ve parlaklık (roughness) dokuları da üretilir:
// derzler gerçekten çukur görünür, ışık tahta ve karo üzerinde farklı parlar.
import * as THREE from 'three';

export const ENV = 0.95;
const std = (c, r = .8, m = 0, extra = {}) => { const mt = new THREE.MeshStandardMaterial({ color: c, roughness: r, metalness: m, ...extra }); mt.envMapIntensity = ENV; return mt; };

export const MAT = {
  wall: std(0xf6f2ea, .94), slab: std(0xf4f1ea, .95), roofTop: std(0xc9c6bf, .9), skirt: std(0xfafaf7, .45),
  sill: std(0xe4e0d8, .35), oak: std(0xc49a68, .55), walnut: std(0x5b3f2b, .5),
  glass: new THREE.MeshPhysicalMaterial({ color: 0xdcefff, transparent: true, opacity: .12, roughness: .02, metalness: 0, reflectivity: .6, depthWrite: false, envMapIntensity: 1.4 }),
  frame: std(0x33373b, .45, .5), grass: std(0xffffff, 1)
};

function canvas(w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  return c;
}
function tex(c, srgb = true) {
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
/** Yükseklik tuvalinden (açık = yüksek) normal doku üretir; kenarlar sarmalanır, dokular tekrar ederken dikiş olmaz. */
function normalFrom(hc, strength) {
  const w = hc.width, h = hc.height, src = hc.getContext('2d').getImageData(0, 0, w, h).data;
  const H = (x, y) => src[(((y + h) % h) * w + ((x + w) % w)) * 4] / 255;
  return canvas(w, h, g => {
    const img = g.createImageData(w, h), d = img.data;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const dx = (H(x + 1, y) - H(x - 1, y)) * strength, dy = (H(x, y + 1) - H(x, y - 1)) * strength;
      const l = Math.hypot(dx, dy, 1), i = (y * w + x) * 4;
      d[i] = (-dx / l * 0.5 + 0.5) * 255; d[i + 1] = (dy / l * 0.5 + 0.5) * 255; d[i + 2] = (1 / l * 0.5 + 0.5) * 255; d[i + 3] = 255;
    }
    g.putImageData(img, 0, 0);
  });
}
const rng = s => () => (s = (s * 16807) % 2147483647) / 2147483647;

// ── parke: doku 2.4 m karelik; tahta 0.20 m x 1.20 m, tahta başına ton farkı, damar, pahlı derz
function parquet() {
  const S = 1024, rows = 12, rh = S / rows, pl = S / 2;
  const planks = [];
  { const rnd = rng(11); for (let i = 0; i < rows; i++) { const off = Math.floor(rnd() * pl); for (let k = -1; k < 3; k++) planks.push({ x: k * pl - off, y: i * rh, tone: rnd(), seed: Math.floor(rnd() * 1e6) + 1 }); } }
  const color = canvas(S, S, g => {
    for (const p of planks) {
      const L = 150 + p.tone * 30, r = rng(p.seed);
      const gr = g.createLinearGradient(p.x, 0, p.x + pl, 0);
      gr.addColorStop(0, `rgb(${L + 34},${L - 4},${L - 56})`); gr.addColorStop(.5, `rgb(${L + 28},${L - 9},${L - 60})`); gr.addColorStop(1, `rgb(${L + 36},${L - 2},${L - 52})`);
      g.fillStyle = gr; g.fillRect(p.x, p.y, pl, rh);
      for (let s = 0; s < 14; s++) {                              // damarlar
        const yy = p.y + 3 + r() * (rh - 6), a = .04 + r() * .09;
        g.strokeStyle = r() < .5 ? `rgba(90,55,25,${a})` : `rgba(255,230,190,${a * .8})`; g.lineWidth = .8 + r() * 1.6;
        g.beginPath(); g.moveTo(p.x, yy); g.bezierCurveTo(p.x + pl * .3, yy + (r() - .5) * 8, p.x + pl * .7, yy + (r() - .5) * 8, p.x + pl, yy + (r() - .5) * 4); g.stroke();
      }
      if (r() < .35) { const kx = p.x + 40 + r() * (pl - 80), ky = p.y + rh * (.3 + r() * .4); g.fillStyle = 'rgba(80,45,20,.22)'; g.beginPath(); g.ellipse(kx, ky, 6 + r() * 6, 3 + r() * 2, 0, 0, 7); g.fill(); }
      g.fillStyle = 'rgba(60,35,15,.45)'; g.fillRect(p.x, p.y, 1.5, rh); g.fillRect(p.x, p.y, pl, 1.5);
    }
  });
  const height = canvas(S, S, g => {
    g.fillStyle = '#c8c8c8'; g.fillRect(0, 0, S, S);
    for (const p of planks) {
      const r = rng(p.seed + 7);
      g.fillStyle = `rgb(${190 + r() * 30 | 0},${190},${190})`; g.fillRect(p.x + 2, p.y + 2, pl - 4, rh - 4);
      for (let s = 0; s < 10; s++) { const yy = p.y + 4 + r() * (rh - 8); g.strokeStyle = `rgba(150,150,150,${.15 + r() * .2})`; g.lineWidth = 1; g.beginPath(); g.moveTo(p.x, yy); g.lineTo(p.x + pl, yy + (r() - .5) * 3); g.stroke(); }
      g.fillStyle = '#505050'; g.fillRect(p.x, p.y, 2, rh); g.fillRect(p.x, p.y, pl, 2);
    }
  });
  const rough = canvas(256, 256, g => {
    const r = rng(5); g.fillStyle = 'rgb(120,120,120)'; g.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 12; i++) { const v = 105 + r() * 40 | 0; g.fillStyle = `rgb(${v},${v},${v})`; g.fillRect(0, i * 256 / 12, 256, 256 / 12); }   // three.js pürüzlülüğü yeşil kanaldan okur
  });
  return { map: tex(color), normalMap: tex(normalFrom(height, 2.2), false), roughnessMap: tex(rough, false) };
}
// ── seramik 60x60 (doku 2.4 m = 4x4 karo): her karonun damarı ve tonu ayrı, yüzeyi birbirine göre kıl payı eğik
// (yansıma karodan karoya kırılır), derz ince ve çukur
function tiles(rgb, grout, { veins = 0, gloss = 60, S = 2048 } = {}) {
  const n = 4, cell = S / n, gw = Math.max(1.5, S / 2400 * 1.5), r = rng(rgb[0] * 7 + 3), q = S / 2048;
  const each = f => { for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) f(i * cell + gw, j * cell + gw, cell - 2 * gw); };
  const color = canvas(S, S, g => {
    g.fillStyle = grout; g.fillRect(0, 0, S, S);
    each((x, y, s) => {
      const v = (r() - .5) * 7; g.save(); g.beginPath(); g.rect(x, y, s, s); g.clip();
      g.fillStyle = `rgb(${rgb[0] + v},${rgb[1] + v},${rgb[2] + v})`; g.fillRect(x, y, s, s);
      for (let k = 0; k < 16; k++) {                                // taşın bulutlu geçişleri
        const cx = x + r() * s, cy = y + r() * s, R = s * (.15 + r() * .4), a = .025 + r() * .045, c = r() < .55 ? '120,112,102' : '255,255,255', gr = g.createRadialGradient(cx, cy, 0, cx, cy, R);
        gr.addColorStop(0, `rgba(${c},${a})`); gr.addColorStop(1, `rgba(${c},0)`); g.fillStyle = gr; g.fillRect(x, y, s, s);
      }
      const dir = r() * Math.PI;                                    // damarlar karoda aynı yöne akar, dallanıp incelir
      for (let k = 0; k < veins; k++) {
        let px = x + r() * s, py = y + r() * s, a = dir + (r() - .5) * .5; const soft = r() < .5;
        g.strokeStyle = `rgba(128,120,110,${soft ? .06 : .1 + r() * .09})`; g.lineWidth = (soft ? 7 : .8 + r() * 1.4) * q; g.lineJoin = 'round';
        g.beginPath(); g.moveTo(px, py); for (let t = 0; t < 40; t++) { a += (r() - .5) * .55; a += (dir - a) * .12; px += Math.cos(a) * 16 * q; py += Math.sin(a) * 16 * q; g.lineTo(px, py); } g.stroke();
      }
      for (let k = 0; k < 500; k++) { g.fillStyle = `rgba(${r() < .6 ? '90,82,74' : '255,255,255'},${.03 + r() * .06})`; const d = (.8 + r() * 1.6) * q; g.fillRect(x + r() * s, y + r() * s, d, d); }
      g.restore();
    });
  });
  const h = S / 2, normal = canvas(h, h, g => {
    g.fillStyle = 'rgb(128,128,255)'; g.fillRect(0, 0, h, h);
    each((x, y, s) => {
      const X = x / 2, Y = y / 2, w = s / 2, b = 1.5; g.fillStyle = `rgb(${128 + (r() - .5) * 5 | 0},${128 + (r() - .5) * 5 | 0},255)`; g.fillRect(X, Y, w, w);
      g.fillStyle = 'rgb(70,128,230)'; g.fillRect(X, Y, b, w); g.fillStyle = 'rgb(186,128,230)'; g.fillRect(X + w - b, Y, b, w);       // kırık kenar
      g.fillStyle = 'rgb(128,186,230)'; g.fillRect(X, Y, w, b); g.fillStyle = 'rgb(128,70,230)'; g.fillRect(X, Y + w - b, w, b);
    });
  });
  const rough = canvas(h, h, g => {
    g.fillStyle = 'rgb(235,235,235)'; g.fillRect(0, 0, h, h);
    each((x, y, s) => {
      const X = x / 2, Y = y / 2, w = s / 2, v = gloss + (r() - .5) * 14 | 0; g.fillStyle = `rgb(${v},${v},${v})`; g.fillRect(X, Y, w, w);
      g.save(); g.beginPath(); g.rect(X, Y, w, w); g.clip();
      for (let k = 0; k < 8; k++) { const cx = X + r() * w, cy = Y + r() * w, R = w * (.2 + r() * .4), gr = g.createRadialGradient(cx, cy, 0, cx, cy, R); gr.addColorStop(0, `rgba(150,150,150,${.05 + r() * .12})`); gr.addColorStop(1, 'rgba(150,150,150,0)'); g.fillStyle = gr; g.fillRect(X, Y, w, w); }
      g.restore();
    });
  });
  return { map: tex(color), normalMap: tex(normal, false), roughnessMap: tex(rough, false) };
}
// ── çim: tekrar etmeyen izlenim için iri ve ince lekeler
const grassTex = (() => {
  const c = canvas(512, 512, g => {
    const r = rng(42); g.fillStyle = '#8ea67c'; g.fillRect(0, 0, 512, 512);
    for (let k = 0; k < 60; k++) { g.fillStyle = `rgba(${r() < .5 ? '110,140,90' : '150,170,120'},${.05 + r() * .08})`; g.beginPath(); g.arc(r() * 512, r() * 512, 20 + r() * 60, 0, 7); g.fill(); }
    for (let k = 0; k < 9000; k++) { g.fillStyle = `rgba(${r() < .5 ? '70,100,55' : '175,195,140'},${.15 + r() * .25})`; g.fillRect(r() * 512, r() * 512, 1, 2 + r() * 3); }
  });
  const t = tex(c); t.repeat.set(60, 60); return t;
})();
MAT.grass.map = grassTex;

// ── boyalı sıva: rulo izinin ince portakal kabuğu dokusu (yalnızca kabartı; duvar ve tavan bununla ışığı düz yansıtmaz)
{
  const S = 512, r = rng(77), layer = (cells, amp, out) => {                      // kenarları birleşen yumuşak gürültü
    const v = Float32Array.from({ length: cells * cells }, () => r()), f = S / cells;
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const X = x / f, Y = y / f, i = X | 0, j = Y | 0, a = X - i, b = Y - j, u = a * a * (3 - 2 * a), w = b * b * (3 - 2 * b), i1 = (i + 1) % cells, j1 = (j + 1) % cells;
      out[y * S + x] += amp * ((v[j * cells + i] * (1 - u) + v[j * cells + i1] * u) * (1 - w) + (v[j1 * cells + i] * (1 - u) + v[j1 * cells + i1] * u) * w);
    }
  };
  const hgt = new Float32Array(S * S); layer(128, 0.55, hgt); layer(64, 0.3, hgt); layer(9, 0.15, hgt);
  const c = canvas(S, S, g => { const img = g.createImageData(S, S); for (let i = 0; i < S * S; i++) { const q = hgt[i] * 255; img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = q; img.data[i * 4 + 3] = 255; } g.putImageData(img, 0, 0); });
  const nrm = tex(normalFrom(c, 1.4), false);
  for (const m of [MAT.wall, MAT.slab]) { m.normalMap = nrm; m.normalScale = new THREE.Vector2(0.22, 0.22); }
}

const P = parquet(), T1 = tiles([226, 222, 215], '#b3aea5', { veins: 7 }), T2 = tiles([184, 178, 168], '#8a857d', { veins: 2, S: 1024 });
const floorMat = (maps, rough, nScale) => {
  const m = std(0xffffff, rough, 0, maps);
  m.normalScale = new THREE.Vector2(nScale, nScale); return m;
};
export const FLOOR = {
  par: floorMat(P, 1.0, 0.6),
  ser: floorMat(T1, 1.0, 0.8),
  ter: floorMat(T2, 1.0, 0.7)
};
FLOOR.ter.roughnessMap = null; FLOOR.ter.roughness = .88;
/** Dokuların gerçek ölçüsü (m); taranmış dokular yüklenince değişir. */
export const TILE = { par: 2.4, ser: 2.4, ter: 2.4, wall: 1.2 };

// ── dış cephe ve çatı. userData.tile: dokunun gerçek kenarı (m)
const bump = (hc, k) => tex(normalFrom(hc, k), false);
const tone = (r, base, d) => { const k = (r() - .5) * d * 1.3; return base.map(v => Math.max(0, Math.min(255, v + k + (r() - .5) * d * .2)) | 0).join(','); };      // ton değişir, renk kaymaz
/** Yatay sıralı taş ya da tuğla. rows: sıra yükseklikleri (piksel), lens: en kısa/uzun parça, colors: taş renkleri. */
function masonry({ S = 1024, rows, lens, colors, grout, gap, spread, seed, chips, bumpK, half = false }) {
  const r = rng(seed), stones = [];
  let y = 0; rows.forEach((h, k) => {
    const cuts = [0]; if (half) for (let x = lens[0]; x < S - 1; x += lens[0]) cuts.push(x); else while (S - cuts.at(-1) > lens[1]) { const n = cuts.at(-1) + lens[0] + r() * (lens[1] - lens[0]); if (S - n < lens[0]) break; cuts.push(n); }
    const off = half ? (k % 2) * lens[0] / 2 : r() * S;
    cuts.forEach((x, i) => { const w = (cuts[i + 1] ?? S) - x, c = colors[r() * colors.length | 0], v = r(), s = 1 + r() * 1e6 | 0; for (const d of [0, -S]) stones.push({ x: x + off + d, y, w, h, c, v, s }); });
    y += h;
  });
  const shape = (g, q, m) => { g.beginPath(); g.roundRect(q.x + m, q.y + m, q.w - 2 * m, q.h - 2 * m, half ? 1.5 : 5); };
  const color = canvas(S, S, g => {
    g.fillStyle = grout; g.fillRect(0, 0, S, S);
    for (const q of stones) {
      const p = rng(q.s); g.save(); shape(g, q, gap); g.clip(); g.fillStyle = `rgb(${tone(p, q.c, spread)})`; g.fillRect(q.x, q.y, q.w, q.h);
      for (let k = 0; k < chips; k++) { const R = 4 + p() * q.h * .5, x = q.x + p() * q.w, yy = q.y + p() * q.h, gr = g.createRadialGradient(x, yy, 0, x, yy, R), c = p() < .5 ? '60,52,44' : '255,250,240'; gr.addColorStop(0, `rgba(${c},${.05 + p() * .13})`); gr.addColorStop(1, `rgba(${c},0)`); g.fillStyle = gr; g.fillRect(x - R, yy - R, 2 * R, 2 * R); }
      for (let k = 0; k < q.w * q.h / 60; k++) { g.fillStyle = `rgba(${p() < .5 ? '50,44,38' : '255,250,240'},${p() * .14})`; g.fillRect(q.x + p() * q.w, q.y + p() * q.h, 1.5, 1.5); }
      g.restore();
    }
  });
  const height = canvas(S, S, g => {
    g.fillStyle = '#303030'; g.fillRect(0, 0, S, S);
    for (const q of stones) {
      const p = rng(q.s + 5), b = 150 + q.v * 80 | 0; g.save(); shape(g, q, gap); g.clip(); g.fillStyle = `rgb(${b},${b},${b})`; g.fillRect(q.x, q.y, q.w, q.h);
      for (let k = 0; k < chips * 1.5; k++) { const R = 5 + p() * q.h * .6, x = q.x + p() * q.w, yy = q.y + p() * q.h, gr = g.createRadialGradient(x, yy, 0, x, yy, R), c = p() < .5 ? 0 : 255; gr.addColorStop(0, `rgba(${c},${c},${c},.22)`); gr.addColorStop(1, `rgba(${c},${c},${c},0)`); g.fillStyle = gr; g.fillRect(x - R, yy - R, 2 * R, 2 * R); }
      g.restore();
    }
  });
  return { map: tex(color), normalMap: bump(height, bumpK) };
}
const rowsOf = (S, r, a, b) => { const out = []; let y = 0; while (S - y > b) { const h = Math.round(a + r() * (b - a)); if (S - y - h < a) break; out.push(h); y += h; } out.push(S - y); return out; };
const lazy = f => { let v; return () => (v ??= f()); };
const clad = (maps, tile, rough, ns, color = 0xffffff) => { const m = std(color, rough, 0, maps); m.normalScale = new THREE.Vector2(ns, ns); m.userData.tile = tile; return m; };
export const CLAD = {
  tas: lazy(() => clad(masonry({ rows: rowsOf(1024, rng(31), 52, 104), lens: [110, 340], colors: [[196, 182, 160], [178, 166, 148], [206, 196, 178], [160, 150, 136], [188, 168, 140]], grout: '#8d8375', gap: 3, spread: 22, seed: 21, chips: 9, bumpK: 2.6 }), 2.2, .95, 0.9, 0xb4aca2)),
  tugla: lazy(() => clad(masonry({ rows: Array(16).fill(64), lens: [204.8], colors: [[158, 84, 62], [146, 74, 54], [170, 96, 70], [132, 68, 52]], grout: '#b9aea0', gap: 4, spread: 20, seed: 9, chips: 3, bumpK: 2, half: true }), 1.12, .92, 0.8, 0xc0b8b4)),
  // dikey tahtalar
  ahsap: lazy(() => {
    const n = 8, S = 512, r = rng(3), v = Array.from({ length: n }, () => r());
    const height = canvas(S, S, g => { g.fillStyle = '#000'; g.fillRect(0, 0, S, S); v.forEach((q, i) => { const b = 190 + q * 40 | 0; g.fillStyle = `rgb(${b},${b},${b})`; g.fillRect(i * S / n + 2, 0, S / n - 4, S); }); });
    const color = canvas(S, S, g => { g.fillStyle = '#2b1c12'; g.fillRect(0, 0, S, S); v.forEach((q, i) => { const p = rng(i + 40), x = i * S / n; g.fillStyle = `rgb(${tone(p, [138, 98, 66], 44)})`; g.fillRect(x + 2, 0, S / n - 4, S); for (let k = 0; k < 40; k++) { g.fillStyle = `rgba(${p() < .6 ? '70,40,20' : '220,170,120'},${.05 + p() * .1})`; g.fillRect(x + 3 + p() * (S / n - 8), 0, 1 + p() * 2, S); } }); });
    return clad({ map: tex(color), normalMap: bump(height, 2) }, 1.12, .75, 0.9, 0xc4bab0);
  })
};
const ROOF_COLOR = { kirmizi: [178, 86, 58], kahve: [112, 80, 62], antrasit: [74, 77, 82] };
const roofMats = {};
/** Kiremit: 1,3 m karede 5 sütun, 4 sıra; her kiremidin tonu ayrı. */
export function roofTile(name) {
  if (roofMats[name]) return roofMats[name];
  const S = 1024, nx = 5, ny = 4, w = S / nx, h = S / ny, base = ROOF_COLOR[name] || ROOF_COLOR.kirmizi, r = rng(name.length * 13 + 5), v = Array.from({ length: nx * ny }, () => tone(r, base, 34));
  const color = canvas(S, S, g => {
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      g.fillStyle = `rgb(${v[j * nx + i]})`; g.fillRect(i * w, j * h, w + 1, h + 1);
      for (let k = 0; k < 160; k++) { g.fillStyle = `rgba(${r() < .6 ? '40,24,18' : '255,220,190'},${r() * .12})`; g.fillRect(i * w + r() * w, j * h + r() * h, 2 + r() * 3, 2 + r() * 3); }
      const sh = g.createLinearGradient(0, j * h, 0, j * h + 26); sh.addColorStop(0, 'rgba(0,0,0,.5)'); sh.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = sh; g.fillRect(i * w, j * h, w, 26);    // üstteki sıranın gölgesi
    }
  });
  const height = canvas(S, S, g => {
    const img = g.createImageData(S, S);
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { const a = (x % w) / w, b = (y % h) / h, wave = a < .62 ? Math.sin(a / .62 * Math.PI) : -.25 * Math.sin((a - .62) / .38 * Math.PI), q = 90 + wave * 85 + b * 70, i = (y * S + x) * 4; img.data[i] = img.data[i + 1] = img.data[i + 2] = q; img.data[i + 3] = 255; }
    g.putImageData(img, 0, 0);
  });
  const m = clad({ map: tex(color), normalMap: bump(height, 5) }, 1.3, .88, 1, 0xb09c94); m.name = 'kiremit'; return (roofMats[name] = m);
}
MAT.trim = std(0xf2efe9, .6);
/** Bahçe zeminleri: kilit parke (1,2 m), çakıl (1,5 m), toprak ve beton (3 m). */
const YARD_TEX = {
  parke: lazy(() => masonry({ rows: Array(12).fill(1024 / 12), lens: [1024 / 6], colors: [[176, 170, 160], [164, 158, 149], [186, 180, 170], [154, 149, 142]], grout: '#7d776d', gap: 3, spread: 16, seed: 41, chips: 3, bumpK: 1.6, half: true })),
  cakil: lazy(() => {
    const S = 1024, r = rng(77), st = Array.from({ length: 5200 }, () => ({ x: r() * S, y: r() * S, a: 6 + r() * 11, b: .6 + r() * .4, t: r() * 3.1, v: r() })), at = (g, q, k) => { for (const dx of [0, -S, S]) for (const dy of [0, -S, S]) { const x = q.x + dx, y = q.y + dy; if (x < -20 || y < -20 || x > S + 20 || y > S + 20) continue; g.beginPath(); g.ellipse(x, y, q.a * k, q.a * q.b * k, q.t, 0, 7); g.fill(); } };
    const map = canvas(S, S, g => { g.fillStyle = '#8c8272'; g.fillRect(0, 0, S, S); for (const q of st) { const c = 150 + q.v * 80 | 0; g.fillStyle = 'rgba(60,50,40,.35)'; at(g, q, 1.12); g.fillStyle = `rgb(${c},${c - 8 - q.v * 8 | 0},${c - 24 - q.v * 14 | 0})`; at(g, q, 1); } });
    const height = canvas(S, S, g => { g.fillStyle = '#202020'; g.fillRect(0, 0, S, S); for (const q of st) for (const k of [1, .75, .45]) { const c = 220 - k * 130 + q.v * 30 | 0; g.fillStyle = `rgb(${c},${c},${c})`; at(g, q, k); } });
    return { map: tex(map), normalMap: bump(height, 2.4) };
  }),
  toprak: lazy(() => speckle([142, 108, 78], 30, 83, 1.6)), beton: lazy(() => speckle([150, 149, 146], 12, 29, .5))
};
function speckle(base, spread, seed, k) {
  const S = 1024, r = rng(seed), dots = Array.from({ length: 16000 }, () => [r() * S, r() * S, 1 + r() * r() * 9, r()]), paint = (g, col) => { for (const [x, y, s, v] of dots) { g.fillStyle = col(v); g.fillRect(x, y, s, s); } };
  const map = canvas(S, S, g => { g.fillStyle = `rgb(${base})`; g.fillRect(0, 0, S, S); paint(g, v => `rgba(${base.map(b => b + (v - .5) * 2 * spread | 0).join(',')},.5)`); }), height = canvas(S, S, g => { g.fillStyle = '#808080'; g.fillRect(0, 0, S, S); paint(g, v => `rgba(${v * 255 | 0},${v * 255 | 0},${v * 255 | 0},.3)`); });
  return { map: tex(map), normalMap: bump(height, k) };
}
export const yardTexture = k => YARD_TEX[k]();

/** Uydu zeminine göz hizasında eklenen ince pürüz (gri, ortalaması 0,5). */
export const grainTexture = lazy(() => tex(canvas(512, 512, g => {
  const r = rng(63); g.fillStyle = '#808080'; g.fillRect(0, 0, 512, 512);
  for (let k = 0; k < 26000; k++) { const v = r() < .5 ? 40 : 215, s = 1 + r() * r() * 7; g.fillStyle = `rgba(${v},${v},${v},${.08 + r() * .3})`; g.fillRect(r() * 512, r() * 512, s, s); }
}), false));
/** Komşu binaların cephesi: 4 × 4 pencere aralığı. Renk köşe renginden gelir, doku nötrdür. */
export const facadeTexture = lazy(() => {
  const S = 1024, n = 4, c = S / n, r = rng(17), win = [];
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) win.push({ x: i * c, y: j * c, balcony: (i + j) % 4 === 1, w: .36 + r() * .14, b: r(), blind: r() });
  const map = canvas(S, S, g => {
    g.fillStyle = '#e4e1db'; g.fillRect(0, 0, S, S);
    for (let k = 0; k < 5000; k++) { g.fillStyle = `rgba(${r() < .5 ? '90,84,76' : '255,255,255'},${r() * .06})`; g.fillRect(r() * S, r() * S, 3, 3 + r() * 12); }
    for (const q of win) {
      const w = q.w * c, x = q.x + (c - w) / 2, top = q.y + c * .2, h = c * (q.balcony ? .68 : .46);
      g.fillStyle = '#f7f6f3'; g.fillRect(x - 6, top - 6, w + 12, h + 12);
      const gr = g.createLinearGradient(0, top, 0, top + h); gr.addColorStop(0, `rgb(${70 + q.b * 40 | 0},${84 + q.b * 40 | 0},${98 + q.b * 40 | 0})`); gr.addColorStop(1, '#2f3942'); g.fillStyle = gr; g.fillRect(x, top, w, h);
      if (q.blind > .45) { g.fillStyle = 'rgba(236,230,218,.75)'; g.fillRect(x, top, w, h * (q.blind - .3)); }
      g.fillStyle = '#f7f6f3'; g.fillRect(x + w / 2 - 3, top, 6, h);
      if (q.balcony) { g.fillStyle = 'rgba(70,74,78,.8)'; for (let k = 0; k <= 14; k++) g.fillRect(q.x + c * .14 + k * c * .72 / 14, q.y + c * .6, 3, c * .32); g.fillRect(q.x + c * .14, q.y + c * .59, c * .73, 6); }
      g.fillStyle = 'rgba(0,0,0,.16)'; g.fillRect(q.x, q.y + c - 7, c, 7);           // kat çizgisi
    }
  });
  const rough = canvas(S / 2, S / 2, g => { g.fillStyle = 'rgb(240,240,240)'; g.fillRect(0, 0, S, S); g.scale(.5, .5); g.fillStyle = 'rgb(60,60,60)'; for (const q of win) { const w = q.w * c; g.fillRect(q.x + (c - w) / 2, q.y + c * .2, w, c * (q.balcony ? .68 : .46)); } });
  return { map: tex(map), roughnessMap: tex(rough, false) };
});
