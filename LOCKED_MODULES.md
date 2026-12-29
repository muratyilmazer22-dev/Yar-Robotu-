# Kilitli Modüller — v359.0

Bu dosya, Yarış Robotu'nun **v359.0** mimarisinde hangi modüllerin kilitli olduğunu ve
değişikliklerin hangi kapılardan geçmesi gerektiğini tanımlar. Bağlayıcı sıra:
`lib/frozen-manifest.json` → `lib/system-lock.json` → `AGENTS.md` → bu dosya.

## 1. Yerli Çekirdek Kilidi — `DOMESTIC_CORE_LOCK` (20 dosya)

`lib/frozen-manifest.json` SHA-256 parmak izlerini taşır. Bu dosyalardan biri değişirse
manifest **aynı commit'te** bilinçli olarak güncellenir; aksi hâlde `npm run build`,
`npm test` ve `npm run lock:verify` kırmızı olur.

| Modül | Rol | v320.1 sözleşmesi |
|---|---|---|
| `parser.js` | Metin → JSON | `parseRacesDetailed`, `parseBulletinMetadata`, `canonicalRaceType`; 999.99/0/`-` oran null; `oddsRaw` taşınır. **v350:** start hücresi `12 - DS` okunur, `SCRATCHED` satırı kartı bloke etmez |
| `lib/parser-guard.js` | **Strict Parser & Normalizer (tek giriş katmanı)** | `guard(input, options)`, `guardWithRetry`; geçersiz HP/s20/İdman/AGF/oran null; ganyan `-` koşmaz; tek üyeli eküri eküri değil. **v320.1:** `isAgfContinuationLine`, `mergeAgfContinuationLines`, `hasPublishedMarket` (yayınlanmış AGF `%0` veridir; 999.99 yer tutucu değildir) — çift AGF devam satırı yarım kopyalama sayılmaz |
| `lib/master-audit-gate.js` | Baş orkestratör son onay kilidi | `evaluate`, `run`; **1 at/ayak güvenli yedek mod YOK**; onarım yetmezse başlangıç planı korunur, `degraded` UYARI. **v350:** ayak konumuna bağlı tek yasağı kaldırıldı |
| `scoring.js` | Puanlama çekirdeği | 23 ölçüt (14'ü ağırlıklı, 9'unun ağırlığı 0), `CORE_WEIGHT_CONFIG`, piyasa 0,35/0,65 (yerli) · 0,90/0,10 (yabancı), `PROBABILITY_SHRINK`; **v330:** `En İyi D.` timeFit vekili `globalThis.RACE_TIMEFIT_BESTTIME_PROXY` arkasında, **varsayılan KAPALI**, ±12 tavan (38-62) |
| `lib/coupon-protection.js` | Canlı kupon çekirdeği | `rankUnits → buildLeg → legsToPicks → planProtected`; KURAL A/B, banko kilidi. **v330:** taban/doğrulama `chaos.numericFlags` (dağınıklık + tek at yasağı), **etiket** yalnız `chaos.flags` (gerçek dağınıklık) — sayaçlar birebir |
| `lib/pipeline.js` | Tek orkestratör | `buildCouponLeg → legsToPicks → planCoupon`; aşama izolasyonu |
| `lib/column-allocation.js` | KURAL A dağıtıcı | `stepList`, `allocate`, `fillAllocate` |
| `lib/chaos-legs.js` | Kaos kümesi (tek kaynak) | `flags` (gerçek piyasa dağınıklığı, ≤2 ayak) · `singleBanned` (Satış/Handikap/Maiden tek-at yasağı) · `effectiveFlags` (birleşim, taban/doğrulama). **v330:** `noSingle` artık “Kaos ayak” damgası almaz |
| `lib/ekuri.js` | Eküri birimleri | `selectionUnits`, `normalizeGroup` |
| `lib/coupon-optimizer.js` | Kıyas planlayıcı | yalnız `coupon:gate` ve geri test kıyası |
| `lib/coupon-ladder.js` | **Canlı kupon merdiveni (v348)** | `build`, `plan`, `droppedHorses`; adım listesi bütçeden bağımsız, hiçbir modda at düşmez (KURAL A) |
| `lib/value-ladder.js` | **Değer merdiveni (v355)** | `applies`, `build`, `plan`; varsayılan dağıtımın at sırası ve adım listesi. Tek kararı, tek at yasağı ve doğrulama `coupon-ladder.js`/`coupon-protection.js`'tedir; KURAL A sürer |
| `lib/probability-calibration.js` | γ = 1,3 gösterim | sıralamayı değiştirmez |
| `lib/harville.js` | İkincilik / ilk-3 | gösterim |
| `lib/jockey-pair.js` | Jokey-at geçmişi | `jockeyPairFit` |
| `scripts/model-gate.js` | Model vs piyasa kapısı | McNemar |
| `lib/engine/normalize.js` | Eksik veri ≠ 0 | — |
| `lib/engine/scoring-robot.js` | Deterministik sıralama | — |
| `lib/engine/coupon-budget-robot.js` | Bütçe denetimi | — |
| `lib/engine/index.js` | Motor cephesi | — |
| `lib/state-schema.js` | Kalıcı durum şeması | bozuk kayıt uygulamayı kilitlemez |

## 1a. Gerçeklik Kilidi — v330.0 (dondurulmuş çekirdekte bilinçli onay)

`lib/frozen-manifest.json` bu dosyaların hash'ini **v330.0** için güncelledi:

| Modül | Değişiklik | Kapı |
|---|---|---|
| `scoring.js` | `En İyi D.` timeFit vekili (bayrak **KAPALI**) | `npm test`, `test:golden`, `coupon:gate` (arşivde `bestTime` 0/14.680 → ölçüm yapılamadı, bayrak kapalı) |
| `lib/coupon-protection.js` | `numericChaos` (taban/doğrulama) vs `chaos.flags` (etiket) | `coupon:gate` live **48,73 · 20,73 · 4,73** (değişmedi) |
| `lib/chaos-legs.js` | `singleBanned` + `effectiveFlags` | `npm test`, plan sayaçları birebir |

**Kilit kuralı:** bu dört dosyada yapılan her değişiklik `lib/frozen-manifest.json` hash'i ve
`node scripts/lock-system.js --approve "<gerekçe>" --by "<onaylayan>"` kaydı ile **aynı commit'te**
onaylanır. Onaysız değişiklikte `npm run build`, `npm test` ve `npm run lock:verify` kırmızı olur.

