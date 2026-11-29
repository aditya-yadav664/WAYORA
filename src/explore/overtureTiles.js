import nearest from "@turf/nearest-point-on-line";

let manifestPromise = null;
const tileCache = new Map();

function loadManifest() {
  if (typeof window === "undefined" || typeof fetch === "undefined")
    return Promise.resolve(null);
  if (!manifestPromise) {
    manifestPromise = fetch("/data/blr/manifest.json")
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null);
  }
  return manifestPromise;
}

async function loadTile(key, signal) {
  if (tileCache.has(key)) return tileCache.get(key);
  try {
    const res = await fetch(`/data/blr/${key}.json`, { signal });
    if (!res.ok) return [];
    const data = await res.json();
    if (tileCache.size >= 40) tileCache.delete(tileCache.keys().next().value);
    tileCache.set(key, data);
    return data;
  } catch {
    return [];
  }
}

function rowToPlace(row, route) {
  const [id, name, category, displayGroup, group, address, lng, lat] = row;
  const coords = [lng, lat];
  let metres = 0;
  let progress = 0;
  if (route?.line && route?.km > 0) {
    const snap = nearest(route.line, coords).properties;
    metres = snap.dist * 1000;
    progress = Math.max(0, Math.min(1, snap.location / route.km));
  }
  return {
    id,
    sourceId: id,
    sourceProvider: "Overture Maps",
    p: {
      name,
      formatted: address,
      categories: category ? [category] : [],
      lon: lng,
      lat,
    },
    coords,
    group,
    displayGroup,
    metres,
    progress,
  };
}

function tileKeysForBounds(bounds, manifest) {
  if (!manifest?.tileDeg || !manifest?.tiles?.length) return [];
  const available = new Set(manifest.tiles);
  const d = manifest.tileDeg;
  const minX = Math.floor(bounds.west / d);
  const maxX = Math.floor(bounds.east / d);
  const minY = Math.floor(bounds.south / d);
  const maxY = Math.floor(bounds.north / d);
  const keys = [];
  for (let x = minX; x <= maxX; x++) {
    for (let y = minY; y <= maxY; y++) {
      const k = `${x}_${y}`;
      if (available.has(k)) keys.push(k);
    }
  }
  return keys;
}

export async function fetchLocalOvertureInBbox(bounds, signal) {
  const manifest = await loadManifest();
  const keys = tileKeysForBounds(bounds, manifest);
  if (!keys.length) return [];
  const tiles = await Promise.all(keys.map((k) => loadTile(k, signal)));
  const out = [];
  for (const items of tiles) {
    for (const row of items) {
      const lng = row[6];
      const lat = row[7];
      if (
        lng >= bounds.west &&
        lng <= bounds.east &&
        lat >= bounds.south &&
        lat <= bounds.north
      ) {
        out.push(rowToPlace(row, null));
      }
    }
  }
  return out;
}

export async function fetchLocalOvertureAlongRoute(route, width, signal) {
  if (!route?.line?.coordinates?.length) return [];
  const manifest = await loadManifest();
  if (!manifest) return [];

  let west = Infinity,
    south = Infinity,
    east = -Infinity,
    north = -Infinity;
  for (const [lng, lat] of route.line.coordinates) {
    if (lng < west) west = lng;
    if (lng > east) east = lng;
    if (lat < south) south = lat;
    if (lat > north) north = lat;
  }
  const pad = Math.max(0.004, width / 111195);
  const bounds = {
    west: west - pad,
    south: south - pad,
    east: east + pad,
    north: north + pad,
  };
  const keys = tileKeysForBounds(bounds, manifest);
  if (!keys.length) return [];

  const tiles = await Promise.all(keys.map((k) => loadTile(k, signal)));
  const out = [];
  for (const items of tiles) {
    for (const row of items) {
      const lng = row[6];
      const lat = row[7];
      if (
        lng < bounds.west ||
        lng > bounds.east ||
        lat < bounds.south ||
        lat > bounds.north
      )
        continue;
      const place = rowToPlace(row, route);
      if (place.metres <= width) out.push(place);
    }
  }
  return out;
}
