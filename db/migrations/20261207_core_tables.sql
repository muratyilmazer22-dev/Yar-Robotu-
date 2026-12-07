-- Core tables used by the API and the daily archive cron.
-- Safe to run more than once. Apply once to any PostgreSQL database that
-- DATABASE_URL points at before the first deploy.

create table if not exists public.race_history (
  race_date date not null,
  city text not null,
  race_no smallint not null,
  program jsonb not null default '[]',
  results jsonb not null default '[]',
  source_urls jsonb not null default '{}',
  imported_at timestamptz not null default now(),
  primary key (race_date, city, race_no)
);

create table if not exists public.robot_memory (
  memory_key text primary key,
  memory_value jsonb not null default '{}',
  updated_at timestamptz not null default now()
);

create table if not exists public.history_import_rate_limits (
  subject_hash text primary key,
  window_started_at timestamptz not null default now(),
  request_count integer not null default 1
);

create index if not exists history_import_rate_limits_window_started_at_idx
  on public.history_import_rate_limits (window_started_at);

create table if not exists public.race_history_audit (
  id bigint generated always as identity primary key,
  race_date date not null,
  city text not null,
  race_no smallint not null,
  event_type text not null,
  before_snapshot jsonb,
  after_snapshot jsonb,
  details jsonb not null default '{}',
  recorded_at timestamptz not null default now()
);

create table if not exists public.shadow_race_signals (
  signal_id text primary key,
  owner_id text not null,
  race_date date not null,
  city text not null,
  race_no smallint not null,
  source_published_at timestamptz,
  published_before_race boolean not null default false,
  signals jsonb not null default '{}',
  source_note text not null default '',
  created_at timestamptz not null default now()
);

create table if not exists public.user_race_memory (
  owner_id text primary key,
  memory jsonb not null default '{}',
  updated_at timestamptz not null default now()
);

create table if not exists public.user_unknown_ancestors (
  owner_id text not null,
  normalized_name text not null,
  display_name text not null,
  roles jsonb not null default '[]',
  created_at timestamptz not null default now(),
  primary key (owner_id, normalized_name)
);

create table if not exists public.model_training_runs (
  id bigint generated always as identity primary key,
  model_version text not null,
  trained_at timestamptz not null default now(),
  training_from date,
  training_to date,
  validation_from date,
  validation_to date,
  holdout_from date,
  holdout_to date,
  sample_counts jsonb not null default '{}',
  metrics jsonb not null default '{}',
  weights jsonb not null default '{}',
  accepted boolean not null default false
);
