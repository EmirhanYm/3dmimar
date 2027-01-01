// Konum: harita servisleri, enlem/boylam ile evin kendi ekseni arasındaki dönüşüm ve güneşin gerçek yeri.
// Plan hiçbir servise gönderilmez; servisler yalnızca bakılan bölgenin karelerini görür.

// ── servisler: anahtar alındığında yalnızca burası değişir
// Uydu için Esri World Imagery kullanılır. Ticari yayından önce location.arcgis.com'dan anahtar alınıp buraya yazılmalı.
const ESRI_KEY = '';
const ESRI = ESRI_KEY ? 'https://ibasemaps-api.arcgis.com/arcgis/rest/services/World_Imagery/MapServer' : 'https://services.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer';
const key = ESRI_KEY ? '?token=' + ESRI_KEY : '', tileKey = '?blankTile=false' + (ESRI_KEY ? '&token=' + ESRI_KEY : '');       // blankTile: görüntü yoksa "Map data not yet available" resmi yerine hata döner
export const IMAGERY = {
  maxZoom: 19, credit: 'Uydu: Esri, Maxar, Earthstar Geographics',
  url: (z, x, y) => `${ESRI}/tile/${z}/${y}/${x}${tileKey}`,
  coverage: (z, x, y, w, h) => `${ESRI}/tilemap/${z}/${y}/${x}/${w}/${h}${key}`
};
const VECTOR = 'https://tiles.openfreemap.org/planet';       // anahtarsız, ticari kullanıma açık (openfreemap.org)
const SEARCH = 'https://nominatim.openstreetmap.org/search';    // yalnızca "Ara"ya basınca sorulur, yazarken sorulmaz
// Binalar: OpenStreetMap'te çizilmemiş olanlar Microsoft'un uydu görüntüsünden çıkardığı izlerle tamamlanır, ikisini Overture Maps birleştirir (ODbL).
// Dosya 180 GB'dır ama yalnızca gereken kareler okunur. Sürümler 60 gün sonra silindiği için güncel sürüm adı her açılışta sorulur.
// Overture bu dosyayı kendi gezgini için sunuyor: yoğun yayında Türkiye bölümü kendi sunucumuza alınmalı.
const RELEASES = 'https://stac.overturemaps.org/catalog.json', BUILDINGS = v => `https://overturemaps-extras-us-west-2.s3.us-west-2.amazonaws.com/tiles/${v}/buildings.pmtiles`;
export const OSM_CREDIT = '© OpenStreetMap katkıcıları, Overture Maps Foundation, Microsoft (ODbL) · OpenFreeMap © OpenMapTiles';
export const RADIUS = 500;                                  // evin çevresinde yüklenen alan: 1 km çap
export const OSM_MAP = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';

// ── dönüşümler. m: dünya haritasında 0…1 (Web Mercator)
const RAD = Math.PI / 180, EARTH = 40075016.686;
export const toMerc = (lat, lon) => [(lon + 180) / 360, (1 - Math.asinh(Math.tan(lat * RAD)) / Math.PI) / 2];
export const fromMerc = (X, Y) => [Math.atan(Math.sinh(Math.PI * (1 - 2 * Y))) / RAD, X * 360 - 180];

/**
 * Evin ekseni (x sağ, z planda aşağı, metre) ile harita arasındaki köprü.
 * site: { lat, lon: evin ortası; rot: planın üst kenarının baktığı yön, kuzeyden saat yönünde derece }
 */
export function frame({ lat, lon, rot }, cx = 0, cz = 0) {
  const [X0, Y0] = toMerc(lat, lon), M = EARTH * Math.cos(lat * RAD), w = 1 - 0.00669438 * Math.sin(lat * RAD) ** 2, ME = M / Math.sqrt(w), MN = M * (1 - 0.00669438) / w ** 1.5, c = Math.cos(rot * RAD), s = Math.sin(rot * RAD);
  const dir = (e, n) => [e * c - n * s, -(e * s + n * c)];                       // doğu, kuzey → x, z
  // ME, MN: dünya küre değil elipsoit; parsel kenarları krokideki uzunluğuyla çıksın
  return {
    metre: M, X0, Y0, dir,
    local(X, Y) { const [x, z] = dir((X - X0) * ME, -(Y - Y0) * MN); return [cx + x, cz + z]; },
    merc(x, z) { const a = x - cx, up = -(z - cz), e = a * c + up * s, n = -a * s + up * c; return [X0 + e / ME, Y0 - n / MN]; },
    latLon(x, z) { return fromMerc(...this.merc(x, z)); }
  };
}

