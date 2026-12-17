// Malzemeler ve tuvalde üretilen dokular (dış dosya yok).
// Zeminlerde renk dokusunun yanında kabartı (normal) ve parlaklık (roughness) dokuları da üretilir:
// derzler gerçekten çukur görünür, ışık tahta ve karo üzerinde farklı parlar.
import * as THREE from 'three';

export const ENV = 0.95;
const std = (c, r = .8, m = 0, extra = {}) => { const mt = new THREE.MeshStandardMaterial({ color: c, roughness: r, metalness: m, ...extra }); mt.envMapIntensity = ENV; return mt; };

export const MAT = {
  wall: std(0xf0ece4, .94), slab: std(0xeeebe4, .95), roofTop: std(0xc9c6bf, .9), skirt: std(0xfafaf7, .45),
  sill: std(0xe4e0d8, .35), oak: std(0xc49a68, .55), walnut: std(0x5b3f2b, .5), doorLeaf: std(0xf7f5f0, .42),
  fabric: std(0xb3b6ae, .97), fabric2: std(0x506578, .97), cream: std(0xe8e0d0, .97), linen: std(0xf4f2ed, .97),
  white: std(0xfbfbfa, .18), dark: std(0x232427, .5), steel: std(0xc5cace, .22, .9), brass: std(0xb39260, .32, .85),
  blackGlass: std(0x0f1012, .06, .2), cabinet: std(0xdedad2, .55), stone: std(0x3a3938, .28), wardrobe: std(0xebe6dc, .55),
  glass: new THREE.MeshPhysicalMaterial({ color: 0xdcefff, transparent: true, opacity: .12, roughness: .02, metalness: 0, reflectivity: .6, depthWrite: false, envMapIntensity: 1.4 }),
  frame: std(0x33373b, .45, .5), green: std(0x557f4b, .9), grass: std(0xffffff, 1), path: std(0xbcb8ae, .9),
  bark: std(0x6a5038, .9), rug: std(0xcfc3ad, 1), accent: std(0x8aa79a, .97), terra: std(0xb9785c, .9),
  screen: std(0x0c0d10, .12, .3), mirror: std(0xdde6ee, .02, 1), lampShade: std(0xf3ece0, .9, 0, { emissive: 0xffe9c4, emissiveIntensity: .35 }),
  ceilLamp: std(0xffffff, .6, 0, { emissive: 0xfff4de, emissiveIntensity: .9 })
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
// ── seramik 60x60 (doku 1.2 m = 2x2 karo): karo başına hafif ton/desen, çukur derz
function tiles(rgb, grout, veins) {
  const S = 512, cell = S / 2, gw = 3;
  const color = canvas(S, S, g => {
    g.fillStyle = grout; g.fillRect(0, 0, S, S);
    const r = rng(rgb[0] * 7 + 3);
    for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) {
      const v = (r() - .5) * 8, x = i * cell + gw, y = j * cell + gw, s = cell - 2 * gw;
      g.fillStyle = `rgb(${rgb[0] + v},${rgb[1] + v},${rgb[2] + v})`; g.fillRect(x, y, s, s);
      for (let k = 0; k < 220; k++) { g.fillStyle = `rgba(${r() < .5 ? '0,0,0' : '255,255,255'},${.02 + r() * .03})`; g.fillRect(x + r() * s, y + r() * s, 1 + r() * 2.5, 1 + r() * 2.5); }
      if (veins) for (let k = 0; k < 3; k++) {
        g.strokeStyle = `rgba(150,145,140,${.08 + r() * .08})`; g.lineWidth = .6 + r();
        g.beginPath(); let px = x + r() * s, py = y; g.moveTo(px, py);
        for (let t = 0; t < 6; t++) { px += (r() - .5) * 60; py += s / 6; g.lineTo(Math.max(x, Math.min(x + s, px)), py); }
        g.stroke();
      }
    }
  });
  const height = canvas(S, S, g => { g.fillStyle = '#303030'; g.fillRect(0, 0, S, S); g.fillStyle = '#d0d0d0'; for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) g.fillRect(i * cell + gw + 1, j * cell + gw + 1, cell - 2 * gw - 2, cell - 2 * gw - 2); });
  const rough = canvas(S, S, g => { g.fillStyle = 'rgb(235,235,235)'; g.fillRect(0, 0, S, S); g.fillStyle = 'rgb(62,62,62)'; for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) g.fillRect(i * cell + gw, j * cell + gw, cell - 2 * gw, cell - 2 * gw); });
  return { map: tex(color), normalMap: tex(normalFrom(height, 3), false), roughnessMap: tex(rough, false) };
}
// ── çim: tekrar etmeyen izlenim için iri ve ince lekeler
const grassTex = (() => {
  const c = canvas(512, 512, g => {
    const r = rng(42); g.fillStyle = '#8ea67c'; g.fillRect(0, 0, 512, 512);
    for (let k = 0; k < 60; k++) { g.fillStyle = `rgba(${r() < .5 ? '110,140,90' : '150,170,120'},${.15 + r() * .2})`; g.beginPath(); g.arc(r() * 512, r() * 512, 20 + r() * 60, 0, 7); g.fill(); }
    for (let k = 0; k < 9000; k++) { g.fillStyle = `rgba(${r() < .5 ? '70,100,55' : '175,195,140'},${.15 + r() * .25})`; g.fillRect(r() * 512, r() * 512, 1, 2 + r() * 3); }
  });
  const t = tex(c); t.repeat.set(60, 60); return t;
})();
MAT.grass.map = grassTex;

const P = parquet(), T1 = tiles([228, 226, 221], '#bdb9b1', true), T2 = tiles([186, 181, 172], '#8f8b84', false);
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
export const FLOOR_TILE = { par: 2.4, ser: 1.2, ter: 1.2 };
