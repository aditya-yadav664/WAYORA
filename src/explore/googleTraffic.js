import { DateTime } from "luxon";

export const TRAFFIC_SPEED_COLOR = {
  NORMAL: "#22c55e",
  SLOW: "#f59e0b",
  TRAFFIC_JAM: "#ef4444",
};

export const TRAFFIC_SPEED_LABEL = {
  NORMAL: "Clear traffic",
  SLOW: "Moderate slowdown",
  TRAFFIC_JAM: "Heavy jam",
};

const trafficCache = new Map();
const transitCache = new Map();
let googleQuotaBlockedUntil = 0;

/** Returns whether Google Routes API recently hit its daily 100/day quota limit. */
export function isGoogleQuotaBlocked() {
  return Date.now() < googleQuotaBlockedUntil;
}

function formatGoogleIsoIst(iso) {
  if (!iso) return "";
  const dt = DateTime.fromISO(iso).setZone("Asia/Kolkata");
  return dt.isValid ? dt.toFormat("h:mm a") : "";
}

/** Decodes Google Encoded Polyline Algorithm Format (1e-5) into [lng, lat] pairs. */
export function decodeGooglePolyline(encoded) {
  const coords = [];
  let index = 0;
  let lat = 0;
  let lng = 0;
  while (index < encoded.length) {
    let shift = 0;
    let result = 0;
    let b;
    do {
      b = encoded.charCodeAt(index++) - 63;
      result |= (b & 0x1f) << shift;
      shift += 5;
    } while (b >= 0x20);
    lat += (result & 1) !== 0 ? ~(result >> 1) : result >> 1;

    shift = 0;
    result = 0;
    do {
      b = encoded.charCodeAt(index++) - 63;
      result |= (b & 0x1f) << shift;
      shift += 5;
    } while (b >= 0x20);
    lng += (result & 1) !== 0 ? ~(result >> 1) : result >> 1;

    coords.push([lng / 1e5, lat / 1e5]);
  }
  return coords;
}

function parseSeconds(str) {
  return Number(String(str || "0").replace("s", "")) || 0;
}

function approxDistM(a, b) {
  const dLat = (a[1] - b[1]) * 111195;
  const dLng = (a[0] - b[0]) * 111195 * Math.cos(((a[1] + b[1]) * Math.PI) / 360);
  return Math.hypot(dLat, dLng);
}

/**
 * Picks up to `maxVia` evenly spaced intermediate `[lng, lat]` points along a polyline
 * so traffic APIs follow the user's chosen route corridor rather than picking a different road.
 */
export function sampleRouteViaPoints(routeCoords, maxVia = 10) {
  if (!Array.isArray(routeCoords) || routeCoords.length < 4) return [];
  const totalLen = routeCoords.reduce(
    (sum, pt, idx) => (idx === 0 ? 0 : sum + approxDistM(routeCoords[idx - 1], pt)),
    0,
  );
  if (totalLen < 350) return [];
  const count = Math.min(maxVia, Math.max(2, Math.floor(totalLen / 750)));
  const targets = Array.from({ length: count }, (_, i) => ((i + 1) / (count + 1)) * totalLen);

  const via = [];
  let walked = 0;
  let tIdx = 0;
  for (let i = 1; i < routeCoords.length && tIdx < targets.length; i++) {
    const seg = approxDistM(routeCoords[i - 1], routeCoords[i]);
    walked += seg;
    while (tIdx < targets.length && walked >= targets[tIdx]) {
      const pt = routeCoords[i];
      if (!via.length || approxDistM(via[via.length - 1], pt) > 120) {
        via.push(pt);
      }
      tIdx++;
    }
  }
  return via;
}

function distToSegmentM(p, a, b) {
  const cos = Math.cos(((a[1] + b[1]) * Math.PI) / 360);
  const kx = 111195 * cos;
  const ky = 111195;
  const px = (p[0] - a[0]) * kx;
  const py = (p[1] - a[1]) * ky;
  const bx = (b[0] - a[0]) * kx;
  const by = (b[1] - a[1]) * ky;
  const len2 = bx * bx + by * by;
  const t = len2 > 0 ? Math.max(0, Math.min(1, (px * bx + py * by) / len2)) : 0;
  return Math.hypot(px - t * bx, py - t * by);
}

/**
 * Projects speed-reading intervals onto the user's exact selected `routeCoords`
 * (within `maxDistM`), merging adjacent same-speed spans so traffic overlays align 1:1 with the selected route.
 */
