-- Phase 1: Environmental Hazard Intelligence + Elevation Grid Cache
begin;

create schema if not exists wayora_private;

-- Grid-based elevation cache reused across requests and users (OpenTopography SRTMGL1/COP30)
create table if not exists wayora_private.elevation_grid_cache (
  grid_key text primary key,
  south double precision not null,
  north double precision not null,
  west double precision not null,
  east double precision not null,
  step_deg double precision not null,
  nrows integer not null,
  ncols integer not null,
  elevations_json jsonb not null,
  source text not null default 'OpenTopography-SRTMGL1',
  fetched_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '180 days')
);

create index if not exists idx_elevation_grid_expires
  on wayora_private.elevation_grid_cache (expires_at);

-- Unified environmental hazard observations (reported, corroborated, predicted, verified)
create table if not exists public.hazard_observations (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid references auth.users(id) on delete set null,
  hazard_type text not null check (
    hazard_type in (
      'waterlogging',
      'pothole',
      'road_excavation',
      'loose_gravel',
      'fallen_branch',
      'temporary_barricade',
      'animal_encounter',
      'road_obstruction'
    )
  ),
  latitude double precision not null check (latitude between -90 and 90),
  longitude double precision not null check (longitude between -180 and 180),
  affected_modes text[] not null default array['walk','scooter','car','bus']::text[],
  severity text not null default 'moderate' check (severity in ('low','moderate','high','severe')),
  description text not null check (length(trim(description)) between 4 and 400),
  source text not null default 'user_report' check (
    source in ('user_report','sensor_corroborated','weather_elevation_screening','moderator_verified')
  ),
  confidence_score double precision not null default 0.45 check (confidence_score between 0 and 1),
  verification_status text not null default 'reported' check (
    verification_status in ('reported','corroborated','predicted','verified','expired','rejected')
  ),
  corroboration_count integer not null default 1 check (corroboration_count >= 1),
  cluster_id uuid,
  observed_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '24 hours'),
  image_ref text,
  updated_at timestamptz not null default now()
);

create index if not exists idx_hazard_obs_active
  on public.hazard_observations (verification_status, expires_at, hazard_type);
create index if not exists idx_hazard_obs_geo
  on public.hazard_observations (latitude, longitude);
create index if not exists idx_hazard_obs_cluster
  on public.hazard_observations (cluster_id);

-- Track independent user corroborations to prevent duplicate self-voting
create table if not exists public.hazard_corroborations (
  id bigint generated always as identity primary key,
  observation_id uuid not null references public.hazard_observations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  vote text not null check (vote in ('confirm','resolved')),
  created_at timestamptz not null default now(),
  unique (observation_id, user_id)
);

create table if not exists wayora_private.moderators (
  user_id uuid primary key references auth.users(id) on delete cascade
);

create or replace function public.wayora_moderator()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from wayora_private.moderators where user_id = auth.uid()
  );
$$;

revoke all on function public.wayora_moderator() from public;
grant execute on function public.wayora_moderator() to anon, authenticated;

alter table public.hazard_observations enable row level security;
alter table public.hazard_corroborations enable row level security;

drop policy if exists "Read active hazard observations" on public.hazard_observations;
create policy "Read active hazard observations"
  on public.hazard_observations
  for select
  to anon, authenticated
  using (
    verification_status <> 'rejected'
    and (
      expires_at > now()
      or reporter_id = auth.uid()
      or public.wayora_moderator()
    )
  );

drop policy if exists "Authenticated insert hazard observations" on public.hazard_observations;
create policy "Authenticated insert hazard observations"
  on public.hazard_observations
  for insert
  to authenticated
  with check (
    reporter_id = auth.uid()
    and verification_status in ('reported', 'predicted')
  );

drop policy if exists "Owner or moderator update hazard status" on public.hazard_observations;
create policy "Owner or moderator update hazard status"
  on public.hazard_observations
  for update
  to authenticated
  using (reporter_id = auth.uid() or public.wayora_moderator())
  with check (reporter_id = auth.uid() or public.wayora_moderator());

drop policy if exists "Read own or active corroborations" on public.hazard_corroborations;
create policy "Read own or active corroborations"
  on public.hazard_corroborations
  for select
  to authenticated
  using (true);

drop policy if exists "Authenticated upsert corroboration" on public.hazard_corroborations;
create policy "Authenticated upsert corroboration"
  on public.hazard_corroborations
  for insert
  to authenticated
  with check (user_id = auth.uid());

