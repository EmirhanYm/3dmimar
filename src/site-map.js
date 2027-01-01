// Konum ekranının haritası: MapLibre ile uydu + gerçek arazi yükseltisi ya da sokak haritası; eğilir ve döner.
// Parsel, ev ve tutamaçlar haritanın üstündeki SVG katmanına çizilir. Ölçek (zoom) değerleri dışarıya 256 piksellik kareyle verilir, MapLibre'ninki bir eksiktir.
import { IMAGERY, OSM_CREDIT, OSM_MAP, drawImageryTile, toMerc } from './geo.js';

const LIB = 'https://cdn.jsdelivr.net/npm/maplibre-gl@5.24.2/dist/maplibre-gl', STREETS = 'https://tiles.openfreemap.org/styles/liberty';       // ikisi de anahtarsız ve ücretsiz
const RELIEF = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png', RELIEF_CREDIT = 'Yükselti: Mapzen, SRTM, EU-DEM (Copernicus)';
const TILT = 50, NS = 'http://www.w3.org/2000/svg';

// uydu karesi: en yakın ölçek her yerde yoktur, eksikse üst ölçekteki karenin ilgili parçası büyütülür
const tile = async ({ url }) => { const c = document.createElement('canvas'); c.width = c.height = 256; await drawImageryTile(c, ...url.match(/\d+/g).map(Number)); return { data: await createImageBitmap(c) }; };
let lib = null;
const loadLib = () => (lib ??= new Promise((ok, no) => {
  const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = LIB + '.css';
  const s = document.createElement('script'); s.src = LIB + '.js'; s.onload = () => { const gl = window.maplibregl; gl.addProtocol('uydu', tile); ok(gl); }; s.onerror = () => { lib = null; no(new Error('harita kütüphanesi yüklenemedi')); };
  document.head.append(l, s);
}));
let streets = null;                                          // sokak haritasının stili; adlar Türkçe
const loadStreets = () => (streets ??= fetch(STREETS, { signal: AbortSignal.timeout(6000) }).then(r => { if (!r.ok) throw new Error(r.status); return r.json(); }).then(st => {
  for (const l of st.layers) if (/"name/.test(JSON.stringify(l.layout?.['text-field'] ?? ''))) l.layout['text-field'] = ['coalesce', ['get', 'name:tr'], ['get', 'name']];
  return st;
}).catch(e => { streets = null; console.warn('Sokak haritası stili alınamadı:', e); return null; }));

function styleOf(kind, st) {
  if (kind === 'harita') return st || { version: 8, sources: { osm: { type: 'raster', tileSize: 256, maxzoom: 19, tiles: [OSM_MAP], attribution: '© OpenStreetMap katkıcıları' } }, layers: [{ id: 'osm', type: 'raster', source: 'osm' }] };
  const names = st ? st.layers.filter(l => l.type === 'symbol' && !/poi|shield|oneway/.test(l.id)).map(l => ({ ...l, paint: { ...l.paint, 'text-color': '#fff', 'text-halo-color': 'rgba(0,0,0,.65)', 'text-halo-width': 1.4 } })) : [];
  return {
    version: 8, ...(st ? { glyphs: st.glyphs, sprite: st.sprite } : {}), terrain: { source: 'arazi', exaggeration: 1 },
    sources: {
      ...(st ? st.sources : {}),
      uydu: { type: 'raster', tileSize: 256, maxzoom: IMAGERY.maxZoom, tiles: ['uydu://{z}/{x}/{y}'], attribution: IMAGERY.credit + ' · ' + RELIEF_CREDIT + (st ? '' : ' · ' + OSM_CREDIT) },
      arazi: { type: 'raster-dem', encoding: 'terrarium', tileSize: 256, maxzoom: 14, tiles: [RELIEF] }
    },
    layers: [{ id: 'zemin', type: 'background', paint: { 'background-color': '#26302a' } }, { id: 'uydu', type: 'raster', source: 'uydu' }, ...names]
  };
}

const isPoint = p => Array.isArray(p) ? typeof p[0] === 'number' : p?.lat != null;
const ringsOf = a => (!a.length ? [] : isPoint(a[0]) ? [a] : a.flatMap(ringsOf));        // nokta listesi, halkalar ya da çokgenler → halkalar

/** center: [enlem, boylam]. Dönen nesne: harita işlemleri ve üstüne çizilen şekiller (polygon, line, dot, group). */
export async function createSiteMap(el, center, zoom) {
  const [gl, st] = await Promise.all([loadLib(), loadStreets()]);
  let kind = 'uydu', tilt = true, flat = false; const pitch = z => (flat || !tilt || z < 15 ? 0 : TILT);
  const map = new gl.Map({
    container: el, style: styleOf(kind, st), center: [center[1], center[0]], zoom: zoom - 1, pitch: pitch(zoom), maxZoom: 20, maxPitch: 70, doubleClickZoom: false, attributionControl: false, pixelRatio: Math.min(devicePixelRatio, 2),
    locale: { 'NavigationControl.ZoomIn': 'Yaklaş', 'NavigationControl.ZoomOut': 'Uzaklaş', 'NavigationControl.ResetBearing': 'Kuzeye çevir; sürükleyince döner ve eğilir' }
  });
  map.addControl(new gl.AttributionControl({ compact: false }), 'bottom-right'); map.addControl(new gl.NavigationControl({ visualizePitch: true }), 'bottom-right');
  const bar = document.createElement('div'); bar.className = 'map-kind'; bar.innerHTML = '<button data-k="uydu">Uydu</button><button data-k="harita">Harita</button><button data-k="3b" title="Sağ tuşla (telefonda iki parmakla) sürükleyince harita döner ve eğilir">3B</button>'; el.append(bar);
  const paintBar = () => { for (const b of bar.children) { const on = b.dataset.k === '3b' ? tilt : b.dataset.k === kind; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); } };
  bar.onclick = e => {
    const k = e.target.dataset.k; if (!k) return;
    if (k === '3b') { tilt = !tilt; map.easeTo({ pitch: pitch(map.getZoom() + 1), ...(tilt ? {} : { bearing: 0 }), duration: 500 }); } else if (k !== kind) { kind = k; map.setStyle(styleOf(kind, st), { diff: false }); }
    paintBar();
  }; paintBar();

  // ── şekiller
  const svg = document.createElementNS(NS, 'svg'), tips = document.createElement('div'), layer = {}; svg.setAttribute('class', 'map-draw'); tips.className = 'map-tips';
  for (const n of ['alt', 'ev', 'tut']) svg.append(layer[n] = document.createElementNS(NS, 'g'));      // ev bahçenin, tutamaçlar evin üstünde kalır
  map.getCanvasContainer().append(svg, tips);
  const shapes = new Set();
  /** Ekran noktası; kameranın arkasında kalan nokta için null. */
  function px(p) {
    const [lat, lng] = Array.isArray(p) ? p : [p.lat, p.lng], a = map.getPitch() * Math.PI / 180, H = el.clientHeight * 1.5;
    if (a) { const c = map.getCenter(), b = map.getBearing() * Math.PI / 180, W = 512 * 2 ** map.getZoom(), [X, Y] = toMerc(lat, lng), [X0, Y0] = toMerc(c.lat, c.lng); if (H + ((X - X0) * Math.sin(b) - (Y - Y0) * Math.cos(b)) * W * Math.sin(a) < H * 0.05) return null; }
    return map.project([lng, lat]);
  }
  function place(s) {
    if (s.dot) { const q = px(s.pts); s.el.style.display = q ? '' : 'none'; if (q) { s.el.setAttribute('cx', q.x); s.el.setAttribute('cy', q.y); } return; }
    let d = '', sum = [0, 0, 0];
    for (const r of ringsOf(s.pts)) { const q = r.map(px); if (q.includes(null)) { d = ''; break; } d += 'M' + q.map(v => { sum[0] += v.x; sum[1] += v.y; sum[2]++; return v.x.toFixed(1) + ' ' + v.y.toFixed(1); }).join('L') + (s.closed ? 'Z' : ''); }
    s.el.setAttribute('d', d);
    if (s.tip) { s.tip.style.display = d ? '' : 'none'; if (d) s.tip.style.transform = `translate(${sum[0] / sum[2]}px,${sum[1] / sum[2]}px) translate(-50%,-50%)`; }
  }
  function shape(tag, pts, o, closed) {
    const e = document.createElementNS(NS, tag), dot = tag === 'circle', s = { el: e, pts, dot, closed, options: o, tip: null };
    const fill = closed || dot, set = (k, v) => v != null && e.setAttribute(k, v), color = o.color || '#3388ff';
    set('class', o.className); set('fill', fill ? o.fillColor || color : 'none'); if (fill) set('fill-opacity', o.fillOpacity ?? 0.2); set('fill-rule', o.fillRule || 'evenodd');
    if (o.stroke === false) set('stroke', 'none'); else { set('stroke', color); set('stroke-width', o.weight ?? 3); set('stroke-opacity', o.opacity ?? 1); set('stroke-dasharray', o.dashArray); set('stroke-linecap', 'round'); set('stroke-linejoin', 'round'); }
    if (dot) set('r', o.radius ?? 10); e.style.pointerEvents = o.interactive === false ? 'none' : 'auto';
    Object.assign(s, {
      addTo(grp) { grp?.add(s); layer[o.pane || 'alt'].append(e); shapes.add(s); place(s); return s; },
      remove() { e.remove(); s.tip?.remove(); shapes.delete(s); },
      move(p) { s.pts = p; place(s); return s; },
      // haritayı bu şeklin üstünden sürüklemek tıklama sayılmaz; olay haritaya geçmez
      onClick(fn) { let x = 0, y = 0; e.addEventListener('pointerdown', v => { x = v.clientX; y = v.clientY; }); e.addEventListener('click', v => { if (Math.hypot(v.clientX - x, v.clientY - y) > 5) return; v.stopPropagation(); fn(); }); return s; },
      label(text, cls) { s.tip = document.createElement('div'); s.tip.className = cls; s.tip.textContent = text; tips.append(s.tip); place(s); return s; }
    });
    return s;
  }
  map.on('render', () => shapes.forEach(place));             // arazi yüksekliği yüklendikçe de yerleri düzelir

  return {
    gl: map, bar,
    polygon: (pts, o) => shape('path', pts, o, true), line: (pts, o) => shape('path', pts, o, false), dot: (p, o) => shape('circle', p, o),
    group() { const all = new Set(); return { add: s => all.add(s), clear() { all.forEach(s => s.remove()); all.clear(); }, each: f => all.forEach(f) }; },
    zoom: () => map.getZoom() + 1, center: () => map.getCenter(),
    setView([lat, lon], z) { map.jumpTo({ center: [lon, lat], zoom: z - 1, pitch: pitch(z) }); },
    /** Noktaları kenar boşlukları (piksel: top, left, bottom, right) dışında kalan alana sığdırır. */
    fit(pts, grow, pad) {
      const b = new gl.LngLatBounds(); pts.forEach(p => b.extend([p[1], p[0]])); const w = (b.getEast() - b.getWest()) * grow, h = (b.getNorth() - b.getSouth()) * grow;
      b.extend([b.getWest() - w, b.getSouth() - h]); b.extend([b.getEast() + w, b.getNorth() + h]);
      const fitIn = (a, c, size) => { const k = Math.min(1, Math.max(0, size - 140) / (a + c)); return [a * k, c * k]; }, [top, bottom] = fitIn(pad.top, pad.bottom, el.clientHeight), [left, right] = fitIn(pad.left, pad.right, el.clientWidth);
      const cam = map.cameraForBounds(b, { padding: { top, bottom, left, right }, maxZoom: 19, bearing: map.getBearing() }); if (cam) map.jumpTo({ ...cam, pitch: pitch(cam.zoom + 1) });
    },
    /** Köşe çizerken harita tepeden ve kuzeye dönük durur. */
    setFlat(v) { if (v === flat) return; flat = v; map.easeTo({ pitch: pitch(map.getZoom() + 1), ...(v ? { bearing: 0 } : {}), duration: 400 }); },
    at(e) { const r = el.getBoundingClientRect(); return map.unproject([e.clientX - r.left, e.clientY - r.top]); },
    onClick(fn) { map.on('click', e => fn(e.lngLat)); },
    remove() { map.remove(); }
  };
}
