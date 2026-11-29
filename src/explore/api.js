import { fetchAllPlacesAlongRoute, normalisePlaces } from "./discovery.js";
import { sharedReads, fetchJson, measure } from "./requests.js";
import { validCoordinate } from "./geometry.js";
import {
  fetchCatalogInBbox,
  invokePlacesProxy,
  mergeCatalogPlaces,
} from "./supabaseCatalog.js";
import { fetchLocalOvertureInBbox } from "./overtureTiles.js";
const read = sharedReads();
import along from "@turf/along";
import length from "@turf/length";
import nearest from "@turf/nearest-point-on-line";
import { rules } from "./config";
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
export async function search(text, signal, forward = false, bias) {
  const res = await request(
    "v1/geocode/" + (forward ? "search" : "autocomplete"),
    {
      text: text.trim(),
      filter: "countrycode:in",
      limit: suggestionLimit,
      lang: "en",
      ...(bias ? { bias: "proximity:" + bias.join(",") } : {}),
    },
    signal,
  );
  return res.features
    .filter(
      (f) =>
        validCoordinate(f?.geometry?.coordinates) && f.properties?.formatted,
    )
    .map((f) => ({
      label: f.properties.formatted,
      feature: f,
      coords: f.geometry.coordinates,
    }));
}
const near = (a, b) =>
  Array.from(
    { length: 31 },
    (_, i) =>
      nearest(b.line, along(a.line, (a.km * i) / 30)).properties.dist < 0.04,
  ).filter(Boolean).length >= 28;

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
  return {
    id,
    mode,
    line,
    sourceGeometry: f.geometry,
    km: length(line),
    ...f.properties,
    steps: (f.properties.legs || []).flatMap((l) => l.steps || []),
  };
}

export async function candidates(from, to, mode, signal) {
  const out = [];
  let failed = 0;

  // 1. Fetch primary routing types in parallel for all travel modes
  const primaryTypes = ["balanced", "short", "less_maneuvers"];
  const primaryResults = await Promise.allSettled(
    primaryTypes.map((method) =>
      fetchCandidateRoute([from, to], method, mode, method, signal),
    ),
  );

  for (const res of primaryResults) {
    if (res.status === "fulfilled") {
      const r = res.value;
      if (r.km > 0 && !out.some((o) => near(o, r) && near(r, o))) out.push(r);
    } else {
      signal.throwIfAborted();
      failed++;
    }
  }

  if (!out.length) {
    throw Error("No route found for these places and travel mode.");
  }

  // 2. If fewer than 4 distinct routes exist and trip >= 0.5 km, probe:
  //    a) Start-exit alternatives (~22% along chord, ±280m) to show different ways to leave origin
  //    b) Mid-corridor alternatives (~50% along chord, ±420m) to catch parallel main streets
  const baseKm = out[0].km;
  const minDist = Math.min(...out.map((r) => r.distance));
  if (out.length < 4 && baseKm >= 0.5) {
    const dx = to[0] - from[0];
    const dy = to[1] - from[1];
    const chord = Math.hypot(dx, dy);
    if (chord > 0.002) {
      const nx = -dy / chord;
      const ny = dx / chord;
      const startOff = Math.min(0.0036, Math.max(0.0022, baseKm * 0.0008));
      const midOff = Math.min(0.006, Math.max(0.003, baseKm * 0.0012));

      const probePts = [
        [
          "start_east_exit",
          [
            from[0] + dx * 0.22 + nx * startOff,
            from[1] + dy * 0.22 + ny * startOff,
          ],
        ],
        [
          "start_west_exit",
          [
            from[0] + dx * 0.22 - nx * startOff,
            from[1] + dy * 0.22 - ny * startOff,
          ],
        ],
        [
          "northern_corridor",
          [
            from[0] + dx * 0.5 + nx * midOff,
            from[1] + dy * 0.5 + ny * midOff,
          ],
        ],
        [
          "southern_corridor",
          [
            from[0] + dx * 0.5 - nx * midOff,
            from[1] + dy * 0.5 - ny * midOff,
          ],
        ],
      ];

      const altResults = await Promise.allSettled(
        probePts.map(([id, via]) =>
          fetchCandidateRoute([from, via, to], id, mode, "balanced", signal),
        ),
      );
      for (const res of altResults) {
        if (res.status !== "fulfilled") continue;
        const r = res.value;
        // Skip unnecessary large detours (>1.45x shortest route)
        if (r.distance > minDist * 1.45) continue;
        if (r.km > 0 && !out.some((o) => near(o, r) && near(r, o))) {
          out.push(r);
        }
        if (out.length >= 4) break;
      }
    }
  }

  return { routes: out, failed };
}

export async function customCandidate(from, viaPoints, to, mode, signal) {
  return fetchCandidateRoute(
    [from, ...viaPoints, to],
    "custom_path",
    mode,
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
  for (const item of missing.slice(0, rules.enrichmentLimit)) {
    try {
      item.p = { ...item.p, ...(await detail(item.p.place_id, signal)) };
      item.detailsChecked = true;
    } catch {
      signal.throwIfAborted();
      item.detailFailed = true;
    }
  }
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

export async function viewportPlaces(bounds, signal) {
  // Check local Bengaluru Overture tiles & Supabase PostGIS catalog first (0 API cost!)
  const [catalogRows, localOverture] = await Promise.all([
    fetchCatalogInBbox(bounds, signal).catch(() => []),
    fetchLocalOvertureInBbox(bounds, signal).catch(() => []),
  ]);
  const combinedLocal = mergeCatalogPlaces(catalogRows, localOverture);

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
