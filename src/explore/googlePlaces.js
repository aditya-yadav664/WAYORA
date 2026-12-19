import { setOptions, importLibrary } from "@googlemaps/js-api-loader";
import along from "@turf/along";
import nearest from "@turf/nearest-point-on-line";
import { DateTime } from "luxon";
import { invokePlacesProxy } from "./supabaseCatalog.js";
import { businessTypes, resolveGoogleBusinessMatch } from "./businessMatch.js";

let configured = false;
let kitPromise = null;

export function loadPlaces() {
  const key = import.meta.env.VITE_GOOGLE_MAPS_API_KEY;
  if (!key) throw Error("Google Places is not configured yet.");
  if (!configured) {
    setOptions({ key, v: "weekly", region: "IN" });
    configured = true;
  }
  if (!kitPromise) kitPromise = importLibrary("places");
  return kitPromise;
}

export const categories = {
  Shops: ["supermarket", "grocery_store", "convenience_store", "shopping_mall"],
  Food: ["restaurant", "cafe", "bakery", "meal_takeaway"],
  Medical: ["hospital", "pharmacy", "doctor", "medical_lab"],
  "Public support": ["police", "fire_station"],
  Transport: [
    "bus_station",
    "bus_stop",
    "subway_station",
    "train_station",
    "transit_station",
  ],
  Mobility: [
    "gas_station",
    "electric_vehicle_charging_station",
    "parking",
    "car_repair",
  ],
  Other: ["atm", "bank", "public_bathroom", "hotel"],
};

export const radiusMetres = 500;

export function widgetError(event) {
  const code = [
    event?.code,
    event?.error?.code,
    event?.detail?.code,
    event?.error?.message,
    event?.message,
  ].join(" ");
  return /429|quota|over.query.limit|resource.exhausted/i.test(code)
    ? "Place discovery has reached its current API usage limit."
    : "Unable to load Google business information right now.";
}

// ─── Google Places API (New) Route Discovery & Matching (India-focused) ─────
const PLACES_ENDPOINT = "https://places.googleapis.com/v1/places:searchNearby";
const TEXT_ENDPOINT = "https://places.googleapis.com/v1/places:searchText";
const FIELD_MASK = [
  "places.id",
  "places.displayName",
  "places.formattedAddress",
  "places.location",
  "places.regularOpeningHours",
  "places.currentOpeningHours",
  "places.businessStatus",
  "places.rating",
  "places.userRatingCount",
  "places.types",
  "places.googleMapsUri",
].join(",");

// Two lean type batches per sample point to preserve daily Google Places quota
const DISCOVERY_BATCHES = [
  {
    includedTypes: [
      "store",
      "supermarket",
      "grocery_store",
      "convenience_store",
      "shopping_mall",
      "department_store",
      "clothing_store",
      "electronics_store",
      "restaurant",
      "cafe",
      "bakery",
      "meal_takeaway",
    ],
  },
  {
    includedTypes: [
      "pharmacy",
      "drugstore",
      "hospital",
      "doctor",
      "police",
      "fire_station",
      "bus_station",
      "bus_stop",
      "subway_station",
      "train_station",
      "gas_station",
      "atm",
      "bank",
    ],
  },
];

let nearbyQuotaPauseUntil = 0;
let textQuotaPauseUntil = 0;

const nearbyCache = new Map();
const viewportGoogleCache = new Map();

function mapGoogleTypesToGroup(types = []) {
  const t = new Set(types);
  if (t.has("hospital")) return { group: "hospital", displayGroup: "hospital" };
  if (t.has("pharmacy") || t.has("drugstore") || t.has("doctor") || t.has("medical_clinic"))
    return { group: "clinic", displayGroup: "clinic" };
  if (t.has("police") || t.has("fire_station"))
    return { group: "support", displayGroup: "support" };
  if (
    t.has("bus_station") ||
    t.has("bus_stop") ||
    t.has("subway_station") ||
    t.has("train_station") ||
    t.has("transit_station")
  )
    return { group: "transport", displayGroup: "transport" };
  if (t.has("gas_station") || t.has("parking"))
    return { group: "fuel", displayGroup: "fuel" };
  if (
    t.has("restaurant") ||
    t.has("cafe") ||
    t.has("bakery") ||
    t.has("meal_takeaway") ||
    t.has("bar") ||
    t.has("fast_food_restaurant")
  )
    return { group: "activity", displayGroup: "food" };
  if (t.has("supermarket") || t.has("shopping_mall") || t.has("department_store"))
    return { group: "activity", displayGroup: "large" };
  return { group: "activity", displayGroup: "retail" };
}

function extractGoogleData(place) {
  const hours = place.currentOpeningHours || place.regularOpeningHours;
  const regHours = place.regularOpeningHours || place.currentOpeningHours;
  return {
    googlePlaceId: place.id,
    googleName: place.displayName?.text || "",
    formattedAddress: place.formattedAddress || "",
    businessStatus: place.businessStatus || "OPERATIONAL",
    openNow: hours?.openNow ?? null,
    periods: regHours?.periods ?? null,
    weekdayDescriptions: regHours?.weekdayDescriptions ?? hours?.weekdayDescriptions ?? null,
    rating: place.rating ?? null,
    userRatingCount: place.userRatingCount ?? null,
    types: place.types || [],
    googleMapsUri: place.googleMapsUri || "",
  };
}

