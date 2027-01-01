// Evin gerçek çevresi, 1 km çapında bir daire: uydu fotoğrafı ya da harita zemini. Ev kendi ekseninde kalır, çevre ona göre döndürülür;
// böylece çarpışma, ışık ve tur hesapları değişmez. Komşu binalar modellenmez: fotoğrafta zaten vardırlar, tahmini kutular gerçeğe benzemiyordu.
import * as THREE from 'three';
import { frame, loadImagery, loadFeatures, inRing, RADIUS } from './geo.js';
import { drawGround, streetNames } from './osm-ground.js';
import { grainTexture } from './materials.js';
import { buildYard } from './yard.js';
import { put, mergeStatic } from './parts.js';

const GROUND = -0.12;                                        // çevre zemini; bahçe bunun üstünde alçak bir set gibi durur

function sheet(f, box, hole, map, round) {                   // düz zemin; dıştaki katın ortası delik, içteki kat oraya oturur
  const pos = [], uv = [], idx = [], [X0, Y0, X1, Y1] = box, h = hole;
  const quad = (a, b, c, d) => {
    if (c - a < 1e-12 || d - b < 1e-12) return; const n = pos.length / 3;
    for (const [X, Y] of [[a, b], [a, d], [c, d], [c, b]]) { const [x, z] = f.local(X, Y); pos.push(x, GROUND, z); uv.push((X - X0) / (X1 - X0), 1 - (Y - Y0) / (Y1 - Y0)); }
    idx.push(n, n + 1, n + 2, n, n + 2, n + 3);
  };
  if (!round) quad(...box);
  else {                                                     // en dış kat: alanın dairesi
    const r = RADIUS / f.metre, V = (X, Y) => new THREE.Vector2(X, Y), ring = Array.from({ length: 128 }, (_, i) => V(Math.cos(i / 64 * Math.PI) * r, Math.sin(i / 64 * Math.PI) * r));
    const q = h ? [V(h[0] - f.X0, h[1] - f.Y0), V(h[0] - f.X0, h[3] - f.Y0), V(h[2] - f.X0, h[3] - f.Y0), V(h[2] - f.X0, h[1] - f.Y0)] : null, all = [...ring, ...(q || [])];
    for (const p of all) { const X = p.x + f.X0, Y = p.y + f.Y0, [x, z] = f.local(X, Y); pos.push(x, GROUND, z); uv.push((X - X0) / (X1 - X0), 1 - (Y - Y0) / (Y1 - Y0)); }
    const k = 1 / r, S = a => a.map(p => p.clone().multiplyScalar(k));
    for (const [a, b, c] of THREE.ShapeUtils.triangulateShape(S(ring), q ? [S(q)] : [])) { const A = all[a], B = all[b], C = all[c]; idx.push(...((B.x - A.x) * (C.y - A.y) - (B.y - A.y) * (C.x - A.x) < 0 ? [a, b, c] : [a, c, b])); }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
  const m = new THREE.Mesh(g, map); m.receiveShadow = true; m.name = 'zemin'; return m;
}

const segDist = (x, z, [ax, az], [bx, bz]) => { const dx = bx - ax, dz = bz - az, t = Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1))); return Math.hypot(ax + dx * t - x, az + dz * t - z); };
/**
 * Uydu fotoğrafı kendi renginde görünsün: sahnenin ışığı yerine yalnızca evin gölgesi ve günün saati uygulanır, sonra ton eşlemenin (AgX) tersi alınır.
 * Sabitler three.js'in tonemapping_pars_fragment dosyasındandır.
 */
