# Fotogerçekçi görüntü

## Amaç
Plandan üretilen ev, sitede fotoğrafa yakın görünsün. Kullanıcı 2026-12-29'da "sitede görüntü yeter" dedi:
Unity / HDRP dosyası kapsam dışı.

## Ne değişiyor
1. **Tur (canlı):** tavan lambası bulunulan odayı gerçekten aydınlatır; yansımalar ve dolaylı ışık yapay bir odadan
   değil, bulunulan odanın kendisinden ve pencereden görünen gökten gelir; duvarda ince sıva dokusu olur.
2. **"Fotoğraf çek" düğmesi (tur ve maket):** o anki bakış açısında ışığın sekmeleri hesaplanır (path tracing),
   görüntü bekledikçe netleşir. İlerleme görünür, istenince durdurulur. PNG ve EXR (HDR) olarak indirilir.

## Sınırlar
- Her şey tarayıcıda çalışır; plan ve görüntü hiçbir yere gönderilmez.
- Derleme adımı eklenmez; kütüphaneler sabit sürümle jsDelivr'den gelir ve fotoğraf kodu yalnızca düğmeye basınca iner.
- Yürüyüş akıcı kalır; telefonda fotoğraf düğmesi görünmez.
- Tümleşik ekran kartında sayfa donmamalı: hesap küçük karelere bölünür.

## Yaklaşımlar
| Yol | Artısı | Eksisi |
|---|---|---|
| **three-gpu-pathtracer 0.0.23 + three 0.160 (seçilen)** | Three.js güncellemesi gerekmez, sahne olduğu gibi kullanılır | Eski sürüm; iki sahne alanını elle vermek gerekir |
| Güncel sürüm + three 0.187 üstü | Güncel | Işık, gölge ve son işlem yeniden ayarlanmalı |
| Sunucuda Blender Cycles | En iyi kalite | Sunucu ister, plan cihazdan çıkar |

## Kapsam dışı
Ayrıntılı mobilya modelleri (sonraki adım), taranmış fotoğraf dokuları, telefonda fotoğraf, Unity çıktısı.

## Yapanın kararları
- Fotoğrafta köşelere pişirilmiş hazır gölge kapatılır (ışık zaten hesaplanıyor, iki kez kararmasın); yapraklarda ton bilgisi olduğu için kalır.
- Gök, turdaki Sky gölgelendiricisinden eş dikdörtgen HDR dokuya çizilir; böylece iki görüntü aynı saati gösterir.