## 1b. Yabancı Motor Kilidi — `FOREIGN_ENGINE_LOCK` (v321.1)

Yerli çekirdekten **tamamen ayrı** izole yan katman. Yalnız `isForeign === true` olan kartlarda
çalışır; yerli kartta girdiyi **aynı referansla** döndürür. `DOMESTIC_CORE_LOCK` dosyaları bu
katman yüzünden **değişmez** (git diff sıfır).

| Dosya | Rol | v321.0 sözleşmesi |
|---|---|---|
| `lib/foreign-engine.js` | **İzole yabancı yarış motoru** | `isForeignRace`, `adjustedWeights` (HP %60 düşük), `scoreHorse`, `applyToRanked`, `applyToPicks`, `applyPlanPolicy`, `describe`; DOM/ağ/depolama/`Math.random` yok |
| `tests/foreign-engine-v321.test.js` | Yabancı regresyon | Oaklawn 3–8, Penn National 1–6, Turfway Park 1–6; DIAMONDINTHEROUGH / SPLIT SUCCESS / ITWILLBEFUN / SHESASCHTICKLER kuponda; 999.99 hatasız; 4 kural pinli; yerli kart referans-eşit |
| `tests/foreign-bots-v3211.test.js` | Mikro-robot sözleşmesi | `GnyOtoriteBot` · `SatisKalkanBot` · `IlkTayBot` · `YabanciKgsBot` · `KulvarPistBot`: yabancı bültende **PASS**, yerli bültende **INACTIVE**; her robotun sinyali gerçek biçimli kartlarda doğrulanır |
| `fixtures/oaklawn-park-2026-12-18-v321-sim.txt` | Fikstür | 6 koşu; Gny 3.00 / KGS 132+Gny 4.80 / 999.99 / SATIŞ; **SİMÜLASYON** (TJK HTTP 429) |
| `fixtures/penn-national-2026-12-18-v321-sim.txt` | Fikstür | 6 koşu; AGF %49 / Gny 2.85 / HP 0; 999.99; SATIŞ; **SİMÜLASYON** |
| `fixtures/turfway-park-2026-12-18-v321-sim.txt` | Fikstür | 6 koşu; HP 0 + Gny 4.15 / HP 0 + Gny 2.30; KGS 155; 999.99; SATIŞ; **SİMÜLASYON** |

**Dört kural (yalnız yabancı):**
1. **Gny otoritesi / 999.99 koruması:** HP ağırlığı %60 düşer; `Gny >= 900` "yurt dışı oranı
   henüz açılmamış" sayılır ve AGF + Son 6'ya dönülür. `Gny <= 3.50` en yüksek taban puanı,
   `Gny <= 5.50` güçlü ikincil bonus (AGF 4./5. olsa bile havuzun üst sıralarına taşınır).
2. **HP = 0 koruması:** HP 0/boş ceza almaz; geçerli `Gny <= 4.50` ise "ilk kez start alan
   güçlü/hazır tay" bonusu alır.
3. **KGS yumuşatma:** 60+ gün ara cezası %75 azaltılır; 60–180 gün ve `Gny <= 6.00` ise ceza
   kesilmez.
4. **Veri eksik / satış kalkanı:** bu ayaklar "Daha net ayak"/"Tek" sınıfına girmez; bütçe
   elverdikçe en az 3–4 at taranır. Tek/Banko istisnası `dominantLeader`: sıra lideri aynı zamanda
   AGF lideri olmalı, koşudaki AGF toplamının en az **%55**'ini taşımalı (`DOMINANT_AGF_MIN = 55`),
   AGF toplamı en az 50 olmalı ve `overbetRisk.preventSingle` işareti bulunmamalı. Gny şartı yoktur.
   Kaos ayağı (KURAL B), şişkin AGF favorisi ve 6+ startta hiç kazanmamış Maiden lideri, bütçe güvenli tabana yettiği sürece tek ata inmez.

**Yabancı mikro-robotlar (v321.1, v322.0 — `FOREIGN_ENGINE_LOCK` içinde):**
| Robot | Görev | Orkestratör etiketi |
|---|---|---|
| `GnyOtoriteBot` | `Gny <= 3.50` / `<= 5.50` favori koruması; `Gny >= 900` (999.99) → AGF + Son 6 yedeği | `Gny Otorite Robotu · AKTİF` |
| `SatisKalkanBot` | SATIŞ / MAIDEN SATIŞ / veri eksik modu → tek at yasağı, 3-5 at taraması | `Satış & Kaos Kalkanı Robotu · AKTİF` |
| `IlkTayBot` | `HP = 0` + `Gny <= 4.50` → ceza yok, hazır tay bonusu | `İlk Tay (HP=0) Keşif Robotu · AKTİF` |
| `YabanciKgsBot` | 60-180 gün ara + `Gny <= 6.00` → yerli KGS cezası kesilmez | `Yabancı KGS Tolerans Robotu · AKTİF` |
| `KulvarPistBot` | 1400 m altı `St >= 11` → −2; değilse `St 2-7` → +1. Pist türü puan vermez (v352.3) | `Kulvar & Pist Uyum Robotu · AKTİF` |

Beşi de yalnız `isForeign === true` kartta çalışır; yerli bültende **INACTIVE** döner ve
puan/kupon matematiğine dokunmaz. Durum, Kurgu ve Analiz sekmelerinin üstündeki takip
robotu satırında (`#trackerRobotKurgu` / `#trackerRobotAnaliz`) gösterilir.

**Çift kilit kuralı:** `DOMESTIC_CORE_LOCK` ve `FOREIGN_ENGINE_LOCK` ayrı ayrı yeşil olmadan
push/deploy yoktur. Yabancı motor dosyası `lib/system-lock.json` kapsamındadır ve onaysız
değiştirilemez.

## 1d. Öğrenme Katmanı Kilidi — `LEARNING_LAYER_LOCK` (v328.0)

Yerli çekirdekten **tamamen ayrı** izole öğrenme ve teşhis katmanı. `scoring.js` ağırlıkları,
KURAL A bütçe dağıtımı, kupon matematiği ve arşiv veri şeması **değişmez**; bu katman yalnız
kendi öğrenme kayıtlarını saklar ve raporlar.