async function fetchNearbyBatch(lat, lng, radius, includedTypes, apiKey, signal) {
  if (Date.now() < nearbyQuotaPauseUntil) return [];
  const cacheKey = `${lat.toFixed(4)},${lng.toFixed(4)}:${radius}:${includedTypes[0]}`;
  const hit = nearbyCache.get(cacheKey);
  if (hit && Date.now() - hit.time < 600000) return hit.places;

  const payload = {
    includedTypes,
    maxResultCount: 20,
    rankPreference: "DISTANCE",
    regionCode: "IN",
    locationRestriction: {
      circle: {
        center: { latitude: lat, longitude: lng },
        radius: Math.min(500, Math.max(150, radius)),
      },
    },
  };

  // Try shared Supabase Edge Function cache first
  const proxied = await invokePlacesProxy("google_nearby", payload);
  if (proxied?.places) {
    if (nearbyCache.size >= 300) nearbyCache.delete(nearbyCache.keys().next().value);
    nearbyCache.set(cacheKey, { places: proxied.places, time: Date.now() });
    return proxied.places;
  }

  const res = await fetch(PLACES_ENDPOINT, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Goog-Api-Key": apiKey,
      "X-Goog-FieldMask": FIELD_MASK,
    },
    body: JSON.stringify(payload),
    signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]),
  });

  if (res.status === 429) {
    nearbyQuotaPauseUntil = Date.now() + 60000;
    return [];
  }
  if (!res.ok) return [];
  const data = await res.json();
  const places = data?.places || [];
  if (nearbyCache.size >= 300) nearbyCache.delete(nearbyCache.keys().next().value);
  nearbyCache.set(cacheKey, { places, time: Date.now() });
  return places;
}

async function fetchTextRect(textQuery, rect, apiKey, signal) {
  if (Date.now() < textQuotaPauseUntil) return [];
  const cacheKey = `${textQuery}|${rect.s.toFixed(3)},${rect.w.toFixed(3)},${rect.n.toFixed(3)},${rect.e.toFixed(3)}`;
  const hit = viewportGoogleCache.get(cacheKey);
  if (hit && Date.now() - hit.time < 600000) return hit.places;

  const payload = {
    textQuery,
    regionCode: "IN",
    maxResultCount: 20,
    locationRestriction: {
      rectangle: {
        low: { latitude: rect.s, longitude: rect.w },
        high: { latitude: rect.n, longitude: rect.e },
      },
    },
  };

  const proxied = await invokePlacesProxy("google_text", payload);
  if (proxied?.places) {
    if (viewportGoogleCache.size >= 200)
      viewportGoogleCache.delete(viewportGoogleCache.keys().next().value);
    viewportGoogleCache.set(cacheKey, { places: proxied.places, time: Date.now() });
    return proxied.places;
  }

  const res = await fetch(TEXT_ENDPOINT, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Goog-Api-Key": apiKey,
      "X-Goog-FieldMask": FIELD_MASK,
    },
    body: JSON.stringify(payload),
    signal: AbortSignal.any([signal, AbortSignal.timeout(12000)]),
  });

  if (res.status === 429) {
    textQuotaPauseUntil = Date.now() + 12000;
    return [];
  }
  if (!res.ok) return [];
  const data = await res.json();
  const places = data?.places || [];
  if (viewportGoogleCache.size >= 200)
    viewportGoogleCache.delete(viewportGoogleCache.keys().next().value);
  viewportGoogleCache.set(cacheKey, { places, time: Date.now() });
  return places;
}

/**
 * Sample points along the route and query Google Places API (New).
 * Uses searchNearby first, and falls back to searchText when searchNearby hits 429.
 */
export async function discoverGooglePlacesAlongRoute(route, width, signal) {
  const apiKey = import.meta.env.VITE_GOOGLE_MAPS_API_KEY;
  if (!apiKey || !route?.km) return [];

  const stepKm = 0.45;
  const maxSamples = 12;
  const count = Math.max(2, Math.min(maxSamples, Math.ceil(route.km / stepKm) + 1));
  const points = Array.from({ length: count }, (_, i) => {
    const dist = Math.min(route.km, (route.km * i) / Math.max(1, count - 1));
    return along(route.line, dist).geometry.coordinates;
  });

  const radius = Math.max(250, Math.min(450, width));
  const discovered = new Map();

  // Try searchNearby if not rate-limited
  if (Date.now() >= nearbyQuotaPauseUntil) {
    const concurrency = 3;
    for (let i = 0; i < points.length && !signal.aborted; i += concurrency) {
      if (Date.now() < nearbyQuotaPauseUntil) break;
      const chunk = points.slice(i, i + concurrency);
      const tasks = chunk.flatMap(([lng, lat]) =>
        DISCOVERY_BATCHES.map((batch) =>
          fetchNearbyBatch(lat, lng, radius, batch.includedTypes, apiKey, signal),
        ),
      );
      const results = await Promise.allSettled(tasks);
      for (const r of results) {
        if (r.status !== "fulfilled") continue;
        for (const place of r.value) {
          if (!place?.id || discovered.has(place.id)) continue;
          const pLat = place.location?.latitude;
          const pLng = place.location?.longitude;
          if (!Number.isFinite(pLat) || !Number.isFinite(pLng)) continue;
          discovered.set(place.id, place);
        }
      }
      if (!signal.aborted && i + concurrency < points.length) {
        await new Promise((r) => setTimeout(r, 150));
      }
    }
  }

  // Fallback to paced searchText if searchNearby was paused or returned very few places
  if (discovered.size < 12 && Date.now() >= textQuotaPauseUntil && !signal.aborted) {
    const stepPts = points.filter((_, i) => i % 2 === 0).slice(0, 6);
    const deg = 0.004;
    for (const [lng, lat] of stepPts) {
      if (signal.aborted || Date.now() < textQuotaPauseUntil) break;
      const rect = { w: lng - deg, s: lat - deg, e: lng + deg, n: lat + deg };
      for (const q of ["shops supermarket store restaurant", "pharmacy hospital clinic atm bank"]) {
        if (signal.aborted || Date.now() < textQuotaPauseUntil) break;
        const found = await fetchTextRect(q, rect, apiKey, signal);
        for (const place of found) {
          if (place?.id && !discovered.has(place.id) && Number.isFinite(place.location?.latitude)) {
            discovered.set(place.id, place);
          }
        }
        await new Promise((r) => setTimeout(r, 220));
      }
    }
  }

  return [...discovered.values()];
}

