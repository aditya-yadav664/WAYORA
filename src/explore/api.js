import { fetchAllPlacesAlongRoute, normalisePlaces } from "./discovery.js";
import { sharedReads, fetchJson, measure } from "./requests.js";
import { validCoordinate } from "./geometry.js";
const read = sharedReads();
import along from "@turf/along";
import length from "@turf/length";
import nearest from "@turf/nearest-point-on-line";
import { rules } from "./config";
export const apiKey = import.meta.env.VITE_GEOAPIFY_API_KEY;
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
    const data = await fetchJson(url, shared, body);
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
  ).filter(Boolean).length >= 29;
export async function candidates(from, to, mode, signal) {
  const out = [];
  let failed = 0;
  for (const method of mode === "drive"
    ? ["balanced", "short", "less_maneuvers"]
    : ["balanced", "short"]) {
    try {
      const d = await request(
        "v1/routing",
        {
          waypoints: [from, to].map(([x, y]) => y + "," + x).join("|"),
          mode,
          type: method,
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
      const r = {
        id: method,
        mode,
        line,
        sourceGeometry: f.geometry,
        km: length(line),
        ...f.properties,
        steps: (f.properties.legs || []).flatMap((l) => l.steps || []),
      };
      if (r.km > 0 && !out.some((o) => near(o, r) && near(r, o))) out.push(r);
    } catch (e) {
      signal.throwIfAborted();
      failed++;
      if (
        !out.length &&
        method === (mode === "drive" ? "less_maneuvers" : "short")
      )
        throw e;
    }
  }
  if (!out.length)
    throw Error("No route found for these places and travel mode.");
  return { routes: out, failed };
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
export async function corridor(route, signal, width = 300, maxPages = 3) {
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
