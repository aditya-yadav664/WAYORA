import { validCoordinate } from "./geometry.js";

const OVERPASS_CACHE = new Map();
const OVP_STORAGE_KEY = "wayora_ovp_cache_v1";
const OVP_TTL_MS = 24 * 60 * 60 * 1000;
const OVERPASS_ENDPOINTS = [
  "https://overpass-api.de/api/interpreter",
  "https://overpass.private.coffee/api/interpreter",
  "https://overpass.kumi.systems/api/interpreter",
];

function readPersistentOvpCell(gridKey) {
  if (typeof localStorage === "undefined") return null;
  try {
    const all = JSON.parse(localStorage.getItem(OVP_STORAGE_KEY) || "{}");
    const entry = all?.[gridKey];
    if (!entry || !Array.isArray(entry.items) || Date.now() - Number(entry.ts || 0) > OVP_TTL_MS) {
      return null;
    }
    return entry;
  } catch {
    return null;
  }
}

function writePersistentOvpCell(gridKey, items) {
  if (typeof localStorage === "undefined" || !items?.length) return;
  try {
    const all = JSON.parse(localStorage.getItem(OVP_STORAGE_KEY) || "{}");
    all[gridKey] = { ts: Date.now(), items: items.slice(0, 320) };
    const keys = Object.keys(all);
    if (keys.length > 20) {
      keys.sort((a, b) => (all[a]?.ts || 0) - (all[b]?.ts || 0));
      for (let i = 0; i < keys.length - 20; i++) delete all[keys[i]];
    }
    localStorage.setItem(OVP_STORAGE_KEY, JSON.stringify(all));
  } catch {
    /* ignore storage quota */
  }
}

function classifyOsmTags(tags = {}) {
  const amenity = String(tags.amenity || "").toLowerCase();
  const shop = String(tags.shop || "").toLowerCase();
  const leisure = String(tags.leisure || "").toLowerCase();
  const tourism = String(tags.tourism || "").toLowerCase();

  if (amenity === "police" || amenity === "fire_station") {
    return { group: "support", displayGroup: "support", category: `service.${amenity}` };
  }
  if (amenity === "hospital") {
    return { group: "hospital", displayGroup: "hospital", category: "healthcare.hospital" };
  }
  if (amenity === "clinic" || amenity === "doctors" || amenity === "pharmacy" || shop === "chemist") {
    return {
      group: "clinic",
      displayGroup: "clinic",
      category: amenity === "pharmacy" || shop === "chemist" ? "healthcare.pharmacy" : "healthcare.clinic",
    };
  }
  if (amenity === "fuel" || amenity === "charging_station") {
    return { group: "fuel", displayGroup: "fuel", category: "service.vehicle.fuel" };
  }
  if (
    amenity === "place_of_worship" ||
    amenity === "school" ||
    amenity === "college" ||
    amenity === "university" ||
    amenity === "community_centre" ||
    amenity === "library" ||
    amenity === "cinema" ||
    amenity === "theatre" ||
    leisure === "park" ||
    leisure === "playground" ||
    leisure === "sports_centre" ||
    leisure === "fitness_centre" ||
    Boolean(tourism)
  ) {
    return {
      group: "landmark",
      displayGroup: "landmark",
      category: amenity === "place_of_worship" ? "religion" : leisure ? `leisure.${leisure}` : `education.${amenity || tourism || "landmark"}`,
    };
  }
  if (shop === "supermarket" || shop === "mall" || shop === "department_store") {
    return { group: "activity", displayGroup: "large", category: `commercial.${shop}` };
  }
  if (amenity === "restaurant" || amenity === "cafe" || amenity === "fast_food") {
    return { group: "activity", displayGroup: "food", category: `catering.${amenity}` };
  }
  return { group: "activity", displayGroup: "retail", category: shop ? `commercial.${shop}` : `service.${amenity || "shop"}` };
}

/**
 * Fetches essential OpenStreetMap POIs (police stations, hospitals, clinics,
 * pharmacies, fuel, supermarkets, shops, and cafes) via Overpass API with
 * per-grid caching so dense urban/suburban areas stay populated at zero API cost.
 */
