-- Phase 2: SafeTrack Resilience, Offline Sync Deduplication, & Incident Timeline Vault
begin;

create table if not exists public.safetrack_journeys (
  id text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  status text not null default 'active' check (status in ('active', 'completed', 'offline_paused')),
  destination_label text default '',
  planned_route_json jsonb,
  last_confirmed_lat double precision,
  last_confirmed_lon double precision,
  last_confirmed_accuracy_m double precision,
  last_confirmed_at timestamptz,
  sync_status text not null default 'synced' check (sync_status in ('synced', 'pending', 'offline')),
  missed_update_threshold_min integer not null default 5 check (missed_update_threshold_min between 1 and 60),
  missed_alert_sent_at timestamptz,
  guardian_share_enabled boolean not null default true,
  retention_days integer not null default 30 check (retention_days between 1 and 365),
  vehicle_plate text,
  vehicle_confirmed boolean not null default false,
  vehicle_boarding_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_safetrack_journeys_user on public.safetrack_journeys (user_id, updated_at desc);

create table if not exists public.incident_timeline_events (
  id uuid primary key default gen_random_uuid(),
  client_event_id text not null,
  journey_id text not null references public.safetrack_journeys(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  event_type text not null check (
    event_type in (
      'journey_start',
      'journey_complete',
      'gps_update',
      'route_deviation',
      'missed_checkin',
      'network_loss',
      'network_recovery',
      'user_incident',
      'sensor_anomaly',
      'vehicle_boarding'
    )
  ),
  latitude double precision,
  longitude double precision,
  accuracy_m double precision,
  summary_public text not null default '',
  encrypted_payload text,
  occurred_at timestamptz not null default now(),
  retention_until timestamptz not null default (now() + interval '30 days'),
  synced_at timestamptz not null default now(),
  unique (user_id, client_event_id)
);

create index if not exists idx_incident_timeline_journey
  on public.incident_timeline_events (journey_id, occurred_at desc);
create index if not exists idx_incident_timeline_retention
  on public.incident_timeline_events (retention_until);

alter table public.safetrack_journeys enable row level security;
alter table public.incident_timeline_events enable row level security;

drop policy if exists "Owner manage safetrack journeys" on public.safetrack_journeys;
create policy "Owner manage safetrack journeys"
  on public.safetrack_journeys
  for all
  to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

-- Guardians opening a specific shared journey session (?sid=...) can view status & last confirmed fix
drop policy if exists "Guardian view shared active journey" on public.safetrack_journeys;
create policy "Guardian view shared active journey"
  on public.safetrack_journeys
  for select
  to anon, authenticated
  using (guardian_share_enabled = true);

drop policy if exists "Owner manage incident timeline" on public.incident_timeline_events;
create policy "Owner manage incident timeline"
  on public.incident_timeline_events
  for all
  to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

-- Auto-purge expired timeline vault entries based on user retention settings
create or replace function public.purge_expired_vault_events(p_user_id uuid default auth.uid())
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_deleted integer := 0;
begin
  delete from public.incident_timeline_events
  where retention_until <= now()
    and (p_user_id is null or user_id = p_user_id);
  get diagnostics v_deleted = row_count;
  return v_deleted;
end;
$$;

grant execute on function public.purge_expired_vault_events(uuid) to authenticated;

commit;
