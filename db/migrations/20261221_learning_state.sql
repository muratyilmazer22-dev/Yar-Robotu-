-- Uygulamanın tek bulut tablosu (Supabase): yarış arşivi, kişisel hafıza, öğrenme kaydı, raporlar.
-- Supabase SQL Editor'da bir kez çalıştırın; tekrar çalıştırılabilir.
-- Sunucu tarafı SUPABASE_SERVICE_ROLE_KEY / SUPABASE_SECRET_KEY kullanır ve RLS'i bypass eder.
-- Publishable anahtar kullanacaksanız ayrı, bilinçli bir RLS politikası yazmadan bu tabloya yazamazsınız.

create table if not exists public.learning_state (
  owner_key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now()
);

alter table public.learning_state enable row level security;

-- Bilinçli olarak public policy yok: anon/publishable anahtar okuyamaz/yazamaz.
-- Sunucudaki gizli anahtar (sb_secret_ / service_role) RLS'i atlar.
