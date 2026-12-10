-- Phase 6: Co-Ride Protection (Multi-passenger shared cab/auto sessions with strict privacy & RLS)
begin;

create table if not exists public.co_ride_sessions (
  id uuid primary key default gen_random_uuid(),
  creator_id uuid not null references auth.users(id) on delete cascade,
  title text not null default 'Shared Auto / Cab Ride',
  vehicle_plate text,
  session_status text not null default 'active' check (session_status in ('active', 'expired', 'closed')),
  invite_token_hash text not null,
  invite_expires_at timestamptz not null default (now() + interval '20 minutes'),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '6 hours')
);

create index if not exists idx_coride_sessions_active
  on public.co_ride_sessions (session_status, expires_at);

create table if not exists public.co_ride_members (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.co_ride_sessions(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  display_name text not null,
  individual_journey_id text not null,
  destination_label text not null default 'Destination',
  arrival_status text not null default 'en_route' check (arrival_status in ('en_route', 'arrived', 'left')),
  consent_given boolean not null default false,
  share_destination_with_peers boolean not null default false,
  share_live_location_with_peers boolean not null default false,
  guardian_label text default '',
  joined_at timestamptz not null default now(),
  left_at timestamptz,
  unique (session_id, user_id)
);

create index if not exists idx_coride_members_session
  on public.co_ride_members (session_id, user_id);

create table if not exists public.co_ride_events (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.co_ride_sessions(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  event_type text not null check (
    event_type in (
      'session_created',
      'member_joined',
      'member_arrived',
      'member_left',
      'permissions_updated',
      'session_expired'
    )
  ),
  created_at timestamptz not null default now(),
  event_metadata jsonb not null default '{}'::jsonb
);

create index if not exists idx_coride_events_session
  on public.co_ride_events (session_id, created_at desc);

alter table public.co_ride_sessions enable row level security;
alter table public.co_ride_members enable row level security;
alter table public.co_ride_events enable row level security;

create or replace function public.is_active_coride_member(p_session_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.co_ride_members m
    join public.co_ride_sessions s on s.id = m.session_id
    where m.session_id = p_session_id
      and m.user_id = auth.uid()
      and m.left_at is null
      and s.session_status = 'active'
      and s.expires_at > now()
  );
$$;

revoke all on function public.is_active_coride_member(uuid) from public;
grant execute on function public.is_active_coride_member(uuid) to authenticated;

drop policy if exists "Members read active co-ride session" on public.co_ride_sessions;
create policy "Members read active co-ride session"
  on public.co_ride_sessions
  for select
  to authenticated
  using (creator_id = auth.uid() or public.is_active_coride_member(id));

drop policy if exists "Creator manage own co-ride session" on public.co_ride_sessions;
create policy "Creator manage own co-ride session"
  on public.co_ride_sessions
  for update
  to authenticated
  using (creator_id = auth.uid())
  with check (creator_id = auth.uid());

-- Strict member RLS: never expose raw unshared member rows directly;
-- users only select/update their own membership row; peer visibility goes through redacted view!
drop policy if exists "Manage own co-ride membership" on public.co_ride_members;
create policy "Manage own co-ride membership"
  on public.co_ride_members
  for all
  to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

-- Redacted peer view enforcing explicit per-member consent flags
create or replace view public.co_ride_member_peers
with (security_barrier = true)
as
select
  m.id,
  m.session_id,
  m.user_id,
  m.display_name,
  m.arrival_status,
  case
    when m.user_id = auth.uid() or m.share_destination_with_peers
    then m.destination_label
    else 'Private destination (hidden)'
  end as destination_label,
  case
    when m.user_id = auth.uid() or m.share_live_location_with_peers
    then m.individual_journey_id
    else null
  end as shared_journey_id,
  m.share_destination_with_peers,
  m.share_live_location_with_peers,
  m.joined_at,
  m.left_at
from public.co_ride_members m
where m.left_at is null
  and public.is_active_coride_member(m.session_id);

revoke all on public.co_ride_member_peers from public, anon, authenticated;
grant select on public.co_ride_member_peers to authenticated;

drop policy if exists "Members read co-ride events" on public.co_ride_events;
create policy "Members read co-ride events"
  on public.co_ride_events
  for select
  to authenticated
  using (public.is_active_coride_member(session_id) or user_id = auth.uid());

create or replace function public.create_coride_session(
  p_title text,
  p_vehicle_plate text,
  p_invite_token_hash text,
  p_display_name text,
  p_destination_label text,
  p_journey_id text,
  p_share_dest boolean default false,
  p_share_loc boolean default false
)
returns public.co_ride_sessions
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_session public.co_ride_sessions%rowtype;
begin
  if v_uid is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  insert into public.co_ride_sessions (
    creator_id,
    title,
    vehicle_plate,
    invite_token_hash,
    invite_expires_at,
    expires_at
  ) values (
    v_uid,
    coalesce(nullif(trim(p_title), ''), 'Shared Ride'),
    nullif(trim(coalesce(p_vehicle_plate, '')), ''),
    p_invite_token_hash,
    now() + interval '20 minutes',
    now() + interval '6 hours'
  )
  returning * into v_session;

  insert into public.co_ride_members (
    session_id,
    user_id,
    display_name,
    individual_journey_id,
    destination_label,
    arrival_status,
    consent_given,
    share_destination_with_peers,
    share_live_location_with_peers
  ) values (
    v_session.id,
    v_uid,
    coalesce(nullif(trim(p_display_name), ''), 'Commuter'),
    p_journey_id,
    coalesce(nullif(trim(p_destination_label), ''), 'Destination'),
    'en_route',
    true,
    coalesce(p_share_dest, false),
    coalesce(p_share_loc, false)
  );

  insert into public.co_ride_events (session_id, user_id, event_type, event_metadata)
  values (v_session.id, v_uid, 'session_created', jsonb_build_object('title', v_session.title));

  return v_session;
end;
$$;

grant execute on function public.create_coride_session(text, text, text, text, text, text, boolean, boolean) to authenticated;

create or replace function public.join_coride_session(
  p_session_id uuid,
  p_invite_token_hash text,
  p_display_name text,
  p_destination_label text,
  p_journey_id text,
  p_consent boolean,
  p_share_dest boolean default false,
  p_share_loc boolean default false
)
returns public.co_ride_sessions
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_session public.co_ride_sessions%rowtype;
begin
  if v_uid is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  if not coalesce(p_consent, false) then
    raise exception 'Explicit consent required to join a shared ride' using errcode = '22023';
  end if;

  select *
  into v_session
  from public.co_ride_sessions
  where id = p_session_id
    and session_status = 'active'
    and expires_at > now()
    and invite_expires_at > now()
    and invite_token_hash = p_invite_token_hash;

  if not found then
    raise exception 'Invalid or expired Co-Ride invitation token' using errcode = '42501';
  end if;

  insert into public.co_ride_members (
    session_id,
    user_id,
    display_name,
    individual_journey_id,
    destination_label,
    arrival_status,
    consent_given,
    share_destination_with_peers,
    share_live_location_with_peers,
    left_at
  ) values (
    p_session_id,
    v_uid,
    coalesce(nullif(trim(p_display_name), ''), 'Passenger'),
    p_journey_id,
    coalesce(nullif(trim(p_destination_label), ''), 'Destination'),
    'en_route',
    true,
    coalesce(p_share_dest, false),
    coalesce(p_share_loc, false),
    null
  )
  on conflict (session_id, user_id) do update set
    individual_journey_id = excluded.individual_journey_id,
    destination_label = excluded.destination_label,
    arrival_status = 'en_route',
    consent_given = true,
    share_destination_with_peers = excluded.share_destination_with_peers,
    share_live_location_with_peers = excluded.share_live_location_with_peers,
    left_at = null;

  insert into public.co_ride_events (session_id, user_id, event_type, event_metadata)
  values (p_session_id, v_uid, 'member_joined', jsonb_build_object('displayName', p_display_name));

  return v_session;
end;
$$;

grant execute on function public.join_coride_session(uuid, text, text, text, text, boolean, boolean, boolean) to authenticated;

create or replace function public.update_coride_member_status(
  p_session_id uuid,
  p_action text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  if p_action = 'arrived' then
    update public.co_ride_members
    set arrival_status = 'arrived'
    where session_id = p_session_id and user_id = v_uid;

    insert into public.co_ride_events (session_id, user_id, event_type)
    values (p_session_id, v_uid, 'member_arrived');
  elsif p_action = 'leave' then
    update public.co_ride_members
    set arrival_status = 'left',
        left_at = now(),
        share_destination_with_peers = false,
        share_live_location_with_peers = false
    where session_id = p_session_id and user_id = v_uid;

    insert into public.co_ride_events (session_id, user_id, event_type)
    values (p_session_id, v_uid, 'member_left');
  else
    raise exception 'Unknown co-ride member action' using errcode = '22023';
  end if;
end;
$$;

grant execute on function public.update_coride_member_status(uuid, text) to authenticated;

commit;
