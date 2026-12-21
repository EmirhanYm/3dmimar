// 3D görüntüleyici: maket (yörünge) ve tur (birinci şahıs yürüyüş) kipleri.
// Yürüme fiziği elle kurulan turdan alındı: 1.35 m/s yürüyüş, ivmelenme, adım salınımı, omuz yarıçapı 0.22 m.
import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { buildHouse } from './house3d.js';
import { RES } from './analyze.js';

const EYE = 1.6, WALK = 1.35, RUN = 2.5, R = 0.22;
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
  </div>
  <div class="hud" id="v-rooms"></div>
  <div class="hud" id="v-bottom">
    <div class="panel">☀ Saat <input id="v-time" type="range" min="7" max="19" step="0.1" value="15"><span id="v-tval">15:00</span></div>
    <div class="panel" id="v-help"></div>
  </div>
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
  scene.environment = pmrem.fromScene(brightRoom(), 0.03).texture;
  const camera = new THREE.PerspectiveCamera(55, innerWidth / innerHeight, 0.05, 900);

  // gökyüzü: güneşin yerine göre renk değiştiren atmosfer (pencerelerden görünür)
  const sky = new Sky(); sky.scale.setScalar(800); sky.userData.noAO = true;
  Object.assign(sky.material.uniforms.turbidity, { value: 4 });
  sky.material.uniforms.rayleigh.value = 1.2; sky.material.uniforms.mieCoefficient.value = 0.004; sky.material.uniforms.mieDirectionalG.value = 0.82;
  scene.add(sky);

  // son işlem: ortam gölgelemesi (köşeler, eşya altları, duvar dipleri), yumuşak kenar, ton eşleme
  const useFx = !isTouch;
  let composer = null, gtao = null;
  if (useFx) {
    const rt = new THREE.WebGLRenderTarget(innerWidth, innerHeight, { type: THREE.HalfFloatType, samples: 4 });
    composer = new EffectComposer(renderer, rt);
    composer.setPixelRatio(renderer.getPixelRatio()); composer.setSize(innerWidth, innerHeight);
    composer.addPass(new RenderPass(scene, camera));
    gtao = new GTAOPass(scene, camera, innerWidth, innerHeight);
    gtao.blendIntensity = 0.75;                     // köşe gölgesinin bir kısmı modellerde ve zeminde zaten hazır
    gtao.updateGtaoMaterial({ radius: 0.45, distanceExponent: 1.6, thickness: 1.2, scale: 1.0, samples: 16 });
    gtao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 6, rings: 2, samples: 16 });
    // saydam camlar ve gökyüzü gölgelemeye katılmaz (yoksa pencere önlerinde lekeler oluşur)
    const ov = gtao.overrideVisibility.bind(gtao);
    gtao.overrideVisibility = function () { ov(); this.scene.traverse(o => { if (o.userData.noAO || (o.material && o.material.transparent)) o.visible = false; }); };
    composer.addPass(gtao);
    composer.addPass(new OutputPass());
  }

  const house = buildHouse(model, { light: isTouch });
  scene.add(house.root);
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
  const SKY_LOW = new THREE.Color(0xf4b98c), SKY_HIGH = new THREE.Color(0x9ccdf2), SUN_LOW = new THREE.Color(0xff9d5c), SUN_HIGH = new THREE.Color(0xfff3e0);
  let dirty = true;                                 // sahnede kamera dışında bir şey değişti: yeniden çiz
  const refreshShadow = () => { renderer.shadowMap.needsUpdate = true; dirty = true; };
  function setTime(h) {
    refreshShadow();
    const a = (h - 6) / 14 * Math.PI, el = Math.max(0.1, 1.15 * Math.sin(a));
    const dir = new THREE.Vector3(Math.cos(a) * Math.cos(el), Math.sin(el), Math.sin(a) * Math.cos(el));
    sun.position.copy(TARGET).addScaledVector(dir, 50);
    const k = Math.min(1, Math.max(0, (Math.sin(el) - 0.1) / 0.55));
    sun.color.copy(SUN_LOW).lerp(SUN_HIGH, k); sun.intensity = 2.2 + 1.8 * k;
    sky.material.uniforms.sunPosition.value.copy(dir);
    const skyC = SKY_LOW.clone().lerp(SKY_HIGH, k);
    hemi.color.copy(skyC).lerp(new THREE.Color(0xffffff), 0.6); hemi.intensity = 0.95 + 0.6 * k;
    scene.fog.color.copy(skyC).lerp(new THREE.Color(0xffffff), 0.45);
    const hh = Math.floor(h), mm = Math.round((h - hh) * 60) % 60;
    $('v-tval').textContent = String(hh).padStart(2, '0') + ':' + String(mm).padStart(2, '0');
  }

  // ── durum
  const player = { x: 0, z: 0, y: 0, fy: 0 };
  const view = { yaw: 0, pitch: 0, tYaw: 0, tPitch: 0 };
  const vel = { x: 0, z: 0 };
  const orbit = { theta: -0.75, phi: 0.95, r: Math.max(18, span * 2.1), auto: true, target: TARGET.clone(), vT: 0, vP: 0 };
  let mode = 'maket', walkTarget = null, stuckT = 0, bob = 0, bobAmp = 0, shown = N - 1, roofOn = false;

  function updateFov() {
    const asp = innerWidth / innerHeight;
    const v = h => 2 * Math.atan(Math.tan(h * Math.PI / 360) / asp) * 180 / Math.PI;
    // tur: dikey açı ~66° (tavan ve zemin birlikte görünür, oda ferah durur); geniş ekranda yatay açı 100°'yi aşmaz (balık gözü olmasın)
    camera.fov = mode === 'tour' ? Math.min(asp < 1 ? 80 : 66, v(100)) : clamp(v(60), 42, 72);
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
    lvlBtns.forEach((b, i) => b.classList.toggle('on', i === shown));
    $('bCati').classList.toggle('on', roofOn);
  }
  function setHelp() {
    const lk = document.pointerLockElement === renderer.domElement;
    $('v-help').textContent = mode !== 'tour' ? isTouch ? 'Sürükle: döndür · Çimdik: yakınlaş' : 'Sürükle: döndür · Space + fare: kaydır · Tekerlek: yakınlaş'
      : isTouch ? 'Joystick: yürü · Sürükle: etrafa bak · Zemine dokun: oraya yürü'
      : lk ? 'Fare: etrafa bak · W A S D: yürü · Shift: hızlı · Tıkla: nişangâha yürü · Esc: imleci göster'
      : 'Ekrana tıkla: imleci gizle ve fareyle bak · W A S D: yürü · Shift: hızlı';
  }
  function setMode(m) {
    mode = m; setPan(false);
    $('bMaket').classList.toggle('on', m === 'maket'); $('bTur').classList.toggle('on', m === 'tour');
    $('v-rooms').style.display = m === 'tour' ? 'flex' : 'none';
    $('v-levels').style.display = $('bCati').style.display = m === 'maket' ? '' : 'none';
    $('v-joy').style.display = (m === 'tour' && isTouch) ? 'block' : 'none';
    if (m !== 'tour' && document.pointerLockElement === renderer.domElement) document.exitPointerLock();
    setHelp();
    cursor.visible = false;
    applyVisibility(); updateFov();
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
      view.yaw = view.tYaw = bv.yaw; view.pitch = view.tPitch = -0.08;
      return;
    }
    const [x, z] = freeNear(s.p[0], s.p[1], s.y);
    player.x = x; player.z = z; player.y = player.fy = s.y;
    vel.x = vel.z = 0; walkTarget = null;
    const dx = s.t[0] - x, dz = s.t[1] - z;
    view.yaw = view.tYaw = Math.atan2(-dx, -dz); view.pitch = view.tPitch = 0;   // göz hizası düz: duvarlar dik durur (mimari fotoğraf gibi)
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
  $('bMaket').onclick = () => { setMode('maket'); orbit.auto = true; orbit.target.copy(TARGET); };
  $('bTur').onclick = () => { if (firstSpot) { teleport(firstSpot); setTimeout(lockLook, 260); } };
  $('bCati').onclick = () => { roofOn = !roofOn; if (roofOn) shown = N - 1; applyVisibility(); };
  $('v-time').oninput = e => setTime(parseFloat(e.target.value));

  // oda etiketleri
  const labelEls = [];
  for (const L of labels) if (!L.small) {
    const el = document.createElement('div'); el.className = 'label';
    el.innerHTML = `${escapeHtml(L.n)}${L.a != null ? `<small>${L.a.toFixed(2).replace('.', ',')} m²</small>` : ''}`;
    $('v-labels').appendChild(el);
    labelEls.push({ el, l: L.l, pos: new THREE.Vector3(...L.pos) });
  }

  // tıkla-yürü imleci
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
  const keys = new Set();
  // makette Space basılıyken fare planı kaydırır (AutoCAD'deki pan gibi); orta tuşla sürüklemek de aynı işi yapar
  const pan = { on: false, x: null, y: null };
  const setPan = on => { if (pan.on === on) return; pan.on = on; pan.x = null; renderer.domElement.style.cursor = on ? 'grab' : ''; if (on) { orbit.auto = false; orbit.vT = orbit.vP = 0; } };
  const onKeyDown = e => {
    if (e.target.closest && e.target.closest('input:not([type=range])')) return;
    if (e.code === 'Space' && mode === 'maket') { e.preventDefault(); if (document.activeElement !== document.body) document.activeElement.blur(); setPan(true); return; }
    if (!e.target.closest || !e.target.closest('input')) keys.add(e.code);
  };
  const onKeyUp = e => { keys.delete(e.code); if (e.code === 'Space') { if (pan.on) e.preventDefault(); setPan(false); } };
  const onBlur = () => { keys.clear(); setPan(false); };
  // imlecin altındaki nokta imleçle birlikte gider: ekran pikseli, hedef uzaklığındaki metreye çevrilir
  function panBy(dx, dy) {
    const k = 2 * orbit.r * Math.tan(camera.fov * Math.PI / 360) / innerHeight, c = Math.cos(orbit.theta), s = Math.sin(orbit.theta), up = dy * k / Math.max(0.35, Math.cos(orbit.phi));
    orbit.target.x += -dx * k * c - up * -s; orbit.target.z += -dx * k * s - up * c;
    const m = span + 6; orbit.target.x = clamp(orbit.target.x, TARGET.x - m, TARGET.x + m); orbit.target.z = clamp(orbit.target.z, TARGET.z - m, TARGET.z + m);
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
    ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, t: performance.now() });
    if (mode === 'maket') { orbit.auto = false; orbit.vT = orbit.vP = 0; }
    if (ptrs.size === 2) { const [a, b] = [...ptrs.values()]; pinch0 = Math.hypot(a.x - b.x, a.y - b.y); }
  });
  // turda fare (oyunlardaki gibi): imleç kilitlenir ve gizlenir, fareyi oynatınca bakış döner, ekran kenarı sınır olmaz.
  // Tıklama: ekranın ortasındaki nişangâhın gösterdiği yere yürür. Esc: imleç geri gelir (düğmeler için).
  // Kilit yoksa (Esc sonrası) fare yine tıklamadan bakış döndürür ama imleç görünür; bir tıklama kilidi geri açar.
  const mouseLook = { edge: 0, inside: false };
  const LOOK = 0.0011;                                         // rad / piksel (eskisinin ~yarısı)
  const locked = () => document.pointerLockElement === cv;
  const lockLook = () => { if (!isTouch && mode === 'tour' && !locked() && cv.requestPointerLock) { try { const r = cv.requestPointerLock(); if (r && r.catch) r.catch(() => {}); } catch (_) {} } };
  const onLockChange = () => {
    host.classList.toggle('locked', locked());
    mouseLook.inside = false; mouseLook.edge = 0; cursor.visible = false;
    if (mode === 'tour' && !isTouch) setHelp();
  };
  document.addEventListener('pointerlockchange', onLockChange);
  cv.addEventListener('pointermove', e => {
    const p = ptrs.get(e.pointerId);
    if (mode === 'tour' && e.pointerType === 'mouse') {
      const mx = clamp(e.movementX || 0, -60, 60), my = clamp(e.movementY || 0, -60, 60);
      if (locked() || mouseLook.inside) { view.tYaw -= mx * LOOK; view.tPitch = clamp(view.tPitch - my * LOOK, -1.15, 1.15); }
      mouseLook.inside = true;
      if (locked()) { mouseLook.edge = 0; cursor.visible = false; return; }
      const r = cv.getBoundingClientRect(), u = (e.clientX - r.left) / r.width, zone = 0.05;
      mouseLook.edge = u < zone ? (zone - u) / zone : u > 1 - zone ? -(u - (1 - zone)) / zone : 0;
      if (!p) { const pt = pickFloor(e.clientX, e.clientY); cursor.visible = !!pt; if (pt) cursor.position.set(pt.x, pt.y + 0.012, pt.z); }
      else { p.x = e.clientX; p.y = e.clientY; cursor.visible = false; }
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
      if (ptrs.size === 2) { const [a, b] = [...ptrs.values()]; const d = Math.hypot(a.x - b.x, a.y - b.y); orbit.r = clamp(orbit.r * pinch0 / d, 6, 90); pinch0 = d; }
      else { orbit.vT = -dx * 0.006; orbit.vP = -dy * 0.005; orbit.theta += orbit.vT; orbit.phi = clamp(orbit.phi + orbit.vP, 0.12, 1.5); }
    } else if (ptrs.size === 1) {
      const k = (camera.fov * Math.PI / 180) / innerHeight;       // tut-çek: 1 piksel = 1 piksel
      view.tYaw += dx * k; view.tPitch = clamp(view.tPitch + dy * k, -1.15, 1.15);
      cursor.visible = false;
    }
  });
  cv.addEventListener('pointerup', e => {
    if (pan.mid && e.button === 1) { pan.mid = false; setPan(false); }
    const p = ptrs.get(e.pointerId); ptrs.delete(e.pointerId);
    if (!p || mode !== 'tour') return;
    const moved = Math.hypot(e.clientX - p.sx, e.clientY - p.sy), dt = performance.now() - p.t;
    if (moved < 7 && dt < 400) {
      if (e.pointerType === 'mouse' && !locked()) { lockLook(); return; }          // ilk tıklama: imleci gizle
      const cx = locked() ? innerWidth / 2 : e.clientX, cy = locked() ? innerHeight / 2 : e.clientY;
      const pt = pickFloor(cx, cy); if (pt) walkTarget = { x: pt.x, z: pt.z };
    }
  });
  cv.addEventListener('pointercancel', e => ptrs.delete(e.pointerId));
  cv.addEventListener('pointerleave', () => { cursor.visible = false; mouseLook.inside = false; mouseLook.edge = 0; });
  addEventListener('blur', () => { mouseLook.inside = false; mouseLook.edge = 0; });
  cv.addEventListener('wheel', e => { if (mode === 'maket') { orbit.r = clamp(orbit.r * (1 + e.deltaY * 0.001), 6, 90); e.preventDefault(); } }, { passive: false });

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
      if (fy !== null) { player.x = p.x; player.z = p.z; player.fy = fy; return; }
    }
  }
  function isFree(x, z, y) { const p = { x, z, y }; resolve(p); return Math.hypot(p.x - x, p.z - z) < 1e-4 && floorAt(x, z, y) !== null; }

  function updateTour(dt) {
    let f = 0, s = 0;
    if (keys.has('KeyW') || keys.has('ArrowUp')) f += 1; if (keys.has('KeyS') || keys.has('ArrowDown')) f -= 1;
    if (keys.has('KeyD')) s += 1; if (keys.has('KeyA')) s -= 1;
    if (keys.has('ArrowLeft') || keys.has('KeyQ')) view.tYaw += 1.3 * dt;
    if (keys.has('ArrowRight') || keys.has('KeyE')) view.tYaw -= 1.3 * dt;
    if (mouseLook.edge) view.tYaw += mouseLook.edge * mouseLook.edge * Math.sign(mouseLook.edge) * 0.9 * dt;
    f += joy.y; s += joy.x;
    const manual = Math.abs(f) + Math.abs(s) > 0.05;
    if (manual) walkTarget = null;
    const fast = keys.has('ShiftLeft') || keys.has('ShiftRight');
    const fx = -Math.sin(view.yaw), fz = -Math.cos(view.yaw), rx = Math.cos(view.yaw), rz = -Math.sin(view.yaw);
    let dx = 0, dz = 0; const maxSp = fast ? RUN : WALK;
    if (manual) {
      const l = Math.hypot(f, s); if (l > 1) { f /= l; s /= l; }
      if (f < 0) f *= 0.6;            // geri geri ve yana yürüyüş insanda daha yavaştır
      s *= 0.7;
      dx = fx * f + rx * s; dz = fz * f + rz * s;
    }
    else if (walkTarget) {
      const ex = walkTarget.x - player.x, ez = walkTarget.z - player.z, d = Math.hypot(ex, ez);
      if (d < 0.08) walkTarget = null; else { const k = Math.min(1, d / 0.7); dx = ex / d * k; dz = ez / d * k; }
    }
    const a = 1 - Math.exp(-dt * ((dx || dz) ? 4.5 : 7));     // ~0.4 s'de hızlanır, ~0.3 s'de durur
    vel.x += (dx * maxSp - vel.x) * a; vel.z += (dz * maxSp - vel.z) * a;
    const ox = player.x, oz = player.z;
    tryMove(vel.x * dt, vel.z * dt);
    const moved = Math.hypot(player.x - ox, player.z - oz);
    if (moved < Math.hypot(vel.x, vel.z) * dt * 0.3) { vel.x *= 0.5; vel.z *= 0.5; }
    if (walkTarget) { if (moved < 0.15 * dt) { stuckT += dt; if (stuckT > 0.35) walkTarget = null; } else stuckT = 0; }
    // adım: yalnızca çok hafif dikey iniş-çıkış (adım başına bir yumuşak dalga, ~0.7 m adım boyu);
    // yana yalpalama ve kafa eğme yok. Dururken salınım yumuşakça sönümlenir.
    const sp = moved / Math.max(dt, 1e-4);
    bob = (bob + moved / 0.7 * Math.PI) % (Math.PI * 2);
    const target = Math.min(1, sp / WALK);
    bobAmp += (target - bobAmp) * (1 - Math.exp(-dt * 4));
    const lift = (0.5 - 0.5 * Math.cos(bob * 2)) * 0.009 * bobAmp;     // en fazla 9 mm
    const sm = 1 - Math.exp(-dt * 16);
    view.yaw += (view.tYaw - view.yaw) * sm; view.pitch += (view.tPitch - view.pitch) * sm;
    player.y += (player.fy - player.y) * (1 - Math.exp(-dt * 7));
    camera.position.set(player.x, player.y + EYE - lift, player.z);
    camera.rotation.set(view.pitch, view.yaw, 0, 'YXZ');
    if (walkTarget) { cursor.visible = true; cursor.position.set(walkTarget.x, player.fy + 0.012, walkTarget.z); }
  }
  function updateOrbit(dt) {
    if (orbit.auto) orbit.theta += dt * 0.1;
    if (!ptrs.size) { orbit.theta += orbit.vT; orbit.phi = clamp(orbit.phi + orbit.vP, 0.12, 1.5); const k = Math.exp(-dt * 5); orbit.vT *= k; orbit.vP *= k; }
    const { theta, phi, r, target } = orbit;
    target.y = 1.5 + shown * FH * 0.5;
    camera.position.set(target.x - r * Math.sin(phi) * Math.sin(theta), target.y + r * Math.cos(phi), target.z + r * Math.sin(phi) * Math.cos(theta));
    camera.lookAt(target);
  }
  const v3 = new THREE.Vector3();
  function updateLabels() {
    for (const L of labelEls) {
      if (mode !== 'maket' || L.l !== shown) { L.el.style.display = 'none'; continue; }
      v3.copy(L.pos).project(camera);
      if (v3.z > 1) { L.el.style.display = 'none'; continue; }
      L.el.style.display = 'block';
      L.el.style.left = ((v3.x + 1) / 2 * innerWidth) + 'px'; L.el.style.top = ((1 - v3.y) / 2 * innerHeight) + 'px';
    }
  }

  // kendini denetle: giriş noktaları
  const blocked = spots.filter(s => !s.sep && !isFree(s.p[0], s.p[1], s.y)).map(s => s.n);
  if (blocked.length) console.warn('Engelli giriş noktaları (yakın boş noktaya kaydırılacak):', blocked.join(', '));

  const onResize = () => { renderer.setSize(innerWidth, innerHeight); if (composer) composer.setSize(innerWidth, innerHeight); updateFov(); dirty = true; };
  const draw = () => (composer ? composer.render() : renderer.render(scene, camera));

  // turda görünmeyen katın eşyası çizilmez (merdivendeyken iki kat da görünür); gölge tüm eşyayla hesaplanır
  function cullFurniture() {
    const all = mode !== 'tour' || renderer.shadowMap.needsUpdate;
    levels.forEach((g, i) => { const fg = g.userData.furn; if (fg) fg.visible = all || Math.abs(player.y - i * FH) < FH * 0.9; });
  }
  // yalnızca görüntü değişince çiz: duran ekranda telefon ısınmaz, pil harcanmaz
  const seen = new Float64Array(12);
  function changed() {
    const c = camera, now = [c.position.x, c.position.y, c.position.z, c.quaternion.x, c.quaternion.y, c.quaternion.z, c.quaternion.w, c.fov, c.aspect, +cursor.visible, cursor.position.x, cursor.position.z];
    let diff = dirty; dirty = false;
    for (let i = 0; i < 12; i++) if (Math.abs(now[i] - seen[i]) > 1e-5) { diff = true; seen[i] = now[i]; }
    return diff;
  }
  // çözünürlüğü cihazın hızına uydur: kare süresi uzarsa düşür, rahatsa geri yükselt
  const speed = { pr: maxPR, cap: maxPR, sum: 0, n: 0, good: 0, warm: 20 };
  function setPR(pr) {
    speed.pr = pr; renderer.setPixelRatio(pr);
    if (composer) composer.setPixelRatio(pr);
    dirty = true;
  }
  function adapt(ms) {
    if (ms > 250) { speed.sum = speed.n = 0; return; }      // sekme arka plandaydı
    if (speed.warm > 0) { speed.warm--; return; }           // ilk kareler hazırlık yüzünden yavaştır
    speed.sum += ms;
    if (++speed.n < 24) return;
    const avg = speed.sum / speed.n; speed.sum = speed.n = 0;
    if (avg > 24 && speed.pr > 0.8) { speed.cap = speed.pr * 0.93; speed.good = 0; setPR(Math.max(0.8, speed.pr * 0.85)); }
    else if (avg < 18 && speed.pr < maxPR) {
      speed.good++;
      if (speed.pr < speed.cap - 0.01) { if (speed.good >= 5) { speed.good = 0; setPR(Math.min(speed.cap, speed.pr * 1.08)); } }
      else if (speed.good >= 25) speed.cap = Math.min(maxPR, speed.cap * 1.15);      // uzun süre rahatsa sınırı yeniden dene
    }
    else speed.good = 0;
  }
  addEventListener('resize', onResize);
  let last = performance.now(), raf = 0, alive = true, drew = false;
  function frame(t) {
    if (!alive) return;
    const gap = t - last, dt = Math.min(0.05, gap / 1000); last = t;
    if (mode === 'tour') updateTour(dt); else updateOrbit(dt);
    // iki ardışık çizim arasındaki süre ölçülür; duran ekranın boş kareleri sayılmaz
    if (changed()) { if (drew) adapt(gap); cullFurniture(); updateLabels(); draw(); drew = true; } else drew = false;
    raf = requestAnimationFrame(frame);
  }
  setTime(15); setMode('maket');
  raf = requestAnimationFrame(frame);

  const api = {
    house, scene, camera, renderer, player, view, vel, orbit, spots, teleport, setMode, floorAt, tryMove, isFree, updateTour, pickFloor, keys, draw, setTime, gtao, speed,
    get mode() { return mode; }, set walkTarget(v) { walkTarget = v; },
    onBack: null,
    dispose() {
      alive = false; cancelAnimationFrame(raf);
      document.removeEventListener('pointerlockchange', onLockChange);
      if (document.pointerLockElement === cv) document.exitPointerLock();
      removeEventListener('keydown', onKeyDown); removeEventListener('keyup', onKeyUp); removeEventListener('blur', onBlur); removeEventListener('resize', onResize);
      scene.traverse(o => { if (o.geometry) o.geometry.dispose(); });
      if (composer) { composer.renderTarget1.dispose(); composer.renderTarget2.dispose(); gtao.dispose(); }
      renderer.dispose(); pmrem.dispose(); host.innerHTML = '';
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
