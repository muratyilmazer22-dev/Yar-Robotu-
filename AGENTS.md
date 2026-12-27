# Yarış Robotu — çalışma notları

Bu dosya her oturumda okunur; **kısa kalmalıdır** (en çok 16 KB, testle denetlenir). Burada yalnız son
sürüm ve geçerli kurallar durur. Eski sürümlerin ayrıntısı ve bütün ölçüm kayıtları:
[`docs/SURUM-GECMISI.md`](docs/SURUM-GECMISI.md). Bir fikri denemeden önce orada ara: ağırlık,
pist, sıklet, pace, Kelly, Monte Carlo, kan hattı gibi pek çok fikir ölçülüp reddedildi.

## Current state (v353.2 · İDMAN TABLOSU TANIMA; v353.1 · GALOP ARŞİVİ; v353.0 · ROBOT DENETİMİ + ÜÇ DENETÇİ; v352.3 · ÜÇ KUPON DÜZELTMESİ; v352.2 · AĞIRLIK KAPISI; v352.1 · ÇOK GÜNLÜ ENTEGRASYON ONARIMI; v352.0 · TAM OTOMATİK FIFO HAFIZA; v351.1 · SESSİZ HATA ONARIMI; v351.0 · TEMİZ ARŞİV + ÖĞRENEREK KAYDIRMA + TEK BULUT SUPABASE, 2026-12-27)
- Cache: `race-analysis-shell-v353.2`; rozet **v353.2 (FROZEN)**; `APP_VERSION` **v353.2**; manifest `version` 353.2. Dondurulmuş 20 dosya, `CORE_LOCK.json`, puanlama ve kupon kuralları değişmedi.
- **v353.2 — İDMAN TABLOSU TANIMA.** TJK "İdman İstatistikleri" sayfasının tam başlığı (Irk, Cins., Yaş, İ. Tarihi) bülten kutusunda sessizce atlanıyordu; iki okuyucu da artık tanır. Yapıştırılan galop o kartın puanına mevcut idman ölçütüyle girer; puana girmeyen yalnız `state.workoutArchive` birikimidir.
- **v353.1 — GALOP ARŞİVİ (yalnız toplar, puana girmez).** Resmî arşivde hiç idman yok, bu yüzden galop kör testte ölçülemiyordu. `lib/workout-archive.js` iki kaynağı saklar: yapıştırılan İdman tablosu `state.workoutArchive`'e (eski bültenler bir kez geriye dönük okunur), günlük görev `lib/workout-collector.js` ile Supabase `workout:<gün>:<hipodrom>` kaydına. Yarış gününden sonraki veya tarihsiz idman yazılmaz. TJK idman sayfası canlı sunucuya da 429 veriyor; görev ilk rette durur ve `steps.workouts.error` ile bildirir. Kapsam: `npm run workout:status -- [--backup=<yedek.json>]`. **Ölçüm:** `npm run workout:gate -- [--workouts=<yedek.json>]` galobu olan toplantıları canlıdaki yapıştırma yoluyla idmanlı/idmansız ölçer (yedek + hesap kaydı + günlük görev); 200 altılıdan azında karar vermez, puana yazmaz.
- **v353.0 — ROBOT DENETİMİ.** Üç yeni modül yalnız denetler/bilgi verir, puana girmez: `lib/data-sanity-bot.js` (yarım koşu, karışan iki kart, çift yapıştırılan koşu kuponu durdurur), `lib/transition-form-bot.js` (pist/mesafe geçişi ve derece yönü rozeti), `lib/learning-audit-bot.js` (sonuç bir sonraki bültenin geçmişine ulaştı mı). `lib/edge-leg-guard.js` ayak/kupon korumasını `race-edge-protection.js`'ten ayırır (bayt-eşit). 29 mesh robotundan 5'i veri gelmediği için etkisizdir (`health().waiting`); karşılaştırma tablosu bağlanınca yerli 6/6 dört bütçede de düştü, bağlanmadı. Öğrenilen bağlam adayları artık yenilemede kaybolmaz.
- **KÖR KAPI ONARIMI (v353.0).** Yerli fikstür satırlarında kaynak adresi olmadığı için kapı at geçmişini hiç okumuyordu; canlı okuyor. Doğru yerli değerler (300 TL): 6/6 26, 5/6+ 99, 4/6+ 228, tek 190/333, ilk-1 %31,0, ilk-3 %62,2. Aşağıdaki v351 yerli satırı geçmişsiz ölçümdür (30/101/217); fark anlamlı değil (p ≥ 0,08). Yeni karşılaştırma bu değerlerle yapılır.
- **v352.3 — ÜÇ DÜZELTME.** (1) Yabancı kartta 3 atlı ayak, öteki ayaklar 2 ata çıkmadan "HEPSİ" oluyordu; 1.171 altılının 16'sında 64–90 TL "ekonomik" sayılıyor, 2'sinde 80–120 TL'de hiç kupon çıkmıyordu. HEPSİ adımı artık tek at yasağından sonra. (2) "PAS GEÇ" bankosuz her kuponda çıkıyordu; artık her altılı ayrı, ölçüt 4+ ayakta ilk-2 AGF payı < %55. (3) Yabancı pist bonusu silindi: pist koşunun bütün atlarında aynı, sıra değiştiremez.
- **v352.2 — AĞIRLIK KAPISI.** Canlı puan yalnız sabit temel ağırlığı ya da `lib/approved-weights.js` içindeki onaylı ağırlığı kullanır (şu an `null`). Cihazda öğrenilen `state.modelWeights` / `contextWeights` **adaydır**; silinmez, puana girmez. Ölçüm: `npm run blind:gate -- --weights=<yedek.json> [--approve]`; adayın eğitim günleri ölçümden çıkar, yerli/yabancı hiçbir bütçede 6/6, 5/6+ ve tek isabeti düşmemeli, en az biri artmalı.
- **v352.1.** Açılıştaki geri yükleme, o sırada başlatılan analizi iptal edemez; ekrandaki analiz her kayıtta yeniden okunmaz; geri gelen analiz kurgu arşivine ikinci kopya yazmaz. Çok günlü uçtan uca test: `tests/v352-many-days.test.js` (`fixtures/days` resmî TJK programları).
- **v352.0 — TAM OTOMATİK FIFO HAFIZA** (`lib/memory-fifo.js`; düğme eklenmedi). Ham pencere 120 analiz + 120 sonuç. Analizde ilk giren, sonuçta en eski yarış tarihli kayıt çıkar; öğrenilmemiş sonuç çıkmaz. Her sonuç koşusu `state.raceArchive` içinde kısa satır olarak kalır (**kişisel at veritabanı**, en çok 2.000 koşu). Bekleyen sonuçlar açılışta, Sonuç sekmesinde ve analizden sonra en eskiden yeniye kendiliğinden işlenir. Bülteni analiz edilmemiş günün sonucu, bitiriş sırası/derece/ganyan gizlenerek **geriye dönük** puanlanır (`retrospective: true`): robot karnesine ve at veritabanına girer, kişisel ağırlık eğitimine, isabet kıyasına ve `state.predictions` listesine **girmez**. Ekran dışı koşu `scoreRace(race, { detached: true })` ile puanlanır.
- **v351.1 — ÜÇ SESSİZ HATA.** (1) TJK biçiminde (S / At İsmi / Derece) yapıştırılan sonuç kişisel geçmişe ve kalıcı özete hiç girmiyordu; sonuç kaydı artık `savedBulletinRaces` ile ham metninden okunur, eski kayıtlar ilk açılışta kendiliğinden işlenir. (2) `/api/workouts` TJK'dan 429 alınca idman sessizce boş kalıyordu; ekran artık bunu ve çözümünü (İdman tablosunu yapıştırmak) yazar. (3) TJK'ya ulaşılamayan günlük eşitleme “başarılı” dönüyordu; artık `cron-prepare` 502 verir (`TJK_UNREACHABLE` / `TJK_SYNC_INCOMPLETE`).
- **ARŞİV ZEHİRLİYDİ.** Yerleşik arşivde 13–23 Kasım arası 105 koşuda numaralar kaymıştı, yani yanlış at "kazanan" görünüyordu. Eski onarım adımı da "GÜZEL", "GÖKSU" gibi ikinci adları takı kodu sanıp kesiyordu (326 koşu) ve adı olan koşular (kupa koşuları) önceki koşuya karışıyordu (136 koşu). Arşiv TJK'nın resmî sonuç + program CSV'lerinden yeniden kuruldu: 2.008 yerli koşu, 1 Eylül – 26 Aralık 2026; Son 6/KGS %95, s20 %100, AGF %99 dolu (önceden Son 6, KGS, s20 hiç yoktu). Eski arşivdeki pist durumu (866 koşu) ve kısrak babası (anne adından, 1.742 → 11.649 at) korundu; resmî CSV bunları yazmaz, bu yüzden `trackFit` bilinmeyen pist durumunu uyuşmazlık saymaz.
- **ZEHİRLENME KALKANI** ayrı bir modül değil, giriş kapısındaki tek kuraldır: `import-tjk-history.js` at numarasını programdan isimle doğrular; doğrulanamayan koşu yazılmaz ve nedeni bildirilir. `lib/archive-file.test.js` her koşuda kazanan = en hızlı derece ve numara = isim denetimini yapar.
- **ÖĞRENEREK KAYDIRMA** (`lib/learning-rotation.js`). Yerli ve yabancı ayrı pencere (10 ham bülten). Yeni sonuç önce kalıcı özete işlenir (at, jokey, pist, robot karnesi, orkestratör sapması); çıkacak en eski bülten işlenmemişse silinmeden önce o da işlenir; sonra pencere kayar. Aynı koşu iki kez sayılmaz.
- **TEK BULUT: SUPABASE.** `lib/cloud-store.js` tek erişim kapısı, `learning_state` tek tablo: `archive:<gün>:<hipodrom>`, `workout:<gün>:<hipodrom>`, `u:<hesap>:<ad>`, `shared:<ad>`. Eski sağlayıcının kodu, tabloları, betikleri ve iki npm paketi silindi. Supabase kapalıysa yerleşik dosya okunur ve ekran bunu söyler.
- **Günlük görev** resmî CSV'lerden son üç günü (kesinti olduysa kaldığı günden) yazar. Model görevi yalnız rapor üretir; aday ağırlık kendiliğinden canlıya **girmez**.
- **ÖLÇÜM (kazanan gizli, `npm run blind:gate`, v349 → v351).** Yerli 1.990 koşu / 467 altılı: ilk-1 %30,0 → 30,4, ilk-3 %61,2 → 62,4; 300 TL 6/6 15 → 30 (p=0,003), 5/6+ 71 → 101, 4/6+ 186 → 217; tek 5/6 → 190/334 (%56,9). Yabancı 4.538 koşu / 1.045 altılı: ilk-1 %30,3 → 30,6, ilk-3 %64,4 → 66,0; 300 TL 6/6 59 → 72, 5/6+ 297 → 324, 4/6+ 628 → 671; tek 318/580 (%54,8). Aynı veride v350 ile v351 kuralları **bayt-eşit**. Yalnız arşivin temizlenmesinin etkisi (canlı v350 → v351, yerli 300 TL): 6/6 24 → 30 (p=0,07), 5/6+ 101 = 101, 4/6+ 223 → 217, ilk-3 %62,2 → 62,4; yani zararsız, kazanç kanıtlanmış değil.
- `coupon:gate` temiz arşivde eski “kırılma” planının 4/6+ oranını daha yüksek ölçüyor; 5/6+ (p=0,75) ve 6/6'da üstünlüğü yok ve KURAL A'yı bozduğu için alınmadı.
- **SINIR.** Hiçbir ayar kârlı değil (300 TL geri dönüş yerli %58, yabancı %41). Model piyasayı geçmiyor; sistem kapsam aracıdır. Bulutta yalnız yerli arşiv var; yabancı kör test `fixtures/blind/foreign-cards.json.gz` ile yapılır.