| Dosya | Rol | v326.0 sözleşmesi |
|---|---|---|
| `lib/learning-storage.js` | Hibrit kalıcı hafıza | `createHybridStore`, IndexedDB/localStorage/bulut adaptörleri, `mergeLearningStates`, `exportJson/importJson`, `probeAdapter`; `SUPABASE_URL`/`NEXT_PUBLIC_SUPABASE_URL` + gizli anahtar (tek bulut, v351) |
| `lib/learning-rotation.js` | Öğrenerek kaydırma (v351) | Yerli/yabancı ayrı pencere; sonuç önce kalıcı özete işlenir, işlenmemiş bülten silinmeden önce öğrenilir, sonra pencere kayar |
| `lib/robot-telemetry.js` | Karar defteri | 29 robotun ham delta/etiket/bayrağı (`captureBotDeltas`), Baş Orkestratör kupon/tek/banko/bütçe snapshot'ı; girdi mutasyonsuz |
| `lib/learning-engine.js` | İstatistiksel öğrenme | Yerli/yabancı izole havuzlar, robot karnesi, EWMA (adım ±%15, katsayı 0.50–1.50, 3 örneklem), orkestratör sapması, kök neden, walk-forward, yabancı HP/İdman kompanzasyonu |
| `lib/learning-diagnostics.js` | Teşhis | WRITE→READ→VERIFY→PERSIST→CLEANUP hafıza testi + kronolojik eğitim/test doğruluk testi |
| `lib/six-of-six-optimizer.js` | 6/6 kapsama | Riskli ayakta tek at engeli, AGF/model mutabakatı, 4–6 at hedefi, 5/6 kök neden derinliği, canlı tazeleme; kupon matematiğine dokunmaz |
| `lib/bulletin-auto-feeder.js` | Ham bülten hafızası | Normal analizde ham bülten + at metrikleri + 29 robot/orkestratör kararlarını saklar; sonuç yapıştırılınca tarih/hipodrom/kazanan ile eşler; pencereyi `learning-rotation` kaydırır; saf, saat enjekte edilir |
| `lib/race-dynamics-engine.js` | Yarış dinamiği | Gerçek timePace/start/kilo/sınıf/takı/KGS/jokey verisinden rol, tempo senaryosu, taktik niyet ve yerli/yabancı otopsi; veri yoksa `veri-yetersiz` |
| `api/learning-sync.js` | Bulut senkronu | GET/PUT/DELETE; `lib/cloud-store.js` (Supabase REST); durum ucu tablo/anahtar yoklar (`cloud_table_missing`, `cloud_auth_failed`); yoksa `{cloud:false}` |
| `tests/*v326*.test.js` | Regresyon | Depolama, telemetri, öğrenme, teşhis, bulut API ve kablolama |

## 1e. Arayüz Performans Kilidi — `UI_PERF_LOCK` (v326.1)

`index.html` CSS sanallaştırması, `script.js` parçalı çizim yardımcısı ve
`tests/ui-performance-v3261.test.js` bu kilidin parçasıdır. `content-visibility:auto`
kartı gizlemez; yalnız viewport dışındayken çizimi atlar ve `auto` intrinsic size ile
son ölçüyü hatırlar. `appendMarkupInChunks` yalnız 12'den fazla koşu kartında çalışır;
küçük listeler tek DOM yazımında kalır. Puanlama, kupon, öğrenme ve arşiv kodu değişmez.

**Sınır:** Öğrenilen katsayılar canlı `scoring.js` ağırlıklarına **yazılmaz**; 5 katlı
walk-forward + champion–challenger kapısı geçmeden çekirdek ağırlık değişmez. Öğrenme Merkezi
bunu şeffaf raporlar.

## 1c. Sonuç/Öğrenme Bağlantı Kilidi — `RESULT_LEARNING_LOCK` (v323.0 · v323.1 bülten upsert)

`DOMESTIC_CORE_LOCK` ve `FOREIGN_ENGINE_LOCK` dosyaları **değişmez**. Aşağıdaki izole
bağlantı katmanı yalnız sonuç → öğrenme akışını onarır; puanlama ağırlığı, kalibrasyon,
KURAL A/B ve kupon matematiği değişmez.

| Dosya | Rol | v323.0/v323.1 sözleşmesi |
|---|---|---|
| `lib/result-identity-guard.js` | Sonuç kimliği + bülten bağlama | `verify` (numara↔isim, mükerrer satır), **`linkContext`** (tek koşuda 3+ at no+isim eşleşmesi; eşitlikte null), `appendText` (OCR tekrarı) |
| `lib/coupon-results.js` | Kupon sonucu | `detectCouponNumberingMismatch`, **`synchronizeCouponResultsByName`** (numara farkında isimle öğrenme sürer), `evaluateCouponLegs`, `evaluateSixLegCoupons` |
| `lib/autonomous-mesh/blind-trainer-bot.js` | Kör kalibrasyon | `run`/`calibrate` (Node) + **`evaluateOutcomes`** (tarayıcı kronolojik kör test, yeni puan/agirlik yazmaz), `MIN_SOFTEN = 0.60` |
| `lib/autonomous-mesh/orchestrator.js` | 21 robot orkestratörü | **`blindTrain`** (kernel.guard), `health()` `blind-trainer` **wired:true (blind-calibration)** |
| `tests/result-learning-link-v323.test.js` | Kör testler | Senaryo A/B/C + blind-trainer + kablolama |
| `script.js` `archiveBulletin` | Bülten arşivi (**v323.1**) | `bulletinFingerprint(kind, record)` = tür+tarih+hipodrom+metin; aynı parmak izi → **upsert** (id/`savedAt` korunur, `updatedAt` tazelenir), farklı içerik → ayrı kayıt, metin boşsa birleştirme yok |
| `tests/bulletin-archive-dedupe-v3231.test.js` | Bülten upsert testi | Gerçek `script.js` fonksiyonları sanal kutuda: 2× program/2× sonuç → 1 kayıt; tür/tarih/şehir/metin farkı → ayrı kayıt |

**Kural:** numara farkı (`detectCouponNumberingMismatch`) öğrenmeyi kapatmaz; isim eşleşmesi
kanıt sayılır ve numara farkı uyarı olarak raporlanır. Uydurma eşleşme yoktur: eşitlik veya
isim uyuşmazlığında bağlanmaz.

## 1d. Mesafe ve Kilo Takip Mikro-Robotu — `DISTANCE_WEIGHT_LOCK` (v322.0)

