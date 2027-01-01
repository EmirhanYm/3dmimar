// "Fotoğraf çek": bulunulan açıda ışığın sekmelerini hesaplar (path tracing). Görüntü bekledikçe netleşir.
// Hesap küçük karelere bölünür, sayfa donmaz; ara sonuçlar temizlenip gösterilir. Yalnızca düğmeye basınca yüklenir.
import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { buildPhotoScene, patchMaterial, setPortals } from './photo-scene.js';
import { denoise } from './photo-denoise.js';

// three 0.160 sahnelerinde bu iki alan yok, ışın izleyici ise okuyor
THREE.Scene.prototype.backgroundRotation ??= new THREE.Euler();
THREE.Scene.prototype.environmentRotation ??= new THREE.Euler();

const QUALITY = { hizli: 12, normal: 40, yuksek: 150 };
const SHOW_AT = [2, 5, 12, 24, 40, 70, 110];              // bu örnek sayılarında ara görüntü temizlenip gösterilir
const TILE = 128, SLICE_MS = 45;

let session = null;                                        // çizici ve derlenmiş gölgelendirici: ikinci fotoğraf hemen başlar
const getSession = () => (session ??= createSession().catch(e => { session = null; throw e; }));
async function createSession() {
  const { WebGLPathTracer } = await import('three-gpu-pathtracer');
  const renderer = new THREE.WebGLRenderer({ antialias: false, preserveDrawingBuffer: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(1); renderer.toneMapping = THREE.AgXToneMapping; renderer.toneMappingExposure = 1;
  const pt = new WebGLPathTracer(renderer);
  Object.assign(pt, { renderDelay: 0, minSamples: 0, fadeDuration: 0, rasterizeScene: false, renderToCanvas: false, bounces: 7, filterGlossyFactor: 0.25 });
  pt.textureSize.set(1024, 1024);
  const core = pt._pathTracer;
  patchMaterial(core.material);
  // derleme, çizimin yapılacağı hedefe göre yapılır; yoksa ilk karede aynı gölgelendirici bir kez daha derlenir
  core.compileMaterial = () => { renderer.setRenderTarget(core._primaryTarget); const p = renderer.compileAsync(core._fsQuad._mesh); renderer.setRenderTarget(null); return p; };
  core.material.needsUpdate = true;
  // pencerenin dışı içeriden onlarca kat parlaktır: emlak fotoğrafındaki gibi parlak uç sıkıştırılır, dışarısı da görünür
  const view = new FullScreenQuad(new THREE.ShaderMaterial({
    uniforms: { map: { value: null }, ev: { value: 1 }, wb: { value: new THREE.Vector3(1, 1, 1) } }, depthTest: false, depthWrite: false,
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4( position.xy, 0.0, 1.0 ); }',
    fragmentShader: `uniform sampler2D map; uniform float ev; uniform vec3 wb; varying vec2 vUv;
      void main() {
        vec3 c = texture2D( map, vUv ).rgb * wb * ev;
        float l = max( dot( c, vec3( 0.2126, 0.7152, 0.0722 ) ), 1e-5 ), x = max( l - 0.7, 0.0 );
        gl_FragColor = vec4( c * ( min( l, 0.7 ) + x / ( 1.0 + x / 1.3 ) ) / l, 1.0 );\n#include <tonemapping_fragment>\n#include <colorspace_fragment>
        // baskı eğrisi: AgX düz bir "negatif" verir, kontrast ve doygunluk hafifçe geri kazandırılır
        c = clamp( gl_FragColor.rgb, 0.0, 1.0 ); c = mix( c, c * c * ( 3.0 - 2.0 * c ), 0.38 );
        gl_FragColor.rgb = mix( vec3( dot( c, vec3( 0.2126, 0.7152, 0.0722 ) ) ), c, 1.12 );\n}`
  }));
  return { renderer, pt, view };
}
export function disposePhoto() {
  session?.then(({ renderer, pt, view }) => {
    pt._pathTracer.dispose(); pt._lowResPathTracer.dispose(); view.material.dispose(); view.dispose();
    renderer.dispose(); renderer.forceContextLoss();
  }, () => {});
  session = null;
}

/** Pozlama, yüzeylere düşen ışığa göre seçilir (parlaklık / yüzey rengi): beyaz oda beyaz, koyu oda koyu kalır. */
function autoExposure(px, albedo) {
  const e = [];
  for (let i = 0; i < px.length; i += 4 * 13) {
    const a = 0.2126 * albedo[i] + 0.7152 * albedo[i + 1] + 0.0722 * albedo[i + 2];
    if (a > 12 && a < 254) e.push((0.2126 * px[i] + 0.7152 * px[i + 1] + 0.0722 * px[i + 2]) * 255 / a);       // 255: gök
  }
  if (e.length < 50) return 1;
  e.sort((a, b) => a - b);
  return Math.min(400, 0.95 / Math.max(1e-4, e[e.length >> 1]));
}
/** Beyaz ayarı: beyaz ve gri yüzeylere düşen ışığın rengini ölçer, sapmanın bir kısmını giderir (sıcaklık hissi kalır). */
function whiteBalance(px, albedo) {
  const s = [0, 0, 0];
  for (let i = 0; i < px.length; i += 4 * 5) {
    const r = albedo[i], g = albedo[i + 1], b = albedo[i + 2], hi = Math.max(r, g, b), l = px[i] + px[i + 1] + px[i + 2];
    if (hi < 110 || hi > 252 || hi - Math.min(r, g, b) > 30 || !(l > 0)) continue;       // 255: gök
    s[0] += px[i] / l / r; s[1] += px[i + 1] / l / g; s[2] += px[i + 2] / l / b;
  }
  if (!s[1]) return [1, 1, 1];
  const mean = (s[0] + s[1] + s[2]) / 3;
  return s.map(v => Math.min(1.5, Math.max(0.67, (mean / v) ** 0.75)));
}
const clock = s => (s < 60 ? `${Math.max(1, Math.round(s))} sn` : `${Math.floor(s / 60)} dk ${Math.round(s % 60)} sn`);
function save(blob, name) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}

