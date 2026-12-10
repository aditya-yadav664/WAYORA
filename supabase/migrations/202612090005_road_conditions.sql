-- Phase 5: Passive Two-Wheeler Road-Condition Intelligence & Multi-Journey Corroboration
begin;

create table if not exists public.road_condition_anomalies (
  id uuid primary key default gen_random_uuid(),
  segment_key text not null,
  anomaly_type text not null check (anomaly_type in ('pothole', 'rough_road', 'speed_breaker', 'vibration_spike')),
  latitude double precision not null check (latitude between -90 and 90),
  longitude double precision not null check (longitude between -180 and 180),
  affected_modes text[] not null default array['scooter', 'car']::text[],
  confidence_score double precision not null default 0.35 check (confidence_score between 0 and 1),
  observation_count integer not null default 1 check (observation_count >= 1),
  distinct_journeys integer not null default 1 check (distinct_journeys >= 1),
  status text not null default 'candidate' check (status in ('candidate', 'corroborated', 'expired')),
  last_observed_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '21 days'),
  unique (segment_key, anomaly_type)
);

create index if not exists idx_road_anomalies_corroborated
  on public.road_condition_anomalies (status, expires_at, latitude, longitude);

create table if not exists public.road_anomaly_sessions (
  id bigint generated always as identity primary key,
  segment_key text not null,
  anomaly_type text not null,
  journey_token text not null,
  user_id uuid references auth.users(id) on delete set null,
  observed_at timestamptz not null default now(),
  unique (segment_key, anomaly_type, journey_token)
);

alter table public.road_condition_anomalies enable row level security;
alter table public.road_anomaly_sessions enable row level security;

-- Only display sufficiently corroborated non-expired anomalies publicly
drop policy if exists "Read corroborated road anomalies" on public.road_condition_anomalies;
create policy "Read corroborated road anomalies"
  on public.road_condition_anomalies
  for select
  to anon, authenticated
  using (status = 'corroborated' and expires_at > now());

drop policy if exists "Authenticated insert road session" on public.road_anomaly_sessions;
create policy "Authenticated insert road session"
  on public.road_anomaly_sessions
  for insert
  to authenticated
  with check (user_id = auth.uid());

-- Aggregates candidate 2W vibration anomalies across independent journeys;
-- never promotes a single vibration from one ride to confirmed/corroborated.
create or replace function public.submit_road_anomaly_candidate(
  p_segment_key text,
  p_anomaly_type text,
  p_latitude double precision,
  p_longitude double precision,
  p_peak_g double precision,
  p_journey_token text
)
returns public.road_condition_anomalies
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_row public.road_condition_anomalies%rowtype;
  v_new_journey boolean := false;
begin
  if v_uid is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  insert into public.road_anomaly_sessions (segment_key, anomaly_type, journey_token, user_id)
  values (p_segment_key, p_anomaly_type, coalesce(nullif(p_journey_token, ''), v_uid::text), v_uid)
  on conflict (segment_key, anomaly_type, journey_token) do nothing;

  v_new_journey := found;

  insert into public.road_condition_anomalies (
    segment_key,
    anomaly_type,
    latitude,
    longitude,
    affected_modes,
    confidence_score,
    observation_count,
    distinct_journeys,
    status,
    last_observed_at,
    expires_at
  ) values (
    p_segment_key,
    p_anomaly_type,
    p_latitude,
    p_longitude,
    case p_anomaly_type when 'speed_breaker' then array['scooter','car','bus']::text[] else array['scooter','car']::text[] end,
    least(0.45, greatest(0.28, coalesce(p_peak_g, 1.0) * 0.2)),
    1,
    1,
    'candidate',
    now(),
    now() + interval '21 days'
  )
  on conflict (segment_key, anomaly_type) do update set
    observation_count = road_condition_anomalies.observation_count + 1,
    distinct_journeys = road_condition_anomalies.distinct_journeys + (case when v_new_journey then 1 else 0 end),
    confidence_score = least(
      0.95,
      road_condition_anomalies.confidence_score + (case when v_new_journey then 0.24 else 0.03 end)
    ),
    status = case
      when (road_condition_anomalies.distinct_journeys + (case when v_new_journey then 1 else 0 end)) >= 2
      then 'corroborated'
      else 'candidate'
    end,
    last_observed_at = now(),
    expires_at = now() + interval '21 days'
  returning * into v_row;

  return v_row;
end;
$$;

grant execute on function public.submit_road_anomaly_candidate(
  text, text, double precision, double precision, double precision, text
) to authenticated;

commit;
