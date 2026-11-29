begin;

-- Enable PostGIS for fast spatial bounding-box and route-corridor queries
create extension if not exists postgis with schema extensions;

create schema if not exists wayora_private;
revoke all on schema wayora_private from public, anon, authenticated;

-- ─── 1. Overture Maps + Enriched Places Catalog ─────────────────────────────
create table if not exists public.places_catalog (
  id text primary key,
  source text not null check (source in ('overture', 'osm', 'google', 'community')),
  name text not null,
  category text not null default '',
  display_group text not null check (
    display_group in ('large', 'retail', 'food', 'clinic', 'hospital', 'support', 'transport', 'fuel')
  ),
  place_group text not null check (
    place_group in ('activity', 'clinic', 'hospital', 'support', 'transport', 'fuel')
  ),
  address text not null default '',
  opening_hours text not null default '',
  google_place_id text,
  google_rating double precision,
  google_review_count integer,
  google_periods jsonb,
  google_weekday_descriptions text[],
  longitude double precision not null check (longitude between -180 and 180),
  latitude double precision not null check (latitude between -90 and 90),
  geom extensions.geography(Point, 4326) generated always as (
    extensions.st_setsrid(extensions.st_makepoint(longitude, latitude), 4326)::extensions.geography
  ) stored,
  updated_at timestamptz not null default now()
);

create index if not exists places_catalog_geom_idx
  on public.places_catalog using gist (geom);

create index if not exists places_catalog_group_idx
  on public.places_catalog (display_group);

alter table public.places_catalog enable row level security;
revoke all on public.places_catalog from public, anon, authenticated;
grant select on public.places_catalog to anon, authenticated;

drop policy if exists public_read_places_catalog on public.places_catalog;
create policy public_read_places_catalog
  on public.places_catalog
  for select
  to anon, authenticated
  using (true);

-- Fast viewport bounding-box query (<30 ms)
create or replace function public.places_in_bbox(
  west double precision,
  south double precision,
  east double precision,
  north double precision,
  max_rows integer default 1500
)
returns table (
  id text,
  source text,
  name text,
  category text,
  display_group text,
  place_group text,
  address text,
  opening_hours text,
  google_place_id text,
  google_rating double precision,
  google_review_count integer,
  google_periods jsonb,
  google_weekday_descriptions text[],
  longitude double precision,
  latitude double precision
)
language sql
stable
security definer
set search_path = public, extensions
as $$
  select
    p.id,
    p.source,
    p.name,
    p.category,
    p.display_group,
    p.place_group,
    p.address,
    p.opening_hours,
    p.google_place_id,
    p.google_rating,
    p.google_review_count,
    p.google_periods,
    p.google_weekday_descriptions,
    p.longitude,
    p.latitude
  from public.places_catalog p
  where p.geom::geometry && st_makeenvelope(west, south, east, north, 4326)
  limit greatest(1, least(coalesce(max_rows, 1500), 3000));
$$;

revoke all on function public.places_in_bbox(double precision, double precision, double precision, double precision, integer) from public;
grant execute on function public.places_in_bbox(double precision, double precision, double precision, double precision, integer) to anon, authenticated;

-- Fast route-corridor query using PostGIS ST_DWithin
create or replace function public.places_along_route(
  route_wkt text,
  buffer_metres double precision default 300,
  max_rows integer default 2500
)
returns table (
  id text,
  source text,
  name text,
  category text,
  display_group text,
  place_group text,
  address text,
  opening_hours text,
  google_place_id text,
  google_rating double precision,
  google_review_count integer,
  google_periods jsonb,
  google_weekday_descriptions text[],
  longitude double precision,
  latitude double precision,
  distance_metres double precision
)
language sql
stable
security definer
set search_path = public, extensions
as $$
  with route_line as (
    select st_geogfromtext(route_wkt) as geog
  )
  select
    p.id,
    p.source,
    p.name,
    p.category,
    p.display_group,
    p.place_group,
    p.address,
    p.opening_hours,
    p.google_place_id,
    p.google_rating,
    p.google_review_count,
    p.google_periods,
    p.google_weekday_descriptions,
    p.longitude,
    p.latitude,
    st_distance(p.geom, r.geog) as distance_metres
  from public.places_catalog p
  cross join route_line r
  where st_dwithin(p.geom, r.geog, greatest(50, least(coalesce(buffer_metres, 300), 1000)))
  order by distance_metres asc
  limit greatest(1, least(coalesce(max_rows, 2500), 5000));
$$;

revoke all on function public.places_along_route(text, double precision, integer) from public;
grant execute on function public.places_along_route(text, double precision, integer) to anon, authenticated;

-- ─── 2. Shared Backend API Response Cache (Step 3) ──────────────────────────
create table if not exists wayora_private.api_cache (
  cache_key text primary key,
  provider text not null check (provider in ('geoapify', 'google')),
  payload jsonb not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);

create index if not exists api_cache_expires_idx
  on wayora_private.api_cache (expires_at);

alter table wayora_private.api_cache enable row level security;

commit;
