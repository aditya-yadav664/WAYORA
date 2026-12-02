import along from "@turf/along";
import length from "@turf/length";
import sliceAlong from "@turf/line-slice-along";
import nearest from "@turf/nearest-point-on-line";

const EARTH_R = 6371000;

export function haversineMetres(a, b) {
  if (!a || !b) return 0;
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(b[1] - a[1]);
  const dLng = toRad(b[0] - a[0]);
  const lat1 = toRad(a[1]);
  const lat2 = toRad(b[1]);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_R * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function bearingDegrees(from, to) {
  if (!from || !to) return 0;
  const toRad = (d) => (d * Math.PI) / 180;
  const lat1 = toRad(from[1]);
  const lat2 = toRad(to[1]);
  const dLng = toRad(to[0] - from[0]);
  const y = Math.sin(dLng) * Math.cos(lat2);
  const x =
    Math.cos(lat1) * Math.sin(lat2) -
    Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLng);
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

export function maneuverKind(type = "", instructionText = "") {
  const raw = `${type} ${instructionText}`.toLowerCase();
  if (raw.includes("destination") || raw.includes("arrive")) return "arrive";
  if (raw.includes("u-turn") || raw.includes("uturn")) return "uturn";
  if (raw.includes("roundabout") || raw.includes("rotary")) return "roundabout";
  if (raw.includes("sharp left")) return "sharp-left";
  if (raw.includes("sharp right")) return "sharp-right";
  if (raw.includes("slight left") || raw.includes("keep left") || raw.includes("bear left"))
    return "slight-left";
  if (raw.includes("slight right") || raw.includes("keep right") || raw.includes("bear right"))
    return "slight-right";
  if (raw.includes("left")) return "left";
  if (raw.includes("right")) return "right";
  return "straight";
}

export function formatNavDistance(metres) {
  if (!Number.isFinite(metres) || metres < 0) return "0 m";
  if (metres >= 1000) return `${(metres / 1000).toFixed(metres >= 10000 ? 0 : 1)} km`;
  if (metres >= 100) return `${Math.round(metres / 10) * 10} m`;
  return `${Math.max(5, Math.round(metres / 5) * 5)} m`;
}

export function formatEtaDuration(seconds) {
  if (!Number.isFinite(seconds) || seconds <= 0) return "< 1 min";
  const mins = Math.max(1, Math.round(seconds / 60));
  if (mins < 60) return `${mins} min`;
  const hrs = Math.floor(mins / 60);
  const rem = mins % 60;
  return rem ? `${hrs} hr ${rem} min` : `${hrs} hr`;
}

export function cumulativeKmAlong(coords = []) {
  const cum = [0];
  for (let i = 1; i < coords.length; i++) {
    cum.push(cum[i - 1] + haversineMetres(coords[i - 1], coords[i]) / 1000);
  }
  return cum;
}

/**
 * Normalises Geoapify leg steps onto cumulative route distances (km) so live GPS
 * progress and turn-by-turn banners stay synced with route geometry.
 */
export function normalizeNavSteps(route) {
  const coords = route?.line?.coordinates || [];
  if (coords.length < 2) return [];
  const cum = cumulativeKmAlong(coords);
  const totalKm = cum[cum.length - 1] || route.km || length(route.line);
  const rawSteps = Array.isArray(route.steps) ? route.steps : [];

  if (!rawSteps.length) {
    return [
      {
        index: 0,
        instruction: "Follow highlighted route toward destination",
        street: "Current road",
        maneuver: "straight",
        startKm: 0,
        endKm: totalKm,
        distanceM: Math.round(totalKm * 1000),
        timeSec: Math.round(route.time || 0),
        coords: coords[0],
        endCoords: coords[coords.length - 1],
      },
      {
        index: 1,
        instruction: "Arrive at destination",
        street: "",
        maneuver: "arrive",
        startKm: totalKm,
        endKm: totalKm,
        distanceM: 0,
        timeSec: 0,
        coords: coords[coords.length - 1],
        endCoords: coords[coords.length - 1],
      },
    ];
  }

  let runningKm = 0;
  const maxIdx = coords.length - 1;
  return rawSteps.map((s, idx) => {
    const fIdx =
      typeof s.global_from_index === "number"
        ? Math.min(maxIdx, Math.max(0, s.global_from_index))
        : typeof s.from_index === "number"
          ? Math.min(maxIdx, Math.max(0, s.from_index))
          : null;
    const tIdx =
      typeof s.global_to_index === "number"
        ? Math.min(maxIdx, Math.max(0, s.global_to_index))
        : typeof s.to_index === "number"
          ? Math.min(maxIdx, Math.max(0, s.to_index))
          : null;

    const startKm = fIdx !== null ? cum[fIdx] : Math.min(totalKm, runningKm);
    const stepKm = Number.isFinite(s.distance) ? s.distance / 1000 : 0;
    const endKm =
      tIdx !== null ? Math.max(startKm, cum[tIdx]) : Math.min(totalKm, startKm + stepKm);
    runningKm = endKm;

    const rawText =
      s.instruction?.text ||
      s.instruction?.transition_instruction ||
      (idx === rawSteps.length - 1 ? "Arrive at destination" : "Continue straight");
    const isMidWayStop =
      idx < rawSteps.length - 1 &&
      (maneuverKind(s.instruction?.type, rawText) === "arrive" ||
        /arrived at|destination/i.test(rawText));
    const text = isMidWayStop ? "Continue via preferred road" : rawText;
    const street =
      Array.isArray(s.name) ? s.name.join(" / ") : s.name || s.street || "";

    return {
      index: idx,
      instruction: text,
      street,
      maneuver: isMidWayStop ? "straight" : maneuverKind(s.instruction?.type, text),
      startKm,
      endKm,
      distanceM: Math.max(0, Math.round(s.distance ?? (endKm - startKm) * 1000)),
      timeSec: Math.max(0, Math.round(s.time ?? 0)),
      coords: coords[fIdx ?? 0],
      endCoords: coords[tIdx ?? maxIdx],
    };
  });
}

export const DEFAULT_SPEED_MS = {
  walk: 1.35,
  motorcycle: 7.2,
  drive: 8.5,
  bus: 5.5,
};

/**
 * Matches a live GPS coordinate against the active route, returning snapped point,
 * active/next/then turn instructions, remaining ETA, off-route status, and split lines.
 */
export function computeNavProgress({
  route,
  steps,
  coords,
  accuracy = 15,
  rawHeading = null,
  speedMs = null,
}) {
  if (!route?.line?.coordinates?.length || !coords) return null;
  const totalKm = route.km || length(route.line);
  const snap = nearest(route.line, coords);
  const offRouteMetres = (snap?.properties?.dist ?? 0) * 1000;
  const travelledKm = Math.max(0, Math.min(totalKm, snap?.properties?.location ?? 0));
  const remainingKm = Math.max(0, totalKm - travelledKm);
  const remainingMetres = Math.round(remainingKm * 1000);

  const offRouteThresholdM = Math.max(32, Math.min(accuracy || 0, 50) + 18);
  const isOffRoute = offRouteMetres > offRouteThresholdM;
  const arrived = remainingMetres <= 25 && !isOffRoute;

  const list = steps?.length ? steps : normalizeNavSteps(route);
  let activeIndex = list.findIndex(
    (s, i) =>
      travelledKm < s.endKm - 0.008 ||
      (i === list.length - 1 && travelledKm <= s.endKm + 0.02),
  );
  if (activeIndex < 0) activeIndex = Math.max(0, list.length - 1);

  const activeStep = list[activeIndex];
  const immediateNext =
    activeIndex + 1 < list.length ? list[activeIndex + 1] : activeStep;

  // Early turn lookahead: surface the next meaningful turn (left/right/roundabout/uturn/arrive)
  // within ~160 m ahead instead of staying stuck on "Continue straight" until the intersection
  let upcomingTurnStep = immediateNext;
  for (let i = activeIndex + 1; i < list.length; i++) {
    const cand = list[i];
    const distToCandM = Math.max(0, Math.round((cand.startKm - travelledKm) * 1000));
    if (cand.maneuver !== "straight") {
      if (i === activeIndex + 1 || distToCandM <= 165) {
        upcomingTurnStep = cand;
      }
      break;
    }
    if (distToCandM > 165) break;
  }

  const nextStep = upcomingTurnStep;
  const thenStep =
    nextStep && nextStep.index + 1 < list.length ? list[nextStep.index + 1] : null;

  // Distance until the upcoming maneuver (or final destination if on last step)
  const turnTargetKm =
    nextStep && nextStep.index !== activeStep.index ? nextStep.startKm : totalKm;
  const distanceToNextTurnM = arrived
    ? 0
    : Math.max(0, Math.round((turnTargetKm - travelledKm) * 1000));
  const turnApproaching =
    !arrived &&
    !isOffRoute &&
    distanceToNextTurnM > 0 &&
    distanceToNextTurnM <= 140 &&
    nextStep?.maneuver !== "straight";

  // Show user's true un-snapped GPS location whenever deviated off-route
  const snappedCoords = snap?.geometry?.coordinates || coords;
  const puckCoords = isOffRoute ? coords : snappedCoords;
  let routeBearing = 0;
  try {
    const aheadKm = Math.min(totalKm, travelledKm + 0.025);
    const aheadPt = along(route.line, aheadKm).geometry.coordinates;
    if (haversineMetres(snappedCoords, aheadPt) >= 1) {
      routeBearing = bearingDegrees(snappedCoords, aheadPt);
    }
  } catch {
    // ignore geometry edge case
  }
  const movingHeading =
    Number.isFinite(rawHeading) && Number.isFinite(speedMs) && speedMs >= 0.8;
  const bearing = movingHeading ? rawHeading : routeBearing;

  // Pace-stabilised ETA calculation
  const fallbackSpeed =
    totalKm > 0 && route.time > 0
      ? (totalKm * 1000) / route.time
      : DEFAULT_SPEED_MS[route.mode] || 4.0;
  const liveValidSpeed =
    Number.isFinite(speedMs) && speedMs >= 0.7 && speedMs <= 45 ? speedMs : null;
  const effectiveSpeed = liveValidSpeed
    ? fallbackSpeed * 0.45 + liveValidSpeed * 0.55
    : fallbackSpeed;
  const remainingSec = arrived
    ? 0
    : Math.max(0, Math.round(remainingMetres / Math.max(0.5, effectiveSpeed)));

  let completedLine = null;
  let remainingLine = route.line;
  try {
    if (travelledKm > 0.008 && travelledKm < totalKm - 0.008) {
      completedLine = sliceAlong(route.line, 0, travelledKm).geometry;
      remainingLine = sliceAlong(route.line, travelledKm, totalKm).geometry;
    } else if (travelledKm >= totalKm - 0.008) {
      completedLine = route.line;
      remainingLine = null;
    }
  } catch {
    remainingLine = route.line;
  }

  return {
    snappedCoords,
    rawCoords: coords,
    puckCoords,
    offRouteMetres: Math.round(offRouteMetres),
    isOffRoute,
    arrived,
    travelledKm,
    remainingMetres,
    remainingSec,
    bearing,
    activeIndex,
    activeStep,
    nextStep,
    thenStep,
    distanceToNextTurnM,
    turnApproaching,
    completedLine,
    remainingLine,
    progressRatio: totalKm > 0 ? Math.min(1, travelledKm / totalKm) : 0,
  };
}

/**
 * Inverse-variance Kalman-like coordinate filter + outlier rejection so rapid GPS
 * updates stay crisp without sudden WiFi/cell-tower jumps.
 */
export function smoothGpsSample(
  prevSample,
  nextCoords,
  nextAccuracy,
  nextHeading = null,
  nextSpeed = null,
  timestamp = Date.now(),
) {
  if (!nextCoords) return prevSample || null;
  const cleanAcc =
    Number.isFinite(nextAccuracy) && nextAccuracy > 0 ? nextAccuracy : 35;
  if (!prevSample?.coords) {
    return {
      coords: nextCoords,
      accuracy: cleanAcc,
      heading: Number.isFinite(nextHeading) ? nextHeading : null,
      speed: Number.isFinite(nextSpeed) ? nextSpeed : null,
      timestamp,
    };
  }
  const jumpM = haversineMetres(prevSample.coords, nextCoords);
  const dtSec = Math.max(
    0.2,
    (timestamp - (prevSample.timestamp || timestamp)) / 1000,
  );
  // Reject huge degraded outlier from WiFi/cell bounce on consecutive fast ticks
  if (
    dtSec < 5 &&
    jumpM > 90 &&
    cleanAcc > Math.max(50, (prevSample.accuracy || 20) * 2)
  ) {
    return prevSample;
  }
  const prevVar = Math.max(16, (prevSample.accuracy || 25) ** 2);
  const nextVar = Math.max(9, cleanAcc ** 2);
  const baseWeight = prevVar / (prevVar + nextVar);
  const weight =
    jumpM > Math.max(cleanAcc, 18) && dtSec >= 0.8
      ? Math.max(0.68, baseWeight)
      : baseWeight;

  const smoothed = [
    prevSample.coords[0] + weight * (nextCoords[0] - prevSample.coords[0]),
    prevSample.coords[1] + weight * (nextCoords[1] - prevSample.coords[1]),
  ];
  let derivedHeading = Number.isFinite(nextHeading)
    ? nextHeading
    : prevSample.heading;
  let derivedSpeed = Number.isFinite(nextSpeed) ? nextSpeed : prevSample.speed;
  if (jumpM >= 3 && dtSec > 0) {
    if (!Number.isFinite(nextHeading))
      derivedHeading = bearingDegrees(prevSample.coords, smoothed);
    if (!Number.isFinite(nextSpeed))
      derivedSpeed = Math.min(40, jumpM / dtSec);
  }
  return {
    coords: smoothed,
    accuracy: Math.round(
      Math.min(cleanAcc, prevSample.accuracy * (1 - weight) + cleanAcc * weight),
    ),
    heading: derivedHeading,
    speed: derivedSpeed,
    timestamp,
  };
}