/**
 * Enrich sparse quadrants of the visible map (e.g. Malleshpalya / residential areas
 * where OSM has few mapped shops) using paced Google Places searchText queries.
 */
export async function discoverGooglePlacesForSparseQuadrants(bounds, geoPlaces, signal) {
  const apiKey = import.meta.env.VITE_GOOGLE_MAPS_API_KEY;
  if (!apiKey || Date.now() < textQuotaPauseUntil) return [];

  const midLng = (bounds.west + bounds.east) / 2;
  const midLat = (bounds.south + bounds.north) / 2;
  const quadrants = [
    { w: bounds.west, s: bounds.south, e: midLng, n: midLat },
    { w: midLng, s: bounds.south, e: bounds.east, n: midLat },
    { w: bounds.west, s: midLat, e: midLng, n: bounds.north },
    { w: midLng, s: midLat, e: bounds.east, n: bounds.north },
  ];

  // Pick up to 2 sparsest quadrants (< 150 OSM places) so dense areas like Indiranagar don't burn quota
  const sparse = quadrants
    .map((q) => ({
      q,
      count: geoPlaces.filter(
        (p) =>
          p.coords[0] >= q.w &&
          p.coords[0] <= q.e &&
          p.coords[1] >= q.s &&
          p.coords[1] <= q.n,
      ).length,
    }))
    .filter((x) => x.count < 150)
    .sort((a, b) => a.count - b.count)
    .slice(0, 2);

  const out = [];
  const seen = new Set();
  for (const { q } of sparse) {
    for (const query of ["shops supermarket convenience restaurant", "pharmacy hospital clinic atm"]) {
      if (signal.aborted || Date.now() < textQuotaPauseUntil) break;
      const found = await fetchTextRect(query, q, apiKey, signal);
      for (const gp of found) {
        if (!gp?.id || seen.has(gp.id)) continue;
        const coords = [gp.location?.longitude, gp.location?.latitude];
        if (!Number.isFinite(coords[0]) || !Number.isFinite(coords[1])) continue;
        seen.add(gp.id);
        const { group, displayGroup } = mapGoogleTypesToGroup(gp.types);
        const googleData = extractGoogleData(gp);
        out.push({
          id: "google:" + gp.id,
          sourceId: gp.id,
          sourceProvider: "Google Maps",
          p: {
            name: googleData.googleName || "Local Business",
            formatted: googleData.formattedAddress,
            categories: gp.types || [],
            lon: coords[0],
            lat: coords[1],
          },
          coords,
          group,
          displayGroup,
          metres: 0,
          progress: 0,
          googleData,
        });
      }
      await new Promise((r) => setTimeout(r, 300));
    }
  }
  return out;
}

function cleanTokens(name) {
  return (name || "")
    .toLowerCase()
    .replace(/[^a-z0-9 ]+/g, " ")
    .split(" ")
    .filter((w) => w.length >= 2 && !["the", "and", "shop", "store", "india", "pvt", "ltd"].includes(w));
}

function nameSimilarity(a, b) {
  const left = cleanTokens(a);
  const right = cleanTokens(b);
  if (!left.length || !right.length) return 0;
  let hits = 0;
  for (const w of left) {
    if (right.some((rw) => rw === w || rw.includes(w) || w.includes(rw))) hits++;
  }
  return (2 * hits) / (left.length + right.length);
}

function metresBetween([lng1, lat1], [lng2, lat2]) {
  return Math.hypot(
    (lat2 - lat1) * 111195,
    (lng2 - lng1) * 111195 * Math.cos((lat1 * Math.PI) / 180),
  );
}

const LS_KEY = "wayora_gplaces_v1";
const LS_TTL = 7 * 24 * 3600 * 1000;
let persistentCache = null;

function getPersistentCache() {
  if (persistentCache) return persistentCache;
  persistentCache = new Map();
  try {
    if (typeof localStorage !== "undefined") {
      const raw = JSON.parse(localStorage.getItem(LS_KEY) || "{}");
      const now = Date.now();
      for (const [k, v] of Object.entries(raw)) {
        if (v && now - (v.ts || 0) < LS_TTL) persistentCache.set(k, v.data);
      }
    }
  } catch {
    // ignore storage quota/JSON errors
  }
  return persistentCache;
}

