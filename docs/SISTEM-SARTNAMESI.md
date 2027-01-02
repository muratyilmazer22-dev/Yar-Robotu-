# Yarış Robotu — Sistem Mimarisi, Matematiksel Şartname ve Kurgu Kuralları

Bu belge sistemin bağlayıcı sözleşmesidir. Çekirdek modüllerde (`parser`, `scoring`,
`coupon-optimizer`, `pipeline`) `Math.random` veya olasılıksal LLM üretimi kullanılmaz.
Üretken AI yalnızca isteğe bağlı OCR katmanında metin çıkarmak için izole çalışır; sıralama,
puanlama ve kupon kararı vermez. Uygulama içinde **Analiz → Sistem şartnamesi** bölümünde
özeti görünür.

## 0. Canlı karar yolu (v382.0)

1. **Olasılık.** AGF yayınlanmış koşuda atın kazanma olasılığı
   `softmax(üs × ln(AGF payı) + LightGBM ağaçları + bilgi katmanı)` ile bulunur (`lib/win-probability.js`,
   `lib/win-model.js`). Üs yerlide 1, yabancıda 0,815'tir (favori şişkinliği düzeltmesi). PUAN, Model % ve sıra bu
   olasılıktan gelir. AGF yoksa olasılık yazılmaz; sıra aşağıdaki 3. bölümün puanıyla kurulur.
   **Yerlide** bu olasılığın yerine uzun geçmiş katmanı geçer (`lib/long-history.js`):
   `softmax(ln(AGF payı) × (1 − 0,46 × altılı zorluğu) + 0,50 × ağaçlar + 0,66 × gidişat ağı + 0,07 × ln(1 + son galibiyet farkı) + 0,11 × az tanınma)`. Girdiler v364 ölçütleri, atın son 8 koşusu, isim
   oranları, AGF üstü dereceler, kendi handikap puanımız ve start kulvarıdır (`lib/own-handicap.js`, v368); ayrıca bütün
   derecelerin birlikte çözüldüğü zincir puanı, taze kulvar yanlılığı, atın geçen koşusundaki kulvar şansı ve son
   rakiplerinin sonradan yaptığıdır (`lib/chain-rating.js`, v370). Kart işaretleri (`lib/card-signals.js`, v376) bültende yazan cinsiyeti,
   aynı sahibin ikinci atını, aradan sonraki kaçıncı koşu olduğunu ve hipodromda favorinin tutma oranını ekler.
   Gidişat ağı (`lib/form-sequence.js`, v377) atın son 8 koşusunu sırayla okuyan, 6 tohumlu küçük bir sinir ağıdır; bültendeki
   "DS" (dışarıdan start) işaretini ve kendi gücümüzün sırasını da görür.
   Koşu içi konum (`lib/running-position.js`, v378) geçmiş koşuların resmî sonuç PDF'inde yazan "Son 800" sürelerinden atın önde mi
   geriden mi gittiğini, nasıl kazandığını ve bu hipodromdaki geçmişini iki sese de ekler. Günlük görev süreleri arşive yazar
   (`results.last800`, `lib/tjk-pdf.js`); süre yazmayan koşu konum üretmez, koşulacak koşu için konum söylenmez.
   Gözden kaçan at (`lib/overlooked-horse.js`, v379): atın son galibiyetini kaç boy farkla aldığı, kendi gücümüzün belirsizliğinin
   sahadaki sırası (az tanınan at) ve altılının öteki beş ayağının ortalama zorluğu (AGF entropisi, ortalamadan farkı). Zor altılıda
   halkın payı az, kolay altılıda çok sayılır. Altılı, kuponun okuduğu plandan okunur; bir ayağının AGF'si yoksa düzeltme yapılmaz.
   Hesaplanamazsa v364 olasılığı kalır.
   **Yabancıda** v364 olasılığının yerine yabancı uzun geçmiş katmanı geçer (`lib/foreign-history.js`, v382, bayrak `foreignHistory`):
   `softmax(ln(AGF payı) + 0,35 × ((üs − 1) × ln(AGF payı) + ağaçlar) + 0,6 × gidişat ağı)`. Girdiler bültende yazanlar (handikap
   puanı, son 6, ara, kilo, yaş, cinsiyet, takı, koşu türü, start), jokey, antrenör ve baba oranları, hipodrom + pist + mesafeye göre
   start kulvarı, ülkede AGF sırasının tutma oranı, altılının öteki ayaklarının zorluğu ve atın geçmişidir: son 10 koşusu, bitiş
   sıralarından okunan gücü, halkın ona biçtiği değer (`lib/foreign-form.js`). İsim sayaçları yayınla gelir; at geçmişini günlük görev
   resmî yabancı sonuç dosyalarından yazar, uygulama `/api/foreign-form`dan okur ve yalnız kart gününden önceki sonuçları kullanır.
   AGF yoksa, geçmiş okunamadıysa ya da kart eğitim dönemindeyse v364 olasılığı kalır ve geçmişin alınamadığı ekranda yazar.
   **Kart kilidi** (`lib/card-lock.js`, v372): uygulama sürümü gün içinde değişirse kart ilk sürümün hesabıyla kalır,
   `p = p_ilk × (AGF payı / ilk AGF payı)^üs`, toplam 1'e bölünür. İlk analiz ve kupon kuralı değişmez.