-- Submit hazard with automatic duplicate detection & nearby clustering (~65m)
create or replace function public.submit_hazard_observation(
  p_hazard_type text,
  p_latitude double precision,
  p_longitude double precision,
  p_affected_modes text[],
  p_severity text,
  p_description text,
  p_image_ref text default null,
  p_ttl_hours integer default 24
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_existing public.hazard_observations%rowtype;
  v_inserted public.hazard_observations%rowtype;
  v_ttl interval := make_interval(hours => greatest(1, least(168, coalesce(p_ttl_hours, 24))));
begin
  if v_uid is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  -- Check for an active nearby report (~65m) of the same hazard type for clustering/corroboration
  select *
  into v_existing
  from public.hazard_observations h
  where h.hazard_type = p_hazard_type
    and h.verification_status in ('reported', 'corroborated', 'verified')
    and h.expires_at > now()
    and abs(h.latitude - p_latitude) <= 0.0006
    and abs(h.longitude - p_longitude) <= 0.0006
  order by h.observed_at desc
  limit 1;

  if found then
    -- Same user reporting again within cluster is flagged as duplicate; distinct user corroborates
    if v_existing.reporter_id = v_uid then
      return jsonb_build_object(
        'action', 'duplicate',
        'observation', to_jsonb(v_existing)
      );
    end if;

    insert into public.hazard_corroborations (observation_id, user_id, vote)
    values (v_existing.id, v_uid, 'confirm')
    on conflict (observation_id, user_id) do nothing;

    if found then
      update public.hazard_observations
      set corroboration_count = corroboration_count + 1,
          confidence_score = least(0.95, confidence_score + 0.18),
          verification_status = case
            when verification_status = 'reported' then 'corroborated'
            else verification_status
          end,
          severity = case
            when p_severity = 'severe' or severity = 'severe' then 'severe'
            when p_severity = 'high' or severity = 'high' then 'high'
            else severity
          end,
          expires_at = greatest(expires_at, now() + v_ttl),
          updated_at = now()
      where id = v_existing.id
      returning * into v_existing;

      return jsonb_build_object(
        'action', 'corroborated',
        'observation', to_jsonb(v_existing)
      );
    end if;

    return jsonb_build_object(
      'action', 'already_corroborated',
      'observation', to_jsonb(v_existing)
    );
  end if;

  insert into public.hazard_observations (
    reporter_id,
    hazard_type,
    latitude,
    longitude,
    affected_modes,
    severity,
    description,
    source,
    confidence_score,
    verification_status,
    cluster_id,
    expires_at,
    image_ref
  ) values (
    v_uid,
    p_hazard_type,
    p_latitude,
    p_longitude,
    coalesce(nullif(p_affected_modes, '{}'::text[]), array['walk','scooter','car','bus']::text[]),
    p_severity,
    trim(p_description),
    'user_report',
    case p_severity when 'severe' then 0.58 when 'high' then 0.52 else 0.45 end,
    'reported',
    gen_random_uuid(),
    now() + v_ttl,
    p_image_ref
  )
  returning * into v_inserted;

  return jsonb_build_object(
    'action', 'created',
    'observation', to_jsonb(v_inserted)
  );
end;
$$;

grant execute on function public.submit_hazard_observation(text, double precision, double precision, text[], text, text, text, integer) to authenticated;

create or replace function public.corroborate_hazard_observation(
  p_observation_id uuid,
  p_vote text
)
returns public.hazard_observations
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_row public.hazard_observations%rowtype;
  v_resolve_votes integer;
begin
  if v_uid is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  if p_vote not in ('confirm', 'resolved') then
    raise exception 'Invalid vote' using errcode = '22023';
  end if;

  insert into public.hazard_corroborations (observation_id, user_id, vote)
  values (p_observation_id, v_uid, p_vote)
  on conflict (observation_id, user_id) do update set vote = excluded.vote;

  if p_vote = 'confirm' then
    update public.hazard_observations
    set corroboration_count = corroboration_count + 1,
        confidence_score = least(0.95, confidence_score + 0.16),
        verification_status = case
          when verification_status = 'reported' then 'corroborated'
          else verification_status
        end,
        updated_at = now()
    where id = p_observation_id
    returning * into v_row;
  else
    select count(*) into v_resolve_votes
    from public.hazard_corroborations
    where observation_id = p_observation_id and vote = 'resolved';

    update public.hazard_observations
    set verification_status = case when v_resolve_votes >= 2 then 'expired' else verification_status end,
        expires_at = case when v_resolve_votes >= 2 then now() else expires_at end,
        updated_at = now()
    where id = p_observation_id
    returning * into v_row;
  end if;

  return v_row;
end;
$$;

grant execute on function public.corroborate_hazard_observation(uuid, text) to authenticated;

commit;
