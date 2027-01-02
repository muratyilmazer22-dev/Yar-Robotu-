---
name: yaris-robotu-anayasasi
type: repo
agent: CodeActAgent
---

# Yarış Robotu — Kalıcı Sistem ve At Yarışı Anayasası

Bu dosya her oturumda otomatik okunur ve **bağlayıcıdır**. Çelişki olduğunda sıra şudur:
`lib/frozen-manifest.json` (çekirdek hash) → `lib/system-lock.json` (tüm üretim yüzeyi) → bu anayasa.
Anayasayı değiştirmek serbesttir; çekirdeği ve kilidi değiştirmek **onay kaydı** ister.

## 0. v364.0 İLE DEĞİŞEN MADDELER (aşağıdaki eski maddelere üstündür)

- AGF yayınlandıysa puan, Model % ve sıra `lib/win-probability.js` olasılığından gelir; `scoring.js` ağırlıkları yalnız AGF
  yokken sıraya karar verir. Üretilmiş dosyalar (`lib/win-model.js`, `lib/race-knowledge-data.js`) elle değiştirilmez.
- v366: yerlide olasılık `lib/long-history.js` katmanından gelir (hesaplanamazsa v364 olasılığı). `lib/long-history-data.js`
  üretilmiş dosyadır, elle değiştirilmez.
- v381: yabancıda olasılık `lib/foreign-history.js` katmanından gelir (hesaplanamazsa v364 olasılığı). `lib/foreign-history-data.js`
  üretilmiş dosyadır: `npm run foreign:train`. v382: atların yabancı geçmişi `/api/foreign-form`dan gelir, günlük görev yazar.
- Kupon `lib/free-single.js`'tedir (v383): bütçe içinde en yüksek `Σ ln(kapsam)`, zorunlu tek yoktur. KURAL A 300 TL'den
  başlayarak geçerlidir. Yabancıda 300 TL ve üstü `lib/value-ladder.js`.
- Girilen her sonuç `lib/race-knowledge.js` sayaçlarına eklenir; yalnız koşu gününden önceki kayıt okunur.
- Deney, gölge ya da yan panel eklenmez. Sekmeler: Bülten · Kurgu · Analiz · Sonuç.

## 1. AT YARIŞI VE TJK DOMAIN KURALLARI

### 1.1 Bülten ayrımı ve birim fiyat (otomatik, elle seçilmez)
- Yerli TJK hipodromları: **İstanbul, Ankara, İzmir, Bursa, Adana, Kocaeli, Şanlıurfa, Diyarbakır, Elazığ, Antalya** → birim fiyat **1.25 TL**.
- Yabancı yarış (ABD, İngiltere, Fransa, Avustralya, Güney Afrika, Arjantin, Şili, BAE, Kanada …) → **1.00 TL**.
- Karar sırası **tek kaynaktan** okunur (`lib/unit-price.js`):
  1. `$ / £ / €` işareti → yabancı (kesin).
  2. Menü dışı satırda yerli pist adı **veya** TL ikramiyesi (`İkramiye: … t`, `₺`, `TL`) → yerli (kesin).
  3. Menü dışı bir pist adı satırı yabancı pisti gösteriyorsa (`parser.FOREIGN_VENUES`, `lib/active-track.js` `venueFromLine`) → yabancı.
  4. Son çare ülke kodları: baskın ülke payı ≥ %60 ise yabancı.
- Menü satırları (`(6. Y.G.)`, `(YD 8)`) fiyat kararına **hiç girmez**. Elle yazılan fiyat karta bağlıdır (`manualUnitCardKey`); yeni bülten otomatiği geri alır.

### 1.2 Veri ve puanlama bütünlüğü
- Her atın skoru **deterministiktir**: aynı bülten → aynı puan, aynı sıra, aynı kupon. `Math.random` ve ağ erişimi çekirdekte yasaktır.
- Hiçbir metrik (AGF, Ganyan, Form, Galop/İdman, Derece, HP/Handikap, Mesafe, Pist, Pedigree DI/CD, Jokey/Antrenör, KGS, Sıklet, s20, Kulvar) **sahte veya kopya** değerle doldurulmaz.
- Eksik veri **0 değildir**: özellik `null` kalır, `weightedFeatureScore` yalnız mevcut ağırlıklarla ortalar; 50'ye çekme yoktur (v346.1). Saha ortalamasının üstündeki az verili at kapsamı oranında ortalamaya çekilir. Maiden / ilk start atında sistem çökmez; `lib/maiden-protection.js` ve `lib/data-fallback.js` güvenli taban verir.
- Ağırlıklar `scoring.js` `CORE_WEIGHT_CONFIG` içindedir (v2, aktif toplam 100: birincil %78,4 / ikincil %21,6). `lib/analysis-weights.js` **yoktur**; ağırlığın tek kaynağı `scoring.js`'tir.
- Ağırlık veya yeni aktif özellik **yalnız** 5 katlı walk-forward + champion–challenger kapısı geçerse değişir; kanıtsız özellik ağırlık 0'da kalır (`bestTimeFit`, `marketResidual`, `jockeyVenueFit` gibi).

