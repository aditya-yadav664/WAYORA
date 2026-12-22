import { DateTime } from "luxon";
import { supabase } from "../supabase.js";

export const ACOUSTIC_CATEGORIES = {
  quiet_ambient: "Quiet ambient environment",
  light_traffic: "Light traffic",
  moderate_traffic: "Moderate traffic",
  heavy_traffic: "Heavy traffic",
  construction_activity: "Construction activity",
  general_crowd: "General crowd ambience",
  unusually_loud: "Unusually loud environmental activity",
};

export const ACOUSTIC_BAND_COLORS = {
  low: "#38bdf8",
  moderate: "#a3e635",
  high: "#f59e0b",
  insufficient: "#475569",
};

export const ACOUSTIC_BAND_LABELS = {
  low: "Low Acoustic Activity",
  moderate: "Moderate Acoustic Activity",
  high: "High Acoustic Activity",
  insufficient: "Insufficient Data",
};

export const TIME_WINDOW_LABELS = {
  evening: "Evening (5:00–8:30 PM)",
  late_evening: "Late Evening (8:30–11:00 PM)",
  night: "Night (11:00 PM–3:30 AM)",
  early_morning: "Early Morning (3:30–6:30 AM)",
};

export function resolveAcousticTimeWindow(passMs = Date.now()) {
  const local = DateTime.fromMillis(passMs, { zone: "Asia/Kolkata" });
  const mins = local.hour * 60 + local.minute;
  if (mins >= 17 * 60 && mins < 20 * 60 + 30) return "evening";
  if (mins >= 20 * 60 + 30 && mins < 23 * 60) return "late_evening";
  if (mins >= 23 * 60 || mins < 3 * 60 + 30) return "night";
  return "early_morning";
}

export function classifyActivityVisualBand(obs) {
  if (!obs) return "insufficient";
  const count = Number(obs.observation_count || 0);
  const sessions = Number(obs.contributing_sessions || 1);
  const conf = Number(obs.confidence || 0);
  // Require minimum corroboration & confidence before displaying as confirmed
  if (conf < 0.55 || count < 2) return "insufficient";

  const band = obs.sound_level_band || "moderate";
  if (band === "quiet") return "low";
  if (band === "moderate") return "moderate";
  return sessions >= 1 ? "high" : "moderate";
}

export function buildSegmentKey(lon, lat) {
  return `seg_${Math.round(lat * 350)}_${Math.round(lon * 350)}`;
}

export function hasNativeAcousticSensing() {
  return (
    typeof window !== "undefined" &&
    typeof window.WayoraNative?.startAcousticSensing === "function"
  );
}

export async function fetchAcousticObservations(timeWindow = "late_evening", signal) {
  if (!supabase) return { rows: [], error: "Supabase unavailable" };
  try {
    let query = supabase
      .from("acoustic_segment_observations")
      .select("*")
      .eq("time_window", timeWindow)
      .gt("expires_at", new Date().toISOString())
      .order("last_observed_at", { ascending: false })
      .limit(250);
    if (signal) query = query.abortSignal(AbortSignal.any([signal, AbortSignal.timeout(8000)]));
    const { data, error } = await query;
    if (error) return { rows: [], error: error.message };
    return { rows: Array.isArray(data) ? data : [], error: "" };
  } catch (err) {
    return { rows: [], error: err?.message || "Failed to fetch acoustic segments" };
  }
}

/** Fetches active (non-expired) acoustic observations across ALL time windows as a fallback for Wavy. */
export async function fetchAllActiveAcousticObservations(signal) {
  if (!supabase) return { rows: [], error: "Supabase unavailable" };
  try {
    let query = supabase
      .from("acoustic_segment_observations")
      .select("*")
      .gt("expires_at", new Date().toISOString())
      .order("last_observed_at", { ascending: false })
      .limit(300);
    if (signal) query = query.abortSignal(AbortSignal.any([signal, AbortSignal.timeout(8000)]));
    const { data, error } = await query;
    if (error) return { rows: [], error: error.message };
    return { rows: Array.isArray(data) ? data : [], error: "" };
  } catch (err) {
    return { rows: [], error: err?.message || "Failed to fetch all acoustic segments" };
  }
}

export async function submitAggregatedAcousticObservation({
  coords,
  segmentCoords = null,
  soundCategory,
  confidence,
  soundLevelBand,
  passMs = Date.now(),
  sourceType = "ondevice_dsp",
  sessionToken = "",
}) {
  if (!supabase || !Array.isArray(coords) || coords.length < 2) return null;
  if (Number(confidence) < 0.50) return null; // drop unreliable observations

  const segmentId = buildSegmentKey(coords[0], coords[1]);
  const timeWindow = resolveAcousticTimeWindow(passMs);
  const { data, error } = await supabase.rpc("submit_acoustic_segment_metadata", {
    p_segment_id: segmentId,
    p_center_lat: Number(coords[1].toFixed(4)),
    p_center_lon: Number(coords[0].toFixed(4)),
    p_segment_coords: segmentCoords,
    p_sound_category: soundCategory,
    p_confidence: Number(confidence),
    p_sound_level_band: soundLevelBand || "moderate",
    p_time_window: timeWindow,
    p_source_type: sourceType,
    p_session_token: sessionToken || `sess-${Date.now().toString(36)}`,
  });
  if (error) throw new Error(error.message);
  return data;
}