## Geçerli kurallar
- **CODE FREEZE PROTOKOLÜ (v346.1): En az 20 farklı yarış günü boyunca puanlama ağırlıklarına ve kupon kurallarına tekil yarış sonucuna göre yeni istisna eklenmesi yasaktır.**
- **Kör kapı.** Sıralama, tek veya kupon kuralını değiştiren her iş önce `npm run blind:gate` ile yerli ve yabancıda ölçülür; 6/6, 5/6+ ve tek isabeti düşüyorsa alınmaz. Kazanan, kupon kurulana kadar okunmaz.
- **Ağırlık kapısı.** Puanlamaya ağırlık yalnız `script.js` `liveModel()` → `lib/model-selection.js` üzerinden girer; onay dosyası elle yazılmaz.
- **KURAL A:** bütçe artınca kupondan at düşmez (`lib/coupon-ladder.js`). **Tek (banko):** tek kaynak `live-chain.decideSingles` (yerli AGF ≥ %50) ve `foreign-engine.dominantLeader` (yabancı ≥ %55).
- **Piyasa çapası** (`MARKET_ANCHOR`): son puanın %20'si (yerli) / %90'ı (yabancı) AGF'den gelir. Robotların toplam etkisi ±4.
- **Birim fiyat** yalnız `lib/unit-price.js`: yerli 1,25 TL, yabancı 1,00 TL.
- **Eksik veri 0 değildir.** `Number(null) === 0` tuzağı: değer yoksa `null` kalır ve ekranda uydurulmaz.
- At numarası programın N sütunudur; sonuç CSV'sindeki `At No` **bitiş sırasıdır**.
- **Deploys never write to the database.** Arşivi yalnız günlük görev veya elle `npm run import:tjk` yazar.
- Gizli anahtar yalnız sunucu ortamında durur; istemciye, `NEXT_PUBLIC_*` adına, günlüğe ve belgeye yazılmaz.
- Yeni API yolu `api/` içine dosya olarak değil `lib/serverless/` + `api/gateway.js` + `vercel.json` ile eklenir (Vercel sınırı 12 fonksiyon; şu an 9).

