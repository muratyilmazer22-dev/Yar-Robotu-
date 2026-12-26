# Supabase + Vercel öğrenme hafızası

Bu proje Next.js değil; vanilla istemci + Vercel Serverless kullanır. Bu yüzden
`@supabase/ssr`, `middleware.ts` ve `page.tsx` eklenmez. Supabase bağlantısı
`/api/learning-sync` üzerinden REST ile kurulur; istemci tarayıcısına servis anahtarı
gönderilmez.

## 1) Supabase tablosu

Supabase → SQL Editor içinde şu dosyayı bir kez çalıştırın:

```text
db/migrations/20261221_learning_state.sql
```

Bu dosya `public.learning_state` tablosunu oluşturur ve RLS'i açar. Public policy yoktur;
bu yüzden publishable/anon anahtar tek başına yazamaz.

## 2) Vercel ortam değişkenleri

Vercel → Project → Settings → Environment Variables (Production + Preview):

```text
SUPABASE_URL=https://<proje>.supabase.co
SUPABASE_SERVICE_ROLE_KEY=<service_role veya sb_secret_...>
```

Alternatif adlar da okunur:

```text
NEXT_PUBLIC_SUPABASE_URL=https://<proje>.supabase.co
SUPABASE_SECRET_KEY=<sb_secret_...>
```

`NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` yalnızca tabloya özel bir RLS politikası
eklenmişse çalışır; normalde önerilmez.

Supabase PostgreSQL bağlantı adresi verirseniz tablo ilk kullanımda otomatik oluşur:

```text
SUPABASE_POSTGRES_URL=postgres://...
# veya
SUPABASE_DB_URL=postgres://...
```

Hem Supabase hem Neon tanımlıysa öğrenme katmanı Supabase'i kullanır. Eski davranış için:

```text
LEARNING_STORE=postgres
```

## 3) Kimlik (v346.2)

Kayıtları okumak, yazmak ve silmek Firebase oturumu ister; bunun için Vercel'de `apiKey` (Firebase
Web API anahtarı) da tanımlı olmalıdır. Her hesap yalnız kendi satırına (`u:<hesap>:<anahtar>`)
erişir. Oturumsuz istek yalnız durum ucunu görebilir. `LEARNING_SYNC_TOKEN` isteğe bağlı bir
**yönetici** anahtarıdır; uygulamanın çalışması için gerekmez.

## 4) Doğrulama

Dağıtımdan sonra:

```bash
curl -s https://yaris-robotu.vercel.app/api/learning-sync | jq
```

Beklenen (tablo ve anahtar hazırsa):

```json
{ "cloud": true, "configured": true, "ready": true, "provider": "supabase" }
```

Tablo yoksa `cloud:false` + `cloud_table_missing`, anahtar yetkisizse
`cloud:false` + `cloud_auth_failed` döner. Bu durumda uygulama yerel IndexedDB/JSON
yedeğine düşer; veri kaybı olmaz.

## 5) Notlar

- `service_role` / `sb_secret_` anahtarı asla istemci koduna veya `NEXT_PUBLIC_` değişkenine
  konmaz; yalnızca Vercel sunucu ortamında tutulur.
- `/api/learning-sync` yalnızca öğrenme kayıtlarını saklar; puanlama, kupon, KURAL A/B ve
  arşiv veri şemasına dokunmaz.
- Vercel Hobby fonksiyon sınırı 12'dir; bu proje 10 fonksiyon kullanır.