export function projectTrafficOntoRoute(routeCoords, providerCoords, intervals, maxDistM = 85) {
  if (!Array.isArray(routeCoords) || routeCoords.length < 2) return [];
  if (!Array.isArray(providerCoords) || providerCoords.length < 2) return [];

  const edgeSpeed = new Array(providerCoords.length - 1).fill("NORMAL");
  for (const iv of intervals || []) {
    const s = Math.max(0, iv.startPolylinePointIndex || 0);
    const e = Math.min(
      providerCoords.length - 1,
      iv.endPolylinePointIndex ?? providerCoords.length - 1,
    );
    const sp = iv.speed || "NORMAL";
    for (let k = s; k < e && k < edgeSpeed.length; k++) edgeSpeed[k] = sp;
  }

  const merged = [];
  for (let i = 0; i < routeCoords.length - 1; i++) {
    const a = routeCoords[i];
    const b = routeCoords[i + 1];
    const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];

    let bestDist = Infinity;
    let bestEdge = -1;
    for (let k = 0; k < providerCoords.length - 1; k++) {
      const d = distToSegmentM(mid, providerCoords[k], providerCoords[k + 1]);
      if (d < bestDist) {
        bestDist = d;
        bestEdge = k;
      }
    }
    if (bestEdge === -1 || bestDist > maxDistM) continue;

    const speed = edgeSpeed[bestEdge];
    const prev = merged[merged.length - 1];
    if (
      prev &&
      prev.properties.speed === speed &&
      prev.geometry.coordinates[prev.geometry.coordinates.length - 1][0] === a[0] &&
      prev.geometry.coordinates[prev.geometry.coordinates.length - 1][1] === a[1]
    ) {
      prev.geometry.coordinates.push(b);
    } else {
      merged.push({
        type: "Feature",
        properties: {
          id: merged.length,
          speed,
          color: TRAFFIC_SPEED_COLOR[speed] || "#22c55e",
          label: TRAFFIC_SPEED_LABEL[speed] || "Clear traffic",
        },
        geometry: { type: "LineString", coordinates: [a, b] },
      });
    }
  }
  return merged;
}

function buildIntervalFeatures(coords, intervals) {
  return (intervals || [])
    .map((iv, idx) => {
      const s = Math.max(0, iv.startPolylinePointIndex || 0);
      const e = Math.min(coords.length - 1, iv.endPolylinePointIndex ?? coords.length - 1);
      const seg = coords.slice(s, e + 1);
      if (seg.length < 2) return null;
      return {
        type: "Feature",
        properties: {
          id: idx,
          speed: iv.speed || "NORMAL",
          color: TRAFFIC_SPEED_COLOR[iv.speed] || "#22c55e",
          label: TRAFFIC_SPEED_LABEL[iv.speed] || "Clear traffic",
        },
        geometry: { type: "LineString", coordinates: seg },
      };
    })
    .filter(Boolean);
}

function summarizeIntervals(intervals, totalPts) {
  const counts = { NORMAL: 0, SLOW: 0, TRAFFIC_JAM: 0 };
  let totalVerts = 0;
  for (const iv of intervals) {
    const span = Math.max(
      1,
      (iv.endPolylinePointIndex ?? totalPts - 1) - (iv.startPolylinePointIndex || 0),
    );
    counts[iv.speed || "NORMAL"] = (counts[iv.speed || "NORMAL"] || 0) + span;
    totalVerts += span;
  }
  return {
    normalPct: totalVerts ? Math.round((counts.NORMAL / totalVerts) * 100) : 100,
    slowPct: totalVerts ? Math.round((counts.SLOW / totalVerts) * 100) : 0,
    jamPct: totalVerts ? Math.round((counts.TRAFFIC_JAM / totalVerts) * 100) : 0,
  };
}

/**
 * Fetches live Google Maps congestion along a route using Google Routes API v2
 * (`TRAFFIC_AWARE` + `TRAFFIC_ON_POLYLINE`).
 */