function savePersistentCache(key, gData) {
  const map = getPersistentCache();
  if (map.size >= 1200) map.delete(map.keys().next().value);
  map.set(key, gData);
  try {
    if (typeof localStorage !== "undefined") {
      const obj = {};
      const now = Date.now();
      for (const [k, v] of map.entries()) obj[k] = { ts: now, data: v };
      localStorage.setItem(LS_KEY, JSON.stringify(obj));
    }
  } catch {
    // ignore storage quota errors
  }
}

function safeName(name) {
  if (typeof name === "string") return name;
  if (name && typeof name === "object") {
    return String(name.text || name.primary || name.en || "");
  }
  return "";
}

function cacheKeyForPlace(name, coords) {
  return `${safeName(name).trim().toLowerCase()}|${coords[1].toFixed(4)},${coords[0].toFixed(4)}`;
}

/**
 * Merges Google Places into the route's OSM/Overture places:
 *  1. Hydrates any previously cached Google hours from localStorage
 *  2. Matches existing places with nearby Google Places by exact position + name/category
 *  3. Adds unmatched Google Places within `width` metres of the route as new POIs
 */
export function mergeGoogleIntoPlaces(osmPlaces, googleRawPlaces, route, width) {
  const saved = getPersistentCache();
  const usedGoogleIds = new Set();

  const cellDeg = 0.0012;
  const gpGrid = new Map();
  if (googleRawPlaces?.length) {
    for (const gp of googleRawPlaces) {
      const gx = Math.floor(gp.location.longitude / cellDeg);
      const gy = Math.floor(gp.location.latitude / cellDeg);
      const k = `${gx}:${gy}`;
      if (!gpGrid.has(k)) gpGrid.set(k, []);
      gpGrid.get(k).push(gp);
    }
  }

  const enrichedOsm = osmPlaces.map((item) => {
    const osmName = item.p?.name;
    // Check persistent cache first
    if (!item.googleData && osmName && item.coords) {
      const cached = saved.get(cacheKeyForPlace(osmName, item.coords));
      if (cached) return { ...item, googleData: cached };
    }
    if (!googleRawPlaces?.length || !item.coords) return item;

    let best = null;
    let bestScore = 0;
    const cx = Math.floor(item.coords[0] / cellDeg);
    const cy = Math.floor(item.coords[1] / cellDeg);

    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        const bucket = gpGrid.get(`${cx + dx}:${cy + dy}`);
        if (!bucket) continue;
        for (const gp of bucket) {
          const gpCoords = [gp.location.longitude, gp.location.latitude];
          const dist = metresBetween(item.coords, gpCoords);
          if (dist > 110) continue;

          const gpName = gp.displayName?.text || "";
          const sim = osmName ? nameSimilarity(osmName, gpName) : 0;
          const gpGroup = mapGoogleTypesToGroup(gp.types).group;
          const sameGroup = gpGroup === item.group;

          if (sim >= 0.4 || (dist <= 28 && (sim >= 0.2 || sameGroup))) {
            const score = sim + (sameGroup ? 0.15 : 0) - dist / 350;
            if (score > bestScore) {
              bestScore = score;
              best = gp;
            }
          }
        }
      }
    }

    if (best) {
      usedGoogleIds.add(best.id);
      const gData = extractGoogleData(best);
      if (osmName && item.coords) savePersistentCache(cacheKeyForPlace(osmName, item.coords), gData);
      return {
        ...item,
        googleData: gData,
      };
    }
    return item;
  });

  if (!googleRawPlaces?.length) return enrichedOsm;

  const osmGrid = new Map();
  for (const o of enrichedOsm) {
    if (!o.coords) continue;
    const key = `${Math.floor(o.coords[0] / cellDeg)}:${Math.floor(o.coords[1] / cellDeg)}`;
    if (!osmGrid.has(key)) osmGrid.set(key, []);
    osmGrid.get(key).push(o);
  }

  // Add all Google-discovered shops/places that were missing from OSM/Geoapify
  const addedGoogle = [];
  for (const gp of googleRawPlaces) {
    if (usedGoogleIds.has(gp.id)) continue;
    const coords = [gp.location.longitude, gp.location.latitude];
    const snap = nearest(route.line, coords).properties;
    const metres = snap.dist * 1000;
    if (metres > width) continue;

    // Also skip if an OSM place with the exact same name is within 45m
    const gpName = gp.displayName?.text || "";
    const cx = Math.floor(coords[0] / cellDeg);
    const cy = Math.floor(coords[1] / cellDeg);
    let duplicate = false;
    dupSearch: for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        const bucket = osmGrid.get(`${cx + dx}:${cy + dy}`);
        if (!bucket) continue;
        for (const o of bucket) {
          if (
            metresBetween(o.coords, coords) <= 45 &&
            nameSimilarity(o.p?.name, gpName) >= 0.5
          ) {
            duplicate = true;
            break dupSearch;
          }
        }
      }
    }
    if (duplicate) continue;

    const { group, displayGroup } = mapGoogleTypesToGroup(gp.types);
    const googleData = extractGoogleData(gp);

    addedGoogle.push({
      id: "google:" + gp.id,
      sourceId: gp.id,
      sourceProvider: "Google Maps",
      p: {
        name: gpName || "Local Business",
        formatted: googleData.formattedAddress,
        categories: gp.types || [],
        lon: coords[0],
        lat: coords[1],
      },
      coords,
      group,
      displayGroup,
      metres,
      progress: Math.max(0, Math.min(1, snap.location / route.km)),
      googleData,
    });
  }

  return [...enrichedOsm, ...addedGoogle];
}

