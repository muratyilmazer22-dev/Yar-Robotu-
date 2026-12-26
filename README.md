# Yar-Robotu-

Bülten tabanlı at yarışı analizi, olasılık kalibrasyonu ve kupon optimizasyonu.
Canlı uygulama: <https://yaris-robotu.vercel.app>

Sistem bir **kapsam aracıdır**: arşiv ölçümünde model piyasayı geçmez (birinciyi bilme oranı
model %29,3 · piyasa %30,3, bkz. [`docs/GATE-SUMMARY.md`](docs/GATE-SUMMARY.md)). Kazanç vaadi
içermez, bahis veya ödeme yapmaz.

## CODE FREEZE PROTOKOLÜ (v345.0)

**En az 20 farklı yarış günü boyunca puanlama ağırlıklarına ve kupon kurallarına tekil yarış sonucuna göre yeni istisna eklenmesi yasaktır.**

- Tek bir yarış gününün sonucuna bakarak ağırlık, eşik veya kupon kuralı değiştirilmez.
- Her aday değişiklik `npm run verify:multi` ile çoklu fikstür + arşiv gün/hipodrom kapısından geçirilir. Bir günü iyileştirip başka bir günü kötüleştiren değişiklik **OVERFIT** sayılır ve yayına alınmaz (`exit 1`).
- Zorunlu hata onarımı yalnız ölçülmüş kanıt ve `CORE_LOCK.json` onayı ile yapılır.
- Kasa koruma: 6 ayakta 3+ kaos/riskli ayak ve net banko adayı yoksa kupon ekranında ve Astra raporunda **"⛔ BUGÜN PAS GEÇ (YÜKSEK KAOS — KASA KORUMA MODU)"** uyarısı gösterilir; kupon üretimi engellenmez, yalnız oynamama tavsiyesi verilir.
- Arayüz sürüm rozeti `(FROZEN)` sonekini taşır.

## Hızlı kurulum

Tek zorunlu gereksinim **Node.js 22+**. Hesap, veritabanı veya API anahtarı olmadan testler ve
analiz arayüzü çalışır.

**1. İndirin.** Git ile:

```bash
git clone https://github.com/muratyilmazer22-dev/Yar-Robotu-.git
cd Yar-Robotu-
```

Git yoksa GitHub sayfasında **Code → Download ZIP** seçin, arşivi açın ve terminalde o klasöre girin.

**2. Bağımlılıkları kurun ve doğrulayın:**

```bash
npm ci
npm test
npm run smoke
```

**3. Çalıştırın.** İki yol vardır:

| Yol | Komut | Ne çalışır |
|---|---|---|
| Yalnız arayüz (Windows/macOS/Linux) | `npx serve .` | Bülten ayrıştırma, puanlama, kupon, yerel hafıza. `/api/*` uçları yoktur; uygulama yerel yedeklere düşer. |
| Arayüz + API | `npm start` | Yukarıdakiler ve `/api/*` uçları, <http://localhost:8080> |

`npm start` için önce Vercel CLI kurun ve bir kez giriş yapın:

```bash
npm i -g vercel
vercel login
```

`npm start` bir `bash` komutudur; Windows'ta Git Bash veya WSL içinden çalıştırın.

## Ortam değişkenleri

Hepsi isteğe bağlıdır; tanımlı olmayan servis kapanır, uygulama yerel yoldan devam eder.

```bash
cp .env.example .env.development.local
```

`npm start`, `npm test` ve `npm run import:tjk` bu dosyayı kendiliğinden okur. Canlı ortamda aynı
değişkenleri **Vercel → Project → Settings → Environment Variables** altına ekleyin.

| Değişken | Ne açar | Yoksa |
|---|---|---|
| `apiKey` | Firebase girişi, kişisel hafıza ve bulut öğrenme kaydı | Kayıtlar yalnız bu cihazda kalır |
| `DATABASE_URL` / `NEON_DATABASE_URL` | Yarış arşivi, kişisel hafıza, model yenileme | Depodaki `data/archive-domestic.json.gz` okunur |
| `SUPABASE_URL` + `SUPABASE_SERVICE_ROLE_KEY` | Hesaba bağlı öğrenme hafızası | Yerel IndexedDB + JSON yedeği |
| `CRON_SECRET` | Günlük arşiv/model yenilemesi | Cron çağrıları 401 alır |
| `OPENAI_API_KEY` | Canlı "Şef" raporu | Rapor yerel uzman kopyasından üretilir |
| `GEMINI_API_KEY` veya `AI_GATEWAY_API_KEY` | Fotoğraftan sonuç okuma (OCR) | Fotoğraf yalnız saklanır |
| `BLOB_READ_WRITE_TOKEN` | Sonuç fotoğraflarının özel depolaması | Fotoğraf yüklenmez |

Tam liste ve açıklamalar: [`.env.example`](.env.example). Sırları hiçbir dosyaya yazıp commit etmeyin.

Kendi Firebase projenizi kullanacaksanız `lib/serverless/firebase-config.js` içindeki proje
kimliklerini (`authDomain`, `projectId`, `appId` …) kendi projenizinkilerle değiştirin.

## Veritabanı

Dört migration'ın tamamını tek komut uygular; tekrar çalıştırılabilir:

