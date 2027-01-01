// Görüntünün son rengi ve pencerelerin dışı.
// Gök: gerçek bir bahçede çekilmiş HDRI (Poly Haven "Pretoria Gardens", CC0). Dosyada parlaklık v/(1+v) eğrisiyle saklanır,
// gölgelendirici geri açar; böylece küçük bir JPG güneşin ve bulutların gerçek parlaklığını taşır.
import * as THREE from 'three';

const SUN_U = 0.5996;                                     // fotoğraftaki güneşin yatay yeri (0–1)

// AgX tek başına soluk ve düşük kontrastlıdır: fotoğraf gibi biraz kontrast ve doygunluk eklenir. İnce kumlama, düz duvarlardaki
// renk basamaklarını (bantları) siler.
const LOOK = /* glsl */`
	color = pow( max( color, vec3( 0.0 ) ), vec3( 1.22 ) );
	color = mix( vec3( dot( color, vec3( 0.2126, 0.7152, 0.0722 ) ) ), color, 1.16 );
`;
const DITHER = /* glsl */`
	color = max( color, vec3( 0.0 ) );
	color += ( fract( 52.9829189 * fract( dot( gl_FragCoord.xy, vec2( 0.06711056, 0.00583715 ) ) ) ) - 0.5 ) * 2.4 / 255.0 * pow( color, vec3( 0.55 ) );
	return color;
`;
{
  const k = 'tonemapping_pars_fragment', s = THREE.ShaderChunk[k], a = '// v = agxLook(v, look);', b = 'color = LINEAR_REC2020_TO_LINEAR_SRGB * color;';
  if (s.includes(a) && s.split(b).length === 2) THREE.ShaderChunk[k] = s.replace(a, LOOK).replace(/(color = LINEAR_REC2020_TO_LINEAR_SRGB \* color;)\s*return color;/, '$1' + DITHER);
  else console.warn('AgX gölgelendiricisi beklenenden farklı; renk ayarı uygulanmadı.');
}

/** Gök kubbesi. Görüntü yüklenene kadar görünmez; ready olunca onReady çağrılır. */
export function skyDome({ light = false, onReady }) {
  const u = { map: { value: null }, gain: { value: 1 }, turn: { value: 0 }, tint: { value: new THREE.Color(1, 1, 1) } };
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 24), new THREE.ShaderMaterial({
    uniforms: u, side: THREE.BackSide, depthWrite: false, fog: false,
    vertexShader: 'varying vec3 vDir; void main() { vDir = position; vec4 p = projectionMatrix * mat4( mat3( viewMatrix ) ) * vec4( position * 100.0, 1.0 ); gl_Position = p.xyww; }',
    fragmentShader: `uniform sampler2D map; uniform float gain, turn; uniform vec3 tint; varying vec3 vDir;
      void main() {
        vec3 d = normalize( vDir ); vec2 uv = vec2( fract( atan( d.z, d.x ) * 0.15915494 + turn ), asin( clamp( d.y, -1.0, 1.0 ) ) * 0.31830989 + 0.5 );
        vec3 c = textureLod( map, uv, 0.0 ).rgb; gl_FragColor = vec4( min( c / max( 1.0 - c, 0.012 ), vec3( 30.0 ) ) * tint * gain, 1.0 );
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`
  }));
  mesh.frustumCulled = false; mesh.renderOrder = -10; mesh.visible = false; mesh.userData.noAO = true;
  // fotoğraf kipi için aynı görüntünün düz hâli; güneş ayrı ışık olduğundan diski kısılır
  mesh.userData.photoSky = () => new THREE.ShaderMaterial({
    uniforms: { map: u.map, turn: { value: u.turn.value }, tint: { value: u.tint.value.clone() } }, depthTest: false, depthWrite: false,
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4( position.xy, 0.0, 1.0 ); }',
    fragmentShader: 'uniform sampler2D map; uniform float turn; uniform vec3 tint; varying vec2 vUv; void main() { vec3 c = textureLod( map, vec2( fract( vUv.x - 0.5 + turn ), vUv.y ), 0.0 ).rgb; gl_FragColor = vec4( min( c / max( 1.0 - c, 0.012 ), vec3( 3.0 ) ) * tint, 1.0 ); }'
  });
  const api = {
    mesh, ready: false,
    /** dir: güneş yönü, k: gün ışığı (0 akşam, 1 öğle) */
    set(dir, k, gain) { u.turn.value = SUN_U - Math.atan2(dir.z, dir.x) / (2 * Math.PI); u.tint.value.setRGB(0.62 + 0.38 * k, 0.4 + 0.6 * k, 0.3 + 0.7 * k); u.gain.value = gain; },
    dispose() { u.map.value?.dispose(); mesh.geometry.dispose(); mesh.material.dispose(); }
  };
  new THREE.TextureLoader().load(new URL(`../assets/gok/${light ? 'bahce_k' : 'bahce'}.jpg`, import.meta.url).href, t => {
    t.colorSpace = THREE.SRGBColorSpace; t.generateMipmaps = false; t.minFilter = THREE.LinearFilter; t.wrapS = THREE.RepeatWrapping; u.map.value = t; api.ready = true; onReady();
  }, undefined, e => console.warn('Gök fotoğrafı yüklenemedi, çizilmiş gök kullanılıyor:', e));
  return api;
}