/**
 * Evaluates Google's regularOpeningHours.periods at the user's exact passing time
 * in Asia/Kolkata timezone. Returns true (open), false (closed), or null (unknown).
 */
export function evaluateGoogleHoursAt(googleData, passMillis) {
  if (!googleData) return null;
  if (googleData.businessStatus === "CLOSED_PERMANENTLY") return false;
  if (googleData.businessStatus === "CLOSED_TEMPORARILY") return false;

  const periods = googleData.periods;
  if (Array.isArray(periods) && periods.length > 0 && Number.isFinite(passMillis)) {
    // 24/7 open: single period with open day=0 hour=0 minute=0 and no close
    if (periods.length === 1 && periods[0].open && !periods[0].close) {
      return true;
    }

    const dt = DateTime.fromMillis(passMillis, { zone: "Asia/Kolkata" });
    // Luxon weekday: 1=Mon..7=Sun -> Google day: 0=Sun, 1=Mon..6=Sat
    const gDay = dt.weekday % 7;
    const minsNow = gDay * 1440 + dt.hour * 60 + dt.minute;
    const weekMins = 7 * 1440;

    for (const p of periods) {
      if (!p.open) continue;
      const start = p.open.day * 1440 + (p.open.hour ?? 0) * 60 + (p.open.minute ?? 0);
      if (!p.close) return true;
      let end = p.close.day * 1440 + (p.close.hour ?? 0) * 60 + (p.close.minute ?? 0);
      if (end <= start) end += weekMins; // wraps past Saturday night

      // Check both current week and previous-week wrap
      if (
        (minsNow >= start && minsNow < end) ||
        (minsNow + weekMins >= start && minsNow + weekMins < end)
      ) {
        return true;
      }
    }
    return false;
  }

  // Fallback to live openNow if periods weren't returned
  if (typeof googleData.openNow === "boolean") return googleData.openNow;
  return null;
}

/**
 * Derive an effective status string that merges OSM schedule + Google live/scheduled data.
 */
export function mergeStatus(osmStatus, googleData, passMillis) {
  if (!googleData) return osmStatus;
  if (googleData.businessStatus === "CLOSED_PERMANENTLY")
    return "Permanently closed";
  if (googleData.businessStatus === "CLOSED_TEMPORARILY")
    return "Temporarily closed";

  const googleOpen = evaluateGoogleHoursAt(googleData, passMillis);
  if (googleOpen === true) return "Listed open (Google)";
  if (googleOpen === false) return "Listed closed (Google)";
  return osmStatus;
}

const textCache = new Map();

/**
 * Background fallback: for named OSM/Geoapify places that still have no
 * Google data and no OSM opening hours, look them up via Places API searchText
 * biased to their exact coordinates (within 150 m in India).
 *
 * @param {Array} places
 * @param {AbortSignal} signal
 * @param {(updates: Map<string, object>) => void} onBatch
 */
export async function enrichUnmatchedWithSearchText(places, signal, onBatch) {
  const apiKey = import.meta.env.VITE_GOOGLE_MAPS_API_KEY;
  if (!apiKey || !places?.length) return;

  const saved = getPersistentCache();
  const prewarmed = new Map();
  const remaining = [];

  for (const p of places) {
    const cleanName = safeName(p.p?.name).trim();
    if (
      p.googleData ||
      p.schedule ||
      cleanName.length < 3 ||
      p.sourceProvider === "Google Maps"
    )
      continue;

    const cKey = cacheKeyForPlace(cleanName, p.coords);
    const cached = saved.get(cKey);
    if (cached) {
      prewarmed.set(p.id, cached);
    } else {
      remaining.push(p);
    }
  }

  if (prewarmed.size > 0 && !signal.aborted) {
    onBatch(prewarmed);
  }

  // Spread lookups evenly along the entire route, prioritizing hospitals, large shops, clinics & police/support first
  const priorityOrder = { hospital: 0, large: 1, support: 2, clinic: 3, fuel: 4, transport: 5, food: 6, retail: 7 };
  const buckets = Array.from({ length: 20 }, () => []);
  for (const p of remaining.sort((a, b) => {
    const pa = priorityOrder[a.displayGroup || a.group] ?? 8;
    const pb = priorityOrder[b.displayGroup || b.group] ?? 8;
    return pa !== pb ? pa - pb : a.metres - b.metres;
  })) {
    const bIdx = Math.max(0, Math.min(19, Math.floor((p.progress || 0) * 20)));
    if (buckets[bIdx].length < 5) buckets[bIdx].push(p);
  }
  const candidates = buckets.flat().slice(0, 75);

  if (!candidates.length) return;

  const batchSize = 3;
  for (let i = 0; i < candidates.length && !signal.aborted; i += batchSize) {
    if (Date.now() < textQuotaPauseUntil) break;
    const batch = candidates.slice(i, i + batchSize);
    const updates = new Map();

    await Promise.allSettled(
      batch.map(async (poi) => {
        if (signal.aborted) return;
        const name = safeName(poi.p?.name).trim();
        if (name.length < 3) return;
        const [lng, lat] = poi.coords;
        const cKey = cacheKeyForPlace(name, poi.coords);
        const hit = textCache.get(cKey);
        if (hit !== undefined) {
          if (hit) updates.set(poi.id, hit);
          return;
        }

        try {
          const res = await fetch(TEXT_ENDPOINT, {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "X-Goog-Api-Key": apiKey,
              "X-Goog-FieldMask": FIELD_MASK,
            },
            body: JSON.stringify({
              textQuery: name,
              regionCode: "IN",
              maxResultCount: 1,
              locationBias: {
                circle: {
                  center: { latitude: lat, longitude: lng },
                  radius: ["hospital", "large", "support"].includes(poi.displayGroup || poi.group) ? 240.0 : 120.0,
                },
              },
            }),
            signal: AbortSignal.any([signal, AbortSignal.timeout(10000)]),
          });
          if (res.status === 429) {
            textQuotaPauseUntil = Date.now() + 12000;
            return;
          }
          if (!res.ok) return;
          const data = await res.json();
          const match = data?.places?.[0];
          if (!match?.location) {
            textCache.set(cKey, null);
            return;
          }
          const dist = metresBetween(poi.coords, [
            match.location.longitude,
            match.location.latitude,
          ]);
          if (dist > 140) {
            textCache.set(cKey, null);
            return;
          }
          const sim = nameSimilarity(name, match.displayName?.text || "");
          const gpGroup = mapGoogleTypesToGroup(match.types).group;
          if (sim < 0.3 && !(dist <= 30 && gpGroup === poi.group)) {
            textCache.set(cKey, null);
            return;
          }
          const gData = extractGoogleData(match);
          if (textCache.size >= 400) textCache.delete(textCache.keys().next().value);
          textCache.set(cKey, gData);
          savePersistentCache(cKey, gData);
          updates.set(poi.id, gData);
        } catch {
          // ignore individual timeouts/errors
        }
      }),
    );

    if (updates.size > 0 && !signal.aborted) {
      onBatch(updates);
    }
    if (!signal.aborted && i + batchSize < candidates.length) {
      await new Promise((r) => setTimeout(r, 180));
    }
  }
}