`lib/distance-weight-tracker.js` (`window.RaceDistanceWeight`, `distance-weight-1.0.0`) **izole,
saf ve salt-okurdur**: DOM, ağ, depolama, `Math.random` ve saat yoktur. Yalnız önceki doğrulanmış
arşiv startlarındaki mesafe/kilo ile mevcut koşunun mesafesi/kilosu karşılaştırılır.

| Sözleşme | Kural |
|---|---|
| Çıktı | `weightDelta` (±kg), `distanceDelta` (±m), `effect` (`load`/`relief`/`mixed`/tek alan), `badge`, `detail` |
| Kıyas tabanı | Hem mesafesi hem kilosu olan **en yeni** arşiv startı; eksik alan kendi en yeni geçerli kaydından, uydurma yok |
| Arşiv yok | `status: "no-archive"`, `badge: "Arşiv Verisi Yok / İlk Koşu"` (hata yok) |
| Tolerans | 0,25 kg / 50 m altı "değişmedi" |
| Sızıntı | Aynı gün / gelecek tarihli start kıyasa girmez |
| Etki | **Puanlama, sıralama, kupon, KURAL A bütçe ve birim fiyat DEĞİŞMEZ**; yalnız `.intel-badge` rozeti |

Kablolama: `script.js` `scoreRace` → `RaceErrorBoundary.guard("distanceWeight", …)` →
`distanceWeightBadge(horse)` (`data-distance-weight`). `index.html` modülü `script.js`'ten önce
yükler; service worker ön önbelleğe alır. Test: `tests/distance-weight-tracker-v322.test.js` (10 test).

## 1e. Uzman Mikro-Robot Kilidi — `EXPERT_ROBOT_LOCK` (v324.0)

`DOMESTIC_CORE_LOCK`, `FOREIGN_ENGINE_LOCK` ve `RESULT_LEARNING_LOCK` dosyaları **değişmez**.
Aşağıdaki üç robot ve koşu türü kilidi **izole ek katman** olarak çalışır; puanlama ağırlığı,
kalibrasyon, KURAL A/B bütçe matematiği ve birim fiyat değişmez.

