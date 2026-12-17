# v309.1 · İzole Sendika Motoru

Bu dizin **v308 üretim yüzeyine dokunmayan** deneysel motordur. `src/` altındadır, hiçbir v308
dosyası bu motoru import etmez, `service-worker.js` ön önbelleğine girmez ve `lib/system-lock.json`
kapsamı dışındadır (bilinçli: yayınlanmıyor). Kendi kilidi testlerdir: `antiHardcoding.test.ts`,
`masterOrchestrator.test.ts`, `blindBacktest.test.ts`.

## Neden `.ts` ve ESM

Node 24 tip sıyırmayı yerel olarak destekliyor; derleme adımı yok. Dizin kendi
`package.json`'ında `"type": "module"` taşır, böylece dosyalar ESM olarak yüklenir ve kök
`package.json` (v308, CJS) değişmez. v308 modülleri `import ns from '../../../scoring.js'`
biçiminde **yalnızca okunur**.

## Modül haritası

| Dosya | Görev |
|---|---|
| `types.ts` | Sözleşmeler (config, speed, pace, pedigree, jockey, ambush, union) |
| `config.ts` | `BASE` + `FULL_FLAGS` (v309.1) + `BASELINE_FLAGS` (ilk kurulum) |
| `prng.ts` | FNV-1a 32-bit + sabit tohumlu xorshift32 PRNG, Box-Muller |
| `context.ts` | Arşiv bağlam indeksi: `date < cutoff` startlar, kombinasyon/pist-mesafe medyanları |
| `workoutSpeedRobot.ts` | **Formül 2** — pist varyantı hız normalizasyonu |
| `paceTrackPostRobot.ts` | **Formül 3a** — tempo profili / kaçak tespiti |
| `pedigreeClassRobot.ts` | **Formül 4a** — 5 katmanlı kan hattı + kardeş |
| `jockeyTrainerRobot.ts` | **Formül 4b** — elit jokey niyeti / acemi cezası |
| `ambushValueRobot.ts` | **Formül 5a** — arşiv pusu değer robotu |
| `budgetMathRobot.ts` | **Formül 5b** — bütçe kapasitesi (tam DP) |
| `masterOrchestrator.ts` | **Formül 1 + 3b + 4c** — softmax/MC/overlay, erime, maiden profili, GOLDEN_DEBUT |
| `blindBacktest.ts` | Kör arşiv koşucusu (CLI) + `runBacktest` |
| `index.ts` | Tek giriş noktası |

## 5 sendika formülü

1. **Benter koşul bağımlı softmax + Monte Carlo + Overlay** (`masterOrchestrator.ts`).
   `pSoftmax = softmax(score, τ=7)`; `pSim = 10.000 çekiliş` (σ = `7 + (100−kapsam)×0,08`,
   tohum `raceSeed(race, at adları)`); `pModel = 0,7·pSoftmax + 0,3·pSim`;
   `Overlay = pModel / pAgf` (AGF yoksa ganyan zımni olasılığı). `Overlay ≥ 1,35` →
   orantılı değer bonusu (tavan **2,0 puan**, `OVERLAY_VALUE` bayrağı).
2. **Pist varyantı hız normalizasyonu** (`workoutSpeedRobot.ts`). Her start `s/km`'ye çevrilir;
   pist (Kum/Çim/Sentetik/Tapeta) × mesafe bandı medyanı **par** alınır, koşu günü pist varyantı
   (`trackCondition`: Normal/Nemli/Islak/Ağır/Sulu) kayması çıkarılır, mesafe bandına doğrusal
   projeksiyon yapılır → tek evrensel figür (0-100). Zaman verisi yoksa `hasData: false`.
3. **Tempo fiziği ve kaçak çarpışması** (`paceTrackPostRobot.ts` + `masterOrchestrator.ts`).
   Kısa/uzun mesafe hız farkı (`speedTypeDelta`) ≥ **0,75 s/km** olan at "kaçak vekili" sayılır;
   sahada **≥3 kaçak** varsa `EARLY_PACE_MELTDOWN` üretilir ve Monte Carlo'da kaçaklara **−6**,
   kapanışçılara **+5** puan uygulanır (softmax değişmez, yalnızca simülasyon).
