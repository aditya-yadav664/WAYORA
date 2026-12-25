import { loadThemePreference } from "../theme";
import { apiKey } from "./api";
import { loadFeatureSettings, resolveMapGraphicsPrefs } from "./featureSettings";

const STYLE_CACHE_KEY = "wayora_osm_bright_style_v1";
const STYLE_CACHE_TTL_MS = 12 * 60 * 60 * 1000;
let memoryStyleJson = null;

function isLowPowerMobileEnv() {
  if (typeof window === "undefined") return false;
  if (window.WayoraNative) return true;
  return window.innerWidth < 768 || /android|iphone|ipad|mobile/i.test(navigator.userAgent || "");
}

async function fetchBaseStyleJson(signal) {
  if (memoryStyleJson) {
    return structuredClone ? structuredClone(memoryStyleJson) : JSON.parse(JSON.stringify(memoryStyleJson));
  }
  try {
    const raw = localStorage.getItem(STYLE_CACHE_KEY);
    if (raw) {
      const cached = JSON.parse(raw);
      if (cached?.data?.layers && Date.now() - Number(cached.savedAt || 0) < STYLE_CACHE_TTL_MS) {
        memoryStyleJson = cached.data;
        return structuredClone ? structuredClone(memoryStyleJson) : JSON.parse(JSON.stringify(memoryStyleJson));
      }
    }
  } catch {
    /* ignore cache read error */
  }
  const res = await fetch(
    `https://maps.geoapify.com/v1/styles/osm-bright/style.json?apiKey=${apiKey}`,
    { signal: AbortSignal.any([signal, AbortSignal.timeout(18000)]) },
  );
  if (!res.ok) throw Error("Map style unavailable (" + res.status + ").");
  const json = await res.json();
  memoryStyleJson = json;
  try {
    localStorage.setItem(STYLE_CACHE_KEY, JSON.stringify({ savedAt: Date.now(), data: json }));
  } catch {
    /* storage full — keep in memory only */
  }
  return structuredClone ? structuredClone(json) : JSON.parse(JSON.stringify(json));
}

