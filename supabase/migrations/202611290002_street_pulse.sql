begin;
create schema if not exists wayora_private;
revoke all on schema wayora_private from public, anon, authenticated;
create table wayora_private.pulse_observations (
  contributor uuid not null references auth.users(id) on delete cascade,
  segment text not null,
  bucket timestamptz not null,
  activity smallint not null check(activity between 1 and 3),
  primary key(contributor,segment,bucket)
);
create index pulse_observation_bucket on wayora_private.pulse_observations(bucket);
alter table wayora_private.pulse_observations enable row level security;
create table public.street_pulse (
  segment text primary key,
  activity smallint not null check(activity between 1 and 3),
  updated_at timestamptz not null,
  expires_at timestamptz not null
);
alter table public.street_pulse enable row level security;
revoke all on public.street_pulse from public,anon,authenticated;
grant select on public.street_pulse to anon,authenticated;
create policy fresh_pulse on public.street_pulse for select to anon,authenticated using(expires_at>now());
alter publication supabase_realtime add table public.street_pulse;

create function public.share_street_pulse(cell_x integer,cell_y integer,direction integer,observed integer)
returns void language plpgsql security definer set search_path='' as $$
declare
 actor uuid := auth.uid();
 segment_key text := cell_x::text || ':' || cell_y::text || ':' || direction::text;
 now_at timestamptz := statement_timestamp();
 bucket_at timestamptz;
 confidence_expiry timestamptz;
 median_activity smallint;
begin
 if actor is null then raise exception 'Sign in to share an observation' using errcode='42501'; end if;
 if cell_x is null or cell_y is null or direction is null or observed is null or
    cell_x not between 67000 and 98000 or cell_y not between 6000 and 38000 or
    direction not between 0 and 3 or observed not between 1 and 3 then
    raise exception 'Select a valid route section and activity category';
 end if;
 bucket_at := date_bin(interval '15 minutes',now_at,timestamptz '2000-01-01 00:00:00+00');
 perform pg_advisory_xact_lock(1,hashtext(actor::text));
 perform pg_advisory_xact_lock(2,hashtext(segment_key));
 delete from wayora_private.pulse_observations where bucket <= now_at-interval '30 minutes';
 if (select count(*) from wayora_private.pulse_observations where contributor=actor and bucket=bucket_at)>=3 then
   raise exception 'Observation limit reached for this window';
 end if;
 insert into wayora_private.pulse_observations values(actor,segment_key,bucket_at,observed)
 on conflict do nothing;
 if not found then raise exception 'You already shared an observation here in this window'; end if;
 with latest as (
   select distinct on (contributor) activity,bucket from wayora_private.pulse_observations
   where segment=segment_key and bucket>now_at-interval '30 minutes'
   order by contributor,bucket desc
 )
 select round(percentile_cont(.5) within group(order by activity))::smallint,
        min(bucket)+interval '30 minutes'
 into median_activity,confidence_expiry from latest having count(*)>=5;
 if confidence_expiry is not null then
   insert into public.street_pulse values(segment_key,median_activity,now_at,confidence_expiry)
   on conflict(segment) do update set activity=excluded.activity,updated_at=excluded.updated_at,expires_at=excluded.expires_at;
 end if;
end $$;
revoke all on function public.share_street_pulse(integer,integer,integer,integer) from public,anon;
grant execute on function public.share_street_pulse(integer,integer,integer,integer) to authenticated;
do $$
begin
 if exists(select from pg_extension where extname='pg_cron') then
   perform cron.schedule('wayora-expire-street-pulse','*/5 * * * *',
   'delete from wayora_private.pulse_observations where bucket<=now()-interval ''30 minutes''; delete from public.street_pulse where expires_at<=now();');
 end if;
end $$;
commit;
