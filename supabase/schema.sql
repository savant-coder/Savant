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

-- ---------------------------------------------------------------------------
-- v4: trust and conversations. CVs, application requirements, direct
-- messages, LinkedIn-style profile entries, verification and reviews.
-- ---------------------------------------------------------------------------

-- Private documents (CVs). Separate from images: PDF only, stricter access.
create table if not exists public.files (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.users(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 160),
  mime text not null check (mime = 'application/pdf'),
  bytes bytea not null,
  size integer not null check (size > 0 and size <= 2100000),
  created_at timestamptz not null default now()
);
create index if not exists files_owner_idx on public.files(owner_id, created_at desc);
alter table public.users add column if not exists resume_id uuid;
alter table public.users add column if not exists headline text not null default '';
alter table public.users add column if not exists links text not null default '';
-- Set by an admin after checking a student ID; college-domain emails count too.
alter table public.users add column if not exists verified_at timestamptz;

-- What a poster can ask applicants for.
alter table public.gigs add column if not exists requires_resume boolean not null default false;
alter table public.gigs add column if not exists required_skills text not null default '';
alter table public.opportunities add column if not exists requires_resume boolean not null default false;
alter table public.opportunities add column if not exists required_skills text not null default '';
alter table public.startups add column if not exists requires_resume boolean not null default false;
alter table public.startups add column if not exists required_skills text not null default '';

-- What an applicant attached, and when the work or sale was completed.
alter table public.proposals add column if not exists resume_id uuid;
alter table public.enquiries add column if not exists resume_id uuid;
alter table public.tutoring_requests add column if not exists resume_id uuid;
alter table public.proposals add column if not exists applicant_skills text not null default '';
alter table public.enquiries add column if not exists applicant_skills text not null default '';
alter table public.tutoring_requests add column if not exists applicant_skills text not null default '';
alter table public.proposals add column if not exists completed_at timestamptz;
alter table public.enquiries add column if not exists completed_at timestamptz;
alter table public.tutoring_requests add column if not exists completed_at timestamptz;
alter table public.proposals add column if not exists decline_reason text not null default '';
alter table public.enquiries add column if not exists decline_reason text not null default '';
alter table public.tutoring_requests add column if not exists decline_reason text not null default '';

-- Direct messages: one thread per pair of people per listing (or a general one).
create table if not exists public.threads (
  id uuid primary key default gen_random_uuid(),
  a_id uuid not null references public.users(id) on delete cascade,
  b_id uuid not null references public.users(id) on delete cascade,
  listing_kind text,
  listing_id uuid,
  request_id uuid,
  created_at timestamptz not null default now(),
  last_message_at timestamptz not null default now(),
  check (a_id < b_id)
);
create unique index if not exists threads_pair_listing_idx on public.threads(a_id, b_id, coalesce(listing_id, '00000000-0000-0000-0000-000000000000'::uuid));
create index if not exists threads_a_idx on public.threads(a_id, last_message_at desc);
create index if not exists threads_b_idx on public.threads(b_id, last_message_at desc);
create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  thread_id uuid not null references public.threads(id) on delete cascade,
  sender_id uuid not null references public.users(id) on delete cascade,
  body text not null check (char_length(body) between 1 and 2000),
  created_at timestamptz not null default now(),
  read_at timestamptz
);
create index if not exists messages_thread_idx on public.messages(thread_id, created_at);
create table if not exists public.blocks (
  blocker_id uuid not null references public.users(id) on delete cascade,
  blocked_id uuid not null references public.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id)
);

-- Education, certifications and experience, LinkedIn-style.
create table if not exists public.profile_entries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,
  type text not null check (type in ('education','certification','experience')),
  title text not null check (char_length(title) between 2 and 120),
  org text not null default '',
  field text not null default '',
  start_date text not null default '',
  end_date text not null default '',
  grade text not null default '',
  url text not null default '',
  description text not null default '',
  created_at timestamptz not null default now()
);
create index if not exists profile_entries_user_idx on public.profile_entries(user_id, type);

