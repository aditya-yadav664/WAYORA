import pointOnFeature from "@turf/point-on-feature";
export function validCoordinate(p) {
  return (
    Array.isArray(p) &&
    p.length >= 2 &&
    Number.isFinite(p[0]) &&
    Number.isFinite(p[1]) &&
    Math.abs(p[0]) <= 180 &&
    Math.abs(p[1]) <= 90 &&
    !(p[0] === 0 && p[1] === 0)
  );
}
export function representativePoint(g) {
  if (!g) return null;
  let p;
  try {
    if (g.type === "Point") p = g.coordinates;
    else if (["Polygon", "MultiPolygon"].includes(g.type))
      p = pointOnFeature(g).geometry.coordinates;
  } catch {
    return null;
  }
  return validCoordinate(p) ? p : null;
}
export function indiaCenter(p) {
  return validCoordinate(p) &&
    p[0] >= 67 &&
    p[0] <= 98 &&
    p[1] >= 6 &&
    p[1] <= 38
    ? { lng: p[0], lat: p[1] }
    : null;
}

/** @param {{longitude:number,latitude:number}} position */
export function browserCoordinate({ longitude, latitude }) {
  const point = [longitude, latitude];
  return validCoordinate(point) ? point : null;
}
