import { DateTime } from "luxon";

let manifestPromise = null;
const busTileCache = new Map();

function loadBusManifest() {
  if (typeof window === "undefined" || typeof fetch === "undefined") {
    return Promise.resolve(null);
  }
  if (!manifestPromise) {
    manifestPromise = fetch("/data/blr/bus/manifest.json")
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null);
  }
  return manifestPromise;
}

async function loadBusTile(key, signal) {
  if (busTileCache.has(key)) return busTileCache.get(key);
  try {
    const res = await fetch(`/data/blr/bus/${key}.json`, signal ? { signal } : undefined);
    if (!res.ok) return [];
    const data = await res.json();
    if (busTileCache.size >= 40) {
      busTileCache.delete(busTileCache.keys().next().value);
    }
    busTileCache.set(key, data);
    return data;
  } catch {
    return [];
  }
}

function approxMetres(a, b) {
  const dLat = (a[1] - b[1]) * 111195;
  const dLng = (a[0] - b[0]) * 111195 * Math.cos(((a[1] + b[1]) * Math.PI) / 360);
  return Math.hypot(dLat, dLng);
}

function tokenOverlap(a = "", b = "") {
  const norm = (s) =>
    String(s)
      .toLowerCase()
      .replace(/[^a-z0-9 ]+/g, " ")
      .split(" ")
      .filter((w) => w.length >= 2);
  const ta = norm(a);
  const tb = norm(b);
  if (!ta.length || !tb.length) return 0;
  const hits = ta.filter((w) => tb.some((v) => v === w || v.includes(w) || w.includes(v))).length;
  return (2 * hits) / (ta.length + tb.length);
}

export function formatMinutesIst(totalMinutes) {
  const mDay = ((Math.round(totalMinutes) % 1440) + 1440) % 1440;
  const h24 = Math.floor(mDay / 60);
  const min = mDay % 60;
  const ampm = h24 >= 12 ? "PM" : "AM";
  const h12 = h24 % 12 || 12;
  return `${h12}:${String(min).padStart(2, "0")} ${ampm}`;
}

/** Formats route-level departures from a BMTC stop row relative to `passMin` (IST). */
function evaluateStopRow(row, passMin, dist) {
  const [stopId, bmtcName, lon, lat, services] = row;
  let firstMin = Infinity;
  let lastMin = -Infinity;
  let totalTrips = 0;
  const upcoming = [];
  const firstMorning = [];
  const routesSummary = [];

  for (const [routeNo, headsign, minsList] of services) {
    if (!minsList?.length) continue;
    totalTrips += minsList.length;
    if (minsList[0] < firstMin) firstMin = minsList[0];
    if (minsList[minsList.length - 1] > lastMin) lastMin = minsList[minsList.length - 1];

    const nextTimes = minsList.filter((m) => m >= passMin - 2 && m <= passMin + 120);
    const nextAny = nextTimes[0] ?? minsList.find((m) => m >= passMin) ?? null;

    routesSummary.push({
      routeNo,
      headsign,
      trips: minsList.length,
      nextTimes: nextTimes.slice(0, 3),
      nextAny,
      firstMin: minsList[0],
      lastMin: minsList[minsList.length - 1],
      firstStr: formatMinutesIst(minsList[0]),
      lastStr: formatMinutesIst(minsList[minsList.length - 1]),
    });

    firstMorning.push({
      routeNo,
      headsign,
      minute: minsList[0],
      timeStr: formatMinutesIst(minsList[0]),
    });

    for (const m of nextTimes.slice(0, 2)) {
      upcoming.push({
        routeNo,
        headsign,
        minute: m,
        inMin: m - passMin,
        timeStr: formatMinutesIst(m),
      });
    }
  }

  upcoming.sort((a, b) => a.minute - b.minute);
  firstMorning.sort((a, b) => a.minute - b.minute);
  routesSummary.sort((a, b) => {
    if (a.nextAny !== null && b.nextAny === null) return -1;
    if (a.nextAny === null && b.nextAny !== null) return 1;
    if (a.nextAny !== null && b.nextAny !== null && a.nextAny !== b.nextAny) {
      return a.nextAny - b.nextAny;
    }
    return b.trips - a.trips;
  });

  const activeWindow =
    Number.isFinite(firstMin) && Number.isFinite(lastMin)
      ? `${formatMinutesIst(firstMin)} – ${formatMinutesIst(lastMin)}`
      : "";

  return {
    stopId,
    stopName: bmtcName,
    coords: [lon, lat],
    distanceMetres: Math.round(dist),
    totalRoutes: services.length,
    totalTrips,
    activeWindow,
    activeAtPass: upcoming.length > 0 || (passMin >= firstMin && passMin <= lastMin),
    upcoming: upcoming.slice(0, 8),
    firstMorning: firstMorning.slice(0, 5),
    routes: routesSummary.slice(0, 12),
    servicesRaw: services,
  };
}