/** level: turda bulunulan kat, makette null. close() hesabı durdurur ve onClose'u çağırır. */
export function openPhoto({ host, backdrop, house, camera, sun, sky, level, floorHeight, name = 'ev', onClose }) {
  const el = document.createElement('div'); el.id = 'v-photo';
  el.innerHTML = `
  <div class="photo-img"></div>
  <div class="photo-bar">
    <div class="photo-state"><b>Fotoğraf</b><span id="p-state" role="status">Hazırlanıyor…</span><progress id="p-prog" max="1" value="0"></progress></div>
    <label>Kalite <select id="p-q"><option value="hizli">Hızlı</option><option value="normal" selected>Normal</option><option value="yuksek">Yüksek</option></select></label>
    <label>Parlaklık <input id="p-ev" type="range" min="-2" max="2" step="0.1" value="0"></label>
    <button id="p-stop" disabled>Bu kadarı yeter</button>
    <button id="p-png" disabled>PNG indir</button>
    <button id="p-exr" disabled>HDR (EXR) indir</button>
    <button id="p-close">Kapat</button>
  </div>`;
  el.prepend(backdrop); host.appendChild(el);
  const $ = id => el.querySelector('#' + id), state = t => { $('p-state').textContent = t; };
  let alive = true, built = null, S = null, busy = false, stopped = false, result = null, exposure = 1, wb = [1, 1, 1], note = '';
  let goal = QUALITY.normal, shownAt = 0, spent = 0;
  const w = Math.round(innerWidth), h = Math.round(innerHeight), cam = camera.clone();
  cam.aspect = w / h; cam.updateProjectionMatrix(); cam.updateMatrixWorld(true);

  const brightness = () => exposure * 2 ** parseFloat($('p-ev').value);
  function paint() {
    if (!result || !S) return;
    const u = S.view.material.uniforms; u.ev.value = brightness(); u.wb.value.set(...wb); u.map.value = result; S.renderer.setRenderTarget(null); S.view.render(S.renderer);
  }
  function readAux() {
    const rt = new THREE.WebGLRenderTarget(w, h, { samples: 4 }), albedo = new Uint8Array(w * h * 4), normal = new Uint8Array(w * h * 4), nm = new THREE.MeshNormalMaterial({ side: THREE.DoubleSide });
    const { renderer } = S, shot = out => { renderer.setRenderTarget(rt); renderer.clear(); renderer.render(built.aov, cam); renderer.readRenderTargetPixels(rt, 0, 0, w, h, out); };
    shot(albedo); built.aov.overrideMaterial = nm; built.aov.background.setRGB(0.5, 0.5, 0.5); shot(normal);
    renderer.setRenderTarget(null); rt.dispose(); nm.dispose();
    return { albedo, normal };
  }
  let aux = null;
  async function develop() {
    const raw = new Float32Array(w * h * 4);
    S.renderer.readRenderTargetPixels(S.pt.target, 0, 0, w, h, raw);
    aux ??= readAux();
    let px = raw;
    try { px = await denoise({ color: raw.slice(), ...aux, w, h }); note = ''; }
    catch (e) { console.warn('Gürültü temizlenemedi:', e); note = ' · gürültü temizleyici bu tarayıcıda çalışmadı'; }
    if (!alive) return;
    for (let i = 3; i < px.length; i += 4) px[i] = 1;
    result?.dispose();
    result = new THREE.DataTexture(px, w, h, THREE.RGBAFormat, THREE.FloatType); result.needsUpdate = true;
    exposure = autoExposure(px, aux.albedo); wb = whiteBalance(px, aux.albedo);
    paint(); el.classList.add('ready');
    $('p-png').disabled = $('p-exr').disabled = false;
  }

  // hesap döngüsü: her adım ~45 ms sürer, aralarda sayfa tıklamalara yanıt verir. Zamanlayıcı yerine ileti kullanılır,
  // çünkü sekme arkadayken tarayıcı zamanlayıcıları dakikada bire kadar kısar.
  const one = new Uint8Array(4), loop = new MessageChannel();
  let queued = false;
  const again = () => { if (!queued) { queued = true; loop.port2.postMessage(0); } };
  const samples = () => S.pt.samples, done = () => stopped || samples() >= goal;
  loop.port1.onmessage = () => { queued = false; try { step(); } catch (e) { fail(e); } };
  function step() {
    if (!alive || busy) return;
    const gl = S.renderer.getContext(), t0 = performance.now(), next = Math.min(goal, SHOW_AT.find(n => n > shownAt) ?? goal);
    if (!done()) {
      do { S.pt.renderSample(); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, one); } while (!S.pt.isCompiling && samples() < next && performance.now() - t0 < SLICE_MS);
      if (S.pt.isCompiling || samples() === 0) { state('Işık hesabı hazırlanıyor… (ilk fotoğrafta bir dakikayı bulabilir)'); setTimeout(again, 60); return; }
      spent += performance.now() - t0;
      $('p-prog').value = samples() / goal; $('p-stop').disabled = false;
      state(samples() < 0.5 ? 'Işık hesaplanıyor…' : `Netleşiyor: ${Math.floor(samples())} / ${goal} · yaklaşık ${clock((goal - samples()) * spent / 1000 / samples())} kaldı`);
    }
    if (samples() < next && !(stopped && samples() > shownAt)) { again(); return; }
    busy = true; shownAt = samples();
    develop().then(() => { busy = false; if (!alive) return; if (done()) finish(); else again(); }).catch(fail);
  }
  function finish() { $('p-prog').value = 1; $('p-stop').disabled = true; state(`Hazır · ${w} × ${h}${note}`); }
  function fail(e) { console.error(e); if (!alive) return; busy = true; state('Fotoğraf hazırlanamadı. İnternet bağlantınızı kontrol edip yeniden deneyin.'); }

  function close() {
    if (!alive) return; alive = false;
    loop.port1.close(); built?.dispose(); result?.dispose(); el.remove(); removeEventListener('keydown', onKey, true);
    onClose?.();
  }
  const onKey = e => { if (e.code === 'Escape') { e.stopPropagation(); close(); } };
  addEventListener('keydown', onKey, true);
  $('p-close').onclick = close;
  $('p-ev').oninput = paint;
  $('p-stop').onclick = () => { stopped = true; $('p-stop').disabled = true; };
  $('p-q').onchange = e => { goal = QUALITY[e.target.value]; stopped = false; if (!S || busy || !built) return; if (samples() >= goal && shownAt >= samples()) finish(); else again(); };
  $('p-png').onclick = () => { paint(); S.renderer.domElement.toBlob(b => save(b, name + '.png'), 'image/png'); };
  $('p-exr').onclick = async () => {
    const { EXRExporter } = await import('three/addons/exporters/EXRExporter.js');
    const k = brightness(), src = result.image.data, px = new Float32Array(src.length);
    for (let i = 0; i < px.length; i++) px[i] = i % 4 === 3 ? 1 : src[i] * k * wb[i % 4];        // dosya, ekrandaki parlaklıkta açılsın
    save(new Blob([new EXRExporter().parse(new THREE.DataTexture(px, w, h, THREE.RGBAFormat, THREE.FloatType))], { type: 'image/x-exr' }), name + '.exr');
  };

  (async () => {
    S = await getSession(); if (!alive) return;
    const { renderer, pt } = S;
    renderer.setSize(w, h); el.querySelector('.photo-img').appendChild(renderer.domElement);
    await new Promise(r => setTimeout(r, 30));              // "Hazırlanıyor" yazısı ekrana gelsin
    if (!alive) return;
    built = buildPhotoScene(renderer, { house, sun, sky, level, eye: cam.position });
    setPortals(pt._pathTracer.material, { house, level, eye: cam.position, floorHeight });
    pt.tiles.set(Math.ceil(w / TILE), Math.ceil(h / TILE));
    pt.setScene(built.scene, cam);
    again();
  })().catch(fail);

  return { close, get samples() { return S ? samples() : 0; }, get result() { return result; }, get exposure() { return exposure; }, get wb() { return wb; } };
}
