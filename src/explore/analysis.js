import OpeningHours from "opening_hours";
import { DateTime } from "luxon";
import { rules, weights } from "./config.js";
import { measure } from "./requests.js";
const hours = (p) =>
  typeof p.opening_hours === "string"
    ? p.opening_hours
    : typeof p.datasource?.raw?.opening_hours === "string"
      ? p.datasource.raw.opening_hours
      : "";
const evaluations = new WeakMap();
export const zone = "Asia/Kolkata";
export const clock = (ms) =>
  DateTime.fromMillis(ms, { zone }).toFormat("dd LLL, HH:mm");
function passingSeconds(r, progress) {
  let remaining = progress * r.distance,
    seconds = 0;
  if (
    r.steps.length &&
    r.steps.every((s) => Number.isFinite(s.time) && Number.isFinite(s.distance))
  ) {
    for (const s of r.steps) {
      if (s.distance > 0 && remaining <= s.distance)
        return seconds + (s.time * remaining) / s.distance;
      remaining -= s.distance;
      seconds += s.time;
    }
    return seconds;
  }
  return progress * r.time;
}
export function assessPlace(f, r, start) {
  const pass = start + 1000 * passingSeconds(r, f.progress);
  let status = f.detailFailed ? "Unable to verify" : "Opening hours not listed";
  const schedule = hours(f.p);
  const hoursSource = schedule
    ? typeof f.p.opening_hours === "string"
      ? "Geoapify"
      : "OpenStreetMap"
    : null;
  // The parser has no Indian holiday calendar. Holiday-dependent schedules stay unknown.
  const cached = evaluations.get(f.p);
  if (
    cached &&
    cached.pass === pass &&
    cached.schedule === schedule &&
    cached.failed === f.detailFailed
  )
    return { ...f, pass, schedule, hoursSource, status: cached.status };
  if (schedule && /\b(?:PH|SH)\b/.test(schedule)) status = "Unable to verify";
  else if (schedule) {
    try {
      const local = DateTime.fromMillis(pass, { zone });
      const wall = new Date(
        local.year,
        local.month - 1,
        local.day,
        local.hour,
        local.minute,
      );
      if (wall.getHours() !== local.hour || wall.getDate() !== local.day)
        throw Error("Unrepresentable wall time");
      const parser = new OpeningHours(schedule, {
        lat: f.coords[1],
        lon: f.coords[0],
        address: { country_code: "in", state: f.p.state },
      });
      status = parser.getUnknown(wall)
        ? "Unable to verify"
        : parser.getState(wall)
          ? "Listed open"
          : "Listed closed";
    } catch {
      status = "Unable to verify";
    }
  }
  evaluations.set(f.p, { pass, schedule, status, failed: f.detailFailed });
  return { ...f, pass, status, schedule, hoursSource };
}
function gap(places, total) {
  const positions = [
    0,
    ...places.map((f) => f.progress).sort((a, b) => a - b),
    1,
  ];
  return Math.max(
    ...positions.slice(1).map((n, i) => (n - positions[i]) * total),
  );
}
export function analyse(r, data, start) {
  const started = performance.now();
  const places = data.places.map((f) => assessPlace(f, r, start)),
    open = places.filter((p) => p.status === "Listed open"),
    known = places.filter((p) =>
      ["Listed open", "Listed closed"].includes(p.status),
    );
  const help = open.filter((p) =>
    ["clinic", "hospital", "support"].includes(p.group),
  );
  const km = r.distance / 1000,
    major = r.steps
      .filter(
        (s) =>
          rules.major.includes(s.road_class) && Number.isFinite(s.distance),
      )
      .reduce((n, s) => n + s.distance, 0);
  const classifiedDistance = r.steps
    .filter((s) => s.road_class && Number.isFinite(s.distance))
    .reduce((sum, s) => sum + s.distance, 0);
  const road =
    classifiedDistance >= r.distance * 0.95 && r.distance > 0
      ? Math.min(1, major / r.distance)
      : null;
  const turns = r.steps.some((s) => s.instruction?.type)
    ? r.steps.filter((s) =>
        /^(?:Slight|Sharp|Uturn|Ramp|Exit|Stay)?(?:Right|Left)$|^RoundaboutEnter$/i.test(
          s.instruction?.type || "",
        ),
      ).length
    : null;
  const activity = open.filter((p) => p.group === "activity").length,
    transport = open.filter((p) => p.group === "transport").length;
  const everydayOpen = open.filter((p) => p.group === "activity");
  const gapKnown =
    known.some((p) => p.group === "activity") &&
    !data.failed &&
    !data.unavailable?.includes("activity");
  const longest = gapKnown ? gap(everydayOpen, r.distance) : null,
    helpGap = gap(help, r.distance);
  const usable = !data.failed;
  const has = (g) =>
    usable &&
    !g.some((k) => data.unavailable?.includes(k)) &&
    known.some((p) => g.includes(p.group));
  const measures = [
    has(["activity"]) ? activity / km / rules.openPerKm : null,
    road,
    has(["clinic", "hospital", "support"])
      ? help.length / km / rules.helpPerKm
      : null,
    gapKnown ? 1 - longest / rules.gapMetres : null,
    turns === null ? null : 1 - turns / km / rules.turnsPerKm,
    has(["transport"]) ? transport / km / rules.transportPerKm : null,
  ];
  const components = weights.map(([name, max], i) => ({
    name,
    max,
    value:
      measures[i] === null ? null : Math.max(0, Math.min(1, measures[i])) * max,
  }));
  const available = components.filter((c) => c.value !== null),
    raw = available.reduce((n, c) => n + c.value, 0),
    possible = available.reduce((n, c) => n + c.max, 0);
  measure("scoring ms", performance.now() - started);
  return {
    ...r,
    analysisVersion: "osm-activity-v2",
    start,
    unavailable: data.unavailable,
    coverage: data.coverage,
    places,
    open,
    help,
    known,
    road,
    turns,
    activity,
    transport,
    longest,
    everydayOpen,
    majorRoadDistance: major,
    helpGap,
    components,
    raw,
    possible,
    score: possible === 90 ? Math.round((raw / 90) * 100) : null,
    ...{ issues: data.issues, failed: data.failed },
  };
}
