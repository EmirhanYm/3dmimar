// Fotoğraf için sahne: turdaki evin aynısı, ama ışık hazır gölgelerle değil hesapla bulunur.
// Gök, turdaki Sky gölgelendiricisinden HDR dokuya çizilir; lambalar gerçek ışık kaynağı olur.
import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { ShapedAreaLight } from 'three-gpu-pathtracer';

const LAMP = { color: 0xffe2b8, power: 4.5, size: 0.36 };
const LEAF = /yaprak/;                                   // yapraklarda köşe rengi gölge değil ton taşır
const isVisible = o => { for (let p = o; p; p = p.parent) if (!p.visible) return false; return true; };

function atmosphere(sky) {
  const src = sky.material, swap = (s, a, b) => { if (!s.includes(a)) throw new Error('Gök gölgelendiricisi beklenenden farklı: ' + a); return s.replace(a, b); };
  let vs = swap(src.vertexShader, 'varying vec3 vWorldPosition;', 'varying vec3 vWorldPosition; varying vec2 vUv;');
  vs = swap(vs, 'gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );', 'vUv = uv; gl_Position = vec4( position.xy, 0.0, 1.0 );');
  vs = swap(vs, 'gl_Position.z = gl_Position.w;', '');
  let fs = swap(src.fragmentShader, 'varying vec3 vWorldPosition;', 'varying vec3 vWorldPosition; varying vec2 vUv;');
  fs = swap(fs, 'vec3 direction = normalize( vWorldPosition - cameraPosition );',
    'float aa = ( vUv.x - 0.5 ) * 2.0 * pi, bb = ( vUv.y - 0.5 ) * pi; vec3 direction = vec3( cos( bb ) * cos( aa ), sin( bb ), cos( bb ) * sin( aa ) );');
  fs = swap(fs, 'L0 += ( vSunE * 19000.0 * Fex ) * sundisk;', '');
  fs = fs.replace('#include <tonemapping_fragment>', '').replace('#include <colorspace_fragment>', '');
  return new THREE.ShaderMaterial({ uniforms: THREE.UniformsUtils.clone(src.uniforms), vertexShader: vs, fragmentShader: fs, depthTest: false, depthWrite: false });
}
/** Göğü eş dikdörtgen (equirect) HDR dokuya çizer: turda bahçe fotoğrafı (look.js) görünüyorsa odur, yoksa atmosfer. Güneş diski çizilmez: güneş ayrı ışıktır, iki kez sayılmasın. */
function skyTexture(renderer, sky, w = 1024, h = 512) {
  const mat = sky.userData.photoSky ? sky.userData.photoSky() : atmosphere(sky);
  const rt = new THREE.WebGLRenderTarget(w, h, { type: THREE.FloatType, depthBuffer: false }), quad = new FullScreenQuad(mat);
  renderer.setRenderTarget(rt); quad.render(renderer); renderer.setRenderTarget(null);
  const data = new Float32Array(w * h * 4); renderer.readRenderTargetPixels(rt, 0, 0, w, h, data);
  rt.dispose(); quad.dispose(); mat.dispose();
  const t = new THREE.DataTexture(data, w, h, THREE.RGBAFormat, THREE.FloatType);
  t.mapping = THREE.EquirectangularReflectionMapping; t.minFilter = t.magFilter = THREE.LinearFilter; t.wrapS = THREE.RepeatWrapping; t.needsUpdate = true;
  return t;
}

