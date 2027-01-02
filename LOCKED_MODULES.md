# Kilitli Modüller — v383.0

Hangi dosyanın ne yaptığı, neyin kilitli olduğu ve değişikliğin hangi kapıdan geçtiği. Eski sürümlerin
kilit notları: [`docs/SURUM-GECMISI.md`](docs/SURUM-GECMISI.md) ve bu dosyanın git geçmişi.

## 1. Üç kilit

| Kilit | Kapsam | Denetim | Onay |
|---|---|---|---|
| `CORE_LOCK.json` | 31 çekirdek dosya (aşağıda **Ç**) | `npm run core:verify` | `node scripts/core-lock.js --approve --file … --reason … --by …` |
| `lib/frozen-manifest.json` | 26 puanlama, olasılık ve kupon dosyası | `npm run build`, `npm test` | hash aynı commit'te güncellenir |
| `lib/system-lock.json` | Tüm üretim yüzeyi | `npm run lock:verify` | `node scripts/lock-system.js --approve "<gerekçe>" --by "<onaylayan>"` |

Onaysız tek bayt değişiklik testleri, derlemeyi ve yayını durdurur.

## 2. Karar yolu

| Dosya | Görev | Sözleşme |
|---|---|---|
| `parser.js` **Ç** | Bülten ve sonuç metni → koşu/at kaydı | Okunamayan alan `null`; mesafede birimi yazılı sayı önce gelir |
| `lib/parser-guard.js` **Ç** | Girdi normalleştirme | Geçersiz HP, s20, AGF, oran `null` |
| `lib/unit-price.js` **Ç** | Birim fiyat | Yerli 1,25 TL, yabancı 1,00 TL |
| `scoring.js` **Ç** | 23 ölçütlü destek puanı | AGF yoksa sıra buradan gelir; eksik ölçütün ağırlığı eldekilere dağılır |
| `lib/win-probability.js` **Ç** | **Kalibre kazanma olasılığı** | Toplam 1; AGF yoksa `null`; sonuç ve model puanı girdi değildir |
| `lib/win-model.js` **Ç** | LightGBM ağaçları, AGF üssü, bilgi katmanı katsayıları | Üretilmiş dosya: `npm run model:train`; elle değiştirilmez |
| `lib/long-history.js` | **Uzun geçmiş katmanı** (yalnız yerli): beş yıllık arşivle eğitilmiş ikinci olasılık | Yalnız önceki günler; hesaplanamazsa `null` ve v364 olasılığı kalır; çekirdek dosyalar bu modülü bilmez |
| `lib/own-handicap.js` | **Kendi handikap puanımız ve kulvar** (yalnız yerli): derecelerden at gücü; `long-history.js` modelinin 14 sütunu | Yalnız önceki günler; derecesi yazılmayan koşu puan üretmez; ırk bilinmiyorsa boş kalır |
| `lib/chain-rating.js` | **Zincir puanı, taze kulvar ve anahtar koşu** (yalnız yerli): bütün dereceler birlikte çözülür, kulvar şansı ayıklanır; `long-history.js` modelinin 23 sütunu | Yalnız önceki günler, aynı günün sonucu okunmaz; derecesi yazılmayan koşu rakam üretmez; tam çözüm yalnız eğitimde (`anchor`) |
| `lib/card-signals.js` | **Kart işaretleri** (yalnız yerli): cinsiyet, aynı sahibin ikinci atı, aradan dönüş, hipodromda favori gücü, atın kendi geçmişi; `long-history.js` modelinin 41 sütunu | Yalnız önceki günler, aynı günün sonucu okunmaz; cinsiyeti yazmayan kartta cinsiyet sayacı büyümez; küçültme ve yarı ömür sabittir (`docs/AT-ISABETI-DENEYI.md`) |
| `lib/form-sequence.js` | **Gidişat ağı** (yalnız yerli): atın son 8 koşusunu sırayla okuyan küçük sinir ağı, dışarıdan start (DS) ve güç sırası; olasılıkta ağaçların yanında ikinci ses (pay 0,66; v378 ve öncesinde 0,3) | Yalnız önceki günler; hiç koşmamış ata geçmiş uydurulmaz; ayar ve pay sabittir (`docs/GIDISAT-AGI-OLCUMU.md`); ağırlıklar eğitimle üretilir ve JavaScript puanı Python ile denetlenir |
| `lib/running-position.js` | **Koşu içi konum** (yalnız yerli): resmî sonuç PDF'indeki Son 800'den atın önde mi geriden mi gittiği, kazanma stili, hipodrom geçmişi; `long-history.js` modelinin 19 sütunu | Yalnız önceki günler; kartın kendi Son 800'ü okunmaz; yazmayan koşu konum üretmez; ayarlar sabittir (`docs/SON-800-OLCUMU.md`) |
| `lib/overlooked-horse.js` | **Gözden kaçan at** (yalnız yerli): son galibiyet farkı, az tanınan at, altılının öteki ayaklarının zorluğuna göre halk payı; olasılığa doğrudan girer | Yalnız önceki günler; yazmayan fark uydurulmaz; altılısı ya da bir ayağının AGF'si bilinmeyen koşu düzeltilmez; katsayılar sabittir (`docs/KAZANAN-FARKI-OLCUMU.md`) |
| `lib/tjk-pdf.js` | Resmî sonuç PDF'inden Son 800'ü okur (yalnız sunucu ve betikler, Node `zlib`) | Ağ isteği yapmaz; bitişik, eksik ya da sıfır yazılmış süre boş bırakılır |
| `lib/long-history-data.js` | At geçmişi, isim oranları, dereceler, güç puanları, ağaçlar | Üretilmiş dosya: `npm run history:train`; elle değiştirilmez; en geç üç ayda bir yenilenir |
| `lib/foreign-history.js` | **Yabancı uzun geçmiş** (yalnız yabancı): beş yıllık yabancı koşularla eğitilmiş olasılık; bülten, isim oranları, start kulvarı, altılı zorluğu ve atın geçmişi; ağaçlar + gidişat ağı | İsim sayaçları yayınla gelir; at geçmişi okunamazsa ya da hesaplanamazsa `null` ve v364 olasılığı kalır |
| `lib/foreign-history-data.js` | Yabancı sayaçlar, ağaçlar, gidişat ağı | Üretilmiş dosya: `npm run foreign:train`; elle değiştirilmez; yerliyle birlikte yenilenir |
| `lib/foreign-form.js` | **Yabancı at defteri** (v382, yalnız yabancı): atın son koşuları, sıradan okunan gücü, halkın ona biçtiği değer; modelin 48 sütunu ve ağın girdisi | Yalnız kart gününden önceki sonuçlar; defterde olmayan atın geçmişi uydurulmaz |
| `lib/foreign-form-store.js` + `lib/foreign-results.js` + `data/foreign-form.json.gz` | Defterin sunucu tarafı: yerleşik dosya + günlük görevin yazdığı günler (`foreign:<gün>`), uç `/api/foreign-form` | Yerli eşitlemeden sonra, ayrı çalışır; 5 günden eski ya da okunamayan defter "taze" sayılmaz |
| `lib/race-knowledge.js` **Ç** | **Yarış bilgi tabanı ve kapalı devre öğrenme** | `at(kapsam, gün)` yalnız önceki günleri verir; tekrar sayım yok |
| `lib/race-knowledge-data.js` **Ç** | Arşivden sayılmış yarış dinamikleri | Üretilmiş dosya: `npm run model:train` |
| `lib/live-chain.js` | Robotlar → olasılık motoru | Robotların toplam etkisi ±4; PUAN, Model % ve sıra aynı olasılıktan |
| `lib/card-lock.js` | **Kart kilidi**: sürüm gün içinde değişince kartın olasılığını ilk sürümün hesabıyla korur, kupon farkını söyler | İlk analizi değiştirmez; yeni AGF işlenir; jokeyi, kilosu, mesafesi ya da pisti değişen koşu kilitlenmez; arşivsiz analiz kilide girmez |
| `lib/free-single.js` | **Kupon** (serbest dağıtım, v383): yerlide her bütçe, yabancıda 300 TL'nin altı | Kolon sınırı içinde en yüksek Σ log(kapsam); karışık ayağa da tek yazılabilir; 300 TL'den başlayarak KURAL A, altında geçerli değil; bayrak kapalıysa `value-ladder.js` |
| `lib/value-ladder.js` **Ç** | **Kupon, yabancıda 300 TL ve üstü**; serbest dağıtımın olasılık okuması | En yüksek Σ log(kapsam); KURAL A (serbest tek kapalıysa ≤150 TL iki zorunlu tek) |
| `lib/split-coupon.js` | **Parçalı kupon** (ikinci kart): iki ayrık kupon, yerlide tutarı sistem seçer | Tek kuponu, sırayı ve puanı okur, değiştirmez; ortak kolon yok; yerli tutar bütçenin %75-125'i, yabancı tutar bütçe; `EVIDENCE` ölçümden gelir (`npm run split:gate`) |
| `lib/coupon-ladder.js`, `lib/coupon-protection.js`, `lib/column-allocation.js`, `lib/chaos-legs.js` **Ç** | Kolon matematiği, doğrulama, AGF'siz yol | Tutar bütçeyi aşmaz; at düşmez |
| `lib/master-audit-gate.js` **Ç** | Son kupon denetimi | Şüpheli plan yayımlanmaz |
| `lib/strategy-summary.js` **Ç** | **Usta Strateji Özeti** (Kurgu ve Analiz) | Her sayı kupondan, bilgi tabanından ya da kör test özetinden; bilinmeyen satır yazılmaz |
| `lib/ganyan-value.js` | **Ganyanda değerli at** listesi (yalnız yerli, Analiz ekranı) | Olasılığı okur, hiçbir şeyi değiştirmez; eküri tek satır; uzun geçmiş modelinin puanlamadığı koşu listeye girmez |
| `lib/pipeline.js`, `lib/ekuri.js`, `lib/coupon-optimizer.js`, `lib/probability-calibration.js`, `lib/harville.js`, `lib/jockey-pair.js`, `lib/state-schema.js`, `lib/engine/*`, `scripts/model-gate.js`, `config/rules.json` **Ç** | Destek çekirdeği | Değişmedi |

