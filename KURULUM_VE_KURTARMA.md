# KURULUM VE KURTARMA (v350.0)

Bu depo **tek başına çalışır**: GitHub'dan indirilen (ZIP veya `git clone`) her sürüm, OpenHands
veya başka bir ajan olmadan ayağa kalkar. Hiçbir dosyada dış ajan bağımlılığı yoktur.

---

## 1. Ne var? (kısa mimari)

| Katman | Dosya | Görev |
|---|---|---|
| Bülten ayrıştırıcı | `parser.js` | TJK program/sonuç/bülten → JSON (deterministik) |
| Birim fiyat | `lib/unit-price.js` | Yerli **1,25 TL** / yabancı **1,00 TL** otomatik |
| Puanlama çekirdeği | `scoring.js` | 22 ölçüt, mahsup/kapsam, olasılık |
| Canlı sıralama | `lib/live-chain.js` | Robot katmanları, ±4 tavan, Model % |
| Kupon çekirdeği | `lib/coupon-ladder.js`, `lib/coupon-protection.js`, `lib/column-allocation.js` | KURAL A/B, kurgu modları |
| Öğrenme hafızası | `lib/learning-storage.js` + Supabase `learning_state` | Cihazlar arası senkron |
| **Canlı Şef** | `api/astra-orchestrator.js` (`gpt-6.3-astra`) | Derin yorum + son onay |
| **Yerel uzman kopyası** | `lib/local-astra-core.js` (`localAstraCore`) | Aynı rapor, **ücretsiz/çevrimdışı**, deterministik |

**Çift motor kuralı:** Canlı Şef yoksa (anahtar yok, kota bitti, zaman aşımı, çevrimdışı) sistem
**hata vermez**; rapor otomatik olarak yerel uzman kopyasından üretilir ve panelde
“Aktif motor: Orijinal Uzman Kopyası (localAstraCore)” rozeti görünür. Puanlama, kolon dağıtımı,
birim fiyat ve 6/6 matematiği iki motorda da **aynı çekirdekten** gelir; iki motor yalnız
*yorum ve risk* katmanıdır.

### v350.0 yenilikleri (kör testle seçilmiş tek kuralı + yabancı kart)

| Konu | Ne değişti |
|---|---|
| Tek at | Sıra ve AGF lideri aynı atsa ve AGF payı yerlide %50, yabancıda %55 üstündeyse ayak tek geçilir. Diğer ayaklar en az 2 at. |
| Yabancı kart | Son puanın %90'ı AGF payından gelir; Dubai/Abu Dabi doğru fiyatlanır; boş 2. altılı AGF'si okunmaz. |
| Bülten okuma | Resmî yerli CSV'deki `12 - DS` start hücresi ve yabancı `SCRATCHED` satırları kartı bloke etmez. |
| Bülten kutusu | Her açılışta boş başlar; kayıtlı analiz ve arşiv silinmez. |
| Ölçüm | `npm run blind:gate` eski ve yeni sürümü gerçek kartlarda, kazananlar gizli karşılaştırır. |

### v349.0 yenilikleri (gerçeklik denetimi + kapalı devre öğrenme)

| Konu | Ne değişti |
|---|---|
| Öğrenme | Sonuç girilince robot karnesi gerçekten güncellenir (önceden tarih alanı eksik olduğu için hiç eşleşmiyordu). Kısmi sonuç girilebilir. |
| Eksik veri | Eksik sıklet, KGS, AGF ve orijin 0 veya varsayılan sayı değil, "—" / "veri yok" kalır. |
| Şeffaflık | Her koşuda "Analiz kriterleri" bloğu hangi ölçütün çalıştığını, hangisinin veri olmadığı için ağırlığını devrettiğini yazar. |
| Güncelleme | Yeni sürüm gelince eski önbellek silinir ve sayfa yenilenir; süren analiz veya sonuç kaydı kesilmez. |

### v348.0 yenilikleri (17 maddelik denetim onarımı)

| Konu | Ne değişti |
|---|---|
| Yarış günü | Biten koşular bülteni bloke etmez; başlamış altılı "Süresi Geçti / Tamamlandı" olur, bütçe açık altılıya gider. |
| Kupon | Kurgu modları ve tam dolgu gerçekten çalışır; bütçe artınca hiçbir at düşmez. Yalnız 1. ve 2. Altılı. |
| Puanlama | `scoring.js` değişmedi. Robot katmanlarının toplam etkisi ±4 puan; PUAN ve Model % aynı sırada. |
| Sınıf | G1 … Satış 1 sıralaması tek kaynakta; sınıf düşen/çıkan atlar muhakeme ve yorumda yazılır. |
| Öğrenme | Aynı koşu iki kez sayılmaz; robot isabeti şans payıyla kıyaslanır; arşiv karnesi eklendi. |
| Kaldırılan | `/kurgu/` hikâye sayfası ve API'si. Veritabanındaki eski taslak tablosuna dokunulmadı. |

