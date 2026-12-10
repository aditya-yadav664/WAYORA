-- Ensure role-level table privileges match RLS policies across all 6 new WAYORA systems
begin;

grant usage on schema public to anon, authenticated;

-- Phase 1: Environmental Hazards
grant select on public.hazard_observations to anon, authenticated;
grant insert, update on public.hazard_observations to authenticated;
grant select, insert, update on public.hazard_corroborations to authenticated;

-- Phase 2: SafeTrack Resilience & Incident Timeline Vault
grant select on public.safetrack_journeys to anon, authenticated;
grant insert, update, delete on public.safetrack_journeys to authenticated;
grant select, insert, update, delete on public.incident_timeline_events to authenticated;

-- Phase 3: Vehicle Journey Verification
grant select on public.vehicle_journey_verifications to anon, authenticated;
grant insert, update, delete on public.vehicle_journey_verifications to authenticated;

-- Phase 4: Acoustic Street Activity Intelligence
grant select on public.acoustic_segment_observations to anon, authenticated;
grant select, insert on public.acoustic_session_submissions to authenticated;

-- Phase 5: Two-Wheeler Road Condition Intelligence
grant select on public.road_condition_anomalies to anon, authenticated;
grant select, insert on public.road_anomaly_sessions to authenticated;

-- Phase 6: Co-Ride Protection
grant select, update on public.co_ride_sessions to authenticated;
grant select, insert, update, delete on public.co_ride_members to authenticated;
grant select on public.co_ride_events to authenticated;
grant select on public.co_ride_member_peers to authenticated;

commit;
