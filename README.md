# Yar-Robotu-

Bülten tabanlı at yarışı analizi, olasılık kalibrasyonu ve kupon optimizasyonu.

## CODE FREEZE PROTOKOLÜ (v345.0)

**En az 20 farklı yarış günü boyunca puanlama ağırlıklarına ve kupon kurallarına tekil yarış sonucuna göre yeni istisna eklenmesi yasaktır.**

- Tek bir yarış gününün sonucuna bakarak ağırlık, eşik veya kupon kuralı değiştirilmez.
- Her aday değişiklik `npm run verify:multi` ile çoklu fikstür + arşiv gün/hipodrom kapısından geçirilir. Bir günü iyileştirip başka bir günü kötüleştiren değişiklik **OVERFIT** sayılır ve yayına alınmaz (`exit 1`).
- Zorunlu hata onarımı yalnız ölçülmüş kanıt ve `CORE_LOCK.json` onayı ile yapılır.
- Kasa koruma: 6 ayakta 3+ kaos/riskli ayak ve net banko adayı yoksa kupon ekranında ve Astra raporunda **"⛔ BUGÜN PAS GEÇ (YÜKSEK KAOS — KASA KORUMA MODU)"** uyarısı gösterilir; kupon üretimi engellenmez, yalnız oynamama tavsiyesi verilir.
- Arayüz sürüm rozeti **`v345.0 (FROZEN)`** olarak sabitlenmiştir.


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
- `SUPABASE_URL` veya `NEXT_PUBLIC_SUPABASE_URL` + `SUPABASE_SERVICE_ROLE_KEY` / `SUPABASE_SECRET_KEY` — `/api/learning-sync` üzerinden kalıcı öğrenme hafızası
- `CRON_SECRET` — `/api/model-refresh` cron çağrılarını doğrulamak için

## Veritabanı

Migration'ları bir kez, sırayla çalıştırın:

```text
db/migrations/20261207_core_tables.sql
db/migrations/20261204_bulletin_fiction_documents.sql
```

`20261207_core_tables.sql` yarış arşivi, model hafızası, kullanıcı hafızası ve eğitim kayıtlarını; `20261204_bulletin_fiction_documents.sql` Kurgu Studio belgelerini oluşturur. `20261221_learning_state.sql` Supabase/PostgreSQL üzerindeki kalıcı öğrenme hafızası tablosunu oluşturur. Üçü de tekrar çalıştırılabilir.

### Supabase öğrenme hafızası

Ayrıntılı Vercel kurulumu: [`docs/SUPABASE-VERCEL.md`](docs/SUPABASE-VERCEL.md).

`/api/learning-sync` Supabase REST ile `public.learning_state` tablosuna yazar/okur. Vercel'de en az şu değişkenleri tanımlayın:

```text
SUPABASE_URL=https://<proje>.supabase.co
SUPABASE_SERVICE_ROLE_KEY=<service_role veya sb_secret_...>
```

`NEXT_PUBLIC_SUPABASE_URL` ve `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` adları da okunur; ancak publishable anahtar RLS'i bypass etmez. Tabloyu Supabase SQL Editor'da `db/migrations/20261221_learning_state.sql` ile oluşturun. Alternatif olarak `SUPABASE_POSTGRES_URL` / `SUPABASE_DB_URL` verirseniz `/api/learning-sync` tabloyu ilk kullanımda otomatik oluşturur. Hem Supabase hem Neon tanımlıysa öğrenme katmanı Supabase'i kullanır; `LEARNING_STORE=postgres` ile PostgreSQL'e dönebilirsiniz. Tablo yoksa veya anahtar yetkisizse Öğrenme Merkezi bulut yerine yerel IndexedDB/JSON yedeğine düşer ve nedeni yazar; veri kaybı olmaz.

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