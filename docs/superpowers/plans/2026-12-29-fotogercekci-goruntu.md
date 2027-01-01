# Fotogerçekçi Görüntü Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Turun ışığını gerçekçileştirmek ve ışığı gerçekten hesaplayan, PNG/EXR indirilen "Fotoğraf çek" düğmesi eklemek.

**Architecture:** `viewer.js` düğmeye basılınca `photo.js`'i yükler ve kendi çizimini durdurur. `photo.js` ayrı bir WebGL
bağlamında path tracing yapar, ara karelerde gürültüyü `photo-denoise.js` ile temizler. `photo-scene.js` evi, göğü,
lambaları ve pencere hedeflerini hazırlar.

**Tech Stack:** three 0.160 · three-mesh-bvh 0.7.4 · three-gpu-pathtracer 0.0.23 · oidn-web 0.5.0 (WebGPU)

**Spec:** docs/superpowers/specs/2026-12-29-fotogercekci-goruntu-design.md

## Ölçümler (Intel Iris Xe, 171-8 salon, 285.794 üçgen)
- Model hazırlığı 1,1 sn · gölgelendirici derleme 23 sn (sayfa donmuyor) · 640×480'de örnek başına 1,45 sn.
- Gök ışığı pencereden rastgele arandığında 24 örnekte oda hâlâ çok gürültülü: pencereye yönelik örnekleme ve temizleyici şart.

## Global Constraints
- Derleme adımı yok; kütüphaneler sabit sürümle jsDelivr'den; fotoğraf kodu yalnızca düğmeye basınca iner.
- Plan ve görüntü cihazdan çıkmaz. Telefonda (`pointer:coarse`) düğme görünmez.
- Bir GPU işi ~60 ms'yi geçmez (kare başına küçük parçalar).

## Review Focus
- WebGPU yok ya da temizleyici inmedi → ham görüntü ve kısa uyarı, indirme yine çalışır.
- İnternet kesik → anlaşılır hata, tur kaldığı yerden sürer.
- Hesap sürerken kapatma / plana dönme → döngü durur, bellek bırakılır.
- Penceresiz oda (banyo) → siyah değil, lambayla aydınlık.
- Maket açısından çekim → çatı ve kat görünürlüğü ekrandakiyle aynı.

### Task 1: Pencere hedefleri ve lambalar (`src/house3d.js`)
**Produces:** `house.portals: {p:[x,y,z], u:[x,y,z], v:[x,y,z], l}[]` (dışa ya da terasa açılan her boşluk),
`house.lampSpots: {x,y,z,l,room}[]`
- [x] Uygula; tarayıcıda `portals.length` = dış boşluk sayısı, `lampSpots.length` = lambalı oda sayısı.

### Task 2: Fotoğraf sahnesi (`src/photo-scene.js`)
**Produces:** `buildPhotoScene(renderer, {house, sun, sky, level}) → {scene, aov, dispose}`, `addPortals(material, portals, box)`
- [x] Hazır köşe gölgesi kapalı (yapraklar hariç), gök dokusu güneş diski olmadan, lambalar dairesel alan ışığı.
- [x] `addPortals` gölgelendiricide aradığı satırı bulamazsa hata verir (sürüm değişirse sessizce bozulmasın).

### Task 3: Hesap ve arayüz (`src/photo.js`, `src/photo-denoise.js`, `src/viewer.js`, `index.html`)
**Produces:** `openPhoto({host, house, camera, sun, sky, level, name, onClose}) → {close, dispose}`, `denoise({color, albedo, normal, w, h}) → Float32Array`
- [x] Ara karelerde temizlenmiş görüntü, ilerleme ve kalan süre, parlaklık, bitir, PNG, EXR, kapat.
- [x] Salon, banyo ve maket açısında dene; PNG boyutu ve EXR başlığı (76 2f 31 01) doğru.

### Task 4: Tur (`src/viewer.js`, `src/materials.js`, `src/house3d.js`)
- [x] Bulunulan odadan yansıma ve dolaylı ışık, odanın lambası, sıva kabartısı; sabit dolgu ışıkları kısılır.
- [x] Aynı dört oda için önce/sonra karesi; kare süresi öncekinden belirgin kötü değil.
