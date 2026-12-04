-- Kurgu Studio cloud drafts.
-- Safe to run more than once. Run this once in the Supabase SQL editor
-- (or any PostgreSQL database used by DATABASE_URL) before deploying.

create table if not exists public.bulletin_fiction_documents (
  id uuid primary key default gen_random_uuid(),
  owner_id text not null,
  title text not null,
  source_text text not null default '',
  outline_text text not null default '',
  draft_text text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists bulletin_fiction_documents_owner_updated_idx
  on public.bulletin_fiction_documents (owner_id, updated_at);