/**
 * Queries tiled Bengaluru BMTC GTFS timetables for the nearest bus stop around `coords`,
 * computing active routes and upcoming departures relative to `passMillis` (IST).
 */
export async function lookupBusSchedule(coords, stopName = "", passMillis = Date.now(), signal) {
  const results = await findNearbyBusSchedules({
    coords,
    stopName,
    radiusM: 140,
    passMillis,
    limit: 1,
    signal,
  });
  return results[0] || null;
}

/**
 * Searches Bengaluru BMTC GTFS stops around `coords` (with optional stopName, destinationQuery,
 * or routeNo filters) and returns upcoming IST departure times and operating hours.
 */
export async function findNearbyBusSchedules({
  coords,
  stopName = "",
  destinationQuery = "",
  routeNo = "",
  radiusM = 1200,
  passMillis = Date.now(),
  limit = 5,
  signal,
} = {}) {
  if (!coords || coords.length < 2) return [];
  const manifest = await loadBusManifest();
  if (!manifest?.tileDeg || !manifest?.tiles?.length) return [];

  const d = manifest.tileDeg;
  const maxR = Math.min(4000, Math.max(120, Number(radiusM) || 1200));
  const padDeg = maxR / 111195;
  const available = new Set(manifest.tiles);
  const keys = [];
  const x0 = Math.floor((coords[0] - padDeg) / d);
  const x1 = Math.floor((coords[0] + padDeg) / d);
  const y0 = Math.floor((coords[1] - padDeg) / d);
  const y1 = Math.floor((coords[1] + padDeg) / d);
  for (let x = x0; x <= x1 && keys.length < 25; x++) {
    for (let y = y0; y <= y1 && keys.length < 25; y++) {
      const k = `${x}_${y}`;
      if (available.has(k)) keys.push(k);
    }
  }
  if (!keys.length) return [];

  const tiles = await Promise.all(keys.map((k) => loadBusTile(k, signal)));
  const dt = DateTime.fromMillis(
    Number.isFinite(passMillis) ? passMillis : Date.now(),
    { zone: "Asia/Kolkata" },
  );
  const passMin = dt.hour * 60 + dt.minute;
  const destQ = String(destinationQuery || "").trim().toLowerCase();
  const routeQ = String(routeNo || "").trim().toLowerCase();

  const seenStops = new Set();
  const matches = [];

  for (const rows of tiles) {
    for (const row of rows) {
      const stopId = row[0];
      if (seenStops.has(stopId)) continue;
      const dist = approxMetres(coords, [row[2], row[3]]);
      if (dist > maxR) continue;
      seenStops.add(stopId);

      const services = row[4] || [];
      if (destQ && !services.some((s) => String(s[1] || "").toLowerCase().includes(destQ))) {
        continue;
      }
      if (routeQ && !services.some((s) => String(s[0] || "").toLowerCase().includes(routeQ))) {
        continue;
      }

      const sim = stopName ? tokenOverlap(stopName, row[1]) : 0;
      const rankScore = sim * 350 - dist;
      const evaluated = evaluateStopRow(row, passMin, dist);
      delete evaluated.servicesRaw;
      matches.push({ ...evaluated, _rank: rankScore });
    }
  }

  matches.sort((a, b) => b._rank - a._rank);
  return matches.slice(0, limit).map(({ _rank, ...rest }) => rest);
}

function to24h(totalMinutes) {
  const mDay = Math.max(0, Math.min(1439, Math.round(totalMinutes)));
  const h = String(Math.floor(mDay / 60)).padStart(2, "0");
  const m = String(mDay % 60).padStart(2, "0");
  return `${h}:${m}`;
}