export async function fetchGoogleTrafficRoute({
  origin,
  dest,
  routeCoords = null,
  routeKey = "",
  travelMode = "DRIVE",
  departureMs = null,
  signal,
}) {
  const startPt = routeCoords?.length >= 2 ? routeCoords[0] : origin;
  const endPt = routeCoords?.length >= 2 ? routeCoords[routeCoords.length - 1] : dest;
  const viaPts = routeCoords?.length >= 4 ? sampleRouteViaPoints(routeCoords, 10) : [];
  const futureDepartureIso =
    Number.isFinite(departureMs) && departureMs > Date.now() + 120000
      ? new Date(departureMs).toISOString()
      : null;
  const depBucket = futureDepartureIso ? futureDepartureIso.slice(0, 15) : "now";

  const cacheKey = `${routeKey}|${startPt.join(",")}|${endPt.join(",")}|${viaPts.length}|${travelMode}|${depBucket}`;
  const hit = trafficCache.get(cacheKey);
  if (hit && Date.now() - hit.ts < 240000) {
    return hit.data;
  }

  const googleKey = import.meta.env?.VITE_GOOGLE_MAPS_API_KEY;
  if (!googleKey) {
    throw Error("Missing VITE_GOOGLE_MAPS_API_KEY in .env.local");
  }
  if (Date.now() < googleQuotaBlockedUntil) {
    throw Error("Google Routes API 429: daily quota reached — try again later.");
  }

  const body = {
    origin: {
      location: { latLng: { latitude: startPt[1], longitude: startPt[0] } },
    },
    destination: {
      location: { latLng: { latitude: endPt[1], longitude: endPt[0] } },
    },
    ...(viaPts.length
      ? {
          intermediates: viaPts.map((pt) => ({
            via: true,
            location: { latLng: { latitude: pt[1], longitude: pt[0] } },
          })),
        }
      : {}),
    travelMode,
    ...(futureDepartureIso ? { departureTime: futureDepartureIso } : {}),
    routingPreference: "TRAFFIC_AWARE",
    extraComputations: ["TRAFFIC_ON_POLYLINE"],
    polylineQuality: "HIGH_QUALITY",
  };

  const sendRequest = async (reqBody) =>
    fetch("https://routes.googleapis.com/directions/v2:computeRoutes", {
      method: "POST",
      signal,
      headers: {
        "Content-Type": "application/json",
        "X-Goog-Api-Key": googleKey,
        "X-Goog-FieldMask":
          "routes.duration,routes.staticDuration,routes.distanceMeters,routes.polyline.encodedPolyline,routes.travelAdvisory.speedReadingIntervals",
      },
      body: JSON.stringify(reqBody),
    });

  let res = await sendRequest(body);
  if (res.status === 400 && (futureDepartureIso || travelMode !== "DRIVE")) {
    const fallbackBody = { ...body, travelMode: "DRIVE" };
    delete fallbackBody.departureTime;
    res = await sendRequest(fallbackBody);
  }
  if (res.status === 429) {
    googleQuotaBlockedUntil = Date.now() + 30 * 60000;
    throw Error("Google Routes API 429");
  }
  if (!res.ok) {
    const msg = await res.text();
    throw Error(`Google Routes API ${res.status}: ${msg.slice(0, 140)}`);
  }
  const data = await res.json();
  const r0 = data?.routes?.[0];
  if (!r0?.polyline?.encodedPolyline) {
    throw Error("No route returned by Google Routes API.");
  }

  const coords = decodeGooglePolyline(r0.polyline.encodedPolyline);
  const intervals = r0.travelAdvisory?.speedReadingIntervals || [
    {
      startPolylinePointIndex: 0,
      endPolylinePointIndex: coords.length - 1,
      speed: "NORMAL",
    },
  ];

  let features =
    routeCoords?.length >= 2
      ? projectTrafficOntoRoute(routeCoords, coords, intervals, 85)
      : [];
  if (!features.length) {
    features = buildIntervalFeatures(coords, intervals);
  }

  const durSec = parseSeconds(r0.duration);
  const statSec = parseSeconds(r0.staticDuration);
  const pct = summarizeIntervals(intervals, coords.length);

  const result = {
    provider: "Google",
    coords,
    features,
    distanceKm: ((r0.distanceMeters || 0) / 1000).toFixed(2),
    liveSec: durSec,
    staticSec: statSec,
    liveMin: Math.round(durSec / 60),
    staticMin: Math.round(statSec / 60),
    delayMin: Math.max(0, Math.round((durSec - statSec) / 60)),
    intervalsCount: intervals.length,
    ...pct,
    updatedIst: DateTime.now().setZone("Asia/Kolkata").toFormat("h:mm:ss a"),
    intervals,
  };

  if (trafficCache.size >= 30) trafficCache.delete(trafficCache.keys().next().value);
  trafficCache.set(cacheKey, { ts: Date.now(), data: result });
  return result;
}

/**
 * Parses Google Routes API v2 `TRANSIT` response (`computeRoutes` with
 * `transitDetails` field mask) into structured bus legs and polylines.
 */
