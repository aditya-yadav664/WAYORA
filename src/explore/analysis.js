import OpeningHours from "opening_hours";
import { DateTime } from "luxon";
import { activityWeights, rules, weights } from "./config.js";
import { measure } from "./requests.js";
import { mergeStatus } from "./googlePlaces.js";
import { computeUnifiedIntelligenceAdjustment } from "./intelligence.js";

const hours = (p) =>
  typeof p.opening_hours === "string"
    ? p.opening_hours
    : typeof p.datasource?.raw?.opening_hours === "string"
      ? p.datasource.raw.opening_hours
      : "";

const evaluations = new WeakMap();
export const zone = "Asia/Kolkata";
export const clock = (ms) =>
  DateTime.fromMillis(ms, { zone }).toFormat("dd LLL, HH:mm");

function passingSeconds(r, progress) {
  let remaining = progress * r.distance,
    seconds = 0;
  if (
    r.steps.length &&
    r.steps.every((s) => Number.isFinite(s.time) && Number.isFinite(s.distance))
  ) {
    for (const s of r.steps) {
      if (s.distance > 0 && remaining <= s.distance)
        return seconds + (s.time * remaining) / s.distance;
      remaining -= s.distance;
      seconds += s.time;
    }
    return seconds;
  }
  return progress * r.time;
}

function evaluateNammaMetroOperatingStatus(passMs) {
  const local = DateTime.fromMillis(passMs, { zone });
  if (!local.isValid) return "Unable to verify";
  const mins = local.hour * 60 + local.minute;
  const startMin = local.weekday === 7 ? 6 * 60 : 5 * 60;
  const endMin = 23 * 60 + 5;
  return mins >= startMin && mins <= endMin ? "Listed open" : "Listed closed";
}

function isMetroTransitPlace(f) {
  if (f?.isMetro || f?.displayGroup === "Namma Metro") return true;
  const cats = (f?.p?.categories || []).join(" ").toLowerCase();
  const name = (f?.p?.name || "").toLowerCase();
  return cats.includes("subway") || /\b(?:namma )?metro\b/i.test(name);
}

export function assessPlace(f, r, start) {
  const pass = start + 1000 * passingSeconds(r, f.progress);
  let osmStatus = f.detailFailed ? "Unable to verify" : "Opening hours not listed";
  let schedule = hours(f.p);
  let hoursSource = schedule
    ? typeof f.p.opening_hours === "string"
      ? "Geoapify"
      : "OpenStreetMap"
    : null;

  const cached = evaluations.get(f.p);
  if (
    cached &&
    cached.pass === pass &&
    cached.schedule === schedule &&
    cached.failed === f.detailFailed &&
    !f.transitSchedule
  ) {
    // Merge cached OSM status with Google data evaluated at exact passing time
    const status = mergeStatus(cached.status, f.googleData, pass);
    return { ...f, pass, schedule, hoursSource, osmStatus: cached.status, status };
  }

  if (schedule && /\b(?:PH|SH)\b/.test(schedule)) osmStatus = "Unable to verify";
  else if (schedule) {
    try {
      const local = DateTime.fromMillis(pass, { zone });
      const wall = new Date(
        local.year,
        local.month - 1,
        local.day,
        local.hour,
        local.minute,
      );
      if (wall.getHours() !== local.hour || wall.getDate() !== local.day)
        throw Error("Unrepresentable wall time");
      const parser = new OpeningHours(schedule, {
        lat: f.coords[1],
        lon: f.coords[0],
        address: { country_code: "in", state: f.p.state },
      });
      osmStatus = parser.getUnknown(wall)
        ? "Unable to verify"
        : parser.getState(wall)
          ? "Listed open"
          : "Listed closed";
    } catch {
      osmStatus = "Unable to verify";
    }
  } else if (f.transitSchedule) {
    osmStatus = f.transitSchedule.active ? "Listed open" : "Listed closed";
    schedule = f.transitSchedule.label || "Scheduled transit hours";
    hoursSource = f.transitSchedule.source || "BMTC GTFS";
  } else if (f.group === "transport" && isMetroTransitPlace(f)) {
    osmStatus = evaluateNammaMetroOperatingStatus(pass);
    schedule = "Namma Metro 05:00–23:05 IST";
    hoursSource = "Namma Metro Schedule";
  }

  if (!f.transitSchedule && hoursSource !== "Namma Metro Schedule") {
    evaluations.set(f.p, { pass, schedule, status: osmStatus, failed: f.detailFailed });
  }

  // Merge with Google live/scheduled data if available
  const status = mergeStatus(osmStatus, f.googleData, pass);
  return { ...f, pass, osmStatus, status, schedule, hoursSource };
}

