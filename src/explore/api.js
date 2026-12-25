import { fetchAllPlacesAlongRoute, normalisePlaces } from "./discovery.js";
import { sharedReads, fetchJson, measure } from "./requests.js";
import { validCoordinate } from "./geometry.js";
import {
  fetchCatalogInBbox,
  invokePlacesProxy,
  mergeCatalogPlaces,
} from "./supabaseCatalog.js";
import { fetchLocalOvertureInBbox, searchLocalOverturePlaces } from "./overtureTiles.js";
import { fetchOverpassEssentialsInBbox } from "./overpassEssentials.js";
import { evaluateMetroSchedule, findMetroCorridor, findMetroCorridors, loadMetroStations, searchLocalMetroStations } from "./metroSearch.js";
import { findNearbyBusSchedules, getHubFrequencyMetrics, planBmtcBusRoutes } from "./busSchedule.js";
import {
  fetchGooglePlaceCoords,
  searchGoogleAutocomplete,
} from "./googlePlaces.js";
import { fetchGoogleTransitDepartures, isGoogleQuotaBlocked } from "./googleTraffic.js";
const read = sharedReads();
import along from "@turf/along";
import length from "@turf/length";
import nearest from "@turf/nearest-point-on-line";
import { rules } from "./config.js";
export const apiKey = import.meta.env?.VITE_GEOAPIFY_API_KEY;
const suggestionLimit = 6;
const cache = new Map();
export async function request(path, params, signal, body) {
  signal?.throwIfAborted();
  if (!apiKey) throw Error("Geoapify is not configured.");
  const url =
    "https://api.geoapify.com/" +
    path +
    "?" +
    new URLSearchParams({ ...params, apiKey });
  const key = body ? url + "|" + JSON.stringify(body) : url;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.time < 600000) return hit.data;
  return read(key, signal, async (shared) => {
    const started = performance.now();
    let data = null;
    if (path === "v2/places") {
      const proxied = await invokePlacesProxy(
        "geoapify_places",
        body || undefined,
        body ? {} : { method: "GET", params },
      );
      if (Array.isArray(proxied?.features)) data = proxied;
    }
    if (!data) data = await fetchJson(url, shared, body);
    measure(path + " ms", performance.now() - started);
    if (!Array.isArray(data?.features))
      throw Error("Geoapify returned incomplete data.");
    if (cache.size >= 256) cache.delete(cache.keys().next().value);
    cache.set(key, { data, time: Date.now() });
    return data;
  });
}
function normalizeSearchText(s = "") {
  return String(s || "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function rankSearchResults(query, items = [], bias = [77.5946, 12.9716]) {
  const qNorm = normalizeSearchText(query);
  const qTokens = qNorm.split(" ").filter((t) => t.length >= 2);
  const deduped = [];

  for (const item of items) {
    if (!item?.label) continue;
    const mainName = normalizeSearchText(
      item.feature?.properties?.address_line1 || item.label.split(",")[0],
    );
    const dupIdx = deduped.findIndex((existing) => {
      const exName = normalizeSearchText(
        existing.feature?.properties?.address_line1 || existing.label.split(",")[0],
      );
      if (
        validCoordinate(existing.coords) &&
        validCoordinate(item.coords) &&
        distM(existing.coords, item.coords) < 160 &&
        (exName === mainName || exName.includes(mainName) || mainName.includes(exName))
      ) {
        return true;
      }
      if (
        (existing.isMetro || item.isMetro) &&
        exName.replace(/\b(metro|station|namma)\b/g, "").trim() ===
          mainName.replace(/\b(metro|station|namma)\b/g, "").trim() &&
        !/\b(hotel|oyo|townhouse|parking|santhe|atm|stores|shoes)\b/i.test(item.label)
      ) {
        return true;
      }
      if (normalizeSearchText(existing.label) === normalizeSearchText(item.label)) {
        return true;
      }
      return false;
    });
    if (dupIdx !== -1) {
      // Canonical Namma Metro station coordinates always override Overture/Geoapify approximations
      if (item.isMetro && !deduped[dupIdx].isMetro) {
        deduped[dupIdx] = item;
      } else if (!deduped[dupIdx].coords && item.coords && item.source !== "Geoapify") {
        deduped[dupIdx] = item;
      }
      continue;
    }
    deduped.push(item);
  }

  return deduped
    .map((item, idx) => {
      const labelNorm = normalizeSearchText(item.label);
      const mainNorm = normalizeSearchText(
        item.feature?.properties?.address_line1 || item.label.split(",")[0],
      );
      let score = 0;

      if (mainNorm === qNorm) score += 95;
      else if (mainNorm.startsWith(qNorm)) score += 75;
      else if (mainNorm.includes(qNorm)) score += 60;
      else if (labelNorm.includes(qNorm)) score += 45;
      else if (qTokens.length && qTokens.every((t) => labelNorm.includes(t))) score += 35;

      if (item.isMetro) score += 56;
      else if (item.source === "Google Maps") score += 42 - Math.min(18, idx * 3);
      else if (item.source === "Local POI") score += 26;
      else if (item.source === "BMTC Bus Stop") score += 18;

      const dM = Number.isFinite(item.distanceM)
        ? item.distanceM
        : validCoordinate(item.coords) && validCoordinate(bias)
          ? Math.round(distM(bias, item.coords))
          : null;

      if (dM !== null) {
        if (dM <= 2500) score += 34;
        else if (dM <= 8000) score += 24;
        else if (dM <= 35000) score += 14;
        else if (dM > 120000) score -= 45; // push far out-of-city matches below local Bengaluru hits
      } else if (/\b(bengaluru|bangalore|karnataka)\b/i.test(item.label)) {
        score += 18;
      } else if (/\b(kerala|uttar pradesh|delhi|maharashtra|tamil nadu)\b/i.test(item.label)) {
        score -= 35;
      }

      return { ...item, distanceM: dM, _rankScore: score };
    })
    .sort((a, b) => b._rankScore - a._rankScore)
    .map(({ _rankScore, ...rest }) => rest);
}

/**
 * Resolves exact `[lng, lat]` coordinates for a Search dropdown selection if it came
 * from lazy autocomplete (e.g. Google Places Autocomplete prediction).
 */
export async function resolveSearchItem(item, signal) {
  if (!item) return null;
  if (validCoordinate(item.coords)) return item;
  if (item.placeId) {
    const resolved = await fetchGooglePlaceCoords(item.placeId, signal).catch(() => null);
    if (resolved?.coords && validCoordinate(resolved.coords)) {
      return {
        ...item,
        coords: resolved.coords,
        label: resolved.label || item.label,
      };
    }
    // Fallback to Geoapify geocoding if Google Place Details connection fails
    const geo = await request(
      "v1/geocode/search",
      { text: item.label, filter: "countrycode:in", limit: 1, lang: "en" },
      signal,
    ).catch(() => null);
    const coords = geo?.features?.[0]?.geometry?.coordinates;
    if (validCoordinate(coords)) {
      return { ...item, coords };
    }
  }
  return item;
}

export async function search(text, signal, forward = false, bias) {
  const clean = String(text || "").trim();
  if (clean.length < 2) return [];
  const effectiveBias = validCoordinate(bias) ? bias : [77.5946, 12.9716];

  const geoParams = {
    text: clean,
    filter: "countrycode:in",
    limit: suggestionLimit,
    lang: "en",
    bias: "proximity:" + effectiveBias.join(","),
  };

  const [googleHits, metroHits, overtureHits, busHits, geoRes] = await Promise.all([
    searchGoogleAutocomplete(clean, effectiveBias, signal).catch((err) => {
      if (signal?.aborted) throw err;
      return [];
    }),
    searchLocalMetroStations(clean, effectiveBias, 3).catch(() => []),
    searchLocalOverturePlaces(clean, effectiveBias, 5, signal).catch(() => []),
    clean.length >= 3
      ? findNearbyBusSchedules({
          coords: effectiveBias,
          stopName: clean,
          radiusM: 5000,
          limit: 3,
          signal,
        })
          .then((stops) =>
            stops
              .filter((s) =>
                normalizeSearchText(s.stopName).includes(
                  normalizeSearchText(clean).split(" ")[0] || "",
                ),
              )
              .map((s) => ({
                label: `${s.stopName} (BMTC Bus Stop · ${s.totalRoutes} routes)`,
                coords: s.coords,
                distanceM: s.distanceMetres,
                source: "BMTC Bus Stop",
                feature: {
                  properties: {
                    place_id: `bmtc:${s.stopId}`,
                    address_line1: s.stopName,
                    address_line2: `BMTC Bus Stop · ${s.totalRoutes} routes`,
                    result_type: "bus stop",
                  },
                },
              })),
          )
          .catch(() => [])
      : Promise.resolve([]),
    request(
      "v1/geocode/" + (forward ? "search" : "autocomplete"),
      geoParams,
      signal,
    ).catch((err) => {
      if (signal?.aborted) throw err;
      return { features: [] };
    }),
  ]);

  let geoFeatures = geoRes?.features || [];
  // Fallback to Geoapify full-text search when prefix autocomplete finds sparse local matches
  if (!forward && geoFeatures.length < 3 && clean.length >= 3) {
    const searchRes = await request("v1/geocode/search", geoParams, signal).catch(
      () => ({ features: [] }),
    );
    geoFeatures = [...geoFeatures, ...(searchRes?.features || [])];
  }

  const geoItems = geoFeatures
    .filter(
      (f) => validCoordinate(f?.geometry?.coordinates) && f.properties?.formatted,
    )
    .map((f) => ({
      label: f.properties.formatted,
      feature: f,
      coords: f.geometry.coordinates,
      source: "Geoapify",
    }));

  const ranked = rankSearchResults(
    clean,
    [...googleHits, ...metroHits, ...overtureHits, ...busHits, ...geoItems],
    effectiveBias,
  );

  // Forward callers (e.g. Gemini Live plan_route) need resolved [lng, lat] right away
  if (forward && ranked.length) {
    const topResolved = await resolveSearchItem(ranked[0], signal);
    if (topResolved?.coords && validCoordinate(topResolved.coords)) {
      ranked[0] = topResolved;
    }
    return ranked.filter((r) => validCoordinate(r.coords)).slice(0, suggestionLimit + 2);
  }

  return ranked.slice(0, suggestionLimit + 2);
}
const routeOverlapFraction = (a, b, tolKm = 0.06) => {
  if (!a?.line || !b?.line || !a.km) return 1;
  let shared = 0;
  const samples = 30;
  for (let i = 0; i <= samples; i++) {
    const pt = along(a.line, (a.km * i) / samples);
    if (nearest(b.line, pt).properties.dist < tolKm) shared++;
  }
  return shared / (samples + 1);
};

const near = (a, b) => routeOverlapFraction(a, b, 0.04) >= 0.88;

const tooSimilarAlt = (a, b) =>
  Math.max(routeOverlapFraction(a, b, 0.06), routeOverlapFraction(b, a, 0.06)) >= 0.78;

async function fetchCandidateRoute(waypoints, id, mode, type, signal) {
  const d = await request(
    "v1/routing",
    {
      waypoints: waypoints.map(([x, y]) => y + "," + x).join("|"),
      mode,
      type,
      details: "route_details,instruction_details",
      format: "geojson",
    },
    signal,
  );
  const f = d.features[0],
    line = {
      type: "LineString",
      coordinates:
        f.geometry.type === "MultiLineString"
          ? f.geometry.coordinates.flat()
          : f.geometry.coordinates,
    };
  if (
    !line.coordinates?.every(validCoordinate) ||
    line.coordinates.length < 2 ||
    !(f.properties?.distance > 0) ||
    !(f.properties?.time >= 0)
  )
    throw Error("Incomplete route geometry.");
  const legCoords =
    f.geometry.type === "MultiLineString"
      ? f.geometry.coordinates
      : [f.geometry.coordinates];
  let legOffset = 0;
  const steps = (f.properties.legs || []).flatMap((l, legIdx) => {
    const legLen = legCoords[legIdx]?.length || 0;
    const mapped = (l.steps || []).map((s) => ({
      ...s,
      global_from_index:
        typeof s.from_index === "number" ? legOffset + s.from_index : undefined,
      global_to_index:
        typeof s.to_index === "number" ? legOffset + s.to_index : undefined,
    }));
    legOffset += legLen;
    return mapped;
  });
  return {
    id,
    mode,
    line,
    sourceGeometry: f.geometry,
    km: length(line),
    ...f.properties,
    steps,
  };
}

async function safeSegmentLeg(a, b, mode, signal) {
  if (!validCoordinate(a) || !validCoordinate(b)) {
    const clean = [a, b].filter(validCoordinate);
    return { coords: clean, steps: [] };
  }
  const d = distM(a, b);
  const fallbackStep = {
    distance: d,
    time: Math.round(d / (mode === "walk" ? 1.35 : 6.0)),
    road_class: "residential",
    instruction: { type: "Continue" },
  };
  if (d < 25) return { coords: [a, b], steps: [fallbackStep] };
  try {
    const leg = await fetchCandidateRoute([a, b], `seg_${mode}`, mode, "balanced", signal);
    return leg?.line?.coordinates?.length >= 2
      ? { coords: leg.line.coordinates, steps: leg.steps || [fallbackStep] }
      : { coords: [a, b], steps: [fallbackStep] };
  } catch (err) {
    if (signal?.aborted) throw err;
    return { coords: [a, b], steps: [fallbackStep] };
  }
}

function stitchSegments(segments) {
  const coords = [];
  for (const seg of segments) {
    for (const pt of seg.coordinates || []) {
      if (!validCoordinate(pt)) continue;
      const last = coords[coords.length - 1];
      if (!last || distM(last, pt) > 1) coords.push(pt);
    }
  }
  const line = { type: "LineString", coordinates: coords };
  const km = coords.length >= 2 ? length(line) : 0;
  return { line, km, distance: Math.round(km * 1000) };
}

async function buildBusCandidate(plan, from, to, signal) {
  const busWaypoints = plan.transferStop
    ? [plan.boardStop.coords, plan.transferStop.coords, plan.alightStop.coords]
    : [plan.boardStop.coords, plan.alightStop.coords];

  const [w1Leg, busBase, w2Leg] = await Promise.all([
    safeSegmentLeg(from, plan.boardStop.coords, "walk", signal),
    fetchCandidateRoute(busWaypoints, plan.id, "drive", "balanced", signal),
    safeSegmentLeg(plan.alightStop.coords, to, "walk", signal),
  ]);
  const w1Coords = w1Leg.coords;
  const w2Coords = w2Leg.coords;

  const transitSegments = [
    ...(w1Coords.length >= 2 ? [{ kind: "walk", coordinates: w1Coords }] : []),
    { kind: "bus", coordinates: busBase.line.coordinates },
    ...(w2Coords.length >= 2 ? [{ kind: "walk", coordinates: w2Coords }] : []),
  ];
  const { line, km, distance } = stitchSegments(transitSegments);
  const roadSteps = [...w1Leg.steps, ...(busBase.steps || []), ...w2Leg.steps];

  const busLabel = plan.routeNos.join(" → ");
  const transitSteps = [
    {
      distance: plan.walkToBoardM || 0,
      time: Math.round((plan.walkToBoardM || 0) / 1.35),
      instruction: {
        text: `Walk ${plan.walkToBoardM} m to ${plan.boardStop.name}`,
      },
      global_from_index: 0,
      global_to_index: Math.min(line.coordinates.length - 1, Math.max(1, w1Coords.length - 1)),
    },
    ...(plan.transferStop
      ? [
          {
            distance: Math.round((distance || 0) * 0.45),
            time: Math.round((plan.rideMin || 10) * 30),
            instruction: {
              text: `Board BMTC ${plan.routeNos[0]} (${plan.departureIst}) toward ${plan.transferStop.name}, then transfer to Bus ${plan.transferStop.routeNo2} (${plan.transferStop.departureIst}) → ${plan.alightStop.name}`,
            },
            global_from_index: Math.max(0, w1Coords.length - 1),
            global_to_index: Math.max(1, line.coordinates.length - Math.max(1, w2Coords.length)),
          },
        ]
      : [
          {
            distance: Math.max(0, Math.round((distance || 0) - plan.totalWalkM)),
            time: Math.round((plan.rideMin || 8) * 60),
            instruction: {
              text: `Board BMTC Bus ${busLabel}${plan.departureIst ? ` at ${plan.departureIst}` : ""} → ${plan.headsign}; alight at ${plan.alightStop.name}`,
            },
            global_from_index: Math.max(0, w1Coords.length - 1),
            global_to_index: Math.max(1, line.coordinates.length - Math.max(1, w2Coords.length)),
          },
        ]),
    {
      distance: plan.walkFromAlightM || 0,
      time: Math.round((plan.walkFromAlightM || 0) / 1.35),
      instruction: {
        text: `Walk ${plan.walkFromAlightM} m from ${plan.alightStop.name} to destination`,
      },
      global_from_index: Math.max(0, line.coordinates.length - Math.max(2, w2Coords.length)),
      global_to_index: line.coordinates.length - 1,
    },
  ];

  const busRoutesList = plan.altRouteNos?.length ? plan.altRouteNos : plan.routeNos;
  const lateNightWarning =
    plan.activeNow === false
      ? `Scheduled BMTC service from ${plan.boardStop.name} has ended for the night (next bus ${plan.departureIst}).`
      : null;

  return {
    ...busBase,
    id: plan.id,
    mode: "bus",
    line,
    sourceGeometry: line,
    km,
    distance,
    time: Math.max(60, Math.round((plan.estTotalMin || 10) * 60)),
    steps: transitSteps,
    roadSteps,
    transitSegments,
    busMeta: {
      ...plan,
      altRouteNos: busRoutesList,
      lateNightWarning,
    },
  };
}

async function resolveAccessOrEgress(startPt, endPt, directDistM, passMillis, signal, isEgress = false) {
  const walkCutoff = isEgress ? 750 : 850;
  if (directDistM <= walkCutoff) {
    const leg = await safeSegmentLeg(startPt, endPt, "walk", signal);
    return {
      kind: "walk",
      walkM: Math.round(directDistM),
      totalMin: Math.max(1, Math.round(directDistM / (1.35 * 60))),
      segments: [{ kind: "walk", coordinates: leg.coords }],
      roadSteps: leg.steps,
      busPlan: null,
    };
  }
  let [busPlan] = await planBmtcBusRoutes({
    from: startPt,
    to: endPt,
    passMillis,
    maxWalkM: isEgress ? 850 : 1050,
    limit: 1,
    signal,
  }).catch(() => []);
  if (!busPlan) {
    [busPlan] = await planBmtcBusRoutes({
      from: startPt,
      to: endPt,
      passMillis,
      maxWalkM: 1450,
      limit: 1,
      signal,
    }).catch(() => []);
  }
  if (busPlan) {
    const built = await buildBusCandidate(busPlan, startPt, endPt, signal).catch(() => null);
    if (built?.transitSegments?.length) {
      return {
        kind: "bus",
        walkM: busPlan.totalWalkM || 0,
        totalMin: busPlan.estTotalMin || 10,
        segments: built.transitSegments,
        roadSteps: built.roadSteps || [],
        busPlan,
      };
    }
  }
  if (directDistM <= 3500) {
    const leg = await safeSegmentLeg(startPt, endPt, "walk", signal);
    return {
      kind: "walk",
      walkM: Math.round(directDistM),
      totalMin: Math.max(2, Math.round(directDistM / (1.35 * 60))),
      segments: [{ kind: "walk", coordinates: leg.coords }],
      roadSteps: leg.steps,
      busPlan: null,
    };
  }
  return null;
}

async function buildSingleMetroCorridor(corridor, from, to, passMillis, signal) {
  const access = await resolveAccessOrEgress(
    from,
    corridor.stationA.coords,
    corridor.walkFromOriginM,
    passMillis,
    signal,
    false,
  );
  if (!access) return null;

  const accessArrMs = passMillis + (access.totalMin + 2) * 60000;
  const metroArrMs = accessArrMs + (corridor.path.rideMin + 3) * 60000;

  const [egress, hubA, hubB] = await Promise.all([
    resolveAccessOrEgress(
      corridor.stationB.coords,
      to,
      corridor.walkToDestM,
      metroArrMs,
      signal,
      true,
    ),
    getHubFrequencyMetrics(corridor.stationA.coords, passMillis, 350, signal).catch(() => ({
      routeCount: 0,
      totalDailyTrips: 0,
      departuresNext60m: 0,
    })),
    getHubFrequencyMetrics(corridor.stationB.coords, metroArrMs, 350, signal).catch(() => ({
      routeCount: 0,
      totalDailyTrips: 0,
      departuresNext60m: 0,
    })),
  ]);
  if (!egress) return null;

  const schedAtStationA = evaluateMetroSchedule(corridor.stationA, accessArrMs);
  const accessRoutesList = (access.busPlan?.altRouteNos?.length ? access.busPlan.altRouteNos : access.busPlan?.routeNos || []).slice(0, 3);
  const egressRoutesList = (egress.busPlan?.altRouteNos?.length ? egress.busPlan.altRouteNos : egress.busPlan?.routeNos || []).slice(0, 3);

  const metroActiveNow = schedAtStationA ? Boolean(schedAtStationA.activeAtPass) : true;
  const accessBusActiveNow = access.busPlan ? access.busPlan.activeNow !== false : null;
  const egressBusActiveNow = egress.busPlan ? egress.busPlan.activeNow !== false : null;

  const closedParts = [];
  if (!metroActiveNow) {
    closedParts.push(
      `Namma Metro is CLOSED at this time at ${corridor.stationA.name} (runs ${schedAtStationA.todayWindow} IST, first train ${schedAtStationA.todayFirst})`,
    );
  }
  if (accessBusActiveNow === false) {
    closedParts.push(
      `Feeder BMTC service at ${access.busPlan.boardStop.name} is CLOSED (next ${access.busPlan.departureIst})`,
    );
  }
  if (egressBusActiveNow === false) {
    closedParts.push(
      `Last-mile BMTC buses from ${corridor.stationB.name} Metro are CLOSED for the night`,
    );
  }
  const lateNightWarning = closedParts.length ? closedParts.join(" · ") + "." : null;

  const metroLegs =
    Array.isArray(corridor.path.segments) && corridor.path.segments.length
      ? corridor.path.segments.map((seg) => ({
          kind: "metro",
          line: seg.line,
          color: seg.color || corridor.path.lineColor || "#c084fc",
          coordinates: seg.coords,
        }))
      : [
          {
            kind: "metro",
            color: corridor.path.lineColor || "#c084fc",
            coordinates: corridor.path.coords,
          },
        ];
  const transitSegments = [
    ...access.segments,
    ...metroLegs,
    ...egress.segments,
  ];
  const { line, km, distance } = stitchSegments(transitSegments);
  if (km <= 0) return null;

  // Build street-only sub-routes (excluding Metro rail track) for gap, turn & POI scoring
  const streetSubRoutes = [...access.segments, ...egress.segments]
    .filter((s) => s.coordinates?.length >= 2)
    .map((s, idx) => {
      const subLine = { type: "LineString", coordinates: s.coordinates };
      const subKm = length(subLine);
      return {
        id: `street-leg-${idx}`,
        kind: s.kind,
        line: subLine,
        sourceGeometry: subLine,
        km: subKm,
        distance: Math.round(subKm * 1000),
      };
    })
    .filter((s) => s.distance > 0);
  const streetDistance = streetSubRoutes.reduce((acc, s) => acc + s.distance, 0);

  // Only walk & bus road steps count toward main-road coverage and turn count (never Metro tracks)
  const roadSteps = [
    ...(access.roadSteps || []),
    ...(egress.roadSteps || []),
  ];

  const routeNos = [];
  if (access.busPlan) routeNos.push(...access.busPlan.routeNos);
  routeNos.push(...corridor.path.linesUsed.map((l) => l.replace(" Line", " Metro")));
  if (egress.busPlan) routeNos.push(...egress.busPlan.routeNos);

  const steps = [];
  if (access.busPlan) {
    steps.push({
      distance: access.busPlan.walkToBoardM || 0,
      time: Math.round((access.busPlan.walkToBoardM || 0) / 1.35),
      instruction: {
        text: `Walk ${access.busPlan.walkToBoardM} m to ${access.busPlan.boardStop.name} & take BMTC ${access.busPlan.routeNos.join(" → ")} (${access.busPlan.departureIst}) to ${corridor.stationA.name} Metro`,
      },
    });
  } else {
    steps.push({
      distance: access.walkM,
      time: access.totalMin * 60,
      instruction: { text: `Walk ${access.walkM} m to ${corridor.stationA.name} Metro Station` },
    });
  }
  steps.push({
    distance: corridor.path.distanceM,
    time: corridor.path.rideMin * 60,
    instruction: {
      text: `Take Namma Metro (${corridor.path.linesUsed.join(" → ")}) from ${corridor.stationA.name} to ${corridor.stationB.name} (${corridor.path.stopCount} stops${corridor.path.interchange ? `, change at ${corridor.path.interchange}` : ""})`,
    },
  });
  if (egress.busPlan) {
    steps.push({
      distance: egress.busPlan.totalWalkM || 0,
      time: egress.totalMin * 60,
      instruction: {
        text: `From ${corridor.stationB.name} Metro, take BMTC ${egress.busPlan.routeNos.join(" → ")} to ${egress.busPlan.alightStop.name}, then walk ${egress.busPlan.walkFromAlightM} m`,
      },
    });
  } else {
    steps.push({
      distance: egress.walkM,
      time: egress.totalMin * 60,
      instruction: { text: `Walk ${egress.walkM} m from ${corridor.stationB.name} Metro to destination` },
    });
  }

  const totalMin = access.totalMin + 3 + corridor.path.rideMin + egress.totalMin;
  const totalWalkM = access.walkM + egress.walkM;
  const accessFreqBonus = Math.min(
    20,
    (access.busPlan?.corridorFreq60m || 0) * 3.5 + (hubA?.departuresNext60m || 0) * 0.12,
  );
  const egressFreqBonus = Math.min(
    28,
    (egress.busPlan?.corridorFreq60m || 0) * 4.5 + (hubB?.departuresNext60m || 0) * 0.18,
  );
  // Heavily penalize destination-end walking and reward Metro hubs with frequent BMTC feeders
  const walkScorePenalty =
    access.walkM / 42 +
    egress.walkM / 20 +
    corridor.walkToDestM / 220 +
    Math.max(0, totalWalkM - 850) / 14;
  const rankScore =
    totalMin +
    walkScorePenalty -
    accessFreqBonus -
    egressFreqBonus +
    (lateNightWarning ? 240 : 0);

  return {
    _rankScore: rankScore,
    candidate: {
      id: `transit-metro-${corridor.stationA.name.toLowerCase().replace(/\W+/g, "_")}-${corridor.stationB.name.toLowerCase().replace(/\W+/g, "_")}`,
      mode: "bus",
      line,
      sourceGeometry: line,
      km,
      distance,
      time: Math.max(180, totalMin * 60),
      steps,
      roadSteps,
      streetSubRoutes,
      streetDistance,
      metroExcludedKm: Number((corridor.path.distanceM / 1000).toFixed(2)),
      transitSegments,
      busMeta: {
        kind: "metro-combo",
        isMetroCombo: true,
        source: "BMTC + Namma Metro",
        routeNos,
        accessRoutes: accessRoutesList,
        egressRoutes: egressRoutesList,
        headsign: `${corridor.stationA.name} → ${corridor.stationB.name}`,
        boardStop: {
          name: access.busPlan
            ? `${access.busPlan.boardStop.name} (${accessRoutesList.join("/")})`
            : `${corridor.stationA.name} Metro`,
          coords: access.busPlan?.boardStop?.coords || corridor.stationA.coords,
          walkM: access.busPlan ? access.busPlan.walkToBoardM : access.walkM,
        },
        alightStop: {
          name: egress.busPlan
            ? `${egress.busPlan.alightStop.name} (${egressRoutesList.join("/")})`
            : `${corridor.stationB.name} Metro`,
          coords: egress.busPlan?.alightStop?.coords || corridor.stationB.coords,
          walkM: egress.busPlan ? egress.busPlan.walkFromAlightM : egress.walkM,
        },
        metroStationA: corridor.stationA,
        metroStationB: corridor.stationB,
        metroSummary: `${corridor.stationA.name} → ${corridor.stationB.name} (${corridor.path.stopCount} stops)`,
        hubFreqLabel:
          hubB?.departuresNext60m > 0
            ? `${hubB.departuresNext60m} buses/hr at ${corridor.stationB.name}`
            : "",
        departureIst: access.busPlan?.departureIst || schedAtStationA?.todayFirst || corridor.schedule?.todayFirst || "",
        waitMin: 3,
        rideMin: corridor.path.rideMin,
        walkToBoardM: access.busPlan ? access.busPlan.walkToBoardM : access.walkM,
        walkFromAlightM: egress.busPlan ? egress.busPlan.walkFromAlightM : egress.walkM,
        totalWalkM,
        estTotalMin: totalMin,
        activeNow: !lateNightWarning,
        metroActiveNow,
        accessBusActiveNow,
        egressBusActiveNow,
        metroWindow: schedAtStationA?.todayWindow || null,
        metroFirst: schedAtStationA?.todayFirst || null,
        metroLast: schedAtStationA?.todayLast || null,
        lateNightWarning,
      },
    },
  };
}

async function planMetroTransitCandidates(from, to, passMillis, signal, maxResults = 3) {
  if (distM(from, to) < 900) return [];
  const corridors = await findMetroCorridors(from, to, passMillis, 12);
  if (!corridors.length) return [];
  const built = (
    await Promise.all(
      corridors.slice(0, 10).map((c) =>
        buildSingleMetroCorridor(c, from, to, passMillis, signal).catch(() => null),
      ),
    )
  ).filter(Boolean);
  if (!built.length) return [];
  built.sort((a, b) => a._rankScore - b._rankScore);

  const chosen = [];
  const seenKey = new Set();
  for (const item of built) {
    const id = item.candidate.id;
    if (seenKey.has(id)) continue;
    seenKey.add(id);
    chosen.push(item.candidate);
    if (chosen.length >= maxResults) break;
  }
  return chosen;
}

async function planBusCandidates(from, to, passMillis, signal, onFirstRoute) {
  const [initialPlans, metroCombos] = await Promise.all([
    planBmtcBusRoutes({
      from,
      to,
      passMillis,
      maxWalkM: 1100,
      limit: 3,
      signal,
    }),
    planMetroTransitCandidates(from, to, passMillis, signal, 3).catch(() => []),
  ]);

  let plans = initialPlans;
  if (!plans.length && !metroCombos.length) {
    plans = await planBmtcBusRoutes({
      from,
      to,
      passMillis,
      maxWalkM: 1850,
      limit: 2,
      signal,
    });
  }

  const out = [];
  for (const mc of metroCombos) {
    out.push(mc);
    if (out.length === 1 && onFirstRoute && !signal?.aborted) {
      onFirstRoute(mc);
    }
  }

  if (plans.length) {
    const settled = await Promise.allSettled(
      plans.map((plan) =>
        buildBusCandidate(plan, from, to, signal).then((built) => {
          if (out.length === 0 && onFirstRoute && !signal?.aborted) {
            onFirstRoute(built);
          }
          return built;
        }),
      ),
    );
    for (const r of settled) {
      if (r.status === "fulfilled" && r.value?.km > 0) {
        out.push(r.value);
      }
    }
  }

  // Keep open active transit ahead of late-night closed ones
  out.sort((a, b) => {
    const aClosed = a.busMeta?.lateNightWarning ? 1 : 0;
    const bClosed = b.busMeta?.lateNightWarning ? 1 : 0;
    if (aClosed !== bClosed) return aClosed - bClosed;
    return 0;
  });

  // Late-night cutoff protection: if any/all transit options warn about closed timings,
  // suggest always-open non-closing road/walk routes right away
  const hasLateWarning = out.some((x) => x.busMeta?.lateNightWarning);
  const allClosed = out.length > 0 && out.every((x) => x.busMeta?.lateNightWarning);
  if (hasLateWarning) {
    const openRoadModes = distM(from, to) <= 3200 ? ["motorcycle", "walk"] : ["motorcycle", "drive"];
    const fallbackSettled = await Promise.allSettled(
      openRoadModes.map((mMode) =>
        fetchCandidateRoute([from, to], `always_open_${mMode}`, mMode, "balanced", signal).then((rt) => ({
          ...rt,
          mode: mMode,
          isNoClosingFallback: true,
          fallbackLabel:
            mMode === "walk"
              ? "Walk · Always open (no closing hours)"
              : mMode === "motorcycle"
                ? "2 Wheeler · Always open (no closing hours)"
                : "Car / Cab · Always open (no closing hours)",
        })),
      ),
    );
    for (const r of fallbackSettled) {
      if (r.status === "fulfilled" && r.value?.km > 0) {
        if (allClosed && out.length === 0 && onFirstRoute && !signal?.aborted) {
          onFirstRoute(r.value);
        }
        out.push(r.value);
      }
    }
  }

  if (!out.length && !isGoogleQuotaBlocked()) {
    try {
      const gRoutes = await fetchGoogleTransitDepartures({ origin: from, dest: to, signal });
      for (const gr of gRoutes.slice(0, 2)) {
        if (!gr.coords || gr.coords.length < 2) continue;
        const firstLeg = gr.transitLegs[0] || {};
        const lastLeg = gr.transitLegs[gr.transitLegs.length - 1] || firstLeg;
        const line = { type: "LineString", coordinates: gr.coords };
        const candidate = {
          id: gr.id,
          mode: "bus",
          line,
          sourceGeometry: line,
          km: length(line),
          distance: gr.distanceM || Math.round(length(line) * 1000),
          time: gr.durationSec || gr.durationMin * 60,
          steps: gr.steps,
          busMeta: {
            kind: gr.transitLegs.length > 1 ? "1-transfer" : "direct",
            source: "Google Transit",
            routeNos: gr.routeNos,
            headsign: firstLeg.headsign || "BMTC Transit",
            boardStop: { name: firstLeg.departureStop || "Nearest stop", walkM: 0 },
            alightStop: { name: lastLeg.arrivalStop || "Destination stop", walkM: 0 },
            departureIst: firstLeg.departureTimeIst || "",
            arrivalIst: lastLeg.arrivalTimeIst || "",
            waitMin: 0,
            rideMin: gr.durationMin,
            walkToBoardM: 0,
            walkFromAlightM: 0,
            totalWalkM: 0,
            estTotalMin: gr.durationMin,
            activeNow: true,
          },
        };
        if (out.length === 0 && onFirstRoute && !signal?.aborted) onFirstRoute(candidate);
        out.push(candidate);
      }
    } catch {
      // ignore if Google quota/network unavailable
    }
  }

  if (!out.length) {
    throw Error(
      "No BMTC bus routes found within walking range of both stops — try 2 Wheeler, Car, or Walk.",
    );
  }
  return { routes: out, failed: 0 };
}

export async function candidates(from, to, mode, signal, onFirstRoute, passMillis = Date.now()) {
  if (mode === "bus") {
    return planBusCandidates(from, to, passMillis, signal, onFirstRoute);
  }
  const primaryTypes = ["balanced", "short", "less_maneuvers"];
  const chordKm = distM(from, to) / 1000;
  const dx = to[0] - from[0];
  const dy = to[1] - from[1];
  const chord = Math.hypot(dx, dy);

  let probePts = [];
  if (chordKm >= 0.45 && chord > 0.002) {
    const nx = -dy / chord;
    const ny = dx / chord;
    const startOff = Math.min(0.0065, Math.max(0.0028, chordKm * 0.0014));
    const midOff = Math.min(0.011, Math.max(0.0048, chordKm * 0.0022));
    probePts = [
      ["start_east_exit", [from[0] + dx * 0.25 + nx * startOff, from[1] + dy * 0.25 + ny * startOff]],
      ["start_west_exit", [from[0] + dx * 0.25 - nx * startOff, from[1] + dy * 0.25 - ny * startOff]],
      ["northern_corridor", [from[0] + dx * 0.5 + nx * midOff, from[1] + dy * 0.5 + ny * midOff]],
      ["southern_corridor", [from[0] + dx * 0.5 - nx * midOff, from[1] + dy * 0.5 - ny * midOff]],
      ["late_east_corridor", [from[0] + dx * 0.72 + nx * startOff, from[1] + dy * 0.72 + ny * startOff]],
      ["late_west_corridor", [from[0] + dx * 0.72 - nx * startOff, from[1] + dy * 0.72 - ny * startOff]],
    ];
  }

  let notifiedFirst = false;
  const notifyIfFirst = (r) => {
    if (!notifiedFirst && r?.km > 0 && onFirstRoute && !signal?.aborted) {
      notifiedFirst = true;
      onFirstRoute(r);
    }
    return r;
  };

  // Launch primary routes and corridor probes concurrently, surfacing Route A the instant it lands
  const [primaryResults, altResults] = await Promise.all([
    Promise.allSettled(
      primaryTypes.map((method) =>
        fetchCandidateRoute([from, to], method, mode, method, signal).then(
          method === "balanced" ? notifyIfFirst : (r) => notifyIfFirst(r),
        ),
      ),
    ),
    probePts.length
      ? Promise.allSettled(
          probePts.map(([id, via]) =>
            fetchCandidateRoute([from, via, to], id, mode, "balanced", signal),
          ),
        )
      : Promise.resolve([]),
  ]);

  const out = [];
  const primaryWithSpur = [];
  let failed = 0;
  for (const res of primaryResults) {
    if (res.status === "fulfilled") {
      const r = res.value;
      if (r.km > 0) {
        if (routeHasUturn(r)) {
          primaryWithSpur.push(r);
        } else if (!out.some((o) => tooSimilarAlt(o, r))) {
          out.push(r);
        }
      }
    } else {
      signal.throwIfAborted();
      failed++;
    }
  }

  const baseDistPool = out.length ? out : primaryWithSpur;
  if (!baseDistPool.length) {
    throw Error("No route found for these places and travel mode.");
  }

  const minDist = Math.min(...baseDistPool.map((r) => r.distance));
  const validAlts = [];
  for (let idx = 0; idx < altResults.length; idx++) {
    const res = altResults[idx];
    if (res.status !== "fulfilled") continue;
    const r = res.value;
    const viaPt = probePts[idx]?.[1];
    if (!r || r.km <= 0 || r.distance > minDist * 1.48) continue;
    if (routeHasUturn(r, viaPt)) continue;
    const overlapWithPrimary = out.length
      ? Math.max(...out.map((o) => Math.max(routeOverlapFraction(o, r, 0.06), routeOverlapFraction(r, o, 0.06))))
      : 0;
    validAlts.push({ r, overlap: overlapWithPrimary });
  }
  // Prefer genuinely distinct corridors (lowest overlap with Route A first)
  validAlts.sort((a, b) => a.overlap - b.overlap);

  for (const { r } of validAlts) {
    if (out.length >= 4) break;
    if (!out.some((o) => tooSimilarAlt(o, r))) {
      out.push(r);
    }
  }

  // If strict overlap filtering left only 1 route, surface the single most-distinct
  // valid alternative (still rejecting near-identical clones >= 88% overlap).
  if (out.length < 2 && validAlts.length > 0) {
    for (const { r, overlap } of validAlts) {
      if (overlap < 0.88 && !out.some((o) => near(o, r) && near(r, o))) {
        out.push(r);
        break;
      }
    }
  }

  if (!out.length) {
    for (const r of primaryWithSpur) {
      if (!out.some((o) => near(o, r) && near(r, o))) out.push(r);
    }
  }

  return { routes: out, failed };
}

function distM(a, b) {
  const dLat = (a[1] - b[1]) * 111195;
  const dLng = (a[0] - b[0]) * 111195 * Math.cos(((a[1] + b[1]) * Math.PI) / 360);
  return Math.hypot(dLat, dLng);
}

/**
 * Detects whether a route makes an out-and-back U-turn reversal around `viaPoint`
 * (entering a dead-end/stub road to touch `viaPoint` and backtracking along the same street).
 */
export function hasViaUturn(coords, viaPoint) {
  if (!Array.isArray(coords) || coords.length < 4 || !viaPoint) return false;
  let vIdx = 0;
  let bestD = Infinity;
  for (let i = 0; i < coords.length; i++) {
    const d = distM(coords[i], viaPoint);
    if (d < bestD) {
      bestD = d;
      vIdx = i;
    }
  }
  if (vIdx <= 1 || vIdx >= coords.length - 2) return false;

  const sampleWindow = (dir) => {
    const pts = [];
    let acc = 0;
    for (let i = vIdx + dir; i >= 0 && i < coords.length; i += dir) {
      acc += distM(coords[i - dir], coords[i]);
      if (acc >= 25 && acc <= 150) pts.push({ acc, pt: coords[i] });
      if (acc > 150) break;
    }
    return pts;
  };

  const backPts = sampleWindow(-1);
  const fwdPts = sampleWindow(1);
  if (!backPts.length || !fwdPts.length) return false;

  // 1. Outgoing path overlaps incoming path within 22 m after leaving the pin
  for (const b of backPts) {
    for (const f of fwdPts) {
      if (distM(b.pt, f.pt) < 22) return true;
    }
  }

  // 2. Sharp ~160-180° heading reversal across the via vertex
  const inOrigin = backPts[Math.min(backPts.length - 1, 1)].pt;
  const outTarget = fwdPts[Math.min(fwdPts.length - 1, 1)].pt;
  const vPt = coords[vIdx];
  const v1 = [vPt[0] - inOrigin[0], vPt[1] - inOrigin[1]];
  const v2 = [outTarget[0] - vPt[0], outTarget[1] - vPt[1]];
  const n1 = Math.hypot(v1[0], v1[1]);
  const n2 = Math.hypot(v2[0], v2[1]);
  if (n1 > 0 && n2 > 0) {
    const cosA = (v1[0] * v2[0] + v1[1] * v2[1]) / (n1 * n2);
    if (cosA <= -0.78) return true; // >= ~141 deg U-turn / sharp reversal
  }
  return false;
}

/**
 * Checks if a route visits `viaPoint` and then backtracks away from `to`
 * (e.g. looping back toward the previous arterial when `to` is just ahead).
 */
function hasPostViaBacktrack(coords, viaPoint, to) {
  if (!Array.isArray(coords) || coords.length < 4 || !viaPoint || !to) return false;
  let bestIdx = 0;
  let bestD = Infinity;
  for (let i = 0; i < coords.length; i++) {
    const d = distM(coords[i], viaPoint);
    if (d < bestD) {
      bestD = d;
      bestIdx = i;
    }
  }
  const directRem = distM(coords[bestIdx], to);
  if (directRem < 40) return false;
  // Walk forward from via and check if the route jumps sharply farther from `to`
  let maxAway = directRem;
  let walked = 0;
  for (let i = bestIdx + 1; i < coords.length; i++) {
    walked += distM(coords[i - 1], coords[i]);
    const dTo = distM(coords[i], to);
    if (dTo > maxAway) maxAway = dTo;
    if (walked > Math.max(900, directRem * 2.5)) break;
  }
  const awayJump = maxAway - directRem;
  // When destination is close ahead (<700m), moving >120m further away is a bad detour
  if (directRem < 700 && awayJump > Math.max(120, directRem * 0.45)) return true;
  if (awayJump > Math.max(320, directRem * 0.6)) return true;
  return false;
}

function minDistToPoint(coords, pt) {
  if (!Array.isArray(coords) || !coords.length || !pt) return Infinity;
  let best = Infinity;
  for (let i = 0; i < coords.length; i++) {
    const d = distM(coords[i], pt);
    if (d < best) best = d;
  }
  return best;
}

function sortViasAlongCorridor(from, vias, to) {
  if (!Array.isArray(vias) || vias.length <= 1) return vias || [];
  const cx = to[0] - from[0];
  const cy = to[1] - from[1];
  const len2 = cx * cx + cy * cy || 1;
  return [...vias].sort((a, b) => {
    const ta = ((a[0] - from[0]) * cx + (a[1] - from[1]) * cy) / len2;
    const tb = ((b[0] - from[0]) * cx + (b[1] - from[1]) * cy) / len2;
    return ta - tb;
  });
}

function mergeTwoLegRoutes(leg1, leg2, id = "custom_path") {
  if (!leg1?.line?.coordinates?.length || !leg2?.line?.coordinates?.length) return null;
  const c1 = leg1.line.coordinates;
  const c2 = leg2.line.coordinates;
  const coords = [...c1, ...(distM(c1[c1.length - 1], c2[0]) < 8 ? c2.slice(1) : c2)];
  const mergedLine = { type: "LineString", coordinates: coords };
  const totalKm = (leg1.km || 0) + (leg2.km || 0);
  return {
    ...leg1,
    id,
    line: mergedLine,
    sourceGeometry: mergedLine,
    km: totalKm,
    distance: Math.round((leg1.distance || 0) + (leg2.distance || 0)),
    time: (leg1.time || 0) + (leg2.time || 0),
    steps: [...(leg1.steps || []), ...(leg2.steps || [])],
  };
}

/**
 * Detects dead-end spurs / backtrack loops anywhere along a route where the path deviates
 * >= 45 m into a side street and reverses back within 20 m of the earlier junction.
 */
export function hasRouteSpur(coords) {
  if (!Array.isArray(coords) || coords.length < 4) return false;
  const pts = [coords[0]];
  let acc = 0;
  for (let i = 1; i < coords.length; i++) {
    acc += distM(coords[i - 1], coords[i]);
    if (acc >= 15 || i === coords.length - 1) {
      pts.push(coords[i]);
      acc = 0;
    }
  }
  for (let i = 0; i < pts.length - 3; i++) {
    let maxExcursion = 0;
    let walked = 0;
    for (let j = i + 1; j < pts.length; j++) {
      walked += distM(pts[j - 1], pts[j]);
      if (walked > 900) break;
      const d = distM(pts[i], pts[j]);
      if (d > maxExcursion) maxExcursion = d;
      if (maxExcursion >= 45 && d <= 20 && walked >= maxExcursion * 1.9) {
        return true;
      }
    }
  }
  return false;
}

/**
 * Checks geometric out-and-back U-turns (at `viaPoint` or anywhere along the route)
 * AND any mid-route Geoapify turn instruction containing a U-turn maneuver.
 */
export function routeHasUturn(route, viaPoint = null) {
  if (viaPoint && hasViaUturn(route?.line?.coordinates, viaPoint)) return true;
  if (hasRouteSpur(route?.line?.coordinates)) return true;
  const steps = route?.steps || [];
  for (let i = 1; i < steps.length - 1; i++) {
    const t = `${steps[i]?.instruction?.type || ""} ${steps[i]?.instruction?.text || ""}`.toLowerCase();
    if (/\bu[- ]?turn\b/.test(t)) return true;
  }
  return false;
}

export async function customCandidate(from, viaPoints, to, mode, signal) {
  const geoMode = mode === "bus" ? "drive" : mode;
  const orderedVias = sortViasAlongCorridor(from, viaPoints, to);
  const lastVia = orderedVias[orderedVias.length - 1];
  const prefix = orderedVias.slice(0, -1);

  const [directBalanced, directLess, directShort, splitLeg1, splitLeg2] = await Promise.all([
    fetchCandidateRoute([from, ...orderedVias, to], "custom_path", geoMode, "balanced", signal),
    fetchCandidateRoute([from, ...orderedVias, to], "custom_path", geoMode, "less_maneuvers", signal).catch(
      () => null,
    ),
    fetchCandidateRoute([from, ...orderedVias, to], "custom_path", geoMode, "short", signal).catch(
      () => null,
    ),
    lastVia
      ? fetchCandidateRoute([from, ...prefix, lastVia], "custom_path_l1", geoMode, "short", signal).catch(
          () => null,
        )
      : Promise.resolve(null),
    lastVia
      ? fetchCandidateRoute([lastVia, to], "custom_path_l2", geoMode, "short", signal).catch(() => null)
      : Promise.resolve(null),
  ]);

  const splitMerged = mergeTwoLegRoutes(splitLeg1, splitLeg2, "custom_path");

  const scoreCand = (cand, targetVias = orderedVias) => {
    if (!cand?.line?.coordinates?.length) return Infinity;
    const coords = cand.line.coordinates;
    const hasUturn = Boolean(lastVia && routeHasUturn(cand, lastVia));
    const hasBacktrack = Boolean(lastVia && hasPostViaBacktrack(coords, lastVia, to));
    let maxViaGap = 0;
    for (const v of targetVias) {
      const gap = minDistToPoint(coords, v);
      if (gap > maxViaGap) maxViaGap = gap;
    }
    let penalty = cand.distance || 0;
    if (hasUturn) penalty += 15000;
    if (hasBacktrack) penalty += 12000;
    if (maxViaGap > 120) penalty += (maxViaGap - 120) * 18;
    return penalty;
  };

  const baseCandidates = [directBalanced, directLess, directShort, splitMerged].filter(Boolean);
  baseCandidates.sort((a, b) => scoreCand(a) - scoreCand(b));
  const bestBase = baseCandidates[0];

  const baseClean =
    bestBase &&
    (!lastVia ||
      (!routeHasUturn(bestBase, lastVia) &&
        !hasPostViaBacktrack(bestBase.line?.coordinates, lastVia, to)));
  if (baseClean) return bestBase;

  // Direction toward destination (clamped so we never overshoot past `to`)
  const distToDestM = lastVia ? distM(lastVia, to) : 0;
  const dx = to[0] - lastVia[0];
  const dy = to[1] - lastVia[1];
  const dlen = Math.hypot(dx, dy) || 1;
  const dux = dx / dlen;
  const duy = dy / dlen;

  // Perpendicular unit vector across divided dual-carriageway roads
  const px = -duy;
  const py = dux;

  // 1) Opposite carriageway snaps (±22m, ±45m)
  // 2) Safe forward anchors clamped to <= 45% of remaining distance toward destination
  const probeConfigs = [
    { v: [...prefix, [lastVia[0] + px * 0.00022, lastVia[1] + py * 0.00022]], type: "short" },
    { v: [...prefix, [lastVia[0] - px * 0.00022, lastVia[1] - py * 0.00022]], type: "short" },
    { v: [...prefix, [lastVia[0] + px * 0.00045, lastVia[1] + py * 0.00045]], type: "balanced" },
    { v: [...prefix, [lastVia[0] - px * 0.00045, lastVia[1] - py * 0.00045]], type: "balanced" },
  ];
  if (distToDestM > 350) {
    const stepDeg1 = Math.min(0.0012, (distToDestM * 0.3) / 111195);
    const stepDeg2 = Math.min(0.0022, (distToDestM * 0.45) / 111195);
    const stepDeg3 = Math.min(0.0036, (distToDestM * 0.65) / 111195);
    probeConfigs.push(
      { v: [...prefix, lastVia, [lastVia[0] + dux * stepDeg1, lastVia[1] + duy * stepDeg1]], type: "short" },
      { v: [...prefix, [lastVia[0] + dux * stepDeg2, lastVia[1] + duy * stepDeg2]], type: "less_maneuvers" },
      { v: [...prefix, [lastVia[0] + dux * stepDeg3, lastVia[1] + duy * stepDeg3]], type: "short" },
    );
  }

  const probes = await Promise.allSettled(
    probeConfigs.map((cfg) =>
      fetchCandidateRoute([from, ...cfg.v, to], "custom_path", geoMode, cfg.type, signal),
    ),
  );

  const all = [
    ...baseCandidates,
    ...probes.filter((p) => p.status === "fulfilled").map((p) => p.value),
  ].filter(Boolean);
  all.sort((a, b) => scoreCand(a, orderedVias) - scoreCand(b, orderedVias));
  return all[0] || directBalanced;
}

/**
 * Single fast routing call for live off-route recalculation (<1s, no detour probes).
 */
export async function fastReroute(fromCoords, toCoords, mode, signal) {
  return fetchCandidateRoute(
    [fromCoords, toCoords],
    "rerouted",
    mode === "bus" ? "walk" : mode,
    "balanced",
    signal,
  );
}
export const hours = (p) =>
  p.opening_hours || p.datasource?.raw?.opening_hours || "";
export async function detail(id, signal) {
  const r = await request(
    "v2/place-details",
    { id, features: "details" },
    signal,
  );
  return r.features?.[0]?.properties || {};
}
export async function reverse(coords, signal) {
  const data = await request(
    "v1/geocode/reverse",
    { lon: coords[0], lat: coords[1], limit: 1 },
    signal,
  );
  return data.features[0]?.properties?.formatted;
}
export async function corridor(route, signal, width = 150, maxPages = 6) {
  const { records, coverage } = await fetchAllPlacesAlongRoute(
    route.sourceGeometry || route.line,
    width,
    (body, s) => request("v2/places", {}, s, body),
    signal,
    maxPages,
  );
  const places = normalisePlaces(route, records, width);
  const missing = places
    .filter((p) => p.p.place_id && !hours(p.p))
    .sort((a, b) => a.metres - b.metres);
  const targets = missing.slice(0, Math.min(12, rules.enrichmentLimit));
  await Promise.all(
    targets.map(async (item) => {
      try {
        item.p = { ...item.p, ...(await detail(item.p.place_id, signal)) };
        item.detailsChecked = true;
      } catch {
        signal.throwIfAborted();
        item.detailFailed = true;
      }
    }),
  );
  const unavailable = [
    ...new Set(
      coverage.filter((c) => c.state !== "complete").map((c) => c.group),
    ),
  ];
  return {
    places,
    coverage,
    unavailable,
    failed: coverage.every((c) => c.state === "failed"),
    issues: coverage
      .filter((c) => c.state !== "complete")
      .map(
        (c) =>
          c.label +
          (c.state === "limited"
            ? " reached its page budget."
            : " could not be fully retrieved."),
      ),
  };
}

function classifyViewportCategory(cats = []) {
  const joined = cats.join(",");
  if (joined.includes("healthcare.hospital")) return ["hospital", "hospital"];
  if (joined.includes("healthcare.") || joined.includes("pharmacy"))
    return ["clinic", "clinic"];
  if (joined.includes("service.police") || joined.includes("service.fire_station"))
    return ["support", "support"];
  if (joined.includes("public_transport")) return ["transport", "transport"];
  if (joined.includes("service.vehicle.fuel") || joined.includes("parking"))
    return ["fuel", "fuel"];
  if (
    joined.includes("religion") ||
    joined.includes("leisure") ||
    joined.includes("education") ||
    joined.includes("tourism") ||
    joined.includes("entertainment")
  )
    return ["landmark", "landmark"];
  if (joined.includes("catering")) return ["activity", "food"];
  if (
    joined.includes("supermarket") ||
    joined.includes("shopping_mall") ||
    joined.includes("department_store") ||
    joined.includes("marketplace")
  )
    return ["activity", "large"];
  return ["activity", "retail"];
}

export async function viewportPlaces(bounds, signal, opts = {}) {
  const skipOverpass = Boolean(opts?.skipOverpass);
  // Check local Bengaluru Overture tiles, Supabase PostGIS catalog & OpenStreetMap Overpass essentials (zoomed-in screen only)
  const [catalogRows, localOverture, overpassRows] = await Promise.all([
    fetchCatalogInBbox(bounds, signal).catch(() => []),
    fetchLocalOvertureInBbox(bounds, signal).catch(() => []),
    skipOverpass ? Promise.resolve([]) : fetchOverpassEssentialsInBbox(bounds, signal).catch(() => []),
  ]);
  const normalizedOverpass = overpassRows.map((item) => ({
    id: item.id,
    sourceId: item.id,
    sourceProvider: "OpenStreetMap Overpass",
    p: {
      name: item.name,
      categories: item.categories,
      address_line2: item.address || "",
      datasource: { raw: { opening_hours: item.hours || undefined } },
    },
    coords: item.coords,
    group: item.group,
    displayGroup: item.displayGroup,
    metres: 0,
    progress: 0,
  }));
  const combinedLocal = mergeCatalogPlaces(
    mergeCatalogPlaces(catalogRows, localOverture),
    normalizedOverpass,
  );

  const w = Number(bounds.west.toFixed(3));
  const s = Number(bounds.south.toFixed(3));
  const e = Number(bounds.east.toFixed(3));
  const n = Number(bounds.north.toFixed(3));
  const midLng = Number(((w + e) / 2).toFixed(3));
  const midLat = Number(((s + n) / 2).toFixed(3));

  // If local Overture / PostGIS already covers this view (>=80 places), only fetch
  // Geoapify civic/transit/hours supplements (4 fast calls instead of 12), saving quota!
  const tasks =
    combinedLocal.length >= 80
      ? [
          request("v2/places", { categories: "commercial", filter: `rect:${w},${s},${e},${n}`, limit: 500 }, signal),
          request("v2/places", { categories: "healthcare", filter: `rect:${w},${s},${e},${n}`, limit: 500 }, signal),
          request("v2/places", { categories: "service.police,service.fire_station,service.vehicle.fuel", filter: `rect:${w},${s},${e},${n}`, limit: 500 }, signal),
          request("v2/places", { categories: "public_transport", filter: `rect:${w},${s},${e},${n}`, limit: 500 }, signal),
          request("v2/places", { categories: "religion,leisure.park,education", filter: `rect:${w},${s},${e},${n}`, limit: 500 }, signal),
        ]
      : [
          ...[
            `rect:${w},${s},${midLng},${midLat}`,
            `rect:${midLng},${s},${e},${midLat}`,
            `rect:${w},${midLat},${midLng},${n}`,
            `rect:${midLng},${midLat},${e},${n}`,
          ].flatMap((rect) => [
            request("v2/places", { categories: "commercial", filter: rect, limit: 500 }, signal),
            request("v2/places", { categories: "catering", filter: rect, limit: 500 }, signal),
          ]),
          request("v2/places", { categories: "healthcare", filter: `rect:${w},${s},${e},${n}`, limit: 500 }, signal),
          request("v2/places", { categories: "service.police,service.fire_station,service.vehicle.fuel", filter: `rect:${w},${s},${e},${n}`, limit: 500 }, signal),
          request("v2/places", { categories: "public_transport", filter: `rect:${w},${s},${e},${n}`, limit: 500 }, signal),
          request("v2/places", { categories: "service,accommodation,entertainment", filter: `rect:${w},${s},${e},${n}`, limit: 500 }, signal),
        ];

  const results = await Promise.allSettled(tasks);

  const seen = new Map();
  for (const res of results) {
    if (res.status !== "fulfilled") continue;
    for (const f of res.value.features || []) {
      const p = f?.properties;
      const coords = f?.geometry?.coordinates;
      if (!p || !validCoordinate(coords)) continue;
      const raw = p.datasource?.raw;
      const id =
        p.place_id ||
        (raw?.osm_type && raw?.osm_id
          ? `osm:${raw.osm_type}:${raw.osm_id}`
          : `vp:${p.name || ""}|${coords.join(",")}`);
      if (seen.has(id)) continue;
      const [group, displayGroup] = classifyViewportCategory(p.categories);
      seen.set(id, {
        id,
        sourceId: p.place_id || id,
        sourceProvider: p.datasource?.sourcename || "Geoapify",
        p,
        coords,
        group,
        displayGroup,
        metres: 0,
        progress: 0,
      });
    }
  }
  return mergeCatalogPlaces([...seen.values()], combinedLocal);
}