export async function mapStyle(signal, theme = loadThemePreference(), opts = {}) {
  if (!apiKey) throw Error("Set VITE_GEOAPIFY_API_KEY to load the map.");
  const isLight = theme === "light";
  const gfx = resolveMapGraphicsPrefs(opts.features ?? loadFeatureSettings());
  const allow3dBuildings =
    typeof opts.enable3dBuildings === "boolean" ? opts.enable3dBuildings : gfx.enable3dBuildings;
  const s = await fetchBaseStyleJson(signal);

  const colors = isLight
    ? {
        background: "#eef3f0",
        water: "#bae6fd",
        building: "#dfe7e3",
        landuse_residential: "#f1f5f3",
        landcover_wood: "#d4ebd9",
        landuse_park: "#d7eee0",
        highway_path: "#cbd5e1",
        highway_minor: "#ffffff",
        highway_major_casing: "#cbd5e1",
        highway_major_inner: "#ffffff",
        highway_major_subtle: "#e2e8f0",
        highway_motorway_casing: "#94a3b8",
        highway_motorway_inner: "#fef9c3",
        highway_motorway_subtle: "#e2e8f0",
        waterway: "#93c5fd",
      }
    : {
        // Neutral obsidian-charcoal dark palette (like Google Maps Dark / Uber Dark) — no heavy blue tint!
        background: "#111315",
        water: "#183344",
        building: "#202428",
        landuse_residential: "#16191c",
        landcover_wood: "#16241d",
        landuse_park: "#182920",
        landuse_grass: "#182920",
        landuse_pitch: "#1a2f24",
        landuse_cemetery: "#1a1f1d",
        landuse_hospital: "#221e20",
        landuse_school: "#1d2024",
        landuse_commercial: "#191c20",
        highway_path: "#3e454b",
        highway_minor: "#32383e",
        highway_minor_casing: "#0d0f11",
        highway_major_casing: "#0d0f11",
        highway_major_inner: "#4e565e",
        highway_major_subtle: "#3e454d",
        highway_motorway_casing: "#0b0d0f",
        highway_motorway_inner: "#6a7270",
        highway_motorway_subtle: "#525a58",
        waterway: "#1d3d52",
        aeroway: "#262b30",
      };

  let buildingSource = null;
  let buildingSourceLayer = null;
  let firstLabelLayerId = null;

  for (const l of s.layers) {
    l.paint ||= {};
    if (colors[l.id]) {
      l.paint[l.type + "-color"] = colors[l.id];
    } else if (!isLight) {
      // Neutral charcoal overrides for all remaining osm-bright layers
      if (l.type === "background") {
        l.paint["background-color"] = "#111315";
      } else if (l.type === "fill") {
        if (/water/i.test(l.id)) l.paint["fill-color"] = "#183344";
        else if (/park|wood|grass|forest|garden|pitch|scrub/i.test(l.id)) l.paint["fill-color"] = "#182920";
        else if (/building/i.test(l.id)) l.paint["fill-color"] = "#212529";
        else if (/hospital|school|stadium|commercial|residential|landuse|landcover/i.test(l.id)) {
          l.paint["fill-color"] = "#171a1d";
          l.paint["fill-opacity"] = 0.72;
        }
      } else if (l.type === "line" && /casing/i.test(l.id)) {
        l.paint["line-color"] = "#0d0f11";
      } else if (l.type === "line" && /motorway|trunk/i.test(l.id)) {
        l.paint["line-color"] = "#666e6c";
      } else if (l.type === "line" && /primary|secondary|highway_major/i.test(l.id)) {
        l.paint["line-color"] = "#4c545c";
      } else if (l.type === "line" && /tertiary|residential|service|minor|street|link|road/i.test(l.id)) {
        l.paint["line-color"] = "#30363c";
      } else if (l.type === "line" && /rail|transit/i.test(l.id)) {
        l.paint["line-color"] = "#43494f";
      } else if (l.type === "line" && /water|river|stream/i.test(l.id)) {
        l.paint["line-color"] = "#1d3d52";
      }
    }

    if (l.id === "building" || (!buildingSource && l.type === "fill" && /building/i.test(l.id))) {
      buildingSource = l.source || "default";
      buildingSourceLayer = l["source-layer"] || "building";
      l.paint["fill-outline-color"] = isLight
        ? "rgba(148, 163, 184, 0.42)"
        : "rgba(90, 98, 108, 0.34)";
    }

    if (l.id === "highway_path") {
      l.paint["line-width"] = [
        "interpolate",
        ["linear"],
        ["zoom"],
        13,
        0.9,
        15,
        1.6,
        17,
        2.6,
      ];
      l.paint["line-opacity"] = isLight ? 0.72 : 0.8;
    }

    if (l.id === "highway_minor") {
      l.paint["line-width"] = [
        "interpolate",
        ["linear"],
        ["zoom"],
        12,
        0.9,
        14,
        2.0,
        16,
        4.2,
        18,
        8.5,
      ];
    }

    if (l.type === "symbol" && l.layout?.["text-field"]) {
      if (!firstLabelLayerId && /highway_name|place_|poi/i.test(l.id)) {
        firstLabelLayerId = l.id;
      }
      // Slightly wider label padding on phones cuts MapLibre collision-detection work
      // during fast pans & zooms and keeps street names cleaner (like Google Maps).
      if (isLowPowerMobileEnv()) {
        l.layout["text-padding"] = Math.max(Number(l.layout["text-padding"] || 0), 8);
      }
      l.paint["text-color"] = isLight ? "#1e293b" : "#dde3e6";
      l.paint["text-halo-color"] = isLight ? "#ffffff" : "#111315";
      l.paint["text-halo-width"] = isLight ? 1.65 : 1.5;
    }
  }

  // Respect user's Map Settings toggle for 3D buildings (auto: ON on desktop, OFF on phones for smoothness)
  if (
    allow3dBuildings &&
    buildingSource &&
    buildingSourceLayer &&
    !s.layers.some((l) => l.id === "wayora-building-3d")
  ) {
    const extrusionLayer = {
      id: "wayora-building-3d",
      type: "fill-extrusion",
      source: buildingSource,
      "source-layer": buildingSourceLayer,
      minzoom: 14.5,
      paint: {
        "fill-extrusion-color": isLight ? "#d7e2dd" : "#25292e",
        "fill-extrusion-height": [
          "interpolate",
          ["linear"],
          ["zoom"],
          14.5,
          0,
          15.2,
          ["coalesce", ["get", "render_height"], 7],
        ],
        "fill-extrusion-base": ["coalesce", ["get", "render_min_height"], 0],
        "fill-extrusion-opacity": isLight ? 0.62 : 0.68,
      },
    };
    const insertIdx = firstLabelLayerId
      ? s.layers.findIndex((l) => l.id === firstLabelLayerId)
      : s.layers.length;
    if (insertIdx >= 0) {
      s.layers.splice(insertIdx, 0, extrusionLayer);
    } else {
      s.layers.push(extrusionLayer);
    }
  }
  return s;
}
