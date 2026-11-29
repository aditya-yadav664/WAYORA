import lineIntersect from "@turf/line-intersect";
import inside from "@turf/boolean-point-in-polygon";
import nearest from "@turf/nearest-point-on-line";
import { representativePoint, validCoordinate } from "./geometry.js";
import { groups } from "./config.js";
export const pageSize = 200;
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
    [
      "convenience",
      "food_and_drink",
      "clothing",
      "books",
      "elektronics",
      "furniture_and_interior",
      "houseware_and_hardware",
      "garden",
      "baby_goods",
      "toy_and_game",
      "stationery",
      "chemist",
      "pet",
    ].map((x) => "commercial." + x),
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
    "⚑",
    ["service.vehicle.fuel", "parking"],
    "fuel",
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
export async function fetchAllPlacesAlongRoute(
  line,
  width,
  load,
  signal,
  maxPages = 3,
) {
  const sections = routeSections(line),
    records = [],
    coverage = [];
  for (const [key, label, , , categories, group] of placeGroups) {
    let state = "complete";
    for (const geometry of sections) {
      for (let page = 0; page < maxPages; page++) {
        signal.throwIfAborted();
        try {
          const { features } = await load(
            {
              categories,
              filter: { type: "polyline", geometry, buffer: width },
              limit: pageSize,
              offset: page * pageSize,
            },
            signal,
          );
          records.push(...features.map((feature) => ({ feature, key, group })));
          if (features.length < pageSize) break;
          if (page === maxPages - 1 && state !== "failed") state = "limited";
        } catch {
          signal.throwIfAborted();
          state = "failed";
          break;
        }
      }
    }
    coverage.push({ key, label, group, state });
  }
  return { records, coverage };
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