function summarizeStopRow(row, passMin, dist, progress) {
  const [stopId, bmtcName, lon, lat, services] = row;
  let firstMin = Infinity;
  let lastMin = -Infinity;
  const upcoming = [];
  const routeNos = [];

  for (const [routeNo, headsign, minsList] of services) {
    if (!minsList?.length) continue;
    if (minsList[0] < firstMin) firstMin = minsList[0];
    if (minsList[minsList.length - 1] > lastMin) lastMin = minsList[minsList.length - 1];
    if (routeNos.length < 6) routeNos.push(routeNo);

    const next = minsList.find((m) => m >= passMin - 2 && m <= passMin + 90);
    if (next !== undefined) {
      upcoming.push({
        routeNo,
        headsign,
        minute: next,
        inMin: next - passMin,
        timeStr: formatMinutesIst(next),
      });
    }
  }
  upcoming.sort((a, b) => a.minute - b.minute);
  const activeAtPass =
    upcoming.length > 0 || (Number.isFinite(firstMin) && passMin >= firstMin && passMin <= lastMin);
  const openingHoursOsm =
    Number.isFinite(firstMin) && Number.isFinite(lastMin) && lastMin > firstMin
      ? `Mo-Su ${to24h(firstMin)}-${to24h(lastMin)}`
      : null;

  return {
    stopId,
    stopName: bmtcName,
    coords: [lon, lat],
    metres: Math.round(dist),
    progress,
    totalRoutes: services.length,
    routeNos,
    activeAtPass,
    activeWindow:
      Number.isFinite(firstMin) && Number.isFinite(lastMin)
        ? `${formatMinutesIst(firstMin)} – ${formatMinutesIst(lastMin)}`
        : "",
    openingHoursOsm,
    upcoming: upcoming.slice(0, 4),
  };
}

/**
 * Finds all BMTC GTFS bus stops within `corridorMetres` of a route polyline
 * and evaluates active service & upcoming departures at `passMillis` (IST).
 */
export async function findBusStopsAlongRoute(
  coordinates,
  passMillis = Date.now(),
  corridorMetres = 220,
  signal,
) {
  if (!Array.isArray(coordinates) || coordinates.length < 2) {
    return { stops: [], activeCount: 0, totalRoutesServed: 0 };
  }
  const manifest = await loadBusManifest();
  if (!manifest?.tileDeg || !manifest?.tiles?.length) {
    return { stops: [], activeCount: 0, totalRoutesServed: 0 };
  }

  // Downsample route vertices to ~90m spacing for fast distance checks
  const samples = [{ pt: coordinates[0], progress: 0 }];
  let acc = 0;
  for (let i = 1; i < coordinates.length; i++) {
    acc += approxMetres(coordinates[i - 1], coordinates[i]);
    if (acc >= 90 || i === coordinates.length - 1) {
      samples.push({ pt: coordinates[i], progress: i / (coordinates.length - 1) });
      acc = 0;
    }
  }

  let minLng = Infinity,
    minLat = Infinity,
    maxLng = -Infinity,
    maxLat = -Infinity;
  for (const s of samples) {
    if (s.pt[0] < minLng) minLng = s.pt[0];
    if (s.pt[1] < minLat) minLat = s.pt[1];
    if (s.pt[0] > maxLng) maxLng = s.pt[0];
    if (s.pt[1] > maxLat) maxLat = s.pt[1];
  }

  const d = manifest.tileDeg;
  const padDeg = corridorMetres / 111195;
  const available = new Set(manifest.tiles);
  const keys = [];
  const x0 = Math.floor((minLng - padDeg) / d);
  const x1 = Math.floor((maxLng + padDeg) / d);
  const y0 = Math.floor((minLat - padDeg) / d);
  const y1 = Math.floor((maxLat + padDeg) / d);
  for (let x = x0; x <= x1 && keys.length < 36; x++) {
    for (let y = y0; y <= y1 && keys.length < 36; y++) {
      const k = `${x}_${y}`;
      if (available.has(k)) keys.push(k);
    }
  }
  if (!keys.length) return { stops: [], activeCount: 0, totalRoutesServed: 0 };

  const tiles = await Promise.all(keys.map((k) => loadBusTile(k, signal)));
  const dt = DateTime.fromMillis(
    Number.isFinite(passMillis) ? passMillis : Date.now(),
    { zone: "Asia/Kolkata" },
  );
  const passMin = dt.hour * 60 + dt.minute;

  const seenStops = new Set();
  const stops = [];
  const uniqueRoutes = new Set();

  for (const rows of tiles) {
    for (const row of rows) {
      const stopId = row[0];
      if (seenStops.has(stopId)) continue;
      const lon = row[2];
      const lat = row[3];
      if (
        lon < minLng - padDeg ||
        lon > maxLng + padDeg ||
        lat < minLat - padDeg ||
        lat > maxLat + padDeg
      ) {
        continue;
      }
      let bestDist = Infinity;
      let bestProg = 0;
      for (const s of samples) {
        const dist = approxMetres([lon, lat], s.pt);
        if (dist < bestDist) {
          bestDist = dist;
          bestProg = s.progress;
        }
      }
      if (bestDist <= corridorMetres) {
        seenStops.add(stopId);
        const summary = summarizeStopRow(row, passMin, bestDist, bestProg);
        stops.push(summary);
        summary.routeNos.forEach((r) => uniqueRoutes.add(r));
      }
    }
  }

  stops.sort((a, b) => a.progress - b.progress || a.metres - b.metres);
  const activeCount = stops.filter((s) => s.activeAtPass).length;
  return {
    stops,
    activeCount,
    totalRoutesServed: uniqueRoutes.size,
  };
}

