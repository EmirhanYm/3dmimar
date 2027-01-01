// Parça kütüphanesi (blender/parcalar.py → assets/parcalar.glb, sculta/perde.sculta → assets/perde.glb):
// yükler, parçayı plandaki ölçüye uydurur ve yerleştirilen parçaları malzeme başına tek çizimde birleştirir.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { MAT, ENV } from './materials.js';

const parts = new Map(), mats = new Map();
let loading = null;

/** Kütüphaneyi bir kez yükler. Hata olursa sonraki çağrı yeniden dener. */
export function loadParts() {
  const load = f => new GLTFLoader().loadAsync(new URL('../assets/' + f, import.meta.url).href);
  return loading ??= Promise.all([load('parcalar.glb'), load('perde.glb').catch(e => console.warn('Perde yüklenemedi, perdesiz kurulacak:', e))]).then(files => {
    for (const gltf of files) for (const node of gltf?.scene.children ?? []) {
      const prims = [];
      node.traverse(o => { if (o.isMesh) prims.push({ geo: fabricUv(o.geometry), mat: material(o.material) }); });
      // Blender parçası ölçüsünü kendi yazar, Sculta parçasında dosyadaki bilgiden alınır (x, derinlik, yükseklik)
      const [w, h, d] = node.userData.boy ?? [0, 2, 1].map(i => node.userData.sculta.size[i]);
      parts.set(node.name, { size: { w, h, d }, slice: !!node.userData.dilim, edge: node.userData.kose ?? 0.12, mid: node.userData.orta ?? 0, prims });
    }
  }).catch(e => { loading = null; throw e; });
}
/** Doku yerleşimi olmayan parçaya (Sculta perdesi) kumaş yerleşimi verir: kumaş kıvrım boyunca ilerler. */
function fabricUv(g) {
  if (g.attributes.uv) return g;
  const p = g.attributes.position, n = g.attributes.normal, uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) { uv[i * 2] = (p.getX(i) + p.getZ(i) * Math.sign(-n.getX(i) * n.getZ(i) || 1)) / 0.13; uv[i * 2 + 1] = p.getY(i) / 0.13; }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); return g;
}
function material(m) {
  if (mats.has(m.name)) return mats.get(m.name);
  let r = m;
  if (m.name === 'cam') r = MAT.glass;
  else { m.envMapIntensity = m.name === 'ayna' ? 1.5 : ENV; if (m.normalMap) m.normalMap.anisotropy = 4; if (m.map) m.map.anisotropy = 8; }
  mats.set(m.name, r);
  return r;
}
export const partMat = name => mats.get(name);

// ── ölçüye uydurma
// dilimli parçalarda kenarlar (kulp, çerçeve, ayak) ölçüsünü korur, yalnızca aradaki düz bölüm uzar
function slicer(B, T, edge, mid) {
  const H = B / 2, e = H - edge, e2 = T / 2 - edge, c = mid / 2;
  if (Math.abs(T - B) < 1e-4) return null;
  if (e2 <= c + 0.02 || e <= c) return p => p * T / B;
  return p => {
    const a = Math.abs(p), s = Math.sign(p);
    return a <= c ? p : a >= e ? s * (a + T / 2 - H) : s * (c + (a - c) * (e2 - c) / (e - c));
  };
}
const fitCache = new Map();
function fit(name, P, i, w, h, d, tileU) {
  const key = `${name}|${i}|${w.toFixed(3)}|${h.toFixed(3)}|${d.toFixed(3)}|${tileU}`;
  let g = fitCache.get(key); if (g) return g;
  g = P.prims[i].geo.clone();
  const pos = g.attributes.position, nor = g.attributes.normal, uv = g.attributes.uv, S = P.size;
  if (P.slice) {
    const fx = slicer(S.w, w, P.edge, P.mid), fy = slicer(S.h, h, Math.min(P.edge, 0.12), 0), fz = slicer(S.d, d, P.edge, 0);
    for (let k = 0; k < pos.count; k++) {
      if (fx) pos.setX(k, fx(pos.getX(k)));
      if (fy) pos.setY(k, fy(pos.getY(k) - S.h / 2) + h / 2);
      if (fz) pos.setZ(k, fz(pos.getZ(k)));
    }
  } else if (w !== S.w || h !== S.h || d !== S.d) {
    const sx = w / S.w, sy = h / S.h, sz = d / S.d, n = new THREE.Vector3();
    for (let k = 0; k < pos.count; k++) {
      pos.setXYZ(k, pos.getX(k) * sx, pos.getY(k) * sy, pos.getZ(k) * sz);
      n.set(nor.getX(k) / sx, nor.getY(k) / sy, nor.getZ(k) / sz).normalize(); nor.setXYZ(k, n.x, n.y, n.z);
    }
  }
  if (tileU) for (let k = 0; k < uv.count; k++) uv.setX(k, uv.getX(k) * w / S.w);
  fitCache.set(key, g);
  return g;
}

/**
 * Parçayı gruba yerleştirir. Yerel eksen: tabanı y'de, arkası -z, önü +z.
 * w/h/d verilmezse parçanın kendi ölçüsü kullanılır. swap: { kumas: 'kumas_koyu' } malzeme değiştirir.
 */
export function put(o, name, { x = 0, y = 0, z = 0, rot = 0, w, h, d, swap, tileU = false } = {}) {
  const P = parts.get(name);
  if (!P) return;                                   // kütüphane yüklenemediyse ev eşyasız kurulur
  const m4 = new THREE.Matrix4().makeRotationY(rot).setPosition(x, y, z);
  P.prims.forEach((p, i) => {
    const mat = swap?.[p.mat.name] ? partMat(swap[p.mat.name]) ?? p.mat : p.mat;
    const m = new THREE.Mesh(fit(name, P, i, w ?? P.size.w, h ?? P.size.h, d ?? P.size.d, tileU), mat);
    m.matrixAutoUpdate = false; m.matrix.copy(m4); o.add(m);
  });
}

/** Gruptaki tüm parçaları malzeme başına tek mesh'e indirir: yüzlerce çizim yerine birkaç tane. */
export function mergeStatic(group) {
  const buckets = new Map(), meshes = [];
  group.updateMatrixWorld(true);
  const inv = group.matrixWorld.clone().invert(), m = new THREE.Matrix4();
  group.traverse(o => {
    if (!o.isMesh) return;
    meshes.push(o);
    const g = o.geometry.clone().applyMatrix4(m.multiplyMatrices(inv, o.matrixWorld));
    if (!buckets.has(o.material)) buckets.set(o.material, []);
    buckets.get(o.material).push(g);
  });
  group.clear();
  for (const [mat, geos] of buckets) {
    // kodla kurulan kutularda köşe rengi (gölge payı) yoktur; malzeme rengi bununla çarptığı için boş kalırsa parça kararır
    const like = geos.find(g => g.attributes.color)?.attributes.color;
    if (like) for (const g of geos) if (!g.attributes.color) {
      const A = like.array.constructor, n = g.attributes.position.count * like.itemSize, one = like.normalized ? { Uint8Array: 255, Uint16Array: 65535 }[A.name] ?? 1 : 1;
      g.setAttribute('color', new THREE.BufferAttribute(new A(n).fill(one), like.itemSize, like.normalized));
    }
    const mesh = new THREE.Mesh(mergeGeometries(geos, false), mat);
    mesh.castShadow = !mat.transparent; mesh.receiveShadow = true;
    group.add(mesh); geos.forEach(g => g.dispose());
  }
  return group;
}