/**
 * Evaluates acoustic observations along a route at predicted passing time windows.
 * Explicitly NEVER equates noise with safety: quiet is not flagged dangerous,
 * and unusually loud/construction noise does NOT inflate scores.
 */
export function evaluateAcousticRouteSupport({
  route,
  observations = [],
  startMs = Date.now(),
  nowMs = Date.now(),
}) {
  const line = route?.line?.coordinates;
  if (!Array.isArray(line) || !line.length || !observations.length) {
    return {
      evaluatedSegments: 0,
      confidence: 0,
      scoreDelta: 0,
      summaryNote: "",
    };
  }

  const targetWindow = resolveAcousticTimeWindow(startMs + ((Number(route.time) || 600) * 500));
  const segSet = new Set();
  const stride = Math.max(1, Math.floor(line.length / 40));
  for (let i = 0; i < line.length; i += stride) {
    segSet.add(buildSegmentKey(line[i][0], line[i][1]));
  }

  const matched = observations.filter((o) => {
    if (!o || o.time_window !== targetWindow) return false;
    if (o.expires_at && Date.parse(o.expires_at) <= nowMs) return false;
    if (!segSet.has(o.segment_id)) return false;
    return classifyActivityVisualBand(o) !== "insufficient";
  });

  if (!matched.length) {
    return { evaluatedSegments: 0, confidence: 0, scoreDelta: 0, summaryNote: "" };
  }

  let avgConf = 0;
  let supportiveCount = 0;
  let loudAnomalyCount = 0;
  for (const m of matched) {
    avgConf += Number(m.confidence || 0.6);
    if (["moderate_traffic", "light_traffic", "general_crowd"].includes(m.sound_category)) {
      supportiveCount++;
    } else if (["construction_activity", "unusually_loud"].includes(m.sound_category)) {
      loudAnomalyCount++;
    }
  }
  avgConf /= matched.length;

  let scoreDelta = 0;
  if (supportiveCount >= 1 && loudAnomalyCount === 0) {
    scoreDelta = Math.min(3, supportiveCount); // capped gently at +3 pts
  } else if (loudAnomalyCount >= 2) {
    scoreDelta = -1; // construction / harsh noise mild disruption note
  }

  return {
    evaluatedSegments: matched.length,
    confidence: Math.round(avgConf * 100) / 100,
    scoreDelta,
    summaryNote:
      scoreDelta > 0
        ? `Acoustic ambience corroborates steady street activity on ${supportiveCount} segment(s) (${TIME_WINDOW_LABELS[targetWindow]})`
        : loudAnomalyCount >= 2
          ? `Acoustic observations note elevated construction/loud activity nearby`
          : "",
  };
}

/**
 * Computes classifier validation metrics across labeled urban environment frames
 * (confidence mean, false positive rate, false negative rate, stability).
 */
export function evaluateClassifierValidationMetrics(labeledSamples = []) {
  if (!labeledSamples.length) {
    return { total: 0, meanConfidence: 0, accuracy: 0, falsePositiveRate: 0, stabilityPct: 0 };
  }
  let correct = 0;
  let falsePosActive = 0;
  let falseNegActive = 0;
  let quietTotal = 0;
  let activeTotal = 0;
  let stableTransitions = 0;
  let confSum = 0;

  for (let i = 0; i < labeledSamples.length; i++) {
    const s = labeledSamples[i];
    confSum += Number(s.confidence || 0);
    if (s.predicted === s.expected) correct++;
    if (s.expected === "quiet_ambient") {
      quietTotal++;
      if (s.predicted !== "quiet_ambient") falsePosActive++;
    } else {
      activeTotal++;
      if (s.predicted === "quiet_ambient") falseNegActive++;
    }
    if (i > 0 && labeledSamples[i].expected === labeledSamples[i - 1].expected) {
      if (labeledSamples[i].predicted === labeledSamples[i - 1].predicted) {
        stableTransitions++;
      }
    }
  }

  const samePairs = Math.max(
    1,
    labeledSamples.slice(1).filter((s, idx) => s.expected === labeledSamples[idx].expected).length,
  );
  return {
    total: labeledSamples.length,
    meanConfidence: Math.round((confSum / labeledSamples.length) * 1000) / 1000,
    accuracy: Math.round((correct / labeledSamples.length) * 1000) / 1000,
    falsePositiveRate: quietTotal ? Math.round((falsePosActive / quietTotal) * 1000) / 1000 : 0,
    falseNegativeRate: activeTotal ? Math.round((falseNegActive / activeTotal) * 1000) / 1000 : 0,
    stabilityPct: Math.round((stableTransitions / samePairs) * 100),
  };
}