### v347.0 yenilikleri (okuma kutusu + hafıza + yerel kurulum)

| Konu | Ne değişti |
|---|---|
| Hafıza | Her yeni bülten/sonuç bir öncekinin üzerine yazılıyordu; artık ayrı kayıt. Bulut kopyaları sunucu sınırına sığdırılır. |
| Okuma kutusu | Yapıştırmalar birikir; bölünmüş kilo (59 5), çoklu karşılaştırma/idman tablosu ve sonuç tabloları okunur. |
| Kurulum | `npm install && npm run dev`; Vercel CLI gerekmez. Puanlama matematiği değişmedi. |

### v346.2 yenilikleri (sessiz bonus kaybı + bulut kimliği)

| Konu | Ne değişti |
|---|---|
| Puanlama | v346.1'de skordan silinen aile/eküri/kardeşlik (≤ +3) ve ilk start (≤ +4) bonusları geri geldi. Form yönü (±3) `formTrendBonus` bayrağıyla kapalı. |
| Bulut öğrenme | `/api/learning-sync` kayıtları Firebase oturumuna bağlandı; her hesap yalnız kendi kaydını görür. |
| Yayın | Yalnız `release/**` dalları canlıya çıkar. |
| Kurulum | README, `.env.example` ve bu belge güncellendi; `.vercelignore` eklendi. |

### v341.0 yenilikleri (güvenli performans: açılış donması kökten kaldırıldı)

| Konu | Ne değişti | Ölçüm (390×844, gerçek hafıza: 52 tahmin / 841 KB) |
|---|---|---|
| Açılış donması | `restoreStoredAnalysis` **koşu başına dilim** (önce 6 koşu tek görevde); omni → ayrıştırma → idman eki → çizim arasında kare | En büyük tek blok: masaüstü **222 ms → 0 ms**, 4×CPU **938 ms → 166 ms** |
| Açılışta çift ayrıştırma | Kayıtlı taslak varsa hipodrom/birim fiyat + şerit denetimi ağır kuyruğa taşındı (`startupStripRefresh`) | 4×CPU'da **421 ms** blok kalktı |
| Mükerrer çizim | `startupHeavyDone` artık `finally`'de; geç hafıza birleşmesi `startupHeavyPromise`'i **bekler** | Açılışta analiz çizimi **2 → 1** (v309 puanlaması iki kez çalışmıyor) |
| Ağır yan işler | Yeni `scheduleIdleTask`: eğitim raporu idle (1200 ms), öğrenme hidrasyonu idle (2500 ms; sabit 150 ms kaldırıldı) | İlk dokunuşla çakışma yok |
| Hafıza hijyeni | `hydrateLearningState` **tek uçuş**; `renderLearningCenter` **imza kapılı** | Mükerrer GET + mükerrer DOM yazımı yok |
| Toplam | — | Long task toplamı: masaüstü **308 → 0 ms**, 4×CPU **1.521 → 1.099 ms**; "Hazır" **345 → 322 ms**; yapıştırma→kupon **≈950 → 533 ms**; sekme **25–52 → 16–33 ms** |
| Çekirdek | **Değişmedi** | `core:verify` **25 dosya birebir**; yeni test her koşuda 25 hash'i karşılaştırır; `test:golden` + altın kart 432 kolon / 540 TL aynı |
| Esnek muhakeme & kapsam | v340.0 yolu (aile birleşimi + inisiyatif + banko/çatı daraltma + sürpriz/güvenli alternatif) **testle pinlendi** | `astra:blind --sample=1200`: top-1 %30,7 · top-3 %60,9 · tuzak %80,5/82,3/95,0 · sürpriz %7,9 vs %5,0 (1,58x) — v339/v340 ile **birebir** |

> Kalan en büyük blok (4×CPU 166 ms) **tek koşunun puanlanmasıdır** (v309 çekirdeği); puanlama
> çekirdeği dondurulmuş olduğu için bu blok bölünmez, artık **tek koşuyla** sınırlıdır.