function skyIrradiance({ image: { data, width: w, height: h } }) {
  let e = 0;
  for (let y = h / 2; y < h; y++) {
    const el = ((y + 0.5) / h - 0.5) * Math.PI, k = Math.sin(el) * Math.cos(el) * (Math.PI / h) * (2 * Math.PI / w);
    for (let x = 0; x < w; x++) { const i = (y * w + x) * 4; e += (0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2]) * k; }
  }
  return e;
}
function nearLamps(house, level, eye) {
  if (level == null) return [];
  const L = house.info[level], c = L.cellAt(eye.x, eye.z), here = c < 0 ? -1 : L.f.roomId[c], dist = l => (l.room === here ? 0 : 1 + Math.hypot(l.x - eye.x, l.z - eye.z));
  return house.lampSpots.filter(l => l.l === level).sort((a, b) => dist(a) - dist(b)).slice(0, 2);
}
function photoMaterial(m) {
  const c = m.clone();
  c.aoMap = null; c.lightMap = null; c.vertexColors = LEAF.test(m.name) && m.vertexColors;
  // lamba camı ışık kaynağının kendisi değil görünen yüzüdür: aydınlatmayı alan ışığı yapar
  if (m.name === 'lamba') { c.emissive.set(LAMP.color); c.emissiveIntensity = 0.7; }
  return c;
}
/** Köşe rengini her parçada aynı biçime (kayan noktalı RGBA) getirir: karışık biçimleri ışın izleyici yanlış okur. */
function photoGeometry(g, keepColor) {
  const n = g.attributes.position.count, src = keepColor && g.attributes.color, c = new Float32Array(n * 4).fill(1), out = new THREE.BufferGeometry();
  if (src) for (let i = 0; i < n; i++) { c[i * 4] = src.getX(i); c[i * 4 + 1] = src.getY(i); c[i * 4 + 2] = src.getZ(i); }
  for (const k of ['position', 'normal', 'uv']) if (g.attributes[k]) out.setAttribute(k, g.attributes[k]);
  out.setAttribute('color', new THREE.BufferAttribute(c, 4)); out.setIndex(g.index);
  return out;
}
/** Gürültü temizleyiciye yol gösteren ışıksız renk. */
function albedoMaterial(m) {
  return new THREE.MeshBasicMaterial({ color: m.emissiveIntensity && m.name === 'lamba' ? 0xffffff : m.color, map: m.map, side: m.side, vertexColors: LEAF.test(m.name) && m.vertexColors, fog: false, toneMapped: false });
}

/** Evin o an görünen parçalarından fotoğraf sahnesi kurar. aov: temizleyicinin renk ve yön görüntüleri için camsız kopya. */
export function buildPhotoScene(renderer, { house, sun, sky, level, eye }) {
  const scene = new THREE.Scene(), aov = new THREE.Scene(), mats = new Map(), flat = new Map(), geos = [];
  aov.background = new THREE.Color(0xffffff);
  house.root.updateMatrixWorld(true);
  house.root.traverse(o => {
    if (!o.isMesh || !isVisible(o)) return;
    if (!mats.has(o.material)) { mats.set(o.material, photoMaterial(o.material)); flat.set(o.material, albedoMaterial(o.material)); }
    const geo = photoGeometry(o.geometry, LEAF.test(o.material.name)); geos.push(geo);
    const add = (s, mat) => { const m = new THREE.Mesh(geo, mat); m.matrixAutoUpdate = false; m.matrix.copy(o.matrixWorld); s.add(m); };
    add(scene, mats.get(o.material));
    if (!o.material.transparent) add(aov, flat.get(o.material));
  });
  // ışın her adımda ışıklardan birini eşit olasılıkla seçer: güneş iki yarım ışık olarak girer (iki kat sık denenir),
  // lambalardan da yalnızca bulunulan oda ve en yakını girer; uzak lambalara giden ışınlar boşa gürültü yapar
  for (let i = 0; i < 2; i++) {
    const s = new THREE.DirectionalLight(sun.color, sun.intensity / 2);
    s.position.copy(sun.position); s.target.position.copy(sun.target.position); scene.add(s, s.target);
  }
  for (const l of nearLamps(house, level, eye)) {
    const a = new ShapedAreaLight(LAMP.color, LAMP.power, LAMP.size, LAMP.size);
    a.isCircular = true; a.position.set(l.x, l.y - 0.004, l.z); a.lookAt(l.x, l.y - 1, l.z); scene.add(a);
  }
  const tex = skyTexture(renderer, sky);
  scene.environment = scene.background = tex;
  // açık havada yatay düzleme düşen gök ışığı, güneşinkinin kabaca beşte biridir; doku buna göre ölçeklenir
  scene.environmentIntensity = scene.backgroundIntensity = Math.min(1, sun.intensity / 5 / skyIrradiance(tex));
  return { scene, aov, dispose() { mats.forEach(m => m.dispose()); flat.forEach(m => m.dispose()); tex.dispose(); geos.forEach(g => g.dispose()); } };
}