/**
 * Returns the exact opening/closing time string for the passing day (or today) in IST.
 */
export function formatDayHours(googleData, passMillis) {
  if (!googleData) return "";
  const dt = DateTime.fromMillis(
    Number.isFinite(passMillis) ? passMillis : Date.now(),
    { zone: "Asia/Kolkata" },
  );
  const dayName = dt.toFormat("cccc"); // e.g. "Sunday"
  if (Array.isArray(googleData.weekdayDescriptions) && googleData.weekdayDescriptions.length) {
    const line = googleData.weekdayDescriptions.find((d) =>
      d.toLowerCase().startsWith(dayName.toLowerCase()),
    );
    if (line) return line;
    return googleData.weekdayDescriptions[dt.weekday - 1] || googleData.weekdayDescriptions[0];
  }
  const periods = googleData.periods;
  if (Array.isArray(periods) && periods.length) {
    if (periods.length === 1 && periods[0].open && !periods[0].close) {
      return `${dayName}: Open 24 hours`;
    }
    const gDay = dt.weekday % 7;
    const todays = periods.filter((p) => p.open?.day === gDay);
    if (!todays.length) return `${dayName}: Closed`;
    const fmt = (t) =>
      `${String(t.hour ?? 0).padStart(2, "0")}:${String(t.minute ?? 0).padStart(2, "0")}`;
    return `${dayName}: ${todays.map((p) => (p.close ? `${fmt(p.open)}–${fmt(p.close)}` : `${fmt(p.open)} (24h)`)).join(", ")}`;
  }
  return "";
}

/**
 * On-demand Google Places lookup for a single clicked map POI (even off-route).
 */
export async function lookupSingleGooglePlace(poi, signal) {
  const apiKey = import.meta.env.VITE_GOOGLE_MAPS_API_KEY;
  const name = safeName(poi?.p?.name).trim();
  if (!apiKey || !name || !poi?.coords) return null;
  const [lng, lat] = poi.coords;
  const cKey = cacheKeyForPlace(name, poi.coords);
  const savedHit = getPersistentCache().get(cKey);
  if (savedHit) return savedHit;

  const hit = textCache.get(cKey);
  if (hit !== undefined) return hit;
  if (Date.now() < textQuotaPauseUntil) return null;

  const isBigCampus = ["hospital", "large", "support"].includes(poi.displayGroup || poi.group);
  try {
    const res = await fetch(TEXT_ENDPOINT, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Goog-Api-Key": apiKey,
        "X-Goog-FieldMask": FIELD_MASK,
      },
      body: JSON.stringify({
        textQuery: name,
        regionCode: "IN",
        maxResultCount: 1,
        locationBias: {
          circle: {
            center: { latitude: lat, longitude: lng },
            radius: isBigCampus ? 280.0 : 150.0,
          },
        },
      }),
      signal: AbortSignal.any([signal, AbortSignal.timeout(10000)]),
    });
    if (res.status === 429) {
      textQuotaPauseUntil = Date.now() + 12000;
      return null;
    }
    if (!res.ok) return null;
    const data = await res.json();
    const match = data?.places?.[0];
    if (!match?.location) {
      textCache.set(cKey, null);
      return null;
    }
    const dist = metresBetween(poi.coords, [
      match.location.longitude,
      match.location.latitude,
    ]);
    if (dist > (isBigCampus ? 380 : 220)) {
      textCache.set(cKey, null);
      return null;
    }
    const gData = extractGoogleData(match);
    textCache.set(cKey, gData);
    savePersistentCache(cKey, gData);
    return gData;
  } catch {
    return null;
  }
}

