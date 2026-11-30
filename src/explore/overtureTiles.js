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
  const coords = route?.line?.coordinates;
  if (!coords?.length) return [];
  const manifest = await loadManifest();
  if (!manifest?.tileDeg || !manifest?.tiles?.length) return [];

  const d = manifest.tileDeg;
  const padDeg = Math.max(0.004, width / 111195);
  const available = new Set(manifest.tiles);
  const keySet = new Set();

  // Only load Overture tiles actually touched along the polyline segments (avoids loading
  // the entire city square bbox when a long route runs diagonally across Bengaluru)
  for (let i = 0; i < coords.length; i++) {
    const [lng, lat] = coords[i];
    for (const dl of [-padDeg, padDeg]) {
      for (const da of [-padDeg, padDeg]) {
        const k = `${Math.floor((lng + dl) / d)}_${Math.floor((lat + da) / d)}`;
        if (available.has(k)) keySet.add(k);
      }
    }
    if (i > 0) {
      const [pLng, pLat] = coords[i - 1];
      const segSpan = Math.max(Math.abs(lng - pLng), Math.abs(lat - pLat));
      if (segSpan > d * 0.5) {
        const steps = Math.ceil(segSpan / (d * 0.5));
        for (let s = 1; s < steps; s++) {
          const t = s / steps;
          const mLng = pLng + (lng - pLng) * t;
          const mLat = pLat + (lat - pLat) * t;
          const k = `${Math.floor(mLng / d)}_${Math.floor(mLat / d)}`;
          if (available.has(k)) keySet.add(k);
        }
      }
    }
  }

  const keys = [...keySet];
  if (!keys.length) return [];

  // Downsample polyline vertices (~400m max spacing) for ultra-fast pre-filtering
  const anchorStep = Math.max(1, Math.floor(coords.length / 80));
  const anchors = coords.filter(
    (_, idx) => idx === 0 || idx === coords.length - 1 || idx % anchorStep === 0,
  );
  const maxAnchorDistDeg = padDeg + 0.014; // generous ~1.5 km guard around sparse anchors

  const tiles = await Promise.all(keys.map((k) => loadTile(k, signal)));
  const out = [];
  for (const items of tiles) {
    if (signal?.aborted) break;
    for (const row of items) {
      const lng = row[6];
      const lat = row[7];
      // Fast O(anchors) bounding check before expensive Turf point-on-line
      let nearAnchor = false;
      for (let a = 0; a < anchors.length; a++) {
        if (
          Math.abs(lng - anchors[a][0]) <= maxAnchorDistDeg &&
          Math.abs(lat - anchors[a][1]) <= maxAnchorDistDeg
        ) {
          nearAnchor = true;
          break;
        }
      }
      if (!nearAnchor) continue;
      const place = rowToPlace(row, route);
      if (place.metres <= width) out.push(place);
    }
  }
  return out;
}
