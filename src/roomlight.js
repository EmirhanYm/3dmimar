// Turda oda ışığı: pencerelerden giren gün ışığı ve tavan lambaları kat planı üzerinde bir kez hesaplanır, yürürken
// yalnızca okunur. Işık duvardan yan odaya sızmaz, kapıdan geçer; pencereden uzaklaştıkça azalır. Telefonda da yük getirmez.
import * as THREE from 'three';

const STEP = 0.125;                                        // hesap ızgarası (m)
const SPREAD = 2.2;                                        // yüzeylerden seken ışığın yayılma uzaklığı (m)
const REACH = 0.18;                                        // yüzeyin odaya bakan yanından okunur (duvarın öbür yüzünden değil)

const U = {
  rlOn: { value: 0 }, rlDay: { value: null }, rlLamp: { value: null }, rlGrid: { value: new THREE.Vector4() }, rlFloor: { value: new THREE.Vector2(3, 1) },
  rlSky: { value: new THREE.Color(2, 2, 2) }, rlLampColor: { value: new THREE.Color() }, rlLampY: { value: 2.6 }
};
export const roomLight = U;

/** Her kat için: gün ışığının yönü (x, z), doğrudan gelen miktarı ve yüzeylerden seken miktarı; ayrıca odanın lambası. */
export function bakeRoomLight(house, FH) {
  const bb = house.bounds, X0 = bb.x0 - 0.6, Z0 = bb.z0 - 0.6, W = Math.ceil((bb.x1 - bb.x0 + 1.2) / STEP), H = Math.ceil((bb.z1 - bb.z0 + 1.2) / STEP), n = W * H, F = house.info.length;
  const day = new Uint16Array(n * 4 * F), lampTex = new Float32Array(n * 4 * F), half = THREE.DataUtils.toHalfFloat;
  house.info.forEach((L, li) => {
    const wallAt = (x, z) => { const i = L.cellAt(x, z); return i >= 0 && !!L.f.wall[i]; };
    const kind = new Uint8Array(n), S = new Float32Array(n), Dx = new Float32Array(n), Dz = new Float32Array(n);      // kind — 0: duvar, 1: iç, 2: dış
    const rays = [];
    for (const p of house.portals) if (p.l === li) for (let k = 0; k < 5; k++) {
      const t = (k + 0.5) / 5, len = Math.hypot(p.u[0], p.u[2]);
      rays.push({ x: p.p[0] + p.u[0] * t, z: p.p[2] + p.u[2] * t, area: len * p.v[1] / 5, nx: p.u[2] / len, nz: -p.u[0] / len, dy: p.p[1] + p.v[1] / 2 - li * FH - 1.2 });
    }
    for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
      const c = j * W + i, x = X0 + (i + 0.5) * STEP, z = Z0 + (j + 0.5) * STEP, g = L.cellAt(x, z);
      if (g < 0 || L.f.outside[g] || L.isExt(g)) { kind[c] = 2; continue; }
      if (L.f.wall[g]) continue;
      kind[c] = 1;
      for (const r of rays) {
        const dx = r.x - x, dz = r.z - z, d = Math.hypot(dx, dz) || 1e-3, steps = Math.ceil(d / 0.05);
        let open = true;
        for (let s = 1; s < steps && open; s++) open = !wallAt(x + dx * s / steps, z + dz * s / steps);
        if (!open) continue;
        const w = r.area * Math.abs(dx * r.nx + dz * r.nz) / d / (d * d + r.dy * r.dy + 0.25);
        S[c] += w; Dx[c] += w * dx / d; Dz[c] += w * dz / d;
      }
    }
    // pencere birkaç noktayla temsil edilir: noktaların ayrı ayrı gölge kenarları duvarda çizgi olmasın diye yumuşatılır
    for (const A of [S, Dx, Dz]) for (let it = 0; it < 4; it++) {
      const p = A.slice();
      for (let c = 0; c < n; c++) if (kind[c] === 1) { const i = c % W; let sum = 2 * p[c], m = 2; for (const q of [i > 0 ? c - 1 : -1, i < W - 1 ? c + 1 : -1, c - W, c + W]) if (q >= 0 && q < n && kind[q] === 1) { sum += p[q]; m++; } A[c] = sum / m; }
    }
    // seken ışık: doğrudan ışık, duvarların içinden geçmeden komşu hücrelere yayılır
    const a = 1 - 1 / (1 + 4 * (SPREAD / STEP) ** 2), B = S.slice();
    for (let it = 0; it < 160; it++) for (let q = 0; q < n; q++) {
      const c = it & 1 ? n - 1 - q : q; if (kind[c] !== 1) continue;
      const i = c % W; let sum = 0, m = 0;
      if (i > 0 && kind[c - 1] === 1) { sum += B[c - 1]; m++; } if (i < W - 1 && kind[c + 1] === 1) { sum += B[c + 1]; m++; }
      if (c >= W && kind[c - W] === 1) { sum += B[c - W]; m++; } if (c + W < n && kind[c + W] === 1) { sum += B[c + W]; m++; }
      B[c] = (1 - a) * S[c] + (m ? a * sum / m : 0);
    }
    const lit = []; for (let c = 0; c < n; c++) if (kind[c] === 1 && B[c] > 0.01) lit.push(B[c] + S[c]);
    lit.sort((p, q) => p - q);
    const k = lit.length ? 1 / lit[lit.length >> 1] : 1;
    // lambalar: her hücre kendi odasının lambasını bilir
    const lamp = new Map(house.lampSpots.filter(l => l.l === li).map(l => [l.room, l]));
    const v = Array.from({ length: n }, (_, c) => {
      if (kind[c] === 2) return [0, 0, 0.35, 0.35, 0, 0, 0];                    // dışarıyı asıl güneş aydınlatır
      if (!kind[c]) return null;
      const g = L.cellAt(X0 + (c % W + 0.5) * STEP, Z0 + (((c / W) | 0) + 0.5) * STEP), l = lamp.get(L.f.roomId[g]);
      return [Dx[c] * k, Dz[c] * k, S[c] * k, B[c] * k, l ? l.x : 0, l ? l.z : 0, l ? 1 : 0];
    });
    // duvar hücreleri en yakın komşusunun değerini alır: kenarda karanlık çizgi oluşmaz
    for (let pass = 0; pass < 4; pass++) {
      const add = [];
      for (let c = 0; c < n; c++) if (!v[c]) { const i = c % W, near = [i > 0 && v[c - 1], i < W - 1 && v[c + 1], c >= W && v[c - W], c + W < n && v[c + W]].filter(Boolean); if (near.length) add.push([c, near.find(q => q[6]) ?? near[0]]); }
      add.forEach(([c, q]) => { v[c] = q; });
    }
    for (let c = 0; c < n; c++) { const q = v[c] ?? [0, 0, 0, 0, 0, 0, 0], o = (li * n + c) * 4; for (let e = 0; e < 4; e++) day[o + e] = half(q[e]); lampTex[o] = q[4]; lampTex[o + 1] = q[5]; lampTex[o + 2] = q[6]; }
  });
  U.rlDay.value?.dispose(); U.rlLamp.value?.dispose();
  const t = new THREE.DataArrayTexture(day, W, H, F); t.format = THREE.RGBAFormat; t.type = THREE.HalfFloatType; t.minFilter = t.magFilter = THREE.LinearFilter; t.needsUpdate = true;
  const l = new THREE.DataArrayTexture(lampTex, W, H, F); l.format = THREE.RGBAFormat; l.type = THREE.FloatType; l.minFilter = l.magFilter = THREE.NearestFilter; l.needsUpdate = true;
  U.rlDay.value = t; U.rlLamp.value = l;
  U.rlGrid.value.set(X0, Z0, 1 / (W * STEP), 1 / (H * STEP)); U.rlFloor.value.set(FH, F);
  U.rlLampY.value = house.lampSpots.length ? house.lampSpots[0].y - house.lampSpots[0].l * FH : 2.6;
}

