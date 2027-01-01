// Google Street View: arsanın önündeki yoldan arsaya bakan gerçek sokak fotoğrafı. Yalnızca düğmeye basınca Google'a konum gider.
import { frame, loadFeatures } from './geo.js';

// Google'ın "Maps Embed API" anahtarı (ücretsiz, sınırsız). Yalnızca bu siteye ve bu API'ye kısıtlanmalı: sayfada herkes görebilir.
// Boşken sokak görünümü sayfanın içinde değil, ayrı bir Google Haritalar penceresinde açılır; bunun için anahtar gerekmez.
const GOOGLE_KEY = '';

/** Arsaya en yakın araç yolundaki nokta ve oradan arsaya bakış yönü. 150 m içinde yol yoksa arsanın kendisi, yönsüz. */
export async function streetSpot(lat, lon) {
  const f = frame({ lat, lon, rot: 0 }); let best = null;                       // arsa (0, 0); x doğu, z güney
  try {
    for (const { layer, type, p, geom } of await loadFeatures({ lat, lon, rot: 0 }, 14, 150)) {
      if (layer !== 'transportation' || type !== 2 || !/^(primary|secondary|tertiary|trunk|minor)$/.test(p.class) || p.brunnel === 'tunnel') continue;
      for (const g of geom) for (let i = 1; i < g.length; i++) {
        const [ax, az] = f.local(...g[i - 1]), [bx, bz] = f.local(...g[i]), dx = bx - ax, dz = bz - az, t = Math.min(1, Math.max(0, -(ax * dx + az * dz) / (dx * dx + dz * dz || 1))), x = ax + dx * t, z = az + dz * t, d = Math.hypot(x, z);
        if (d < 150 && (!best || d < best.d)) best = { x, z, d };
      }
    }
  } catch (e) { console.warn('Yol bilgisi alınamadı:', e); }
  if (!best) return { lat, lon, heading: null };
  const [la, lo] = f.latLon(best.x, best.z); return { lat: la, lon: lo, heading: best.d < 1 ? null : Math.round((Math.atan2(-best.x, best.z) * 180 / Math.PI + 360) % 360) };
}

const query = ({ lat, lon, heading }, at, more) => new URLSearchParams({ ...more, [at]: `${lat.toFixed(6)},${lon.toFixed(6)}`, ...(heading == null ? {} : { heading }) });
export const pageUrl = s => 'https://www.google.com/maps/@?' + query(s, 'viewpoint', { api: 1, map_action: 'pano' });
export const embedUrl = (s, key = GOOGLE_KEY) => 'https://www.google.com/maps/embed/v1/streetview?' + query(s, 'location', { key, language: 'tr' });

/** Sokak görünümünü açar: anahtar varsa host içinde, yoksa ayrı pencerede. Tıklama anında çağrılmalı (yoksa tarayıcı pencereyi engeller). */
export async function openStreetView(host, lat, lon) {
  host.querySelector('.sv')?.remove();
  const win = GOOGLE_KEY ? null : window.open('', 'sokak', matchMedia('(pointer:coarse)').matches ? '' : 'popup,width=900,height=640');
  const box = document.createElement('div'); box.className = 'sv';
  box.innerHTML = '<div class="sv-top"><b>Sokak görünümü</b><a target="_blank" rel="noopener">Google Haritalar\'da aç</a><button aria-label="Sokak görünümünü kapat">✕</button></div><p>Sokak aranıyor…</p>';
  box.querySelector('button').onclick = () => box.remove(); host.append(box);
  const s = await streetSpot(lat, lon), url = pageUrl(s); box.querySelector('a').href = url;
  const p = box.querySelector('p');
  if (win) { win.opener = null; win.location.replace(url); p.textContent = 'Sokak ayrı pencerede açıldı. Pencere siyah kalırsa Google bu sokağı çekmemiştir.'; return; }
  if (!box.isConnected) return;
  if (!GOOGLE_KEY) { p.textContent = 'Tarayıcı yeni pencereyi engelledi. Yukarıdaki bağlantıya dokunun.'; return; }
  const i = document.createElement('iframe'); i.title = 'Google sokak görünümü'; i.referrerPolicy = 'strict-origin-when-cross-origin'; i.allowFullscreen = true; i.src = embedUrl(s); p.replaceWith(i);
}
