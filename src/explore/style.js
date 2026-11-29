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
    background: "#0c171e",
    water: "#174452",
    building: "#283940",
    landuse_residential: "#18252c",
    landcover_wood: "#203b32",
    landuse_park: "#213b36",
    highway_path: "#475356",
    highway_minor: "#506067",
    highway_major_inner: "#718184",
    highway_motorway_inner: "#8b9692",
    waterway: "#285365",
  };
  for (const l of s.layers) {
    l.paint ||= {};
    if (colors[l.id]) l.paint[l.type + "-color"] = colors[l.id];
    if (l.type === "symbol" && l.layout?.["text-field"]) {
      l.paint["text-color"] = "#c1cece";
      l.paint["text-halo-color"] = "#19262a";
      l.paint["text-halo-width"] = 1.2;
    }
  }
  return s;
}
