-- Records one-off content updates (src/content.js) so each is applied exactly once.
create table if not exists public.app_seed_versions (
  name text primary key,
  applied_at timestamptz not null default now()
);
alter table public.app_seed_versions enable row level security;