const PHOTO_PARS = e => `
vec3 agxCurve( vec3 x ) { vec3 x2 = x * x, x4 = x2 * x2; return 15.5 * x4 * x2 - 40.14 * x4 * x + 31.96 * x4 - 6.868 * x2 * x + 0.4298 * x2 + 0.1191 * x - 0.00232; }
vec3 beforeAgx( vec3 c ) {
	const mat3 wide = mat3( 0.6274, 0.0691, 0.0164, 0.3293, 0.9195, 0.0880, 0.0433, 0.0113, 0.8956 ), narrow = mat3( 1.6605, -0.1246, -0.0182, -0.5876, 1.1329, -0.1006, -0.0728, -0.0083, 1.1187 );
	const mat3 inset = mat3( 0.856627153315983, 0.137318972929847, 0.11189821299995, 0.0951212405381588, 0.761241990602591, 0.0767994186031903, 0.0482516061458583, 0.101439036467562, 0.811302368396859 );
	const mat3 outset = mat3( 1.1271005818144368, -0.1413297634984383, -0.14132976349843826, -0.11060664309660323, 1.157823702216272, -0.11060664309660294, -0.016493938717834573, -0.016493938717834257, 1.2519364065950405 );
	vec3 y = clamp( inverse( outset ) * pow( max( wide * c, 0.0 ), vec3( 1.0 / 2.2 ) ), 0.0, 0.95 ), lo = vec3( 0.0 ), hi = vec3( 1.0 );
	for ( int i = 0; i < 12; i ++ ) { vec3 m = ( lo + hi ) * 0.5, s = step( y, agxCurve( m ) ); hi = mix( hi, m, s ); lo = mix( m, lo, s ); }
	return narrow * ( inverse( inset ) * exp2( ( lo + hi ) * 0.5 * 16.499999 - 12.47393 ) ) / ${e.toFixed(3)};
}`;
const PHOTO_LIGHT = `
	vec3 pSun = directionalLights[ 0 ].color; float pMax = max( pSun.r, pSun.g );
	float pLit = clamp( reflectedLight.directDiffuse.g / max( 1e-5, diffuseColor.g * RECIPROCAL_PI * pSun.g * max( dot( normal, directionalLights[ 0 ].direction ), 0.0 ) ), 0.0, 1.0 );
	vec3 pCol = mix( diffuseColor.rgb, vec3( 0.27, 0.26, 0.21 ), 0.45 * ( 1.0 - smoothstep( 9.0, 20.0, cameraPosition.y ) ) ) + 0.006;       // turda ayak altındaki bulanık koyu lekeler yumuşar
	pCol *= mix( 0.38, 1.0, pLit ) * mix( vec3( 1.0 ), pSun / pMax, 0.2 ) * mix( 0.82, 1.0, clamp( ( pMax - 2.2 ) / 1.8, 0.0, 1.0 ) );
	outgoingLight = beforeAgx( max( pCol, 0.002 + 0.04 * max( pCol.r, max( pCol.g, pCol.b ) ) ) );       // alt sınır: yuvarlama rengi eksiye düşürüp nokta nokta bozmasın
`;

// turda göz hizasından bakınca fotoğraf ufka doğru çizgi çizgi uzar: çok yatık görülen yerler pusa karışır, kuş bakışında etkisi yoktur
const PHOTO_HAZE = `#ifdef USE_FOG
gl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor, ( 1.0 - smoothstep( 9.0, 20.0, cameraPosition.y ) ) * ( 1.0 - smoothstep( 0.04, 0.16, cameraPosition.y / distance( cameraPosition, vGr ) ) ) );
#endif`;