### 1.3 Pedigree ve isim temizliği
- At ve aygır adlarındaki takı kodları (`DB`, `SKG`, `SK`, `KG`, `YP`, `K`, `BB`, `KB`, `GÖ`, `DS` …), `t`/`₺` satılık işareti, `(Satılık)` eki ve ülke parantezleri (`(IRE)`, `(USA)`, `(GB)` …) eşleştirme öncesi temizlenir (`parser.js` `stripTackNotes`, `lib/pedigree-dosage.js` `normalizeName`).
- DI/CD ve dosaj hesapları sıfıra bölme / boş bileşen / `NaN` durumunda **null** döner; uydurma 0 yazılmaz. Genç aygırda (`<15` yavru) `lib/pedigree-guard.js` hattı atar ve kalan hatları yeniden normalize eder.
- At numarası **her zaman N sütunudur**. Adın yanındaki parantez yarış öncesi **kapı**, sonuç sayfasında **bitiş sırasıdır**; program numarası yerine kullanılmaz (v204/v205 bloklama kuralı).

### 1.4 Kupon optimizasyonu, KURAL A monotonluk ve bütçe dengesi
- **Model lideri asla düşmez:** bir ayakta `modelShare` sırası 1. olan at, bütçe veya altılı seçimi değiştiğinde kupondan çıkarılmaz. Kuponun ilk N atı her zaman modelin ilk N atıdır (`lib/coupon-protection.js` `rankUnits`: `modelShare → score → ad(tr-TR) → indeks`).
- **Kaos ayak tek ata inmez (KURAL B):** `noSingle` / `chaosLeg` / `preventSingle` işaretli ayağa 1 at yazılmaz. Kaos kümesi tek kaynaktan gelir: `lib/chaos-legs.js`.
- **KURAL A monotonluk:** varsayılan modda bütçe artınca hiçbir ayağın at sayısı **azalmaz**. Adım listesi, robot adayları ve özel seçimler bütçeden ÖNCE belirlenir; sığmayan ilk adımda durulur (`lib/coupon-ladder.js`). "Bütçeyi tam doldur" dahil bütün modlarda hiçbir at düşmez.
- **Bütçe şeffaflığı:** plan `unusedBudget` + `nextStep` döndürür; kart `Kullanılmayan: X TL · bir sonraki adım Y TL (N. ayak a→b)` yazar. `total + unused === budget` değişmezi korunur.
- **Orta bütçede gerçek banko + zorlu ayağa yükleme (v307):** net üstünlük (`AGF lideri ≥ %45` **veya** model farkı ≥ 25 ve lider payı ≥ %40), `noSingle`/kaos değilse ayak **1 ata kilitlenir** (`bankoLocked`). Kilitli ayak `bankoCandidate` olarak işaretlenir, 3. atı 0,25 katsayısıyla geri plana düşer; tasarruf edilen kolonlar `riskLeg` (2,5 katsayı) zorlu ayaklara — **Şartlı 1 / Maiden / kalabalık Handikap** — yazılır. Korumalı taban (model #2 = piyasa #2 ve ilk-2 AGF ≥ %60; 1900 m+ Kum en yüksek HP) **her zaman üstündür**. En fazla **2** banko (`lib/banko-cap.js`).
- **Etiket ↔ at sayısı:** `Banko=1 · Daha net=2-3 · Zorlu=3-4 · Kaos≥4`; "Kaos ayak" etiketi 4'ten az atlı ayağa verilemez (`lib/v290-locks.js` `labelForCount`).
- **Koşu türü kanoniktir:** `parser.canonicalRaceType` TJK'nin saatle **bitişik** bastığı sınıfı (`14.00ŞARTLI 1`, `16.00Handikap 14`) rakam→harf sınırına boşluk koyarak okur; `race.type` her koşuda doludur ve sınıf yoksa **AÇIK** olur.

## 2. KIRMIZI ÇİZGİLER VE KORUMA KURALLARI (YASAKLAR)

1. **Çalışan kodu bozma (non-destructive).** Mevcut çalışan modülleri, **7 matematiksel formülü**, arayüz bileşenlerini, bütçe şeffaflığı satırını, "Bütçeyi tam doldur (maksimum kapsam)" opt-in anahtarını, tek dağıtıcıyı (`lib/pipeline.js` → `lib/coupon-protection.js`) veya veri akışlarını silme/bozma. Değişiklik **eklemeli** olur.
2. **Uydurma mod/terim yasağı.** Kullanıcının yazdığı kısaltmaları yanlış yorumlayıp koda hayali modlar ("V-A / V-B Modu" gibi) ekleme. Sistemde olmayan ekran/panel/özellik uydurma.
3. **Sıfır/boş veri ve aşırı bonus yasağı.** Panelde görünen her metrik gerçek hesaplamadan gelir. Yan sinyal katmanlarının (`lib/race-edge-protection.js` `edgeModeD`/idman-jokey, `lib/pedigree-signals.js`) bir ata eklediği **toplam** puan farkı en fazla **±4.0** puandır (`MAX_SIDE_DELTA`, `capSideSignals`). Çekirdek sıralama ezilmez.
4. **Yorum kanıtı korunur.** `lib/race-commentary.js` Türkçe kanıt cümleleri aynen korunur; veri yoksa cümle **yazılmaz** (uydurma yok).
5. **Dondurulmuş çekirdek (20 dosya).** `lib/frozen-manifest.json`: `scoring.js`, `parser.js`, `lib/coupon-optimizer.js`, `lib/pipeline.js`, `lib/ekuri.js`, `lib/coupon-ladder.js`, `lib/probability-calibration.js`, `lib/harville.js`, `lib/jockey-pair.js`, `lib/coupon-protection.js`, `scripts/model-gate.js`, `lib/engine/*.js`, `lib/state-schema.js`, `lib/chaos-legs.js`, `lib/column-allocation.js`. Hash değişecekse manifest **aynı commit'te** bilinçli güncellenir.
6. **Sistem kilidi.** Üretim yüzeyinin tamamı `lib/system-lock.json` ile hash'lenir. Onaylı değişiklik: `node scripts/lock-system.js --approve "<gerekçe>" --by "<onaylayan>"`. Onaysız değişiklik `lock:verify` ve `npm test` kırmızı olur.
7. **Birim fiyat kilidi.** Yerli **1.25 TL** / yabancı **1.00 TL** otomatik algılaması elle seçime veya etikete bağlanamaz; yalnız `lib/unit-price.js` karar verir.
8. **Sürüm hizası.** `service-worker.js` `CACHE_NAME`, `index.html` rozeti (`Sürüm vNNN`), `script.js` `APP_VERSION` ve `AGENTS.md` `- Cache:` satırı **aynı** sürümü taşır (`lib/release-guards.test.js` pinler). İstemci varlığı değiştiyse üçü birlikte artırılır; yalnız `.md`/test değiştiyse artırılmaz.
9. **Deploy veritabanına yazmaz.** `vercel-build`, `postinstall`, `predeploy` içinde arşiv onarımı/eğitim **yoktur** (`lib/release-guards.test.js` pinler).
10. **STOP-ON-FAIL.** Herhangi bir test veya kilit kapısı kırmızıysa canlıya push **yapılmaz**.

## 3. MİMARİ HARİTA (GERÇEK DOSYA YOLLARI)

### 3.1 İstemci ve yayın
- `index.html` — tek sayfa arayüzü; sekmeler Bülten → Kurgu → Analiz → Sonuç; sürüm rozeti `#buildVersion`.
- `script.js` — canlı akış: parse → `scoreRace` → `lib/live-chain.js` (`rank`, `picks`) → `lib/coupon-ladder.js` (`plan`); arayüz render, kayıt, birim fiyat ipucu.
- `service-worker.js` — `CACHE_NAME = race-analysis-shell-vNNN`; her dosyayı ayrı önbelleğe alır, `skipWaiting`/`claim`.
- `vercel.json` — 9 serverless fonksiyon + gateway rewrite'ları (Hobby sınırı 12).
- `package.json` — komutlar: `test`, `build`, `lock:verify`, `coupon:gate`, `verify:engine`, `ui:health`, `ui:health:browser`, `smoke`, `v290:health`, `rules:check`.

### 3.2 Ayrıştırma ve veri
- `parser.js` — TJK program/sonuç/bülten ayrıştırıcı; `parseRaces`, `parseRacesDetailed`, `parseBulletinMetadata`, `canonicalRaceType`, `cleanRaceTitle`, `FOREIGN_VENUES`, `COUNTRIES`.
- `lib/workout-bulletin.js` — tek kutuda altlı-üstlü İdman + Bülten ayrımı; sıra bağımsız; 400/200 m derecelerini hıza çevirir.
- `lib/bulletin-status.js` — canlı doğrulama şeridi (koşu/at sayısı, idman eşleşmesi, yarım kopyalama, kısmi mod).
- `lib/distance-time-estimate.js` — çapraz mesafe derece tahmini.
- `lib/unit-price.js` — yerli/yabancı birim fiyat kararı (tek kaynak).
- `lib/active-track.js` — aktif hipodrom çözümü (menü satırlarını eler).
- `lib/ekuri.js` — resmî eküri birimleri (`selectionUnits`, `normalizeGroup`).
- `lib/archive-scoring.js`, `lib/archive-file.js`, `data/archive-domestic.json.gz` — arşiv puanlama ve dosya yedeği.

### 3.3 Puanlama çekirdeği (dondurulmuş)
- `scoring.js` — 22 özellik, `CORE_WEIGHT_CONFIG`, `weightedFeatureScore`, `theoreticalWinProbabilities`, `raceWinProbabilities`, `PROBABILITY_SHRINK = 0.75`, `MARKET_AGF_WEIGHT = 0.35` / `MARKET_ODDS_WEIGHT = 0.65`, `analyzeRace`, `analyzeBulletinRace`.
- `lib/probability-calibration.js` — γ = 1.3 gösterim kalibrasyonu (sıralamayı değiştirmez).
- `lib/harville.js` — ikincilik / ilk-3 olasılığı (gösterim).
- `lib/jockey-pair.js` — jokey-at ortak start/galibiyet → `jockeyPairFit`.
- `lib/pedigree-dosage.js`, `lib/pedigree-guard.js` — DI/CD ve genç aygır koruması.
- `lib/race-context.js`, `class-history.js`, `lib/intelligence/*` — bağlam sinyalleri.

### 3.4 Kupon çekirdeği (dondurulmuş)
- `lib/pipeline.js` — **tek orkestratör**: `buildCouponLeg → legsToPicks → planCoupon`; `runAnalysisPipeline` (test/smoke yolu), `ANALYSIS_STAGES`, `stageErrors`.
- `lib/coupon-protection.js` — canlı kupon çekirdeği: `rankUnits`, `bankoLockOf`, `singleFloorOf`, `legsToPicks`, `planProtected`, `planCoupon`, `budgetScalingViolations`.
- `lib/column-allocation.js` — KURAL A monoton dağıtıcı: `stepList`, `allocate`, `fillAllocate`; `BANKO_PRIORITY = 0.25`, `RISK_PRIORITY = 2.5`.
- `lib/live-chain.js` — canlı sıralama zinciri; toplam robot etkisi ±4, PUAN ve Model % aynı son puandan. `scripts/coupon-gate.js` aynı zinciri ölçer.
- `lib/coupon-ladder.js` — canlı kupon merdiveni (4 kurgu modu + tam dolgu, KURAL A).
- `lib/rest-policy.js` — uzun ara (KGS) puanı, tek kaynak. `lib/race-class-hierarchy.js` — koşu türü sırası, tek kaynak. `lib/race-day.js` — biten koşular ve altılı durumu.
- `lib/chaos-legs.js` — kaos kümesi (tek kaynak).
- `lib/banko-cap.js` — en fazla 2 banko.
- `lib/v290-locks.js` — `labelForCount`, değer/sahte favori, tempo çakışması.
- `lib/v290-orchestrator.js` — 6 motorun haritası (`applyScoring`, `describeEngines`).
- `lib/race-edge-protection.js` — yan sinyal katmanı; `MAX_SIDE_DELTA = 4`, `capSideSignals`, `protectRanking`, `protectLeg`.
- `lib/race-class-dynamics.js` — 4 koşu sınıfı (Maiden/Şartlı 1 · Handikap · Şartlı 2-5 · KV/Açık/Grup).
- `lib/pedigree-signals.js` — Nick / anne hattı / sıcak aygır / jokey-at sinyalleri (çekirdek dışı, ±4 içinde).
- `lib/race-commentary.js` — Türkçe yarış/kupon yorumu (ağsız, deterministik).
- `lib/coupon-optimizer.js` — eski planlayıcı; canlı akışta **yalnız kıyas** (`scripts/coupon-gate.js`) ve `lib/six-leg-plan-backtest.js` içinde.
- `lib/six-leg-plan-backtest.js` — 6 ayaklı plan geri testi.

### 3.5 Kapılar, kilit ve testler
- `scripts/lock-system.js` (`lock:verify` / `--approve`) · `scripts/build-check.js` (`build`: sözdizimi + sürüm + frozen hash).
- `scripts/coupon-gate.js` (`coupon:gate`: 290 havuz, kazanan gizli, McNemar) · `scripts/v290-health-check.js` · `scripts/model-gate.js`.
- `scripts/ui-health-check.js` (`ui:health`, 25 statik kontrol) · `scripts/ui-browser-health.js` (`ui:health:browser`, Chromium CDP).
- `verify-engine.test.js` (6 senaryo) · `ui.test.js` · `tests/regression-lock.test.js` · `lib/*.test.js` (108 dosya) · `lib/v30*.test.js` (v301–v307 regresyonları).
- `config/rules.json` + `lib/rules-config.js` — merkezi kural kitabı (birim fiyat, short-form koruması, yabancı ayarları).
- `lib/state-schema.js` — kalıcı durum şeması (bozuk kayıt uygulamayı kilitlemez).

### 3.6 7 matematiksel formül (korunacak)
1. **Piyasa harmanı:** `market = AGF×0.35 + oran×0.65` (biri yoksa diğeri).
2. **Ağırlıklı özellik + kapsam:** `ham = Σ(vᵢ·wᵢ)/Σwᵢ`, `taban = ort + (ham−ort)·kapsam` (yalnız `ham > ort`), `skor = taban + yan bonus`.
3. **Olasılık:** normal integral (μ = skor, σ = 7 + (100−kapsam)·0.08) + uniform shrink 0.75.
4. **Kalibrasyon:** `p ∝ p^1.3` (gösterim; monoton).
5. **Harville:** `P(2.|1.=i) = Pⱼ/(1−Pᵢ)`.
6. **İkramiye:** `birim × (1 − 0.525) / Π(AGF_kazananlar)`.
7. **Kolon dağıtımı:** öncelik `log(kapsam kazancı) × k`, bütçeden bağımsız adım listesi (KURAL A).

## 4. ZORUNLU ÇALIŞMA, KİLİT VE TEST PROTOKOLÜ

1. **Önce oku, sonra yaz.** Değiştireceğin dosyayı ve komşularını oku; mevcut testleri ve `AGENTS.md` kayıtlarını kontrol et. Minimal ve eklemeli değişiklik yap; aynı işi yapan ikinci bir yol açma.
2. **Regresyon testi zorunlu.** Her onarım için gerçek veriye dayanan bir test ekle (`lib/*.test.js` veya `tests/regression-lock.test.js`). Uydurma fikstür yalnız gerçek satırlardan türetilir ve bu açıkça yazılır.
3. **Kapılar (hepsi yeşil olmadan push yok):**
   - `npm run lock:verify`
   - `npm test`
   - `npm run build`
   - `npm run blind:gate`
   - `npm run coupon:gate`
   - `npm run verify:engine`
   - `npm run ui:health`
   - `npm run ui:health:browser`
4. **Kanıt sun.** Davranış değişikliğinde önce/sonra tablosu ver: ilk 4 ayak geçme, 4/6+, 5/6+, 6/6 (arşiv + dış örneklem). Ölçüm kazananı gizler; sızıntı doğrulaması `coupon:gate` içindedir.
5. **Yayın yolu.** Özellik dalında yalnız testler koşar. Yayın için `release/**` dalı push edilir → `.github/workflows/auto-deploy.yml` testleri koşar, `main`'e merge eder, Vercel yayına alır. Sonra canlı doğrulanır: `https://yaris-robotu.vercel.app` üzerinde `service-worker.js` cache adı, rozet, ilgili modül 200 ve gerçek bültende analiz.
6. **AGENTS.md güncelle.** Sürüm, test sayısı, kilit sayısı, ölçüm ve değişen sözleşmeler aynı commit'te `AGENTS.md` "Current state" bölümüne kısaca yazılır; önceki sürümün bölümü `docs/SURUM-GECMISI.md` başına taşınır (`AGENTS.md` 16 KB'ı geçemez).
7. **Dürüstlük.** Ulaşılamayan veri (TJK 429, eksik kart) uydurulmaz; "ölçülemedi" yazılır. Puanlama ağırlığı, kalibrasyon ve 6/6 matematiği kanıtsız değiştirilmez.
