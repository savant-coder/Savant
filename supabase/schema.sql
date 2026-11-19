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
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.users add column if not exists google_sub text;
create unique index if not exists users_google_sub_unique on public.users(google_sub) where google_sub is not null;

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


-- ---------------------------------------------------------------------------
-- v2 additions. Every statement is idempotent, so this file can be re-run
-- safely on an existing database (the server also runs it at start-up).
-- ---------------------------------------------------------------------------

-- Account security columns.
alter table public.users add column if not exists email_verified_at timestamptz;
alter table public.users add column if not exists failed_login_count integer not null default 0;
alter table public.users add column if not exists locked_until timestamptz;
alter table public.users add column if not exists last_login_at timestamptz;
alter table public.users add column if not exists monthly_budget numeric(12,2) not null default 0;

-- One-time email codes for registration and password reset.
-- Only a SHA-256 hash of the code is stored; payload holds the pending sign-up.
create table if not exists public.email_codes (
  id uuid primary key default gen_random_uuid(),
  email text not null,
  purpose text not null check (purpose in ('register','reset')),
  code_hash text not null,
  payload jsonb not null default '{}'::jsonb,
  attempts integer not null default 0,
  expires_at timestamptz not null,
  last_sent_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  unique (email, purpose)
);

-- Login history shown on the Security page.
create table if not exists public.login_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,
  success boolean not null,
  ip text not null default '',
  user_agent text not null default '',
  created_at timestamptz not null default now()
);
create index if not exists login_events_user_idx on public.login_events(user_id, created_at desc);

-- Real upvotes and comments for The Commons.
create table if not exists public.post_votes (
  post_id uuid not null references public.posts(id) on delete cascade,
  user_id uuid not null references public.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (post_id, user_id)
);
create table if not exists public.post_comments (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.posts(id) on delete cascade,
  user_id uuid not null references public.users(id) on delete cascade,
  body text not null check (char_length(body) between 1 and 1000),
  created_at timestamptz not null default now()
);
create index if not exists post_comments_post_idx on public.post_comments(post_id, created_at);

-- Saved items ("bookmarks") across every module.
create table if not exists public.bookmarks (
  user_id uuid not null references public.users(id) on delete cascade,
  kind text not null,
  target_id uuid not null,
  created_at timestamptz not null default now(),
  primary key (user_id, kind, target_id)
);

-- Requests now record which module they target and when the owner responded.
alter table public.proposals add column if not exists target_kind text;
alter table public.enquiries add column if not exists target_kind text;
alter table public.tutoring_requests add column if not exists target_kind text;
alter table public.proposals add column if not exists responded_at timestamptz;
alter table public.enquiries add column if not exists responded_at timestamptz;
alter table public.tutoring_requests add column if not exists responded_at timestamptz;

alter table public.email_codes enable row level security;
alter table public.login_events enable row level security;
alter table public.post_votes enable row level security;
alter table public.post_comments enable row level security;
alter table public.bookmarks enable row level security;

-- ---------------------------------------------------------------------------
-- v3: photos. Images are stored in Postgres (already compressed to WebP/JPEG
-- in the browser, max ~1.5 MB) so the app needs no separate file storage.
-- ---------------------------------------------------------------------------
create table if not exists public.media (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.users(id) on delete cascade,
  mime text not null check (mime in ('image/webp','image/jpeg','image/png')),
  bytes bytea not null,
  size integer not null check (size > 0 and size <= 1600000),
  width integer, height integer,
  target_kind text,
  target_id uuid,
  position integer not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists media_target_idx on public.media(target_kind, target_id, position);
create index if not exists media_owner_idx on public.media(owner_id, created_at desc);
alter table public.users add column if not exists avatar_id uuid;
alter table public.media enable row level security;

-- The application server connects through DATABASE_URL and enforces ownership checks
-- before every write. Keep the database role private; never expose DATABASE_URL.
