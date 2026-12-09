# Yar-Robotu-

Bülten tabanlı at yarışı analizi, olasılık kalibrasyonu ve kupon optimizasyonu.

## Gereksinimler

- Node.js 22+
- Vercel hesabı
- PostgreSQL (Neon veya Supabase) ve Firebase projesi

## Yerel çalıştırma

```bash
npm install
npm test
npm start
```

`npm start`, `.env.development.local` dosyasını yükleyip `vercel dev` ile 8080 portunda çalışır.

## Ortam değişkenleri

`.env.example` dosyasını `.env.local` olarak kopyalayıp doldurun:

- `apiKey` — Firebase Web API anahtarı
- `DATABASE_URL` — PostgreSQL bağlantı adresi
- `SUPABASE_POSTGRES_URL` / `SUPABASE_POSTGRES_URL_NON_POOLING` — alternatif Supabase bağlantı adları
- `CRON_SECRET` — `/api/model-refresh` cron çağrılarını doğrulamak için

## Veritabanı

Migration'ları bir kez, sırayla çalıştırın:

```text
db/migrations/20261207_core_tables.sql
db/migrations/20261204_bulletin_fiction_documents.sql
```

`20261207_core_tables.sql` yarış arşivi, model hafızası, kullanıcı hafızası ve eğitim kayıtlarını; `20261204_bulletin_fiction_documents.sql` Kurgu Studio belgelerini oluşturur. İkisi de tekrar çalıştırılabilir.

## API yüzeyi

Vercel Hobby planı dağıtım başına en fazla 12 Serverless Function kabul eder. `api/` altında 8 fonksiyon vardır. Hafif salt-okunur yollar (`/api/race-history`, `/api/history`, `/api/model-memory`, `/api/firebase-config`, `/api/workouts`, `/api/shadow-signals`) `api/gateway.js` üzerinden `vercel.json` rewrite'larıyla servis edilir. Yeni bir yol eklerken `api/` içine yeni dosya koymayın; `lib/serverless/` altına handler ekleyip gateway'e ve rewrite'a bağlayın.

## TJK arşivi

`/api/model-refresh` her gün TJK’dan sonuçları çeker ve modeli tazeler. Arşiv 18 ayrı günden azsa senkron otomatik olarak `TJK_BOOTSTRAP_DAYS` (varsayılan 14) günlük pencereye genişler. Daha zengin CSV kayıtları mevcut koşuların üzerine yazılır; böylece eski kayıtlardaki antrenör, derece, AGF ve takı eksikleri tamamlanır.

Manuel geri doldurma:

```bash
DATABASE_URL=... npm run import:tjk
```

## Canlıya alma

1. `npm test` ile tüm testleri çalıştırın.
2. Değişiklikleri `main` dışındaki bir branch'e push edin. `.github/workflows/auto-deploy.yml` testleri çalıştırır, commit'i `main`e merge eder ve Vercel production dağıtımını tetikler; ardından yayındaki `service-worker.js` sürümünü doğrular.
3. Vercel'de projeyi içe aktarın ve yukarıdaki ortam değişkenlerini ekleyin.
4. Migration'ları çalıştırın.

İstemci dosyaları (`script.js`, `index.html`, `lib/*` vb.) değiştiğinde `service-worker.js` içindeki `CACHE_NAME` ile `index.html` içindeki `Sürüm v…` rozetini birlikte yükseltin; `lib/release-guards.test.js` ikisinin eşleşmesini ve `AGENTS.md`deki sürüm satırını doğrular.

## Kurgu Studio

Kurgu Studio, Firebase girişi yapılandırılmamışsa yerel taslak modunda açılır. Taslak oluşturma, kopyalama ve indirme çalışır; buluta kaydetme için giriş gerekir.