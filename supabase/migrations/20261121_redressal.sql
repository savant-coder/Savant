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