export async function fetchOverpassEssentialsInBbox(bounds, signal) {
  if (!bounds) return [];
  const w = Number(bounds.west);
  const s = Number(bounds.south);
  const e = Number(bounds.east);
  const n = Number(bounds.north);
  if (![w, s, e, n].every(Number.isFinite)) return [];

  // Use a fixed 0.03° grid cell key so zooming in/out within the same area reuses cached POIs with zero re-fetch or rate-limit drops
  const cellW = Math.floor(((w + e) / 2) / 0.03) * 0.03;
  const cellS = Math.floor(((s + n) / 2) / 0.03) * 0.03;
  const cellE = cellW + 0.03;
  const cellN = cellS + 0.03;
  const gridKey = `${cellW.toFixed(3)},${cellS.toFixed(3)}`;
  const hit = OVERPASS_CACHE.get(gridKey) || readPersistentOvpCell(gridKey);
  if (hit && Date.now() - hit.ts < OVP_TTL_MS) {
    OVERPASS_CACHE.set(gridKey, hit);
    return hit.items.filter(
      (item) =>
        item.coords[0] >= w &&
        item.coords[0] <= e &&
        item.coords[1] >= s &&
        item.coords[1] <= n,
    );
  }

  const bbox = `${cellS.toFixed(4)},${cellW.toFixed(4)},${cellN.toFixed(4)},${cellE.toFixed(4)}`;
  const query = `[out:json][timeout:8];(
    node["amenity"~"^(police|fire_station|hospital|clinic|doctors|pharmacy|fuel|atm|bank|cafe|restaurant|fast_food|place_of_worship|school|college|university|community_centre|library|cinema|theatre)$"](${bbox});
    way["amenity"~"^(police|fire_station|hospital|clinic|place_of_worship|school|college|university)$"](${bbox});
    node["leisure"~"^(park|playground|sports_centre|fitness_centre)$"](${bbox});
    node["shop"~"^(supermarket|convenience|mall|department_store|chemist|bakery|grocery|electronics|general)$"](${bbox});
  );out center 350;`;

  for (const endpoint of OVERPASS_ENDPOINTS) {
    if (signal?.aborted) return [];
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 9500);
      const onAbort = () => controller.abort();
      signal?.addEventListener("abort", onAbort, { once: true });

      const res = await fetch(`${endpoint}?data=${encodeURIComponent(query)}`, {
        method: "GET",
        headers: {
          Accept: "application/json",
        },
        signal: controller.signal,
      }).finally(() => {
        clearTimeout(timeoutId);
        signal?.removeEventListener("abort", onAbort);
      });

      if (!res.ok) continue;
      const ctype = res.headers.get("content-type") || "";
      if (!ctype.includes("json")) continue;
      const json = await res.json();
      const elements = Array.isArray(json?.elements) ? json.elements : [];
      const items = [];
      const seenNames = new Map();
      for (const el of elements) {
        const lng = el.lon ?? el.center?.lon;
        const lat = el.lat ?? el.center?.lat;
        const coords = [Number(lng), Number(lat)];
        if (!validCoordinate(coords)) continue;
        const tags = el.tags || {};
        const name = tags.name || tags["name:en"] || tags.operator || tags.brand || "";
        if (!name && !tags.amenity) continue;
        const cleanKey = name.toLowerCase().replace(/[^a-z0-9]+/g, "");
        if (cleanKey.length >= 3) {
          const prevCoords = seenNames.get(cleanKey);
          if (
            prevCoords &&
            Math.hypot((prevCoords[1] - coords[1]) * 111195, (prevCoords[0] - coords[0]) * 108000) < 120
          ) {
            continue;
          }
          seenNames.set(cleanKey, coords);
        }
        const cls = classifyOsmTags(tags);
        items.push({
          id: `ovp:${el.type}:${el.id}`,
          name: name || String(tags.amenity || tags.shop || "Place").replace(/_/g, " "),
          coords,
          group: cls.group,
          displayGroup: cls.displayGroup,
          categories: [cls.category],
          hours: tags.opening_hours || null,
          source: "overpass_osm",
          address: tags["addr:street"] || tags["addr:full"] || "",
        });
      }
      if (OVERPASS_CACHE.size >= 40) OVERPASS_CACHE.delete(OVERPASS_CACHE.keys().next().value);
      OVERPASS_CACHE.set(gridKey, { ts: Date.now(), items });
      writePersistentOvpCell(gridKey, items);
      return items.filter(
        (item) =>
          item.coords[0] >= w &&
          item.coords[0] <= e &&
          item.coords[1] >= s &&
          item.coords[1] <= n,
      );
    } catch {
      /* try next Overpass mirror */
    }
  }
  return [];
}
