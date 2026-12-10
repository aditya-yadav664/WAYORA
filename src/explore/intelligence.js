/**
 * WAYORA Unified Observation & Intelligence Pipeline (System 7).
 * Normalizes observations across all intelligence sources (environmental hazards,
 * road-condition anomalies, acoustic street activity) and applies a single
 * non-duplicating score adjustment to the Passing-Time Street Activity Score.
 */

export const OBSERVATION_SOURCES = {
  USER_REPORT: "user_report",
  SENSOR_CORROBORATED: "sensor_corroborated",
  ACOUSTIC_AGGREGATED: "acoustic_aggregated",
  WEATHER_ELEVATION_SCREENING: "weather_elevation_screening",
  MODERATOR_VERIFIED: "moderator_verified",
};

/**
 * Standardizes any observation into the common schema required across routing & UI.
 */
export function normalizeObservation(raw) {
  return {
    id: raw.id || `obs-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    kind: raw.kind || "hazard",
    category: raw.category || raw.hazard_type || raw.sound_category || "unknown",
    source: raw.source || OBSERVATION_SOURCES.USER_REPORT,
    timestamp: raw.timestamp || raw.observed_at || new Date().toISOString(),
    geographicAccuracyM: Number.isFinite(raw.geographicAccuracyM) ? raw.geographicAccuracyM : 35,
    confidence: Math.max(0, Math.min(1, Number(raw.confidence ?? raw.confidence_score ?? 0.5))),
    verificationStatus: raw.verificationStatus || raw.verification_status || "reported",
    expiry: raw.expiry || raw.expires_at || null,
    relevantTravelModes: Array.isArray(raw.relevantTravelModes || raw.affected_modes)
      ? raw.relevantTravelModes || raw.affected_modes
      : ["walk", "scooter", "car", "bus"],
    coords:
      Array.isArray(raw.coords) && raw.coords.length >= 2
        ? raw.coords
        : Number.isFinite(raw.longitude) && Number.isFinite(raw.latitude)
          ? [raw.longitude, raw.latitude]
          : null,
  };
}

/**
 * Combines Environmental Hazards, Passive Road-Condition Anomalies, and
 * Acoustic Street Activity into one bounded, non-double-counted score modifier.
 */
export function computeUnifiedIntelligenceAdjustment({
  hazardResult = null,
  roadAnomalyResult = null,
  acousticResult = null,
  mode = "walk",
} = {}) {
  let delta = 0;
  const explanations = [];
  const signals = {
    hazardsCount: hazardResult?.matchedHazards?.length || 0,
    anomaliesCount: roadAnomalyResult?.matchedAnomalies?.length || 0,
    acousticSegments: acousticResult?.evaluatedSegments || 0,
  };

  // 1. Environmental hazard penalty (avoid double-counting potholes already matched by hazards)
  const hazardPotholeCells = new Set(
    (hazardResult?.matchedHazards || [])
      .filter((h) => h.hazard_type === "pothole" && Number.isFinite(h.latitude))
      .map((h) => `${Math.round(h.latitude * 1200)}_${Math.round(h.longitude * 1200)}`),
  );

  if (hazardResult?.hazardPenalty > 0) {
    delta -= hazardResult.hazardPenalty;
    if (Array.isArray(hazardResult.explanations)) {
      explanations.push(...hazardResult.explanations);
    }
  }

  // 2. Corroborated Two-Wheeler Road Anomalies (only non-duplicate cells, weighted higher for scooter/walk)
  if (roadAnomalyResult?.matchedAnomalies?.length) {
    let anomalyPenalty = 0;
    for (const a of roadAnomalyResult.matchedAnomalies) {
      const cell = `${Math.round(a.latitude * 1200)}_${Math.round(a.longitude * 1200)}`;
      if (hazardPotholeCells.has(cell)) continue; // prevent double-counting same pothole incident
      const base = a.anomaly_type === "pothole" ? 2.5 : a.anomaly_type === "rough_road" ? 2 : 1;
      const modeMult = mode === "motorcycle" || mode === "scooter" ? 1.4 : mode === "walk" ? 0.7 : 0.9;
      anomalyPenalty += base * modeMult * Math.max(0.3, a.confidence_score || 0.6);
    }
    const cappedAnomaly = Math.min(10, Math.round(anomalyPenalty));
    if (cappedAnomaly > 0) {
      delta -= cappedAnomaly;
      explanations.push(
        `${roadAnomalyResult.matchedAnomalies.length} corroborated road-condition segment(s) matched`,
      );
    }
  }

  // 3. Acoustic Street Activity supporting signal (strictly bounded ±4 pts; never equates noise with safety)
  if (acousticResult && acousticResult.evaluatedSegments > 0 && acousticResult.confidence >= 0.45) {
    // Only give mild supportive context when moderate human/traffic activity is corroborated at night
    const adj = Math.max(-3, Math.min(4, Math.round(acousticResult.scoreDelta || 0)));
    if (adj !== 0) {
      delta += adj;
      if (acousticResult.summaryNote) explanations.push(acousticResult.summaryNote);
    }
  }

  return {
    delta: Math.max(-32, Math.min(6, Math.round(delta))),
    severeWarning: Boolean(hazardResult?.hasSevereVerifiedExclusion),
    explanations,
    signals,
  };
}
