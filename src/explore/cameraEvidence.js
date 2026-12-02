import nearest from "@turf/nearest-point-on-line";
import { validCoordinate } from "./geometry.js";

const OVERPASS_ENDPOINTS = [
  "https://maps.mail.ru/osm/tools/overpass/api/interpreter",
  "https://overpass.private.coffee/api/interpreter",
  "https://overpass-api.de/api/interpreter",
];
const radiusKm = 0.06;
const overpassCache = new Map();
let localCamerasPromise = null;

function loadLocalCameras() {
  if (typeof window === "undefined" || typeof fetch === "undefined")
    return Promise.resolve([]);
  if (!localCamerasPromise) {
    localCamerasPromise = fetch("/data/blr/cameras.json")
      .then((r) => (r.ok ? r.json() : []))
      .catch(() => []);
  }
  return localCamerasPromise;
}

export function cameraEvidence(route, nodes, limitKm = radiusKm) {
  if (!route?.km || !route?.line?.coordinates?.length) {
    return {
      count: 0,
      sections: 1,
      occupied: 0,
      density: 0,
      spread: 0,
      index: 0,
      cameras: [],
    };
  }
  const sections = Math.max(1, Math.ceil(route.km / 0.5));
  const occupied = new Set();
  const seen = new Set();
  const cameras = [];

  for (const node of nodes) {
    const lon = node.lon ?? node.coords?.[0];
    const lat = node.lat ?? node.coords?.[1];
    const point = [lon, lat];
    if (seen.has(node.id) || !validCoordinate(point)) continue;
    const snap = nearest(route.line, point).properties;
    if (snap.dist > limitKm) continue;
    seen.add(node.id);
    const secIdx = Math.min(sections - 1, Math.floor(snap.location / 0.5));
    occupied.add(secIdx);
    cameras.push({
      id: node.id,
      coords: point,
      label: node.label || node.op || "Surveillance camera",
      zone: node.zone || "public",
      type: node.type || "camera",
      kind: node.kind || "mapped",
      metres: Math.round(snap.dist * 1000),
      progress: Math.max(0, Math.min(1, snap.location / route.km)),
    });
  }

  const count = seen.size;
  // Density saturates at one camera per 500 m of route.
  const density = Math.min(1, count / sections);
  const spread = occupied.size / sections;
  return {
    count,
    sections,
    occupied: occupied.size,
    density,
    spread,
    index: Math.round(100 * (0.6 * density + 0.4 * spread)),
    cameras,
  };
}

/**
 * Extract likely-monitored 24/7 hubs already present on the route
 * (police, ATMs/banks, metro/rail stations, fuel stations, malls).
 */
export function likelyMonitoredNodes(route) {
  if (!route?.places?.length) return [];
  const nodes = [];
  for (const p of route.places) {
    const cats = (p.p?.categories || []).join(" ").toLowerCase();
    const name = (p.p?.name || "").toLowerCase();
    const isProxy =
      p.group === "support" ||
      p.group === "fuel" ||
      p.group === "hospital" ||
      cats.includes("atm") ||
      cats.includes("bank") ||
      cats.includes("credit_union") ||
      cats.includes("subway") ||
      cats.includes("metro") ||
      cats.includes("shopping_mall") ||
      /\batm\b|\bmetro\b|\bpolice\b/.test(name);
    if (!isProxy) continue;
    nodes.push({
      id: "proxy:" + p.id,
      lon: p.coords[0],
      lat: p.coords[1],
      label: p.p?.name || "Monitored landmark",
      zone: p.group === "support" ? "police / support" : p.displayGroup,
      type: "likely-monitored",
      kind: "proxy",
    });
  }
  return nodes;
}

