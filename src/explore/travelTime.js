import { DateTime } from "luxon";

const ZONE = "Asia/Kolkata";

const SPEED_PROFILE_MS = {
  peak: {
    drive: { trunk: 5.6, primary: 4.3, secondary: 3.5, local: 2.7, turnSec: 18 },
    motorcycle: { trunk: 7.4, primary: 6.0, secondary: 5.0, local: 3.9, turnSec: 10 },
    walk: { trunk: 1.25, primary: 1.25, secondary: 1.28, local: 1.3, turnSec: 4 },
  },
  moderate: {
    drive: { trunk: 7.4, primary: 5.8, secondary: 4.8, local: 3.6, turnSec: 12 },
    motorcycle: { trunk: 9.2, primary: 7.4, secondary: 6.3, local: 4.9, turnSec: 7 },
    walk: { trunk: 1.3, primary: 1.3, secondary: 1.3, local: 1.32, turnSec: 3 },
  },
  night: {
    drive: { trunk: 10.6, primary: 8.4, secondary: 7.0, local: 5.2, turnSec: 6 },
    motorcycle: { trunk: 11.0, primary: 8.9, secondary: 7.3, local: 5.6, turnSec: 4 },
    walk: { trunk: 1.32, primary: 1.32, secondary: 1.32, local: 1.34, turnSec: 2 },
  },
};

/**
 * Classifies an IST timestamp into Bengaluru traffic regimes (`peak`, `moderate`, `night`).
 */
export function getIstTrafficRegime(startMs = Date.now()) {
  const dt = DateTime.fromMillis(Number.isFinite(startMs) ? startMs : Date.now(), { zone: ZONE });
  const mins = dt.hour * 60 + dt.minute;
  const isSunday = dt.weekday === 7;
  if (mins >= 22 * 60 + 45 || mins < 7 * 60 + 30) return "night";
  if ((!isSunday && mins >= 8 * 60 + 30 && mins < 11 * 60 + 15) || (mins >= 17 * 60 + 30 && mins < 21 * 60 + 15)) {
    return "peak";
  }
  return "moderate";
}

function classifyRoadSpeedKey(roadClass = "") {
  const rc = String(roadClass || "").toLowerCase();
  if (rc === "motorway" || rc === "trunk" || rc.includes("link") && rc.includes("trunk")) return "trunk";
  if (rc === "primary" || rc === "primary_link") return "primary";
  if (rc === "secondary" || rc === "tertiary" || rc === "secondary_link" || rc === "tertiary_link") {
    return "secondary";
  }
  return "local";
}

function isJunctionTurn(step) {
  const type = step?.instruction?.type || "";
  return /^(?:Slight|Sharp|Uturn|Ramp|Exit|Stay)?(?:Right|Left)$|^RoundaboutEnter$/i.test(type);
}

/**
 * Proportionally scales per-step `time` values so their sum matches `targetTotalSec`
 * (keeping place passing-time evaluation synced with traffic-adjusted ETAs).
 */
export function scaleStepsDuration(steps = [], targetTotalSec = 0) {
  if (!Array.isArray(steps) || !steps.length || !(targetTotalSec > 0)) return steps;
  const currentSum = steps.reduce((sum, s) => sum + (Number.isFinite(s?.time) ? s.time : 0), 0);
  if (currentSum > 0) {
    const ratio = targetTotalSec / currentSum;
    return steps.map((s) =>
      Number.isFinite(s?.time) ? { ...s, time: Math.max(0, Math.round(s.time * ratio)) } : s,
    );
  }
  const distSum = steps.reduce((sum, s) => sum + (Number.isFinite(s?.distance) ? s.distance : 0), 0);
  if (distSum > 0) {
    return steps.map((s) => ({
      ...s,
      time: Math.max(0, Math.round((targetTotalSec * (Number(s?.distance) || 0)) / distSum)),
    }));
  }
  return steps;
}

/**
 * Estimates realistic urban Bengaluru travel time (seconds) across road classes,
 * intersection turn delays, and IST time-of-day traffic regimes.
 */
