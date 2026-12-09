import { apiKey } from "./api";
export async function mapStyle(signal) {
  if (!apiKey) throw Error("Set VITE_GEOAPIFY_API_KEY to load the map.");
  const res = await fetch(
    "https://maps.geoapify.com/v1/styles/dark-matter/style.json?apiKey=" +
      apiKey,
    { signal: AbortSignal.any([signal, AbortSignal.timeout(18000)]) },
  );
  if (!res.ok) throw Error("Map style unavailable (" + res.status + ").");
  const s = await res.json();
  const colors = {
    background: "#0b151c",
    water: "#143f4d",
    building: "#24363f",
    landuse_residential: "#15232a",
    landcover_wood: "#1d3830",
    landuse_park: "#1e3a34",
    highway_path: "#5e7680",
    highway_minor: "#5b6f78",
    highway_major_casing: "#162228",
    highway_major_inner: "#7c9195",
    highway_major_subtle: "#667b80",
    highway_motorway_casing: "#131e24",
    highway_motorway_inner: "#95a7a3",
    highway_motorway_subtle: "#7a8d8a",
    waterway: "#255062",
  };
  let buildingSource = null;
  let buildingSourceLayer = null;
  let firstLabelLayerId = null;

  for (const l of s.layers) {
    l.paint ||= {};
    if (colors[l.id]) l.paint[l.type + "-color"] = colors[l.id];

    if (l.id === "building") {
      buildingSource = l.source || "default";
      buildingSourceLayer = l["source-layer"] || "building";
      l.paint["fill-outline-color"] = "rgba(86, 120, 134, 0.45)";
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
      l.paint["line-opacity"] = 0.85;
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
      l.paint["text-color"] = "#cfdddd";
      l.paint["text-halo-color"] = "#101b20";
      l.paint["text-halo-width"] = 1.5;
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
        "fill-extrusion-color": "#21333c",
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
        "fill-extrusion-opacity": 0.68,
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
