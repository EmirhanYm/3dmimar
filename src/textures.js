// Taranmış gerçek malzeme dokuları (assets/doku, Poly Haven, CC0). Yüklenemezse materials.js'in tuvalde
// ürettiği dokular kalır; ev yine kurulur.
import * as THREE from 'three';
import { MAT, FLOOR, TILE } from './materials.js';
import { loadParts, partMat } from './parts.js';

let loading = null;
/** Parçaları ve dokuları bir kez yükler, malzemelere takar. Ev kurulmadan önce çağrılır: duvar ve zemin ölçüsü dokuya göredir. */
export function loadAssets() {
  return loading ??= Promise.all([loadParts(), loadTextures()]).then(([, T]) => T && dressParts(T)).catch(e => { loading = null; throw e; });
}

let textures = null;
function loadTextures() {
  return textures ??= (async () => {
    const loader = new THREE.TextureLoader(), T = {};
    await Promise.all(['parke', 'parke_n', 'parke_r', 'mese', 'mese_n', 'mese_r', 'ceviz', 'ceviz_n', 'ceviz_r', 'keten', 'keten_n', 'siva_n', 'siva_r', 'cim', 'cim_n'].map(async n => {
      const t = await loader.loadAsync(new URL(`../assets/doku/${n}.jpg`, import.meta.url).href);
      t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; if (!/_/.test(n)) t.colorSpace = THREE.SRGBColorSpace;
      T[n] = t;
    }));
    dressHouse(T); return T;
  })().catch(e => { console.warn('Dokular yüklenemedi, çizilmiş dokular kullanılacak:', e); textures = null; return null; });
}
const scale = (m, s) => { m.normalScale = new THREE.Vector2(s, s); m.needsUpdate = true; };

function dressHouse(T) {
  Object.assign(FLOOR.par, { map: T.parke, normalMap: T.parke_n, roughnessMap: T.parke_r, roughness: 0.95 }); FLOOR.par.color.setRGB(0.95, 0.8, 0.64); scale(FLOOR.par, 1); TILE.par = 1.7;
  for (const m of [MAT.wall, MAT.slab]) { m.normalMap = T.siva_n; scale(m, 0.7); }
  TILE.wall = 1.6;                                    // tarama 3,2 m'lik duvardır; rulo izi göz hizasında seçilsin diye sıkıştırılır
  for (const k of ['cim', 'cim_n']) T[k].repeat.set(130, 130);
  Object.assign(MAT.grass, { map: T.cim, normalMap: T.cim_n }); MAT.grass.color.setRGB(0.5, 1.02, 0.5); scale(MAT.grass, 0.6);
}
/** Hazır modeller: uv'leri her malzemenin kendi karesine (metre) göredir; doku gerçek ölçüsüne getirilir. */
function dressParts(T) {
  const at = (t, uvTile, real, turn = false) => { const c = t.clone(); c.repeat.set(uvTile / real, uvTile / real); if (turn) c.rotation = Math.PI / 2; c.needsUpdate = true; return c; };
  for (const [n, real, ns] of [['mese', 1.83, 0.5], ['ceviz', 1.8, 0.5]]) {       // modellerde damar u boyunca, taramada v boyunca uzar
    const m = partMat(n); if (!m) continue;
    Object.assign(m, { map: at(T[n], 0.9, real, true), normalMap: at(T[n + '_n'], 0.9, real, true), roughnessMap: at(T[n + '_r'], 0.9, real, true), roughness: 1 }); scale(m, ns);
  }
  for (const [n, uvTile, ns] of [['kumas', 0.13, 0.8], ['kumas_koyu', 0.13, 0.8], ['kumas_krem', 0.13, 0.8], ['keten', 0.1, 0.4], ['ortu', 0.16, 0.9]]) {
    const m = partMat(n); if (!m) continue;
    Object.assign(m, { map: at(T.keten, uvTile, 0.27), normalMap: at(T.keten_n, uvTile, 0.27) }); m.color.multiplyScalar(1.3); scale(m, ns);      // gri dokunun koyulaştırması geri alınır
  }
}