// ── güneş (NOAA'nın kısa formülü, hata ~0,1°)
const zone = lon => (lon > 25.5 && lon < 45 ? 3 : Math.round(lon / 15));           // Türkiye'de saat hep UTC+3
/** date: 'yyyy-aa-gg', h: yerel saat. Dönen açılar radyan: yükseklik ve kuzeyden saat yönünde yön. */
export function sunAt({ lat, lon }, date, h) {
  const t = Date.parse(date + 'T00:00:00Z') / 86400000 + (h - zone(lon)) / 24, d = t - 10957.5;       // 2000-01-01 12:00 UTC'den bu yana gün
  const g = (357.529 + 0.98560028 * d) * RAD, q = 280.459 + 0.98564736 * d;
  const L = (q + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * RAD, e = (23.439 - 3.6e-7 * d) * RAD;
  const ra = Math.atan2(Math.cos(e) * Math.sin(L), Math.cos(L)), dec = Math.asin(Math.sin(e) * Math.sin(L));
  const ha = (((18.697374558 + 24.06570982441908 * d) % 24) * 15 + lon) * RAD - ra, la = lat * RAD;
  const el = Math.asin(Math.sin(la) * Math.sin(dec) + Math.cos(la) * Math.cos(dec) * Math.cos(ha));
  return { el, az: Math.atan2(-Math.sin(ha), Math.tan(dec) * Math.cos(la) - Math.sin(la) * Math.cos(ha)) };
}
/** O gün güneşin ufkun en az 2° üstünde olduğu saatler. */
export function dayHours(site, date) {
  let a = null, b = null;
  for (let h = 0; h < 24; h += 0.1) if (sunAt(site, date, h).el > 2 * RAD) { a ??= h; b = h; }
  return a == null ? [11, 13] : [+a.toFixed(1), +b.toFixed(1)];
}

// ── adres arama
const asked = new Map();
/** Koordinat ("40.98, 29.02", Google Haritalar bağlantısı) servise sorulmadan çözülür; adres Nominatim'e sorulur. */
export async function findPlace(q) {
  q = q.trim();
  const m = q.match(/@(-?\d+\.\d+),(-?\d+\.\d+)/) || q.match(/^(-?\d+\.\d+)[\s,;]+(-?\d+\.\d+)$/) || q.match(/^(-?\d+,\d+)[\s;]+(-?\d+,\d+)$/);
  if (m) { const [lat, lon] = [m[1], m[2]].map(v => parseFloat(v.replace(',', '.'))); if (Math.abs(lat) < 85 && Math.abs(lon) <= 180) return [{ name: `${lat}, ${lon}`, lat, lon, zoom: 19 }]; }
  if (!q || /^https?:/i.test(q)) return [];
  if (!asked.has(q)) {
    const r = await fetch(`${SEARCH}?${new URLSearchParams({ format: 'jsonv2', limit: '6', 'accept-language': 'tr', q })}`);
    if (!r.ok) throw new Error('adres servisi yanıt vermedi (' + r.status + ')');
    asked.set(q, (await r.json()).map(p => ({ name: p.display_name, lat: +p.lat, lon: +p.lon, zoom: p.place_rank >= 28 ? 19 : p.place_rank >= 26 ? 18 : p.place_rank >= 16 ? 15 : 12 })));
  }
  return asked.get(q);
}

// ── uydu görüntüsü: 1 km'lik alanın tamamı ve (varsa) evin yakınında bir kat daha net parça
const loadTile = src => new Promise((ok, no) => { const i = new Image(); i.crossOrigin = 'anonymous'; i.onload = () => ok(i); i.onerror = () => no(new Error('kare')); i.src = src; });
/** Tek uydu karesini tuvale çizer. En yakın ölçek her yerde yoktur: eksikse üst ölçekteki karenin ilgili parçası büyütülür. */
export async function drawImageryTile(canvas, z, x, y) {
  for (let k = 0; ; k++) {
    try {
      const img = await loadTile(IMAGERY.url(z - k, x >> k, y >> k)), s = 256 / 2 ** k, m = 2 ** k - 1;
      canvas.getContext('2d').drawImage(img, (x & m) * s, (y & m) * s, s, s, 0, 0, canvas.width, canvas.height); return;
    } catch (e) { if (k === 4 || k === z) throw e; }
  }
}
async function bestZoom(X, Y) {                                // servisin bu bölgede gerçek görüntüsü olan en yakın ölçek
  for (let z = IMAGERY.maxZoom; z > 15; z--) {
    const n = 2 ** z;
    try { const j = await (await fetch(IMAGERY.coverage(z, Math.floor(X * n) - 1, Math.floor(Y * n) - 1, 3, 3))).json(); if (j.data && j.data.every(Boolean)) return z; } catch (_) { return 17; }
  }
  return 15;
}
/** [{ canvas, box: [X0, Y0, X1, Y1] (Mercator) }] — varsa yakın parça, sonra alanın tamamı. */
export async function loadImagery(site) {
  const f = frame(site), [X, Y] = [f.X0, f.Y0], z0 = await bestZoom(X, Y), r = RADIUS / f.metre, zAll = Math.min(z0, 18), n0 = 2 ** zAll;
  const all = { z: zAll, tx: Math.floor((X - r) * n0), ty: Math.floor((Y - r) * n0) }; all.side = Math.max(Math.floor((X + r) * n0) - all.tx, Math.floor((Y + r) * n0) - all.ty) + 1;
  const near = { z: z0, tx: Math.round(X * 2 ** z0) - 4, ty: Math.round(Y * 2 ** z0) - 4, side: 8 };
  const layers = await Promise.all((z0 > zAll ? [near, all] : [all]).map(async ({ z, tx, ty, side }) => {
    const n = 2 ** z, canvas = document.createElement('canvas'); canvas.width = canvas.height = side * 256;
    const g = canvas.getContext('2d'); let ok = 0;
    await Promise.all(Array.from({ length: side * side }, async (_, k) => {
      const i = k % side, j = (k / side) | 0;
      try { g.drawImage(await loadTile(IMAGERY.url(z, tx + i, ty + j)), i * 256, j * 256); ok++; } catch (_) { /* eksik kare: dış kat görünür */ }
    }));
    return { canvas, ok: ok / side / side, box: [tx / n, ty / n, (tx + side) / n, (ty + side) / n] };
  }));
  if (layers.at(-1).ok < 0.5) throw new Error('uydu görüntüsü alınamadı');
  for (let k = layers.length - 2; k >= 0; k--) {
    const { canvas, box } = layers[k], o = layers[k + 1], S = canvas.width, g = canvas.getContext('2d'), F = S * 0.12;
    g.globalCompositeOperation = 'destination-out';
    for (const [x0, y0, x1, y1] of [[0, 0, F, 0], [S, 0, S - F, 0], [0, 0, 0, F], [0, S, 0, S - F]]) { const r = g.createLinearGradient(x0, y0, x1, y1); r.addColorStop(0, '#000'); r.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = r; g.fillRect(0, 0, S, S); }
    g.globalCompositeOperation = 'destination-over'; g.imageSmoothingQuality = 'high';
    const p = v => v * o.canvas.width, W = o.box[2] - o.box[0];
    g.drawImage(o.canvas, p((box[0] - o.box[0]) / W), p((box[1] - o.box[1]) / W), p((box[2] - box[0]) / W), p((box[3] - box[1]) / W), 0, 0, S, S);
    g.globalCompositeOperation = 'source-over';
  }
  // uydu fotoğrafı koyu ve serttir, sahnede bir kez daha ışık alır: ortalama parlaklığı açık bir zemine getirilir
  const t = document.createElement('canvas'); t.width = t.height = 32; const tg = t.getContext('2d'); tg.drawImage(layers[0].canvas, 0, 0, 32, 32);
  const px = tg.getImageData(0, 0, 32, 32).data; let sum = 0; for (let i = 0; i < px.length; i += 4) sum += (px[i] * 0.3 + px[i + 1] * 0.59 + px[i + 2] * 0.11) / 255;
  const gain = Math.min(1.35, Math.max(0.8, 0.36 / (sum / 1024)));
  for (const l of layers) { const c = document.createElement('canvas'); c.width = c.height = l.canvas.width; const g = c.getContext('2d'); g.filter = `contrast(0.95) brightness(${gain.toFixed(2)})`; g.drawImage(l.canvas, 0, 0); l.canvas = c; }
  return layers;
}

// ── OpenStreetMap verisi (OpenFreeMap'in vektör kareleri)
let decoder = null;
const tools = () => (decoder ??= Promise.all([
  import('https://cdn.jsdelivr.net/npm/pbf@3.2.1/+esm'), import('https://cdn.jsdelivr.net/npm/@mapbox/vector-tile@1.3.1/+esm'),
  fetch(VECTOR).then(r => { if (!r.ok) throw new Error('harita servisi yanıt vermedi'); return r.json(); })
]).catch(e => { decoder = null; throw e; }));
/** Evin çevresindeki kareleri okur: [{ layer, p: özellikler, type: 2 çizgi | 3 alan, geom: [[[X, Y], …], …] (Mercator), tile }] */
export async function loadFeatures(site, z, radius) {
  const [{ default: Pbf }, { VectorTile }, meta] = await tools(), f = frame(site), n = 2 ** z, r = radius / f.metre, out = [], jobs = [];
  for (let x = Math.floor((f.X0 - r) * n); x <= Math.floor((f.X0 + r) * n); x++) for (let y = Math.floor((f.Y0 - r) * n); y <= Math.floor((f.Y0 + r) * n); y++) jobs.push((async () => {
    const res = await fetch(meta.tiles[0].replace('{z}', z).replace('{x}', x).replace('{y}', y)); if (!res.ok) throw new Error('harita karesi alınamadı');
    const { layers } = new VectorTile(new Pbf(await res.arrayBuffer()));
    for (const layer of ['landcover', 'landuse', 'water', 'waterway', 'transportation', 'transportation_name', 'building']) for (let i = 0; i < (layers[layer]?.length || 0); i++) {
      const v = layers[layer].feature(i), E = v.extent, at = q => [(x + q.x / E) / n, (y + q.y / E) / n]; if (v.type < 2) continue;
      for (const part of v.type === 3 ? group(v.loadGeometry()) : [v.loadGeometry()]) out.push({ layer, p: v.properties, type: v.type, geom: part.map(g => g.map(at)), tile: [x, y, n] });
    }
  })());
  await Promise.all(jobs);
  return out;
}
const middle = r => r.reduce((s, q) => [s[0] + q[0] / r.length, s[1] + q[1] / r.length], [0, 0]);
const span2 = r => { const x = r.map(p => p[0]), y = r.map(p => p[1]); return (Math.max(...x) - Math.min(...x)) * (Math.max(...y) - Math.min(...y)); };
export const inRing = (x, z, r) => { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const [xi, zi] = r[i], [xj, zj] = r[j]; if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) c = !c; } return c; };

