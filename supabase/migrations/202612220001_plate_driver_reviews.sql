-- Community driver/vehicle reviews keyed by normalized registration plate
begin;

create table if not exists public.plate_driver_reviews (
  id uuid primary key default gen_random_uuid(),
  plate_normalized text not null check (length(trim(plate_normalized)) between 4 and 20),
  plate_display text not null,
  user_id uuid references auth.users(id) on delete set null,
  reviewer_name text not null default 'Wayora Commuter',
  rating smallint not null check (rating between 1 and 5),
  tags text[] not null default '{}'::text[],
  comment text not null default '' check (length(comment) <= 500),
  created_at timestamptz not null default now()
);

create index if not exists idx_plate_driver_reviews_plate
  on public.plate_driver_reviews (plate_normalized, created_at desc);

alter table public.plate_driver_reviews enable row level security;

drop policy if exists "Anyone read plate driver reviews" on public.plate_driver_reviews;
create policy "Anyone read plate driver reviews"
  on public.plate_driver_reviews
  for select
  to anon, authenticated
  using (true);

drop policy if exists "Authenticated insert own plate review" on public.plate_driver_reviews;
create policy "Authenticated insert own plate review"
  on public.plate_driver_reviews
  for insert
  to authenticated
  with check (user_id = auth.uid());

drop policy if exists "Owner delete own plate review" on public.plate_driver_reviews;
create policy "Owner delete own plate review"
  on public.plate_driver_reviews
  for delete
  to authenticated
  using (user_id = auth.uid());

commit;
