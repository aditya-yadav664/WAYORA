import nearest from "@turf/nearest-point-on-line";
import { supabase } from "../supabase.js";

let catalogRpcAvailable = true;
let proxyAvailable = import.meta.env?.VITE_ENABLE_PLACES_PROXY === "true";
let proxyProbe = null;

function toGoogleData(row) {
  if (!row.google_place_id && !row.google_rating && !row.google_periods)
    return undefined;
  return {
    googlePlaceId: row.google_place_id || row.id,
    googleName: row.name,
    formattedAddress: row.address || "",
    businessStatus: "OPERATIONAL",
    openNow: null,
    periods: row.google_periods ?? null,
    weekdayDescriptions: row.google_weekday_descriptions ?? null,
    rating: row.google_rating ?? null,
    userRatingCount: row.google_review_count ?? null,
    types: row.category ? [row.category] : [],
  };
}

function normaliseCatalogRow(row, route) {
  const coords = [row.longitude, row.latitude];
  let metres = Number.isFinite(row.distance_metres) ? row.distance_metres : 0;
  let progress = 0;
  if (route?.line && route?.km > 0) {
    const snap = nearest(route.line, coords).properties;
    metres = snap.dist * 1000;
    progress = Math.max(0, Math.min(1, snap.location / route.km));
  }
  return {
    id: row.id,
    sourceId: row.google_place_id || row.id,
    sourceProvider:
      row.source === "overture"
        ? "Overture Maps"
        : row.source === "google"
          ? "Google Maps"
          : "Supabase Catalog",
    p: {
      name: row.name,
      formatted: row.address || "",
      opening_hours: row.opening_hours || "",
      categories: row.category ? [row.category] : [],
      lon: row.longitude,
      lat: row.latitude,
    },
    coords,
    group: row.place_group,
    displayGroup: row.display_group,
    metres,
    progress,
    googleData: toGoogleData(row),
  };
}

function toLineWkt(coords) {
  if (!coords?.length) return "";
  // Downsample long polylines to <=160 vertices for compact WKT transport
  const step = Math.max(1, Math.floor(coords.length / 160));
  const sampled = coords.filter((_, i) => i === 0 || i === coords.length - 1 || i % step === 0);
  return "LINESTRING(" + sampled.map(([lng, lat]) => `${lng} ${lat}`).join(",") + ")";
}

export async function fetchCatalogInBbox(bounds, signal) {
  if (!supabase || !catalogRpcAvailable) return [];
  try {
    const { data, error } = await supabase
      .rpc("places_in_bbox", {
        west: bounds.west,
        south: bounds.south,
        east: bounds.east,
        north: bounds.north,
        max_rows: 1500,
      })
      .abortSignal(AbortSignal.any([signal, AbortSignal.timeout(8000)]));

    if (error) {
      if (/PGRST202|404|Could not find the function/i.test(error.message || error.code || "")) {
        catalogRpcAvailable = false;
      }
      return [];
    }
    return (data || []).map((row) => normaliseCatalogRow(row, null));
  } catch {
    return [];
  }
}

export async function fetchCatalogAlongRoute(route, width, signal) {
  if (!supabase || !catalogRpcAvailable || !route?.line?.coordinates?.length)
    return [];
  const routeWkt = toLineWkt(route.line.coordinates);
  if (!routeWkt) return [];
  try {
    const { data, error } = await supabase
      .rpc("places_along_route", {
        route_wkt: routeWkt,
        buffer_metres: width,
        max_rows: 2500,
      })
      .abortSignal(AbortSignal.any([signal, AbortSignal.timeout(10000)]));

    if (error) {
      if (/PGRST202|404|Could not find the function/i.test(error.message || error.code || "")) {
        catalogRpcAvailable = false;
      }
      return [];
    }
    return (data || [])
      .map((row) => normaliseCatalogRow(row, route))
      .filter((p) => p.metres <= width);
  } catch {
    return [];
  }
}

/**
 * Shared Supabase Edge Function proxy/cache wrapper.
 * Falls back cleanly (returns null) if the Edge Function isn't deployed yet.
 */