### v340.0 yenilikleri (hız + hafıza + esnek muhakeme)

| Konu | Ne değişti | Kanıt |
|---|---|---|
| Türkçe küçük harf | Yeni `lib/tr-lower.js` (tek kaynak); `workout-bulletin` ve `autonomous-mesh/common` bağlandı | Çıktı `toLocaleLowerCase('tr-TR')` ile **birebir** (gerçek kartın tüm hücreleri + Unicode uçları); ölçülen **3,06x** hızlı (7,9 ms → 2,6 ms / 20 tam tarama) |
| Yapıştırma gecikmesi | Otomatik analiz beklemesi **600 → 200 ms** | Tarayıcı kapısı: yapıştırma→analiz+kupon **≈950 ms** (≤2500 ms bütçe) |
| Sekme/kaydırma | Değişmedi (zaten dilimli); ölçüm eklendi | En yavaş sekme geçişi **≈140 ms**, GC sonrası heap **15→16 MB**, düğüm **−21%** |
| Hafıza turu | Yerel + bulut yazma/okuma uçtan uca test edildi | Yaz → **sayfa yenile** → buluttan **ve** yerelden aynı katsayı (1,28) geri yüklendi |
| Bulut önbelleği | `createCloudCache().set()` artık HTTP durumu + gövde `ok` denetler | Başarısız PUT artık `false` döner (sessiz yazma hatası yok) |
| Öğrenme katsayısı | **Ölçülmüş kusur:** saklanan katsayıya ±%15 *adım* penceresi uygulanıyordu → gerçek aralık 0,85–1,15 | Motorun ürettiği **1,175** artık kayıt/okuma turunda korunur; ±%15 yalnız güncellemede; nihai bant 0,50–1,50 |
| Esnek muhakeme | `localAstraCore` dört aileyi (sıklet/tempo/sınıf/pist) birlikte tartar; ≥3 aile ≥60 ise **inisiyatif** önerir | Aile çelişkisi ayrı işaretlenir; veri yoksa aile `null` (uydurma yok) |
| Ayak kapsamı | Temiz onaylı ayakta **daralt** (banko/çatı), riskli ayakta büyük kurguda **sürpriz adayı**, bütçe yetmezse küçük kurguda **güvenli alternatif** | Kolon/TL mevcut sayaçlar × birim fiyatla hesaplanır; **kupon matematiği değişmedi** (KURAL A/B korunur) |
| Canlı Şef istemi | Kural **10** (esnek muhakeme) + **11** (ayak kapsamı) eklendi | `local_core.coverage` denetim için isteme taşınır |

**Değişmeyen:** puanlama ağırlıkları (22 ölçüt), kalibrasyon (γ=1,3), KURAL A/B, kolon matematiği,
birim fiyat (1,25 / 1,00 TL), `(Koşmaz)`, arşiv şeması, altın kart (432 kolon / 540 TL).
`coupon:gate` canlı satırı v339.0 ile **birebir** (45,45 · 18,88 · 4,90).

---

## 2. Tek komutla çalıştırma (yerel)

Node.js 22.9+ yeterlidir; Git yerine GitHub'dan **Download ZIP** de kullanılabilir.

```bash
git clone https://github.com/muratyilmazer22-dev/Yar-Robotu-.git
cd Yar-Robotu-
npm install && npm run dev     # http://localhost:8080
```

```bash
npm run build     # bütünlük ve kilit denetimi
npm test          # tüm testler
npm run smoke     # uçtan uca duman testi (altın kart 432 kolon/540 TL)
```

`npm run dev` statik dosyaları ve `api/` uçlarını kendi sunar; Vercel CLI ve `bash` gerekmez.
Vercel ortamını birebir denemek isterseniz: `npx vercel dev`.

---

## 3. Ortam değişkenleri

`.env.example` dosyasını `.env.development.local` olarak kopyalayın ve doldurun:

```bash
cp .env.example .env.development.local
```

**Zorunlu değil (hepsi opsiyonel):**

