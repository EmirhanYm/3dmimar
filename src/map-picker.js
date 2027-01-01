// Harita ekranı: arsa bulunur, parsel sınırı girilir, evin gerçek ölçüsündeki izi üstüne sürüklenip döndürülür.
import { IMAGERY, OSM_CREDIT, OSM_MAP, frame, findPlace, toMerc, loadFeatures, drawImageryTile } from './geo.js';
import { parseCoords, orient, toLocal, clearances, signedArea, inPoly, isSimple, segDist, strip, edgeTypes, violations, defaultSetback, fitHouse, layoutYard, yardOf, EDGE, YARD, YARD_CHOICES } from './parcel.js';
import { maskRegions, simplifyLoop } from './export-geom.js';
import { RES } from './analyze.js';
import { EXTERIOR } from './house3d.js';

/** Katın kapalı bölümü (teras ve balkonsuz). Terasın kenarında kalan ince korkuluk çizgileri aşındırıp geri büyüterek silinir. */
function closedPart(f) {
  const { W, H } = f, ext = f.rooms.map(r => EXTERIOR.test(r.name)), r = Math.ceil(0.18 / RES); let m = Uint8Array.from(f.outside, (v, i) => (v || (f.roomId[i] >= 0 && ext[f.roomId[i]]) ? 0 : 1));
  const pass = (src, dx, dy, all) => { const out = new Uint8Array(W * H), n = dx ? W : H, lines = dx ? H : W; for (let l = 0; l < lines; l++) { const at = i => (dx ? l * W + i : i * W + l); let c = 0; for (let i = -r; i < n; i++) { if (i + r < n) c += src[at(i + r)]; if (i - r - 1 >= 0) c -= src[at(i - r - 1)]; if (i >= 0) out[at(i)] = all ? c === 2 * r + 1 : c > 0; } } return out; };
  m = pass(pass(m, 1, 0, true), 0, 1, true); return pass(pass(m, 1, 0, false), 0, 1, false);
}
/** Zemin katın dış çizgisi ve girişi, evin ortasına göre metre cinsinden. core: kapalı bölümün çizgisi, areas: katların kapalı alanı (m²). */
export function planShape({ floors }) {
  const bb = floors.reduce((b, { footprintBB: f }) => ({ x0: Math.min(b.x0, f.x0), z0: Math.min(b.z0, f.z0), x1: Math.max(b.x1, f.x1), z1: Math.max(b.z1, f.z1) }), { x0: Infinity, z0: Infinity, x1: -Infinity, z1: -Infinity });
  const cx = (bb.x0 + bb.x1) / 2, cz = (bb.z0 + bb.z1) / 2, f = floors[0], X = f.ox + f.shift[0] - cx, Z = f.oz + f.shift[1] - cz;
  const loops = maskRegions(f.W, f.H, Uint8Array.from(f.outside, v => (v ? 0 : 1))).map(r => simplifyLoop(r.outer.map(([x, z]) => [X + x * RES, Z + z * RES]), 0.08));
  const out = (x, z) => { const i = Math.floor((x - X) / RES), j = Math.floor((z - Z) / RES); return i < 0 || j < 0 || i >= f.W || j >= f.H || !!f.outside[j * f.W + i]; };
  let door = null;
  for (const o of f.openings) if (o.kind === 'door') {
    const ax = o.axis === 'x', d = 0.45 + (ax ? o.z1 - o.z0 : o.x1 - o.x0) / 2, x = o.cx + f.shift[0] - cx, z = o.cz + f.shift[1] - cz;
    const side = [-1, 1].filter(s => out(x + (ax ? 0 : s * d), z + (ax ? s * d : 0)));
    if (side.length === 1) door = { x, z, nx: ax ? 0 : side[0], nz: ax ? side[0] : 0 };
  }
  const parts = floors.map(closedPart), core = maskRegions(f.W, f.H, parts[0]).map(r => simplifyLoop(r.outer.map(([x, z]) => [X + x * RES, Z + z * RES]), 0.08));
  return { loops, core: core.length ? core : loops, areas: parts.map(m => m.reduce((s, v) => s + v, 0) * RES * RES), door, w: bb.x1 - bb.x0, d: bb.z1 - bb.z0 };
}

const css = href => new Promise(ok => { if (document.querySelector(`link[href="${href}"]`)) return ok(); const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = href; l.onload = l.onerror = ok; document.head.append(l); });

