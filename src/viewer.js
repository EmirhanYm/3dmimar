// 3D görüntüleyici: maket (yörünge) ve tur (birinci şahıs yürüyüş) kipleri.
// Yürüme fiziği elle kurulan turdan alındı: 1.35 m/s yürüyüş, ivmelenme, adım salınımı, omuz yarıçapı 0.22 m.
import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { N8AOPass } from 'n8ao';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { buildHouse } from './house3d.js';
import { RES } from './analyze.js';
import { bakeRoomLight, useRoomLight, roomLight } from './roomlight.js';
import { skyDome } from './look.js';
import { startLightBake } from './lightbake.js';
import { frame as siteFrame, sunAt, dayHours, IMAGERY, OSM_CREDIT } from './geo.js';
import { buildSite } from './site3d.js';

const EYE = 1.6, WALK = 1.25, RUN = 2.6, R = 0.22;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export function createViewer(host, model, { title = '', subtitle = '' } = {}) {
  const isTouch = matchMedia('(pointer:coarse)').matches;
  host.innerHTML = `
  <div class="hud" id="v-top">
    <div class="title"><span id="v-title"></span><small id="v-sub"></small></div>
    <button id="bBack">← Plan</button>
    <button id="bMaket" class="on">Maket</button>
    <button id="bTur">Turu başlat</button>
    <span id="v-levels"></span>
    <button id="bCati">Çatı</button>
    <button id="bArsa" style="display:none">📍 Arsada gör</button>
    <button id="bZemin" style="display:none">🛰 Uydu görüntüsü</button>
    ${isTouch ? '' : '<button id="bFoto">📷 Fotoğraf çek</button>'}
  </div>
  <div class="hud" id="v-rooms"></div>
  <div class="hud" id="v-bottom">
    <div class="panel">☀ Saat <input id="v-time" type="range" min="7" max="19" step="0.1" value="15"><span id="v-tval">15:00</span><input id="v-date" type="date" aria-label="Güneş için tarih" style="display:none"></div>
    <button id="bDur"></button>
    <div class="panel" id="v-fovp">Görüş açısı <input id="v-fov" type="range" min="70" max="110" step="1" aria-label="Görüş açısı"><span id="v-fval"></span></div>
    <div class="panel" id="v-help"></div>
  </div>
  <div id="v-credit"></div>
  <div id="v-joy"><div id="v-knob"></div></div>
  <div id="v-labels"></div>
  <div id="v-cross"></div>
  <div id="v-fade"></div>`;
  const $ = id => host.querySelector('#' + id);
  $('v-title').textContent = title; $('v-sub').textContent = subtitle;

  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  const maxPR = Math.min(devicePixelRatio, isTouch ? 1.75 : 2);
  renderer.setPixelRatio(maxPR);
  renderer.setSize(innerWidth, innerHeight);
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.shadowMap.autoUpdate = false;            // ev ve güneş durağan: gölge yalnızca saat ya da görünen kat değişince çizilir
  renderer.toneMapping = THREE.AgXToneMapping; renderer.toneMappingExposure = 1.18;   // AgX: gerçekçi, doygunluğu bozmayan ton eşleme
  host.prepend(renderer.domElement);
  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog(0xcfe0ef, 80, 260);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const studio = pmrem.fromScene(brightRoom(), 0.03).texture;      // makette ve oda yansıması hazır olana kadar
  scene.environment = studio;
  const camera = new THREE.PerspectiveCamera(55, innerWidth / innerHeight, 0.05, 900);

  // gökyüzü: güneşin yerine göre renk değiştiren atmosfer (pencerelerden görünür)
  const sky = new Sky(); sky.scale.setScalar(800); sky.userData.noAO = true;
  Object.assign(sky.material.uniforms.turbidity, { value: 4 });
  sky.material.uniforms.rayleigh.value = 1.2; sky.material.uniforms.mieCoefficient.value = 0.004; sky.material.uniforms.mieDirectionalG.value = 0.82;
  scene.add(sky);
  // gerçek arsada çevre zaten gerçektir, orada yalnızca atmosfer görünür
  const dome = model.site ? null : skyDome({ light: isTouch, onReady: () => { dome.mesh.visible = true; sky.visible = false; room.key = ''; setTime(hour); } });
  if (dome) scene.add(dome.mesh);

  // son işlem: ortam gölgelemesi (köşeler, eşya altları, duvar dipleri), yumuşak kenar, ton eşleme
  const useFx = !isTouch;
  let composer = null, gtao = null;
  if (useFx) {
    const rt = new THREE.WebGLRenderTarget(innerWidth, innerHeight, { type: THREE.HalfFloatType, samples: 4 });
    composer = new EffectComposer(renderer, rt);
    composer.setPixelRatio(renderer.getPixelRatio()); composer.setSize(innerWidth, innerHeight);
    // köşe gölgesi sahneyi de kendi çizer; kapalıyken (yavaş cihazda hareket) düz çizim devreye girer
    const plain = new RenderPass(scene, camera); plain.enabled = false; composer.addPass(plain);
    gtao = new N8AOPass(scene, camera, innerWidth, innerHeight); gtao.beautyRenderTarget.samples = 4;
    gtao.show = on => { gtao.enabled = on; plain.enabled = !on; };
    Object.assign(gtao.configuration, { gammaCorrection: false, transparencyAware: false, halfRes: true, aoSamples: 16, denoiseSamples: 16, denoiseRadius: 12, aoRadius: 0.7, distanceFalloff: 0.8, intensity: 2.2 });
    // kütüphane, ekranın en dış sırasında görüntü dışından okuyup koyu bir çizgi bırakıyor
    { const m = gtao.effectCompositerQuad.material; m.fragmentShader = m.fragmentShader.replace('float weight = rangeCheck;', 'float weight = any( lessThan( p, ivec2( 0 ) ) ) || any( greaterThanEqual( p, textureSize( downsampledDepth, 0 ) ) ) ? 0.0 : rangeCheck;'); m.needsUpdate = true; }
    composer.addPass(gtao);
    composer.addPass(new OutputPass());
  }

  const house = buildHouse(model, { light: isTouch });
  scene.add(house.root);
  bakeRoomLight(house, model.floorHeight); useRoomLight(house.root);
  const { levels, slabs, roof, lamps, colBoxes, floorMeshes, wallMeshes, spots, labels, bounds: bb } = house;
  const N = levels.length, FH = model.floorHeight;

  // ── ışık
  // gök ışığı: üstten serin gök, alttan (zeminden yansıyan) sıcak-nötr ışık; tavanlar kirli görünmesin diye açık tutulur
  const hemi = new THREE.HemisphereLight(0xe6efff, 0xf3efe9, 1.3); scene.add(hemi);
  // iç mekânda pencereden giren ışığın duvarlardan sekmesi (gerçek evde gölgedeki duvar bile açık renk görünür)
  const bounce = new THREE.AmbientLight(0xfff4e6, 0.4); scene.add(bounce);
  const sun = new THREE.DirectionalLight(0xfff1dc, 3.0);
  sun.castShadow = true;
  const SH = isTouch ? 2048 : 4096; sun.shadow.mapSize.set(SH, SH);
  const span = Math.max(bb.x1 - bb.x0, bb.z1 - bb.z0) / 2 + 6;
  Object.assign(sun.shadow.camera, { left: -span, right: span, top: span, bottom: -span, near: 1, far: 120 });
  sun.shadow.bias = -0.0003; sun.shadow.normalBias = 0.025; sun.shadow.radius = 3;
  const TARGET = new THREE.Vector3(bb.cx, 1.5, bb.cz);
  sun.target.position.copy(TARGET); scene.add(sun, sun.target);
  // gerçek arsada bahçedeki ağaçların gölgesi de eve düşer: güneş uzaktan bakar; gölge alanı bakılan yere göre genişler
  const site = model.site || null, SUN_FAR = site ? 420 : 50;
  if (site) { sun.shadow.camera.near = 20; sun.shadow.camera.far = 800; sun.shadow.bias = -0.00006; }
  let shadowSpan = span;
  function setShadowSpan(s) {
    if (s === shadowSpan) return; shadowSpan = s;
    Object.assign(sun.shadow.camera, { left: -s, right: s, top: s, bottom: -s }); sun.shadow.camera.updateProjectionMatrix(); sun.shadow.normalBias = s > span ? 0.05 : 0.025; refreshShadow();
  }
  // sekme ışığı: ev kurulunca arka planda hesaplanır, hazır olunca yumuşakça devreye girer. Göz, girilen odanın aydınlığına alışır.
  const SUN_IN = 5, KEY = 1.9;
  let bake = null, lights = null, gain = 0;
  function updateLight(dt) {
    if (!bake?.ready || mode !== 'tour') return;
    const li = Math.max(0, Math.min(N - 1, Math.round(player.fy / FH))), L = house.info[li], c = L.cellAt(player.x, player.z), want = clamp(KEY / (bake.level(li, c < 0 ? -1 : L.f.roomId[c]) ** 0.8 * bake.ref ** 0.2), 1, 60);
    const g = gain ? gain * (want / gain) ** (1 - Math.exp(-dt * 3)) : want, on = Math.min(1, roomLight.giOn.value + dt * 1.5);
    if (Math.abs(g / (gain || 1) - 1) > 1e-3 || on !== roomLight.giOn.value) { dirty = true; if (on < 1 || Math.abs(want / g - 1) > 0.05) room.key = ''; }
    gain = roomLight.giGain.value = g; roomLight.giOn.value = on;
  }
  let hour = 15, date = new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10), north = null;
  if (site) north = siteFrame(site);
  const SKY_LOW = new THREE.Color(0xf4b98c), SKY_HIGH = new THREE.Color(0x9ccdf2), SUN_LOW = new THREE.Color(0xff9d5c), SUN_HIGH = new THREE.Color(0xfff3e0);
  // yansıma: bulunulan odanın görüntüsü (pencere ve gök ile); oda değişince kare kare yenilenir, tur takılmaz
  const room = { key: '', face: -1, rt: new THREE.WebGLCubeRenderTarget(isTouch ? 64 : 128, { type: THREE.HalfFloatType }), env: null };
  room.cam = new THREE.CubeCamera(0.05, 200, room.rt);
  let dirty = true;                                 // sahnede kamera dışında bir şey değişti: yeniden çiz
  const refreshShadow = () => { renderer.shadowMap.needsUpdate = true; dirty = true; };
  function setTime(h) {
    refreshShadow(); hour = h;
    let a = (h - 6) / 14 * Math.PI, el = Math.max(0.1, 1.15 * Math.sin(a));
    const dir = new THREE.Vector3(Math.cos(a) * Math.cos(el), Math.sin(el), Math.sin(a) * Math.cos(el));
    if (site) {                                      // konum belli: güneş o gün o saatte gerçekten nerede ise orada
      const s = sunAt(site, date, h); el = Math.max(0.03, s.el);
      const [x, z] = north.dir(Math.sin(s.az), Math.cos(s.az)); dir.set(x * Math.cos(el), Math.sin(el), z * Math.cos(el));
    }
    sun.position.copy(TARGET).addScaledVector(dir, SUN_FAR);
    const k = Math.min(1, Math.max(0, (Math.sin(el) - 0.1) / 0.55));
    sun.color.copy(SUN_LOW).lerp(SUN_HIGH, k); sun.intensity = 2.2 + 1.8 * k;
    sky.material.uniforms.sunPosition.value.copy(dir);
    const skyC = SKY_LOW.clone().lerp(SKY_HIGH, k);
    hemi.color.copy(skyC).lerp(new THREE.Color(0xffffff), 0.6); hemi.intensity = 0.55 + 0.35 * k;
    // tur: pencereden giren ışığın rengi ve gücü; akşam gün ışığı azalır, lambalar öne çıkar (göz içeriye alıştığından renk nötre yakındır)
    roomLight.rlSky.value.copy(skyC).lerp(new THREE.Color(0xfffaf2), 0.88).multiplyScalar(2.6 + 1.8 * k); roomLight.rlLampColor.value.set(0xffdcae).multiplyScalar(8 - 4.5 * k);
    lights = { dir: dir.toArray().map(v => +v.toFixed(4)), sky: skyC.clone().lerp(new THREE.Color(0xffffff), 0.7).multiplyScalar(0.4 + 0.6 * k).toArray(), sun: sun.color.clone().lerp(new THREE.Color(0xffffff), 0.4).multiplyScalar(SUN_IN * (0.35 + 0.65 * k)).toArray(), lamp: roomLight.giLamp.value.set(0xffe2bd).multiplyScalar(0.9 - 0.65 * k).toArray() };
    bake?.update(lights);
    room.key = '';
    scene.fog.color.copy(skyC).lerp(new THREE.Color(0xffffff), 0.45);
    dome?.set(dir, k, 3); if (dome?.ready) scene.fog.color.setRGB(0.2, 0.24, 0.15).multiplyScalar(0.8 + 1.4 * k);      // çimenlik, fotoğraftaki ağaç çizgisine karışır
    const hh = Math.floor(h), mm = Math.round((h - hh) * 60) % 60;
    $('v-tval').textContent = String(hh).padStart(2, '0') + ':' + String(mm).padStart(2, '0');
  }

  // ── durum
  const player = { x: 0, z: 0, y: 0, fy: 0 };
  const view = { yaw: 0, pitch: 0, tYaw: 0, tPitch: 0, spin: 0 };       // spin: parmak kalktıktan sonra süren dönüş (rad/sn)
  const vel = { x: 0, z: 0 };
  const orbit = { theta: -0.75, phi: 0.95, r: Math.max(18, span * 2.1), auto: true, target: TARGET.clone(), vT: 0, vP: 0 };
  let mode = 'maket', walkTarget = null, stuckT = 0, bob = 0, bobAmp = 0, turn = 0, shown = N - 1, roofOn = false, arsa = false;

  // görüş açısı (yatay, derece): kaydırıcı ya da turda fare tekerleği; tarayıcıda hatırlanır
  const WIDE = 92; let wide = WIDE;
  try { wide = clamp(parseFloat(localStorage.getItem('gorusAcisi')) || WIDE, 70, 110); } catch (_) {}
  function setWide(d) {
    wide = clamp(Math.round(d), 70, 110); $('v-fov').value = wide; $('v-fval').textContent = wide + '°';
    try { localStorage.setItem('gorusAcisi', wide); } catch (_) {}
    updateFov();
  }
  function updateFov() {
    const asp = innerWidth / innerHeight;
    const v = h => 2 * Math.atan(Math.tan(h * Math.PI / 360) / asp) * 180 / Math.PI;
    // tur: açı kullanıcının seçtiği yatay görüş açısıdır; dar ekranda dikey açı da onunla orantılı sınırlanır
    camera.fov = mode === 'tour' ? Math.min((asp < 1 ? 76 : 64) * wide / WIDE, v(wide)) : clamp(v(60), 42, 72);
    camera.aspect = asp; camera.updateProjectionMatrix();
  }
  const lvlBtns = [];
  for (let i = 0; i < N; i++) {
    const b = document.createElement('button'); b.textContent = i === 0 ? 'Zemin' : `${i}. Kat`;
    b.onclick = () => { shown = i; applyVisibility(); }; $('v-levels').appendChild(b); lvlBtns.push(b);
  }
  function applyVisibility() {
    const tour = mode === 'tour';
    refreshShadow();
    levels.forEach((g, i) => (g.visible = tour || i <= shown));
    slabs.forEach((g, i) => (g.visible = tour || i + 1 <= shown));
    roof.visible = tour || (roofOn && shown === N - 1);
    lamps.visible = tour;
    setShadowSpan(site && !tour ? Math.max(span, arsa ? 80 : span) : tour && outdoors ? 60 : span);
    roomLight.rlOn.value = tour ? 1 : 0; bounce.intensity = tour ? 0 : 0.12; room.key = '';
    if (!tour) scene.environment = studio;
    lvlBtns.forEach((b, i) => b.classList.toggle('on', i === shown));
    $('bCati').classList.toggle('on', roofOn); $('bArsa').classList.toggle('on', arsa && !tour); $('bMaket').classList.toggle('on', !arsa && !tour);
  }
  function setHelp() {
    const lk = document.pointerLockElement === renderer.domElement;
    $('v-help').textContent = mode !== 'tour' ? isTouch ? 'Sürükle: döndür · Çimdik: yakınlaş' : arsa ? 'Sürükle: döndür · Tekerlek: yaklaş / uzaklaş · W A S D: üzerinde uç · Q E: dön' : 'Sürükle: döndür · Space + fare: kaydır · Tekerlek: yakınlaş'
      : isTouch ? 'Joystick: yürü · Sürükle: etrafa bak · Zemine dokun: oraya yürü'
      : lk ? 'Fare: etrafa bak · W A S D: yürü · Shift: hızlı · Tıkla: nişangâha yürü · Tekerlek: görüş açısı · Boşluk: durdur'
      : 'Tur durdu, düğmeleri kullanabilirsiniz. Sürükle: etrafa bak · Ekrana tıkla ya da Boşluk: devam et';
    const b = $('bDur'); b.style.display = mode === 'tour' && !isTouch ? '' : 'none';
    b.textContent = lk ? '⏸ Durdur (Boşluk)' : '▶ Devam et'; b.classList.toggle('on', !lk);
    $('v-fovp').style.display = mode === 'tour' ? '' : 'none';
  }
  new ResizeObserver(() => host.style.setProperty('--alt', $('v-bottom')?.offsetHeight + 'px')).observe($('v-bottom'), { box: 'border-box' });      // yürüme çubuğu alttaki panellerin üstünde durur
  const topRow = () => { $('v-rooms').style.top = $('v-top').offsetHeight - 9 + 'px'; };      // oda düğmeleri, dar ekranda alt satıra kayan üst düğmelerin altında kalır
  function setMode(m) {
    mode = m; setPan(false); keys.clear(); if (m === 'tour') arsa = false;
    // yakın düzlem dışarıdan bakışta uzaklaşır: yüzlerce metredeki yüzeyler birbirine karışmasın
    camera.near = m === 'tour' ? 0.05 : 0.5;
    $('bTur').classList.toggle('on', m === 'tour');
    $('v-rooms').style.display = m === 'tour' ? 'flex' : 'none';
    $('v-levels').style.display = $('bCati').style.display = m === 'maket' && !arsa ? '' : 'none';
    $('v-joy').style.display = (m === 'tour' && isTouch) ? 'block' : 'none'; host.classList.toggle('joy', m === 'tour' && isTouch);
    if (m !== 'tour' && document.pointerLockElement === renderer.domElement) document.exitPointerLock();
    setHelp();
    cursor.visible = false;
    applyVisibility(); updateFov(); topRow();
  }
  // giriş noktası engelliyse en yakın boş noktayı bul
  function freeNear(x, z, y) {
    if (isFree(x, z, y)) return [x, z];
    for (let r = 0.1; r <= 1.5; r += 0.1) for (let a = 0; a < Math.PI * 2; a += Math.PI / 8) {
      const px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r; if (isFree(px, pz, y)) return [px, pz];
    }
    return [x, z];
  }
  // odaya bakılacak yer: odada ayakta durulabilen noktalardan, önünde en geniş oda görünümü olanı seçer
  function bestView(s) {
    if (s.view !== undefined) return s.view;
    s.view = null;
    const L = s.room != null && house.info[s.l]; if (!L) return null;
    const { f } = L, cells = f.rooms[s.room].cells, N_RAY = 24, FAN = innerWidth < innerHeight ? 1 : 3, STEP = 0.12, MAX = 7;
    const tall = colBoxes.filter(b => b.y2 > s.y + 1.3 && b.y1 < s.y + EYE);
    const blockedAt = (x, z) => { const i = L.cellAt(x, z); return i < 0 || f.roomId[i] !== s.room || tall.some(b => x > b.x1 && x < b.x2 && z > b.z1 && z < b.z2); };
    const pitch = Math.max(0.3, Math.sqrt(cells.length * RES * RES / 90)), used = new Set();
    let best = 0;
    for (const c of cells) {
      const x = L.wx(c % f.W + 0.5), z = L.wz(((c / f.W) | 0) + 0.5), k = Math.floor(x / pitch) + '|' + Math.floor(z / pitch);
      if (used.has(k) || !isFree(x, z, s.y)) continue;
      used.add(k);
      const dist = [];
      for (let r = 0; r < N_RAY; r++) { const a = r / N_RAY * Math.PI * 2, dx = -Math.sin(a), dz = -Math.cos(a); let d = STEP; while (d < MAX && !blockedAt(x + dx * d, z + dz * d)) d += STEP; dist.push(d); }
      for (let r = 0; r < N_RAY; r++) {
        let sum = 0, min = 9;
        for (let j = -FAN; j <= FAN; j++) { const d = dist[(r + j + N_RAY) % N_RAY]; sum += d; min = Math.min(min, d); }
        const score = sum / (2 * FAN + 1) + Math.min(min, 1.2) * 0.8;
        if (score > best) { best = score; s.view = { x, z, yaw: r / N_RAY * Math.PI * 2 }; }
      }
    }
    return s.view;
  }
  function place(s) {
    const bv = bestView(s);
    if (bv) {
      player.x = bv.x; player.z = bv.z; player.y = player.fy = s.y; vel.x = vel.z = 0; walkTarget = null;
      view.yaw = view.tYaw = bv.yaw; view.pitch = view.tPitch = -0.08; view.spin = 0;
      return;
    }
    let [x, z] = freeNear(s.p[0], s.p[1], s.y);
    // evin önü: karşıda bina varsa eve yaklaşılır
    if (s.back) for (let d = s.back[2]; d >= 2; d -= 0.5) { const px = s.p[0] - s.back[0] * d, pz = s.p[1] - s.back[1] * d; if (isFree(px, pz, s.y)) { x = px; z = pz; break; } }
    player.x = x; player.z = z; player.y = player.fy = s.y;
    vel.x = vel.z = 0; walkTarget = null;
    const dx = s.t[0] - x, dz = s.t[1] - z;
    view.yaw = view.tYaw = Math.atan2(-dx, -dz); view.pitch = view.tPitch = 0; view.spin = 0;   // göz hizası düz: duvarlar dik durur (mimari fotoğraf gibi)
  }
  function teleport(s, instant = false) {
    if (instant || mode !== 'tour') { setMode('tour'); place(s); return; }
    $('v-fade').style.opacity = 1;
    setTimeout(() => { place(s); $('v-fade').style.opacity = 0; }, 230);
  }
  for (const s of spots) {
    if (s.sep) { const d = document.createElement('div'); d.className = 'sep'; d.textContent = s.sep; $('v-rooms').appendChild(d); continue; }
    const b = document.createElement('button'); b.textContent = s.n; b.onclick = () => { teleport(s); setTimeout(lockLook, 260); }; $('v-rooms').appendChild(b);
  }
  const firstSpot = spots.find(s => !s.sep);
  // arsada: çatı kapalı, ev gerçek çevresiyle birlikte kuş bakışı. Uydu fotoğrafı tepeden çekilir: alçaktan bakınca uzayıp bulanıklaşır
  function showSite() {
    arsa = true; roofOn = true; shown = N - 1; setMode('maket');
    Object.assign(orbit, { r: Math.max(70, span * 4.8) * (innerWidth > innerHeight ? 1.25 : 1), phi: 0.72, auto: true, vT: 0, vP: 0 }); orbit.target.copy(TARGET);
  }
  $('bArsa').onclick = showSite;
  $('v-date').value = date; $('v-date').onchange = e => { if (e.target.value) { date = e.target.value; dayRange(); } };
  function dayRange() { const [a, b] = dayHours(site, date), t = $('v-time'); t.min = a; t.max = b; t.value = clamp(hour, a, b); setTime(+t.value); }
  $('bMaket').onclick = () => { arsa = false; roofOn = false; orbit.r = Math.min(orbit.r, Math.max(18, span * 2.1)); setMode('maket'); orbit.auto = true; orbit.target.copy(TARGET); };
  $('bTur').onclick = () => { if (firstSpot) { teleport(firstSpot); setTimeout(lockLook, 260); } };
  $('bCati').onclick = () => { roofOn = !roofOn; if (roofOn) shown = N - 1; applyVisibility(); };
  $('v-time').oninput = e => setTime(parseFloat(e.target.value));
  $('v-fov').oninput = e => setWide(parseFloat(e.target.value)); setWide(wide);
  $('bDur').onclick = () => { $('bDur').blur(); lockLook(); };
  // fotoğraf: ışığı hesaplayan modül ilk basışta yüklenir; açıkken tur durur, kapanınca kaldığı yerden sürer
  let photo = null, photoMod = null;
  async function takePhoto() {
    if (photo) return;
    if (document.pointerLockElement) document.exitPointerLock();
    keys.clear(); walkTarget = null; cursor.visible = false;
    photo = { close() {} }; host.classList.add('photo-on');
    const back = () => { photo = null; host.classList.remove('photo-on'); last = performance.now(); dirty = true; };
    try {
      photoMod ??= await import('./photo.js');
      if (!alive) return;
      const level = mode === 'tour' ? Math.max(0, Math.min(N - 1, Math.round(player.fy / FH))) : null;
      // hesap sürerken arkada turun son karesi dursun
      if (mode === 'tour') updateTour(0); else updateOrbit(0);      // kamera son yerine geçsin (tur yeni başlamış olabilir)
      draw(); const shot = document.createElement('canvas'); shot.width = cv.width; shot.height = cv.height; shot.getContext('2d').drawImage(cv, 0, 0);
      cullFurniture(true);
      photo = photoMod.openPhoto({ host, backdrop: shot, house, camera, sun, sky: dome?.ready ? dome.mesh : sky, level, floorHeight: FH, name: (title || 'ev').toLocaleLowerCase('tr').replace(/\s+/g, '-'), onClose: back });
    } catch (e) { console.error(e); back(); $('v-help').textContent = 'Fotoğraf açılamadı. İnternet bağlantınızı kontrol edin.'; }
  }
  if ($('bFoto')) $('bFoto').onclick = takePhoto;

  // oda etiketleri
  const labelEls = [];
  for (const L of labels) if (!L.small) {
    const el = document.createElement('div'); el.className = 'label';
    el.innerHTML = `${escapeHtml(L.n)}${L.a != null ? `<small>${L.a.toFixed(2).replace('.', ',')} m²</small>` : ''}`;
    $('v-labels').appendChild(el);
    labelEls.push({ el, l: L.l, pos: new THREE.Vector3(...L.pos) });
  }

  // tıkla-yürü imleci
  let around = null, outdoors = false;                // gerçek çevre (uydu zemini, bahçe) ve kullanıcının dışarıda olup olmadığı
  const isOutdoors = () => { const L = house.info[0], c = L.cellAt(player.x, player.z); return player.fy < 0.5 && (c < 0 || !!L.f.outside[c]); };
  const cursor = new THREE.Mesh(new THREE.RingGeometry(0.17, 0.22, 40), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: .85, depthWrite: false }));
  cursor.rotation.x = -Math.PI / 2; cursor.visible = false; scene.add(cursor);
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
  const rayTargets = [...floorMeshes, ...wallMeshes];
  const visibleDeep = o => { for (let p = o; p; p = p.parent) if (!p.visible) return false; return true; };
  function pickFloor(cx, cy) {
    ndc.set(cx / innerWidth * 2 - 1, -(cy / innerHeight) * 2 + 1);
    camera.updateMatrixWorld();
    ray.setFromCamera(ndc, camera); ray.far = 25;
    const hit = ray.intersectObjects(rayTargets, false).find(h => visibleDeep(h.object));
    if (!hit || !floorMeshes.includes(hit.object)) return null;
    if (Math.abs(hit.point.y - player.fy) > 1.7) return null;
    return hit.point;
  }

  // ── giriş
  const keys = new Set(), FLY = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyQ', 'KeyE', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']), R_MAX = site ? 600 : 90;
  // makette Space basılıyken fare planı kaydırır (AutoCAD'deki pan gibi); orta tuşla sürüklemek de aynı işi yapar
  const pan = { on: false, x: null, y: null };
  const setPan = on => { if (pan.on === on) return; pan.on = on; pan.x = null; renderer.domElement.style.cursor = on ? 'grab' : ''; if (on) { orbit.auto = false; orbit.vT = orbit.vP = 0; } };
  const onKeyDown = e => {
    if (photo) return;
    if (e.target.closest && e.target.closest('input:not([type=range])')) return;
    if (e.code === 'Space' && mode === 'maket') { e.preventDefault(); if (document.activeElement !== document.body) document.activeElement.blur(); setPan(true); return; }
    if (e.code === 'Space' && mode === 'tour' && !isTouch) {          // durdur / devam et
      e.preventDefault(); if (document.activeElement !== document.body) document.activeElement.blur();
      if (!e.repeat) { if (locked()) document.exitPointerLock(); else lockLook(); }
      return;
    }
    if (!e.target.closest || !e.target.closest('input')) { keys.add(e.code); if (mode === 'maket' && FLY.has(e.code)) { orbit.auto = false; if (e.code.startsWith('Arrow')) e.preventDefault(); } }
  };
  const onKeyUp = e => { keys.delete(e.code); if (e.code === 'Space') { if (pan.on) e.preventDefault(); setPan(false); } };
  const onBlur = () => { keys.clear(); setPan(false); };
  // imlecin altındaki nokta imleçle birlikte gider: ekran pikseli, hedef uzaklığındaki metreye çevrilir
  function panBy(dx, dy) {
    const k = 2 * orbit.r * Math.tan(camera.fov * Math.PI / 360) / innerHeight, c = Math.cos(orbit.theta), s = Math.sin(orbit.theta), up = dy * k / Math.max(0.35, Math.cos(orbit.phi));
    orbit.target.x += -dx * k * c - up * -s; orbit.target.z += -dx * k * s - up * c;
    const m = site ? 300 : span + 6; orbit.target.x = clamp(orbit.target.x, TARGET.x - m, TARGET.x + m); orbit.target.z = clamp(orbit.target.z, TARGET.z - m, TARGET.z + m);
  }
  addEventListener('keydown', onKeyDown); addEventListener('keyup', onKeyUp); addEventListener('blur', onBlur);
  const joy = { x: 0, y: 0, id: null };
  {
    const el = $('v-joy'), knob = $('v-knob');
    const set = e => {
      const r = el.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2;
      let dx = (e.clientX - cx) / 44, dy = (e.clientY - cy) / 44; const l = Math.hypot(dx, dy); if (l > 1) { dx /= l; dy /= l; }
      joy.x = dx; joy.y = -dy; knob.style.transform = `translate(${dx * 44}px,${dy * 44}px)`;
    };
    el.addEventListener('pointerdown', e => { joy.id = e.pointerId; el.setPointerCapture(e.pointerId); set(e); e.stopPropagation(); });
    el.addEventListener('pointermove', e => { if (e.pointerId === joy.id) set(e); });
    const end = e => { if (e.pointerId === joy.id) { joy.id = null; joy.x = joy.y = 0; knob.style.transform = ''; } };
    el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end);
  }
  const ptrs = new Map(); let pinch0 = 0;
  const cv = renderer.domElement;
  cv.addEventListener('pointerdown', e => {
    if (mode === 'maket' && e.button === 1) { e.preventDefault(); setPan(true); pan.mid = true; }
    cv.setPointerCapture(e.pointerId);
    ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, t: performance.now(), mt: e.timeStamp, v: 0 }); view.spin = 0;
    if (mode === 'maket') { orbit.auto = false; orbit.vT = orbit.vP = 0; }
    if (ptrs.size === 2) { const [a, b] = [...ptrs.values()]; pinch0 = Math.hypot(a.x - b.x, a.y - b.y); }
  });
  // turda fare (oyunlardaki gibi): imleç kilitlenir ve gizlenir, fareyi oynatınca bakış döner, ekran kenarı sınır olmaz.
  // Tıklama: ekranın ortasındaki nişangâhın gösterdiği yere yürür. Boşluk ya da Esc turu durdurur: imleç serbest kalır,
  // bakış fareyi izlemez, düğmeler kullanılır. Ekrana tıklamak, Boşluk ya da "Devam et" sürdürür. Dururken sürükleyerek de bakılabilir.
  const SWIPE = 2.1;                                           // rad: parmakla bir ekran eni kaydırma (~120°)
  const LOOK = 0.0011;                                         // rad / piksel (eskisinin ~yarısı)
  const locked = () => document.pointerLockElement === cv;
  let relock = 0;
  const lockLook = (again = true) => {
    clearTimeout(relock);
    if (isTouch || photo || mode !== 'tour' || locked() || !cv.requestPointerLock) return;
    // tarayıcı, Esc'den hemen sonra ~1 sn yeniden kilitlemeye izin vermez: bir kez daha denenir
    const retry = () => { if (again && alive) relock = setTimeout(() => lockLook(false), 1300); };
    try { const r = cv.requestPointerLock(); if (r && r.catch) r.catch(retry); } catch (_) { retry(); }
  };
  const onLockChange = () => {
    host.classList.toggle('locked', locked());
    cursor.visible = false;
    if (!locked()) { keys.clear(); walkTarget = null; }
    if (mode === 'tour' && !isTouch) setHelp();
  };
  document.addEventListener('pointerlockchange', onLockChange);
  cv.addEventListener('pointermove', e => {
    const p = ptrs.get(e.pointerId);
    if (mode === 'tour' && locked()) {
      const mx = clamp(e.movementX || 0, -60, 60), my = clamp(e.movementY || 0, -60, 60);
      view.tYaw -= mx * LOOK; view.tPitch = clamp(view.tPitch - my * LOOK, -1.15, 1.15); cursor.visible = false;
      return;
    }
    if (mode === 'maket' && pan.on && e.pointerType === 'mouse') {          // Space basılıyken tuşa basmadan da kayar
      if (pan.x !== null) panBy(e.clientX - pan.x, e.clientY - pan.y);
      pan.x = e.clientX; pan.y = e.clientY; if (p) { p.x = e.clientX; p.y = e.clientY; }
      return;
    }
    if (!p) return;
    const dx = e.clientX - p.x, dy = e.clientY - p.y; p.x = e.clientX; p.y = e.clientY;
    if (mode === 'maket') {
      if (ptrs.size === 2) { const [a, b] = [...ptrs.values()]; const d = Math.hypot(a.x - b.x, a.y - b.y); orbit.r = clamp(orbit.r * pinch0 / d, 6, R_MAX); pinch0 = d; }
      else { orbit.vT = -dx * 0.006; orbit.vP = -dy * 0.005; orbit.theta += orbit.vT; orbit.phi = clamp(orbit.phi + orbit.vP, 0.12, arsa ? 1.2 : 1.5); }
    } else if (ptrs.size === 1) {
      // fare: tut-çek, 1 piksel = 1 piksel. Parmak: telefonun dar kenarı boyunca bir kaydırma SWIPE kadar döndürür, hızlı bırakılınca dönüş biraz sürer
      const finger = e.pointerType !== 'mouse', k = finger ? SWIPE / Math.min(innerWidth, innerHeight) : (camera.fov * Math.PI / 180) / innerHeight;
      view.tYaw += dx * k; view.tPitch = clamp(view.tPitch + dy * k * (finger ? 0.6 : 1), -1.15, 1.15);
      if (finger) { const ms = Math.max(4, e.timeStamp - p.mt); p.v += (dx * k / ms * 1000 - p.v) * Math.min(1, ms / 30); p.mt = e.timeStamp; }
      cursor.visible = false;
    }
  });
  cv.addEventListener('pointerup', e => {
    if (pan.mid && e.button === 1) { pan.mid = false; setPan(false); }
    const p = ptrs.get(e.pointerId); ptrs.delete(e.pointerId);
    if (!p || mode !== 'tour') return;
    const moved = Math.hypot(e.clientX - p.sx, e.clientY - p.sy), dt = performance.now() - p.t;
    if (moved >= 7 && e.pointerType !== 'mouse' && e.timeStamp - p.mt < 60) view.spin = clamp(p.v, -6, 6);
    if (moved < 7 && dt < 400) {
      if (e.pointerType === 'mouse' && !locked()) { lockLook(); return; }          // dururken tıklama: devam et
      const cx = locked() ? innerWidth / 2 : e.clientX, cy = locked() ? innerHeight / 2 : e.clientY;
      const pt = pickFloor(cx, cy); if (pt) walkTarget = { x: pt.x, z: pt.z };
    }
  });
  cv.addEventListener('pointercancel', e => ptrs.delete(e.pointerId));
  cv.addEventListener('pointerleave', () => { cursor.visible = false; });
  cv.addEventListener('wheel', e => { if (mode === 'maket') { orbit.r = clamp(orbit.r * (1 + e.deltaY * 0.001), 6, R_MAX); e.preventDefault(); } else if (!e.ctrlKey) { setWide(wide + Math.sign(e.deltaY) * 2); e.preventDefault(); } }, { passive: false });

  // ── hareket ve çarpışma
  function resolve(p) {
    for (let it = 0; it < 4; it++) for (const b of colBoxes) {
      if (p.y >= b.y2 - 0.12 || p.y + 1.75 <= b.y1 + 0.05) continue;
      if (p.x < b.x1 - R || p.x > b.x2 + R || p.z < b.z1 - R || p.z > b.z2 + R) continue;
      const cx = clamp(p.x, b.x1, b.x2), cz = clamp(p.z, b.z1, b.z2);
      const dx = p.x - cx, dz = p.z - cz, d2 = dx * dx + dz * dz;
      if (d2 < R * R) {
        if (d2 > 1e-9) { const d = Math.sqrt(d2); p.x += dx / d * (R - d); p.z += dz / d * (R - d); }
        else {
          const l = p.x - b.x1, r = b.x2 - p.x, t = p.z - b.z1, bt = b.z2 - p.z, m = Math.min(l, r, t, bt);
          if (m === l) p.x = b.x1 - R; else if (m === r) p.x = b.x2 + R; else if (m === t) p.z = b.z1 - R; else p.z = b.z2 + R;
        }
      }
    }
  }
  function floorAt(x, z, ref) {
    let best = null, bd = 1e9;
    for (const c of house.floorCandidates(x, z)) { const d = Math.abs(c - ref); if (d <= 0.4 && d < bd) { bd = d; best = c; } }
    return best;
  }
  function tryMove(dx, dz) {
    for (const [mx, mz] of [[dx, dz], [dx, 0], [0, dz]]) {
      if (!mx && !mz) continue;
      const p = { x: player.x + mx, z: player.z + mz, y: player.fy };
      resolve(p);
      const fy = floorAt(p.x, p.z, player.fy);
      if (around && around.blocked(p.x, p.z) && !around.blocked(player.x, player.z)) continue;      // bahçe duvarından geçilmez
      if (fy !== null) { player.x = p.x; player.z = p.z; player.fy = fy; return; }
    }
  }
  function isFree(x, z, y) { const p = { x, z, y }; resolve(p); return Math.hypot(p.x - x, p.z - z) < 1e-4 && floorAt(x, z, y) !== null && !around?.blocked(x, z); }

  function updateTour(dt) {
    let f = 0, s = 0;
    if (keys.has('KeyW') || keys.has('ArrowUp')) f += 1; if (keys.has('KeyS') || keys.has('ArrowDown')) f -= 1;
    if (keys.has('KeyD')) s += 1; if (keys.has('KeyA')) s -= 1;
    const want = (keys.has('ArrowLeft') || keys.has('KeyQ') ? 1.5 : 0) - (keys.has('ArrowRight') || keys.has('KeyE') ? 1.5 : 0);
    turn += (want - turn) * (1 - Math.exp(-dt * 12)); view.tYaw += turn * dt;      // tuşla dönüş yumuşak başlar ve biter
    if (view.spin) { view.tYaw += view.spin * dt; view.spin *= Math.exp(-dt * 4.5); if (Math.abs(view.spin) < 0.03) view.spin = 0; }
    view.yaw = view.tYaw; view.pitch = view.tPitch;                                // fareyle bakış gecikmesizdir
    f += joy.y; s += joy.x;
    const manual = Math.abs(f) + Math.abs(s) > 0.05;
    if (manual) walkTarget = null;
    const fast = keys.has('ShiftLeft') || keys.has('ShiftRight');
    const fx = -Math.sin(view.yaw), fz = -Math.cos(view.yaw), rx = Math.cos(view.yaw), rz = -Math.sin(view.yaw);
    let dx = 0, dz = 0; const maxSp = fast ? RUN : WALK;
    if (manual) {
      const l = Math.hypot(f, s); if (l > 1) { f /= l; s /= l; }
      if (f < 0) f *= 0.8;            // geri geri yürüyüş biraz daha yavaştır
      s *= 0.9;
      dx = fx * f + rx * s; dz = fz * f + rz * s;
    }
    else if (walkTarget) {
      const ex = walkTarget.x - player.x, ez = walkTarget.z - player.z, d = Math.hypot(ex, ez);
      if (d < 0.08) walkTarget = null; else { const k = Math.min(1, Math.sqrt(2 * 3 * d) / maxSp); dx = ex / d * k; dz = ez / d * k; }
    }
    // sabit ivme: ~0.25 s'de yürüme hızına çıkar, ~0.2 s'de durur (kayarak durma yok)
    const ax = dx * maxSp - vel.x, az = dz * maxSp - vel.z, need = Math.hypot(ax, az), can = ((dx || dz) ? 5 : 6.5) * dt, k = need > can ? can / need : 1;
    vel.x += ax * k; vel.z += az * k;
    const ox = player.x, oz = player.z, n = Math.max(1, Math.ceil(dt / 0.025));    // yavaş karede yol küçük parçalarla alınır: duvardan geçilmez
    for (let i = 0; i < n; i++) tryMove(vel.x * dt / n, vel.z * dt / n);
    const moved = Math.hypot(player.x - ox, player.z - oz);
    if (moved < Math.hypot(vel.x, vel.z) * dt * 0.3) { vel.x *= 0.5; vel.z *= 0.5; }
    if (walkTarget) { if (moved < 0.15 * dt) { stuckT += dt; if (stuckT > 0.35) walkTarget = null; } else stuckT = 0; }
    // adım: hızla uzayan adım boyu, adım başına bir hafif iniş-çıkış ve iki adımda bir belli belirsiz yana ağırlık verme
    const sp = moved / Math.max(dt, 1e-4);
    bob = (bob + moved / (0.35 + 0.25 * Math.max(sp, 0.6)) * Math.PI) % (Math.PI * 2);
    bobAmp += (Math.min(1.3, sp / WALK) - bobAmp) * (1 - Math.exp(-dt * (sp > 0.05 ? 7 : 12)));
    if (sp < 0.02 && bobAmp < 0.05) bobAmp = 0;
    const lift = (0.5 - 0.5 * Math.cos(bob * 2)) * 0.012 * bobAmp, sway = Math.sin(bob) * 0.005 * bobAmp;
    if (site && isOutdoors() !== outdoors) { outdoors = !outdoors; setShadowSpan(outdoors ? 60 : span); }
    player.y += (player.fy - player.y) * (1 - Math.exp(-dt * 7));
    camera.position.set(player.x + rx * sway, player.y + EYE - lift, player.z + rz * sway);
    camera.rotation.set(view.pitch, view.yaw, 0, 'YXZ');
    if (walkTarget) { cursor.visible = true; cursor.position.set(walkTarget.x, player.fy + 0.012, walkTarget.z); }
  }
  function updateOrbit(dt) {
    if (orbit.auto) orbit.theta += dt * 0.1;
    if (!ptrs.size) { orbit.theta += orbit.vT; orbit.phi = clamp(orbit.phi + orbit.vP, 0.12, arsa ? 1.2 : 1.5); const k = Math.exp(-dt * 5); orbit.vT *= k; orbit.vP *= k; }
    if (keys.size) {                                 // klavyeyle uçma: uzaktayken hızlı, yakındayken yavaş
      const on = (...k) => (k.some(c => keys.has(c)) ? 1 : 0), v = orbit.r * 0.55 * dt / (2 * orbit.r * Math.tan(camera.fov * Math.PI / 360) / innerHeight);
      const px = on('KeyD', 'ArrowRight') - on('KeyA', 'ArrowLeft'), pz = on('KeyW', 'ArrowUp') - on('KeyS', 'ArrowDown');
      if (px || pz) panBy(-px * v, pz * v * Math.max(0.35, Math.cos(orbit.phi)));
      orbit.theta += (on('KeyE') - on('KeyQ')) * dt * 0.9;
    }
    const { theta, phi, r, target } = orbit;
    target.y = 1.5 + shown * FH * 0.5;
    camera.position.set(target.x - r * Math.sin(phi) * Math.sin(theta), Math.max(1.2, target.y + r * Math.cos(phi)), target.z + r * Math.sin(phi) * Math.cos(theta));
    camera.lookAt(target);
  }
  const v3 = new THREE.Vector3();
  function updateLabels() {
    for (const L of labelEls) {
      if (mode !== 'maket' || (L.street ? !arsa : arsa || L.l !== shown)) { L.el.style.display = 'none'; continue; }
      v3.copy(L.pos).project(camera);
      if (v3.z > 1) { L.el.style.display = 'none'; continue; }
      L.el.style.display = 'block';
      L.el.style.left = ((v3.x + 1) / 2 * innerWidth) + 'px'; L.el.style.top = ((1 - v3.y) / 2 * innerHeight) + 'px';
    }
  }

  // kendini denetle: giriş noktaları
  const blocked = spots.filter(s => !s.sep && !isFree(s.p[0], s.p[1], s.y)).map(s => s.n);
  if (blocked.length) console.warn('Engelli giriş noktaları (yakın boş noktaya kaydırılacak):', blocked.join(', '));

  const onResize = () => { renderer.setSize(innerWidth, innerHeight); if (composer) composer.setSize(innerWidth, innerHeight); updateFov(); topRow(); dirty = true; };
  const draw = () => (composer ? composer.render() : renderer.render(scene, camera));

  // turda görünmeyen katın eşyası çizilmez (merdivendeyken iki kat da görünür); gölge tüm eşyayla hesaplanır
  function cullFurniture(all = mode !== 'tour' || renderer.shadowMap.needsUpdate) {
    levels.forEach((g, i) => { const fg = g.userData.furn; if (fg) fg.visible = all || Math.abs(player.y - i * FH) < FH * 0.9; });
  }
  const boxes = new Map();
  function roomBox(li, id) {
    const key = li + '|' + id; if (boxes.has(key)) return boxes.get(key);
    const L = house.info[li], b = new THREE.Box3();
    if (id >= 0) for (let i = 0; i < L.W * L.Hh; i++) if (L.f.roomId[i] === id) { const x = L.wx(i % L.W), z = L.wz((i / L.W) | 0); if (x < b.min.x) b.min.x = x; if (x > b.max.x) b.max.x = x; if (z < b.min.z) b.min.z = z; if (z > b.max.z) b.max.z = z; }
    b.min.y = li * FH - 0.02; b.max.y = li * FH + model.clearHeight + 0.02; b.min.x -= 0.02; b.min.z -= 0.02; b.max.x += 0.04; b.max.z += 0.04; boxes.set(key, b); return b;
  }
  function updateReflection() {
    if (mode !== 'tour') return;
    const li = Math.max(0, Math.min(N - 1, Math.round(player.fy / FH))), L = house.info[li], c = L.cellAt(player.x, player.z), id = c < 0 ? -1 : L.f.roomId[c], key = li + '|' + id;
    if (key !== room.key && room.face < 0) {
      const lamp = house.lampSpots.find(l => l.l === li && l.room === id);
      room.key = key; room.face = 0; room.box = roomBox(li, id); room.cam.position.set(lamp ? lamp.x : player.x, li * FH + 1.5, lamp ? lamp.z : player.z); room.cam.updateMatrixWorld(true);
      if (room.cam.coordinateSystem !== renderer.coordinateSystem) { room.cam.coordinateSystem = renderer.coordinateSystem; room.cam.updateCoordinateSystem(); }
    }
    if (room.face < 0) return;
    const cur = cursor.visible; cursor.visible = false;
    renderer.setRenderTarget(room.rt, room.face); renderer.clear(); renderer.render(scene, room.cam.children[room.face]); renderer.setRenderTarget(null);
    cursor.visible = cur;
    if (++room.face < 6) return;
    const next = pmrem.fromCubemap(room.rt.texture); scene.environment = next.texture; room.env?.dispose(); room.env = next; room.face = -1; dirty = true;
    roomLight.pbPos.value.copy(room.cam.position); roomLight.pbMin.value.copy(room.box.min); roomLight.pbMax.value.copy(room.box.max);
  }
  // yalnızca görüntü değişince çiz: duran ekranda telefon ısınmaz, pil harcanmaz (2: bakış değişti, 1: yalnızca sahne)
  const seen = new Float64Array(12);
  function changed() {
    const c = camera, now = [c.position.x, c.position.y, c.position.z, c.quaternion.x, c.quaternion.y, c.quaternion.z, c.quaternion.w, c.fov, c.aspect, +cursor.visible, cursor.position.x, cursor.position.z];
    let diff = dirty ? 1 : 0; dirty = false;
    for (let i = 0; i < 12; i++) if (Math.abs(now[i] - seen[i]) > 1e-5) { diff = 2; seen[i] = now[i]; }
    return diff;
  }
  // Hareket ederken akıcılık, dururken görüntü önce gelir: cihaz yetişemiyorsa hareketli karelerde önce köşe gölgesi,
  // sonra çözünürlük düşer; bakış durunca tek kare tam kalitede çizilir.
  const speed = { pr: maxPR, ao: true, retry: 1, sum: 0, n: 0, good: 0, warm: 6, sharp: true };
  function quality(sharp) {
    speed.sharp = sharp; const pr = sharp ? maxPR : speed.pr;
    gtao?.show(sharp || speed.ao);
    if (Math.abs(renderer.getPixelRatio() - pr) > 1e-3) { renderer.setPixelRatio(pr); if (composer) composer.setPixelRatio(pr); }
  }
  function adapt(ms) {
    if (ms > 250) { speed.sum = speed.n = 0; return; }      // sekme arka plandaydı
    if (speed.warm > 0) { speed.warm--; return; }           // hazırlık ve kalite değişimi kareleri sayılmaz
    speed.sum += ms;
    if (++speed.n < 24 && !(speed.n >= 6 && speed.sum > speed.n * 40)) return;
    const avg = speed.sum / speed.n; speed.sum = speed.n = 0;
    if (avg > 29) {
      speed.good = 0;
      if (gtao && speed.ao) speed.ao = false; else if (speed.pr > 0.65) speed.pr = Math.max(0.65, speed.pr * clamp(Math.sqrt(26 / avg), 0.7, 0.95)); else return;
    } else if (avg < 20 && ++speed.good >= 5) {
      speed.good = 0;
      if (speed.pr < maxPR) speed.pr = Math.min(maxPR, speed.pr * 1.08); else if (!speed.ao && speed.retry-- > 0) speed.ao = true; else return;
    } else return;
    speed.warm = 2; quality(false);
  }
  addEventListener('resize', onResize);
  // ekran kartı sürücüsü çizimi düşürürse (uyku, sürücü güncellemesi, aşırı yük) sahne baştan kurulur
  renderer.domElement.addEventListener('webglcontextrestored', () => { if (alive) setTimeout(() => alive && api.onLost?.(), 0); });
  let last = performance.now(), raf = 0, alive = true, drew = false, still = 0;
  function frame(t) {
    if (!alive) return;
    if (photo) { raf = requestAnimationFrame(frame); return; }
    const gap = t - last, dt = Math.min(0.12, gap / 1000); last = t;
    if (mode === 'tour') updateTour(dt); else updateOrbit(dt);
    updateLight(dt); updateReflection();
    const ch = changed();
    if (ch === 2) still = 0; else still += gap;
    const settle = !speed.sharp && still > 160;
    if (ch === 2 && speed.sharp) { quality(false); speed.warm = Math.max(speed.warm, 2); }
    if (settle) quality(true);
    // iki ardışık hareketli çizim arasındaki süre ölçülür; duran ekranın boş kareleri sayılmaz
    if (ch || settle) { if (drew && ch === 2) adapt(gap); cullFurniture(); updateLabels(); draw(); drew = ch === 2; } else drew = false;
    raf = requestAnimationFrame(frame);
  }
  try { bake = startLightBake(house, { floorHeight: FH, clearHeight: model.clearHeight, light: isTouch, onReady: () => { room.key = ''; dirty = true; } }); } catch (e) { console.warn('Işık hesabı başlatılamadı:', e); }
  setTime(15); setMode('maket');
  if (site) {
    const say = t => { $('v-credit').textContent = t; };
    $('bArsa').style.display = $('v-date').style.display = '';
    camera.far = 9000; sky.scale.setScalar(12000); scene.fog.near = 750; scene.fog.far = 3000;
    dayRange(); showSite(); say('Harita yükleniyor…');
    let kind = 'harita', note = '';
    const credit = () => say((kind === 'uydu' ? IMAGERY.credit + ' · ' : '') + OSM_CREDIT + note);
    const swap = $('bZemin').onclick = async () => {
      const b = $('bZemin'), next = kind === 'uydu' ? 'harita' : 'uydu'; b.disabled = true; say('Zemin hazırlanıyor…');
      const known = around.ground.length;
      try { await around.setGround(next); kind = next; note = ''; const add = around.ground.slice(known); floorMeshes.push(...add); rayTargets.push(...add); } catch (e) { console.warn('Uydu görüntüsü:', e); note = ' · Uydu görüntüsü alınamadı'; }
      if (!alive) return; b.disabled = false; b.textContent = kind === 'uydu' ? '🗺 Haritaya dön' : '🛰 Uydu görüntüsü'; credit(); refreshShadow();
    };
    (async () => {
      try {
        around = await buildSite(house, site, studio, { light: isTouch, exposure: renderer.toneMappingExposure }); if (!alive) { around.dispose(); return; }
        house.out.add(around.group); floorMeshes.push(...around.ground); rayTargets.push(...around.ground);
        for (const q of around.streets) { const el = document.createElement('div'); el.className = 'label street'; el.textContent = q.n; $('v-labels').appendChild(el); labelEls.push({ el, street: true, pos: new THREE.Vector3(q.x, 0.2, q.z) }); }
        $('bZemin').style.display = ''; topRow(); refreshShadow(); await swap();       // açılışta uydu; alınamazsa harita zemini kalır
      } catch (e) { console.warn('Çevre kurulamadı:', e); if (alive) say('Harita alınamadı; ev çimenlikte gösteriliyor.'); }
    })();
  }
  raf = requestAnimationFrame(frame);

  const api = {
    house, scene, camera, renderer, player, view, vel, orbit, spots, teleport, setMode, floorAt, tryMove, isFree, updateTour, pickFloor, keys, draw, setTime, gtao, speed, get bake() { return bake; },
    takePhoto, get photo() { return photo; }, get mode() { return mode; }, set walkTarget(v) { walkTarget = v; },
    onBack: null, onLost: null, showSite, get around() { return around; },
    dispose() {
      alive = false; cancelAnimationFrame(raf); clearTimeout(relock);
      photo?.close(); photoMod?.disposePhoto(); around?.dispose(); bake?.dispose(); dome?.dispose();
      document.removeEventListener('pointerlockchange', onLockChange);
      if (document.pointerLockElement === cv) document.exitPointerLock();
      removeEventListener('keydown', onKeyDown); removeEventListener('keyup', onKeyUp); removeEventListener('blur', onBlur); removeEventListener('resize', onResize);
      scene.traverse(o => { if (o.geometry) o.geometry.dispose(); });
      if (composer) { composer.renderTarget1.dispose(); composer.renderTarget2.dispose(); gtao.beautyRenderTarget.dispose(); }
      room.env?.dispose(); room.rt.dispose(); pmrem.dispose(); renderer.dispose(); host.innerHTML = '';
    }
  };
  $('bBack').onclick = () => api.onBack && api.onBack();
  return api;
}

/** Yansıma ve dolaylı ışık için aydınlık, pencereli bir oda (krom, ayna ve cam bunu yansıtır). */
function brightRoom() {
  const s = new THREE.Scene(), W = 8, H = 4;
  const c = (hex, k) => new THREE.MeshBasicMaterial({ color: new THREE.Color(hex).multiplyScalar(k), side: THREE.BackSide });
  const wall = c(0xf2ede4, 0.95), dim = c(0xe9e4da, 0.75);
  s.add(new THREE.Mesh(new THREE.BoxGeometry(W, H, W), [wall, dim, c(0xffffff, 1.15), c(0xd9cbb6, 0.72), wall, dim]));
  const panel = (w, h, x, y, z, ry, k) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(0xf4f8ff).multiplyScalar(k), side: THREE.DoubleSide })); m.position.set(x, y, z); m.rotation.y = ry; s.add(m); };
  panel(2.4, 2.2, 3.95, 0.3, -0.8, Math.PI / 2, 5); panel(1.6, 1.6, -1.5, 0.4, -3.95, 0, 4); panel(1.4, 1.6, 1.8, 0.4, 3.95, 0, 3);
  return s;
}
function escapeHtml(s) { return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