export async function invokePlacesProxy(action, payload, extra = {}) {
  if (!supabase || !proxyAvailable) return null;
  if (proxyProbe) {
    const ok = await proxyProbe;
    if (!ok) return null;
  }
  const run = (async () => {
    try {
      const { data, error } = await supabase.functions.invoke("places-proxy", {
        body: { action, payload, ...extra },
      });
      if (error) {
        if (/404|Failed to send a request|FunctionsFetchError/i.test(error.message || "")) {
          proxyAvailable = false;
        }
        return null;
      }
      return data ?? null;
    } catch {
      proxyAvailable = false;
      return null;
    }
  })();
  if (!proxyProbe) {
    proxyProbe = run.then((res) => res !== null || proxyAvailable);
  }
  return run;
}

function cleanNameTokens(name) {
  return (typeof name === "string" ? name : "")
    .toLowerCase()
    .replace(/[^a-z0-9 ]+/g, " ")
    .split(" ")
    .filter((w) => w.length >= 2);
}

function similarTokens(aCoords, ta, bCoords, tb) {
  const dLat = (aCoords[1] - bCoords[1]) * 111195;
  const dLng =
    (aCoords[0] - bCoords[0]) *
    111195 *
    Math.cos((aCoords[1] * Math.PI) / 180);
  const distM = Math.hypot(dLat, dLng);
  if (distM > 95) return false;
  if (!ta.length || !tb.length) return false;
  const hits = ta.filter((w) => tb.some((v) => v === w || v.includes(w) || w.includes(v))).length;
  const ratio = (2 * hits) / (ta.length + tb.length);
  return distM <= 45 ? ratio >= 0.5 : ratio >= 0.66;
}

/**
 * Merge Overture/Supabase PostGIS places into an existing list of Geoapify/Google places,
 * using a 110 m spatial grid hash so large Bengaluru routes merge in milliseconds.
 */
export function mergeCatalogPlaces(existingPlaces, catalogPlaces) {
  if (!catalogPlaces?.length) return existingPlaces;
  const out = [...existingPlaces];
  const byId = new Map();
  const grid = new Map();
  const cellOf = ([lng, lat]) => [Math.floor(lng / 0.001), Math.floor(lat / 0.001)];
  const tokensCache = new WeakMap();
  const tokensOf = (p) => {
    let t = tokensCache.get(p);
    if (!t) {
      t = cleanNameTokens(p.p?.name);
      tokensCache.set(p, t);
    }
    return t;
  };
  const indexItem = (item, idx) => {
    byId.set(item.id, idx);
    if (!item.coords) return;
    const [cx, cy] = cellOf(item.coords);
    const key = `${cx}:${cy}`;
    let bucket = grid.get(key);
    if (!bucket) {
      bucket = [];
      grid.set(key, bucket);
    }
    bucket.push(idx);
  };
  out.forEach(indexItem);

  for (const cp of catalogPlaces) {
    let matchIdx = byId.get(cp.id) ?? -1;
    if (matchIdx < 0 && cp.coords) {
      const cpTokens = tokensOf(cp);
      const [cx, cy] = cellOf(cp.coords);
      outer: for (let dx = -1; dx <= 1; dx++) {
        for (let dy = -1; dy <= 1; dy++) {
          const bucket = grid.get(`${cx + dx}:${cy + dy}`);
          if (!bucket) continue;
          for (const idx of bucket) {
            const candidate = out[idx];
            if (similarTokens(candidate.coords, tokensOf(candidate), cp.coords, cpTokens)) {
              matchIdx = idx;
              break outer;
            }
          }
        }
      }
    }
    if (matchIdx >= 0) {
      const existing = out[matchIdx];
      const preferNewCoords =
        cp.sourceProvider === "Google Maps" && existing.sourceProvider !== "Google Maps";
      if ((!existing.googleData && cp.googleData) || preferNewCoords) {
        out[matchIdx] = {
          ...existing,
          ...(cp.googleData ? { googleData: cp.googleData } : {}),
          ...(preferNewCoords ? { coords: cp.coords, sourceProvider: cp.sourceProvider } : {}),
        };
      }
      continue;
    }
    const nextIdx = out.length;
    out.push(cp);
    indexItem(cp, nextIdx);
  }
  return out;
}
