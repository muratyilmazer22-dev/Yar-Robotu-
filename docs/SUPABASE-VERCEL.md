# Supabase + Vercel kurulumu

Bu proje Next.js değil; vanilla istemci + Vercel Serverless kullanır. Bu yüzden
`@supabase/ssr`, `middleware.ts` ve `page.tsx` eklenmez. Bütün sunucu uçları Supabase'e tek
kapıdan (`lib/cloud-store.js`, REST) bağlanır; tarayıcıya gizli anahtar gönderilmez.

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
SUPABASE_SECRET_KEY=<sb_secret_...>
```

Alternatif adlar da okunur:

```text
NEXT_PUBLIC_SUPABASE_URL=https://<proje>.supabase.co
SUPABASE_SERVICE_ROLE_KEY=<service_role>
```

`NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` yalnızca tabloya özel bir RLS politikası
eklenmişse çalışır; normalde önerilmez.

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
{ "cloud": true, "configured": true, "ready": true, "provider": "supabase", "keyKind": "secret" }
```

Tablo yoksa `cloud:false` + `cloud_table_missing`, anahtar yetkisizse
`cloud:false` + `cloud_auth_failed` döner. Bu durumda uygulama yerel IndexedDB/JSON
yedeğine düşer; veri kaybı olmaz.

## 5) Notlar

- `service_role` / `sb_secret_` anahtarı asla istemci koduna veya `NEXT_PUBLIC_` değişkenine
  konmaz; yalnızca Vercel sunucu ortamında tutulur.
- Tablo anahtar → JSON kaydıdır: `archive:<gün>:<hipodrom>` resmî arşiv, `u:<hesap>:…` kişisel
  kayıtlar, `shared:…` günlük raporlar. Puanlama ve kupon kuralları veritabanına bağlı değildir;
  Supabase kapalıyken depodaki arşiv dosyası okunur.
- Vercel Hobby fonksiyon sınırı 12'dir; bu proje 9 fonksiyon kullanır.
