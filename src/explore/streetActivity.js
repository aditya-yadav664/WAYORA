import along from "@turf/along";
import lineSliceAlong from "@turf/line-slice-along";
export const activityConfig = {
  segmentKm: 0.18,
  minimumCoverage: 0.5,
  moderatePerKm: 3,
  morePerKm: 10,
};
const businessGroups = ["large", "retail", "food"];
export function streetSections(route) {
  if (!route?.km) return [];
  const count = Math.ceil(route.km / activityConfig.segmentKm),
    bins = Array.from({ length: count }, () => []);
  for (const place of route.places)
    bins[
      Math.max(0, Math.min(count - 1, Math.floor(place.progress * count)))
    ]?.push(place);
  return bins.map((places, i) => {
    const start = i / count,
      end = (i + 1) / count;
    const middle = along(route.line, ((start + end) * route.km) / 2);
    const { coordinates } = lineSliceAlong(
      route.line,
      start * route.km,
      end * route.km,
    ).geometry;
    const [lng, lat] = middle.geometry.coordinates,
      dx =
        (coordinates.at(-1)[0] - coordinates[0][0]) *
        Math.cos((lat * Math.PI) / 180),
      dy = coordinates.at(-1)[1] - coordinates[0][1];
    const direction =
      ((Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) % 4) + 4) % 4;
    const cell = [Math.round(lng * 1000), Math.round(lat * 1000), direction];
    const businesses = places.filter(
      (p) => businessGroups.includes(p.displayGroup) || p.group === "activity",
    );
    const open = businesses.filter((p) => p.status === "Listed open").length,
      closed = businesses.filter((p) => p.status === "Listed closed").length;
    const coverage = businesses.length
      ? (open + closed) / businesses.length
      : 0;
    const density = open / (route.km / count);
    const level =
      route.failed ||
      route.unavailable?.includes("activity") ||
      coverage < activityConfig.minimumCoverage
        ? "Incomplete information"
        : density >= activityConfig.morePerKm
          ? "More listed business activity"
          : density >= activityConfig.moderatePerKm
            ? "Moderate listed business activity"
            : "Fewer listed business activity indicators";
    return {
      index: i,
      start,
      end,
      places,
      geometry: { type: "LineString", coordinates },
      coords: middle.geometry.coordinates,
      cell,
      key: cell.join(":"),
      businesses: businesses.length,
      open,
      closed,
      unknown: businesses.length - open - closed,
      coverage,
      level,
      food: places.filter((p) => p.displayGroup === "food").length,
      retail: places.filter((p) => ["large", "retail"].includes(p.displayGroup))
        .length,
      transport: places.filter((p) => p.group === "transport").length,
      length: route.distance / count,
    };
  });
}
export function activePulse(rows, now = Date.now()) {
  return rows.filter(
    (row) =>
      Date.parse(row.expires_at) > now && [1, 2, 3].includes(row.activity),
  );
}