| Dosya | Rol | v324.0 sözleşmesi |
|---|---|---|
| `lib/autonomous-mesh/class-delta-bot.js` | **R19 Sınıf ve Grup Geçiş Robotu** | `SERT_GRUPTAN_GELİYOR` (+4.0), `1. DERECE BANKO ADAYI`, `SINIF_ATLAMA_TUZAĞI` (−3.5 + tek yasak). Önceki sınıf/HP alanı yoksa **sinyal yok**. |
| `lib/autonomous-mesh/last6-context-bot.js` | **R20 Son 6 Bağlam ve Affetme Robotu** | `WEIGHTS = [1.0, 0.85, 0.70, 0.50, 0.50, 0.50]`; `YANILTICI_FORM` (farklı pist/mesafe/yaş/şehir affı), `KİLO_AVANTAJI` (+2.5). Bağlam verisi yoksa affetme yok. |
| `lib/autonomous-mesh/trackside-micro-signal-bot.js` | **R21 Saha ve Mikro Sinyal Robotu** | 8 sinyal: `AGF_YÜKSELİŞİ` +1.5, `TAKI_DEĞİŞİKLİĞİ` +1.5, `HEDEF_YARIŞ` +2.0, `EKÜRİ_HEDEF_AT` (bilgi), KGS bantları (0-7 / 60-150 / 180+), kısa mesafe kulvarı (±1.5), DS / fazla kilo / satılık tek yasağı, `(Koşmaz)` izolasyonu. |
| `lib/race-type-lock.js` | **RACE_TYPE_LOCK + AGF_SHIELD** | Koşu türünü sınıflandırır: Grup 1-3 / Açık / KV 6-9 / Şartlı 2-5 ve Maiden istisnası (AGF ≥ %55 + açık ara fark) serbest; Handikap 13-17 / Satış 1-4 / Şartlı 19 / Maiden → `annotateLegs` birimlere `preventSingle` yazar. **v350'den beri bu işaret canlı tek kararını belirlemez;** son sözü 11. bölümdeki `decideSingles` / `dominantLeader` söyler. AGF kalkanı geçerlidir: AGF ≥ %35 favorisi model lideri sabit kalacak şekilde 2. sıraya çekilir + `mustInclude` (sayaç/kolon değişmez). |
| `tests/class-delta-r19-v324.test.js` | R19 regresyon | İzmir 20.12.2026 7. Koşu (CALL ME FREE H16→H15) ve 6. Koşu (KLEIN vs KARA BERELİ) **SİMÜLASYON** senaryoları + veri yokluğu + determinizm |
| `tests/last6-context-r20-v324.test.js` | R20 regresyon | Ağırlıklar, bağlam affı, kilo avantajı, veri yokluğu, determinizm |
| `tests/trackside-micro-r21-v324.test.js` | R21 regresyon | 8 sinyalin tamamı, KGS bantları, kulvar, tek yasakları, determinizm |
| `tests/race-type-lock-v324.test.js` | Kilit regresyon | Sınıflandırma, Maiden istisnası, `preventSingle` → `noSingle`, AGF kalkanı, rapor |
| `tests/v324-wiring.test.js` | Kablolama | v324 üç robotu, index/SW/script yüklemesi, kaynak saflığı (v325.0'da 29 robot / 27 bağlı) |

**Sıra kilidi:** R19/R20/R21 toplam yan sinyali orkestratörde ±4.0 ile sınırlıdır
(`TOTAL_CAP`); `lib/race-edge-protection.js` `capSideSignals` ayrıca çekirdek puana göre ±4.0
uygular. Yeni robotlar `RACE_BOTS_ENABLED` kapalıyken (Node kapıları) girdiyi **aynı referansla**
döndürür; altın testler bu yüzden değişmez.

## 1f. Tek Kutu (OMNI) ve R22-R26 Mikro-Robot Kilidi — `OMNI_PASTE_LOCK` (v325.1.1)

`DOMESTIC_CORE_LOCK` (20 dosya), `FOREIGN_ENGINE_LOCK`, `RESULT_LEARNING_LOCK` ve
`EXPERT_ROBOT_LOCK` dosyaları **değişmez**. Aşağıdaki katman yalnız **ek** çalışır;
23 ölçütlü puanlama, kalibrasyon, KURAL A/B bütçe matematiği ve 1.25/1.00 TL birim fiyat
**aynen korunur**. Tüm çağrılar `RaceErrorBoundary` / `mesh-kernel.guard` içindedir; veri
yoksa robot **nötr** döner (uydurma sinyal yok).

| Dosya | Rol | v325.0 sözleşmesi |
|---|---|---|
| `lib/omni-paste-parser.js` | **Tek kutu OMNI ayrıştırıcı** | Bülten + `Detaylı At Karşılaştırma` + `İdman Bilgileri` + `At Karşılaştırma` bloklarını **sıra bağımsız** ayırır; `analyze`, `attachToRaces`, `cleanBulletinText`; **v325.1.1:** yardımcı bloklar `helperRanges` ile bülten metninden tamamen strip edilir, `programText` tam metne düşmez; bugün/gelecek tarihli geçmiş satırı **atılır**; memoize ve deterministik |
| `lib/autonomous-mesh/pace-style-bot.js` | **R22 Tempo ve Stil Robotu** | 3+ kaçakta kapanışçıya `TEMPO_AVANTAJI` (+2.0), tek kaçakta `BEYAZ_BAYRAK_AYNA` (+2.0). Stil verisi yoksa sinyal yok |
| `lib/autonomous-mesh/apprentice-weight-bot.js` | **R23 Aparanti ve Hafif Kilo Robotu** | H13-H17 + AP + 50-54 kg + son 3 tabela + 60+ kg rakip → `HAFİF_KİLO_TEHDİDİ` (+2.0); `+1.50/+2.00` fazla kilo → `JOKEY_FAZLA_KİLOSU` + `preventSingle` |
| `lib/autonomous-mesh/market-liquidity-bot.js` | **R24 Piyasa Derişikliği Kalkanı** | İlk-2 AGF ≥ %60 ise `KIRILGAN_FAVORİ` teşhisi ve AGF %4-8 bandından `ORTA_SÜRPRİZ_KORUMA` danışmanı; `mustInclude` yalnız OMNI verisi aktifken |
| `lib/autonomous-mesh/gallop-quality-bot.js` | **R25 Galop Kalite Robotu** | `omniWorkout.times` 600/400 m eşikleri (İngiliz 37.0/24.0 · Arap 41.0/26.5) → `GALOP_POZİTİF` (+1.5); veri yoksa nötr |
| `lib/autonomous-mesh/pedigree-track-bot.js` | **R26 Orijin ve Mesafe/Pist Robotu** | Yalnız OMNI geçmişi/idmanı olan atlarda Maiden/Şartlı 1 veya mesafe/pist değişiminde `ORİJİN_UYUMLU` (+1.5) |
| `tests/omni-paste-v325.test.js` | OMNI regresyon | Dört blok sıra bağımsız, bugün sızıntısı yok, atla eşleştirme, eksik veride uydurma yok, memoize/determinizm |
| `tests/omni-paste-strip-v3251.test.js` | **v325.1.1 strip regresyon** | 8 koşuluk bülten + geçmiş/idman/istatistik birlikte: yardımcı satırlar (`ŞARTLI 5`, `Handikap 15`, `Tarih`) `programText`/`cleanBulletinText` içinde YOK; çekirdek parser **8 koşu**, N sütunu uyarısı YOK |
| `tests/mesh-r22-r26-v325.test.js` | R22-R26 regresyon | Her robotun pozitif/negatif/veri yokluğu davranışı, `mustInclude` taşıması, 29 robot / 27 bağlı, kaynak saflığı |
| `tests/v325-wiring.test.js` | Kablolama | `v325.1.1` sürüm damgası, index/SW OMNI + R22-R26 yüklemesi, tek kutu rozetleri |

**Kırmızı çizgi:** R24 `mustInclude` yalnız `RACE_OMNI_PASTE_ACTIVE` açıkken uygulanır; R26
yalnız OMNI geçmişi/idmanı varsa çalışır. Böylece altın testler (İstanbul, Cranbourne,
Penn National, TJK kopyası) ve KURAL A merdiveni **birebir** korunur.

## 2. Sistem kilidi (tüm üretim yüzeyi)

`lib/system-lock.json` istemci varlıklarını, `api/`, `lib/`, `scripts/`,
`db/migrations/`, `.github/workflows/`, `vercel.json`, `package-lock.json` ve
`aygir_veritabani.json` dosyalarını hash'ler. Onaylı değişiklik:

```bash
node scripts/lock-system.js --approve "<gerekçe>" --by "<onaylayan>"
```

Onay kaydı `{file, sha256, approvedBy, date, reason}` taşır. Onaysız değişiklik,
yeni üretim dosyası veya silinen dosya `npm run lock:verify` ve `npm test` kapısını kırar.

## 3. Sözleşme (contract) testleri

| Test | Pinlediği sözleşme |
|---|---|
| `lib/strict-normalizer-v320.test.js` | Strict normalizer imzası/stats, 999.99/0/`-` → null, HP/s20/İdman null, ganyan `-` koşmaz, eküri izolasyonu, çift AGF havuz eşlemesi, master gate 1-at çöküşü yok |
| `tests/penn-national-2026-12-18.test.js` | Penn National 8 koşu, 1,00 TL, 1–6 / 3–8 havuzları, çift AGF satır eşlemesi, Koşmaz eleme, 2. Altılı güvenli yedeğe düşmez |
| `tests/tjk-copy-agf-continuation-v3201.test.js` | **v320.1** tam TJK kopyası (Penn National + Turfway Park, 3–6. koşularda çift AGF devam satırı): yanlış `Eksik kopyalama` uyarısı YOK, gerçek yarım satırda uyarı VAR, 1. ve 2. Altılı ≥2 at/ayak ve Koşmaz elenmiş, kupon determinist |
| `tests/cranbourne_2026_12_18.test.js` | Yabancı kart 1,00 TL, AGF %90/Gny %10, Koşmaz ve KGS dar ayak kuralları |
| `lib/golden-istanbul-2026-11-15.test.js` | Yerli altın kart: 432 kolon / 540 TL, sıra ve olasılık |
| `tests/golden-regression-lock.test.js` | Birim fiyat, CSS/mobil sözleşmesi, `(Koşmaz)`, 18 mikro-robot, İzmir #11 |
| `lib/full-freeze.test.js` | 20 çekirdek hash, kilit kapsamı, KURAL A, birim fiyat, `bulletin-session` saflığı |
| `lib/double-layer-audit.test.js` | Dört katman raporu; onarım yetmezse plan korunur, UYARI rozeti |
| `lib/master-audit-gate.test.js` | Yerel kalkan sinyalleri, dar ayak/maiden/kaos/bütçe kilitleri, 3 onarım |
| `lib/architecture-guards.test.js` / `lib/pipeline-determinism.test.js` | Üretimde yalnız OCR adaptörü üretici model çağırır; çekirdek deterministik ve ağsız |

## 4. Zorunlu kapılar (hepsi yeşil olmadan push/deploy yok)

```bash
npm run lock:verify
npm test
npm run test:golden
npm run build
npm run coupon:gate
npm run verify:engine
npm run ui:health
npm run ui:health:browser
```

`.github/workflows/ci-lock.yml` ve `.github/workflows/test.yml` her `push` / `pull_request`
işleminde, `.github/workflows/auto-deploy.yml` ise yalnız `release/**` dallarında **tam test
paketini + tüm altın testleri** çalıştırır. Tek bir test kırmızıysa `auto-deploy`
`main`'e merge etmez ve Vercel yayına almaz.

## 5. Sürüm hizası

`service-worker.js` `CACHE_NAME`, `index.html` rozeti (`Sürüm vNNN`), `script.js`
`APP_VERSION` ve `AGENTS.md` `- Cache:` satırı **aynı** sürümü taşır
(`lib/release-guards.test.js` pinler). v325.1.1 için dördü de `v325.1.1`'dır.


## 9. Sonuç Format Adaptörü — `RESULT_FORMAT_ADAPTER` (izole, v326.2)

`lib/result-format-adapter.js` kilitli `parser.js` / `scoring.js` dosyalarına dokunmaz; yalnız
çekirdek parser bitiriş sırasını okuyamadığında `script.js` içinden devreye girer.

- `recover(text, { programRaces })` yalnız metinde açıkça yazılı sırayı okur; sıra yoksa
  `unread` üretir, at/sıra uydurmaz.
- `pendingResultRecords(bulletins)` yalnız bekleyen ham sonuç kayıtlarını seçer.
- `npm run lock:verify` bu dosyayı da kapsar; değişiklik onay kaydı ister.

## 10. v329.0 — Etiket tekilliği, KURAL B ekonomi yolu ve dominant favori

Bu sürümde **üç çekirdek dosya** bilinçli olarak değişti; manifest ve kilit onayı aynı commit'tedir.

- `parser.js` — `TACK_CODES`'a `ÖG` eklendi (takı kodu at adına yapışmaz). Ayrıştırma kuralları,
  puanlama ve kupon değişmedi.
- `scoring.js` — `drawFitScore` 1900 m ve üzerinde dış kulvar/DS/kalabalık saha cezasını %60'a
  indirir; **yalnız** `distanceFit`/`trackFit` geçmişi olmayan atlarda. Arşiv bağlamlı kartlarda
  ceza birebir aynıdır (altın kart skorları/planı değişmedi). `CORE_WEIGHT_CONFIG` dokunulmadı.
- `lib/coupon-protection.js` — **dominant favori**: AGF lideri ≥ %70 **ve** çekirdek puan farkı
  ≥ 12 olan **sınıflı** ayak (Maiden/Şartlı/Handikap/KV/Grup/Satış) `maxPicks: 1` ile tek ata
  iner; tasarruf zorlu/kaos ayaklara gider. Açık koşularda uygulanmaz. KURAL A/B korunur.
  **v350'den beri tek kararını bu kural vermez** (bkz. 11. bölüm); yalnız tek kararı verilmiş ayakta
  koruma tabanını 1 ata indirir.

Kilit dışı ama onaylı yüzey: `lib/coupon-engine.js` (KAOS_AGF 25→15, KAOS_SPREAD 8→6, tek at
etiketi), `lib/v290-locks.js` (5+ at: kaos bayrağı yoksa `wide` / "Geniş tarama"), `lib/analysis-guard.js` (`missingData` arşiv ölçütlerini de raporlar), `script.js`
(motor rozeti basılmaz; plan etiketi tek kaynak).

**Kural:** bu dosyalardan biri değişecekse `node scripts/lock-system.js --approve "<gerekçe>" --by "<onaylayan>"`
çalıştırılır; çekirdek dosyalarda ayrıca `lib/frozen-manifest.json` aynı commit'te güncellenir.

## 11. v350.0 — Tek kuralı, piyasa çapası ve yabancı kart

- **Tek (banko) kararının tek kaynağı** yerlide `lib/live-chain.js` `decideSingles` (AGF payı ≥ %50),
  yabancıda `lib/foreign-engine.js` `dominantLeader` (≥ %55). Eski bölümlerde yazan koşu türü ve
  Maiden tek yasakları ile v350 öncesinin Gny şartı kupona artık uygulanmaz; `lib/race-type-lock.js` yalnız AGF kalkanı ve
  sınıf etiketi verir.
- `MARKET_ANCHOR` (yerli 0,2 · yabancı 0,9) robot tavanından sonra çalışır; `scoring.js` değişmedi.
- `FOREIGN_ENGINE_LOCK`: `foreign-engine-1.2.0`. `DOMINANT_ODDS_MAX` kaldırıldı.
- **Kapı:** bu kurallardan biri değişecekse önce `npm run blind:gate` çalışır; yerli ve yabancıda
  6/6, 5/6+ ve tek isabeti v350 satırının altına düşen değişiklik yayına alınmaz.

## 12. v351.0 — Tek bulut kapısı, öğrenerek kaydırma ve temiz arşiv

- Puanlama ve kupon çekirdeği (dondurulmuş 20 dosya) **değişmedi**. `CORE_LOCK.json` içinde yalnız
  öğrenme katmanının üç dosyası onaylı güncellendi: `lib/learning-storage.js`,
  `lib/learning-engine.js`, `api/learning-sync.js`.
- `lib/cloud-store.js` Supabase'e tek erişim kapısıdır; başka dosya doğrudan `/rest/v1/` çağırmaz.
  `lib/archive-store.js` yarış arşivinin tek okuma/yazma kapısıdır.
- `lib/learning-rotation.js`: öğrenilmeyen ham bülten pencereden **çıkamaz**.
- `import-tjk-history.js`: at numarası programla doğrulanamayan koşu arşive yazılmaz.
- Günlük model görevi yalnız rapor üretir (`activation: blind-gate-required`); ağırlık değişikliği
  `npm run blind:gate` geçmeden yayımlanmaz.

## 13. v351.1 — Sessiz hata onarımı

- Puanlama, kupon ve öğrenme çekirdeği **değişmedi**. `lib/personal-race-archive.js` okuyucuya metinle
  birlikte kaydı da verir; `script.js:savedBulletinRaces` sonuç kaydını ham metninden okur.
- `import-tjk-history.js` ve `api/model-refresh.js`: ulaşılamayan veya eksik okunan TJK eşitlemesi
  başarı olarak bildirilmez.

## 14. v352.0 — Tam otomatik FIFO hafıza

`lib/memory-fifo.js` sistem kilidine eklendi (`lib/system-lock.json`). Dondurulmuş 20 dosya ve `CORE_LOCK.json`
değişmedi. Puanlama modülleri bu dosyayı okumaz; geriye dönük kayıtlar (`retrospective: true`) ağırlık
eğitimine ve isabet kıyasına girmez.

## 15. v353.0 — Denetçi mikro-robotlar, görev ayrımı ve robot envanteri

Dondurulmuş 20 dosya ve `CORE_LOCK.json` **değişmedi**. Yeni modüller saf ve izoledir (DOM, ağ, depolama yok), puana
ve kupon matematiğine girmez; bayrakları `lib/feature-flags.js` içindedir.

| Dosya | Rol | Sözleşme |
|---|---|---|
| `lib/data-sanity-bot.js` | **Veri Sağlığı Bekçisi** (`dataSanity`) | **Durdurur:** AGF toplamı %50 altında kalan yarım koşu, ikinci yarış günü başlığı veya geriye giden koşu saati, aynı atların iki koşuda okunması (≥4 at ve ≥%60). **Uyarır:** arada eksik koşu numarası, kartın tamamında boş HP (yerli), %90 altında sıklet/jokey. 870 gerçek kartta durduran yanlış alarm 0 |
| `lib/transition-form-bot.js` | **Mesafe / Pist Geçiş ve Form İvmesi** (`transitionForm`) | Yalnız bilgi rozeti: pist değişimi, o pistte ilk kez, en uzun/en kısa mesafe (≥200 m), aynı pist ve ±200 m'de son 3 derece yönü. "İlk kez" için en az 3 kayıtlı start |
| `lib/learning-audit-bot.js` | **Öğrenme ve Kalibrasyon Denetçisi** (`learningAudit`) | Son 10 sonuç gününün kazananları puanlamanın okuduğu at geçmişinde mi; yanlış tek, kaçan sürpriz, okunamayan sonuç, kullanılan ağırlık ve bekleyen aday |
| `lib/edge-leg-guard.js` | **Ayak ve Kupon Koruması** | `race-edge-protection.js`'ten ayrıldı: eküri tekilleştirme, tek yasağı, en az seçim tabanı. Puan hesaplamaz; ayırma ölçümde bayt-eşit. Dışa açık adlar `RaceEdgeProtection` üzerinde kalır |

**Mesh envanteri (29 robot):** 3 robot zincirde değildir (`noise-cleaner`, `price-classifier`, `timing`). 5 robot çağrılır ama
okuduğu alan gelmediği için etkisi 0'dır (`waiting-for-data`): `class-delta`, `gallop-quality`, `pedigree-track` (karşılaştırma
ve idman tablosunun alanları `scoring.js` alan listesinde yoktur), `pace-style` (hiçbir bülten stil yazmaz) ve
`bulletin-drift` (iki ayrı okuma anı karşılaştırılmaz). 1f bölümündeki R22, R25, R26 ile 1e'deki R19 satırları bu yüzden bugün puana etki etmez.
Bu alanlar ancak `npm run blind:gate` geçerse bağlanır.

