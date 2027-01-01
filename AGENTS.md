# Yarış Robotu — çalışma notları

Bu dosya her oturumda okunur; **kısa kalmalıdır** (en çok 16 KB, testle denetlenir). Burada yalnız son
sürüm ve geçerli kurallar durur. Eski sürümlerin ayrıntısı ve bütün ölçüm kayıtları:
[`docs/SURUM-GECMISI.md`](docs/SURUM-GECMISI.md). Bir fikri denemeden önce orada ara: ağırlık,
pist, sıklet, pace, Kelly, Monte Carlo, kan hattı gibi pek çok fikir ölçülüp reddedildi.

## Current state (v367.0 · TEK MOTOR: OLASILIK + UZUN GEÇMİŞ + SERBEST TEK + BİLGİ TABANI + USTA STRATEJİ ÖZETİ, 2027-01-01)
- Cache: `race-analysis-shell-v367.0`; rozet **v367.0**; `APP_VERSION` **v367.0**; manifest `version` 367.0. Sekmeler: **Bülten · Kurgu · Analiz · Sonuç**. AI Lab, Dedektif, Voltron, Astra, Şef ve Muhakeme Ortağı kullanıcı isteğiyle koddan silindi; geri eklenmez.
- **Uzun geçmiş katmanı (v366.0, yalnız yerli).** `lib/long-history.js` + üretilmiş `lib/long-history-data.js`: Ağustos 2021'den beri 31.476 resmî koşuyla eğitilmiş ikinci olasılık. Girdi: v364 ölçütleri + atın son 8 koşusu + isim oranları + AGF üstü dereceler (jokey, antrenör, sahip, baba, at). `live-chain.rank` içinde v364'ten sonra çalışır, hesaplayabilirse onun olasılığının yerine geçer; AGF yoksa, veri inmezse, kart eğitim dönemindeyse ya da `longHistory` bayrağı kapalıysa v364 kalır. Yabancı değişmedi. Kapalı devre: `open(veri, arşiv).at(gün)` yalnız önceki günleri okur. Eğitim satırını da aynı modül üretir (`tests/v366-long-history.test.js`). **En geç üç ayda bir yenilenir (sonraki: Mart 2027 sonu):** `scripts/long-history/download.js`, sonra `npm run history:train -- --raw=<klasör>`.
- **ÖLÇÜM v366 (kör kapı, yerli 1.536 koşu, 362 altılı, v364.6 → v366).** ilk-1 %32,2 → 32,0 (değişmedi), ilk-3 %65,0 → 66,9 (p=0,007). 6/6 · 5/6+: 100 TL 10→16 · 67→70, 150 TL 17→21 · 81→87, 300 TL 27→34 · 102→104, 600 TL 41→48 · 126→129, 1200 TL 59→60 · 148→160. Tek isabeti yalnız 300 TL'de düştü (%45,6 → 44,7); kullanıcı bu istisnayı 2026-12-31'de onayladı. Büyük dönemde (18.743 koşu, taban v364 tarifi) ilk-1 %33,8 → 34,5 (p=0,002), ilk-3 %68,9 → 69,5 (p<0,001).
- **Akıllı Ayrıştırıcı Robot (v365.0).** `lib/bulletin-normalizer.js`, kilitli `parser.js`'den önce çalışır (`script.js` `omniSplitFor`; bayrak `bulletinNormalizer`). Kaymış sütunu hücre tipinden yerine oturtur, bölünmüş satırı, sağ-sol yarıları ve parçaları birleştirir. Kurallar: sağlam metin baytı baytına aynı kalır; yeri kanıtlanamayan hücre boş bırakılır, asla tahmin yazılmaz; at tablosu olmayan ya da yarım koşu (AGF toplamı %50 altı, okunamayan at) tek başına ayrılır, diğerleri analiz edilir ve o koşudan geçen altılı kurulmaz; iki yarış günü karışıksa robot dokunmaz, eski denetim durdurur. Değişiklikten sonra: `tests/v365-bulletin-normalizer.test.js` (yanlış hücre 0).
- **Olasılık motoru.** `lib/win-probability.js` + üretilmiş `lib/win-model.js`: ln(AGF payı) × üs (yerli 1, yabancı ≈0,82: favori şişkinliği) + LightGBM ağaçları + bilgi katmanı (3+ kg hafif, yeni takı, sınıf düşüşü, hipodrom+pist favori gücü). AGF yayınlandıysa PUAN, Model % ve sıra buradan gelir (`live-chain.applyWinModel`); yayınlanmadıysa olasılık uydurulmaz, eski puan ve eski merdiven çalışır.
- **Kupon.** 300 TL'nin altında `lib/free-single.js` (serbest tek, v367; bayrak `freeSingle`): kolon bütçesi içinde Σ log(kapsam) en yüksek dağılım, tek sayısı sabit değil, en yüksek entropili iki ayak tek olmaz; KURAL A bu aralıkta geçerli değildir, "sıradaki at" yazılmaz. 300 TL ve üstünde `lib/value-ladder.js`: aynı hedef, sabit duraklarla, KURAL A geçerli. AGF payı %50 altındaki tek "banko" değil "Bütçe teki" yazar.
- **ÖLÇÜM v367 (v366 → v367; yalnız 300 TL altı değişir).** Uzun dönem, 150 TL, 6/6 · 5/6+: yerli 2.897 altılı 149→179 · 731→784, yabancı 2.693 altılı 144→157 · 698→727. Kör kapı son üç ay: yerli 100 TL 16→12 · 70→70, 150 TL 21→18 · 87→86; yabancı 100 TL 40→44 · 178→195, 150 TL 48→52 · 208→219. Yerlide kapı kuralı takıldı; kullanıcı bu istisnayı 2027-01-01'de onayladı. Kulvar katmanı aynı ölçümde elendi.
- **Bilgi tabanı.** `lib/race-knowledge.js` + üretilmiş `lib/race-knowledge-data.js`: hipodrom, pist, mesafe, koşu türü, tempo ve at dinamikleri için sayım (gerçekleşen / AGF'nin beklediği, z). |z| ≥ 2 "eğilim", ≥ 3,7 "kanıtlı". **Kapalı devre:** yayından sonraki her sonuç `learn().at(kapsam, gün)` ile sayaçlara, jokey/antrenör/sahip oranlarına ve hipodrom katsayısına girer; yalnız `gün`den önceki sonuçlar okunur, sayaç kayıttan yeniden kurulduğu için tekrar sayım olmaz.
- **Usta Strateji Özeti.** `lib/strategy-summary.js` Kurgu ve Analiz ekranında aynı metni yazar; her sayı kupondan, bilgi tabanından ya da kör test özetinden gelir. `lib/strategy-audit.js` her sayı ve at adını kaynağından yeniden türetir. `npm run blind:bulletins` → `docs/KOR-BULTEN-TESTI.md` (3 kör bülten, kaynaksız ifade 0).
- **Uydurma yok.** Eksik dereceyi tahmin eden katman silindi. Koşu içi konum hiçbir bültende yazmaz: "kaçak/kapanışçı" denmez, "geçmiş derecesi hızlı" denir. Arşivde galop ve AGF hareketi yoktur; özet bunları söylemez.
- **Sonuç okuma.** Sıra ile at numarası ancak derece ya da başlıkla ayrılabiliyorsa yazılır, yoksa satır "okunamadı" kalır; kurtarılan koşu yalnız kendi numarasına yazılır. Program tablosu sonuç kaynağı değildir: "%64(1)" AGF sırasıdır, koşulmamış koşuya kazanan yazılmaz. Başa başta iki kazanan saklanır. `tests/v364-result-formats.test.js` dokuz biçimi resmî CSV ile kıyaslar.
- **Yenileme (v364.2).** F5 kuponu değiştirmez: `restoreStoredAnalysis` kartı puanlamadan önce cihazdaki yarış arşivini okur (süresi geçmiş kopya da olur, "eşitlendi" sayılmaz) ve analizle aynı bülten denetiminden (`guardParsedBulletin`) geçirir. Arşiv yoksa ekranda söylenir, geç gelirse kart bir kez de onunla çizilir. Yazılan bütçe anında `localStorage`'a geçer; kayıt ondan yeniyse kayıt geçerlidir (`tests/v364-2-reload-same-coupon.test.js`, `tests/v364-1-budget-restore.test.js`).
- **Yavaş arşiv (v364.3-5).** Arşiv 8 saniyeden sonra gelirse (analiz sürerken gelse de: ölçüt puanlama başlarken arşivin olup olmadığıdır, `analysisHadArchive`) aynı bülten kendiliğinden bir kez daha analiz edilir; bülten değiştiyse ya da sonucu girildiyse dokunulmaz. Supabase'siz dönen eksik arşiv cihazda yalnız F5 için durur, yeni analiz yeniden ister (`tests/v364-3-late-archive.test.js`). Arşiv ucu Supabase'i en çok 5 sn bekler; sayfaların bir kısmı Supabase'siz dönerse eksikler `cloud=0` ile yerleşik dosyadan tamamlanır (v364.4, `tests/v364-4-mixed-archive-pages.test.js`).
- **Sonuç kutusu (v364.2).** Koşulmamış bülten reddedilir, metin kutuda kalır. Resmî CSV'de karar koşu başınadır: program tablosu olan koşuya kazanan yazılmaz. `/api/workouts`, TJK reddederse 200 + `status: "unavailable"` döner (`tests/v364-2-stress-repairs.test.js`).
- **Açılış ve metin (v364.6).** `index.html` başındaki açılış bekçisi (`RaceBoot`) inmeyen betiği söyler ve sunucuya ulaşınca sayfayı en çok 3 kez yeniler; inerken yapıştırılan bülten, basılan sekme ve sürüm geçişindeki analiz edilmemiş metin korunur. `lib/smart-paste.js`: `repairEncoding` bozuk Türkçe karakteri (KoÅŸu) kutuda düzeltir, `markWithdrawn` at satırındaki "ÇIKTI / ÇEKİLDİ"yi (Koşmaz) yapar; ikisi de okuma kontrolünde yazar. `data-sanity-bot` atlanan at numarasını ve %97 altındaki AGF toplamını söyler, kuponu durdurmaz. Beklerken bülten temizlenir ya da değişirse analiz ekrana yazılmaz (`superseded`). Test: `tests/v364-6-chaos-repairs.test.js`.
- **Bulut kesintisi.** Yazma başarısızsa kayıt cihazda durur; 5 sn – 3 dk aralıkla, bağlantı ve sekme geri gelince yeniden denenir (`tests/v364-cloud-resilience.test.js`).
- **ÖLÇÜM (kazanan gizli, v363 → v364, `npm run blind:gate`).** Yerli 362 altılı, ilk-1 %30,3 → 32,2, ilk-3 %61,7 → 65,0; 6/6 · 5/6+: 100 TL 11→10 · 66→67, 150 TL 16→17 · 76→81, 300 TL 24→27 · 97→102, 600 TL 37→41 · 111→126, 1200 TL 47→59 · 142→148. Yabancı 794 altılı, ilk-1 %30,3 → 30,9, ilk-3 %65,5 → 66,0; 300 TL 59→73 · 265→287, 600 TL 91→109 · 330→367, 1200 TL 135→159 · 407→447. Zorunlu ikinci tek, tek isabetini %55-57'den %43-45'e indirir; 100 TL'de yerli 6/6 kazancı yoktur.
- **SINIR.** Ekim-Aralık dönemi önceki deneylerde de kullanıldı; farkların çoğu tek başına anlamlı değildir. Hiçbir bütçe kârlı değil (geri dönüş %35-75). Ağaçlar kendiliğinden yeniden eğitilmez: `PYTHON=<lightgbm'li python> npm run model:train`; sonra `blind:gate`, `blind:summary`, kilitler.
- **Hafıza** (`lib/memory-fifo.js`). Ham pencere 120 analiz + 120 sonuç; her sonuç koşusu `state.raceArchive` içinde kalır (en çok 2.000). Bülteni analiz edilmemiş sonuç **geriye dönük** puanlanır; isabet kıyasına ve ağırlık eğitimine girmez.
- **Tek bulut: Supabase**, tek kapı `lib/cloud-store.js`, tek tablo `learning_state`: `archive:<gün>:<hipodrom>`, `workout:<gün>:<hipodrom>`, `u:<hesap>:<ad>`, `shared:<ad>`. Günlük görev resmî CSV'lerden son üç günü yazar.

## Geçerli kurallar
- **CODE FREEZE PROTOKOLÜ (v346.1): En az 20 farklı yarış günü boyunca puanlama ağırlıklarına ve kupon kurallarına tekil yarış sonucuna göre yeni istisna eklenmesi yasaktır.**
- **Kör kapı.** Sıralama, tek veya kupon kuralını değiştiren her iş önce `npm run blind:gate` ile yerli ve yabancıda ölçülür; 6/6, 5/6+ ve tek isabeti düşüyorsa alınmaz (kullanıcı istisnaları: v366 300 TL tek isabeti; v367 serbest tek, 300 TL altı 6/6, 5/6+ ve tek isabeti). Kazanan, kupon kurulana kadar okunmaz.
- **Ağırlık kapısı.** Puanlamaya ağırlık yalnız `script.js` `liveModel()` → `lib/model-selection.js` üzerinden girer; onay dosyası elle yazılmaz.
- **KURAL A:** 300 TL'den başlayarak bütçe artınca kupondan at düşmez (`lib/value-ladder.js`, `lib/coupon-ladder.js`). **Tek (banko):** olasılık varsa `free-single.js` / `value-ladder.js`; AGF yoksa `live-chain.decideSingles` ve `foreign-engine.dominantLeader`.
- **Eski puan yolu** (yalnız AGF yoksa sıraya karar verir): robotların toplam etkisi ±4.
- **Son 6:** en sağdaki hane son yarıştır; `0` = 10. ve gerisi. İki altılıya giren ayakta iki AGF basılıdır; `parser.js` sonuncuyu okur.
- **Birim fiyat** yalnız `lib/unit-price.js`: yerli 1,25 TL, yabancı 1,00 TL.
- **Eksik veri 0 değildir.** `Number(null) === 0` tuzağı: değer yoksa `null` kalır ve ekranda uydurulmaz.
- At numarası programın N sütunudur; sonuç CSV'sindeki `At No` **bitiş sırasıdır**.
- **Deploys never write to the database.** Arşivi yalnız günlük görev veya elle `npm run import:tjk` yazar.
- Gizli anahtar yalnız sunucu ortamında durur; istemciye, `NEXT_PUBLIC_*` adına, günlüğe ve belgeye yazılmaz.
- Yeni API yolu `api/` içine dosya olarak değil `lib/serverless/` + `api/gateway.js` + `vercel.json` ile eklenir (Vercel sınırı 12 fonksiyon).

## Mimari
Vanilla JS (UMD) + Vercel. Akış: `lib/smart-paste.js` → `lib/bulletin-normalizer.js` → `parser.js` → `lib/data-sanity-bot.js` → `scoring.js` → `lib/live-chain.js` (robotlar, sonra
olasılık motoru, yerlide `lib/long-history.js`) → `lib/free-single.js` / `lib/value-ladder.js` → `lib/strategy-summary.js` → `script.js` (ekran). Arşiv: `lib/archive-store.js`.
Öğrenme: Sonuç sekmesi → `lib/result-format-adapter.js` → `lib/personal-race-archive.js` → `lib/memory-fifo.js` →
`lib/race-knowledge.js` `learn` (+ `lib/learning-rotation.js` → `lib/learning-engine.js` → `lib/learning-storage.js`).
Modül rolleri ve kilitler: `LOCKED_MODULES.md`, çalışma kuralları: `AI_RULES.md`.

## Komutlar
- `npm run dev` yerel sunucu · `npm test` · `npm run build` · `npm run smoke` · `npm run test:golden`
- `npm run core:verify` / `lock:verify` kilitler. Onay: `node scripts/core-lock.js --approve --file … --reason … --by …` ve `node scripts/lock-system.js --approve "<gerekçe>" --by "<onaylayan>"`.
- `npm run blind:gate` · `blind:summary` (puanı ya da kuponu etkileyen dosya değişince zorunlu) · `blind:bulletins` · `model:train` · `workout:gate` · `coupon:gate` · `model:gate` · `gate:summary`.
- `npm run history:train -- --raw=<klasör>` (uzun geçmiş katmanı; sonra `blind:gate`, `blind:summary`, `blind:bulletins`, kilitler)
- `npm run ui:health` · `ui:health:browser` · `verify:engine` · `v290:health`
- `npm run import:tjk -- --from=… --to=…` · `npm run archive:export` (Supabase → yerleşik dosya)

## Yayın
Sürüm beş yerde birlikte artar: `service-worker.js` `CACHE_NAME`, `index.html` rozeti, `script.js`
`APP_VERSION`, `manifest.webmanifest`, bu dosyadaki `- Cache:` satırı. `release/**` dalına push
`auto-deploy.yml` kapılarını çalıştırıp `main`e birleştirir; Vercel yalnız `main`i yayınlar. Yayından
sonra canlı `service-worker.js` sürümü ve `/api/learning-sync`, `/api/history` denetlenir.
