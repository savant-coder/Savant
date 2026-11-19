-- Add verification state without locking out existing users. New registration inserts email_verified=false.
alter table public.users add column if not exists email_verified boolean not null default true;
alter table public.users add column if not exists email_otp_hash text;
alter table public.users add column if not exists email_otp_expires_at timestamptz;
alter table public.users add column if not exists email_otp_attempts integer not null default 0;
alter table public.users add column if not exists email_otp_last_sent_at timestamptz;

alter table public.users drop constraint if exists users_email_otp_attempts_check;
alter table public.users add constraint users_email_otp_attempts_check check (email_otp_attempts between 0 and 5);

-- Store only an HMAC of a client IP for a shared hourly request limit.
create table if not exists public.email_otp_rate_limits (
  ip_hash text primary key,
  window_started_at timestamptz not null,
  request_count integer not null check (request_count >= 0)
);
alter table public.email_otp_rate_limits enable row level security;