| Değişken | Ne işe yarar | Yoksa |
|---|---|---|
| `OPENAI_API_KEY` | Canlı Şef (GPT-6.3 Astra) | Rapor **localAstraCore**'dan üretilir |
| `AI_STRATEGIST_UIDS` | Konseyin ücretli bulut üyelerine soru sorabilecek hesap kimlikleri (virgülle) | Bulut üyeleri kapalı, Yerel Beyin çalışır |
| `ASTRA_MODEL` / `ASTRA_FALLBACK_MODEL` | Model adları | `gpt-6.3-astra` / `gpt-4o-mini` |
| `ASTRA_BASE_URL` / `OPENAI_BASE_URL` | OpenAI uyumlu uç nokta | `https://api.openai.com/v1` |
| `ASTRA_TIMEOUT_MS` | Sunucu üst sınırı | 50 000 ms (Vercel tavanı 60 s) |
| `SUPABASE_URL` + `SUPABASE_SECRET_KEY` (veya `SUPABASE_SERVICE_ROLE_KEY`) | Yarış arşivi, kişisel hafıza, öğrenme kaydı | Yerleşik `data/archive-domestic.json.gz`, IndexedDB ve JSON yedeği |
| `apiKey` | Firebase girişi; kişisel hafıza ve bulut öğrenme kaydı | Kayıtlar yalnız bu cihazda kalır |
| `LEARNING_SYNC_TOKEN` | `/api/learning-sync` yönetici anahtarı (eski ortak kaydı okuma/silme) | Kayıtlar yine korunur: okuma/yazma/silme Firebase oturumu ister |
| `GEMINI_API_KEY` / `GOOGLE_API_KEY` / `AI_GATEWAY_API_KEY` | Fotoğraftan sonuç okuma (OCR); `GEMINI_API_KEY` ayrıca konseyin Gemini üyesi | OCR kapalı, üye yok |
| `BLOB_READ_WRITE_TOKEN` | Sonuç fotoğraflarının özel depolaması | Fotoğraf yüklenmez |
| `CRON_SECRET` | Cron uçları | Cron çağrıları 401 |
| `OPENHANDS_BRIDGE_URL` / `..._TOKEN` | **Opsiyonel** dış bülten köprüsü (yabancı sonuçlar) | Köprü hiç çağrılmaz; yabancı koşular yalnız yapıştırılan bültenden gelir. `OPENHANDS_BRIDGE_DISABLED=1` ile tamamen kapatılabilir |

**Önemli:** Sırlar yalnız ortam değişkeninde tutulur; hiçbir dosyaya yazılmaz.

---

## 4. Supabase `learning_state`

1. Supabase projesinde SQL Editor'da şu migration'ı çalıştırın:
   `db/migrations/20261221_learning_state.sql`
2. Vercel → Settings → Environment Variables: `SUPABASE_URL` (+ `SUPABASE_SERVICE_ROLE_KEY`).
3. Doğrulama (durum ucu herkese açıktır):

```bash
curl -s "https://yaris-robotu.vercel.app/api/learning-sync" | head -c 200
# → {"cloud":true,"configured":true,"ready":true,"provider":"supabase","keyKind":"secret"}
```

4. Kayıtların korunduğunu doğrulayın; oturumsuz yazma **401 `login_required`** dönmelidir:

```bash
curl -s -X PUT "https://yaris-robotu.vercel.app/api/learning-sync?key=learning-probe" \
  -H 'Content-Type: application/json' \
  -d '{"key":"learning-probe","value":{}}'
```

> Kayıtlar hesaba bağlıdır (v346.2). İstemci isteğe Firebase oturum anahtarını `Bearer` olarak ekler;
> sunucu her hesabı `u:<hesap>:<anahtar>` satırında tutar. v346.2 öncesinin ortak `learning-state`
> satırı değiştirilmez, yalnız kendi kaydı henüz olmayan hesaba başlangıç değeri olur.

Uygulama, hesaba giriş yapılınca `learning_state` kaydını **otomatik** okur, cihazdaki hafızayla
birleştirir ve hesaba yazar (`syncLearningWithAccount`). Aynı hesapla girilen her cihazda öğrenme
hafızası kaldığı yerden devam eder. Giriş yapılmazsa hafıza yalnız o cihazda tutulur.

---

## 5. Vercel'e yayın

```bash
vercel --prod
```

veya depoyu Vercel'e bağlayın. Yayın dalı `release/**` adıyla push edilince
`.github/workflows/auto-deploy.yml` önce test + kilit kapılarını çalıştırır, sonra commit'i `main`e
birleştirip yayına alır. Diğer dallarda yalnız testler koşar.

Yayın doğrulaması:

```bash
curl -s https://yaris-robotu.vercel.app/service-worker.js | grep -o 'race-analysis-shell-v[0-9.]*' | head -1
curl -s https://yaris-robotu.vercel.app/index.html | grep -o 'Sürüm v[0-9.]*' | head -1
curl -s -X POST https://yaris-robotu.vercel.app/api/astra-orchestrator \
  -H 'Content-Type: application/json' -d '{"input":{"legs":[]}}' | head -c 300
```

