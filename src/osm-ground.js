// OpenStreetMap verisinden zemin: yollar, kaldırımlar, parklar, tarlalar, su ve havuzlar tuvale gerçek ölçüsünde çizilir.
// Fotoğraf olmadığı için yakından da nettir. Yol genişliği haritada yazmaz, yolun sınıfından gelir.
const ROAD = { motorway: 14, trunk: 12, primary: 11, secondary: 9.5, tertiary: 8, busway: 7, minor: 6.2, raceway: 8, service: 3.8, track: 2.6 };
const PATH = { pedestrian: [5, '#b7afa3'], footway: [1.8, '#bdb6aa'], cycleway: [2.2, '#a5614f'], steps: [2.2, '#a9a297'], platform: [2.5, '#b3aca1'] };
const COVER = { grass: '#7f9a57', wood: '#5d7a43', farmland: '#b3a36c', sand: '#d8c79b', rock: '#a49e94', wetland: '#7c9070', ice: '#eef3f6' };
const SUB = { park: '#7c9d55', garden: '#7a9c56', orchard: '#8c9c58', vineyard: '#94995a', scrub: '#82895a', meadow: '#93a262', golf_course: '#77a552' };
const USE = { pitch: '#5c9458', playground: '#c39a6b', cemetery: '#83955f', railway: '#87817a', track: '#b2674c', stadium: '#a8a59d' };
const LINED = new Set(['motorway', 'trunk', 'primary', 'secondary', 'tertiary']);

/** feats: loadFeatures çıktısı; box: [X0, Y0, X1, Y1] (Mercator); metre: birim başına metre; town: çevre sık yapılı mı. */
export function drawGround(feats, box, size, metre, town) {
  const c = document.createElement('canvas'); c.width = c.height = size;
  const g = c.getContext('2d'), W = box[2] - box[0], k = size / W, px = k / metre;                 // px: metre başına piksel
  const P = ([X, Y]) => [(X - box[0]) * k, (Y - box[1]) * k];
  const trace = f => { g.beginPath(); for (const r of f.geom) { r.forEach((p, i) => { const [x, y] = P(p); i ? g.lineTo(x, y) : g.moveTo(x, y); }); if (f.type === 3) g.closePath(); } };
  const fill = (f, col) => { trace(f); g.fillStyle = col; g.fill('evenodd'); }, line = (f, w, col) => { trace(f); g.lineWidth = Math.max(0.7, w * px); g.strokeStyle = col; g.stroke(); };
  const of = (...names) => feats.filter(f => names.includes(f.layer));
  g.fillStyle = town ? '#aca79b' : '#97a070'; g.fillRect(0, 0, size, size); g.lineJoin = g.lineCap = 'round';
  for (const f of of('landuse')) if (f.type === 3 && USE[f.p.class] && f.p.class !== 'pitch' && f.p.class !== 'playground') fill(f, USE[f.p.class]);
  for (const f of of('landcover')) if (f.type === 3) fill(f, SUB[f.p.subclass] || COVER[f.p.class] || COVER.grass);
  for (const f of of('landuse')) if (f.type === 3 && (f.p.class === 'pitch' || f.p.class === 'playground')) { fill(f, USE[f.p.class]); if (f.p.class === 'pitch' && px > 0.8) line(f, 0.12, 'rgba(255,255,255,.75)'); }
  for (const f of of('waterway')) if (f.type === 2 && f.p.brunnel !== 'tunnel') line(f, { river: 12, canal: 8 }[f.p.class] || 2, '#54788c');
  for (const f of of('water')) if (f.type === 3 && f.p.brunnel !== 'tunnel') { const pool = f.p.class === 'swimming_pool'; fill(f, pool ? '#4fb3c6' : '#3f6f8c'); if (pool && px > 0.8) line(f, 0.35, '#e8e4da'); }

  const ways = of('transportation').filter(f => f.p.brunnel !== 'tunnel' && !/construction|ferry|aerialway/.test(f.p.class)), roads = ways.filter(f => ROAD[f.p.class] && f.type === 2);
  const width = f => ROAD[f.p.class] * (f.p.ramp ? 0.6 : f.p.oneway && f.p.class !== 'service' ? 0.85 : 1);
  for (const f of ways) if (f.type === 3) fill(f, f.p.class === 'pier' ? '#a89a86' : '#b7afa3');
  for (const f of ways) if (f.p.class === 'rail' && f.type === 2) { line(f, 3.4, '#8a8178'); if (px > 0.8) { line(f, 1.6, '#5c554e'); line(f, 1.4, '#8a8178'); } }
  for (const f of ways) if (f.p.class === 'path' && f.type === 2) { const [w, col] = PATH[f.p.subclass] || [1.4, '#a89a80']; line(f, w, col); }
  // önce bütün yolların kenarı, sonra bütün asfalt: kavşaklarda kaldırım yolu kesmez
  const walk = f => town && f.p.class !== 'service' && f.p.class !== 'track' && f.p.class !== 'motorway';
  for (const f of roads) line(f, width(f) + (walk(f) ? 3.6 : 0.8), walk(f) ? '#c0b9ad' : '#8f8a78');
  if (px > 3) for (const f of roads) if (walk(f)) line(f, width(f) + 0.35, '#8d8880');              // bordür
  for (const f of roads) line(f, width(f), f.p.class === 'track' || f.p.surface === 'unpaved' ? '#a8987c' : '#56575a');
  if (px > 2) {
    g.lineCap = 'butt'; g.setLineDash([3 * px, 4.5 * px]);
    for (const f of roads) if (LINED.has(f.p.class) && f.p.surface !== 'unpaved') line(f, 0.14, 'rgba(240,238,230,.85)');
    g.setLineDash([]);
  }
  return c;
}

/** Sokak adları: eve yakın ama evin üstünü kapatmayan (30 m kadar) bir noktasıyla, her ad bir kez. */
export function streetNames(feats, X0, Y0, metre, max = 12, reach = 260) {
  const best = new Map();
  for (const f of feats) if (f.layer === 'transportation_name' && f.type === 2) {
    const n = f.p['name:tr'] || f.p.name; if (!n) continue;
    for (const r of f.geom) for (let i = 1; i < r.length; i++) for (const t of [0.25, 0.75]) {
      const X = r[i - 1][0] + (r[i][0] - r[i - 1][0]) * t, Y = r[i - 1][1] + (r[i][1] - r[i - 1][1]) * t, d = Math.hypot(X - X0, Y - Y0) * metre;
      const far = Math.abs(d - 30); if (d < reach && (!best.has(n) || far < best.get(n).far)) best.set(n, { n, X, Y, far });
    }
  }
  return [...best.values()].sort((a, b) => a.far - b.far).slice(0, max);
}
