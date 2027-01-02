# KURULUM VE KURTARMA (v383.0)

Bu depo **tek başına çalışır**: GitHub'dan indirilen (ZIP veya `git clone`) her sürüm, OpenHands
veya başka bir ajan olmadan ayağa kalkar. Hiçbir dosyada dış ajan bağımlılığı yoktur.

---

## 1. Ne var? (kısa mimari)

| Katman | Dosya | Görev |
|---|---|---|
| Bülten ayrıştırıcı | `parser.js` | TJK program/sonuç/bülten → JSON (deterministik) |
| Birim fiyat | `lib/unit-price.js` | Yerli **1,25 TL** / yabancı **1,00 TL** otomatik |
| Olasılık motoru | `lib/win-probability.js` + `lib/win-model.js` | AGF + LightGBM + bilgi tabanı → kalibre kazanma olasılığı |
| Uzun geçmiş (yerli) | `lib/long-history.js` + `lib/own-handicap.js` + `lib/chain-rating.js` + `lib/card-signals.js` + `lib/form-sequence.js` + `lib/running-position.js` + `lib/overlooked-horse.js` + `lib/long-history-data.js` | Beş yıllık resmî arşivle eğitilmiş ikinci olasılık; üç ayda bir `npm run history:train` |
| Uzun geçmiş (yabancı) | `lib/foreign-history.js` + `lib/foreign-form.js` + `lib/foreign-history-data.js` | Beş yıllık yabancı koşularla eğitilmiş olasılık; hesaplanamazsa olasılık motoru geçerlidir |
| Yabancı at geçmişi | `lib/foreign-form-store.js` + `data/foreign-form.json.gz` + `/api/foreign-form` | Sabah görevi yabancı sonuçları Supabase'e `foreign:<gün>` olarak yazar; uç karttaki atların geçmişini verir. Uç susarsa kart v364 olasılığıyla puanlanır |
| Bilgi tabanı | `lib/race-knowledge.js` + `lib/race-knowledge-data.js` | Arşivden sayılmış yarış dinamikleri; girilen her sonuçla büyür |
| Destek puanı | `scoring.js`, `lib/live-chain.js` | Ölçüt puanları ve robot katmanları; AGF yoksa sıra buradan gelir |
| Kupon | `lib/free-single.js` (yerli; yabancıda 300 TL'nin altı), `lib/value-ladder.js` (yabancıda 300 TL ve üstü) | En yüksek 6/6 ihtimali; KURAL A yalnız 300 TL'den başlayarak |
| Strateji özeti | `lib/strategy-summary.js` | Kurgu ve Analiz ekranındaki Usta Strateji Özeti |
| Öğrenme hafızası | `lib/learning-storage.js` + Supabase `learning_state` | Cihazlar arası senkron |

Bütün kararlar cihazda, aynı girdiye aynı sonucu veren kodla üretilir. Dış yapay zekâ servisi yalnız isteğe bağlı
fotoğraf okumada (OCR) kullanılır; puan, sıra ve kupon üretmez.
Sürüm notları: [`docs/SURUM-GECMISI.md`](docs/SURUM-GECMISI.md).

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
| `SUPABASE_URL` + `SUPABASE_SECRET_KEY` (veya `SUPABASE_SERVICE_ROLE_KEY`) | Yarış arşivi, kişisel hafıza, öğrenme kaydı | Yerleşik `data/archive-domestic.json.gz`, IndexedDB ve JSON yedeği |
| `apiKey` | Firebase girişi; kişisel hafıza ve bulut öğrenme kaydı | Kayıtlar yalnız bu cihazda kalır |
| `LEARNING_SYNC_TOKEN` | `/api/learning-sync` yönetici anahtarı (eski ortak kaydı okuma/silme) | Kayıtlar yine korunur: okuma/yazma/silme Firebase oturumu ister |
| `GEMINI_API_KEY` / `GOOGLE_API_KEY` / `AI_GATEWAY_API_KEY` | Fotoğraftan sonuç okuma (OCR) | OCR kapalı |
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
npm run core:verify   # 31 çekirdek dosya SHA-256 (CORE_LOCK.json baseline + onay defteri)
npm run lock:verify   # tüm üretim yüzeyi
npm run build         # sözdizimi + sürüm hizası + dondurulmuş çekirdek
npm run ui:health     # 25 statik arayüz kontrolü
npm run ui:health:browser  # gerçek Chromium: bülten → kupon → özet → sonuç → hafıza, hız ve bellek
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

Arşivdeki gerçek koşular, **kazanan ve tüm yarış sonu alanları gizlenerek** canlı motora kurdurulur; kazanan ancak
kupon yazıldıktan sonra okunur:

```bash
npm run blind:gate       # tam arşiv, v363.0 ile kıyas (yaklaşık 70 sn)
npm run blind:bulletins  # 3 rastgele bülten ve strateji özetinin kaynak denetimi
```

---

## 9. Sorun giderme

| Belirti | Neden | Çözüm |
|---|---|---|
| `/api/learning-sync` 401 `login_required` | Hesaba giriş yapılmamış veya oturum süresi dolmuş | Sonuç sekmesinden giriş yapın; o zamana kadar kayıt cihazda korunur |
| `/api/learning-sync` 400 | `?key=` sorgusu eksik (eski istemci) | v338.0+ istemci kullanın |
| `/api/workouts` `status: "unavailable"` | TJK isteği reddediyor (429) | Ekran "alınamadı" der; İdman tablosu yapıştırılarak girilir |
| `core:verify` kırmızı | Çekirdek dosya değişmiş | Değişiklik bilinçliyse `--approve`, değilse `git checkout` |
| Arayüz açılmıyor / eski sürüm | Service worker önbelleği | Sekmeyi kapat-aç + `CACHE_NAME` sürümünü doğrula |
| Kupon üretilmiyor | Bülten kısmi / engelleyici uyarı | Analiz sekmesindeki gerekçeyi okuyun (kısmi mod 1-5 koşu) |
| Yabancı bülten “köprü yok” diyor | `OPENHANDS_BRIDGE_*` tanımsız | Beklenen davranış; yabancı koşular yapıştırılan bültenden gelir. Köprü zorunlu değildir |
