import { supabase } from "../supabase.js";
import { haversineMetres } from "./navigation.js";

export const ANOMALY_LABELS = {
  pothole: "Corroborated Pothole",
  rough_road: "Rough Road Surface",
  speed_breaker: "Speed Breaker",
  vibration_spike: "Sudden Vibration Anomaly",
};

export function buildRoadSegmentKey(lon, lat) {
  // ~45m geographic grid cell for consistent cross-rider aggregation
  return `road_${Math.round(lat * 2200)}_${Math.round(lon * 2200)}`;
}

/**
 * Fetches ONLY sufficiently corroborated non-expired road anomalies from Supabase.
 * Single uncorroborated vibrations stay 'candidate' and are never shown on MapLibre.
 */
export async function fetchCorroboratedRoadAnomalies(signal) {
  if (!supabase) return { rows: [], error: "Supabase unavailable" };
  try {
    let query = supabase
      .from("road_condition_anomalies")
      .select("*")
      .eq("status", "corroborated")
      .gt("expires_at", new Date().toISOString())
      .order("last_observed_at", { ascending: false })
      .limit(250);
    if (signal) query = query.abortSignal(AbortSignal.any([signal, AbortSignal.timeout(8000)]));
    const { data, error } = await query;
    if (error) return { rows: [], error: error.message };
    return { rows: Array.isArray(data) ? data : [], error: "" };
  } catch (err) {
    return { rows: [], error: err?.message || "Could not load road anomalies" };
  }
}

export async function submitRoadAnomalyCandidate({
  coords,
  anomalyType,
  peakG = 1.0,
  journeyToken = "",
}) {
  if (!supabase || !Array.isArray(coords) || coords.length < 2) return null;
  const segKey = buildRoadSegmentKey(coords[0], coords[1]);
  const { data, error } = await supabase.rpc("submit_road_anomaly_candidate", {
    p_segment_key: segKey,
    p_anomaly_type: anomalyType,
    p_latitude: Number(coords[1].toFixed(5)),
    p_longitude: Number(coords[0].toFixed(5)),
    p_peak_g: Number(peakG) || 1.0,
    p_journey_token: journeyToken || `ride-${Date.now().toString(36)}`,
  });
  if (error) throw new Error(error.message);
  return data;
}

/**
 * Pure transparent rule-based candidate detector & phone-handling false-positive filter
 * (mirrors RoadConditionSensorManager logic cleanly for deterministic validation).
 */
export function evaluateRoadSensorCandidate({ deltaG, gyroRadS = 0, sustainedCount = 0 }) {
  if (!Number.isFinite(deltaG) || Math.abs(gyroRadS) > 1.65) {
    return { candidate: false, reason: "phone_handling_filtered", type: null };
  }
  if (deltaG > 1.45) return { candidate: true, type: "pothole", reason: "sharp_vertical_spike" };
  if (deltaG > 0.85) return { candidate: true, type: "speed_breaker", reason: "moderate_bump" };
  if (sustainedCount >= 8 && deltaG >= 0.42) {
    return { candidate: true, type: "rough_road", reason: "sustained_surface_roughness" };
  }
  return { candidate: false, reason: "normal_riding", type: null };
}

/**
 * Groups candidate observations across independent journeys in memory or route evaluation,
 * requiring >= 2 distinct journeys before promoting an anomaly as corroborated.
 */
export function corroborateRoadCandidates(candidates = []) {
  const bySegment = new Map();
  for (const c of candidates) {
    if (!c || !Number.isFinite(c.lat) || !Number.isFinite(c.lon)) continue;
    const key = `${buildRoadSegmentKey(c.lon, c.lat)}:${c.type}`;
    const existing = bySegment.get(key) || {
      segment_key: buildRoadSegmentKey(c.lon, c.lat),
      anomaly_type: c.type,
      latitude: c.lat,
      longitude: c.lon,
      journeys: new Set(),
      count: 0,
      maxPeakG: 0,
      last_observed_at: c.ts || new Date().toISOString(),
    };
    existing.count++;
    if (c.journeyId) existing.journeys.add(c.journeyId);
    existing.maxPeakG = Math.max(existing.maxPeakG, Number(c.peakG || 1));
    bySegment.set(key, existing);
  }
  return [...bySegment.values()].map((seg) => ({
    ...seg,
    distinct_journeys: seg.journeys.size,
    status: seg.journeys.size >= 2 ? "corroborated" : "candidate",
    confidence_score: Math.min(0.95, 0.3 + seg.journeys.size * 0.25),
    affected_modes: seg.anomaly_type === "speed_breaker" ? ["scooter", "car", "bus"] : ["scooter", "car"],
  }));
}

export function matchRoadAnomaliesToRoute(route, anomalies = [], nowMs = Date.now()) {
  const line = route?.line?.coordinates;
  if (!Array.isArray(line) || !line.length || !anomalies.length) {
    return { matchedAnomalies: [] };
  }
  const stride = Math.max(1, Math.floor(line.length / 75));
  const matchedAnomalies = [];
  for (const a of anomalies) {
    if (a.status !== "corroborated") continue;
    if (a.expires_at && Date.parse(a.expires_at) <= nowMs) continue;
    for (let i = 0; i < line.length; i += stride) {
      if (haversineMetres([a.longitude, a.latitude], line[i]) <= 55) {
        matchedAnomalies.push(a);
        break;
      }
    }
  }
  return { matchedAnomalies };
}
