-- Admin console: account suspension. Additive and idempotent.
alter table public.users add column if not exists suspended_at timestamptz;
alter table public.users add column if not exists suspended_reason text not null default '';
