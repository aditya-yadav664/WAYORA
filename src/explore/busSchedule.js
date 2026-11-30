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

/**
 * Queries tiled Bengaluru BMTC GTFS timetables for the nearest bus stop around `coords`,
 * computing active routes and upcoming departures relative to `passMillis` (IST).
 */
export async function lookupBusSchedule(coords, stopName = "", passMillis = Date.now(), signal) {
  if (!coords || coords.length < 2) return null;
  const manifest = await loadBusManifest();
  if (!manifest?.tileDeg || !manifest?.tiles?.length) return null;

  const d = manifest.tileDeg;
  const padDeg = 140 / 111195;
  const available = new Set(manifest.tiles);
  const keys = new Set();
  for (const dlng of [-padDeg, 0, padDeg]) {
    for (const dlat of [-padDeg, 0, padDeg]) {
      const k = `${Math.floor((coords[0] + dlng) / d)}_${Math.floor((coords[1] + dlat) / d)}`;
      if (available.has(k)) keys.add(k);
    }
  }
  if (!keys.size) return null;

  const tiles = await Promise.all([...keys].map((k) => loadBusTile(k, signal)));
  let bestStop = null;
  let bestScore = -Infinity;

  for (const rows of tiles) {
    for (const row of rows) {
      const dist = approxMetres(coords, [row[2], row[3]]);
      if (dist > 140) continue;
      const sim = stopName ? tokenOverlap(stopName, row[1]) : 0;
      const score = sim * 80 - dist;
      if (score > bestScore) {
        bestScore = score;
        bestStop = { row, dist };
      }
    }
  }
  if (!bestStop) return null;

  const [stopId, bmtcName, lon, lat, services] = bestStop.row;
  const dt = DateTime.fromMillis(
    Number.isFinite(passMillis) ? passMillis : Date.now(),
    { zone: "Asia/Kolkata" },
  );
  const passMin = dt.hour * 60 + dt.minute;

  let firstMin = Infinity;
  let lastMin = -Infinity;
  let totalTrips = 0;
  const upcoming = [];
  const routesSummary = [];

  for (const [routeNo, headsign, minsList] of services) {
    if (!minsList?.length) continue;
    totalTrips += minsList.length;
    if (minsList[0] < firstMin) firstMin = minsList[0];
    if (minsList[minsList.length - 1] > lastMin) lastMin = minsList[minsList.length - 1];

    // Upcoming buses starting from 3 min prior through +90 min window
    const nextTimes = minsList.filter((m) => m >= passMin - 2 && m <= passMin + 90);
    const nextAny = nextTimes[0] ?? minsList.find((m) => m >= passMin) ?? null;

    routesSummary.push({
      routeNo,
      headsign,
      trips: minsList.length,
      nextTimes: nextTimes.slice(0, 3),
      nextAny,
      firstMin: minsList[0],
      lastMin: minsList[minsList.length - 1],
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
    distanceMetres: Math.round(bestStop.dist),
    totalRoutes: services.length,
    totalTrips,
    activeWindow,
    activeAtPass: upcoming.length > 0 || (passMin >= firstMin && passMin <= lastMin),
    upcoming: upcoming.slice(0, 6),
    routes: routesSummary.slice(0, 10),
  };
}