2. **Bilgi tabanı.** Hipodrom, pist, mesafe, koşu türü, tempo ve at dinamikleri için `gerçekleşen / AGF'nin beklediği`
   sayımı (`lib/race-knowledge.js`). `|z| ≥ 2` eğilim, `|z| ≥ 3,7` kanıtlı. Girilen her sonuç sayıma eklenir;
   yalnız `kayıt günü < koşu günü` olan kayıt okunur.
3. **Kupon.** `lib/free-single.js`, kolon sınırı içinde `Σ ln(kapsam)` en yüksek dağılım; tek sayısı serbesttir, karışık
   ayağa da tek yazılabilir (v383). Bütçe < 300 TL: her bütçenin kendi en iyisi, KURAL A geçerli değildir. Bütçe ≥ 300 TL,
   yerli: merdiven 300 TL'nin en iyisinden başlar, 600 · 1200 · 2400 · 4800 durakları bir öncekini içerir; adım sırası bütçeyi
   görmez (KURAL A). Yabancıda ≥ 300 TL: `lib/value-ladder.js`. `freeSingle` bayrağı kapalıysa bütün bütçelerde `lib/value-ladder.js`.
   **Parçalı kupon** (`lib/split-coupon.js`, v374, v375): tek kuponun yanında ikinci kart. Bir ayağın sıralı atları iki ardışık
   gruba ayrılır, her grup kendi kuponunu alır; kolonlar ayrıktır, `P(6/6) = Σ kuponlar`, kupon başına en az 20 TL. Yerlide
   toplam tutar bütçenin 0,75-1,25 katından `P(6/6) − λ(bütçe) × kolon` en yüksek olandır; yabancıda bütçedir. Tek kuponu değiştirmez. Ölçüm: `docs/PARCALI-KUPON-OLCUMU.md`.
4. **Usta Strateji Özeti.** `lib/strategy-summary.js`; her sayı yukarıdaki üç kaynaktan ya da kör test özetinden gelir.
5. **Ganyanda değerli at** (yalnız yerli, yalnız ekran). `lib/ganyan-value.js`: uzun geçmiş olasılığı ≥ 1,25 × AGF payı ve ≥ %8.
   Düz ganyan içindir; puanı, sırayı ve kuponu değiştirmez. Ölçüm: `docs/GANYAN-DEGERLI-AT-OLCUMU.md`.

Aşağıdaki bölümler destek puanını, ayrıştırmayı ve AGF'siz yolu anlatır; geçmiş test sayıları kendi sürümlerine aittir.

## 1. Ölçüm bulguları ve strateji ilkesi (1.349 koşu / 241 havuz)

- **Saf EV:** Yüksek kesintili havuzlarda (TJK takeout ≈ %52,5) `EV = P_model × Oran > 1`
  tek başına kârlı değildir (EV ≥ 1,30: 1.407 bahis / 37 isabet → ROI −%58; kesirli Kelly −%41).
  Kupon motoru tek başına EV maksimizasyonu ile çalıştırılmaz.
