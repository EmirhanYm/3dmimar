// Kontrol ekranı: analiz sonucunu plan üstünde renkli gösterir.
import { RES } from './analyze.js';
import { EXTERIOR } from './house3d.js';

const ROOM_COL = { ok: [46, 160, 90], mismatch: [235, 150, 30], nolabel: [120, 140, 200], leaked: [220, 60, 60] };

export function drawReview(canvas, f, { maxW = 1200, selected = -1, walls = null, debugIdx = false } = {}) {
  const scale = Math.min(maxW / f.W, 2.2);           // ekran pikseli / hücre
  const cw = Math.round(f.W * scale), ch = Math.round(f.H * scale);
  const dpr = Math.min(devicePixelRatio || 1, 2);
  canvas.width = cw * dpr; canvas.height = ch * dpr; canvas.style.width = cw + 'px'; canvas.style.height = ch + 'px';
  const g = canvas.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.fillStyle = '#fbfaf7'; g.fillRect(0, 0, cw, ch);

  // ızgara katmanları tek görüntüde
  const img = new ImageData(f.W, f.H), d = img.data;
  for (let i = 0; i < f.W * f.H; i++) {
    let c = null, a = 255;
    if (f.wall[i]) c = [40, 44, 52];
    else if (f.opening[i] === 1) c = [30, 170, 80];
    else if (f.opening[i] === 2) c = [40, 130, 230];
    else if (f.stairMask[i] >= 0) { const k = f.stairMask[i]; c = k % 2 ? [250, 200, 60] : [240, 180, 40]; }
    else if (f.roomId[i] >= 0) { const r = f.rooms[f.roomId[i]]; c = ROOM_COL[r.check] || [150, 150, 150]; a = r.id === selected ? 150 : 70; }
    if (c) { d[i * 4] = c[0]; d[i * 4 + 1] = c[1]; d[i * 4 + 2] = c[2]; d[i * 4 + 3] = a; }
  }
  const tmp = document.createElement('canvas'); tmp.width = f.W; tmp.height = f.H; tmp.getContext('2d').putImageData(img, 0, 0);
  g.imageSmoothingEnabled = false; g.drawImage(tmp, 0, 0, cw, ch);

  // seçilen duvar boyası: odanın duvar dibinde kalın bir şerit
  if (walls || f.rooms.some(r => r.paint)) {
    const N = 7, rgb = f.rooms.map(r => { const h = r.paint || walls; return h ? [1, 3, 5].map(k => parseInt(h.slice(k, k + 2), 16)) : null; }), band = new ImageData(f.W, f.H), e = band.data;
    for (let y = 0; y < f.H; y++) for (let x = 0; x < f.W; x++) {
      const i = y * f.W + x, c = f.roomId[i] >= 0 && !EXTERIOR.test(f.rooms[f.roomId[i]].name) ? rgb[f.roomId[i]] : null; if (!c) continue;
      let near = false; for (let s = 1; s <= N && !near; s++) near = (x >= s && f.wall[i - s]) || (x + s < f.W && f.wall[i + s]) || (y >= s && f.wall[i - s * f.W]) || (y + s < f.H && f.wall[i + s * f.W]);
      if (near) { e[i * 4] = c[0]; e[i * 4 + 1] = c[1]; e[i * 4 + 2] = c[2]; e[i * 4 + 3] = 255; }
    }
    tmp.getContext('2d').putImageData(band, 0, 0); g.drawImage(tmp, 0, 0, cw, ch);
  }

  // orijinal çizgiler (soluk), tefriş daha soluk
  const P = ([x, z]) => [(x - f.ox) / RES * scale, (z - f.oz) / RES * scale];
  g.lineWidth = 0.6;
  for (const l of f.lines) {
    g.strokeStyle = l.k === 'furniture' ? 'rgba(90,90,90,.25)' : l.k === 'wall' ? 'rgba(0,0,0,.5)' : 'rgba(60,60,60,.35)';
    g.beginPath(); l.pts.forEach((p, i) => { const [x, y] = P(p); i ? g.lineTo(x, y) : g.moveTo(x, y); }); g.stroke();
  }
  // kapı kanatları
  g.strokeStyle = '#137a3a'; g.lineWidth = 2;
  for (const o of f.openings) if (o.kind === 'door' && o.hinge != null) {
    const w = o.width;
    let a, b;
    if (o.axis === 'x') { const zc = (o.z0 + o.z1) / 2; a = [o.hinge, zc]; b = [o.hinge, zc + o.swing * w]; }
    else { const xc = (o.x0 + o.x1) / 2; a = [xc, o.hinge]; b = [xc + o.swing * w, o.hinge]; }
    g.beginPath(); g.moveTo(...P(a)); g.lineTo(...P(b)); g.stroke();
  }
  // etiketler
  g.textAlign = 'center'; g.textBaseline = 'middle';
  for (const r of f.rooms) {
    const [x, y] = P(r.seed);
    const t1 = r.name, t2 = r.leaked ? 'sınır bulunamadı' : r.labelArea != null ? `plan ${r.labelArea.toFixed(2)} · bulunan ${r.area.toFixed(2)} m²` : `${r.area.toFixed(2)} m²`;
    g.font = '600 12px system-ui'; const w = Math.max(g.measureText(t1).width, (g.font = '11px system-ui', g.measureText(t2).width)) + 12;
    g.fillStyle = 'rgba(255,255,255,.9)'; g.fillRect(x - w / 2, y - 16, w, 32);
    g.strokeStyle = `rgb(${(ROOM_COL[r.check] || [150, 150, 150]).join(',')})`; g.lineWidth = 1.5; g.strokeRect(x - w / 2, y - 16, w, 32);
    g.fillStyle = '#1d2430'; g.font = '600 12px system-ui'; g.fillText(t1, x, y - 7);
    g.fillStyle = '#4b5666'; g.font = '11px system-ui'; g.fillText(t2, x, y + 8);
  }
  for (const o of f.openings) if (o.tag) {
    const [x, y] = P([o.cx, o.cz]); g.font = '600 10px system-ui';
    const t = o.tag + (o.labelSize ? ' ' + o.labelSize : ''); const w = g.measureText(t).width + 8;
    g.fillStyle = o.kind === 'door' ? '#1e9a50' : '#2a7fd4'; g.fillRect(x - w / 2, y - 7, w, 14);
    g.fillStyle = '#fff'; g.fillText(t, x, y);
  }
  if (debugIdx) f.openings.forEach((o, i) => {
    const [x, y] = P([o.cx, o.cz]); g.font = '700 11px system-ui'; g.fillStyle = '#c00'; g.fillText(String(i), x + 8, y + 8);
  });
  return { scale };
}

export function roomStatusText(r) {
  if (r.leaked) return { cls: 'bad', t: 'Sınırı bulunamadı (açık alan)' };
  if (r.labelArea == null) return { cls: 'info', t: 'Planda alan yazmıyor' + (r.noDoor ? ' · kapı yok' : '') };
  const diff = (r.area - r.labelArea) / r.labelArea * 100;
  const door = r.noDoor ? ' · kapı yok' : '';
  return Math.abs(diff) <= 8 ? { cls: r.noDoor ? 'info' : 'ok', t: `Uyuyor (%${diff >= 0 ? '+' : ''}${diff.toFixed(1)})${door}` } : { cls: 'warn', t: `Fark %${diff >= 0 ? '+' : ''}${diff.toFixed(1)}${door}` };
}
