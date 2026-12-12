# 40 maddelik kanıt tablosu · v234

Durumlar: **Canlı** = kod yolu ve test var; **Kısmi** = alan var ama veri/karar katmanı eksik; **Açık** = veri yok, uydurulmadı; **Yok** = ölü/boş, kaldırıldı veya kullanılmıyor.

| # | Madde | Durum | Kanıt / dosya |
|---:|---|---|---|
| 1 | `workoutFit` skora taşınıyor | Canlı | `scoring.js:612,615`; `scoring.test.js` idman testi |
| 2 | `speed` skora taşınıyor | Canlı | `scoring.js:612,615`; aynı test |
| 3 | `workoutTime` (İdm) taşınıyor | Canlı | `scoring.js:612`; `scoring.test.js` |
| 4 | `s20` taşınıyor ve tabloda | Canlı | `scoring.js:612`; `script.js` s20 sütunu |
| 5 | `weightExtra` taşınıyor ve tabloda | Canlı | `scoring.js:612`; `script.js` Fazla kilo |
| 6 | `startStall` taşınıyor | Canlı | `scoring.js:612`; 16 sinyal `startNo` |
| 7 | `owner`/`trainer`/`jockey` taşınıyor | Canlı | `scoring.js:612`; ahır/akrabalık sinyalleri |
| 8 | `age`/`sex` taşınıyor | Kısmi | `scoring.js:612`; `sex` parser kapsamı sınırlı |
| 9 | `runningStyle`/`styleConfidence` | Kısmi | `scoring.js:612`; arşivde stil verisi yok |
| 10 | `couplingGroup` (eküri) | Canlı | `scoring.js:612`; `lib/ekuri.js` |
| 11 | `tack` (takı) | Canlı | `scoring.js:612`; `parser.js` |
| 12 | `scratched` (çekilmiş) | Canlı | `scoring.js:612`; `scoring.js` filtre |
| 13 | `bestTime` (En İyi D.) | Canlı | `scoring.js:612`; `script.js` sütunu |
| 14 | `timePace` (geçmiş tempo) | Canlı | `scoring.js:612`; `race-context.js` |
| 15 | `daysSinceLastRace` (KGS) | Canlı | `scoring.js:612`; `restFit` |
| 16 | `agf`/`odds` (piyasa) | Canlı | `scoring.js:612`; market %35/%65 |
| 17 | `form`/`last6` | Canlı | `scoring.js:612`; form ağırlığı 19 |
| 18 | `hp` (handikap) | Canlı | `scoring.js:612`; rating 22 |
| 19 | `sire`/`dam`/`damSire`/`origin` | Canlı | `scoring.js:612`; pedigree |
| 20 | Arşiv soy hattı | Canlı | `lib/pedigree-history.js`; `pedigree` ağırlığı 7 |
| 21 | `dosageDistanceFit` | Kısmi | `lib/pedigree-dosage.js`; yalnız doğrulanmış Chef kaydı |
| 22 | Sadler's Wells Chef profili | Canlı | `aygir_veritabani.json`; gerçek DP 7,77-3,03-14,74-0,74-0,67 |
| 23 | Diesis Chef kaydı | Açık | Doğrulanmış kayıt yok; uydurulmadı |
| 24 | Singspiel Chef kaydı | Açık | Doğrulanmış kayıt yok; uydurulmadı |
| 25 | Smart Strike Chef kaydı | Açık | Doğrulanmış kayıt yok; uydurulmadı |
| 26 | `profiles` yüzey/mesafe katsayıları | Yok | `aygir_veritabani.json` içinde boş; kullanılmıyor |
| 27 | `normalizeName` CH/G/ülke/tag temizliği | Canlı | `lib/pedigree-dosage.js`; test |
| 28 | S/P-only dosaj | Canlı | `lib/pedigree-dosage.js`; test |
| 29 | `componentCoverage` (5 bileşen) | Canlı | `lib/pedigree-dosage.js`; tablo sütunu |
| 30 | `dataCoverage` 30 ata değil 5 bileşen | Kısmi | `COVERAGE_WEIGHTS`; 30 ata verisi yok |
| 31 | 16 sinyalde AGF×8 | Canlı | `lib/coupon-optimizer.js:signalListScore` |
| 32 | 16 sinyalde kilo/jokey/form/pist/mesafe/sınıf/handikap/sprint | Canlı | aynı fonksiyon; `features` |
| 33 | `startNo` sinyali | Canlı | `signalListScore`; `startStall` |
| 34 | `ekuri` sinyali | Canlı | `signalListScore`; `isCoupled/members` |
| 35 | `pedigree` sinyali | Canlı | `signalListScore`; `features.pedigree` |
| 36 | `ahirNiyeti` (aynı antrenör 2+ at) | Canlı | `signalListScore`; `trainerCounts` |
| 37 | `akrabalik` (jokey/antrenör/sahip soyadı) | Canlı | `signalListScore`; `surnameOf` |
| 38 | `jockeyVenueFit` | Kısmi | `scoring.js`; tabloda “Jokey×Pist”, ağırlığı 0 |
| 39 | `marketMovementFit` | Kısmi | Alan var; arşivde ön-race seri yok, ağırlığı 1 |
| 40 | `bestTimeFit` | Kısmi | Alan var; ağırlığı 0 (walk-forward onayı yok) |

## Özet

- **Canlı:** 29 madde.
- **Kısmi:** 7 madde (veri/karar katmanı sınırlı).
- **Açık:** 3 madde (Diesis, Singspiel, Smart Strike için doğrulanmış Chef kaydı yok).
- **Yok:** 1 madde (`profiles` boş; yüzey/mesafe katsayısı üretilmiyor).

Puanlama ağırlıkları, kalibrasyon, kolon dağıtımı ve 6/6 matematiği bu turda değişmedi.