- **Sıralama gücü:** Piyasa sinyali (AGF + Ganyan) tek başına en güçlü referanstır
  (top-1 ≈ %30–33, top-3 ≈ %62–65). 23 ölçütlü (14'ü ağırlıklı) model (≈ %29,5 / %60,7) ve Benter
  (≈ %28 / %60) piyasayı tek başına geçmez.
- **Kazandıran politika:** Sistemin avantajı tek at tahmininden değil, piyasayı baz alıp
  kolonları **kırılma ayaklarına** yığan kapsam optimizasyonundan gelir.
- **Sürüm performansı** (241 havuz, 300 TL, kör test):

  | sürüm | 4/6+ | 5/6+ | 6/6 |
  |---|---|---|---|
  | v207 öncesi (dengeli) | %43,6 | %18,3 | %3,7 |
  | v208 (ilk 3 liste) | %48,1 | %20,7 | %4,1 |
  | v212 (kırılma kurgusu) | %56,0 | %25,3 | %5,0 |
  | v213 / v219 / v221 | %56,0 | %26,1 | %4,6 |

## 2. Ayrıştırma ve veri sızdırmazlığı

### 2.1 Bülten ayrıştırma (`parser`)
- **Ayırıcı seçimi:** Satırdaki en sık ayırıcı (`\t`, `|`, `;`) kullanılır.
- **Başlık eşleme:** Başlık satırı varsa sütunlar ada göre eşlenir (`N`, `At İsmi`, `Sıklet`,
  `Jokey`, `HP`, `Son 6`, `KGS`, `s20`, `En İyi D.`, `Gny`, `AGF`, `St`, `İdm`); sütun sırası
  değişse bile kayma olmaz.
- **Konumsal yedek ve blokaj:** Başlık yoksa konumsal yedek devreye girer; sayısal sütunlar
  hiç eşleşmezse **bloklayıcı** uyarı üretilir ve kupon üretilmez.
- **Sarma satırı:** Üst satırdan az hücre taşıyan satır yalnızca doğrulanırsa birleştirilir;
  bağımsız dolu satırlar birleştirilmez.
- **Kimlik ve numara güvenliği:** At numarası (`N`) yoksa, tekrar ediyorsa, atlama/boşluk varsa
  veya `St` (kapı) ile karışıyorsa kupon üretimi bloklanır. Eküri bağları ayrıştırılır.
  Koşulmuş/sonuçlanmış ayaklar aktif altılıdan düşürülür; 6 açık koşu yoksa kupon üretilmez.

### 2.2 Tarihsel veri ve sızdırmazlık
- `enrichWithWorkouts` idman kayıtlarını; arşiv modülü at geçmişi, jokey/antrenör uyumu,
  pist/mesafe uyumu, sınıf/grup, rakip ikili eşleşmeleri ve soy hattını yükler.
- **Mutlak tarih kilidi:** Tüm arşiv ve eğitim sorguları `record.date < race.date` şartıyla
  filtrelenir. Yarış günü veya sonrası hiçbir veri analiz/eğitim bağlamına sızdırılmaz.
- **Anlık görüntü:** `captureAnalysisSnapshot` her analiz öncesi model sürümünü ve aktif
  ağırlıkları dondurur.
- **Canlı birleşim:** `lib/dosage-live.js` pedigree dosajı, idman (`workoutFit`) ve hız
  (`speed`) alanlarını `liveAnalysis` altında birleştirir; bu katman **tanılamadır**, skora
  giren `dosageDistanceFit` ağırlığını değiştirmez ve çift sayım yapmaz.
- **Bülten alan beyaz listesi:** `analyzeBulletinRace` yalnızca doğrulanmış alanları skora taşır:
  kimlik (`number`, `name`, `sire`, `dam`, `damSire`, `age`, `sex`), piyasa (`agf`, `odds`),
  sıklet (`weight`, `weightExtra`), form (`form`, `last6`, `s20`, `bestTime`), geçmiş
  (`timePace`, `daysSinceLastRace`), bağlam (`startStall`, `owner`, `jockey`, `trainer`, `tack`,
  `couplingGroup`, `runningStyle`, `styleConfidence`) ve canlı idman (`workoutFit`, `workoutTime`,
  `speed`, `speedRating`, `basicSpeed`). Bu listede olmayan bir alan skoru sessizce beslemez.
- **Chef-de-Race / dosaj:** `aygir_veritabani.json` yalnızca doğrulanmış `chefDeRace` kayıtlarını
  taşır. `profiles` boşken soy yüzey/mesafe katsayısı üretilmez; isim eşleşse bile kayıt yoksa
  "Chef eşleşmesi yok" denir. Doğrulanmış Sadler's Wells kaydı gerçek yayınlanmış ortalama
  Dosage Profile taşır (DP 7,77-3,03-14,74-0,74-0,67; DI 2,18; CD 0,59).

## 3. Puanlama motoru (23 ölçüt · 14'ü aktif ağırlıklı)

### 3.1 Temel formüller (eksik/geçersiz girdi `null`, asla 0 değil)
- `hpScore`: `maxHP > 0` ve `hp > 0` ise `(hp / maxHP) × 100`, aksi halde `null`.
- `formScore`: `Son 6` içindeki **1-9** bitirişleri (`0` = 10. ve gerisi demektir; ekranda böyle okunur,
  puana ise kör kapıdan geçmediği için girmez, bkz. `--candidate=form-tenth`; en sağdaki hane en son koşudur). Geçerli bitiriş yoksa `null`; varsa
  `(10 − sıra) / 9 × 100` değerlerinin yakınlık ağırlıklı (1 · 0,85 · 0,7 · 0,55 · 0,45 · 0,4)
  ortalaması, `n / (n + 2)` güveniyle 50'ye çekilir (`lib/form-parser.js`).
- `agfScore`: `maxAGF > 0` ve `agf > 0` ise `(agf / maxAGF) × 100`, aksi halde `null`.
- `oddsScore`: `favoriteOdds > 1` ve `atOranı > 1` ise `(favoriteOdds / atOranı) × 100`.
- `marketScore`: ikisi varsa yerli kartta `agfScore × 0,35 + oddsScore × 0,65`, yabancı kartta
  `× 0,90 + × 0,10`; biri varsa o; yoksa `null`.
- `degreeScore`: en az 2 geçerli `timePace` ve `medyanPace > 0` ise
  `clamp(50 + ((medyanPace − atPace) / medyanPace) × 400, 0, 100)`. Atın `timePace` değeri yoksa ve
  koşuda en az 3 atın `En İyi D.` değeri varsa yarış içi 0-100 ölçeği kullanılır (en hızlı 100).
- `weightScore`: en az 2 geçerli kilo varsa `clamp(50 + (medyanKilo − atKilo) × 2,5, 35, 65)`.
- `restScore` (KGS): 28 gün nötr **50**; `clamp(50 + (min(gün, 120) − 28) × 0,15, 35, 70)`
  (ölçüm: ≤15 gün 0,96x · 31-60 gün 1,08x — uzun ara ceza değil). KGS boşsa `null`.
  90+ gün ve hazırlık kanıtı varsa 65; s20 **ölçülmüş** ve < 13 ise 35, veri yoksa nötr 50.
- `bestTimeFit`: ayrı bir ağırlığı yoktur, yalnız teşhistir; `En İyi D.` v346'dan beri yukarıdaki
  `degreeScore` yedeği olarak puana girer.

### 3.2 Ağırlık tablosu (`BASE_WEIGHT_POINTS`, toplam 100)
Aktif 14 ölçüt (toplam 100): rating 18,7 · form 11,7 · market 11,7 · timeFit 11,7 · classHistory 8,2 ·
distanceFit 7 · weightFit 7 · s20Fit 4,7 · trackFit 4,7 · drawFit 4,7 · jockeyFit 4,7 ·
jockeyPairFit 3,5 · workoutFit 1,2 · speed 0,5.

Devre dışı 9 ölçüt (ağırlık **0**; arşivde bilgi taşımadığı ölçüldü, teşhis için hesaplanır):
groupFit · pedigree · dosageDistanceFit · rivalFit · venueFit · weatherFit · restFit · tackFit ·
marketMovementFit.

> Uygulama notu: ağırlıklar `config/rules.json` değil `scoring.js` `CORE_WEIGHT_CONFIG` içindedir;
> normalize edilmiş paylar bu tablonun oranlarını korur. Ağırlığı 0 olan ölçütler analiz
> tablosunda **"· ağırlıksız"** etiketiyle görünür ve model puanına katkı yapmaz. Ağırlık
> değişikliği walk-forward + champion–challenger kapısı geçmeden yapılmaz.

### 3.3 Piyasa uyumu ve normalizasyon
- İkisi de varsa: `marketAgreement = 100 − |agfScore − oddsScore|`,
  `marketMultiplier = max(0,15; marketAgreement / 100)`, `piyasaÇelişkisi = marketAgreement < 40`.
- Aktif `market` ve `marketMove` ağırlıkları `marketMultiplier` ile çarpılır.
- Mevcut özelliklerin etkili ağırlıkları 1,00'e normalize edilir:
  `w_i = effectiveWeight_i / Σ effectiveWeight_active`, `rawScore = Σ w_i × featureScore_i`.

### 3.4 Kapsam ve eksik veri (saha ortalaması öncülü, v346.1)
- `coverageRatio = Σ baseWeight_active / 100`.
- `independentCoveragePct = Σ baseWeight_independent_active / Σ baseWeight_independent_all × 100`
  (market ve marketMove hariç 20 özellik).
- `rawScore` 50'ye **çekilmez**. `fieldMean`, kapsamı ≥ %50 olan atların `rawScore` ortalamasıdır.
- En az 3 atlı sahada, `0 < coverageRatio < 1` ve `rawScore > fieldMean` ise
  `baseScore = fieldMean + (rawScore − fieldMean) × coverageRatio`; aksi hâlde `baseScore = rawScore`.
  Ortalamanın altındaki at yukarı çekilmez; hiç verisi olmayan at nötr 50 alır.
- **Yan bonus (v346.2):** `finalScore = clamp(baseScore + sideBonus, 0, 100)`,
  `sideBonus = aile/eküri/kardeşlik (≤ +3) + ilk start (≤ +4) + form yönü (±3)`.
  Bonus öncülden **sonra** eklenir. Form yönü `formTrendBonus` bayrağı arkasındadır ve
  **varsayılan kapalıdır** (arşivde form verisi olmadığı için katkısı ölçülemiyor).

- **Robot katmanları (v348, `lib/live-chain.js`):** maiden/kenar koruması, mikro robotlar, idman, v309,
  analiz kalkanı ve gizli form sırayla çalışır; çekirdek puana TOPLAM etkileri en sonda ±4 ile
  sınırlanır. v290 (değer/sahte favori/tempo) yalnız rozet yazar.
- **Uzun ara (KGS), tek kaynak `lib/rest-policy.js`:** 61-90 gün −1 · 91-119 gün −2 · 120+ gün −3;
  son 14 günde iyi galop varsa 0.
- **Sınıf sırası, tek kaynak `lib/race-class-hierarchy.js`:** G1 > G2 > G3 > A2/A3 > KV-9…6 > Şartlı 5…2 >
  H22 > H21 > H17…H13 > altı > Maiden > Satış 4…1. Şartlı 1 giriş sınıfıdır (Maiden basamağı).
  /DHÖW, /Dişi, /Y1, /Y2 seviyeyi değiştirmez. Sınıf geçişi ayrı puan vermez: arşivde (8.920 geçiş)
  sınıf düşenler AGF beklentisinin 0,97, çıkanlar 1,13 katı kazandı.

### 3.5 Olasılık ve kalibrasyon (yalnız AGF yoksa sırayı belirler)
- `μ_i = son puan`, `σ = 7 + (100 − sahanın ortalama kapsamı) × 0,08`. Belirsizlik saha geneli için
  ortaktır; bu yüzden PUAN sırası ile Model % sırası aynıdır.
- `P(X_i > max_{j≠i} X_j)` deterministik Simpson integraliyle hesaplanır ve toplam 1,0'a
  normalize edilir. Şartname alt sınırı M = 201 düğümdür; uygulama 1.200 aralık ve ±9σ
  kullanır (daha ince ızgara, aynı dağılım).
- Uniform büzüştürme: `shrinkFactor = min(0,75; 0,75 × max(0, n − 2) / 6)`,
  `p_shrunk = (1 − shrinkFactor) × p + shrinkFactor × (1 / n)`.
- Gösterim kalibrasyonu: `displayShare = normalize(p_shrunk ^ 1,3)` (monoton, sırayı bozmaz).
- Sıralama (v346.0): tablo, kart ve analiz her zaman model sırasını kullanır; kupon için 4.6
  (`modelShare ↓ → AGF ↓ → isim → atNo`); piyasa sırası yalnız bilgi olarak yazılır.

### 3.6 Güven, sinyal ve lider rozeti
- **Güven:** Yüksek `coveragePct ≥ 70` ve `independentCoveragePct ≥ 60`; Orta `≥ 50` ve `≥ 35`;
  aksi Düşük. `piyasaÇelişkisi` varsa bir kademe düşer.
- **Sinyal:** Veri yetersiz: bağımsız aktif özellik < 2 veya bağımsız kapsam < 35 veya
  kapsam < 40 veya piyasa yok. Sürpriz adayı: `performanceScore − marketScore ≥ 12`.
  Favori riski: `marketScore − performanceScore ≥ 15`. Aksi: Sinyaller uyumlu.
- **Lider rozeti:** Yüksek: lider–ikinci ≥ 15 ve bağımsız kapsam ≥ 50. Orta-yüksek: ≥ 12
  (`lib/banko-decision.js` `SINGLE_GAP`) ve ≥ 50. Aksi Düşük. Fark ≤ 6 ise "Eşit Rakip".

### 3.7 Öğrenme kapısı
- `MODEL_VERSION = monte-carlo-analysis-v13-independent-group-fit`.
- Yalnızca sonucu kesinleşmiş, kazananı belli ve `date < targetDate` kayıtlar eğitime alınır.
- `walk-forward + champion-challenger` doğrulaması geçilmeden ağırlıklar değişmez.

## 4. Kurgu (kupon optimizasyonu) motoru

### 4.1 Ön koşullar ve birim fiyat
- Güncel bülten hatasız ayrıştırılmış, bloklayıcı uyarı yok, havuzda 6 açık koşu var.
- Birim fiyat `> 0` (TJK 1,25 TL; yabancı 1,00 TL; Finger Lakes 1,75 TL; kullanıcı değiştirebilir).
- Hedef bütçe `> 0` ve `maxKolon = floor(hedefBütçe / birimFiyat) ≥ 1`.

### 4.2 Havuz tespiti
- `"1./2. 6'lı Ganyan X. koşudan başlar"` işaretleri varsa resmî başlangıç alınır.
- Tek işaret + tam bahis menüsü → yalnız o havuz; tek işaret + eksik menü → tamamlayıcı havuz.
- İşaret yoksa → ilk 6 ve son 6 koşu.
- Resmî başlangıçtan 6 açık koşu kalmıyorsa ve son 6 tam koşu açıksa `adjustedFrom` ile son tam
  altılıya kaydırılır; 6 açık koşu hiç yoksa kupon üretilmez.

### 4.3 Seçim birimleri ve ayak sıralaması
- Aynı eküri grubu tek seçim birimidir; ekürinin en yüksek piyasa/model sıralı atı temsilcidir,
  birleşik AGF kullanılır.
- Piyasa sırası: `min(AGF sırası, oran sırası)`; eşitlikte model sırası → isim.
- **Piyasa favorisi:** piyasa sırası 1. **marketContender:** piyasa sırası 2 ve (AGF ≥ 20 veya
  oran ≤ 4,00 veya fark dar). **Korunan adaylar:** favori + contender.
- **Ayak içi sıralama:** son model puanı. Form/sürpriz modunun ve gizli piyasa adayının atı en erken
  4. seçimde girer; yeri bütçeden önce belirlenir.

### 4.4 Tek at (banko) doğrulama (`isValidatedSingle`)
Tümü sağlanmalı:
1. Ayakta `marketContender` olmamalı.
2. Lider eküri olmamalı.
3. Liderin piyasa sırası 1 (piyasa favorisi) olmalı.
4. Liderde `AGF ≥ 35` veya (`oran > 1` ve `oran ≤ 2,50`).
5. Liderin güveni "Düşük" olmamalı.
6. Liderin `independentCoveragePct ≥ 50`.
7. `(liderPuan − ikinciPuan) ≥ 12,5 + (100 − independentCoveragePct) × 0,05`.
8. İkinci atın oranı da varsa, liderin oranının 1,5 katından kısa olmamalı
   (`runnerUpOdds > leaderOdds × 1,5`); çok sıkı bir yarışta tek ata inilmez.

### 4.5 Ayak zorluğu (`classifyRaceDifficulty`)
- **chaos:** `independentCoveragePct < 25` veya (aktif at ≥ 6 ve ilk-3 model payı < 0,50).
- **trap:** lider–ikinci ≥ 20 ve 2.–5. yayılım ≤ 15 ve 2. ile 3. fark ≤ 5.
- **easy:** lider model payı ≥ 0,34 ve pay farkı ≥ 0,08 ve bağımsız kapsam ≥ 55 ve
  ilk-3 AGF payı ≥ 70. (Pay farkı, kalibre edilmiş olasılık ölçeğinde okunur; puan farkı
  tek başına yeterli değildir.)
- **hard:** diğerleri.

### 4.6 Canlı kupon (`lib/free-single.js`, `lib/value-ladder.js`, `lib/coupon-ladder.js`)
- **Varsayılan (v367, v383):** 0. bölümdeki kural. AGF eksikse, anahtar kapalıysa ve Standart/Sürpriz modlarında aşağıdaki
  eski merdiven çalışır.
- Adım listesi bütçe görülmeden kurulur: tek at yasakları → koruyucu tabanlar → kapsam kazancı → kalan
  atlar. Bütçe yalnız listenin nerede kesileceğini belirler; bu yüzden hiçbir at düşmez (KURAL A).
- Modlar: standart · form wildcard · form + 2 sürpriz · form + 4 sürpriz; her biri "tam doldur" ile de çalışır.
- Tek at yasak: şişkin AGF favorisi, 6+ startta galibiyetsiz Maiden lideri, ilk iki ayakta açık üstünlük yok.
- Tek at yasaklarının tabanına yetmeyen bütçe "Ekonomik kurgu · yüksek risk" olarak kurulur.
- Ortak ayaklarda iki altılı aynı sırayı kullanır (arşiv: en az bir 6/6 tutan gün 300 TL'de 8'e karşı 5).
- Eski planlayıcılar (`getBreakPlan`, dengeli, 6/6 avcısı) yalnız geçmiş test kıyasındadır.

### 4.7 Kolon dağıtımı
- **Canlı:** 4.6'daki merdiven; adım önceliği `Δln(AGF kapsamı) × mevcut at sayısı × ayak çarpanı`.
  Aşağıdaki üç plan **yalnız geçmiş test kıyası** içindir.
- **Dengeli (`getFlexibleCouponPlan`, yedek):** tam kapsam bütçeye sığıyorsa tüm saha; sığmıyorsa
  trap-duyarlı hedefler, sonra DP (`optimizeCouponCounts`):
  `allocationPriority = (1 + (1 − bağımsızKapsam/100)) × zorlukÇarpanı × (1 + max(0, 100 − ilk2AgfKapsamı)/100)`
  (chaos 1,20 · trap 1,25 · hard 1,10 · easy 0,90). DP hedefi
  `Σ allocationPriority × ln(max(1e−6, kapsam))` + bonus/ceza. En fazla 1 tek at; korunan
  favori/contender tabanı korunur; güvenli tabanın altına inilirse `budgetCoverageLimited`.
- **6/6 avcısı (`getSixHunterPlan`, yedek):** chaos ayakları 3, diğerleri 2 at; kalan bütçe DP ile
  `Σ ln(kapsam)` maksimize edilerek dağıtılır.
- **Kırılma (`getBreakPlan`, yalnız ekonomik yedek):** her ayak 1 atla başlar; her adımda
  `Δln(kapsam) / Δkolon` en yüksek ayağa +1 at eklenir; tek atlı ayakta piyasa favorisi 0. sıraya
  alınır. Kırılma modunda tek at, `isValidatedSingle` şartlarını sağlamasa da oynanır (bilinçli
  "kırılma teki"); bu yüzden tek atlı ayaklar risklidir. `budgetCoverageLimited = false`; tam kapsam
  seçilemediyse `budgetNarrowed = true`.

### 4.8 Kupon doğrulama kalkanı
Canlı koruma yolu `lib/coupon-protection.js` `verifyPlan` kullanır: 6 ayak, tekrarsız koşu,
`kolon = ∏ n_a`, `tutar = round(kolon × birim, 2) ≤ bütçe`, her ayakta `1 ≤ n_a ≤ at sayısı`.
Yedek yol `verifyCouponPlan` ek olarak mod tabanını ve kırılma favorisini denetler; geçmezse kupon üretilmez:
1. Ayak sayısı 6 ve her ayakta `1 ≤ n_a ≤ birimSayısı`.
2. `kolon = ∏ n_a` ve `tutar = round(kolon × birimFiyat, 2)`.
3. `tutar ≤ hedefBütçe` (kuruşu kuruşuna).
4. Her ayak modun izin verdiği minimum seçim sayısını sağlıyor.
5. Çoklu ayaklarda ve kırılma modunda korunan piyasa favorisi (bütçe elverdiğince contender) var.
6. Kırılma modunda tek atlı her ayakta 0. sıradaki seçim piyasa favorisi.

## 5. 6/6 tahmini, ikramiye aralığı ve sınırlar
- **6/6 tahmini:** 6 ayağın tamamında AGF kütlesi ≥ 50 ise `∏(seçilen AGF kapsamı/100) × 0,75`
  ("piyasa bazlı"), değilse `∏ seçilen modelShare` ("model kapsamına göre").
- **İkramiye aralığı:** `safeAgf = max(0,05; eküriBirleşikAgf)`;
  `ikramiye = (birimFiyat × (1 − 0,525)) / ∏(safeAgf/100)`. En yüksek AGF çarpımı alt sınırı,
  en düşük AGF çarpımı üst sınırı verir. `0,525` TJK 6'lı Ganyan kesintisidir; yabancı havuzlarda
  yaklaşık göstergedir.
- **Günlük kontrol listesi:**
  1. Okunan koşu/at sayısı bültenle birebir mi, bloklayıcı/sütun kayma uyarısı yok mu?
  2. Saha ortalamasının üstündeki düşük kapsamlı atlar ortalamaya çekilmiş mi?
  3. `kolon × birim = tutar ≤ bütçe` ve korunan favoriler kuponda mı?
  4. Koruma planında her ayağın ilk atı model sıralamasının 1. atı ve korunan favori kuponda mı?

================================================================================
6. KİLİTLEME, ALTIN SNAPSHOT VE ÖZELLİK ANAHTARLARI (v236)
================================================================================
- **Çekirdek dondurma:** `lib/frozen-manifest.json` skorlama/parser/kupon/pipeline dosyalarını
  hash ile korur; `lib/system-lock.json` tüm üretim yüzeyini kapsar. Onaysız değişiklik
  `npm test` ve `npm run lock:verify` ile kırmızı olur.
- **Altın snapshot:** `fixtures/istanbul-2026-11-15-r1-r6.txt` gerçek kart; beklenen çıktı
  `fixtures/istanbul-2026-11-15-r1-r6.golden.json`; test `lib/golden-istanbul-2026-11-15.test.js`.
  16.11.2026 İstanbul kartı arşivde yok; gerçek kart 15.11.2026 İstanbul'dur.
- **E2E smoke:** `npm run smoke` parser → skor → kupon zincirini, NaN/undefined ve bloklayıcı
  uyarı olmadığını doğrular; Sadler's Wells Chef eşleşmesini ve dosaj birleşimini de kontrol eder.
- **Özellik anahtarları:** `lib/feature-flags.js`; yeni katmanlar `liveDosageMerge`,
  `tempoProxy`, `pedigreeChef`, `workoutLive`, `marketMovement`, `experimentalPace`.
- **Hata kalkanı:** `lib/error-boundary.js` `guard`/`guardAsync`; opsiyonel özellik hata verirse
  yalnızca o özellik devre dışı kalır, ana deterministik akış çalışmaya devam eder.
- **CI:** `.github/workflows/ci-lock.yml` push/PR'da test, smoke ve kilit doğrulaması çalıştırır.