async function fetchOverpassCameras(boundsKey, signal) {
  const previous = overpassCache.get(boundsKey);
  if (previous && Date.now() - previous.time < 300000) return previous.nodes;

  const query = `[out:json][timeout:10];(node["man_made"="surveillance"](${boundsKey});way["man_made"="surveillance"](${boundsKey}););out center tags;`;
  for (const url of OVERPASS_ENDPOINTS) {
    try {
      const response = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
          Accept: "application/json",
        },
        body: new URLSearchParams({ data: query }),
        signal: AbortSignal.any([signal, AbortSignal.timeout(10000)]),
      });
      if (!response.ok) continue;
      const data = await response.json();
      if (data.remark || !Array.isArray(data.elements)) continue;
      const nodes = data.elements
        .map((e) => ({
          id: e.id,
          lon: e.lon ?? e.center?.lon,
          lat: e.lat ?? e.center?.lat,
          zone: e.tags?.["surveillance:zone"] || "",
          type: e.tags?.["camera:type"] || e.tags?.["surveillance:type"] || "camera",
          op: e.tags?.operator || "",
          kind: "mapped",
        }))
        .filter((n) => Number.isFinite(n.lon) && Number.isFinite(n.lat));
      if (overpassCache.size >= 12) overpassCache.delete(overpassCache.keys().next().value);
      overpassCache.set(boundsKey, { time: Date.now(), nodes });
      return nodes;
    } catch {
      if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
    }
  }
  return null;
}

export async function loadCameraEvidence(route, signal) {
  let west = 180,
    south = 90,
    east = -180,
    north = -90;
  for (const [lon, lat] of route.line.coordinates) {
    west = Math.min(west, lon);
    south = Math.min(south, lat);
    east = Math.max(east, lon);
    north = Math.max(north, lat);
  }
  const bounds = [
    Math.floor((south - 0.002) * 100) / 100,
    Math.floor((west - 0.002) * 100) / 100,
    Math.ceil((north + 0.002) * 100) / 100,
    Math.ceil((east + 0.002) * 100) / 100,
  ];

  // 1. Check local Bengaluru bundled CCTV export first
  const localNodes = await loadLocalCameras();
  const inBbox = localNodes.filter(
    (n) =>
      n.lat >= bounds[0] &&
      n.lat <= bounds[2] &&
      n.lon >= bounds[1] &&
      n.lon <= bounds[3],
  );

  let mappedNodes = inBbox;
  let source = inBbox.length ? "OpenStreetMap (Bengaluru cache)" : "OpenStreetMap";

  // 2. If not covered locally and area is small enough, try live Overpass
  if (!inBbox.length && bounds[2] - bounds[0] <= 0.15 && bounds[3] - bounds[1] <= 0.15) {
    const live = await fetchOverpassCameras(bounds.join(","), signal);
    if (live) {
      mappedNodes = live;
    } else {
      source = "Overpass unavailable (showing monitored hubs)";
    }
  }

  const mapped = cameraEvidence(route, mappedNodes, 0.06);
  const proxyNodes = likelyMonitoredNodes(route);
  const combined = cameraEvidence(route, [...mappedNodes, ...proxyNodes], 0.06);

  return {
    mapped,
    combined,
    source,
    ...mapped,
  };
}

/** Finds nearby Bengaluru mapped CCTV surveillance nodes within `radiusM` of `coords`. */
export async function findNearbyCameras(coords, radiusM = 600) {
  if (!Array.isArray(coords) || coords.length < 2) return [];
  const localNodes = await loadLocalCameras();
  const cosLat = Math.cos((coords[1] * Math.PI) / 180);
  const hits = [];
  for (const node of localNodes) {
    const lon = node.lon ?? node.coords?.[0];
    const lat = node.lat ?? node.coords?.[1];
    if (!Number.isFinite(lon) || !Number.isFinite(lat)) continue;
    const distM = Math.hypot((lat - coords[1]) * 111195, (lon - coords[0]) * 111195 * cosLat);
    if (distM <= radiusM) {
      hits.push({
        id: node.id,
        coords: [lon, lat],
        label: node.label || node.op || "Surveillance camera",
        zone: node.zone || "public",
        type: node.type || "camera",
        distanceM: Math.round(distM),
      });
    }
  }
  hits.sort((a, b) => a.distanceM - b.distanceM);
  return hits;
}