function gap(places, total) {
  const positions = [
    0,
    ...places.map((f) => f.progress).sort((a, b) => a - b),
    1,
  ];
  return Math.max(
    ...positions.slice(1).map((n, i) => (n - positions[i]) * total),
  );
}

export function analyse(r, data, start) {
  const started = performance.now();
  const places = data.places.map((f) => assessPlace(f, r, start)),
    open = places.filter(
      (p) => p.status === "Listed open" || p.status === "Listed open (Google)",
    ),
    known = places.filter((p) =>
      [
        "Listed open",
        "Listed open (Google)",
        "Listed closed",
        "Listed closed (Google)",
        "Permanently closed",
        "Temporarily closed",
      ].includes(p.status),
    );
  const help = open.filter((p) =>
    ["clinic", "hospital", "support"].includes(p.group),
  );
  const roadSteps =
    Array.isArray(r.roadSteps) && r.roadSteps.length ? r.roadSteps : r.steps || [];
  const km = r.distance / 1000,
    major = roadSteps
      .filter(
        (s) =>
          rules.major.includes(s.road_class) && Number.isFinite(s.distance),
      )
      .reduce((n, s) => n + s.distance, 0);
  const classifiedDistance = roadSteps
    .filter((s) => s.road_class && Number.isFinite(s.distance))
    .reduce((sum, s) => sum + s.distance, 0);
  const road =
    classifiedDistance >= r.distance * 0.90 && r.distance > 0
      ? Math.min(1, major / classifiedDistance)
      : null;
  const turns = roadSteps.some((s) => s.instruction?.type)
    ? roadSteps.filter((s) =>
        /^(?:Slight|Sharp|Uturn|Ramp|Exit|Stay)?(?:Right|Left)$|^RoundaboutEnter$/i.test(
          s.instruction?.type || "",
        ),
      ).length
    : null;
  const activity = open.filter((p) => p.group === "activity").length,
    transport = open.filter((p) => p.group === "transport").length,
    openFuel = open.filter((p) => p.group === "fuel").length;
  const everydayOpen = open.filter((p) => p.group === "activity");
  const gapKnown =
    known.some((p) => p.group === "activity") &&
    !data.failed &&
    !data.unavailable?.includes("activity");
  const longest = gapKnown ? gap(everydayOpen, r.distance) : null,
    helpGap = gap(help, r.distance);
  const usable = !data.failed;
  const has = (g) =>
    usable &&
    !g.some((k) => data.unavailable?.includes(k)) &&
    known.some((p) => g.includes(p.group));

  // Combine open public transport along the route with active GTFS/Metro service on the chosen transit route
  const activeRouteTransitBonus = r.busMeta
    ? r.busMeta.lateNightWarning
      ? 0
      : r.busMeta.isMetroCombo
        ? 2
        : 1
    : 0;
  const effectiveTransportCount = transport + activeRouteTransitBonus;
  const hasTransportEvidence =
    has(["transport"]) || Boolean(r.busMeta);

  // Evaluate CCTV & monitored hubs when cameraEvidence is attached
  const cameraMeasure = data.cameras
    ? (() => {
        const mappedIdx = Number.isFinite(data.cameras.mapped?.index)
          ? data.cameras.mapped.index
          : Number.isFinite(data.cameras.index)
            ? data.cameras.index
            : 0;
        const combinedIdx = Number.isFinite(data.cameras.combined?.index)
          ? data.cameras.combined.index
          : mappedIdx;
        return Math.max(0, Math.min(1, (0.65 * mappedIdx + 0.35 * combinedIdx) / 100));
      })()
    : null;

  const measures = [
    has(["activity"]) ? activity / km / rules.openPerKm : null,
    road,
    has(["clinic", "hospital", "support"]) || openFuel > 0
      ? (help.length + openFuel * 0.5) / km / rules.helpPerKm
      : null,
    gapKnown ? 1 - longest / rules.gapMetres : null,
    turns === null ? null : 1 - turns / km / rules.turnsPerKm,
    hasTransportEvidence ? effectiveTransportCount / km / rules.transportPerKm : null,
    cameraMeasure,
  ];
  const modeWeights = activityWeights(r.mode);
  const components = weights.map(([name], i) => {
    const max = modeWeights[i];
    return {
      name,
      max,
      value:
        max === 0 || measures[i] === null
          ? null
          : Math.max(0, Math.min(1, measures[i])) * max,
    };
  });
  const maxPoints = components.reduce((sum, c) => sum + c.max, 0);
  const available = components.filter((c) => c.value !== null),
    raw = available.reduce((n, c) => n + c.value, 0),
    possible = available.reduce((n, c) => n + c.max, 0);

  let communityAdjustment = 0;
  let communitySignalCount = 0;
  if (Array.isArray(data.communitySignals) && data.communitySignals.length > 0) {
    communitySignalCount = data.communitySignals.length;
    let delta = 0;
    for (const sig of data.communitySignals) {
      const cat = String(sig?.category || sig?.tag || "").toLowerCase();
      if (/well_lit|active|safe|check_in|crowd/.test(cat)) delta += 2;
      else if (/dark|hazard|unsafe|closed|alert|incident/.test(cat)) delta -= 4;
    }
    communityAdjustment = Math.max(-8, Math.min(6, delta));
  }

  const intelligence = computeUnifiedIntelligenceAdjustment({
    hazardResult: data.environmentalHazards || null,
    roadAnomalyResult: data.roadAnomalies || null,
    acousticResult: data.acousticIntelligence || null,
    mode: r.mode,
  });

  measure("scoring ms", performance.now() - started);
  const totalAdjustment = communityAdjustment + intelligence.delta;
  const score =
    possible === maxPoints && maxPoints > 0
      ? Math.max(0, Math.min(100, Math.round((raw / maxPoints) * 100 + totalAdjustment)))
      : null;
  const estimatedScore =
    score !== null
      ? score
      : possible > 0
        ? Math.max(0, Math.min(100, Math.round((raw / possible) * 100 + totalAdjustment)))
        : null;
  const scoreCoveragePct =
    maxPoints > 0 ? Math.round((possible / maxPoints) * 100) : 0;
  const scoreBand =
    estimatedScore === null
      ? "Limited data"
      : estimatedScore >= 70
        ? "High activity"
        : estimatedScore >= 50
          ? "Moderate activity"
          : "Quiet stretches";
  return {
    ...r,
    analysisVersion: "osm-activity-v4-multifactor",
    start,
    unavailable: data.unavailable,
    coverage: data.coverage,
    places,
    open,
    help,
    openFuel,
    known,
    road,
    turns,
    activity,
    transport,
    effectiveTransportCount,
    longest,
    everydayOpen,
    majorRoadDistance: major,
    helpGap,
    camerasSummary: data.cameras || null,
    communityAdjustment,
    communitySignalCount,
    intelligenceSummary: intelligence,
    components,
    maxPoints,
    raw,
    possible,
    score,
    estimatedScore,
    scoreCoveragePct,
    scoreBand,
    ...{ issues: data.issues, failed: data.failed },
  };
}