export function estimateBengaluruRouteTimeSec(route, mode = route?.mode || "drive", startMs = Date.now()) {
  const effectiveMode = mode === "bus" && !route?.busMeta ? "drive" : mode;
  if (effectiveMode === "bus" || route?.busMeta) {
    return Math.max(120, Math.round(route?.time || (route?.busMeta?.estTotalMin || 15) * 60));
  }

  const regime = getIstTrafficRegime(startMs);
  const table = SPEED_PROFILE_MS[regime][effectiveMode] || SPEED_PROFILE_MS[regime].drive;
  const steps = Array.isArray(route?.steps) && route.steps.length ? route.steps : [];
  const totalDistM = Number(route?.distance) || (Number(route?.km) || 0) * 1000;

  if (!steps.length || !(totalDistM > 0)) {
    const fallbackMs = table.secondary;
    return Math.max(60, Math.round((totalDistM > 0 ? totalDistM : 500) / fallbackMs));
  }

  let totalSec = 0;
  let coveredDist = 0;
  for (const st of steps) {
    const d = Number(st?.distance) || 0;
    coveredDist += d;
    const roadKey = classifyRoadSpeedKey(st?.road_class);
    const speedMs = table[roadKey] || table.secondary;
    totalSec += d / speedMs;
    if (isJunctionTurn(st)) {
      totalSec += table.turnSec;
    }
  }

  if (totalDistM > coveredDist + 50) {
    totalSec += (totalDistM - coveredDist) / table.secondary;
  }

  const rawSec = Number(route?.rawTimeSec ?? route?.time) || 0;
  // Incorporate live street activity density (busy open-shop streets add pedestrian/parking friction
  // for vehicles during day/evening) and active weather/hazard slowdowns.
  let conditionFactor = 1.0;
  if (effectiveMode !== "walk") {
    const score = Number(route?.score);
    if (Number.isFinite(score) && score > 0 && regime !== "night") {
      conditionFactor += Math.max(0, (score - 45) / 55) * (effectiveMode === "drive" ? 0.14 : 0.08);
    }
    const rainMm = Number(route?.environmentalHazards?.worstWeather?.rainMm || 0);
    if (rainMm >= 2) conditionFactor += Math.min(0.22, 0.06 + rainMm * 0.012);
    const hazCount = Array.isArray(route?.environmentalHazards?.matchedHazards)
      ? route.environmentalHazards.matchedHazards.length
      : 0;
    if (hazCount > 0) conditionFactor += Math.min(0.16, hazCount * 0.04);
  }
  const adjustedTotalSec = totalSec * conditionFactor;
  const minFloorSec =
    effectiveMode === "walk"
      ? Math.round(totalDistM / 1.42)
      : Math.max(Math.round(rawSec * 1.08), Math.round(totalDistM / 12.8));

  return Math.max(60, Math.round(Math.max(minFloorSec, adjustedTotalSec)));
}

/**
 * Calibrates a candidate route's ETA using our Bengaluru urban speed model before live Google Traffic arrives.
 */
export function calibrateRouteBaselineTime(route, mode = route?.mode || "drive", startMs = Date.now()) {
  if (!route) return route;
  const rawTimeSec = Number(route.rawTimeSec ?? route.time) || 0;
  if (route.busMeta) {
    return {
      ...route,
      rawTimeSec,
      baselineTimeSec: route.time || rawTimeSec,
      etaMeta: route.etaMeta || {
        source: route.busMeta.source || "BMTC schedule",
        liveMin: Math.ceil((route.time || rawTimeSec) / 60),
        delayMin: 0,
      },
    };
  }
  const calibratedSec = estimateBengaluruRouteTimeSec(route, mode, startMs);
  const regime = getIstTrafficRegime(startMs);
  return {
    ...route,
    rawTimeSec,
    baselineTimeSec: calibratedSec,
    time: calibratedSec,
    steps: scaleStepsDuration(route.steps, calibratedSec),
    etaMeta: {
      source: Number.isFinite(Number(route?.score))
        ? `Bengaluru ${regime} + street activity`
        : `Bengaluru ${regime} estimate`,
      liveMin: Math.ceil(calibratedSec / 60),
      delayMin: rawTimeSec > 0 ? Math.max(0, Math.round((calibratedSec - rawTimeSec) / 60)) : 0,
    },
  };
}

