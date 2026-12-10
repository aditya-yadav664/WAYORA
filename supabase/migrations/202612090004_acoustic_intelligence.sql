-- Phase 4: Acoustic Street Activity Intelligence (Privacy-preserving aggregated metadata ONLY)
begin;

create table if not exists public.acoustic_segment_observations (
  id uuid primary key default gen_random_uuid(),
  segment_id text not null,
  center_lat double precision not null check (center_lat between -90 and 90),
  center_lon double precision not null check (center_lon between -180 and 180),
  segment_coords jsonb,
  sound_category text not null check (
    sound_category in (
      'quiet_ambient',
      'light_traffic',
      'moderate_traffic',
      'heavy_traffic',
      'construction_activity',
      'general_crowd',
      'unusually_loud'
    )
  ),
  confidence double precision not null check (confidence between 0 and 1),
  sound_level_band text not null check (sound_level_band in ('quiet', 'moderate', 'elevated', 'loud')),
  observation_count integer not null default 1 check (observation_count >= 1),
  contributing_sessions integer not null default 1 check (contributing_sessions >= 1),
  time_window text not null check (time_window in ('evening', 'late_evening', 'night', 'early_morning')),
  source_type text not null default 'ondevice_classifier' check (
    source_type in ('yamnet_litert', 'ondevice_dsp', 'ondevice_classifier', 'aggregated_sessions')
  ),
  last_observed_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '14 days'),
  unique (segment_id, time_window)
);

create index if not exists idx_acoustic_seg_geo
  on public.acoustic_segment_observations (time_window, expires_at, center_lat, center_lon);

create table if not exists public.acoustic_session_submissions (
  id bigint generated always as identity primary key,
  segment_id text not null,
  time_window text not null,
  session_token text not null,
  user_id uuid references auth.users(id) on delete set null,
  submitted_at timestamptz not null default now(),
  unique (segment_id, time_window, session_token)
);

alter table public.acoustic_segment_observations enable row level security;
alter table public.acoustic_session_submissions enable row level security;

drop policy if exists "Read active acoustic segments" on public.acoustic_segment_observations;
create policy "Read active acoustic segments"
  on public.acoustic_segment_observations
  for select
  to anon, authenticated
  using (expires_at > now());

drop policy if exists "Authenticated submit session log" on public.acoustic_session_submissions;
create policy "Authenticated submit session log"
  on public.acoustic_session_submissions
  for insert
  to authenticated
  with check (user_id = auth.uid());

-- Aggregates non-audio acoustic classification metadata per road segment and time window
create or replace function public.submit_acoustic_segment_metadata(
  p_segment_id text,
  p_center_lat double precision,
  p_center_lon double precision,
  p_segment_coords jsonb,
  p_sound_category text,
  p_confidence double precision,
  p_sound_level_band text,
  p_time_window text,
  p_source_type text,
  p_session_token text
)
returns public.acoustic_segment_observations
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_row public.acoustic_segment_observations%rowtype;
  v_is_new_session boolean := false;
begin
  if v_uid is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  if p_confidence < 0.50 then
    raise exception 'Unreliable acoustic observation below confidence threshold' using errcode = '22023';
  end if;

  insert into public.acoustic_session_submissions (segment_id, time_window, session_token, user_id)
  values (p_segment_id, p_time_window, coalesce(nullif(p_session_token, ''), v_uid::text), v_uid)
  on conflict (segment_id, time_window, session_token) do nothing;

  v_is_new_session := found;

  insert into public.acoustic_segment_observations (
    segment_id,
    center_lat,
    center_lon,
    segment_coords,
    sound_category,
    confidence,
    sound_level_band,
    observation_count,
    contributing_sessions,
    time_window,
    source_type,
    last_observed_at,
    expires_at
  ) values (
    p_segment_id,
    p_center_lat,
    p_center_lon,
    p_segment_coords,
    p_sound_category,
    least(0.98, greatest(0.50, p_confidence)),
    p_sound_level_band,
    1,
    1,
    p_time_window,
    coalesce(nullif(p_source_type, ''), 'ondevice_classifier'),
    now(),
    now() + interval '14 days'
  )
  on conflict (segment_id, time_window) do update set
    confidence = round(((acoustic_segment_observations.confidence * 0.7) + (excluded.confidence * 0.3))::numeric, 3)::double precision,
    sound_category = case
      when excluded.confidence >= acoustic_segment_observations.confidence then excluded.sound_category
      else acoustic_segment_observations.sound_category
    end,
    sound_level_band = excluded.sound_level_band,
    observation_count = acoustic_segment_observations.observation_count + 1,
    contributing_sessions = acoustic_segment_observations.contributing_sessions + (case when v_is_new_session then 1 else 0 end),
    segment_coords = coalesce(excluded.segment_coords, acoustic_segment_observations.segment_coords),
    last_observed_at = now(),
    expires_at = now() + interval '14 days'
  returning * into v_row;

  return v_row;
end;
$$;

grant execute on function public.submit_acoustic_segment_metadata(
  text, double precision, double precision, jsonb, text, double precision, text, text, text, text
) to authenticated;

commit;
