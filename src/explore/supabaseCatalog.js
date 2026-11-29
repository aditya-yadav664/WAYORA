import nearest from "@turf/nearest-point-on-line";
import { supabase } from "../supabase.js";

let catalogRpcAvailable = true;
let proxyAvailable = import.meta.env?.VITE_ENABLE_PLACES_PROXY === "true";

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
}

function cleanNameTokens(name) {
  return (name || "")
    .toLowerCase()
    .replace(/[^a-z0-9 ]+/g, " ")
    .split(" ")
    .filter((w) => w.length >= 2);
}

function similarPlace(a, b) {
  const dLat = (a.coords[1] - b.coords[1]) * 111195;
  const dLng =
    (a.coords[0] - b.coords[0]) *
    111195 *
    Math.cos((a.coords[1] * Math.PI) / 180);
  if (Math.hypot(dLat, dLng) > 40) return false;
  const ta = cleanNameTokens(a.p?.name);
  const tb = cleanNameTokens(b.p?.name);
  if (!ta.length || !tb.length) return false;
  const hits = ta.filter((w) => tb.some((v) => v === w || v.includes(w) || w.includes(v))).length;
  return (2 * hits) / (ta.length + tb.length) >= 0.5;
}

/**
 * Merge Overture/Supabase PostGIS places into an existing list of Geoapify/Google places,
 * avoiding duplicates within 40 m with matching names while enriching missing hours/ratings.
 */
export function mergeCatalogPlaces(existingPlaces, catalogPlaces) {
  if (!catalogPlaces?.length) return existingPlaces;
  const out = [...existingPlaces];
  for (const cp of catalogPlaces) {
    const matchIdx = out.findIndex((p) => p.id === cp.id || similarPlace(p, cp));
    if (matchIdx >= 0) {
      if (!out[matchIdx].googleData && cp.googleData) {
        out[matchIdx] = { ...out[matchIdx], googleData: cp.googleData };
      }
      continue;
    }
    out.push(cp);
  }
  return out;
}