---

## 6. Yedekler ve geri dönüş (kurtarma)

Her sürümden önce kod değişmeden yedek alınır:

| Sürüm | Yedek dal | Yedek etiket |
|---|---|---|
| v337.0 | `backup/v337.0-pre-astra` | `v337.0-backup-locked` |
| v338.0 | — | `v338.0-stable-locked` |
| v339.0 | — | `v339.0-stable-locked` |
| v340.0 | `v340.0-backup` | `v340.0-stable-locked` |
| v341.0 | — | `v341.0-stable-locked` |
| v342.0 | — | `v342.0-ui-locked` |
| v346.0 | — | `v346.0-stable` |
| v346.1 | — | `v346.1-stable` |

**Belirli bir sürüme dönmek:**

```bash
git fetch --all --tags
git checkout v346.1-stable               # inceleme (detached)
# veya kalıcı geri dönüş:
git reset --hard v346.1-stable
git push origin main --force-with-lease  # DİKKAT: yalnız bilinçli kurtarma
```

Yalnız istemciyi geri almak için: `service-worker.js` `CACHE_NAME` değerini geri alınan sürümün
adına çevirin (tarayıcı yeni önbelleği görür), `index.html` rozetini ve `script.js`
`APP_VERSION`'ını aynı sürüme getirin.

---

## 7. Kilitler (bilinçli değişiklik disiplini)

```bash
npm run core:verify   # 25 çekirdek dosya SHA-256 (CORE_LOCK.json baseline + onay defteri)
npm run lock:verify   # tüm üretim yüzeyi (265+ dosya)
npm run build         # sözdizimi + sürüm hizası + dondurulmuş çekirdek
npm run ui:health     # 25 statik arayüz kontrolü
npm run ui:health:browser  # 71 Chromium kontrolü (hız, bellek, hafıza turu, Astra paneli)
```

Çekirdek değişikliği **onay kaydı** ister:

```bash
node scripts/core-lock.js --approve --file lib/learning-storage.js \
  --reason "ölçülmüş kusur: ..." --by "ad-soyad"
node scripts/lock-system.js --approve "gerekçe" --by "ad-soyad"
```

Onaysız değişiklikte `core:verify` / `lock:verify` / `npm test` **kırmızı** olur; yayın durur.

---

## 8. Kör test (blind backtest)

Arşivdeki gerçek koşular, **kazanan ve tüm yarış sonu alanları gizlenerek** çift motora analiz
ettirilir:

```bash
npm run astra:blind -- --sample=1200          # yalnız yerel uzman kopyası (ücretsiz)
npm run astra:blind -- --sample=600 --live=4  # 4 havuz canlı GPT-6.3 Astra'ya da gönderilir
```

Sızıntı kontrolü yerleşiktir: her koşu maskeli ve tam satırla iki kez puanlanır; sıralama
farklıysa araç **exit 2** ile durur.

---

## 9. Sorun giderme

| Belirti | Neden | Çözüm |
|---|---|---|
| Panelde “Aktif motor: localAstraCore” | `OPENAI_API_KEY` yok / kota bitti / zaman aşımı | Beklenen davranış; anahtar ekleyin, kota açılınca otomatik canlıya döner |
| `/api/learning-sync` 401 `login_required` | Hesaba giriş yapılmamış veya oturum süresi dolmuş | Sonuç sekmesinden giriş yapın; o zamana kadar kayıt cihazda korunur |
| `/api/learning-sync` 400 | `?key=` sorgusu eksik (eski istemci) | v338.0+ istemci kullanın |
| `/api/workouts` 502 | TJK upstream kapalı | Uygulama yutar; veri eksik modu devreye girer |
| `core:verify` kırmızı | Çekirdek dosya değişmiş | Değişiklik bilinçliyse `--approve`, değilse `git checkout` |
| Arayüz açılmıyor / eski sürüm | Service worker önbelleği | Sekmeyi kapat-aç + `CACHE_NAME` sürümünü doğrula |
| Kupon üretilmiyor | Bülten kısmi / engelleyici uyarı | Analiz sekmesindeki gerekçeyi okuyun (kısmi mod 1-5 koşu) |
| Yabancı bülten “köprü yok” diyor | `OPENHANDS_BRIDGE_*` tanımsız | Beklenen davranış; yabancı koşular yapıştırılan bültenden gelir. Köprü zorunlu değildir |