4. **5 katmanlı kan hattı + kardeş + ilk koşu jokey niyeti** (`pedigreeClassRobot.ts`,
   `jockeyTrainerRobot.ts`, `masterOrchestrator.ts`).
   - Kan hattı katmanları: baba **0,25** · anne **0,25** · kısrak babası **0,20** · DI/CD uyumu **0,30**.
     Anne hattı **kardeş** startlarından okunur; `provenDamLine` = kardeşte HP ≥ 65 veya Grup/KV
     ilk-3 (v308 `damLineProven` bayrağı da kabul edilir). Atın kendi kaydı katmana girmez.
   - `DEBUT_JOCKEY_INTENT`: koşu sayısı **0** olan tayda jokey arşiv kazanma oranı ≥ **%15** ve
     start ≥ 20 → "ahır hazırlık bonusu". İyi orjinli (`lineScore ≥ 55`) taya **acemi** jokey
     (start ≥ 10, kazanma ≤ %6) bindirilmişse `TRAINING_RUN` → **−3 puan**.
   - **Maiden profili** (start ≤ 2): form ve derece ağırlığı **sıfır**, kan hattı + jokey payı
     **%58** (spec bandı %55-%65), piyasa %20, hız %10. Ağırlıklar özellik düzeyinde uygulanır
     (`weightedFeatureScore`), yani piyasa bilgisi tamamen atılmaz.
   - **GOLDEN_DEBUT** = `PROVEN_DAM_LINE` + `DEBUT_JOCKEY_INTENT` → kan hattı + jokey bloğu nötr
     50 etrafında **×1,35**.
5. **Arşiv pusu robotu + bütçe kapasitesi** (`ambushValueRobot.ts`, `budgetMathRobot.ts`).
   - Pusu kalitesi: form **%45** + evrensel hız **%30** + kan hattı **%25**; `Son 6` dizesi
     `9-99062`, `Ç6K6K1`, `1/2/3`, `0`, `000000` biçimlerinde okunur. Bülten sütunu boşsa
     **arşiv türetilmiş formu** (`formScore`) ve sonra geçmiş bitirişler kullanılır; hiçbiri yoksa
     `hasData: false` (uydurma yok). Bonus yalnızca AGF sırası ≥ 4 ve kalite ≥ 55 olan ata (tavan 1,5).
   - Bütçe: v308 sayaçları **taban**; toplam kolon ≤ bütçe kısıtı altında seçilen atların toplam
     olasılığını en büyükleyen **tam DP**. Hiçbir ayak küçülmez (KURAL A), kilitli banko büyümez
     (LOCKED_NO_BANKO), hedef bütçenin **%90**'ı.

**Yan sinyal tavanı:** overlay 2,0 + pusu 1,5 + hız ±1,0 → toplam **±4,0** (anayasa kuralı).
Tavan, katmanları kırpmak yerine her katmana kendi payını verir.

## Kör arşiv doğrulaması (1.349 koşu · 290 havuz · 1,25 TL)

Kazanan gizlenir: `results` ve at başına `time/margin/marginLengths/finishPosition/speed*` silinir.
Gizleme doğrulaması: maskeli ve tam satır **birebir aynı sıralamayı** verir (`leakage 0`, üç modda da).

| Metrik | v308 canlı | v309 ilk kurulum | **v309.1 sendika** |
|---|---|---|---|
| Top-1 % | 29,36 | 28,84 | **29,13** |
| Top-3 % | 60,42 | 60,79 | **59,67** |
| Top-5 % | 78,50 | 78,80 | **77,17** |
| Pusu Top-5 % | — (robot yok) | — (kapalı) | **66,52** (kapsam %99,41) |
| 96 TL 6/6 | 2 (%0,69) | 2 (%0,69) | **3 (%1,03)** |
| 180 TL 6/6 | 5 (%1,72) | 5 (%1,72) | **9 (%3,10)** |
| 300 TL 6/6 | 8 (%2,76) | 8 (%2,76) | **14 (%4,83)** |
| Ortalama kolon (300 TL) | 207,9 | 208,4 | **229,5** (doluluk %95,6) |
| Kurulamayan havuz | 0 | 0 | **0** |