async function loadStopsInBbox(minLng, minLat, maxLng, maxLat, maxTiles = 28, signal) {
  const manifest = await loadBusManifest();
  if (!manifest?.tileDeg || !manifest?.tiles?.length) return [];
  const d = manifest.tileDeg;
  const available = new Set(manifest.tiles);
  const keys = [];
  const x0 = Math.floor(minLng / d);
  const x1 = Math.floor(maxLng / d);
  const y0 = Math.floor(minLat / d);
  const y1 = Math.floor(maxLat / d);
  for (let x = x0; x <= x1 && keys.length < maxTiles; x++) {
    for (let y = y0; y <= y1 && keys.length < maxTiles; y++) {
      const k = `${x}_${y}`;
      if (available.has(k)) keys.push(k);
    }
  }
  if (!keys.length) return [];
  const tiles = await Promise.all(keys.map((k) => loadBusTile(k, signal)));
  const seen = new Set();
  const rows = [];
  for (const list of tiles) {
    for (const row of list) {
      if (seen.has(row[0])) continue;
      seen.add(row[0]);
      rows.push(row);
    }
  }
  return rows;
}

function pickMonotonicTrip(minsA, minsB, passMin, busDistM, allowNextDay = true) {
  if (!minsA?.length || !minsB?.length || busDistM < 200) return null;
  const minRide = Math.max(1, Math.round((busDistM / 1000 / 48) * 60));
  const maxRide = Math.max(12, Math.round((busDistM / 1000 / 5) * 60) + 12);

  // Prefer active window departures (>= passMin - 2), then any later trip today
  let idxA = minsA.findIndex((m) => m >= passMin - 2);
  let activeNow = true;
  if (idxA === -1 && allowNextDay) {
    idxA = 0;
    activeNow = false;
  }
  if (idxA === -1) return null;

  for (let i = idxA; i < Math.min(minsA.length, idxA + 4); i++) {
    const mA = minsA[i];
    const mB = minsB.find((m) => m >= mA + minRide && m <= mA + maxRide);
    if (mB !== undefined) {
      const waitMin = activeNow ? Math.max(0, mA - passMin) : 10;
      const rideMin = Math.max(2, mB - mA);
      return { depMin: mA, arrMin: mB, waitMin, rideMin, activeNow };
    }
  }
  return null;
}

/**
 * Evaluates BMTC bus hub frequency around `coords` at `passMillis` (IST),
 * returning active routes, daily scheduled trips, and departures within the next 60 min.
 */
