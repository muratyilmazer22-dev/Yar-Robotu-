-- TJK publishes the daily program CSV (form, KGS, s20, best time, extra kilos) only on race day.
-- The archive import runs after the races, so the program must be captured earlier and read back
-- here. One row per meeting; the import upserts on every capture and reads it on the result run.
create table if not exists public.tjk_program_snapshots (
  snapshot_key text primary key,
  race_date date not null,
  city text not null,
  csv_url text not null default '',
  raw_csv text not null default '',
  fetched_at timestamptz not null default now()
);

create index if not exists tjk_program_snapshots_date_idx
  on public.tjk_program_snapshots (race_date, city);
