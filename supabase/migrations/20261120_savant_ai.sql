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
