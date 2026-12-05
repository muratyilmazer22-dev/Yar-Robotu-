# Yar-Robotu-

Bülten tabanlı at yarışı analizi, olasılık kalibrasyonu ve kupon optimizasyonu.

## Gereksinimler

- Node.js 22+
- Vercel hesabı
- PostgreSQL (Supabase) ve Firebase projesi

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

Kurgu Studio bulut kayıtları için migration'ı bir kez çalıştırın:

```text
db/migrations/20261204_bulletin_fiction_documents.sql
```

## TJK arşivi

`/api/model-refresh` her gün TJK’dan sonuçları çeker ve modeli tazeler. Arşiv 18 ayrı günden azsa senkron otomatik olarak `TJK_BOOTSTRAP_DAYS` (varsayılan 14) günlük pencereye genişler. Daha zengin CSV kayıtları mevcut koşuların üzerine yazılır; böylece eski kayıtlardaki antrenör, derece, AGF ve takı eksikleri tamamlanır.

Manuel geri doldurma:

```bash
DATABASE_URL=... npm run import:tjk
```

## Canlıya alma

1. Değişiklikleri branch'e push edin.
2. Vercel'de projeyi içe aktarın ve yukarıdaki ortam değişkenlerini ekleyin.
3. Migration'ı çalıştırın.
4. Deploy edin.

Service worker önbelleği sürümü `service-worker.js` içinde yükseltilir; yeni dosyalar eklendiğinde sürümü artırın.

## Kurgu Studio

Kurgu Studio, Firebase girişi yapılandırılmamışsa yerel taslak modunda açılır. Taslak oluşturma, kopyalama ve indirme çalışır; buluta kaydetme için giriş gerekir.