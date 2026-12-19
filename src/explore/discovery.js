import lineIntersect from "@turf/line-intersect";
import inside from "@turf/boolean-point-in-polygon";
import nearest from "@turf/nearest-point-on-line";
import lineSliceAlong from "@turf/line-slice-along";
import length from "@turf/length";
import { representativePoint, validCoordinate } from "./geometry.js";
import { groups } from "./config.js";

// ─── Increased page-size: Geoapify v2/places max is 500 per request ───────────
export const pageSize = 500;

export const placeGroups = [
  [
    "large",
    "Large shops",
    "#77e0d1",
    "▦",
    [
      "supermarket",
      "shopping_mall",
      "department_store",
      "discount_store",
      "marketplace",
    ].map((x) => "commercial." + x),
    "activity",
  ],
  [
    "retail",
    "Everyday shops",
    "#c5f36a",
    "▤",
    ["commercial", "service.beauty", "service.financial", "service.cleaning"],
    "activity",
  ],
  ["food", "Food and cafes", "#ffcb91", "♨", ["catering"], "activity"],
  [
    "clinic",
    groups.clinic.label,
    "#8ddcfe",
    "✚",
    [...groups.clinic.categories, "commercial.health_and_beauty.pharmacy"],
    "clinic",
  ],
  [
    "hospital",
    "Hospitals",
    "#dba3fd",
    "✚",
    groups.hospital.categories,
    "hospital",
  ],
  [
    "support",
    "Public support",
    "#f4a1a2",
    "◆",
    groups.support.categories,
    "support",
  ],
  [
    "transport",
    "Transport",
    "#eee598",
    "▰",
    groups.transport.categories,
    "transport",
  ],
  [
    "fuel",
    "Roadside services",
    "#f4b285",
    "⛽",
    ["service.vehicle.fuel", "parking"],
    "fuel",
  ],
  [
    "landmark",
    "Temples & landmarks",
    "#a5b4fc",
    "✦",
    ["religion", "leisure.park", "education", "entertainment"],
    "landmark",
  ],
];

export function routeSections(line, maxPositions = 1800) {
  const lines =
    line.type === "MultiLineString" ? line.coordinates : [line.coordinates];
  return lines.flatMap((coords) => {
    if (coords.length < 2 || !coords.every(validCoordinate))
      throw Error("Invalid route coordinates.");
    const sections = [];
    for (let i = 0; i < coords.length - 1; i += maxPositions - 2)
      sections.push({
        type: "LineString",
        coordinates: coords.slice(i, i + maxPositions),
      });
    return sections;
  });
}

/**
 * Slice the route into ~chunkKm-length segments so that each Geoapify
 * polyline-buffer request covers a manageable corridor area.  Smaller
 * chunks mean the polygon is tighter -> fewer irrelevant results -> the
 * API page budget goes further -> far more real POIs are captured.
 */
function chunkRoute(geometry, chunkKm = 1.0, maxChunks = 12) {
  const line =
    geometry.type === "MultiLineString"
      ? { type: "LineString", coordinates: geometry.coordinates.flat() }
      : geometry;
  const totalKm = length(line);
  if (totalKm <= 0) return [line];
  const count = Math.min(maxChunks, Math.max(1, Math.ceil(totalKm / chunkKm)));
  const chunks = [];
  for (let i = 0; i < count; i++) {
    const start = (i / count) * totalKm;
    const end = ((i + 1) / count) * totalKm;
    try {
      const sliced = lineSliceAlong(line, start, Math.min(end, totalKm));
      if (sliced?.geometry?.coordinates?.length >= 2)
        chunks.push(sliced.geometry);
    } catch {
      // skip degenerate slice
    }
  }
  return chunks.length ? chunks : [line];
}

/**
 * fetchAllPlacesAlongRoute -- the core POI fetcher.
 *
 * Key improvements over the original:
 *  1. Routes are split into 1 km chunks (was using full polyline sections).
 *     This tightens the buffer polygon -> more results per API call.
 *  2. pageSize raised to 500 (Geoapify maximum).
 *  3. maxPages raised to 6 by default (caller can still override).
 *  4. Duplicate elimination by OSM id across chunks (was per-category only).
 *  5. Parallel chunk fetching per category with concurrency limit of 3
 *     so we don't get rate-limited.
 */