## 3. Öğrenme yolu

| Dosya | Görev | Sözleşme |
|---|---|---|
| `lib/result-format-adapter.js` | Sayfa, tek koşu, kısmi, fotoğraf ve CSV sonuçları | Sıra ile numara ayrılamıyorsa satır okunmamış sayılır; koşu yalnız kendi numarasına yazılır |
| `lib/result-context.js`, `lib/personal-race-archive.js` | Tarih, hipodrom ve kayıtlı analizle eşleştirme | Adları tutmayan kart bağlanmaz; başa başta iki kazanan |
| `lib/memory-fifo.js`, `lib/memory-merge.js`, `lib/memory-compact.js` | Kalıcı hafıza | Öğrenilmemiş sonuç silinmez; at veritabanı en çok 2.000 koşu |
| `lib/learning-engine.js`, `lib/learning-storage.js`, `api/learning-sync.js` **Ç** | Robot karnesi, IndexedDB ve Supabase | "Kaydedildi" ancak yazma bitince; bulut hatasında cihazda kalır, yeniden denenir |
| `lib/cloud-store.js` | Tek bulut kapısı (Supabase `learning_state`) | Yayın veritabanına yazmaz |
| `lib/approved-weights.js`, `lib/model-selection.js` | Ağırlık kapısı | Cihazda öğrenilen ağırlık adaydır; kör kapıdan geçmeden puana girmez |

