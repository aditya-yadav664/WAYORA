let manifestPromise = null;
const tileCache = new Map();
const CDN_FALLBACK_ORIGIN =
  (typeof import.meta !== "undefined" && import.meta.env?.VITE_WAYORA_TILES_ORIGIN) ||
  "https://wayora.ai.studio";

function getRemoteTilesOrigin() {
  if (typeof window === "undefined") return "";
  const isNative = Boolean(window.WayoraNative);
  if (isNative) return CDN_FALLBACK_ORIGIN.replace(/\/$/, "");
  if (typeof import.meta !== "undefined" && import.meta.env?.VITE_WAYORA_TILES_ORIGIN) {
    return String(import.meta.env.VITE_WAYORA_TILES_ORIGIN).replace(/\/$/, "");
  }
  return "";
}

function loadManifest() {
  if (typeof window === "undefined" || typeof fetch === "undefined")
    return Promise.resolve(null);
  if (!manifestPromise) {
    const remoteBase = getRemoteTilesOrigin();
    manifestPromise = (async () => {
      // If a remote CDN origin is configured on native app, prefer its full manifest
      // when available so outer Greater Bengaluru tiles can stream on demand.
      if (remoteBase) {
        try {
          const remoteRes = await fetch(`${remoteBase}/data/blr/manifest.json`);
          if (remoteRes.ok) return await remoteRes.json();
        } catch {
          /* fall back to bundled local manifest */
        }
      }
      try {
        const res = await fetch("/data/blr/manifest.json");
        return res.ok ? await res.json() : null;
      } catch {
        return null;
      }
    })();
  }
  return manifestPromise;
}

async function loadTile(key, signal) {
  if (tileCache.has(key)) return tileCache.get(key);
  try {
    let res = await fetch(`/data/blr/${key}.json`, { signal });
    if (!res.ok) {
      const remoteBase = getRemoteTilesOrigin();
      if (remoteBase) {
        res = await fetch(`${remoteBase}/data/blr/${key}.json`, { signal });
      }
    }
    if (!res.ok) return [];
    const data = await res.json();
    if (tileCache.size >= 60) tileCache.delete(tileCache.keys().next().value);
    tileCache.set(key, data);
    return data;
  } catch {
    return [];
  }
}

function buildRouteSegments(coords) {
  if (!coords?.length) return { segs: [], totalM: 0 };
  const refLatRad = (coords[0][1] * Math.PI) / 180;
  const kx = 111195 * Math.cos(refLatRad);
  const ky = 111195;
  const segs = [];
  let accM = 0;

  for (let i = 0; i < coords.length - 1; i++) {
    const a = coords[i];
    const b = coords[i + 1];
    const dx = (b[0] - a[0]) * kx;
    const dy = (b[1] - a[1]) * ky;
    const lenM = Math.hypot(dx, dy);
    segs.push({
      ax: a[0],
      ay: a[1],
      dxM: dx,
      dyM: dy,
      len2M: lenM * lenM,
      lenM,
      startM: accM,
      minX: a[0] < b[0] ? a[0] : b[0],
      maxX: a[0] > b[0] ? a[0] : b[0],
      minY: a[1] < b[1] ? a[1] : b[1],
      maxY: a[1] > b[1] ? a[1] : b[1],
    });
    accM += lenM;
  }
  return { segs, kx, ky, totalM: accM };
}

function fastSnapToRoute(lng, lat, segInfo, padDeg, maxMetres) {
  const { segs, kx, ky, totalM } = segInfo;
  if (!segs.length || totalM <= 0) return null;
  let bestDist = Infinity;
  let bestAtM = 0;

  for (let i = 0; i < segs.length; i++) {
    const s = segs[i];
    if (
      lng < s.minX - padDeg ||
      lng > s.maxX + padDeg ||
      lat < s.minY - padDeg ||
      lat > s.maxY + padDeg
    ) {
      continue;
    }
    const px = (lng - s.ax) * kx;
    const py = (lat - s.ay) * ky;
    const t =
      s.len2M > 0
        ? Math.max(0, Math.min(1, (px * s.dxM + py * s.dyM) / s.len2M))
        : 0;
    const dist = Math.hypot(px - t * s.dxM, py - t * s.dyM);
    if (dist < bestDist) {
      bestDist = dist;
      bestAtM = s.startM + s.lenM * t;
    }
  }
  if (bestDist > maxMetres) return null;
  return {
    metres: bestDist,
    progress: Math.max(0, Math.min(1, bestAtM / totalM)),
  };
}