/**
 * Applies a live Google Routes API (`TRAFFIC_AWARE`) response onto a route candidate.
 * Uses direct distance-normalized Google traffic speed for the exact route and propagates
 * corridor congestion proportionally onto alternate route paths without extra API quota burn.
 */
export function applyGoogleTrafficToRoute(route, trafficResult, isExactMatch = true) {
  if (!route || !trafficResult || !(trafficResult.liveSec > 0)) return route;
  if (route.mode === "walk") return route;

  if (route.busMeta) {
    if (route.busMeta.source === "Google Transit") return route;
    const congestionRatio =
      trafficResult.staticSec > 0
        ? Math.max(0.95, Math.min(1.4, trafficResult.liveSec / trafficResult.staticSec))
        : 1;
    if (congestionRatio <= 1.04) return route;
    const waitSec = (route.busMeta.waitMin || 0) * 60;
    const walkSec = Math.round((route.busMeta.totalWalkM || 0) / 1.32);
    const rideSec = Math.max(120, (route.baselineTimeSec || route.time) - waitSec - walkSec);
    const adjustedRideSec = Math.round(rideSec * (0.55 + 0.45 * congestionRatio));
    const newTotalSec = Math.max(180, waitSec + walkSec + adjustedRideSec);
    return {
      ...route,
      time: newTotalSec,
      steps: scaleStepsDuration(route.steps, newTotalSec),
      etaMeta: {
        source: "BMTC + live traffic",
        liveMin: Math.ceil(newTotalSec / 60),
        delayMin: Math.max(0, Math.round((newTotalSec - (route.baselineTimeSec || route.time)) / 60)),
        jamPct: trafficResult.jamPct,
        slowPct: trafficResult.slowPct,
        updatedIst: trafficResult.updatedIst,
      },
    };
  }

  const routeKm = Number(route.km) || (Number(route.distance) || 0) / 1000;
  const googleKm = Number(trafficResult.distanceKm) || routeKm;
  let nextSec = Math.round(trafficResult.liveSec);

  if (isExactMatch) {
    if (routeKm > 0.2 && googleKm > 0.2) {
      const distRatio = routeKm / googleKm;
      if (distRatio < 0.85 || distRatio > 1.15) {
        // Honor longer preferred-path distance while keeping Google's live traffic speed
        const clampedRatio = Math.max(0.75, Math.min(1.6, distRatio));
        nextSec = Math.round(trafficResult.liveSec * clampedRatio);
      }
    }
  } else {
    const baselineSec = Number(route.baselineTimeSec || route.time) || trafficResult.staticSec || nextSec;
    const trafficFactor =
      trafficResult.staticSec > 0
        ? Math.max(0.9, Math.min(1.85, trafficResult.liveSec / trafficResult.staticSec))
        : 1;
    const distScale = routeKm > 0.2 && googleKm > 0.2 ? routeKm / googleKm : 1;
    const googleScaled = trafficResult.liveSec * Math.max(0.7, Math.min(1.75, distScale));
    nextSec = Math.round(googleScaled * 0.55 + baselineSec * Math.min(1.3, 0.85 + 0.15 * trafficFactor) * 0.45);
  }

  nextSec = Math.max(60, nextSec);
  return {
    ...route,
    time: nextSec,
    steps: scaleStepsDuration(route.steps, nextSec),
    etaMeta: {
      source: isExactMatch ? "Google live traffic" : "Google corridor traffic",
      liveMin: Math.ceil(nextSec / 60),
      staticMin: trafficResult.staticMin,
      delayMin: trafficResult.delayMin,
      normalPct: trafficResult.normalPct,
      slowPct: trafficResult.slowPct,
      jamPct: trafficResult.jamPct,
      updatedIst: trafficResult.updatedIst,
    },
  };
}
