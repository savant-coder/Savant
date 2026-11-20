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
