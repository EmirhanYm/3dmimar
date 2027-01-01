// Sokak görünümü: arsanın önündeki yoldan arsaya bakan gerçek fotoğraf. Pencere Yandex'i gösterir, yanında Google Haritalar bağlantısı durur:
// ikisinin çektiği sokaklar farklıdır. Konum bu servislere yalnızca düğmeye basınca gider.
import { frame, loadFeatures } from './geo.js';

// Yandex'in gömülü penceresi anahtar istemez; ücretsiz şartları ticari olmayan, herkese açık siteler içindir. Ticari yayından önce izin alınmalı
// ya da buraya Google'ın "Maps Embed API" anahtarı yazılmalı (ücretsiz, sınırsız): doluysa pencere Google'ı gösterir.
// Anahtar yalnızca bu siteye ve bu API'ye kısıtlanmalı: sayfada herkes görebilir.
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
export const googleUrl = (s, key = GOOGLE_KEY) => 'https://www.google.com/maps/embed/v1/streetview?' + query(s, 'location', { key, language: 'tr' });
export const yandexUrl = ({ lat, lon, heading }) => { const at = `${lon.toFixed(6)},${lat.toFixed(6)}`; return 'https://yandex.com.tr/map-widget/v1/?' + new URLSearchParams({ l: 'stv,sta', ll: at, z: 17, 'panorama[point]': at, 'panorama[direction]': `${heading ?? 0},0`, 'panorama[span]': '90,50' }); };

/** Sokak görünümünü host içinde bir pencerede açar. */
export async function openStreetView(host, lat, lon) {
  host.querySelector('.sv')?.remove();
  const box = document.createElement('div'); box.className = 'sv';
  box.innerHTML = '<div class="sv-top"><b>Sokak görünümü</b><a target="_blank" rel="noopener">Google\'da aç</a><button aria-label="Sokak görünümünü kapat">✕</button></div><p>Sokak aranıyor…</p><small>Pencere boşsa bu sokağın fotoğrafı burada yoktur, Google\'da bakın.</small>';
  box.querySelector('button').onclick = () => box.remove(); host.append(box);
  const s = await streetSpot(lat, lon); if (!box.isConnected) return;
  box.querySelector('a').href = pageUrl(s);
  const i = document.createElement('iframe'); i.title = 'Sokak görünümü'; i.referrerPolicy = 'strict-origin-when-cross-origin'; i.allowFullscreen = true; i.src = GOOGLE_KEY ? googleUrl(s) : yandexUrl(s);
  box.querySelector('p').replaceWith(i);
}