function runUiKitSearch(kit, scratchHost, reqEl, signal, timeoutMs = 7000) {
  if (signal.aborted) return Promise.resolve([]);
  const searchEl = new kit.PlaceSearchElement({ selectable: false });
  return new Promise((resolve) => {
    const timer = setTimeout(() => finish([]), timeoutMs);
    const finish = (list) => {
      clearTimeout(timer);
      signal.removeEventListener("abort", onAbort);
      resolve(list || []);
    };
    const onAbort = () => finish([]);
    signal.addEventListener("abort", onAbort, { once: true });
    searchEl.addEventListener("gmp-load", () => finish(searchEl.places || []), {
      once: true,
      signal,
    });
    searchEl.addEventListener("gmp-error", () => finish([]), {
      once: true,
      signal,
    });
    const content = document.createElement("gmp-place-standard-content");
    searchEl.append(reqEl, content);
    scratchHost.replaceChildren(searchEl);
  });
}

/**
 * Fallback Google Places UI Kit compact opening-hours renderer directly inside a
 * map click popup when REST searchText has not cached/resolved the shop yet.
 */
export async function mountPopupGoogleHours(host, poi, signal) {
  if (!host || !poi?.p?.name || !poi?.coords) return false;
  let scratch = null;
  try {
    const kit = await loadPlaces();
    if (signal.aborted) return false;
    const center = { lat: poi.coords[1], lng: poi.coords[0] };
    const types = businessTypes(poi.p);

    // Keep inside visible popup host (zero-height clipped) so IntersectionObserver triggers Web Component requests
    scratch = document.createElement("div");
    scratch.style.cssText =
      "height:0;max-height:0;overflow:hidden;opacity:0.01;pointer-events:none;";
    host.append(scratch);

    let matched = null;

    // 1. Same exact-location + category match used by AutomaticBusiness ("View full details")
    if (types.length) {
      for (const radius of [120, 260]) {
        if (signal.aborted) break;
        const nearbyReq = new kit.PlaceNearbySearchRequestElement();
        Object.assign(nearbyReq, {
          locationRestriction: { center, radius },
          includedTypes: types.slice(0, 10),
          rankPreference: "DISTANCE",
          maxResultCount: 10,
        });
        const nearbyPlaces = await runUiKitSearch(kit, scratch, nearbyReq, signal);
        if (signal.aborted) break;
        let corroboration = [];
        if (nearbyPlaces.length && nearbyPlaces.some((v) => !v.displayName)) {
          const dy = radius / 111195;
          const dx = dy / Math.cos((center.lat * Math.PI) / 180);
          const corrReq = new kit.PlaceTextSearchRequestElement();
          Object.assign(corrReq, {
            textQuery: safeName(poi.p?.name).trim(),
            locationRestriction: {
              south: center.lat - dy,
              north: center.lat + dy,
              west: center.lng - dx,
              east: center.lng + dx,
            },
            maxResultCount: 6,
          });
          corroboration = await runUiKitSearch(kit, scratch, corrReq, signal);
        }
        if (nearbyPlaces.length) {
          const res = resolveGoogleBusinessMatch(
            poi.p,
            nearbyPlaces,
            center,
            radius,
            corroboration,
          );
          if (res.state === "matched") {
            matched = res.place;
            break;
          }
        }
      }
    }

    // 2. Fallback text search near the element's exact coordinates
    if (!matched && !signal.aborted) {
      const dy = 180 / 111195;
      const dx = dy / Math.cos((center.lat * Math.PI) / 180);
      const textReq = new kit.PlaceTextSearchRequestElement();
      Object.assign(textReq, {
        textQuery: safeName(poi.p?.name).trim(),
        locationRestriction: {
          south: center.lat - dy,
          north: center.lat + dy,
          west: center.lng - dx,
          east: center.lng + dx,
        },
        maxResultCount: 5,
      });
      const textPlaces = await runUiKitSearch(kit, scratch, textReq, signal);
      if (!signal.aborted && textPlaces.length) {
        if (types.length) {
          const res = resolveGoogleBusinessMatch(poi.p, textPlaces, center, 180, textPlaces);
          if (res.state === "matched") matched = res.place;
        }
        if (!matched) {
          matched =
            textPlaces.find(
              (pl) =>
                pl.displayName &&
                nameSimilarity(poi.p.name, pl.displayName) >= 0.38,
            ) || (textPlaces.length === 1 ? textPlaces[0] : null);
        }
      }
    }

    scratch.remove();
    scratch = null;
    if (signal.aborted || !matched) return false;

    const details = new kit.PlaceDetailsElement();
    const dReq = document.createElement("gmp-place-details-place-request");
    dReq.place = matched.id || matched;
    const oh = document.createElement("gmp-place-opening-hours");
    details.append(dReq, oh);
    host.replaceChildren(details);

    const detailsOk = await new Promise((resolve) => {
      const timer = setTimeout(() => resolve(false), 6000);
      const done = (ok) => {
        clearTimeout(timer);
        resolve(ok);
      };
      signal.addEventListener("abort", () => done(false), { once: true });
      details.addEventListener("gmp-load", () => done(true), {
        once: true,
        signal,
      });
      details.addEventListener("gmp-error", () => done(false), {
        once: true,
        signal,
      });
    });

    if (!detailsOk || signal.aborted) {
      host.replaceChildren();
      return false;
    }
    return true;
  } catch {
    return false;
  } finally {
    scratch?.remove();
  }
}

