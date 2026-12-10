-- Phase 3: Vehicle Journey Verification (CameraX + ML Kit OCR user-confirmed association)
begin;

create table if not exists public.vehicle_journey_verifications (
  id uuid primary key default gen_random_uuid(),
  journey_id text not null,
  user_id uuid not null references auth.users(id) on delete cascade,
  confirmed_registration text not null check (length(trim(confirmed_registration)) between 4 and 24),
  raw_ocr_text text not null default '',
  boarding_timestamp timestamptz not null default now(),
  boarding_lat double precision,
  boarding_lon double precision,
  photo_ref text,
  capture_status text not null default 'manual_entry' check (
    capture_status in ('captured_ocr', 'manual_entry', 'ocr_failed', 'cancelled')
  ),
  confirmation_status text not null default 'user_confirmed' check (
    confirmation_status in ('pending', 'user_confirmed', 'cleared')
  ),
  shared_with_guardian boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_vehicle_verify_journey
  on public.vehicle_journey_verifications (journey_id, created_at desc);

alter table public.vehicle_journey_verifications enable row level security;

drop policy if exists "Owner manage vehicle verifications" on public.vehicle_journey_verifications;
create policy "Owner manage vehicle verifications"
  on public.vehicle_journey_verifications
  for all
  to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

drop policy if exists "Guardian view shared vehicle verification" on public.vehicle_journey_verifications;
create policy "Guardian view shared vehicle verification"
  on public.vehicle_journey_verifications
  for select
  to anon, authenticated
  using (
    shared_with_guardian = true
    and confirmation_status = 'user_confirmed'
  );

commit;