/** site: önceki seçim ya da null. Sonuç onDone(site | null) ile döner; undefined: vazgeçildi. */
export async function openMap(host, shape, site, onDone) {
  const [L] = await Promise.all([import('https://cdn.jsdelivr.net/npm/leaflet@1.9.4/dist/leaflet-src.esm.js'), css('https://cdn.jsdelivr.net/npm/leaflet@1.9.4/dist/leaflet.css')]);
  const s = { lat: null, lon: null, rot: 0, garden: 5, parcel: null, ...structuredClone(site || {}) }; s.yard = { ...YARD, ...s.yard };
  const floors = shape.areas.length; let mode = '', pen = [], open = null, note = '', choice = null;      // mode: 'ciz' (köşe köşe), 'kose' (köşeleri düzelt)
  host.innerHTML = `
    <div class="map-bar">
      <form id="m-form"><input id="m-q" type="search" placeholder="Adres, mahalle ya da koordinat (40.98, 29.02)" aria-label="Adres ya da koordinat"><button class="primary">Ara</button></form>
      <label>Yön <input id="m-rot" type="range" min="0" max="359" step="1"><input id="m-deg" type="number" min="0" max="359" aria-label="Yön, derece">°</label>
      <label>Bahçe payı <input id="m-gar" type="range" min="0" max="15" step="1"><span id="m-gval"></span></label>
      <span class="grow"></span>
      <button id="m-del">Konumu kaldır</button><button id="m-no">Vazgeç</button><button class="primary" id="m-ok">Buraya yerleştir</button>
      <div id="m-list"></div>
    </div>
    <details class="map-panel" id="m-panel" ${innerWidth > 760 ? 'open' : ''}><summary>Parsel ve bahçe</summary><div id="m-body"></div><input type="file" id="m-file" accept=".dwg" hidden></details>
    <div id="m-map"></div>
    <div id="m-tip"></div>`;
  const $ = id => host.querySelector('#' + id), bar = host.querySelector('.map-bar');
  new ResizeObserver(() => { const p = $('m-panel'); if (p) p.style.setProperty('--ust', bar.offsetTop + bar.offsetHeight + 12 + 'px'); }).observe(bar);      // üst çubuk iki satıra kırılınca panel altında kalır
  const map = L.map($('m-map'), { zoomControl: false, maxZoom: 21, doubleClickZoom: false, zoomAnimation: false }).setView(s.lat != null ? [s.lat, s.lon] : [39, 35.2], s.lat != null ? 19 : 6);
  L.control.zoom({ position: 'bottomright' }).addTo(map);
  const Uydu = L.GridLayer.extend({ createTile({ z, x, y }, done) { const c = document.createElement('canvas'); c.width = c.height = 256; drawImageryTile(c, z, x, y).then(() => done(null, c), e => done(e, c)); return c; } });
  const base = {
    Harita: L.tileLayer(OSM_MAP, { maxZoom: 21, maxNativeZoom: 19, attribution: '<a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">© OpenStreetMap katkıcıları</a>' }).addTo(map),
    Uydu: new Uydu({ maxZoom: 21, maxNativeZoom: IMAGERY.maxZoom, attribution: IMAGERY.credit + ' · ' + OSM_CREDIT })
  };
  L.control.layers(base, null, { collapsed: false, position: 'bottomleft' }).addTo(map);
  map.attributionControl.setPrefix('');
  for (const [n, z] of [['ev', 450], ['tut', 460]]) map.createPane(n).style.zIndex = z;        // ev bahçenin, tutamaçlar evin üstünde kalır

  let layers = null;
  const at = (x, z) => frame(s).latLon(x, z);
  const hw = shape.w / 2, hd = shape.d / 2, ahead = () => hd + (s.parcel ? 6 : Math.max(8, s.garden + 4));
  const corners = m => [[-hw - m, -hd - m], [hw + m, -hd - m], [hw + m, hd + m], [-hw - m, hd + m]].map(p => at(...p));
  function draw() {
    $('m-rot').value = $('m-deg').value = Math.round(s.rot) % 360; $('m-gar').value = s.garden; $('m-gval').textContent = s.garden ? s.garden + ' m' : 'yok';
    $('m-ok').disabled = s.lat == null; $('m-del').style.display = site ? '' : 'none';
    $('m-gar').parentElement.style.display = s.parcel ? 'none' : ''; $('m-map').classList.toggle('drawing', mode === 'ciz');
    $('m-tip').textContent = mode === 'ciz' ? (pen.length < 3 ? 'Parselin köşelerine sırayla tıklayın.' : 'Bitirmek için ilk köşeye tıklayın ya da Bitir düğmesine basın.') : mode === 'kose' ? 'Köşeleri sürükleyin. Soluk noktayı sürüklemek köşe ekler, köşeye çift tıklamak siler.' : choice ? 'Dosyada birden çok parsel var: sizinkine tıklayın.' : s.parcel ? 'Evi ya da sarı tutamacı sürükleyin. Yola bakan kenara tıklayın: turuncu olur. Kırmızı taralı alan çekme mesafesidir.' : s.lat == null ? 'Arsayı bulun ve üstüne tıklayın: evin izi gerçek ölçüsünde oraya gelir.' : 'Evi sürükleyerek taşıyın, sarı tutamaçla döndürün. Kırmızı ok girişi, kesikli çizgi bahçeyi gösterir.';
    paintParcel(); if (s.lat == null) return;
    if (!layers) {
      layers = {
        garden: L.polygon([], { color: '#2e7d32', weight: 2, dashArray: '6 6', pane: 'ev', fillColor: '#6fae4a', fillOpacity: 0.25, interactive: false }).addTo(map),
        arm: L.polyline([], { color: '#e0a800', weight: 3, pane: 'ev', interactive: false }).addTo(map),
        house: L.polygon([], { color: '#1f6feb', weight: 2, fillColor: '#fff', fillOpacity: 0.72, pane: 'ev', className: 'm-drag' }).addTo(map),
        door: L.polyline([], { color: '#e5372b', weight: 5, pane: 'ev', interactive: false }).addTo(map),
        knob: L.circleMarker([0, 0], { radius: 10, color: '#7a5b00', weight: 2, fillColor: '#ffd54a', fillOpacity: 1, pane: 'ev', className: 'm-drag' }).addTo(map)
      };
      drag(layers.house, p => { const q = frame(s).local(...merc(p)); s.from ??= q; const [la, lo] = at(q[0] - s.from[0], q[1] - s.from[1]); s.lat = la; s.lon = lo; });
      drag(layers.knob, p => { const f = frame({ ...s, rot: 0 }), [x, z] = f.local(...merc(p)); s.rot = (Math.atan2(x, -z) * 180 / Math.PI + 360) % 360; });
    }
    layers.garden.setLatLngs(s.garden && !s.parcel ? corners(s.garden) : []);
    layers.house.setLatLngs(shape.loops.map(l => [l.map(p => at(...p))]));
    layers.arm.setLatLngs([at(0, -hd), at(0, -ahead())]); layers.knob.setLatLng(at(0, -ahead()));
    if (shape.door) { const { x, z, nx, nz } = shape.door, P = (a, b) => at(x + nx * a - nz * b, z + nz * a + nx * b); layers.door.setLatLngs([[P(0.4, 0), P(4, 0)], [P(1.8, 1.3), P(0.4, 0), P(1.8, -1.3)]]); }
  }
  const merc = ({ lat, lng }) => toMerc(lat, lng);

  // ── parsel
  const own = L.layerGroup().addTo(map), yardL = L.layerGroup().addTo(map), home = () => frame(s.lat != null ? s : { lat: s.parcel.pts[0][0], lon: s.parcel.pts[0][1], rot: 0 });
  const geoOf = f => ps => ps.map(p => f.latLon(...p)), GROUND = { cim: '#7fae55', parke: '#b9b3a8', cakil: '#d2c7ae', toprak: '#a07c55' };
  const m2 = v => v.toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); let frozen = false;
  function paintParcel() {
    own.clearLayers(); if (frozen) return light(); yardL.clearLayers();
    if (mode === 'ciz') {
      if (pen.length) L.polyline(pen, { color: '#2e7d32', weight: 3, interactive: false }).addTo(own);
      pen.forEach((p, i) => { const m = L.circleMarker(p, { radius: i ? 5 : 9, color: '#1b5e20', weight: 2, fillColor: i ? '#fff' : '#ffd54a', fillOpacity: 1, interactive: !i }).addTo(own); if (!i) m.on('click', e => { L.DomEvent.stop(e); finish(); }); });
      return panel();
    }
    if (choice) { choice.forEach(c => L.polygon(c.pts, { color: '#2e7d32', weight: 2, fillOpacity: 0.12 }).on('click', e => { L.DomEvent.stop(e); choice = null; setParcel(c.pts, 'koordinat', c.k); }).addTo(own)); return panel(); }
    light(); panel();
  }
  function light() {                                         // parsel, çekme mesafesi ve bahçe
    if (!s.parcel && s.lat == null) return;
    const f = home(), geo = geoOf(f), y = yardOf(s, shape, f); if (!y) return;
    const setback = s.parcel?.setback || defaultSetback(floors), plan = s.lat != null && layoutYard(y.poly, y.front, s.yard, setback, shape), target = frozen ? own : yardL, flat = (r, c, o = 0.75) => r.length && L.polygon(r.map(q => [geo(q)]), { stroke: false, fillColor: c, fillOpacity: o, fillRule: 'nonzero', interactive: false }).addTo(target);
    if (s.parcel) flat([y.poly], GROUND[s.yard.zemin], 0.45);
    if (plan) { flat(plan.on, GROUND[s.yard.on], 0.6); flat(plan.sert, '#b9b3a8'); flat(plan.oto, '#6d7075'); plan.trees.forEach(t => L.circleMarker(f.latLon(...t), { radius: 6, stroke: false, fillColor: '#2f6b2a', fillOpacity: 0.8, interactive: false }).addTo(target)); }
    if (s.parcel) {
      const types = edgeTypes(y.poly, y.front), bad = s.lat != null ? violations(y.poly, types, setback, shape.core) : [], over = s.lat != null ? -Math.min(0, ...clearances(y.poly, shape.loops)) : 0;
      const bands = y.poly.map((_, i) => strip(y.poly, i, setback[types[i]])).filter(r => r.length); if (bands.length) L.polygon(bands.map(r => [geo(r)]), { stroke: false, fillColor: '#d93025', fillOpacity: 0.16, fillRule: 'nonzero', interactive: false }).addTo(target);
      y.poly.forEach((p, i) => {
        const q = y.poly[(i + 1) % y.poly.length], road = types[i] === 'on', len = Math.hypot(p[0] - q[0], p[1] - q[1]) * (s.parcel.k || 1), g = [f.latLon(...p), f.latLon(...q)];
        const e = L.polyline(g, { color: bad.some(b => b.i === i) ? '#d93025' : road ? '#f08c00' : '#2e7d32', weight: road ? 6 : 4, interactive: false }).addTo(target);
        if (len > 1.5) e.bindTooltip(`${m2(len)} m${road ? ' · yol' : ''}`, { permanent: true, direction: 'center', className: 'm-len' });
        if (!frozen && mode !== 'kose') L.polyline(g, { color: '#000', opacity: 0, weight: 18 }).on('click', ev => { L.DomEvent.stop(ev); const F = s.parcel.front; s.parcel.front = F.includes(i) ? F.filter(v => v !== i) : [...F, i]; s.parcel.asked = true; draw(); }).addTo(target);
      });
      status = { bad, over, area: Math.abs(signedArea(y.poly)) * (s.parcel.k || 1) ** 2, plan };
    } else status = { plan };
    if (s.parcel && mode === 'kose' && !frozen) corner();
    if (s.parcel && s.parcel.src === 'yerel' && !frozen && !mode) turner(f, y.poly);
  }
  let status = {};
  function grip(ll, o, move, end) {
    const m = L.circleMarker(ll, { radius: 8, color: '#1b5e20', weight: 2, fillColor: '#fff', fillOpacity: 1, pane: 'tut', className: 'm-drag', ...o }).addTo(yardL), el = m.getElement(); let id = null;
    for (const t of ['mousedown', 'touchstart', 'click']) el.addEventListener(t, e => e.stopPropagation());
    el.addEventListener('pointerdown', e => { e.stopPropagation(); id = e.pointerId; el.setPointerCapture(id); });
    el.addEventListener('pointermove', e => { if (e.pointerId !== id) return; const p = map.mouseEventToLatLng(e); m.setLatLng(p); move([p.lat, p.lng]); yardL.eachLayer(l => { if (l !== m && l.getElement?.() && !l.options.className) l.getElement().style.opacity = 0; }); yardL.eachLayer(l => l.closeTooltip?.()); frozen = true; draw(); });
    for (const t of ['pointerup', 'pointercancel']) el.addEventListener(t, () => { if (id == null) return; id = null; if (frozen) { frozen = false; end?.(); draw(); } });
    return m;
  }
  function corner() {
    const P = s.parcel.pts, put = q => { if (!isSimple(q)) return; s.parcel.pts = q; s.parcel.k = 1; };
    P.forEach((p, i) => grip(p, {}, q => put(P.map((v, k) => (k === i ? q : v)))).getElement().addEventListener('dblclick', e => { e.stopPropagation(); if (P.length < 4) return; const q = P.filter((_, k) => k !== i); if (!isSimple(q)) return; s.parcel.pts = q; s.parcel.k = 1; s.parcel.front = [...new Set(s.parcel.front.map(v => (v >= i && v > 0 ? v - 1 : v)))]; draw(); }));
    P.forEach((p, i) => { const q = P[(i + 1) % P.length]; grip([(p[0] + q[0]) / 2, (p[1] + q[1]) / 2], { radius: 5, opacity: 0.6, fillOpacity: 0.6 }, v => { put([...P.slice(0, i + 1), v, ...P.slice(i + 1)]); if (s.parcel.pts.length > P.length) s.parcel.front = front0.flatMap(k => (k === i ? [i, i + 1] : k > i ? [k + 1] : [k])); }); });
    const front0 = s.parcel.front;
  }
  // koordinatsız DWG'den gelen parsel yerinde değildir: ortasından taşınır, kenarındaki tutamaçla döner
  function turner() {
    const P = s.parcel.pts, c = [0, 1].map(k => P.reduce((a, p) => a + p[k], 0) / P.length), f = frame({ lat: c[0], lon: c[1], rot: 0 }), loc = toLocal(P, f), R = Math.max(...loc.map(p => Math.hypot(...p))) + 5, HL = s.lat != null ? f.local(...toMerc(s.lat, s.lon)) : null, r0 = s.rot;
    grip(f.latLon(0, -R), { fillColor: '#8bc34a', radius: 10 }, q => { const [x, z] = f.local(...toMerc(...q)), a = Math.atan2(x, -z), C = Math.cos(a), S = Math.sin(a), t = p => f.latLon(p[0] * C - p[1] * S, p[0] * S + p[1] * C); s.parcel.pts = loc.map(t); if (HL) { [s.lat, s.lon] = t(HL); s.rot = ((r0 + a * 180 / Math.PI) % 360 + 360) % 360; } });
    grip(f.latLon(0, R), { fillColor: '#2e7d32', radius: 10 }, q => { const d = [q[0] - f.latLon(0, R)[0], q[1] - f.latLon(0, R)[1]]; s.parcel.pts = P.map(p => [p[0] + d[0], p[1] + d[1]]); if (H0) { s.lat = H0[0] + d[0]; s.lon = H0[1] + d[1]; } });
    const H0 = s.lat != null ? [s.lat, s.lon] : null;
  }
  /** Yola bakan kenarları OpenStreetMap yollarından bulur; yol yoksa girişin baktığı kenar. */
  async function findFront(p) {
    const f = frame({ lat: p.pts[0][0], lon: p.pts[0][1], rot: 0 }), poly = toLocal(p.pts, f), n = poly.length; let front = [];
    try {
      const R = (await loadFeatures({ lat: p.pts[0][0], lon: p.pts[0][1], rot: 0 }, 14, 80)).filter(q => q.layer === 'transportation' && q.type === 2 && !/path|rail|transit|ferry/.test(q.p.class)).flatMap(q => q.geom.flatMap(g => g.slice(1).map((b, i) => [f.local(...g[i]), f.local(...b)])));
      const E = poly.map((a, i) => { const b = poly[(i + 1) % n], L0 = Math.hypot(b[0] - a[0], b[1] - a[1]), u = [(b[0] - a[0]) / L0, (b[1] - a[1]) / L0], m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; let d = Infinity; for (const [c, e] of R) { const l = Math.hypot(e[0] - c[0], e[1] - c[1]) || 1; if (Math.abs((e[0] - c[0]) * u[0] + (e[1] - c[1]) * u[1]) / l < 0.8) continue; const mid = [m[0] + u[1] * 3, m[1] - u[0] * 3]; if (segDist(mid, c, e) < segDist(m, c, e)) d = Math.min(d, segDist(m, c, e)); } return { i, d, L0 }; });
      const min = Math.min(...E.map(e => e.d)); if (min < 40) front = E.filter(e => e.d < Math.max(12, min + 3) && e.L0 > 2).map(e => e.i);
    } catch (e) { console.warn('Yol bilgisi alınamadı:', e); }
    if (!front.length) { const a = (s.rot + (shape.door ? Math.atan2(shape.door.nx, -shape.door.nz) * 180 / Math.PI : 180)) * Math.PI / 180, D = [Math.sin(a), -Math.cos(a)]; front = [poly.map((q, i) => { const b = poly[(i + 1) % n], l = Math.hypot(b[0] - q[0], b[1] - q[1]); return [((b[1] - q[1]) * D[0] - (b[0] - q[0]) * D[1]) / l, i]; }).sort((x, y) => y[0] - x[0])[0][1]]; }
    return front;
  }
  const fitNow = () => { Object.assign(s, fitHouse(s.parcel.pts, s.parcel.front, s.parcel.setback, shape)); draw(); };
  /** Noktaları panelin ve çubukların örtmediği boşluğa sığdırır. */
  function see(pts, pad) { const r = $('m-panel').getBoundingClientRect(), wide = innerWidth > 760; map.fitBounds(L.latLngBounds(pts).pad(pad), { maxZoom: 20, paddingTopLeft: wide ? [r.right, r.top] : [8, r.bottom], paddingBottomRight: [8, 100] }); }
  async function setParcel(pts, src, k = 1, info = '') {
    if (!s.parcel) s.yard.oto ||= 1;
    const p = s.parcel = { pts: orient(pts), front: [], setback: s.parcel?.setback || defaultSetback(floors), src, k }; open = null; mode = '';
    note = 'Yola bakan kenar aranıyor…'; draw(); see(p.pts, 0.25);
    const front = await findFront(p); if (s.parcel !== p || !host.contains($('m-map'))) return;
    if (!p.asked) p.front = front; note = info;
    if (s.lat == null || !inPoly(frame(s).local(...toMerc(s.lat, s.lon)), toLocal(p.pts, frame(s))) || src !== 'elle') fitNow(); else draw();
  }
  function finish() { if (pen.length < 3) return; const p = pen; if (!isSimple(p)) { note = 'Kenarlar birbirini kesiyor. Son köşeyi geri alın.'; return draw(); } pen = []; note = ''; setParcel(p, 'elle'); }

  function panel() {
    const b = $('m-body'), P = s.parcel, act = document.activeElement?.dataset?.k, sel = (k, [n, o]) => `<label>${n}<select data-y="${k}">${Object.entries(o).map(([v, t]) => `<option value="${v}" ${s.yard[k] === v ? 'selected' : ''}>${t}</option>`).join('')}</select></label>`;
    const src = open === 'kod' ? `<p>Aplikasyon krokisindeki köşeleri yapıştırın: her satırda <b>Y (sağa)</b> ve <b>X (yukarı)</b>.</p><textarea id="m-kod" rows="6" placeholder="1  453521.40  4543210.12&#10;2  453541.35  4543212.80&#10;…"></textarea>
        <label>Dilim (DOM)<select id="m-dom"><option value="">Otomatik</option>${[27, 30, 33, 36, 39, 42, 45].map(v => `<option>${v}</option>`).join('')}</select></label><div class="row"><button data-a="kapat">Vazgeç</button><button class="primary" data-a="uygula">Uygula</button></div>`
      : mode === 'ciz' ? `<div class="row"><button data-a="geri" ${pen.length ? '' : 'disabled'}>Geri al</button><button data-a="kapat">Vazgeç</button><button class="primary" data-a="bitir" ${pen.length > 2 ? '' : 'disabled'}>Bitir</button></div>`
      : choice ? `<div class="row"><button data-a="kapat">Vazgeç</button></div>`
      : `<div class="row"><button data-a="kod">Koordinat yapıştır</button><button data-a="dwg">DWG'den al</button><button data-a="ciz">Haritada çiz</button></div>`;
    const A = status.area;
    const info = P && !mode && !open && !choice ? `<table><tr><td>Parsel alanı</td><td>${m2(A)} m²</td></tr><tr><td>Taban alanı</td><td>${m2(shape.areas[0])} m²</td></tr><tr><td>TAKS</td><td>${m2(shape.areas[0] / A)}</td></tr><tr><td>KAKS (yaklaşık)</td><td>${m2(shape.areas.reduce((x, y) => x + y, 0) / A)}</td></tr></table>
        <div class="set">${Object.entries(EDGE).map(([k, n]) => `<label>${n.split(' ')[0]}<input type="number" min="0" max="50" step="0.5" value="${P.setback[k]}" data-k="${k}" aria-label="${n} mesafesi, metre">m</label>`).join('')}</div>
        ${s.lat == null ? '' : !P.front.length ? '<p class="warn">Yola bakan kenara haritada tıklayın.</p>' : status.bad.length ? status.bad.map(v => `<p class="warn">${v.d < 0 ? `Ev ${EDGE[v.t].toLocaleLowerCase('tr')} tarafında parselin ${m2(-v.d)} m dışında` : `${EDGE[v.t]} ${m2(v.d)} m, en az ${m2(v.need)} m olmalı`}</p>`).join('') : status.over > 0.05 ? `<p class="warn">Teras ya da balkon parselin ${m2(status.over)} m dışına taşıyor</p>` : '<p class="good">Çekme mesafeleri uygun</p>'}
        <div class="row"><button data-a="otur">Evi parsele oturt</button><button data-a="kose">Köşeleri düzelt</button><button data-a="sil">Parseli sil</button></div>
        <p class="small">Ön kontroldür, ruhsat hesabı değildir. İmar durumundaki mesafeleri girin. Teras, balkon ve ortak alan indirimleri hesaba katılmadı.</p>` : mode === 'kose' ? '<div class="row"><button class="primary" data-a="tamam">Köşeler tamam</button></div>' : '';
    const yard = s.lat != null && !mode && !open && !choice && (P || s.garden) ? `<h4>Bahçe</h4><div class="grid">${Object.entries(YARD_CHOICES).map(([k, v]) => sel(k, v)).join('')}
        <label>Ev çevresi<select data-y="cevre">${[0, 0.6, 1, 1.5, 2].map(v => `<option value="${v}" ${+s.yard.cevre === v ? 'selected' : ''}>${v ? 'Sert zemin ' + String(v).replace('.', ',') + ' m' : 'Yok'}</option>`).join('')}</select></label>
        <label>Otopark<select data-y="oto">${[0, 1, 2, 3, 4].map(v => `<option value="${v}" ${+s.yard.oto === v ? 'selected' : ''}>${v ? v + ' araç' : 'Yok'}</option>`).join('')}</select></label></div>
        <label class="tick"><input type="checkbox" data-y="yol" ${s.yard.yol ? 'checked' : ''}> Girişten yola yürüme yolu</label>
        ${status.plan && status.plan.cars < s.yard.oto ? `<p class="warn">${status.plan.cars ? 'Yalnızca ' + status.plan.cars + ' araç sığdı' : 'Otopark sığmadı'}</p>` : ''}${status.plan && s.yard.yol && !status.plan.route ? '<p class="warn">Yürüme yolu için yer bulunamadı</p>' : ''}` : '';
    b.innerHTML = (P && !mode && !open && !choice ? '' : mode === 'kose' ? '' : src) + (note ? `<p class="${/…$/.test(note) ? 'small' : 'warn'}">${note.replace(/</g, '&lt;')}</p>` : '') + info + yard;
    if (act) b.querySelector(`[data-k="${act}"]`)?.focus();
  }
  $('m-body').onclick = e => {
    const a = e.target.dataset.a; if (!a) return; note = '';
    if (a === 'kod') { open = 'kod'; draw(); return $('m-kod').focus(); }
    if (a === 'dwg') return $('m-file').click();
    if (a === 'ciz') { if (map.getZoom() < 17) { note = 'Önce arsaya yaklaşın: adres arayın ya da haritayı büyütün.'; return draw(); } mode = 'ciz'; pen = []; }
    if (a === 'geri') pen.pop();
    if (a === 'bitir') return finish();
    if (a === 'kapat') { mode = ''; open = null; choice = null; pen = []; }
    if (a === 'uygula') {
      const text = $('m-kod').value, dom = +$('m-dom').value || null, near = map.getZoom() > 8 ? map.getCenter().lng : null;
      try { const r = parseCoords(text, { dom, near }); setParcel(r.pts, 'koordinat', r.k, r.tm && !dom ? `Dilim ${r.dom} alındı. Yer yanlışsa parseli silip dilimi seçin.` : ''); return; }
      catch (err) { $('m-body').querySelector('.warn')?.remove(); return $('m-kod').insertAdjacentHTML('afterend', `<p class="warn">${err.message}</p>`); }
    }
    if (a === 'otur') return fitNow();
    if (a === 'kose') mode = 'kose';
    if (a === 'tamam') mode = '';
    if (a === 'sil') { s.parcel = null; status = {}; }
    draw();
  };
  $('m-body').onchange = e => {
    const { y, k } = e.target.dataset;
    if (k) s.parcel.setback[k] = Math.max(0, parseFloat(e.target.value) || 0);
    else if (y) s.yard[y] = y === 'yol' ? e.target.checked : y === 'oto' || y === 'cevre' ? +e.target.value : e.target.value;
    else return; draw();
  };
  $('m-file').onchange = async e => {
    const file = e.target.files[0]; e.target.value = ''; if (!file) return; note = 'DWG okunuyor…'; draw();
    try {
      const { readDwg } = await import('./dwg-reader.js'), r = await readDwg(await file.arrayBuffer(), 'parsel'); if (!host.contains($('m-map'))) return; note = '';
      if (r.geo) {
        const near = map.getZoom() > 8 ? map.getCenter().lng : null, all = r.list.map(l => { const q = parseCoords(l.pts.map(p => p.join(' ')).join('\n'), { near }); return { pts: q.pts, k: q.k }; });
        if (all.length === 1) return setParcel(all[0].pts, 'koordinat', all[0].k);
        choice = all; draw(); return see(all.flatMap(q => q.pts), 0.1);
      }
      if (map.getZoom() < 15) throw new Error('Bu çizim ülke koordinatında değil. Önce haritada arsaya yaklaşın, sonra dosyayı yeniden seçin.');
      const c = map.getCenter(), f = frame({ lat: c.lat, lon: c.lng, rot: 0 }), best = r.list.at(-1), m = [0, 1].map(i => (Math.min(...best.pts.map(p => p[i])) + Math.max(...best.pts.map(p => p[i]))) / 2);
      await setParcel(best.pts.map(p => f.latLon(p[0] - m[0], -(p[1] - m[1]))), 'yerel', 1, 'Çizimde ülke koordinatı yok: koyu yeşil tutamaçla yerine taşıyın, açık yeşille döndürün.' + (r.list.length > 1 ? ` Dosyadaki ${r.list.length} kapalı alandan en büyüğü alındı.` : ''));
    } catch (err) { note = err.message; draw(); }
  };
  function drag(layer, move) {
    const el = layer.getElement(); let id = null;
    for (const t of ['mousedown', 'touchstart', 'pointerdown', 'click', 'dblclick']) el.addEventListener(t, e => e.stopPropagation());        // harita kaymasın, "tıklanan yere taşı" çalışmasın
    el.addEventListener('pointerdown', e => { id = e.pointerId; el.setPointerCapture(id); s.from = null; if (layer === layers.house) move(map.mouseEventToLatLng(e)); });
    el.addEventListener('pointermove', e => { if (e.pointerId === id) { move(map.mouseEventToLatLng(e)); draw(); } });
    for (const t of ['pointerup', 'pointercancel']) el.addEventListener(t, () => { id = null; s.from = null; });
  }
  map.on('click', e => {
    if (mode === 'ciz') { pen.push([e.latlng.lat, e.latlng.lng]); return draw(); } if (mode || choice || s.parcel) return;
    s.lat = e.latlng.lat; s.lon = e.latlng.lng; if (map.getZoom() < 18) map.setView(e.latlng, 19); draw(); });

  $('m-rot').oninput = e => { s.rot = +e.target.value; draw(); };
  $('m-deg').onchange = e => { s.rot = ((+e.target.value || 0) % 360 + 360) % 360; draw(); };
  $('m-gar').oninput = e => { s.garden = +e.target.value; draw(); };
  let asked = 0;
  $('m-form').onsubmit = async e => {
    e.preventDefault(); const no = ++asked; const list = $('m-list'); list.textContent = 'Aranıyor…';
    try {
      const found = await findPlace($('m-q').value); if (no !== asked) return;       // bu arada başka bir yer arandı
      list.textContent = found.length ? '' : 'Bulunamadı. Mahalle ve ilçe adıyla deneyin ya da haritayı kaydırarak arsaya gelin.';
      const go = p => { list.textContent = ''; map.setView([p.lat, p.lon], p.zoom); };
      if (found.length === 1) return go(found[0]);
      for (const p of found) { const b = document.createElement('button'); b.type = 'button'; b.textContent = p.name; b.onclick = () => go(p); list.append(b); }
    } catch (err) { if (no === asked) list.textContent = 'Arama yapılamadı: ' + err.message; }
  };
  const close = v => { asked = -1; map.remove(); host.innerHTML = ''; onDone(v); };
  $('m-no').onclick = () => close(undefined); $('m-del').onclick = () => close(null);
  $('m-ok').onclick = () => close({ lat: s.lat, lon: s.lon, rot: s.rot, garden: s.garden, parcel: s.parcel, yard: s.yard });
  draw();
  return map;
}
