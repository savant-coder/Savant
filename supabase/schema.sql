create extension if not exists pgcrypto;

create table if not exists public.users (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 2 and 120),
  email text not null unique,
  password_hash text not null,
  role text not null default 'student' check (role in ('student','admin')),
  college text not null default '',
  course text not null default '',
  city text not null default '',
  bio text not null default '',
  skills text not null default '',
  email_verified boolean not null default true,
  email_otp_hash text,
  email_otp_expires_at timestamptz,
  email_otp_attempts integer not null default 0 check (email_otp_attempts between 0 and 5),
  email_otp_last_sent_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.gigs (
  id uuid primary key default gen_random_uuid(), owner_id uuid not null references public.users(id) on delete cascade,
  title text not null, category text not null, budget numeric(12,2) not null check (budget > 0), location text not null,
  description text not null, status text not null default 'Open' check (status in ('Open','Completed','Archived')),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table if not exists public.products (
  id uuid primary key default gen_random_uuid(), owner_id uuid not null references public.users(id) on delete cascade,
  title text not null, category text not null, price numeric(12,2) not null check (price > 0), city text not null,
  condition text not null, description text not null, status text not null default 'Available' check (status in ('Available','Sold','Archived')),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table if not exists public.tutors (
  id uuid primary key default gen_random_uuid(), owner_id uuid not null references public.users(id) on delete cascade,
  name text not null, subject text not null, level text not null, rate numeric(12,2) not null check (rate > 0),
  mode text not null, availability text not null, rating numeric(3,2) check (rating is null or rating between 0 and 5),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table if not exists public.opportunities (
  id uuid primary key default gen_random_uuid(), owner_id uuid not null references public.users(id) on delete cascade,
  title text not null, organization text not null, type text not null, location text not null, stipend numeric(12,2) not null check (stipend > 0),
  deadline date not null, description text not null, status text not null default 'Pending' check (status in ('Pending','Approved','Rejected','Closed')),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table if not exists public.competitions (
  id uuid primary key default gen_random_uuid(), owner_id uuid not null references public.users(id) on delete cascade,
  title text not null, organizer text not null, category text not null, prize numeric(12,2) not null check (prize > 0),
  deadline date not null, mode text not null, description text not null, status text not null default 'Pending' check (status in ('Pending','Approved','Rejected','Closed')),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table if not exists public.posts (
  id uuid primary key default gen_random_uuid(), owner_id uuid not null references public.users(id) on delete cascade,
  title text not null, community text not null, body text not null, votes integer not null default 0, comments integer not null default 0,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table if not exists public.startups (
  id uuid primary key default gen_random_uuid(), owner_id uuid not null references public.users(id) on delete cascade,
  name text not null, founder text not null, category text not null, stage text not null, description text not null,
  looking_for text not null, members integer not null default 1, created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table if not exists public.transactions (
  id uuid primary key default gen_random_uuid(), owner_id uuid not null references public.users(id) on delete cascade,
  type text not null check (type in ('income','expense')), category text not null, amount numeric(12,2) not null check (amount > 0),
  note text not null default '', date date not null, created_at timestamptz not null default now()
);
create table if not exists public.proposals (
  id uuid primary key default gen_random_uuid(), user_id uuid not null references public.users(id) on delete cascade,
  target_id uuid not null, message text not null, detail text not null, status text not null default 'Pending', created_at timestamptz not null default now()
);
create table if not exists public.enquiries (
  id uuid primary key default gen_random_uuid(), user_id uuid not null references public.users(id) on delete cascade,
  target_id uuid not null, message text not null, detail text not null, status text not null default 'Pending', created_at timestamptz not null default now()
);
create table if not exists public.tutoring_requests (
  id uuid primary key default gen_random_uuid(), user_id uuid not null references public.users(id) on delete cascade,
  target_id uuid not null, message text not null, detail text not null, status text not null default 'Pending', created_at timestamptz not null default now()
);
create table if not exists public.profile_versions (
  id uuid primary key default gen_random_uuid(), user_id uuid not null references public.users(id) on delete cascade,
  title text not null, content text not null, created_at timestamptz not null default now()
);

create table if not exists public.email_otp_rate_limits (
  ip_hash text primary key,
  window_started_at timestamptz not null,
  request_count integer not null check (request_count >= 0)
);

create table if not exists public.session (
  sid varchar not null primary key,
  sess json not null,
  expire timestamp(6) not null
);
create index if not exists IDX_session_expire on public.session (expire);

create index if not exists gigs_created_idx on public.gigs(created_at desc);
create index if not exists products_created_idx on public.products(created_at desc);
create index if not exists opportunities_deadline_idx on public.opportunities(deadline);
create index if not exists competitions_deadline_idx on public.competitions(deadline);
create index if not exists posts_created_idx on public.posts(created_at desc);
create index if not exists startups_created_idx on public.startups(created_at desc);
create index if not exists transactions_owner_idx on public.transactions(owner_id, date desc);

alter table public.users enable row level security;
alter table public.gigs enable row level security;
alter table public.products enable row level security;
alter table public.tutors enable row level security;
alter table public.opportunities enable row level security;
alter table public.competitions enable row level security;
alter table public.posts enable row level security;
alter table public.startups enable row level security;
alter table public.transactions enable row level security;
alter table public.proposals enable row level security;
alter table public.enquiries enable row level security;
alter table public.tutoring_requests enable row level security;
alter table public.profile_versions enable row level security;
alter table public.email_otp_rate_limits enable row level security;

-- The application server connects through DATABASE_URL and enforces ownership checks
-- before every write. Keep the database role private; never expose DATABASE_URL.