export async function fetchAllPlacesAlongRoute(
  line,
  width,
  load,
  signal,
  maxPages = 6,
) {
  const flatLine =
    line.type === "MultiLineString"
      ? { type: "LineString", coordinates: line.coordinates.flat() }
      : line;
  const totalKm = length(flatLine);
  // Keep very long routes (15-45 km) responsive without blowing up API & CPU budgets
  const chunkKm =
    totalKm > 22
      ? 4.0
      : totalKm > 12
        ? 2.2
        : Math.max(0.5, Math.min(1.2, width / 150));
  const effectiveMaxPages =
    totalKm > 22 ? Math.min(maxPages, 2) : totalKm > 12 ? Math.min(maxPages, 3) : maxPages;
  const chunks = chunkRoute(line, chunkKm, 12);
  const records = [];
  const coverage = new Array(placeGroups.length);
  const seen = new Set(); // global dedup across all chunks & categories

  // Run 2 placeGroups concurrently (with chunk concurrency 2 each -> <=4 Geoapify calls at once)
  for (let gi = 0; gi < placeGroups.length; gi += 2) {
    const groupPair = placeGroups.slice(gi, gi + 2);
    await Promise.all(
      groupPair.map(async ([key, label, , , categories, group], offset) => {
        let state = "complete";
        const concurrency = 2;
        for (let ci = 0; ci < chunks.length; ci += concurrency) {
          const batch = chunks.slice(ci, ci + concurrency);
          const batchResults = await Promise.allSettled(
            batch.map((geometry) =>
              fetchChunk(geometry, categories, width, load, signal, effectiveMaxPages, seen),
            ),
          );
          for (const result of batchResults) {
            if (result.status === "fulfilled") {
              records.push(
                ...result.value.records.map((feature) => ({
                  feature,
                  key,
                  group,
                })),
              );
              if (result.value.limited && state !== "failed") state = "limited";
            } else {
              signal.throwIfAborted();
              if (state !== "failed") state = "failed";
            }
          }
          signal.throwIfAborted();
        }
        coverage[gi + offset] = { key, label, group, state };
      }),
    );
  }

  return { records, coverage };
}

async function fetchChunk(
  geometry,
  categories,
  width,
  load,
  signal,
  maxPages,
  seen,
) {
  const chunkRecords = [];
  let limited = false;

  for (let page = 0; page < maxPages; page++) {
    signal.throwIfAborted();
    const { features } = await load(
      {
        categories,
        filter: { type: "polyline", geometry, buffer: width },
        limit: pageSize,
        offset: page * pageSize,
      },
      signal,
    );

    for (const feature of features) {
      const p = feature?.properties;
      if (!p) continue;
      // Build a stable dedup key
      const raw = p.datasource?.raw;
      const osmKey =
        raw?.osm_type && raw?.osm_id
          ? `osm:${raw.osm_type}:${raw.osm_id}`
          : null;
      const dedupKey =
        osmKey ||
        p.place_id ||
        `src:${p.name || ""}|${p.formatted || ""}|${p.lon?.toFixed(5)},${p.lat?.toFixed(5)}`;

      if (seen.has(dedupKey)) continue;
      seen.add(dedupKey);
      chunkRecords.push(feature);
    }

    // If we got fewer results than a full page, there's nothing more to fetch
    if (features.length < pageSize) break;
    // If this was the last allowed page, mark as limited
    if (page === maxPages - 1) limited = true;
  }

  return { records: chunkRecords, limited };
}

function routeProjection(line, anchor, geometry) {
  let closest = nearest(line, anchor).properties;
  if (!["Polygon", "MultiPolygon"].includes(geometry?.type)) return closest;
  const polygons =
    geometry.type === "Polygon" ? [geometry.coordinates] : geometry.coordinates;
  const insidePoint = line.coordinates.find((point) => inside(point, geometry));
  if (insidePoint) return { ...nearest(line, insidePoint).properties, dist: 0 };
  for (const polygon of polygons)
    for (const ring of polygon) {
      const boundary = { type: "LineString", coordinates: ring };
      const crosses = lineIntersect(line, boundary).features[0];
      if (crosses) return { ...nearest(line, crosses).properties, dist: 0 };
      for (const point of ring) {
        const snap = nearest(line, point).properties;
        if (snap.dist < closest.dist) closest = snap;
      }
      for (const point of line.coordinates) {
        const distance = nearest(boundary, point).properties.dist;
        if (distance < closest.dist)
          closest = { ...nearest(line, point).properties, dist: distance };
      }
    }
  return closest;
}

export function normalisePlaces(route, records, width) {
  const places = new Map();
  for (const { feature, key, group } of records) {
    const p = feature?.properties,
      geometry = feature?.geometry;
    if (!p) continue;
    const anchor = representativePoint(geometry);
    const coords =
      anchor || ([p.lon, p.lat].every(Number.isFinite) ? [p.lon, p.lat] : null);
    if (!validCoordinate(coords)) continue;
    const raw = p.datasource?.raw;
    const id =
      p.place_id ||
      (raw?.osm_type && raw?.osm_id
        ? `osm:${raw.osm_type}:${raw.osm_id}`
        : `source:${p.name || ""}|${p.formatted || ""}|${coords.join(",")}`);
    const snap = routeProjection(route.line, coords, anchor ? geometry : null);
    if (snap.dist * 1000 > width) continue;
    const item = {
      id,
      sourceId: p.place_id || id,
      sourceProvider: p.datasource?.sourcename || "Geoapify",
      p,
      geometry: anchor ? geometry : undefined,
      coords,
      group,
      displayGroup: key,
      metres: snap.dist * 1000,
      progress: Math.max(0, Math.min(1, snap.location / route.km)),
    };
    const sourceKey =
      raw?.osm_type && raw?.osm_id
        ? "osm:" + raw.osm_type + ":" + raw.osm_id
        : id;
    const old = places.get(sourceKey);
    if (!old) places.set(sourceKey, item);
    else if (
      old.geometry?.type === "Point" &&
      ["Polygon", "MultiPolygon"].includes(geometry?.type)
    )
      places.set(sourceKey, {
        ...old,
        ...item,
        group: old.group,
        displayGroup: old.displayGroup,
      });
  }
  return [...places.values()];
}
