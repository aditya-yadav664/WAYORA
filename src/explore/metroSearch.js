import { DateTime } from "luxon";

let metroCachePromise = null;

const LINE_TIMETABLES = {
  "Purple Line": {
    corridor: "Whitefield (Kadugodi) ↔ Challaghatta",
    monday: { firstMin: 4 * 60 + 15, lastMin: 23 * 60 + 5, label: "4:15 AM – 11:05 PM" },
    tueSat: { firstMin: 5 * 60, lastMin: 23 * 60 + 5, label: "5:00 AM – 11:05 PM" },
    sunday: { firstMin: 7 * 60, lastMin: 23 * 60 + 5, label: "7:00 AM – 11:05 PM" },
    terminiNote: "Last train: Whitefield 10:45 PM · Challaghatta 11:05 PM",
  },
  "Green Line": {
    corridor: "Madavara ↔ Silk Institute",
    monday: { firstMin: 4 * 60 + 15, lastMin: 23 * 60 + 5, label: "4:15 AM – 11:05 PM" },
    tueSat: { firstMin: 5 * 60, lastMin: 23 * 60 + 5, label: "5:00 AM – 11:05 PM" },
    sunday: { firstMin: 7 * 60, lastMin: 23 * 60 + 5, label: "7:00 AM – 11:05 PM" },
    terminiNote: "Last train: Madavara 10:57 PM (Sun 11:00 PM) · Silk Institute 11:05 PM",
  },
  "Yellow Line": {
    corridor: "Rashtreeya Vidyalaya Road ↔ Bommasandra",
    monday: { firstMin: 5 * 60 + 5, lastMin: 23 * 60 + 55, label: "5:05 AM – 11:55 PM" },
    tueSat: { firstMin: 6 * 60, lastMin: 23 * 60 + 55, label: "6:00 AM – 11:55 PM" },
    sunday: { firstMin: 7 * 60, lastMin: 23 * 60 + 55, label: "7:00 AM – 11:55 PM" },
    terminiNote: "Last train: RV Road 11:55 PM · Bommasandra 10:42 PM",
  },
};

const ALIAS_RULES = [
  [/\bmysuru\b/g, "mysore"],
  [/\bs\.?\s*v\.?\s*road\b/g, "swami vivekananda road"],
  [/\bsv\b/g, "swami vivekananda"],
  [/\bm\.?\s*g\.?\s*road\b/g, "mahatma gandhi road"],
  [/\br\.?\s*v\.?\s*road\b/g, "rashtreeya vidyalaya road"],
  [/\bk\.?\s*r\.?\s*pura(m)?\b/g, "krishnarajapura"],
  [/\bj\.?\s*p\.?\s*nagar\b/g, "jayaprakash nagar"],
  [/\bbai?yappanahalli\b/g, "baiyappanahalli"],
  [/\bulsoor\b/g, "halasuru"],
  [/\bchickpet\b/g, "chickpete"],
  [/\byesh?wanth?pur\b/g, "yeshwantpur"],
  [/\bmajestic\b/g, "nadaprabhu kempegowda station majestic"],
  [/\bvidhana?\s*soudha\b/g, "dr b r ambedkar station vidhana soudha"],
  [/\bcubbon\s*park\b/g, "cubbon park"],
];