export async function getHubFrequencyMetrics(
  coords,
  passMillis = Date.now(),
  radiusM = 350,
  signal,
) {
  if (!coords || coords.length < 2) {
    return { routeCount: 0, totalDailyTrips: 0, departuresNext60m: 0 };
  }
  const padDeg = radiusM / 111195;
  const rows = await loadStopsInBbox(
    coords[0] - padDeg,
    coords[1] - padDeg,
    coords[0] + padDeg,
    coords[1] + padDeg,
    9,
    signal,
  );
  const dt = DateTime.fromMillis(
    Number.isFinite(passMillis) ? passMillis : Date.now(),
    { zone: "Asia/Kolkata" },
  );
  const passMin = dt.hour * 60 + dt.minute;
  const routeSet = new Set();
  let totalDailyTrips = 0;
  let departuresNext60m = 0;

  for (const r of rows) {
    if (approxMetres(coords, [r[2], r[3]]) > radiusM) continue;
    for (const [rn, , mins] of r[4] || []) {
      if (!mins?.length) continue;
      routeSet.add(rn);
      totalDailyTrips += mins.length;
      for (const m of mins) {
        if (m >= passMin - 2 && m <= passMin + 60) departuresNext60m += 1;
      }
    }
  }
  return { routeCount: routeSet.size, totalDailyTrips, departuresNext60m };
}

/**
 * Plans direct and 1-transfer BMTC bus journeys between `from` and `to` using the
 * local Bengaluru BMTC GTFS stop/timetable dataset (`public/data/blr/bus`).
 */