const PARS = /* glsl */`
  varying vec3 vRoomPos;
  uniform float rlOn; uniform highp sampler2DArray rlDay; uniform highp sampler2DArray rlLamp;
  uniform vec4 rlGrid; uniform vec2 rlFloor; uniform vec3 rlSky; uniform vec3 rlLampColor; uniform float rlLampY;
`;
const APPLY = /* glsl */`
  #if defined( RE_IndirectDiffuse ) && defined( RE_Direct )
  if ( rlOn > 0.0 ) {
    vec3 rlN = inverseTransformDirection( geometryNormal, viewMatrix ), rlP = vRoomPos + rlN * ${REACH};
    float rlL = clamp( floor( rlP.y / rlFloor.x ), 0.0, rlFloor.y - 1.0 );
    vec3 rlUv = vec3( ( rlP.xz - rlGrid.xy ) * rlGrid.zw, rlL );
    vec4 rlD = texture( rlDay, rlUv );
    // pencereye bakan yüzey doğrudan ışık alır, ötekiler seken ışıkla aydınlanır; zemin göğü, tavan da aydınlık zemini görür
    float rlE = 0.62 * rlD.w + rlD.z * ( 0.2 + 0.3 * max( rlN.y, 0.0 ) + 0.22 * max( - rlN.y, 0.0 ) ) + 0.95 * max( dot( rlN.xz, rlD.xy ), 0.0 );
    rlE = clamp( pow( max( rlE, 0.0 ), 0.62 ), 0.16, 2.1 );
    irradiance = rlSky * rlE; iblIrradiance = vec3( 0.0 );
    vec4 rlS = texture( rlLamp, rlUv );
    if ( rlS.z > 0.5 ) {
      vec3 toL = vec3( rlS.x, rlL * rlFloor.x + rlLampY, rlS.y ) - vRoomPos; float d2 = max( dot( toL, toL ), 0.06 ); toL = normalize( toL );
      directLight.visible = true; directLight.direction = normalize( ( viewMatrix * vec4( toL, 0.0 ) ).xyz );
      // penceresiz odada göz lambaya alışır
      directLight.color = rlLampColor * mix( 2.0, 1.0, smoothstep( 0.16, 0.6, rlE ) ) * clamp( toL.y * 0.85 + 0.25, 0.0, 1.0 ) / d2;
      RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
    }
  }
  #endif
`;
const patched = new WeakSet();
/** Malzemeye oda ışığını okuma kodunu ekler (malzeme başına bir kez). rlOn = 0 iken görüntü değişmez. */
export function useRoomLight(root) {
  root.traverse(o => {
    const m = o.isMesh && o.material;
    if (!m || !m.isMeshStandardMaterial || patched.has(m)) return;
    patched.add(m);
    m.onBeforeCompile = s => {
      Object.assign(s.uniforms, U);
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vRoomPos;').replace('#include <fog_vertex>', '#include <fog_vertex>\nvRoomPos = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>' + PARS).replace('#include <lights_fragment_maps>', '#include <lights_fragment_maps>' + APPLY);
    };
    m.customProgramCacheKey = () => 'oda-isigi';
    m.needsUpdate = true;
  });
}
