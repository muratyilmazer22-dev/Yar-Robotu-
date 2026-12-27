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
- Kasa koruma: 6 ayakta 4+ dağınık ayak (ilk-2 AGF payı %55'in altında) ve net banko adayı yoksa kupon ekranında ve Astra raporunda **"⛔ BUGÜN PAS GEÇ (YÜKSEK KAOS — KASA KORUMA MODU)"** uyarısı gösterilir; kupon üretimi engellenmez, yalnız oynamama tavsiyesi verilir.
- Arayüz sürüm rozeti `(FROZEN)` sonekini taşır.

## Hızlı kurulum

Tek gereksinim **Node.js 22.9 veya üzeri** (<https://nodejs.org>). Hesap, veritabanı, API anahtarı
veya Vercel CLI gerekmez. Windows, macOS ve Linux'ta aynı komutlar çalışır.

**1. İndirin.** Git ile:

```bash
git clone https://github.com/muratyilmazer22-dev/Yar-Robotu-.git
cd Yar-Robotu-
```

Git yoksa GitHub sayfasında **Code → Download ZIP** seçin, arşivi açın ve terminalde o klasöre girin.

**2. Kurun ve çalıştırın:**

```bash
npm install && npm run dev
```

Tarayıcıda <http://localhost:8080> adresini açın; durdurmak için `Ctrl+C`. Başka port:
`PORT=3001 npm run dev` (PowerShell: `$env:PORT=3001; npm run dev`).

**3. Doğrulayın (isteğe bağlı):**

```bash
npm run build
npm test
npm run smoke
```

`build` sözdizimi, dosya bütünlüğü ve çekirdek kilitlerini denetler (derlenecek paket yoktur),
`test` bütün testleri, `smoke` örnek bir kartta baştan sona analizi çalıştırır.

### Çevrimdışı (yerel) ve bulut modu

| | Yerel mod (varsayılan) | Bulut modu |
|---|---|---|
| Gereken | Hiçbir şey | `.env.development.local` içindeki anahtarlar |
| Hafıza | Bu tarayıcıda (IndexedDB) + JSON yedeği | Ayrıca Supabase'te hesabınıza eşitlenir (giriş: Firebase) |
| Arşiv | Depodaki `data/archive-domestic.json.gz` | Aynı dosya + Supabase'e her gün eklenen koşular |

İnternet yoksa da bülten okuma, puanlama, kupon ve yerel hafıza çalışır; yalnız canlı idman
verisi, yazı tipleri ve hesap girişi devre dışı kalır.

## Okuma kutusu

**Bülten** sekmesindeki tek kutuya TJK CSV programı, koşu bilgisi, idman, detaylı at
karşılaştırma ve sonuç tabloları tek tek ya da hepsi birden yapıştırılır. Yapıştırmalar
**Bülteni temizle**'ye basılana kadar birikir; aynı veri ikinci kez eklenmez, güncel koşu
kopyası eskisinin yerine geçer. Kutunun altındaki rozetler yüklü veriyi ve eksik/kesik satırları
gösterir. Sonuç tabloları kayıtlı tahminlerle karşılaştırılıp öğrenmeye işlenir.

### Yarış günü sürerken

Kutuya program ve biten koşuların sonuçları birlikte yapıştırılabilir. Biten koşular sonuç olarak
kaydedilir; bir ayağı koşulmuş altılı **"Süresi Geçti / Tamamlandı"** olur ve bütçenin tamamı henüz
başlamamış altılıya gider. Yalnız sonuç yapıştırılırsa **Sonuç** sekmesi açılır.

## Kupon kuralları

- Yalnız **1. ve 2. Altılı Ganyan** kurulur. Birim fiyat yerli kartta 1,25 TL, yabancı kartta 1,00 TL.
- **KURAL A:** bütçe artınca kupona yeni at eklenir, önceki bütçede seçilen hiçbir at çıkmaz. Bu, bütün
  kurgu modlarında geçerlidir. İç içe kuponlar bütçeyi kuruşu kuruşuna dolduramaz; "Bütçeyi tam
  doldur" seçeneği arşivde bütçenin ortalama %90'ını kullanır.
- Güvenli tabanın altındaki bütçede kupon yine kurulur ve "Ekonomik kurgu · yüksek risk" yazar.
- İki altılının ortak ayaklarında aynı atlar kullanılır.
- Koşu türü sırası: G1 > G2 > G3 > A2/A3 > KV-9…KV-6 > Şartlı 5…2 > Handikap 22…13 > Maiden >
  Satış 4…1. Sınıf değiştiren atlar yorumda yazılır; geçiş ayrıca puan getirmez.

## Ortam değişkenleri

Hepsi isteğe bağlıdır; tanımlı olmayan servis kapanır, uygulama yerel yoldan devam eder.

```bash
cp .env.example .env.development.local
```

Windows komut isteminde `cp` yerine `copy` yazın.

`npm run dev`, `npm test` ve `npm run import:tjk` bu dosyayı kendiliğinden okur. Canlı ortamda aynı
değişkenleri **Vercel → Project → Settings → Environment Variables** altına ekleyin.

| Değişken | Ne açar | Yoksa |
|---|---|---|
| `apiKey` | Firebase girişi, kişisel hafıza ve bulut öğrenme kaydı | Kayıtlar yalnız bu cihazda kalır |
| `SUPABASE_URL` + `SUPABASE_SECRET_KEY` | Günlük büyüyen yarış arşivi, kişisel hafıza, öğrenme kaydı, model raporu | Depodaki arşiv dosyası, yerel IndexedDB ve JSON yedeği |
| `CRON_SECRET` | Günlük arşiv/model yenilemesi | Cron çağrıları 401 alır |
| `OPENAI_API_KEY` | Canlı "Şef" raporu | Rapor yerel uzman kopyasından üretilir |
| `GEMINI_API_KEY` veya `AI_GATEWAY_API_KEY` | Fotoğraftan sonuç okuma (OCR) | Fotoğraf yalnız saklanır |
| `BLOB_READ_WRITE_TOKEN` | Sonuç fotoğraflarının özel depolaması | Fotoğraf yüklenmez |

Tam liste ve açıklamalar: [`.env.example`](.env.example). Sırları hiçbir dosyaya yazıp commit etmeyin.

Kendi Firebase projenizi kullanacaksanız `lib/serverless/firebase-config.js` içindeki proje
kimliklerini (`authDomain`, `projectId`, `appId` …) kendi projenizinkilerle değiştirin.

## Veritabanı

Tek bulut deposu Supabase, tek tablo `learning_state`. `db/migrations/20261221_learning_state.sql`
dosyasını Supabase SQL Editor'da bir kez çalıştırın. Ayrıntı:
[`docs/SUPABASE-VERCEL.md`](docs/SUPABASE-VERCEL.md).

| Anahtar | İçerik |
|---|---|
| `archive:<gün>:<hipodrom>` | O toplantının resmî sonuç ve program kaydı |
| `u:<hesap>:<ad>` | Kişisel analiz hafızası, öğrenme kaydı, pedigri kuyruğu |
| `shared:<ad>` | Günlük model ve geri test raporu |

### Öğrenerek kaydırma

Ham bültenler sınırlı bir pencerede tutulur (yerli ve yabancı için ayrı 10 bülten). Yeni sonuç
gelince önce kalıcı özete işlenir (at, jokey, pist, robot karnesi); pencereden çıkacak en eski bülten
henüz işlenmemişse silinmeden önce o da işlenir. Öğrenilen hiçbir sonuç kaydırmayla kaybolmaz.

### Öğrenme hafızası kime açık?

`/api/learning-sync` kayıtları **hesaba bağlıdır** (v346.2): okuma, yazma ve silme Firebase
oturumu ister, her hesap yalnız kendi kaydına erişir. Oturum açmayan kullanıcının öğrenme hafızası
kendi cihazında çalışmaya devam eder. Anahtarsız `GET /api/learning-sync` yalnız bağlantı durumunu
döndürür.

## API yüzeyi

Vercel Hobby planı dağıtım başına en fazla 12 Serverless Function kabul eder; `api/` altında 9
fonksiyon vardır. Hafif salt-okunur yollar (`/api/race-history`, `/api/history`,
`/api/model-memory`, `/api/firebase-config`, `/api/workouts`)
`api/gateway.js` üzerinden `vercel.json` rewrite'larıyla servis edilir. Yeni bir yol eklerken
`api/` içine yeni dosya koymayın; `lib/serverless/` altına handler ekleyip gateway'e ve rewrite'a
bağlayın.

## TJK arşivi

`/api/cron-prepare` her gün TJK'nın resmî günlük CSV dosyalarından (sonuç + program) son üç günü
okur ve Supabase'e yazar; görev birkaç gün çalışmadıysa arşivin kaldığı günden devam eder.
`/api/cron-refresh` model raporunu yeniler; aday ağırlıklar kör test kapısından geçmeden canlıya
girmez. İkisi de `CRON_SECRET` ister. At numarası programla doğrulanamayan koşu yazılmaz.

Elle doldurma ve depodaki dosyayı Supabase'ten yenileme:

```bash
npm run import:tjk -- --from=2026-12-01 --to=2026-12-07
```

```bash
npm run archive:export
```

## Canlıya alma

1. Çalışma dalınızı push edin. Testler koşar, **yayın yapılmaz**.
2. Yayınlamak için commit'i `release/` ile başlayan bir dala push edin (ör. `release/v347.0`).
   `.github/workflows/auto-deploy.yml` tüm kapıları çalıştırır, commit'i `main`e birleştirir, Vercel
   production dağıtımını tetikler ve yayındaki `service-worker.js` dosyasını doğrular.
3. Aynı iş akışı **Actions → Auto deploy to main → Run workflow** ile elle de çalıştırılabilir.

Kendi kopyanızı yayınlıyorsanız Vercel'de depoyu içe aktarın, ortam değişkenlerini ekleyin ve
`learning_state` tablosunu oluşturun. Deploy hook adresini GitHub'da `VERCEL_DEPLOY_HOOK` secret'ı olarak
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
- [`AGENTS.md`](AGENTS.md): son sürüm ve geçerli kurallar
- [`docs/SURUM-GECMISI.md`](docs/SURUM-GECMISI.md): sürüm geçmişi ve ölçüm kayıtları

## Kurgu Studio

Kurgu Studio, Firebase girişi yapılandırılmamışsa yerel taslak modunda açılır. Taslak oluşturma, kopyalama ve indirme çalışır; buluta kaydetme için giriş gerekir.