## 4. Ölçüm araçları (canlıya kod taşımaz)

`scripts/blind-gate.js` (tam arşiv kör sınavı, kıyas `fixtures/blind/baseline-v363.json.gz`),
`scripts/blind-bulletins.js` (3 kör bülten), `scripts/win-model/*` ve `scripts/long-history/*` (eğitim), `lib/strategy-audit.js` (özet denetçisi).

## 5. Sözleşme testleri

| Test | Koruduğu şey |
|---|---|
| `tests/v364-win-engine.test.js` | Olasılık, bilgi tabanında `kayıt günü < koşu günü`, özetin kaynak denetimi, 4 sekme |
| `tests/v366-long-history.test.js` | Uzun geçmiş: gelecek silinince satır değişmez, eğitim = canlı, kapalı devre, F5, yabancıya dokunmama |
| `tests/v364-closed-loop.test.js` | Bülten → analiz → sonuç → hafıza → bir sonraki bültenin olasılığı |
| `tests/v364-result-formats.test.js` | Dokuz sonuç biçimi, resmî yerli ve yabancı kart |
| `tests/v364-cloud-resilience.test.js` | Bulut uykusu, internet kesintisi, iki cihaz |
| `tests/v365-bulletin-normalizer.test.js` | Ayrıştırıcı robot: 18 bozulma türünde yanlış hücre 0, kayıp at 0; sağlam metin değişmez; eksik koşudan kupon geçmez |
| `tests/v371-foreign-csv-columns.test.js` | Yabancı resmî CSV kör testin okuduğuyla aynı okunur: Son 6, HP ve KGS kaybolmaz; tek altılılı kartta ikinci altılı doğmaz |
| `tests/v364-6-chaos-repairs.test.js` | Açılışta kesinti, bozuk karakter, ÇIKTI işareti, hayalet analiz, dev görsel, kapalı depolama |
| `tests/v369-ganyan-value.test.js` | Değerli at listesi: kural, eküri, eksik veri, yenilemede aynı liste, bayrak kupona ve sıraya dokunmaz |
| `tests/v368-own-handicap.test.js` | Güç puanı: kötü koşuya düşük güven, derecesiz koşu sayılmaz, sıra bağımsızlığı, yayın = bellek, bülten biçimi = arşiv |
| `tests/v370-chain-rating.test.js` | Zincir, kulvar farkı, anahtar koşu: aynı gün sızıntısı yok, sıra bağımsızlığı, çapa = tam çözüm, yayın = bellek, bülten biçimi = arşiv |
| `tests/v376-card-signals.test.js` | Kart işaretleri: cinsiyet bültenden modele ulaşır, aynı gün sızıntısı yok, sıra bağımsızlığı, yayın = bellek, bilinmeyen cinsiyet uydurulmaz |
| `tests/v377-form-sequence.test.js` | Gidişat ağı: yalnız geçmiş koşular, bilinmeyen değer uydurulmaz, DS bültenden modele ulaşır, atların sırası sonucu değiştirmez |
| `tests/v378-running-position.test.js` | Koşu içi konum: PDF okuma, aynı gün sızıntısı yok, yazmayan koşu konum üretmez, yayın = bellek, küçültülmüş satır süreyi taşır, geç gelen süre tamamlanır |
| `tests/v379-overlooked-horse.test.js` | Gözden kaçan at: aynı gün sızıntısı yok, yayın = bellek, küçültülmüş satır farkı taşır, zor altılıda halk payı az sayılır, kapı ile canlı aynı altılıyı okur |
| `tests/v382-foreign-form.test.js` | Yabancı at defteri: yalnız önceki günler, günlük görev yerli işi etkilemez, okunamayan gün silinmez, geçmiş gelmezse v364 ve ekranda uyarı, yenilenen sayfa aynı kart |
| `tests/v381-foreign-history.test.js` | Yabancı uzun geçmiş: satır yalnız önceki çeyrekleri okur, yazmayan değer uydurulmaz, iki altılının zorluğu ayrı, kapı ile canlı ekran aynı olasılığı kullanır, bayrak kapanınca v364 |
| `tests/v380-lost-race-days.test.js` | Kayıp yarış günleri: berabere biten ya da okunamayan tek koşu günü eğitimden düşürmez; berabere ve pistsiz koşu eğitim satırı olmaz; kupon ölçümü ve arşiv görevi eski kuralıyla kalır |
| `tests/v374-split-coupon.test.js` | Parçalı kupon: bağımsız tam aramayla aynı ihtimal, ayrık kolonlar, tutar sınırı ve seçimi; tek kupon ekranı baytı baytına aynı; yenilemede aynı kart; değişirse söylenir |
| `tests/v373-live-equals-measured.test.js` | Küçültülmüş arşiv tam arşivle aynı olasılığı verir; telefondaki eski kopya kullanılmaz; grup ve adlı koşuların sınıfı okunur |
| `tests/v372-card-lock.test.js` | Kart kilidi: sürüm değişince ne yenileme ne yeniden analiz kuponu değiştirir; ilk analiz aynı; fark ve önceki kupon yazar; indeks boşuna kurulmaz; açık kart varken sayfa yenilenmez |
| `tests/v367-free-single.test.js` | Serbest dağıtım: bütün dağılımların en iyisi, 300 TL'den başlayarak KURAL A, yabancıda 300 TL ve üstü eski kupon, bayrak kapanınca v366 |
| `tests/v355-value-ladder.test.js` | İki zorunlu tek, en iyi dağılım, KURAL A |
| `tests/v350-blind-domestic.test.js`, `tests/v350-blind-foreign.test.js` | Tam arşivde v363.0'ın altına inmeme |
| `tests/v358-no-lookahead.test.js` | Puanlamada gelecek bilgisi yok |

## 6. Zorunlu kapılar

`npm test` · `npm run test:golden` · `npm run smoke` · `npm run v290:health` · `npm run verify:engine` ·
`npm run core:verify` · `npm run lock:verify` · `npm run rules:check` · `npm run build` · `npm run ui:health`.
Sıra, tek veya kupon değişirse ayrıca `npm run blind:gate` ve `npm run blind:summary`. GitHub'da `ci-lock.yml` ve
`auto-deploy.yml` aynı kapıları çalıştırır; biri kırmızıysa `main` ilerlemez.