## 16. v353.1 — Galop arşivi

| Dosya | Rol | Sözleşme |
|---|---|---|
| `lib/workout-archive.js` | Galop kayıtlarını paketler, birleştirir, kapsamını sayar | Saf; puanlama zinciri ve kör kapı okumaz; yarıştan sonraki veya tarihsiz idman yazılmaz |
| `lib/workout-collector.js` | Günlük görevde eksik toplantıların idmanını Supabase'e yazar | Günde en çok 6 toplantı; ilk 429'da durur ve bildirir; sonuç eşitlemesini etkilemez |

## 17. v356.0 — Kayıp karnesi ve kupon kör testi ekranı

Dondurulmuş 20 dosya ve `CORE_LOCK.json` değişmedi. İki parça da yalnız okur; puan, sıra, tek kararı ve kupon bunları okumaz.

| Dosya | Rol | Sözleşme |
|---|---|---|
| `lib/loss-scorecard.js` | **Kayıp karnesi** (`lossScorecard`) | Saf. Kurgu arşivi + `raceArchive` okur, kayda yazmaz. Aynı altılının son kurgusu, yarış gününden sonra kurulmamışsa sayılır; sonucu bilinmeyen ayak kayıp sayılmaz |
| `scripts/blind-gate.js` | **Kör kapı** | Yerli kartta En İyi Derece ve boş derecenin arşiv tahmini canlıdaki biçim ve sırayla bağlanır; kıyas testi `tests/v356-blind-best-time.test.js` |
| `scripts/coupon-blind-summary.js` → `data/coupon-blind-summary.json` | **Ekrandaki kör test** | Sayılar yalnız `blind-gate.js` ölçümünden yazılır; ölçülen kodun parmak izi tutmazsa test kırmızı olur |