const googleAcCache = new Map();
const googlePlaceCoordCache = new Map();
let googleAutocompleteBlockedUntil = 0;

/**
 * Queries Google Places API (New) Autocomplete biased to `bias` (~35 km circle)
 * for Google Maps-grade matching of colleges, abbreviations, businesses, and local places.
 */
export async function searchGoogleAutocomplete(
  query,
  bias = [77.5946, 12.9716],
  signal,
) {
  const key = import.meta.env?.VITE_GOOGLE_MAPS_API_KEY;
  const clean = String(query || "").trim();
  if (!key || clean.length < 2 || Date.now() < googleAutocompleteBlockedUntil) {
    return [];
  }

  const center =
    Array.isArray(bias) && bias.length >= 2 ? bias : [77.5946, 12.9716];
  const cacheKey = `${clean.toLowerCase()}|${center[0].toFixed(2)},${center[1].toFixed(2)}`;
  const hit = googleAcCache.get(cacheKey);
  if (hit && Date.now() - hit.ts < 300000) {
    return hit.items;
  }

  try {
    const res = await fetch("https://places.googleapis.com/v1/places:autocomplete", {
      method: "POST",
      signal,
      headers: {
        "Content-Type": "application/json",
        "X-Goog-Api-Key": key,
      },
      body: JSON.stringify({
        input: clean,
        origin: { latitude: center[1], longitude: center[0] },
        locationBias: {
          circle: {
            center: { latitude: center[1], longitude: center[0] },
            radius: 35000,
          },
        },
        includedRegionCodes: ["in"],
        languageCode: "en",
      }),
    });
    if (res.status === 429) {
      googleAutocompleteBlockedUntil = Date.now() + 15 * 60000;
      return [];
    }
    if (!res.ok) return [];
    const data = await res.json();
    const items = (data?.suggestions || [])
      .map((s) => s?.placePrediction)
      .filter((p) => p?.placeId && p?.text?.text)
      .slice(0, 6)
      .map((p) => {
        const fullText = p.text.text;
        const mainText =
          p.structuredFormat?.mainText?.text || fullText.split(",")[0].trim();
        const secondaryText =
          p.structuredFormat?.secondaryText?.text ||
          fullText.replace(/^[^,]+,\s*/, "");
        const distM = Number.isFinite(p.distanceMeters)
          ? Math.round(p.distanceMeters)
          : null;
        const rawType = (p.types || []).find(
          (t) => !["point_of_interest", "establishment", "geocode"].includes(t),
        );
        return {
          label: fullText,
          placeId: p.placeId,
          coords: googlePlaceCoordCache.get(p.placeId)?.coords || null,
          distanceM: distM,
          source: "Google Maps",
          feature: {
            properties: {
              place_id: `gp:${p.placeId}`,
              address_line1: mainText,
              address_line2: secondaryText,
              result_type: rawType ? rawType.replace(/_/g, " ") : "Google Maps",
              formatted: fullText,
            },
          },
        };
      });

    if (googleAcCache.size >= 120) {
      googleAcCache.delete(googleAcCache.keys().next().value);
    }
    googleAcCache.set(cacheKey, { ts: Date.now(), items });
    return items;
  } catch (err) {
    if (err?.name === "AbortError") throw err;
    return [];
  }
}

/**
 * Resolves exact [lng, lat] coordinates for a selected Google Places Autocomplete
 * prediction using minimal Place Details field mask (`location,formattedAddress,displayName`).
 */
export async function fetchGooglePlaceCoords(placeId, signal) {
  if (!placeId) return null;
  const cached = googlePlaceCoordCache.get(placeId);
  if (cached) return cached;

  const key = import.meta.env?.VITE_GOOGLE_MAPS_API_KEY;
  if (!key || Date.now() < googleAutocompleteBlockedUntil) return null;

  try {
    const res = await fetch(
      `https://places.googleapis.com/v1/places/${encodeURIComponent(placeId)}`,
      {
        signal,
        headers: {
          "X-Goog-Api-Key": key,
          "X-Goog-FieldMask": "id,displayName,formattedAddress,location",
        },
      },
    );
    if (res.status === 429) {
      googleAutocompleteBlockedUntil = Date.now() + 15 * 60000;
      return null;
    }
    if (!res.ok) return null;
    const data = await res.json();
    const lng = data?.location?.longitude;
    const lat = data?.location?.latitude;
    if (!Number.isFinite(lng) || !Number.isFinite(lat)) return null;
    const resolved = {
      coords: [lng, lat],
      label:
        data?.displayName?.text && data?.formattedAddress
          ? `${data.displayName.text}, ${data.formattedAddress}`
          : data?.formattedAddress || data?.displayName?.text || "",
    };
    if (googlePlaceCoordCache.size >= 200) {
      googlePlaceCoordCache.delete(googlePlaceCoordCache.keys().next().value);
    }
    googlePlaceCoordCache.set(placeId, resolved);
    return resolved;
  } catch (err) {
    if (err?.name === "AbortError") throw err;
    return null;
  }
}