-- Two-way ratings after a completed gig, sale, session or application.
create table if not exists public.reviews (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null,
  request_source text not null check (request_source in ('proposals','enquiries','tutoring_requests')),
  listing_kind text not null,
  reviewer_id uuid not null references public.users(id) on delete cascade,
  reviewee_id uuid not null references public.users(id) on delete cascade,
  role text not null check (role in ('as_poster','as_applicant')),
  rating integer not null check (rating between 1 and 5),
  comment text not null default '' check (char_length(comment) <= 600),
  created_at timestamptz not null default now(),
  unique (request_id, reviewer_id)
);
create index if not exists reviews_reviewee_idx on public.reviews(reviewee_id, created_at desc);

alter table public.files enable row level security;
alter table public.threads enable row level security;
alter table public.messages enable row level security;
alter table public.blocks enable row level security;
alter table public.profile_entries enable row level security;
alter table public.reviews enable row level security;

-- Gigs gain an "In progress" state once someone is hired.
alter table public.gigs drop constraint if exists gigs_status_check;
alter table public.gigs add constraint gigs_status_check check (status in ('Open','In progress','Completed','Archived'));

-- ---------------------------------------------------------------------------
-- v5: usernames, message privacy and friends.
-- ---------------------------------------------------------------------------
alter table public.users add column if not exists username text;
-- false = only friends (and people you are working with) can start a chat with you
alter table public.users add column if not exists allow_dms boolean not null default true;
-- Give every existing account a username: first name + 5 characters of its id.
update public.users set username = lower(coalesce(nullif(regexp_replace(split_part(name, ' ', 1), '[^a-zA-Z0-9]', '', 'g'), ''), 'student'))
  || '_' || substr(replace(id::text, '-', ''), 1, 5) where username is null;
create unique index if not exists users_username_idx on public.users (lower(username));
-- New accounts (password, Google or otherwise) get a username automatically; they can change it later.
create or replace function public.set_default_username() returns trigger language plpgsql as $fn$
begin
  if new.username is null or new.username = '' then
    new.username := lower(coalesce(nullif(regexp_replace(split_part(new.name, ' ', 1), '[^a-zA-Z0-9]', '', 'g'), ''), 'student'))
      || '_' || substr(replace(new.id::text, '-', ''), 1, 5);
  end if;
  return new;
end $fn$;
drop trigger if exists users_default_username on public.users;
create trigger users_default_username before insert on public.users for each row execute function public.set_default_username();

