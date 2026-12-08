create table if not exists public.orders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  plan text not null,
  amount_cents integer not null,
  created_at timestamptz not null default now()
);

alter table public.orders enable row level security;

create policy "orders readable by anyone"
  on public.orders
  for select
  using (true);

create policy "orders writable by anyone"
  on public.orders
  for insert
  with check (true);