// ── pencereye yönelik örnekleme
// Oda içinde göğün ancak pencereden görünen kısmı aydınlatır. Işınları göğün her yerine atmak yerine pencere
// yüzeyine atmak aynı sonucu çok daha az gürültüyle verir. Ağırlıklar (MIS) korunduğu için sonuç sapmaz.
const MAX_PORTALS = 16;
const PORTAL_GLSL = /* glsl */`
  uniform int portalCount;
  uniform vec4 portalData[ ${MAX_PORTALS * 3} ];   // pencere başına köşe, yatay kenar, düşey kenar (doku değil: 16 doku sınırı dolu)
  uniform vec3 roomMin;
  uniform vec3 roomMax;
  uniform float maxRadiance;

  vec3 portal( int i, int row ) { return portalData[ i * 3 + row ].xyz; }
  bool usePortals( vec3 o ) {
    return portalCount > 0 && all( greaterThan( o, roomMin ) ) && all( lessThan( o, roomMax ) );
  }
  // pencerenin bu noktadan görünen büyüklüğüne yakın ağırlık: yakın ve karşıdaki pencere daha çok seçilir
  float portalWeight( int i, vec3 o ) {
    vec3 U = portal( i, 1 ), V = portal( i, 2 ), n = cross( U, V ), c = portal( i, 0 ) + 0.5 * ( U + V ) - o;
    float d2 = max( dot( c, c ), 0.1 );
    return ( abs( dot( n, c ) ) / sqrt( d2 ) + 0.05 * length( n ) ) / d2;
  }
  float portalPdf( vec3 o, vec3 d ) {
    float sum = 0.0, pdf = 0.0;
    for ( int i = 0; i < portalCount; i ++ ) {
      float w = portalWeight( i, o );
      sum += w;
      vec3 P = portal( i, 0 ), U = portal( i, 1 ), V = portal( i, 2 ), n = cross( U, V );
      float area = length( n ), dn = dot( d, n ) / area;
      if ( abs( dn ) < 1e-4 ) continue;
      float t = dot( P - o, n ) / area / dn;
      if ( t <= 0.0 ) continue;
      vec3 q = o + d * t - P;
      float a = dot( q, U ) / dot( U, U ), b = dot( q, V ) / dot( V, V );
      if ( a < 0.0 || a > 1.0 || b < 0.0 || b > 1.0 ) continue;
      pdf += w * t * t / ( abs( dn ) * area );
    }
    return sum > 0.0 ? pdf / sum : 0.0;
  }
  float samplePortal( vec3 o, vec3 r, out vec3 dir ) {
    float sum = 0.0;
    for ( int i = 0; i < portalCount; i ++ ) sum += portalWeight( i, o );
    float pick = r.x * sum; int k = 0;
    for ( int i = 0; i < portalCount; i ++ ) { k = i; pick -= portalWeight( i, o ); if ( pick <= 0.0 ) break; }
    dir = normalize( portal( k, 0 ) + portal( k, 1 ) * r.y + portal( k, 2 ) * r.z - o );
    return portalPdf( o, dir );
  }
`;