```bash
DATABASE_URL="postgres://..." npm run db:migrate
```

| Dosya (`db/migrations/`) | İçerik |
|---|---|
| `20261204_bulletin_fiction_documents.sql` | Kurgu Studio belgeleri |
| `20261207_core_tables.sql` | Yarış arşivi, model hafızası, kullanıcı hafızası, eğitim kayıtları |
| `20261211_program_snapshots.sql` | Yarış günü program anlık görüntüleri |
| `20261221_learning_state.sql` | Öğrenme hafızası (Supabase) |

Öğrenme hafızası ayrı bir Supabase projesindeyse `20261221_learning_state.sql` dosyasını o projenin
SQL Editor'ında bir kez çalıştırın. Ayrıntı: [`docs/SUPABASE-VERCEL.md`](docs/SUPABASE-VERCEL.md).

### Öğrenme hafızası kime açık?

`/api/learning-sync` kayıtları **hesaba bağlıdır** (v346.2): okuma, yazma ve silme Firebase
oturumu ister, her hesap yalnız kendi kaydına erişir. Oturum açmayan kullanıcının öğrenme hafızası
kendi cihazında çalışmaya devam eder. Anahtarsız `GET /api/learning-sync` yalnız bağlantı durumunu
döndürür.

## API yüzeyi

Vercel Hobby planı dağıtım başına en fazla 12 Serverless Function kabul eder; `api/` altında 10
fonksiyon vardır. Hafif salt-okunur yollar (`/api/race-history`, `/api/history`,
`/api/model-memory`, `/api/firebase-config`, `/api/workouts`, `/api/shadow-signals`)
`api/gateway.js` üzerinden `vercel.json` rewrite'larıyla servis edilir. Yeni bir yol eklerken
`api/` içine yeni dosya koymayın; `lib/serverless/` altına handler ekleyip gateway'e ve rewrite'a
bağlayın.

## TJK arşivi

`/api/model-refresh` her gün TJK'dan sonuçları çeker ve modeli tazeler; `DATABASE_URL` ve
`CRON_SECRET` ister. Arşiv 18 ayrı günden azsa senkron `TJK_BOOTSTRAP_DAYS` (varsayılan 14) günlük
pencereye genişler. Daha zengin CSV kayıtları mevcut koşuların üzerine yazılır.

Elle geri doldurma:

```bash
DATABASE_URL="postgres://..." npm run import:tjk
```

## Canlıya alma

1. Çalışma dalınızı push edin. Testler koşar, **yayın yapılmaz**.
2. Yayınlamak için commit'i `release/` ile başlayan bir dala push edin (ör. `release/v346.2`).
   `.github/workflows/auto-deploy.yml` tüm kapıları çalıştırır, commit'i `main`e birleştirir, Vercel
   production dağıtımını tetikler ve yayındaki `service-worker.js` dosyasını doğrular.
3. Aynı iş akışı **Actions → Auto deploy to main → Run workflow** ile elle de çalıştırılabilir.

Kendi kopyanızı yayınlıyorsanız Vercel'de depoyu içe aktarın, ortam değişkenlerini ekleyin ve
migration'ları çalıştırın. Deploy hook adresini GitHub'da `VERCEL_DEPLOY_HOOK` secret'ı olarak
tanımlayın; iş akışındaki `yaris-robotu.vercel.app` adresini kendi alan adınızla değiştirin.

İstemci dosyaları (`script.js`, `index.html`, `lib/*` vb.) değiştiğinde `service-worker.js`
`CACHE_NAME`, `index.html` `Sürüm v…` rozeti, `script.js` `APP_VERSION` ve `AGENTS.md` sürüm
satırını birlikte yükseltin; `lib/release-guards.test.js` eşleşmeyi zorunlu kılar.

## Kilitli çekirdek

Puanlama ve kupon çekirdeği SHA-256 ile kilitlidir. Kilitli dosyada onaysız değişiklik testleri,
derlemeyi ve yayını durdurur.

```bash
npm run core:verify
npm run lock:verify
npm run build
```

Onaylı değişikliğin nasıl kaydedildiği: [`KURULUM_VE_KURTARMA.md`](KURULUM_VE_KURTARMA.md) §7.

## Belgeler

- [`KURULUM_VE_KURTARMA.md`](KURULUM_VE_KURTARMA.md): kurulum ayrıntısı, yedeklerden geri dönüş, sorun giderme
- [`docs/SISTEM-SARTNAMESI.md`](docs/SISTEM-SARTNAMESI.md): puanlama ve kupon formülleri
- [`docs/SUPABASE-VERCEL.md`](docs/SUPABASE-VERCEL.md): bulut öğrenme hafızası
- [`LOCKED_MODULES.md`](LOCKED_MODULES.md), [`AI_RULES.md`](AI_RULES.md): kilitler ve çalışma kuralları
- [`AGENTS.md`](AGENTS.md): sürüm geçmişi ve ölçüm kayıtları

## Kurgu Studio

Kurgu Studio, Firebase girişi yapılandırılmamışsa yerel taslak modunda açılır. Taslak oluşturma, kopyalama ve indirme çalışır; buluta kaydetme için giriş gerekir.
