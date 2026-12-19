import { loadThemePreference } from "../theme";
import { apiKey } from "./api";

export async function mapStyle(signal, theme = loadThemePreference()) {
  if (!apiKey) throw Error("Set VITE_GEOAPIFY_API_KEY to load the map.");
  const isLight = theme === "light";
  // Use Geoapify's osm-bright style schema for BOTH Light and Dark modes so both
  // get full OpenStreetMap urban detailing (stadium gates, park trails, ponds,
  // landmarks, auto stands, and building names) instead of sparse dark-matter.
  const res = await fetch(
    `https://maps.geoapify.com/v1/styles/osm-bright/style.json?apiKey=${apiKey}`,
    { signal: AbortSignal.any([signal, AbortSignal.timeout(18000)]) },
  );
  if (!res.ok) throw Error("Map style unavailable (" + res.status + ").");
  const s = await res.json();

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
        background: "#0b151c",
        water: "#143f4d",
        building: "#1f3039",
        landuse_residential: "#121f26",
        landcover_wood: "#183029",
        landuse_park: "#19332d",
        landuse_grass: "#19332d",
        landuse_pitch: "#1b3a33",
        landuse_cemetery: "#16262a",
        landuse_hospital: "#1f2730",
        landuse_school: "#1c2832",
        landuse_commercial: "#15232b",
        highway_path: "#526a73",
        highway_minor: "#4a5f68",
        highway_minor_casing: "#0f1a20",
        highway_major_casing: "#101b21",
        highway_major_inner: "#647a82",
        highway_major_subtle: "#4f646c",
        highway_motorway_casing: "#0e171d",
        highway_motorway_inner: "#7c918e",
        highway_motorway_subtle: "#637774",
        waterway: "#255062",
        aeroway: "#2c3f49",
      };

  let buildingSource = null;
  let buildingSourceLayer = null;
  let firstLabelLayerId = null;

  for (const l of s.layers) {
    l.paint ||= {};
    if (colors[l.id]) {
      l.paint[l.type + "-color"] = colors[l.id];
    } else if (!isLight) {
      // Darken any extra osm-bright fill/background/line layers not explicitly listed
      if (l.type === "background") {
        l.paint["background-color"] = "#0b151c";
      } else if (l.type === "fill") {
        if (/water/i.test(l.id)) l.paint["fill-color"] = "#143f4d";
        else if (/park|wood|grass|forest|garden|pitch|scrub/i.test(l.id)) l.paint["fill-color"] = "#19332d";
        else if (/building/i.test(l.id)) l.paint["fill-color"] = "#21323b";
        else if (/hospital|school|stadium|commercial|residential|landuse|landcover/i.test(l.id)) {
          l.paint["fill-color"] = "#142229";
          l.paint["fill-opacity"] = 0.72;
        }
      } else if (l.type === "line" && /casing/i.test(l.id)) {
        l.paint["line-color"] = "#0f1a20";
      } else if (l.type === "line" && /motorway|trunk/i.test(l.id)) {
        l.paint["line-color"] = "#5f7476";
      } else if (l.type === "line" && /primary|secondary|highway_major/i.test(l.id)) {
        l.paint["line-color"] = "#4f666f";
      } else if (l.type === "line" && /tertiary|residential|service|minor|street|link|road/i.test(l.id)) {
        l.paint["line-color"] = "#344750";
      } else if (l.type === "line" && /rail|transit/i.test(l.id)) {
        l.paint["line-color"] = "#455a64";
      } else if (l.type === "line" && /water|river|stream/i.test(l.id)) {
        l.paint["line-color"] = "#214b5c";
      }
    }

    if (l.id === "building" || (!buildingSource && l.type === "fill" && /building/i.test(l.id))) {
      buildingSource = l.source || "default";
      buildingSourceLayer = l["source-layer"] || "building";
      l.paint["fill-outline-color"] = isLight
        ? "rgba(148, 163, 184, 0.42)"
        : "rgba(86, 120, 134, 0.45)";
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
      l.paint["line-opacity"] = isLight ? 0.72 : 0.85;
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
      l.paint["text-color"] = isLight ? "#1e293b" : "#d4e3e3";
      l.paint["text-halo-color"] = isLight ? "#ffffff" : "#0e191f";
      l.paint["text-halo-width"] = isLight ? 1.65 : 1.5;
    }
  }

  // Add subtle 2.5D extruded building geometry at street zoom levels for clearer urban orientation
  if (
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
        "fill-extrusion-color": isLight ? "#d7e2dd" : "#21333c",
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
