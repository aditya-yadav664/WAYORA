begin;
create table public.place_suggestions (
 id uuid primary key default gen_random_uuid(),
 reporter_id uuid not null references auth.users(id) default auth.uid(),
 name text not null check (length(trim(name)) between 2 and 120),
 category text not null check (category in ('large','retail','food','clinic','hospital','support','transport','fuel')),
 longitude double precision not null check (longitude between -180 and 180),
 latitude double precision not null check (latitude between -90 and 90),
 notes text not null default '' check (length(notes)<=400),
 status text not null default 'pending_review' check (status in ('pending_review','reviewed','rejected')),
 created_at timestamptz not null default now()
);
alter table public.place_suggestions enable row level security;
revoke all on public.place_suggestions from public,anon,authenticated;
grant insert(name,category,longitude,latitude,notes) on public.place_suggestions to authenticated;
create policy submit_own_suggestion on public.place_suggestions for insert to authenticated
 with check(reporter_id=auth.uid() and status='pending_review');
commit;