## Mimari
Vanilla JS (UMD) + Vercel. Akış: `parser.js` → `scoring.js` → `lib/live-chain.js` (robotlar, piyasa çapası, tek) →
`lib/coupon-ladder.js` → `script.js` (ekran). Okunan kart önce `lib/data-sanity-bot.js`'ten geçer. Yabancı kart ayrıca `lib/foreign-engine.js`. Arşiv:
`lib/archive-store.js`. Öğrenme: `lib/bulletin-auto-feeder.js` → `lib/learning-rotation.js` →
`lib/learning-engine.js` → `lib/learning-storage.js`. Modül rolleri ve kilitler: `LOCKED_MODULES.md`,
çalışma kuralları: `AI_RULES.md`.

## Komutlar
- `npm run dev` yerel sunucu · `npm test` · `npm run build` · `npm run smoke` · `npm run test:golden`
- `npm run core:verify` / `lock:verify` kilitler. Onay: `node scripts/core-lock.js --approve --file … --reason … --by …` ve `node scripts/lock-system.js --approve "<gerekçe>" --by "<onaylayan>"`.
- `npm run blind:gate` · `workout:gate` · `coupon:gate` · `model:gate` · `gate:summary` (arşiv değişince özet yenilenir).
- `npm run ui:health` · `ui:health:browser` · `verify:engine` · `v290:health`
- `npm run import:tjk -- --from=… --to=…` · `npm run archive:export` (Supabase → yerleşik dosya)

## Yayın
Sürüm beş yerde birlikte artar: `service-worker.js` `CACHE_NAME`, `index.html` rozeti, `script.js`
`APP_VERSION`, `manifest.webmanifest`, bu dosyadaki `- Cache:` satırı. `release/**` dalına push
`auto-deploy.yml` kapılarını çalıştırıp `main`e birleştirir; Vercel yalnız `main`i yayınlar. Yayından
sonra canlı `service-worker.js` sürümü ve `/api/learning-sync`, `/api/history` denetlenir.
