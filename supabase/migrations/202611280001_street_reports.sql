begin;
create schema if not exists wayora_private;
revoke all on schema wayora_private from public,anon,authenticated;
create table wayora_private.moderators(user_id uuid primary key references auth.users(id) on delete cascade);
create table wayora_private.report_settings(valid_for interval not null check(valid_for>interval '0'));
insert into wayora_private.report_settings values(interval '30 days');
create table public.street_reports(
 id uuid primary key default gen_random_uuid(),
 reporter_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
 category text not null check(category in ('lighting','footpath','sidewalk','road','construction','signal','other')),
 description text not null check(length(trim(description)) between 8 and 400),
 longitude double precision not null check(longitude between -180 and 180),
 latitude double precision not null check(latitude between -90 and 90),
 photo_path text unique check(photo_path is null or photo_path ~ '^[0-9a-f-]{36}[.]jpg$'),
 photo_approved boolean not null default false,
 status text not null default 'pending_review' check(status in ('pending_review','verified','resolved','rejected')),
 created_at timestamptz not null default now(), updated_at timestamptz not null default now(),expires_at timestamptz
);
create index street_reports_visible on public.street_reports(status,expires_at);
create table wayora_private.report_actions(id bigint generated always as identity primary key, report_id uuid not null references public.street_reports on delete cascade, moderator_id uuid not null, status text not null, changed_at timestamptz not null default now());
alter table public.street_reports enable row level security;
revoke all on public.street_reports from public,anon,authenticated;
create function public.wayora_moderator() returns boolean language sql stable security definer set search_path='' as $$
select exists(select from wayora_private.moderators where user_id=auth.uid())
$$;
revoke all on function public.wayora_moderator() from public;
grant execute on function public.wayora_moderator() to authenticated;
grant select(id,category,description,longitude,latitude,photo_path,photo_approved,status,created_at,updated_at,expires_at) on public.street_reports to authenticated;
create policy review_or_own on public.street_reports for select to authenticated using(reporter_id=auth.uid() or public.wayora_moderator());
grant insert(category,description,longitude,latitude,photo_path) on public.street_reports to authenticated;
create policy submit_own on public.street_reports for insert to authenticated with check(reporter_id=auth.uid() and status='pending_review' and not photo_approved and (photo_path is null or exists(select from storage.objects o where o.bucket_id='wayora-report-photos' and o.name=photo_path and o.owner_id=auth.uid()::text)));
create view public.verified_street_reports with(security_barrier=true) as select id,category,description,longitude,latitude,status,created_at,updated_at,expires_at,case when photo_approved then photo_path end as photo_path from public.street_reports where status='verified' and expires_at>now();
revoke all on public.verified_street_reports from public,anon,authenticated;
grant select on public.verified_street_reports to anon,authenticated;
create function public.moderate_street_report(report uuid,decision text,approve_photo boolean default false) returns void language plpgsql security definer set search_path='' as $$
begin
 if not public.wayora_moderator() then raise exception 'Moderator access required' using errcode='42501'; end if;
 update public.street_reports set status=decision,updated_at=now(),photo_approved=(decision='verified' and approve_photo and photo_path is not null),expires_at=case when decision='verified' then now()+(select valid_for from wayora_private.report_settings) end
 where id=report and ((status='pending_review' and decision in ('verified','rejected','resolved')) or (status='verified' and decision in ('resolved','rejected','verified')));
 if not found then raise exception 'Report has changed or is unavailable';end if;
 insert into wayora_private.report_actions(report_id,moderator_id,status) values(report,auth.uid(),decision);
end $$;
revoke all on function public.moderate_street_report(uuid,text,boolean) from public;
grant execute on function public.moderate_street_report(uuid,text,boolean) to authenticated;
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types) values('wayora-report-photos','wayora-report-photos',false,2097152,array['image/jpeg']);
create policy wayora_upload on storage.objects for insert to authenticated with check(bucket_id='wayora-report-photos' and owner_id=auth.uid()::text and name ~ '^[0-9a-f-]{36}[.]jpg$');
create policy wayora_review_photos on storage.objects for select to authenticated using(bucket_id='wayora-report-photos' and (owner_id=auth.uid()::text or public.wayora_moderator()));
commit;