export async function planBmtcBusRoutes({
  from,
  to,
  passMillis = Date.now(),
  maxWalkM = 950,
  limit = 3,
  signal,
} = {}) {
  if (!from || from.length < 2 || !to || to.length < 2) return [];
  const dt = DateTime.fromMillis(
    Number.isFinite(passMillis) ? passMillis : Date.now(),
    { zone: "Asia/Kolkata" },
  );
  const passMin = dt.hour * 60 + dt.minute;
  const padDeg = maxWalkM / 111195;

  const [origRows, destRows] = await Promise.all([
    loadStopsInBbox(from[0] - padDeg, from[1] - padDeg, from[0] + padDeg, from[1] + padDeg, 16, signal),
    loadStopsInBbox(to[0] - padDeg, to[1] - padDeg, to[0] + padDeg, to[1] + padDeg, 16, signal),
  ]);

  const allOrigStops = origRows
    .map((r) => ({
      stopId: r[0],
      name: r[1],
      coords: [r[2], r[3]],
      services: r[4] || [],
      walkM: Math.round(approxMetres(from, [r[2], r[3]])),
    }))
    .filter((s) => s.walkM <= maxWalkM)
    .sort((a, b) => a.walkM - b.walkM);

  const nearbyOrig = allOrigStops.filter((s) => s.walkM <= 580);
  const origStops = (nearbyOrig.length >= 2 ? nearbyOrig : allOrigStops).slice(0, 22);

  const allDestStops = destRows
    .map((r) => ({
      stopId: r[0],
      name: r[1],
      coords: [r[2], r[3]],
      services: r[4] || [],
      walkM: Math.round(approxMetres(to, [r[2], r[3]])),
    }))
    .filter((s) => s.walkM <= maxWalkM)
    .sort((a, b) => a.walkM - b.walkM);

  const nearbyDest = allDestStops.filter((s) => s.walkM <= 620);
  const destStops = (nearbyDest.length >= 2 ? nearbyDest : allDestStops).slice(0, 22);

  const walkPenaltyScore = (wOrig, wDest) =>
    wOrig / 45 +
    wDest / 55 +
    (wOrig > 420 ? (wOrig - 420) / 16 : 0) +
    (wDest > 500 ? (wDest - 500) / 24 : 0);

  if (!origStops.length || !destStops.length) return [];

  const destServiceMap = new Map();
  for (const ds of destStops) {
    for (const [routeNo, headsign, minsB] of ds.services) {
      const key = `${routeNo}|${headsign}`;
      if (!destServiceMap.has(key)) destServiceMap.set(key, []);
      destServiceMap.get(key).push({ stop: ds, minsB });
    }
  }

  const candidates = [];
  const bestByRouteNo = new Map();

  for (const os of origStops) {
    for (const [routeNo, headsign, minsA] of os.services) {
      const key = `${routeNo}|${headsign}`;
      const hits = destServiceMap.get(key);
      if (!hits) continue;
      for (const { stop: ds, minsB } of hits) {
        if (os.stopId === ds.stopId) continue;
        const busDistM = approxMetres(os.coords, ds.coords);
        const trip = pickMonotonicTrip(minsA, minsB, passMin, busDistM, true);
        if (!trip) continue;

        const walkMin = Math.round((os.walkM + ds.walkM) / (1.35 * 60));
        const freqIn60m = minsA.filter((m) => m >= passMin - 2 && m <= passMin + 60).length;
        const dailyTrips = minsA.length;
        const baseScore =
          walkPenaltyScore(os.walkM, ds.walkM) +
          Math.min(20, trip.waitMin) * 0.45 +
          trip.rideMin * 0.65 -
          Math.min(10, freqIn60m * 2.5) +
          (trip.activeNow ? 0 : 120);
        const prev = bestByRouteNo.get(routeNo);
        if (!prev || baseScore < prev._score) {
          bestByRouteNo.set(routeNo, {
            id: `bmtc-direct-${routeNo}-${os.stopId}-${ds.stopId}`,
            kind: "direct",
            source: "BMTC GTFS",
            routeNos: [routeNo],
            headsign,
            boardStop: { stopId: os.stopId, name: os.name, coords: os.coords, walkM: os.walkM },
            transferStop: null,
            alightStop: { stopId: ds.stopId, name: ds.name, coords: ds.coords, walkM: ds.walkM },
            departureMin: trip.depMin,
            departureIst: formatMinutesIst(trip.depMin),
            arrivalIst: formatMinutesIst(trip.arrMin),
            waitMin: trip.waitMin,
            rideMin: trip.rideMin,
            walkToBoardM: os.walkM,
            walkFromAlightM: ds.walkM,
            totalWalkM: os.walkM + ds.walkM,
            estTotalMin: Math.max(4, walkMin + trip.waitMin + trip.rideMin),
            activeNow: trip.activeNow,
            freqIn60m,
            dailyTrips,
            _score: baseScore,
          });
        }
      }
    }
  }

  // Group parallel BMTC routes serving the same stop corridor and pick the soonest departure across ALL of them
  const allDirect = [...bestByRouteNo.values()];
  const corridorGroups = [];
  const usedInCorridor = new Set();

  allDirect.sort(
    (a, b) =>
      (a.activeNow === b.activeNow ? a.waitMin - b.waitMin : a.activeNow ? -1 : 1) ||
      a._score - b._score,
  );

  for (const seed of allDirect) {
    if (usedInCorridor.has(seed.id)) continue;
    const siblings = allDirect.filter(
      (other) =>
        approxMetres(other.boardStop.coords, seed.boardStop.coords) <= 220 &&
        approxMetres(other.alightStop.coords, seed.alightStop.coords) <= 260,
    );
    siblings.forEach((s) => usedInCorridor.add(s.id));

    const activeSibs = siblings
      .filter((s) => s.activeNow)
      .sort(
        (a, b) =>
          a.waitMin - b.waitMin ||
          a.walkToBoardM - b.walkToBoardM ||
          a.rideMin - b.rideMin,
      );
    const earliest =
      activeSibs[0] ||
      [...siblings].sort((a, b) => a.departureMin - b.departureMin)[0];

    const orderedRoutes = [
      ...new Set([
        ...activeSibs.flatMap((s) => s.routeNos),
        ...siblings.flatMap((s) => s.routeNos),
      ]),
    ];
    const corridorFreq60m = siblings.reduce((acc, s) => acc + (s.freqIn60m || 0), 0);
    const corridorDailyTrips = siblings.reduce((acc, s) => acc + (s.dailyTrips || 0), 0);
    const walkMin = Math.round(
      (earliest.walkToBoardM + earliest.walkFromAlightM) / (1.35 * 60),
    );

    corridorGroups.push({
      ...earliest,
      routeNos: orderedRoutes.slice(0, 4),
      altRouteNos: orderedRoutes,
      corridorFreq60m,
      corridorDailyTrips,
      estTotalMin: earliest.activeNow
        ? Math.max(4, walkMin + earliest.waitMin + earliest.rideMin)
        : Math.max(4, walkMin + 8 + earliest.rideMin),
      _score:
        earliest._score -
        Math.min(18, corridorFreq60m * 2.8) -
        Math.min(6, corridorDailyTrips / 80),
    });
  }
  for (const grp of corridorGroups) candidates.push(grp);
  candidates.sort((a, b) => a._score - b._score);

  // 1-transfer hub fallback if fewer than 2 direct BMTC options were found
  if (candidates.length < 2) {
    const corrMinLng = Math.min(from[0], to[0]) - 0.015;
    const corrMaxLng = Math.max(from[0], to[0]) + 0.015;
    const corrMinLat = Math.min(from[1], to[1]) - 0.015;
    const corrMaxLat = Math.max(from[1], to[1]) + 0.015;
    const midRows = await loadStopsInBbox(corrMinLng, corrMinLat, corrMaxLng, corrMaxLat, 48, signal);

    const routeToStops = new Map();
    for (const r of midRows) {
      const stopObj = { stopId: r[0], name: r[1], coords: [r[2], r[3]], services: r[4] || [] };
      for (const [rn, hs, mins] of stopObj.services) {
        const k = `${rn}|${hs}`;
        if (!routeToStops.has(k)) routeToStops.set(k, []);
        routeToStops.get(k).push({ stop: stopObj, mins });
      }
    }

    const bestTransfers = new Map();
    for (const os of origStops.slice(0, 6)) {
      for (const [r1, h1, minsA] of os.services.slice(0, 12)) {
        const leg1Stops = routeToStops.get(`${r1}|${h1}`) || [];
        for (const { stop: hub, mins: minsHub1 } of leg1Stops) {
          if (hub.stopId === os.stopId) continue;
          const leg1Dist = approxMetres(os.coords, hub.coords);
          if (leg1Dist < 600) continue;
          const trip1 = pickMonotonicTrip(minsA, minsHub1, passMin, leg1Dist, true);
          if (!trip1) continue;

          for (const [r2, h2, minsHub2] of hub.services) {
            if (r2 === r1) continue;
            const hits2 = destServiceMap.get(`${r2}|${h2}`);
            if (!hits2) continue;
            for (const { stop: ds, minsB } of hits2.slice(0, 3)) {
              if (ds.stopId === hub.stopId) continue;
              const leg2Dist = approxMetres(hub.coords, ds.coords);
              if (leg2Dist < 500) continue;
              const trip2 = pickMonotonicTrip(minsHub2, minsB, trip1.arrMin + 3, leg2Dist, false);
              if (!trip2 || trip2.waitMin > 35) continue;

              const walkMin = Math.round((os.walkM + ds.walkM) / (1.35 * 60));
              const totalMin = Math.max(
                8,
                walkMin + trip1.waitMin + trip1.rideMin + trip2.waitMin + trip2.rideMin,
              );
              const score =
                walkPenaltyScore(os.walkM, ds.walkM) +
                (trip1.waitMin + trip2.waitMin) * 0.45 +
                (trip1.rideMin + trip2.rideMin) * 0.65 +
                (trip1.activeNow ? 10 : 130);
              const sigKey = `${r1}>${r2}`;
              const prev = bestTransfers.get(sigKey);
              if (!prev || score < prev._score) {
                bestTransfers.set(sigKey, {
                  id: `bmtc-xfer-${r1}-${r2}-${hub.stopId}`,
                  kind: "1-transfer",
                  source: "BMTC GTFS",
                  routeNos: [r1, r2],
                  headsign: `${r1} → ${hub.name} → ${r2} (${h2})`,
                  boardStop: { stopId: os.stopId, name: os.name, coords: os.coords, walkM: os.walkM },
                  transferStop: {
                    stopId: hub.stopId,
                    name: hub.name,
                    coords: hub.coords,
                    routeNo2: r2,
                    departureIst: formatMinutesIst(trip2.depMin),
                  },
                  alightStop: { stopId: ds.stopId, name: ds.name, coords: ds.coords, walkM: ds.walkM },
                  departureMin: trip1.depMin,
                  departureIst: formatMinutesIst(trip1.depMin),
                  arrivalIst: formatMinutesIst(trip2.arrMin),
                  waitMin: trip1.waitMin,
                  rideMin: trip1.rideMin + trip2.waitMin + trip2.rideMin,
                  walkToBoardM: os.walkM,
                  walkFromAlightM: ds.walkM,
                  totalWalkM: os.walkM + ds.walkM,
                  estTotalMin: totalMin,
                  activeNow: trip1.activeNow,
                  _score: score,
                });
              }
            }
          }
        }
      }
    }
    const xfers = [...bestTransfers.values()].sort((a, b) => a._score - b._score);
    for (const x of xfers) {
      if (candidates.length >= limit + 2) break;
      candidates.push(x);
    }
  }

  return candidates.slice(0, limit).map(({ _score, ...rest }) => rest);
}