create table if not exists public.friendships (
  requester_id uuid not null references public.users(id) on delete cascade,
  addressee_id uuid not null references public.users(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending','accepted')),
  created_at timestamptz not null default now(),
  responded_at timestamptz,
  primary key (requester_id, addressee_id),
  check (requester_id <> addressee_id)
);
create index if not exists friendships_addressee_idx on public.friendships(addressee_id, status);
alter table public.friendships enable row level security;

-- The application server connects through DATABASE_URL and enforces ownership checks
-- before every write. Keep the database role private; never expose DATABASE_URL.


-- Private peer-to-peer payment details and complaint workflow.
-- Idempotent additive migration; all payment QR and complaint attachments remain private bytea.
create table if not exists public.payment_profiles (
  user_id uuid primary key references public.users(id) on delete cascade,
  upi_id text,
  qr_bytes bytea,
  qr_mime text check (qr_mime is null or qr_mime in ('image/png','image/jpeg','image/webp')),
  updated_at timestamptz not null default now(),
  check (upi_id is null or char_length(upi_id) between 3 and 100),
  check ((qr_bytes is null) = (qr_mime is null))
);
create table if not exists public.payment_arrangements (
  id uuid primary key default gen_random_uuid(),
  request_source text not null check(request_source in ('proposals','enquiries','tutoring_requests')),
  request_id uuid not null,
  kind text not null check(kind in ('gigs','products','tutors')),
  payer_id uuid not null references public.users(id) on delete cascade,
  payee_id uuid not null references public.users(id) on delete cascade,
  status text not null default 'Awaiting Payment' check(status in ('Awaiting Payment','Payment Reported','Payment Received','Payment Disputed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check(payer_id <> payee_id),
  unique(request_source,request_id)
);
create index if not exists payment_arrangements_payer_idx on public.payment_arrangements(payer_id,created_at desc);
create index if not exists payment_arrangements_payee_idx on public.payment_arrangements(payee_id,created_at desc);
create table if not exists public.payment_status_events (
  id bigint generated always as identity primary key,
  arrangement_id uuid not null references public.payment_arrangements(id) on delete cascade,
  actor_id uuid not null references public.users(id) on delete cascade,
  from_status text,
  to_status text not null check(to_status in ('Awaiting Payment','Payment Reported','Payment Received','Payment Disputed')),
  created_at timestamptz not null default now()
);
create table if not exists public.complaints (
  id uuid primary key default gen_random_uuid(),
  reference text generated always as ('SV-' || upper(substr(replace(id::text,'-',''),1,10))) stored unique,
  user_id uuid not null references public.users(id) on delete cascade,
  category text not null check(category in ('Payment','User behavior','Listing or request','Account','Technical issue','Other')),
  subject text not null check(char_length(subject) between 4 and 120),
  description text not null check(char_length(description) between 10 and 5000),
  payment_arrangement_id uuid references public.payment_arrangements(id) on delete set null,
  idempotency_key text not null,
  status text not null default 'Submitted' check(status in ('Submitted','Under Review','Resolved','Rejected')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(user_id,idempotency_key)
);
create index if not exists complaints_user_idx on public.complaints(user_id,created_at desc);
create index if not exists complaints_status_idx on public.complaints(status,created_at desc);
create table if not exists public.complaint_history (
  id bigint generated always as identity primary key,
  complaint_id uuid not null references public.complaints(id) on delete cascade,
  actor_id uuid references public.users(id) on delete set null,
  from_status text,
  to_status text not null,
  internal_note text,
  created_at timestamptz not null default now()
);
create table if not exists public.complaint_attachments (
  complaint_id uuid primary key references public.complaints(id) on delete cascade,
  mime text not null check(mime in ('image/png','image/jpeg','image/webp')),
  bytes bytea not null check(octet_length(bytes) between 1 and 102400),
  created_at timestamptz not null default now()
);
create table if not exists public.complaint_notifications (
  complaint_id uuid primary key references public.complaints(id) on delete cascade,
  attempts integer not null default 0 check(attempts >= 0),
  sent_at timestamptz,
  last_error text,
  updated_at timestamptz not null default now()
);

-- Backfill active accepted peer-to-peer requests without duplicating existing arrangements.
-- Gigs: the poster (owner) hires the applicant and pays them, so the poster is the payer.
insert into public.payment_arrangements(request_source,request_id,kind,payer_id,payee_id)
select 'proposals',r.id,'gigs',g.owner_id,r.user_id from public.proposals r join public.gigs g on g.id=r.target_id
where r.status='Accepted' and r.target_kind='gigs' and r.user_id<>g.owner_id
on conflict(request_source,request_id) do nothing;
insert into public.payment_arrangements(request_source,request_id,kind,payer_id,payee_id)
select 'enquiries',r.id,'products',r.user_id,p.owner_id from public.enquiries r join public.products p on p.id=r.target_id
where r.status='Accepted' and r.target_kind='products' and r.user_id<>p.owner_id
on conflict(request_source,request_id) do nothing;
insert into public.payment_arrangements(request_source,request_id,kind,payer_id,payee_id)
select 'tutoring_requests',r.id,'tutors',r.user_id,t.owner_id from public.tutoring_requests r join public.tutors t on t.id=r.target_id
where r.status='Accepted' and r.target_kind='tutors' and r.user_id<>t.owner_id
on conflict(request_source,request_id) do nothing;

alter table public.payment_profiles enable row level security;
alter table public.payment_arrangements enable row level security;
alter table public.payment_status_events enable row level security;
alter table public.complaints enable row level security;
alter table public.complaint_history enable row level security;
alter table public.complaint_attachments enable row level security;
alter table public.complaint_notifications enable row level security;

insert into public.payment_status_events(arrangement_id,actor_id,to_status,created_at) select a.id,a.payee_id,'Awaiting Payment',a.created_at from public.payment_arrangements a where not exists(select 1 from public.payment_status_events e where e.arrangement_id=a.id);

-- ---------------------------------------------------------------------------
-- Help & Redressal (same as supabase/migrations/20261121_redressal.sql)
-- ---------------------------------------------------------------------------
-- Help & Redressal: a reply thread on each complaint, urgency, escalation and feedback.
-- Additive and idempotent: safe to run more than once, drops nothing.
alter table public.complaints add column if not exists urgency text not null default 'Normal';
do $$ begin
  alter table public.complaints add constraint complaints_urgency_chk check (urgency in ('Low','Normal','High','Urgent'));
exception when duplicate_object then null; end $$;
alter table public.complaints add column if not exists escalations integer not null default 0;
alter table public.complaints add column if not exists satisfaction smallint;
do $$ begin
  alter table public.complaints add constraint complaints_satisfaction_chk check (satisfaction is null or satisfaction between 1 and 5);
exception when duplicate_object then null; end $$;
alter table public.complaints add column if not exists feedback text not null default '';

create table if not exists public.complaint_messages (
  id bigint generated always as identity primary key,
  complaint_id uuid not null references public.complaints(id) on delete cascade,
  author_id uuid references public.users(id) on delete set null,
  is_staff boolean not null default false,
  body text not null check (char_length(body) between 1 and 2000),
  created_at timestamptz not null default now()
);
create index if not exists complaint_messages_idx on public.complaint_messages(complaint_id, created_at);
alter table public.complaint_messages enable row level security;

-- Fix: earlier code recorded gig payments the wrong way round (applicant as payer).
-- Swap them back while nothing has been reported yet; later states are left for review.
update public.payment_arrangements a set payer_id=a.payee_id, payee_id=a.payer_id, updated_at=now()
from public.proposals r join public.gigs g on g.id=r.target_id
where a.kind='gigs' and a.request_source='proposals' and a.request_id=r.id
  and a.payer_id=r.user_id and a.payee_id=g.owner_id and a.status='Awaiting Payment';

-- ---------------------------------------------------------------------------
-- Savant AI (same as supabase/migrations/20261120_savant_ai.sql)
-- ---------------------------------------------------------------------------
-- Savant AI: conversations, messages and actions that wait for the user's confirmation.
-- Additive and idempotent: safe to run more than once, drops nothing.
create table if not exists public.ai_conversations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,
  title text not null default 'New conversation' check (char_length(title) between 1 and 120),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists ai_conversations_user_idx on public.ai_conversations(user_id, updated_at desc);

create table if not exists public.ai_messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.ai_conversations(id) on delete cascade,
  role text not null check (role in ('user','assistant')),
  content text not null check (char_length(content) between 1 and 8000),
  metadata jsonb not null default '{}'::jsonb,
  client_id text check (client_id is null or char_length(client_id) between 8 and 80),
  created_at timestamptz not null default now()
);
create index if not exists ai_messages_conversation_idx on public.ai_messages(conversation_id, created_at);
-- Lets the browser retry a send without triggering a second model request.
create unique index if not exists ai_messages_client_idx on public.ai_messages(conversation_id, client_id) where client_id is not null;

-- Anything that creates a record (for now: complaints) is drafted here by the
-- assistant and only executed when the user presses Confirm.
create table if not exists public.ai_pending_actions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,
  conversation_id uuid not null references public.ai_conversations(id) on delete cascade,
  kind text not null check (kind in ('complaint')),
  payload jsonb not null,
  status text not null default 'pending' check (status in ('pending','confirmed','cancelled','failed','expired')),
  result jsonb,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '30 minutes',
  decided_at timestamptz
);
create index if not exists ai_pending_actions_user_idx on public.ai_pending_actions(user_id, created_at desc);

alter table public.ai_conversations enable row level security;
alter table public.ai_messages enable row level security;
alter table public.ai_pending_actions enable row level security;

-- ---------------------------------------------------------------------------
-- Razorpay payments with escrow (same as supabase/migrations/20261121_razorpay_escrow.sql)
-- ---------------------------------------------------------------------------
-- Razorpay payments with escrow. Additive and idempotent: drops nothing.
-- Payout destination: a Razorpay Route linked account (acc_...) set by an admin after KYC.
alter table public.payment_profiles add column if not exists razorpay_account_id text;
do $$ begin
  alter table public.payment_profiles add constraint payment_profiles_rzp_account_chk check (razorpay_account_id is null or razorpay_account_id ~ '^acc_[A-Za-z0-9]{8,24}$');
exception when duplicate_object then null; end $$;

create table if not exists public.gateway_payments (
  id uuid primary key default gen_random_uuid(),
  arrangement_id uuid references public.payment_arrangements(id) on delete set null,
  payer_id uuid references public.users(id) on delete set null,
  payee_id uuid references public.users(id) on delete set null,
  amount_paise integer not null check (amount_paise between 100 and 50000000),
  payout_paise integer not null check (payout_paise >= 0),
  currency text not null default 'INR' check (currency = 'INR'),
  razorpay_order_id text not null unique,
  razorpay_payment_id text unique,
  -- created: order made, not paid | held: paid, in escrow | released: sent to the payee's linked account
  -- release_pending: released by the payer, waiting for a manual payout by an admin | paid_out: admin paid manually
  -- refunded: returned to the payer | failed: payment failed
  status text not null default 'created' check (status in ('created','held','released','release_pending','paid_out','refunded','failed')),
  escrow boolean not null default true,
  transfer_id text,
  transfer_on_hold boolean,
  last_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  captured_at timestamptz,
  released_at timestamptz,
  refunded_at timestamptz
);
create index if not exists gateway_payments_arrangement_idx on public.gateway_payments(arrangement_id, created_at desc);
create index if not exists gateway_payments_status_idx on public.gateway_payments(status, created_at desc);
-- At most one successful payment per arrangement.
create unique index if not exists gateway_payments_one_paid_idx on public.gateway_payments(arrangement_id)
  where status in ('held','released','release_pending','paid_out');

-- Webhook deliveries already processed (Razorpay retries deliveries).
create table if not exists public.razorpay_events (
  event_id text primary key,
  event text not null,
  received_at timestamptz not null default now()
);

alter table public.gateway_payments enable row level security;
alter table public.razorpay_events enable row level security;

-- ---------------------------------------------------------------------------
-- One-off content updates (same as supabase/migrations/20261122_seed_versions.sql)
-- ---------------------------------------------------------------------------
-- Records one-off content updates (src/content.js) so each is applied exactly once.
create table if not exists public.app_seed_versions (
  name text primary key,
  applied_at timestamptz not null default now()
);
alter table public.app_seed_versions enable row level security;

-- ---------------------------------------------------------------------------
-- Admin console (same as supabase/migrations/20261123_admin.sql)
-- ---------------------------------------------------------------------------
-- Admin console: account suspension. Additive and idempotent.
alter table public.users add column if not exists suspended_at timestamptz;
alter table public.users add column if not exists suspended_reason text not null default '';