let archive = null;
const openArchive = () => (archive ??= Promise.all([import('https://cdn.jsdelivr.net/npm/pmtiles@4.5.0/+esm'), fetch(RELEASES).then(r => { if (!r.ok) throw new Error('bina servisi yanıt vermedi'); return r.json(); })])
  .then(([{ PMTiles }, j]) => new PMTiles(BUILDINGS(j.latest))).catch(e => { archive = null; throw e; }));
/** Overture binaları: [{ rings, h (0: bilinmiyor), base }] */
async function overtureBuildings(f) {
  const [file, [{ default: Pbf }, { VectorTile }]] = await Promise.all([openArchive(), tools()]), z = (await file.getHeader()).maxZoom, n = 2 ** z, r = RADIUS / f.metre, found = new Map(), jobs = [];
  for (let x = Math.floor((f.X0 - r) * n); x <= Math.floor((f.X0 + r) * n); x++) for (let y = Math.floor((f.Y0 - r) * n); y <= Math.floor((f.Y0 + r) * n); y++) jobs.push((async () => {
    const t = await file.getZxy(z, x, y), L = t && new VectorTile(new Pbf(new Uint8Array(t.data))).layers.building; if (!L) return;
    for (let i = 0; i < L.length; i++) {
      const v = L.feature(i), p = v.properties; if (v.type !== 3 || p.is_underground) continue;
      group(v.loadGeometry()).forEach((part, k) => {
        const rings = part.map(g => g.map(q => [(x + q.x / v.extent) / n, (y + q.y / v.extent) / n])), id = p.id + '/' + k, old = found.get(id);
        if (!old || span2(rings[0]) > span2(old.rings[0])) found.set(id, { rings, h: +p.height || (+p.num_floors ? p.num_floors * 3 + 0.5 : 0), base: +p.min_height || 0 });      // kare kenarında kesilen binanın büyük parçası kalır
      });
    }
  })());
  await Promise.all(jobs); return [...found.values()];
}
/** Komşu binalar: [{ rings, h, base }]. Uydudan tamamlanmış liste alınamazsa yalnızca OpenStreetMap'tekiler. */
export async function loadBuildings(feats, site) {
  const f = frame(site), r = (RADIUS - 15) / f.metre, inside = b => { const c = middle(b.rings[0]); return Math.hypot(c[0] - f.X0, c[1] - f.Y0) < r; };
  const osm = feats.filter(q => q.layer === 'building' && !q.p.hide_3d).map(({ p, geom, tile: [x, y, n] }) => ({ rings: geom, h: +p.render_height === 5 ? 0 : +p.render_height || 0, base: +p.render_min_height || 0, c: middle(geom[0]), x, y, n }))
    .filter(b => Math.floor(b.c[0] * b.n) === b.x && Math.floor(b.c[1] * b.n) === b.y);      // kare kenarındaki bina iki karede de vardır. 5 m: servisin bilinmeyene verdiği değer
  let out = osm;
  try {
    out = await overtureBuildings(f); if (out.length < osm.length / 2) out = osm;
    else for (const b of out) if (!b.h) { const c = middle(b.rings[0]), o = osm.find(q => q.h && Math.abs(q.c[0] - c[0]) * f.metre < 60 && Math.abs(q.c[1] - c[1]) * f.metre < 60 && inRing(...c, q.rings[0])); if (o) b.h = o.h; }
  } catch (e) { console.warn('Uydudan çıkarılmış binalar:', e); }
  out = out.filter(inside);
  // yükseklik çoğu binada yazmaz: çevredeki bilinenlerin ortancası, o da yoksa iki kat; çok küçük yapılar tek kat
  const known = out.filter(b => b.h > 0).map(b => b.h).sort((a, b) => a - b), mid = known.length > 4 ? Math.min(15, Math.max(5, known[known.length >> 1])) : 6;
  for (const b of out) if (!b.h) b.h = span2(b.rings[0]) * f.metre ** 2 < 60 ? 3 : mid;
  return out;
}
const ringArea = r => r.reduce((s, p, i) => { const q = r[(i + 1) % r.length]; return s + p.x * q.y - q.x * p.y; }, 0);
function group(rings) {                                       // vektör karede dış sınır artı, delik eksi alanlıdır
  const out = [];
  for (let r of rings) { if (r.length > 1 && r[0].x === r.at(-1).x && r[0].y === r.at(-1).y) r = r.slice(0, -1); if (r.length < 3) continue; if (ringArea(r) > 0) out.push([r]); else out.at(-1)?.push(r); }
  return out;
}