export function normalizeMetroQuery(text = "") {
  let s = String(text || "")
    .toLowerCase()
    .replace(/[^a-z0-9.\s]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  for (const [re, rep] of ALIAS_RULES) {
    s = s.replace(re, rep);
  }
  return s.replace(/\./g, " ").replace(/\s+/g, " ").trim();
}

function approxMetres(a, b) {
  const dLat = (a[1] - b[1]) * 111195;
  const dLng = (a[0] - b[0]) * 111195 * Math.cos(((a[1] + b[1]) * Math.PI) / 360);
  return Math.hypot(dLat, dLng);
}

function formatMinIst(m) {
  const h24 = Math.floor(m / 60) % 24;
  const min = m % 60;
  const ampm = h24 >= 12 ? "PM" : "AM";
  return `${h24 % 12 || 12}:${String(min).padStart(2, "0")} ${ampm}`;
}

/** Evaluates daily first & last BMRCL Namma Metro train timings for `station` in IST. */
export function evaluateMetroSchedule(station, passMillis = Date.now()) {
  if (!station) return null;
  const lines = Array.isArray(station.lines) && station.lines.length ? station.lines : ["Purple Line"];
  const dt = DateTime.fromMillis(
    Number.isFinite(passMillis) ? passMillis : Date.now(),
    { zone: "Asia/Kolkata" },
  );
  const weekday = dt.weekday; // 1 = Monday .. 7 = Sunday
  const dayKey = weekday === 1 ? "monday" : weekday === 7 ? "sunday" : "tueSat";
  const passMin = dt.hour * 60 + dt.minute;

  let firstMin = Infinity;
  let lastMin = -Infinity;
  const lineDetails = lines.map((lineName) => {
    const tbl = LINE_TIMETABLES[lineName] || LINE_TIMETABLES["Purple Line"];
    const today = tbl[dayKey];
    if (today.firstMin < firstMin) firstMin = today.firstMin;
    if (today.lastMin > lastMin) lastMin = today.lastMin;
    return {
      line: lineName,
      corridor: tbl.corridor,
      todayWindow: today.label,
      monday: tbl.monday.label,
      tueSat: tbl.tueSat.label,
      sunday: tbl.sunday.label,
      terminiNote: tbl.terminiNote,
    };
  });

  const primary = lineDetails[0];
  return {
    stationName: station.name,
    coords: station.coords,
    formatted: station.formatted,
    lines,
    lineSummary: lines.join(" + "),
    todayDay: dt.toFormat("cccc"),
    todayFirst: formatMinIst(firstMin),
    todayLast: formatMinIst(lastMin),
    todayWindow: `${formatMinIst(firstMin)} – ${formatMinIst(lastMin)}`,
    activeAtPass: passMin >= firstMin && passMin <= lastMin,
    frequency: "Peak: 5–8 min · Off-peak: 10–15 min",
    interchangeNote:
      station.name.includes("Majestic")
        ? "Majestic interchange holds connecting last trains till ~11:25 PM."
        : "",
    dailyTimings: {
      monday: primary.monday,
      tueSat: primary.tueSat,
      sunday: primary.sunday,
    },
    lineDetails,
  };
}

/** Loads bundled Bengaluru Namma Metro stations once into memory. */
export function loadMetroStations() {
  if (typeof window === "undefined" || typeof fetch === "undefined") {
    return Promise.resolve([]);
  }
  if (!metroCachePromise) {
    metroCachePromise = fetch("/data/blr/metro.json")
      .then((r) => (r.ok ? r.json() : []))
      .catch(() => []);
  }
  return metroCachePromise;
}

/** Looks up Namma Metro schedule near `coords` / `stationName` (within `maxDistM`, default 240 m). */
export async function lookupMetroSchedule(
  coords,
  stationName = "",
  passMillis = Date.now(),
  maxDistM = 240,
) {
  const stations = await loadMetroStations();
  if (!stations.length) return null;
  let best = null;
  let bestScore = -Infinity;
  const qNorm = normalizeMetroQuery(stationName).replace(/\b(metro|station|namma|parking|gate|entrance|roadside)\b/g, "").trim();

  const mentionsMetroExplicit = /\b(metro|subway|namma)\b/i.test(stationName);

  for (const s of stations) {
    const dist = Array.isArray(coords) && coords.length >= 2 ? approxMetres(coords, s.coords) : 999999;
    if (dist > maxDistM && !(mentionsMetroExplicit && dist <= 800 && qNorm && normalizeMetroQuery(s.name) === qNorm)) {
      continue;
    }
    const sNorm = normalizeMetroQuery(s.name);
    const nameMatch = qNorm && (sNorm === qNorm || sNorm.includes(qNorm) || qNorm.includes(sNorm)) ? 200 : 0;
    const score = nameMatch - dist;
    if (score > bestScore) {
      bestScore = score;
      best = { s, dist };
    }
  }
  if (!best) return null;
  const evalSched = evaluateMetroSchedule(best.s, passMillis);
  return { ...evalSched, distanceMetres: Math.round(best.dist) };
}

/** Finds nearest Namma Metro stations with full daily schedules sorted by distance. */
export async function findNearbyMetroSchedules({
  coords,
  stationQuery = "",
  radiusM = 5500,
  passMillis = Date.now(),
  limit = 5,
} = {}) {
  if (!Array.isArray(coords) || coords.length < 2) return [];
  const stations = await loadMetroStations();
  const q = normalizeMetroQuery(stationQuery).replace(/\b(metro|station|namma|nearest|closest)\b/g, "").trim();
  const hits = [];
  for (const s of stations) {
    const dist = approxMetres(coords, s.coords);
    if (dist > radiusM) continue;
    if (q && !normalizeMetroQuery(s.name).includes(q)) continue;
    hits.push({
      ...evaluateMetroSchedule(s, passMillis),
      distanceM: Math.round(dist),
    });
  }
  hits.sort((a, b) => a.distanceM - b.distanceM);
  return hits.slice(0, limit);
}

/**
 * Matches Bengaluru Namma Metro stations against user search text (handling common
 * abbreviations & spelling variants such as "mysuru road" and "sv road metro station").
 */
export function matchMetroStationsFromList(stations = [], text = "", bias = null, limit = 6) {
  const norm = normalizeMetroQuery(text);
  if (!norm || norm.length < 3 || !Array.isArray(stations) || !stations.length) return [];

  const mentionsMetro = /\b(metr?o?|namm?a?|subw\w*|stat(?:i(?:on?)?)?)\b/.test(norm);
  const STOP_PREFIXES = /^(?:namm?a?|metr?o?|stat(?:i(?:on?)?)?|subw\w*|stop|stand|parking|gate|exit|entrance|bengaluru|bangalore)$/;
  const coreTokens = norm
    .split(" ")
    .filter((w) => w && !STOP_PREFIXES.test(w));

  const formatEntry = (s) => ({
    label: /metro/i.test(s.name)
      ? s.formatted
      : `${s.name} Metro Station (Namma Metro · ${(s.lines || []).join("/") || "Metro"}), ${s.formatted.replace(/^[^,]+,\s*/, "")}`,
    coords: s.coords,
    name: s.name,
    lines: s.lines || [],
    formatted: s.formatted,
    isMetro: true,
    source: "Namma Metro",
    feature: {
      properties: {
        place_id: `metro:${s.name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`,
        address_line1: `${s.name} Metro Station`,
        address_line2: s.formatted,
        result_type: "subway station",
      },
    },
  });

  if (!coreTokens.length && mentionsMetro) {
    const center = Array.isArray(bias) && bias.length >= 2 ? bias : [77.5946, 12.9716];
    return [...stations]
      .map((s) => ({ s, dist: approxMetres(center, s.coords) }))
      .sort((a, b) => a.dist - b.dist)
      .slice(0, limit)
      .map(({ s }) => formatEntry(s));
  }

  if (!coreTokens.length) return [];
  const corePhrase = coreTokens.join(" ");

  const scored = [];
  for (const s of stations) {
    const normName = normalizeMetroQuery(s.name);
    const normFmt = normalizeMetroQuery(s.formatted || "");
    let score = 0;

    if (normName === corePhrase) score = 100;
    else if (normName.startsWith(corePhrase)) score = 90;
    else if (normName.includes(corePhrase) || (normName.length >= 4 && corePhrase.includes(normName))) score = 80;
    else {
      const matchedCount = coreTokens.filter((t) =>
        normName.includes(t) || (mentionsMetro && normFmt.includes(t)),
      ).length;
      const ratio = matchedCount / coreTokens.length;
      if (ratio >= 1) score = 70;
      else if (mentionsMetro && ratio >= 0.6) score = Math.round(ratio * 60);
    }

    if (score > 0) {
      const distBias =
        Array.isArray(bias) && bias.length >= 2 ? approxMetres(bias, s.coords) / 100000 : 0;
      scored.push({ s, rank: score - distBias });
    }
  }

  scored.sort((a, b) => b.rank - a.rank);
  return scored.slice(0, limit).map(({ s }) => formatEntry(s));
}

export async function searchLocalMetroStations(text, bias = null, limit = 6) {
  const stations = await loadMetroStations();
  return matchMetroStationsFromList(stations, text, bias, limit);
}

const LINE_TERMINALS = {
  "Purple Line": "Whitefield (Kadugodi)",
  "Green Line": "Madavara",
  "Yellow Line": "Rashtreeya Vidyalaya Road",
};

const LINE_COLORS = {
  "Purple Line": "#c084fc",
  "Green Line": "#4ade80",
  "Yellow Line": "#facc15",
};

function orderLineStations(stations, lineName) {
  const subset = stations.filter((s) => (s.lines || []).includes(lineName));
  if (subset.length < 2) return subset;
  const startName = LINE_TERMINALS[lineName];
  let curr = subset.find((s) => s.name === startName) || subset[0];
  const ordered = [curr];
  const used = new Set([curr.name]);
  while (ordered.length < subset.length) {
    let best = null;
    let bestD = Infinity;
    for (const cand of subset) {
      if (used.has(cand.name)) continue;
      const d = approxMetres(curr.coords, cand.coords);
      if (d < bestD) {
        bestD = d;
        best = cand;
      }
    }
    if (!best) break;
    ordered.push(best);
    used.add(best.name);
    curr = best;
  }
  return ordered;
}

/**
 * Traces the shortest station-by-station Namma Metro path between `stationA` and
 * `stationB` (direct on a shared line or via Majestic / RV Road interchanges).
 */
export function traceMetroPath(stations = [], stationA, stationB) {
  if (!stationA || !stationB || stationA.name === stationB.name || !stations.length) {
    return null;
  }

  const orderedByLine = {};
  for (const line of Object.keys(LINE_TERMINALS)) {
    orderedByLine[line] = orderLineStations(stations, line);
  }

  const sliceOnLine = (line, aName, bName) => {
    const seq = orderedByLine[line] || [];
    const ia = seq.findIndex((s) => s.name === aName);
    const ib = seq.findIndex((s) => s.name === bName);
    if (ia === -1 || ib === -1) return null;
    return ia <= ib ? seq.slice(ia, ib + 1) : seq.slice(ib, ia + 1).reverse();
  };

  // 1. Direct same-line connection
  const shared = (stationA.lines || []).filter((l) => (stationB.lines || []).includes(l));
  for (const line of shared) {
    const seg = sliceOnLine(line, stationA.name, stationB.name);
    if (seg && seg.length >= 2) {
      let distM = 0;
      for (let i = 1; i < seg.length; i++) distM += approxMetres(seg[i - 1].coords, seg[i].coords);
      return {
        stations: seg,
        coords: seg.map((s) => s.coords),
        linesUsed: [line],
        lineColor: LINE_COLORS[line] || "#c084fc",
        segments: [
          {
            line,
            color: LINE_COLORS[line] || "#c084fc",
            coords: seg.map((s) => s.coords),
          },
        ],
        interchange: null,
        stopCount: seg.length - 1,
        distanceM: Math.round(distM),
        rideMin: Math.max(3, Math.round((distM / 1000 / 34) * 60 + (seg.length - 1) * 0.6)),
      };
    }
  }

  // 2. 1-interchange connection (Majestic: Purple<->Green, RV Road: Green<->Yellow)
  const interchanges = stations.filter((s) => (s.lines || []).length > 1);
  let bestCombo = null;
  for (const hub of interchanges) {
    for (const l1 of stationA.lines || []) {
      if (!(hub.lines || []).includes(l1)) continue;
      for (const l2 of stationB.lines || []) {
        if (!(hub.lines || []).includes(l2)) continue;
        const p1 = sliceOnLine(l1, stationA.name, hub.name);
        const p2 = sliceOnLine(l2, hub.name, stationB.name);
        if (!p1 || !p2) continue;
        const combined = [...p1, ...p2.slice(1)];
        let distM = 0;
        for (let i = 1; i < combined.length; i++) {
          distM += approxMetres(combined[i - 1].coords, combined[i].coords);
        }
        if (!bestCombo || distM < bestCombo.distanceM) {
          bestCombo = {
            stations: combined,
            coords: combined.map((s) => s.coords),
            linesUsed: [l1, l2],
            lineColor: LINE_COLORS[l1] || "#c084fc",
            segments: [
              {
                line: l1,
                color: LINE_COLORS[l1] || "#c084fc",
                coords: p1.map((s) => s.coords),
              },
              {
                line: l2,
                color: LINE_COLORS[l2] || "#c084fc",
                coords: p2.map((s) => s.coords),
              },
            ],
            interchange: hub.name,
            stopCount: combined.length - 1,
            distanceM: Math.round(distM),
            rideMin: Math.max(
              6,
              Math.round((distM / 1000 / 34) * 60 + (combined.length - 1) * 0.6 + 4),
            ),
          };
        }
      }
    }
  }
  return bestCombo;
}

/**
 * Finds the top Namma Metro station pairs connecting `from` and `to` (distinct
 * origin stations so feeder bus planners can compare nearby hubs like Indiranagar
 * vs Baiyappanahalli) along with schedule status at `passMillis`.
 */
export async function findMetroCorridors(from, to, passMillis = Date.now(), limit = 8) {
  if (!Array.isArray(from) || !Array.isArray(to)) return [];
  const stations = await loadMetroStations();
  if (!stations.length) return [];

  const nearestFrom = [...stations]
    .map((s) => ({ s, distM: approxMetres(from, s.coords) }))
    .sort((a, b) => a.distM - b.distM)
    .slice(0, 10);
  const nearestToAll = [...stations]
    .map((s) => ({ s, distM: approxMetres(to, s.coords) }))
    .sort((a, b) => a.distM - b.distM);
  const minDestM = nearestToAll[0]?.distM ?? Infinity;
  // Include top destination stations within ~1500m of closest station so high-frequency hubs
  // and direct-line options are always compared
  const nearestTo = nearestToAll
    .filter((b, idx) => idx === 0 || b.distM <= minDestM + 1500)
    .slice(0, 5);

  const pairs = [];
  const seenPairs = new Set();
  for (const a of nearestFrom) {
    for (const b of nearestTo) {
      if (a.s.name === b.s.name) continue;
      const pk = `${a.s.name}|${b.s.name}`;
      if (seenPairs.has(pk)) continue;
      seenPairs.add(pk);
      const path = traceMetroPath(stations, a.s, b.s);
      if (!path || path.distanceM < 500) continue;
      // Score forward progress (path distance) + exit closeness + access distance
      const score =
        b.distM * 2.1 +
        a.distM * 0.45 +
        (path.interchange ? 750 : 0) +
        path.distanceM * 0.48;
      pairs.push({
        stationA: a.s,
        stationB: b.s,
        walkFromOriginM: Math.round(a.distM),
        walkToDestM: Math.round(b.distM),
        path,
        schedule: evaluateMetroSchedule(a.s, passMillis),
        score,
      });
    }
  }
  pairs.sort((a, b) => a.score - b.score);
  return pairs.slice(0, limit);
}

/**
 * Finds the closest Namma Metro station pair connecting `from` and `to`.
 */
export async function findMetroCorridor(from, to, passMillis = Date.now()) {
  const corridors = await findMetroCorridors(from, to, passMillis, 1);
  return corridors[0] || null;
}