/** Çevreyi kurar. Dönen nesne: { group, ground (tıklanabilir zeminler), streets, setGround('harita' | 'uydu'), blocked(x, z), dispose() }. exposure: ekranın pozlaması */
export async function buildSite(house, site, sky, { light = false, exposure = 1 } = {}) {
  // gök ışığı sabit dokudan gelir: turda sahneye takılan oda yansıması dışarıya bulaşmasın
  const mat = o => { const m = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0, envMap: sky, ...o }); m.envMapIntensity = 0.5; return m; };
  const bb = house.bounds, f = frame(site, bb.cx, bb.cz), group = new THREE.Group(), textures = [], ground = []; group.name = 'arsa';
  // zemin pikseli göz hizasında bulanık kalmasın diye ayak altına ince pürüz eklenir, uzakta kaybolur; alanın kenarı ufkun rengine karışır
  const grainy = (M, k, photo) => { M.onBeforeCompile = s => {
    s.uniforms.grain = { value: grainTexture() };
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vGr;').replace('#include <fog_vertex>', '#include <fog_vertex>\nvGr = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vGr; uniform sampler2D grain;')
      .replace('#include <map_fragment>', `#include <map_fragment>\nfloat grF = 1.0 - smoothstep( 6.0, 70.0, distance( cameraPosition, vGr ) );\nfloat grV = texture2D( grain, vGr.xz * 0.9 ).g * 0.6 + texture2D( grain, vGr.zx * 0.21 ).g * 0.4;\ndiffuseColor.rgb *= mix( 1.0, ${(1 - k / 2).toFixed(2)} + ${k.toFixed(2)} * grV, grF );`)
      .replace('#include <fog_fragment>', `#include <fog_fragment>\n#ifdef USE_FOG\ngl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor, smoothstep( ${(RADIUS * 0.84).toFixed(1)}, ${RADIUS.toFixed(1)}, distance( vGr.xz, vec2( ${bb.cx.toFixed(2)}, ${bb.cz.toFixed(2)} ) ) ) );\n#endif`);
    if (photo) s.fragmentShader = s.fragmentShader.replace('void main() {', PHOTO_PARS(exposure) + '\nvoid main() {').replace('#include <opaque_fragment>', PHOTO_LIGHT + '#include <opaque_fragment>')
      .replace('#include <fog_fragment>', '#include <fog_fragment>\n' + PHOTO_HAZE);
  }; M.customProgramCacheKey = () => 'zemin' + k + !!photo + bb.cx.toFixed(2) + bb.cz.toFixed(2); return M; };
  const makeGround = (layers, k, photo) => {
    const g = new THREE.Group(), mats = layers.map(({ canvas }) => { const t = new THREE.CanvasTexture(canvas); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; textures.push(t); return grainy(mat({ map: t }), k, photo); });
    layers.forEach((l, i) => { const m = sheet(f, l.box, layers[i - 1]?.box, mats[i], i === layers.length - 1); ground.push(m); g.add(m); }); group.add(g);
    return { g };
  };

  const square = r => [f.X0 - r / f.metre, f.Y0 - r / f.metre, f.X0 + r / f.metre, f.Y0 + r / f.metre];
  const feats = await loadFeatures(site, 14, RADIUS), town = feats.filter(q => q.layer === 'building' && Math.hypot(q.geom[0][0][0] - f.X0, q.geom[0][0][1] - f.Y0) * f.metre < RADIUS).length > 300;       // sık yapılı yerde boşluklar beton, seyrek yerde kır zemini
  const map = makeGround([[150, light ? 2048 : 4096], [RADIUS, 2048]].map(([r, S]) => ({ canvas: drawGround(feats, square(r), S, f.metre, town), box: square(r) })), 1.1);

  // bahçe: büyük çimenlik yerine parselin ya da ev çevresindeki payın kendisi
  const yard = buildYard(house, site, mat, { light }); if (yard) group.add(yard.group); else house.grass.visible = false;

  // ağaçlar: orman ve parkların içine serpilir (tek tek yerleri bu veride yok). Yalnızca harita zemininde: fotoğrafta ağaçlar zaten görünür
  {
    const wood = new THREE.Group(), rnd = (s => () => (s = (s * 16807) % 2147483647) / 2147483647)(91), max = light ? 25 : 70; let n = 0;
    const paths = feats.filter(q => q.layer === 'transportation' && q.p.brunnel !== 'tunnel').flatMap(q => q.geom.map(r => r.map(p => f.local(...p))));
    const nearRoad = (x, z) => paths.some(r => r.some((p, i) => i && segDist(x, z, r[i - 1], p) < 4.5));
    const areas = feats.filter(q => q.layer === 'landcover' && (q.p.class === 'wood' || /park|garden|orchard/.test(q.p.subclass || ''))).map(q => q.geom.map(r => r.map(p => f.local(...p))));
    for (let k = 0; k < 6000 && n < max && areas.length; k++) {
      const a = rnd() * Math.PI * 2, d = 12 + rnd() * 210, x = bb.cx + Math.cos(a) * d, z = bb.cz + Math.sin(a) * d;
      if (yard?.inside(x, z) || yard?.near(x, z, 2) || (x > bb.x0 - 2 && x < bb.x1 + 2 && z > bb.z0 - 2 && z < bb.z1 + 2)) continue;
      if (!areas.some(r => inRing(x, z, r[0]) && !r.slice(1).some(h => inRing(x, z, h))) || nearRoad(x, z)) continue;
      const s = 1.1 + rnd() * 0.9; put(wood, n % 3 === 1 ? 'agac2_hafif' : 'agac1_hafif', { x, y: GROUND, z, rot: rnd() * 6, w: 3.2 * s, h: 4.3 * s, d: 3.2 * s }); n++;
    }
    if (n) map.g.add(mergeStatic(wood));
  }

  // ── uydu görüntüsü
  let photo = null;
  async function setGround(kind) {
    if (kind === 'uydu' && !photo) photo = makeGround(await loadImagery(site), 0.5, true);
    map.g.visible = kind !== 'uydu'; if (photo) photo.g.visible = kind === 'uydu';
  }

  /** Bahçe duvarı mı, gezilebilen alanın dışı mı? */
  const blocked = (x, z, R = 0.35) => Math.hypot(x - bb.cx, z - bb.cz) > RADIUS - 60 || !!yard?.blocked(x, z, R);
  const streets = streetNames(feats, f.X0, f.Y0, f.metre).map(q => { const [x, z] = f.local(q.X, q.Y); return { n: q.n, x, z }; });
  return { group, ground, frame: f, streets, setGround, blocked, dispose() { textures.forEach(t => t.dispose()); } };
}