## 18. v356.1 — Çırak jokeyin geçmişi

Dondurulmuş 20 dosya, `CORE_LOCK.json` ve ağırlıklar değişmedi.

| Dosya | Rol | Sözleşme |
|---|---|---|
| `lib/race-context.js`, `lib/intelligence/support.js` → `jockeyKey` | **Jokey arama anahtarı** | Yalnız adın sonundaki çırak ekini (AP / Apranti) atar; görünen ad, kilo ve çırak kuralları değişmez |
| `fixtures/blind/apprentices.json.gz` | Kör testte çırak binişleri | Resmî programdan; yalnız puanlanan koşuya eklenir, geçmişe eklenmez |
| `scripts/blind-gate.js` → `FOREIGN_FORM`, `scripts/foreign-cards.js` | **Ölçüm adayı** (yabancı form düzeltmesi) | Canlı kod adayı tanımaz. Katsayı (0,017) ve başlangıç günü (2026-12-28) sonuca bakıp değiştirilmez; canlıya alma kullanıcı onayı ister |
| `scripts/blind-gate.js` → `MAIDEN_NO_SINGLE`, `scripts/domestic-meetings.js` | **Ölçüm adayı** (yerli Maiden tek yasağı) | Canlı kod adayı tanımaz. Eşikler (AGF 35, 1,5 sn) ve başlangıç günü (2026-12-28) sonuca bakıp değiştirilmez; canlıya alma kullanıcı onayı ister |
| `scripts/blind-gate.js` → `VETERAN_BEST_TIME` | **Ölçüm adayı** (yerli, en iyi dereceli veteran) | Eşikler (8 yaş, HP 85) ve başlangıç günü (2026-12-28) sabittir; tek ayaklara dokunmaz; canlıya alma kullanıcı onayı ister |