function rowToPlace(row, snap) {
  const [id, name, category, displayGroup, group, address, lng, lat] = row;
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
    coords: [lng, lat],
    group,
    displayGroup,
    metres: snap ? snap.metres : 0,
    progress: snap ? snap.progress : 0,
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
  const padDeg = Math.max(0.0035, (width + 40) / 111195);
  const available = new Set(manifest.tiles);
  const keySet = new Set();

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

  const segInfo = buildRouteSegments(coords);
  const tiles = await Promise.all(keys.map((k) => loadTile(k, signal)));
  const out = [];
  for (const items of tiles) {
    if (signal?.aborted) break;
    for (const row of items) {
      const snap = fastSnapToRoute(row[6], row[7], segInfo, padDeg, width);
      if (snap) out.push(rowToPlace(row, snap));
    }
  }
  return out;
}

function haversineApproxM(a, b) {
  const dLat = (a[1] - b[1]) * 111195;
  const dLng = (a[0] - b[0]) * 111195 * Math.cos(((a[1] + b[1]) * Math.PI) / 360);
  return Math.hypot(dLat, dLng);
}

/**
 * Searches Bengaluru local Overture POI tiles around `bias` for matching places,
 * colleges, shops, hospitals, apartments, and landmarks at zero API cost.
 */
export async function searchLocalOverturePlaces(
  query,
  bias = [77.5946, 12.9716],
  limit = 6,
  signal,
) {
  const q = String(query || "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (q.length < 2) return [];
  const manifest = await loadManifest();
  if (!manifest?.tileDeg || !manifest?.tiles?.length) return [];

  const center =
    Array.isArray(bias) && bias.length >= 2 ? bias : [77.5946, 12.9716];
  const radiusDeg = 0.055; // ~6.1 km radius around user/origin
  const keys = tileKeysForBounds(
    {
      west: center[0] - radiusDeg,
      east: center[0] + radiusDeg,
      south: center[1] - radiusDeg,
      north: center[1] + radiusDeg,
    },
    manifest,
  ).slice(0, 20);
  if (!keys.length) return [];

  const tiles = await Promise.all(keys.map((k) => loadTile(k, signal)));
  const tokens = q.split(" ").filter((t) => t.length >= 2);
  if (!tokens.length) return [];

  const seen = new Set();
  const scored = [];
  for (const rows of tiles) {
    if (signal?.aborted) break;
    for (const row of rows) {
      const [id, name, category, displayGroup, , address, lng, lat] = row;
      if (!name || seen.has(id)) continue;
      const nLower = name.toLowerCase();
      // Exclude duplicate Overture subway/metro station POIs (often misplaced by 0.6-13 km); canonical BMRCL stations come from metro.json
      if (
        (category === "subway_station" ||
          category === "train_station" ||
          /\b(metro station|namma metro)\b/i.test(nLower)) &&
        !/\b(hotel|oyo|townhouse|flagship|collection|inn|suites|workspace|bhive|santhe|parking|hospital|college)\b/i.test(
          nLower,
        ) &&
        /\bmetro\b/i.test(nLower)
      ) {
        continue;
      }
      const aLower = String(address || "").toLowerCase();
      const cLower = String(category || "").toLowerCase();
      const hay = `${nLower} ${aLower} ${cLower}`;

      let textScore = 0;
      if (nLower === q) textScore = 100;
      else if (nLower.startsWith(q)) textScore = 88;
      else if (nLower.includes(q)) textScore = 76;
      else if (tokens.every((t) => hay.includes(t))) textScore = 62;
      else continue;

      seen.add(id);
      const distM = haversineApproxM(center, [lng, lat]);
      const proxBonus = Math.max(0, 25 - distM / 350);
      const formatted = address ? `${name}, ${address}` : `${name}, Bengaluru`;
      scored.push({
        label: formatted,
        coords: [lng, lat],
        distanceM: Math.round(distM),
        source: "Local POI",
        feature: {
          properties: {
            place_id: id,
            address_line1: name,
            address_line2: address || "Bengaluru",
            result_type: displayGroup || category || "place",
            formatted,
          },
        },
        _score: textScore + proxBonus,
      });
    }
  }

  scored.sort((a, b) => b._score - a._score || a.distanceM - b.distanceM);
  return scored.slice(0, limit).map(({ _score, ...item }) => item);
}