/** Işın izleyicinin gölgelendiricisine pencere örneklemesini ekler (derlenmeden önce, bir kez). */
export function patchMaterial(material) {
  let fs = material.fragmentShader;
  const swap = (a, b, n = 1) => { if (fs.split(a).length !== n + 1) throw new Error('Işın izleyici sürümü beklenenden farklı: ' + a); fs = fs.replaceAll(a, () => b); };
  // ışınların yarısı göğe (pencerelere), yarısı güneş ve lambalara
  swap('float( lights.count + 1u );', '2.0 * float( lights.count );\n envDenom = lights.count == 0u ? 1.0 : 2.0;');
  swap('float lightsDenom;', 'float lightsDenom;\n float envDenom;');
  swap('envPdf /= lightsDenom;', 'envPdf /= envDenom;', 2);
  swap('float applyFilteredGlossy(', PORTAL_GLSL + '\nfloat applyFilteredGlossy(');
  swap('float envPdf = sampleEquirectProbability( rand2( 7 ), envColor, envDirection );', `
    float envPdf;
    if ( usePortals( rayOrigin ) ) {
      envPdf = samplePortal( rayOrigin, rand3( 7 ), envDirection );
      envColor = sampleEquirectColor( envMapInfo.map, envDirection );
    } else envPdf = sampleEquirectProbability( rand2( 7 ), envColor, envDirection );`);
  swap('for ( int i = 0; i < bounces; i ++ ) {', 'vec3 scatterOrigin = ray.origin;\nfor ( int i = 0; i < bounces; i ++ ) {');
  swap('float envPdf = sampleEquirect( envRotation3x3 * ray.direction, envColor );', `float envPdf = sampleEquirect( envRotation3x3 * ray.direction, envColor );
    if ( usePortals( scatterOrigin ) ) envPdf = portalPdf( scatterOrigin, ray.direction );`);
  swap('ray.origin = hitPoint;', 'ray.origin = hitPoint; scatterOrigin = hitPoint;');
  // tek bir ışının getirdiği aşırı parlak nokta (ateş böceği) sınırlanır
  swap('gl_FragColor.a *= opacity;', `if ( any( isnan( gl_FragColor.rgb ) ) ) gl_FragColor.rgb = vec3( 0.0 );
    gl_FragColor.rgb = min( gl_FragColor.rgb, vec3( maxRadiance ) );
    gl_FragColor.a *= opacity;`);
  material.fragmentShader = fs;
  Object.assign(material.uniforms, {
    portalCount: { value: 0 }, portalData: { value: Array.from({ length: MAX_PORTALS * 3 }, () => new THREE.Vector4()) },
    roomMin: { value: new THREE.Vector3() }, roomMax: { value: new THREE.Vector3() }, maxRadiance: { value: 8 }
  });
  // ayarlar baştan son hâliyle verilir: her değişiklik dakikaya varan yeni bir derleme demek
  Object.assign(material.defines, { FEATURE_DOF: 0, FEATURE_BACKGROUND_MAP: 1, FEATURE_FOG: 0 });
  material.toneMapped = false;
}

/** Bulunulan katın pencerelerini hedef yapar. level null ise (maket, dışarıdan bakış) gök olduğu gibi örneklenir. */
export function setPortals(material, { house, level, eye, floorHeight }) {
  const u = material.uniforms, bb = house.bounds;
  const near = level == null ? [] : house.portals.filter(p => p.l === level)
    .map(p => ({ p, d: Math.hypot(p.p[0] + p.u[0] / 2 - eye.x, p.p[2] + p.u[2] / 2 - eye.z) })).sort((a, b) => a.d - b.d).slice(0, MAX_PORTALS);
  near.forEach(({ p }, i) => [p.p, p.u, p.v].forEach((v, row) => u.portalData.value[i * 3 + row].set(...v, 0)));
  u.portalCount.value = near.length;
  if (level != null) { u.roomMin.value.set(bb.x0, level * floorHeight - 0.05, bb.z0); u.roomMax.value.set(bb.x1, (level + 1) * floorHeight - 0.05, bb.z1); }
}