## 19. v357.0 — Dedektif Robot (gölge)

Dondurulmuş 20 dosya, `CORE_LOCK.json` ve ağırlıklar değişmedi. Puan, sıra, tek kararı ve kupon bu parçaları okumaz.

| Dosya | Rol | Sözleşme |
|---|---|---|
| `lib/intelligence/detective-bot.js` | **Dedektif Robot** (`detectiveBot`) | Saf: DOM, ağ, depo, saat yok; girdiye yazmaz. Geçmiş yalnız koşu gününden önceki satırlardır; başlamış koşu izlenmez. Ölçülemeyen sinyal `null` kalır. `decide()` hiçbir şeyi açmaz. Eşikler (`RULES`, `GATE`) sonuca bakıp değiştirilmez |
| `script.js` → `observeDetective`, `detectiveCoupons` | Bağlantı | Kupon çizildikten sonra, boşta ve hata sınırı içinde çalışır; yalnız `state.detective`'e yazar. 300/1200 TL kıyası canlı kuponun girdisiyle ayrıca kurulur |
| `scripts/detective-archive.js` → `data/detective-archive.json` | Geçmiş arşiv raporu | Aynı modülle ölçülür; modülün parmak izi tutmazsa test kırmızı olur |

## 20. v357.1 — Tam denetim

Dondurulmuş 20 dosya, `CORE_LOCK.json` ve ağırlıklar değişmedi. Puan, sıra, tek kararı ve kupon değişmedi.

| Dosya | Rol | Sözleşme |
|---|---|---|
| `lib/archive-outcome-cache.js` | **Arşiv puanlama önbelleği** (`RaceArchiveOutcomeCache`) | Saf. Anahtar = ayarlar + koşu gününe kadarki (o gün dahil) bütün satırlar + koşunun kendisi. Geçmiş `date < koşu günü` kuralıyla okunduğu sürece geçerlidir; bu kural değişirse anahtar da değişmelidir |
| `script.js` → `archiveOutcomeSalt` | Önbellek ayarları | Puanlamanın satır dışında okuduğu her şey burada durur; yeni girdi eklenirse listeye yazılır |
| `script.js` → `predictionIsForeign` | Tahminin kapsamı | Boş ülke kodu "yerli" demek değildir; kanıt yoksa yabancı da denmez |
| `scripts/blind-backtest.js`, `pace-ablation.js`, `domestic-weight-audit.js` | Ölçüm betikleri | Arşivi yalnız `lib/archive-file.js` ile okur; `tmp/archive-before-import.json` yalnız sabit test girdisidir |

## 21. v358.0 — Sert denetim

Dondurulmuş 20 dosya, `CORE_LOCK.json` ve ağırlıklar değişmedi.

| Dosya | Rol | Sözleşme |
|---|---|---|
| `lib/form-parser.js` | **"Son 6" hanesinin tek kaynağı** | `finishesOf` / `actualStarts` gerçek okumadır (`0` = 10. ve gerisi) ve ekranda kullanılır; `placesOf` / `scoringStarts` puan hattıdır, `0`'ı saymaz. Puan hattı yalnız kör kapıyla değişir (`--candidate=form-tenth`). Başka dosyada hane ayrıştırılmaz |
| `lib/error-boundary.js` | Hata sınırı | Çöken katman ekranı durdurmaz ama sayılır; `failures()` analiz özetinde kırmızı uyarı olur. Boş `catch` yerine `reported(ad, yedek)` kullanılır |
| `lib/live-chain.js` | Canlı zincir | Koruma (`guard`) verilmezse robot hatası yükselir; ölçüm kapıları çöken robotla sessizce ölçüm yapamaz |
| `tests/v358-no-lookahead.test.js` | Sızıntı kilidi | Gelecek silinir, günün sonucu ters çevrilir; özellikler tek hane değişmez |
| `.github/workflows/auto-deploy.yml` | Yayın | main ilerlemişse birleşik ağaç yeniden sınanmadan gönderilmez |

## 22. v358.1 — Kilit açık onarım

Kullanıcı "Kilidi aç" onayıyla `scoring.js`, `lib/master-audit-gate.js` ve `lib/learning-storage.js` değişti; kör kapıda kupon ve tek isabeti aynı.

| Dosya | Rol | Sözleşme |
|---|---|---|
| `scoring.js` → `measured` | Sayı okuma | Yazılmamış değer `null` kalır; 0 yalnız gerçekten 0 yazılmışsa 0'dır |
| `lib/master-audit-gate.js` → `startsOf` | Start sayısı | "Son 6" hane sayısı alt sınırdır; `startStarts` tek başına yeterli kanıt değildir |
| `lib/learning-storage.js` → `createIndexedDbAdapter` | Kalıcı kayıt | Başarı yalnız işlem tamamlanınca bildirilir |
| `lib/coupon-ladder.js` → `singleBan` | Tek yasağı | 0 hanesini start saymaz; sayan aday kör kapıdan kaldı |

## 23. v359.0 — Şef onarımı ve Muhakeme Ortağı

Dondurulmuş dosyalar, `CORE_LOCK.json` ve ağırlıklar değişmedi; 20 örnek kartta puan ve kupon bayt-eşit.

| Dosya | Rol | Sözleşme |
|---|---|---|
| `lib/astra-orchestrator.js` → `draftPick` | Şef'in kupon özeti | Yalnız ilk `count` seçim okunur; ayak, koşu numarasından eşlenir |
| `lib/local-astra-core.js` | Yerel uzman kopyası | `null` AGF payı 0 sayılmaz; son yarış en sağdaki hanedir |
| `src/reasoning/` | Muhakeme Ortağı | Yalnız okur; yalnız `RaceReasoningHost.explain` ile çağrılır; 2 sn sınır, söz hiç reddedilmez. Sistem kilidinin dışındadır |