Eşleşmiş McNemar (v309.1 − v308, kesin iki yönlü binom): Top-1 **+93/−90 p=0,88** ·
Top-3 **+109/−119 p=0,55** · Top-5 **+77/−95 p=0,19** · 300 TL 6/6 **+8/−2 p=0,11** ·
180 TL 6/6 +6/−2 p=0,29 · 96 TL 6/6 +1/−0 p=1,00.

**Okuma:** sıralama istatistiksel olarak **değişmedi** (üç metrikte de p ≥ 0,55); kupon kazancı
**yön olarak pozitif** (300 TL'de +6 havuz, %2,76 → %4,83) ama p = 0,11 ile **anlamlı değil**.
Bu yüzden v309.1 "kanıtlanmış" değil, "ölçülmüş ve geri alınabilir" olarak kayda geçer.

### Bileşen ablasyonu (1.349 koşu, 300 TL, 290 havuz)

| Yapılandırma | Top-1 | Top-3 | Top-5 | 6/6 | Ort. kolon |
|---|---|---|---|---|---|
| v309 iskelet (yalnız formül 1) | 28,84 | 60,79 | 78,80 | 8 | 208,4 |
| + bütçe doldurma | 28,84 | 60,79 | 78,80 | 9 | 227,8 |
| + pist varyantı | 29,13 | 60,86 | 78,72 | 8 | 208,3 |
| + pist varyantı + tempo erimesi | 28,76 | 60,49 | 78,43 | 8 | 208,3 |
| + kan hattı/jokey | 28,69 | 59,38 | 77,17 | 11 | 207,3 |
| + pusu + arşiv onarımı | 28,76 | 60,49 | 79,02 | 8 | 208,2 |
| **v309.1 (hepsi)** | **29,13** | **59,67** | **77,17** | **14** | **229,5** |

Tek tek bakıldığında: pist varyantı Top-1/Top-3'ü **hafif iyileştiriyor** (+0,29 / +0,07),
tempo erimesi Top-1'de −0,08 ile nötr, kan hattı/jokey tek başına Top-3'ü 1,4 puan düşürüyor ama
300 TL 6/6'yı 8 → 11 yapıyor, pusu + arşiv onarımı Top-5'i 79,02 ile en yükseğe çıkarıyor,
bütçe doldurma sıralamayı hiç değiştirmeden kolonu 208 → 228'e taşıyor.

### Veri kapsamı (dürüstlük)

14.298 at üzerinde: evrensel hız figürü **9.805** (%68,6) · kan hattı **13.366** (%93,5) ·
jokey **13.812** (%96,6) · pusu adayı **13.738** (%96,1) · tempo stili **3.259** (%22,8) ·
`EARLY_PACE_MELTDOWN` **241 koşu** (%17,9) · `GOLDEN_DEBUT` **60 at**.
Maiden profili **10.133 ata** (%70,9) uygulanıyor — bu bir **arşiv artefaktıdır**: 3 aylık pencere
start sayısını küçük gösterir ve arşivde `Son 6` sütunu boştur. Canlı bültende start sayısı
`Son 6`'dan okunduğu için bu oran gerçek maiden oranına iner.

## Yeniden üretme

```bash
node src/engine/v309/blindBacktest.ts --modes=v308,v309-baseline,v309.1 --budgets=96,180,300
node src/engine/v309/blindBacktest.ts --modes=v308 --budgets=300 --flags=benterSoftmax:1,budgetFill:1
node --test src/engine/v309/
```

## Sınırlar (bilinçli)

- **Yayınlanmadı.** `v308` istemcisi, service worker'ı, ağırlıkları ve kupon yolu değişmedi.
- **Sistem kilidi dışında.** `src/` üretim yüzeyi değil; kilidi kendi testleri.
- **Mesafe/yüzey tabanı (1900 m Kum)** bu koşucuda uygulanmaz: `buildCouponLeg` yalnız
  `{ no }` alır (v308'in kendi kör koşucusuyla birebir aynı yol).
- **Stil verisi** gerçek pozisyon verisi değil, kısa/uzun mesafe hız farkı vekilidir; TJK
  yarış içi pozisyon yayınlamıyor.