export function parseGoogleTransitRoutes(data) {
  const routes = Array.isArray(data?.routes) ? data.routes : [];
  return routes
    .map((r, idx) => {
      const coords = r?.polyline?.encodedPolyline
        ? decodeGooglePolyline(r.polyline.encodedPolyline)
        : [];
      const durSec = parseSeconds(r?.duration);
      const distM = Number(r?.distanceMeters) || 0;
      const stepsRaw = Array.isArray(r?.legs?.[0]?.steps) ? r.legs[0].steps : [];

      const transitLegs = [];
      const steps = [];
      for (const st of stepsRaw) {
        const td = st?.transitDetails;
        const stepDist = Number(st?.distanceMeters) || 0;
        const stepDur = parseSeconds(st?.staticDuration);
        if (td) {
          const line = td.transitLine || {};
          const stopDet = td.stopDetails || {};
          const lineShort = line.nameShort || line.name || "Bus";
          const lineName = line.name || lineShort;
          const headsign = td.headsign || "";
          const departureStop = stopDet.departureStop?.name || "Board stop";
          const arrivalStop = stopDet.arrivalStop?.name || "Alight stop";
          const departureTimeIst = formatGoogleIsoIst(stopDet.departureTime);
          const arrivalTimeIst = formatGoogleIsoIst(stopDet.arrivalTime);
          const stopCount = Number(td.stopCount) || 0;
          const vehicleType = line.vehicle?.type || "BUS";

          transitLegs.push({
            lineShort,
            lineName,
            headsign,
            vehicleType,
            departureStop,
            arrivalStop,
            departureTimeIst,
            arrivalTimeIst,
            stopCount,
          });
          steps.push({
            distance: stepDist,
            time: stepDur,
            instruction: {
              text: `Take Bus ${lineShort}${headsign ? ` towards ${headsign}` : ""} from ${departureStop} to ${arrivalStop}${stopCount ? ` (${stopCount} stops)` : ""}`,
            },
          });
        } else if (st?.navigationInstruction?.instructions) {
          steps.push({
            distance: stepDist,
            time: stepDur,
            instruction: { text: st.navigationInstruction.instructions },
          });
        }
      }

      const routeNos = [...new Set(transitLegs.map((l) => l.lineShort).filter(Boolean))];
      return {
        id: `google-transit-${idx}`,
        provider: "Google Transit",
        durationMin: Math.max(1, Math.round(durSec / 60)),
        durationSec: durSec,
        distanceM: distM,
        coords,
        transitLegs,
        routeNos,
        steps,
        updatedIst: DateTime.now().setZone("Asia/Kolkata").toFormat("h:mm:ss a"),
      };
    })
    .filter((r) => r.transitLegs.length > 0 || r.coords.length >= 2);
}

/**
 * On-demand live Google Maps bus transit lookup via Google Routes API v2 (`TRANSIT`).
 * Note: Shares the Google Cloud project's 100/day `computeRoutes` quota with Live Traffic.
 */
export async function fetchGoogleTransitDepartures({ origin, dest, signal }) {
  if (!origin || origin.length < 2 || !dest || dest.length < 2) {
    throw Error("Origin and destination coordinates required for Live Google Transit.");
  }
  const cacheKey = `${origin[0].toFixed(4)},${origin[1].toFixed(4)}|${dest[0].toFixed(4)},${dest[1].toFixed(4)}`;
  const hit = transitCache.get(cacheKey);
  if (hit && Date.now() - hit.ts < 90000) {
    return hit.data;
  }

  const googleKey = import.meta.env?.VITE_GOOGLE_MAPS_API_KEY;
  if (!googleKey) {
    throw Error("Missing VITE_GOOGLE_MAPS_API_KEY in .env.local");
  }
  if (Date.now() < googleQuotaBlockedUntil) {
    throw Error(
      "Google Routes 100/day quota reached (shared with Live Traffic) — showing Wayora BMTC schedule.",
    );
  }

  const res = await fetch(
    "https://routes.googleapis.com/directions/v2:computeRoutes",
    {
      method: "POST",
      signal,
      headers: {
        "Content-Type": "application/json",
        "X-Goog-Api-Key": googleKey,
        "X-Goog-FieldMask":
          "routes.duration,routes.distanceMeters,routes.polyline.encodedPolyline,routes.legs.steps.transitDetails,routes.legs.steps.navigationInstruction,routes.legs.steps.distanceMeters,routes.legs.steps.staticDuration",
      },
      body: JSON.stringify({
        origin: { location: { latLng: { latitude: origin[1], longitude: origin[0] } } },
        destination: { location: { latLng: { latitude: dest[1], longitude: dest[0] } } },
        travelMode: "TRANSIT",
        transitPreferences: { allowedTravelModes: ["BUS"] },
        computeAlternativeRoutes: true,
      }),
    },
  );
  if (res.status === 429) {
    googleQuotaBlockedUntil = Date.now() + 30 * 60000;
    throw Error(
      "Google Routes 100/day quota reached (shared with Live Traffic) — showing Wayora BMTC schedule.",
    );
  }
  if (!res.ok) {
    const msg = await res.text();
    throw Error(`Google Transit ${res.status}: ${msg.slice(0, 140)}`);
  }

  const raw = await res.json();
  const parsed = parseGoogleTransitRoutes(raw);
  if (transitCache.size >= 24) transitCache.delete(transitCache.keys().next().value);
  transitCache.set(cacheKey, { ts: Date.now(), data: parsed });
  return parsed;
}
