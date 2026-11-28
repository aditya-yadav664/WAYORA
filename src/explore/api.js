import along from "@turf/along";
import length from "@turf/length";
import nearest from "@turf/nearest-point-on-line";
import { groups, rules } from "./config";
export const apiKey = import.meta.env.VITE_GEOAPIFY_API_KEY;
const suggestionLimit = 6;
const cache = new Map();
export async function request(path, params, signal) {
  signal?.throwIfAborted();
  if (!apiKey) throw Error("Geoapify is not configured.");
  const url =
    "https://api.geoapify.com/" +
    path +
    "?" +
    new URLSearchParams({ ...params, apiKey });
  const hit = cache.get(url);
  if (hit && Date.now() - hit.time < 600000) return hit.data;
  const res = await fetch(url, {
    signal: signal
      ? AbortSignal.any([signal, AbortSignal.timeout(18000)])
      : AbortSignal.timeout(18000),
  });
  if (!res.ok)
    throw Error("Geoapify request failed (" + res.status + "). Try again.");
  const data = await res.json();
  if (cache.size >= 256) cache.delete(cache.keys().next().value);
  cache.set(url, { data, time: Date.now() });
  return data;
}
export async function search(text, signal, forward = false, bias) {
  const res = await request(
    "v1/geocode/" + (forward ? "search" : "autocomplete"),
    {
      text,
      filter: "countrycode:in",
      limit: suggestionLimit,
      lang: "en",
      ...(bias ? { bias: "proximity:" + bias.join(",") } : {}),
    },
    signal,
  );
  return res.features.map((f) => ({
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
      const r = {
        id: method,
        mode,
        line,
        km: length(line),
        ...f.properties,
        steps: f.properties.legs.flatMap((l) => l.steps || []),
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
export async function corridor(route, signal) {
  const chunks = Math.ceil(route.km / rules.chunkKm),
    places = new Map(),
    issues = [];
  if (chunks > rules.maxChunks)
    return {
      places: [],
      issues: ["Route exceeds the urban corridor analysis limit."],
      failed: true,
    };
  let failures = 0;
  const unavailable = new Set();
  const coords = route.line.coordinates;
  let start = 0;
  for (let i = 1; i <= chunks; i++) {
    const end =
      i === chunks
        ? coords.length - 1
        : nearest(route.line, along(route.line, (route.km * i) / chunks))
            .properties.index;
    const points = coords.slice(start, Math.max(start, end) + 1);
    start = Math.max(start, end);
    const ys = points.map((p) => p[1]),
      xs = points.map((p) => p[0]),
      dy = rules.corridor / 110000,
      dx = dy / Math.cos((Math.max(...ys) * Math.PI) / 180);
    const box = [
      Math.min(...xs) - dx,
      Math.min(...ys) - dy,
      Math.max(...xs) + dx,
      Math.max(...ys) + dy,
    ];
    for (const [groupKey, settings] of Object.entries(groups)) {
      try {
        const r = await request(
          "v2/places",
          {
            categories: settings.categories.join(","),
            filter: "rect:" + box.join(","),
            limit: rules.pageSize,
          },
          signal,
        );
        if (r.features.length === rules.pageSize)
          issues.push("Place result limit reached in part of the corridor.");
        for (const f of r.features) {
          const p = f.properties,
            id = p.place_id;
          if (places.has(id) || !id) continue;
          const snap = nearest(route.line, f.geometry.coordinates);
          if (snap.properties.dist * 1000 > rules.corridor) continue;
          const group = [
            "hospital",
            "clinic",
            "support",
            "fuel",
            "transport",
            "activity",
          ].find((k) =>
            groups[k].categories.some((c) => p.categories.includes(c)),
          );
          if (!group) continue;
          places.set(id, {
            id,
            group,
            coords: f.geometry.coordinates,
            p,
            metres: snap.properties.dist * 1000,
            progress: snap.properties.location / route.km,
          });
        }
      } catch {
        signal.throwIfAborted();
        failures++;
        unavailable.add(groupKey);
        issues.push(settings.label + " query incomplete.");
      }
    }
  }
  const missing = [...places.values()]
    .filter((f) => !hours(f.p))
    .sort((a, b) => a.metres - b.metres);
  for (const f of missing.slice(0, rules.enrichmentLimit)) {
    try {
      const extra = await detail(f.id, signal);
      f.p = { ...f.p, ...extra };
      f.detailsChecked = true;
    } catch {
      signal.throwIfAborted();
      f.detailFailed = true;
      issues.push("Some place details could not be retrieved.");
    }
  }
  return {
    places: [...places.values()],
    issues: [...new Set(issues)],
    unavailable: [...unavailable],
    failed: failures === chunks * Object.keys(groups).length,
  };
}
