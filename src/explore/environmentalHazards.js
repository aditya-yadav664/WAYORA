import { DateTime } from "luxon";
import { supabase } from "../supabase.js";
import { haversineMetres } from "./navigation.js";

export const HAZARD_TYPES = {
  waterlogging: { label: "Waterlogging / Flooding", color: "#38bdf8", short: "Flood" },
  pothole: { label: "Potholes", color: "#f59e0b", short: "Pothole" },
  road_excavation: { label: "Road Excavation", color: "#fb923c", short: "Excavation" },
  loose_gravel: { label: "Loose Gravel", color: "#facc15", short: "Gravel" },
  fallen_branch: { label: "Fallen Branches", color: "#a3e635", short: "Branch" },
  temporary_barricade: { label: "Temporary Barricades", color: "#f87171", short: "Barricade" },
  animal_encounter: { label: "Animal Encounters", color: "#c084fc", short: "Animal" },
  road_obstruction: { label: "Road Obstructions", color: "#ef4444", short: "Obstruction" },
};

export const SEVERITY_RANK = {
  low: 1,
  moderate: 2,
  high: 3,
  severe: 4,
};

export const VERIFICATION_LABELS = {
  reported: "Reported (unverified)",
  corroborated: "Corroborated",
  predicted: "Predicted screening",
  verified: "Verified",
  expired: "Expired",
  rejected: "Rejected",
};

const WEATHER_CACHE = new Map();
const ELEVATION_POINT_CACHE = new Map();
const ELEVATION_STORAGE_KEY = "wayora_elevation_point_cache_v1";
let lastElevationRequestAt = 0;

function roundKey(lon, lat, precision = 3) {
  return `${Number(lat).toFixed(precision)},${Number(lon).toFixed(precision)}`;
}

function loadPersistedElevation(key) {
  if (ELEVATION_POINT_CACHE.has(key)) return ELEVATION_POINT_CACHE.get(key);
  if (typeof localStorage === "undefined") return undefined;
  try {
    const store = JSON.parse(localStorage.getItem(ELEVATION_STORAGE_KEY) || "{}");
    const entry = store[key];
    if (entry && Number.isFinite(entry.elev) && Date.now() - (entry.ts || 0) < 90 * 86400 * 1000) {
      ELEVATION_POINT_CACHE.set(key, entry.elev);
      return entry.elev;
    }
  } catch {
    /* ignore */
  }
  return undefined;
}

function persistElevations(pairs) {
  if (!pairs.length) return;
  for (const [k, elev] of pairs) {
    ELEVATION_POINT_CACHE.set(k, elev);
  }
  if (typeof localStorage === "undefined") return;
  try {
    const store = JSON.parse(localStorage.getItem(ELEVATION_STORAGE_KEY) || "{}");
    const now = Date.now();
    for (const [k, elev] of pairs) {
      store[k] = { elev, ts: now };
    }
    // Keep cache compact (~800 entries max)
    const keys = Object.keys(store);
    if (keys.length > 800) {
      for (const oldKey of keys.slice(0, keys.length - 800)) {
        delete store[oldKey];
      }
    }
    localStorage.setItem(ELEVATION_STORAGE_KEY, JSON.stringify(store));
  } catch {
    /* ignore */
  }
}

export function describeWeatherCode(code) {
  if (code == null) return "Weather data unavailable";
  if (code === 0) return "Clear sky";
  if (code <= 3) return "Partly cloudy";
  if (code === 45 || code === 48) return "Fog / reduced visibility";
  if (code >= 51 && code <= 57) return "Drizzle";
  if (code >= 61 && code <= 67) return "Rain";
  if (code >= 80 && code <= 82) return "Rain showers";
  if (code >= 95) return "Thunderstorm";
  return "Cloudy";
}

function makeTimeoutSignal(timeoutMs, outerSignal) {
  const ac = new AbortController();
  const tid = setTimeout(() => ac.abort(new Error("timeout")), timeoutMs);
  if (outerSignal) {
    if (outerSignal.aborted) ac.abort(outerSignal.reason);
    else outerSignal.addEventListener("abort", () => ac.abort(outerSignal.reason), { once: true });
  }
  return { signal: ac.signal, cleanup: () => clearTimeout(tid) };
}

const WEATHERAPI_CACHE = new Map();

function mapWeatherApiCodeToWmo(code) {
  const c = Number(code) || 0;
  if (c === 1000) return 0; // Clear / Sunny
  if (c === 1003) return 2; // Partly cloudy
  if (c === 1006 || c === 1009) return 3; // Cloudy / Overcast
  if (c === 1030 || c === 1135 || c === 1147) return 45; // Mist / Fog
  if (c === 1063 || c === 1150 || c === 1153 || c === 1180 || c === 1183) return 51; // Drizzle / Light rain
  if (c === 1186 || c === 1189 || c === 1192 || c === 1195 || c === 1240 || c === 1243 || c === 1246) return 61; // Rain
  if (c === 1087 || c === 1273 || c === 1276 || c === 1279 || c === 1282) return 95; // Thunderstorm
  return 3;
}

async function fetchWeatherApiSegmentWeather(lon, lat, passMs, signal) {
  const apiKey = String(import.meta.env?.VITE_WEATHERAPI_KEY || "").trim();
  if (!apiKey) return null;
  const targetMs = passMs || Date.now();
  // Free WeatherAPI tier provides 3-day forecast; use Open-Meteo beyond ~2.8 days
  if (targetMs - Date.now() > 2.8 * 24 * 60 * 60 * 1000) return null;

  const cacheKey = `wapi_${roundKey(lon, lat, 2)}`;
  let data = WEATHERAPI_CACHE.get(cacheKey);
  if (!data || Date.now() - data.fetchedAt > 10 * 60 * 1000) {
    const url =
      `https://api.weatherapi.com/v1/forecast.json?key=${encodeURIComponent(apiKey)}` +
      `&q=${lat.toFixed(4)},${lon.toFixed(4)}&days=3&aqi=no&alerts=no`;
    const t = makeTimeoutSignal(6500, signal);
    let res;
    try {
      res = await fetch(url, { signal: t.signal });
    } finally {
      t.cleanup();
    }
    if (!res.ok) throw new Error(`WeatherAPI HTTP ${res.status}`);
    const json = await res.json();
    data = { fetchedAt: Date.now(), json };
    WEATHERAPI_CACHE.set(cacheKey, data);
  }

  const json = data.json;
  const days = Array.isArray(json?.forecast?.forecastday) ? json.forecast.forecastday : [];
  const allHours = [];
  for (const d of days) {
    for (const h of d?.hour || []) allHours.push({ ...h, _day: d?.day || null });
  }
  if (!allHours.length) return null;

  const targetDt = DateTime.fromMillis(targetMs, { zone: "Asia/Kolkata" }).startOf("hour");
  const targetStr = targetDt.toFormat("yyyy-LL-dd HH:00");
  let idx = allHours.findIndex((h) => h.time === targetStr);
  if (idx < 0) {
    const targetEpoch = targetMs / 1000;
    let bestDiff = Infinity;
    for (let i = 0; i < allHours.length; i++) {
      const diff = Math.abs(Number(allHours[i].time_epoch || 0) - targetEpoch);
      if (diff < bestDiff) {
        bestDiff = diff;
        idx = i;
      }
    }
    if (idx < 0) idx = 0;
  }

  const h = allHours[idx];
  const cur = json?.current || null;
  const isNearNow = Math.abs(targetMs - Date.now()) < 45 * 60 * 1000;
  const precipMm = Math.max(
    Number(h?.precip_mm ?? 0) || 0,
    isNearNow && cur ? Number(cur.precip_mm ?? 0) || 0 : 0,
  );
  const rawProb = h?.chance_of_rain != null ? Number(h.chance_of_rain) : null;
  let precipProbPct = rawProb != null && Number.isFinite(rawProb) ? Math.round(rawProb) : null;
  if (precipMm > 0 && (precipProbPct == null || precipProbPct < 50)) {
    precipProbPct = Math.max(precipProbPct || 0, 65);
  }

  let next3hProbPct = precipProbPct;
  for (let k = idx; k < Math.min(allHours.length, idx + 4); k++) {
    const p = Number(allHours[k]?.chance_of_rain);
    if (Number.isFinite(p)) {
      next3hProbPct = next3hProbPct == null ? Math.round(p) : Math.max(next3hProbPct, Math.round(p));
    }
  }
  const dayProb = Number(h?._day?.daily_chance_of_rain);
  const dailyMaxProbPct = Number.isFinite(dayProb) ? Math.round(dayProb) : null;

  const condObj = (isNearNow && cur?.condition) ? cur.condition : h?.condition;
  const wmoCode = mapWeatherApiCodeToWmo(condObj?.code);
  const tempC = isNearNow && cur?.temp_c != null ? cur.temp_c : h?.temp_c;
  const feelsLikeC = isNearNow && cur?.feelslike_c != null ? cur.feelslike_c : h?.feelslike_c;
  const windKmh = isNearNow && cur?.wind_kph != null ? cur.wind_kph : h?.wind_kph;
  const humidityPct = isNearNow && cur?.humidity != null ? cur.humidity : h?.humidity;

  return {
    timeIso: String(h?.time || targetStr).replace(" ", "T"),
    temperatureC: Number.isFinite(Number(tempC)) ? Math.round(Number(tempC)) : null,
    feelsLikeC: Number.isFinite(Number(feelsLikeC)) ? Math.round(Number(feelsLikeC)) : null,
    windKmh: Number.isFinite(Number(windKmh)) ? Math.round(Number(windKmh)) : null,
    humidityPct: Number.isFinite(Number(humidityPct)) ? Math.round(Number(humidityPct)) : null,
    precipitationMm: precipMm,
    precipProbPct,
    next3hProbPct,
    dailyMaxProbPct,
    weatherCode: wmoCode,
    condition: condObj?.text || describeWeatherCode(wmoCode),
    source: "WeatherAPI.com",
  };
}

/**
 * Fetches hyperlocal weather for a coordinate and evaluates it at `passMs` (IST).
 * Uses WeatherAPI.com when `VITE_WEATHERAPI_KEY` is configured (3-day window),
 * and falls back seamlessly to Open-Meteo.
 */
export async function fetchOpenMeteoSegmentWeather(lon, lat, passMs, signal) {
  if (!Number.isFinite(lon) || !Number.isFinite(lat)) return null;
  try {
    const wapi = await fetchWeatherApiSegmentWeather(lon, lat, passMs, signal);
    if (wapi) return wapi;
  } catch (err) {
    if (signal?.aborted) throw err;
    /* fall back to Open-Meteo */
  }
  const dt = DateTime.fromMillis(passMs || Date.now(), { zone: "Asia/Kolkata" });
  const cacheKey = `v3_${roundKey(lon, lat, 2)}_${dt.toFormat("yyyy-LL-dd")}`;

  let forecast = WEATHER_CACHE.get(cacheKey);
  if (!forecast || Date.now() - forecast.fetchedAt > 15 * 60 * 1000) {
    const url =
      `https://api.open-meteo.com/v1/forecast?latitude=${lat.toFixed(4)}&longitude=${lon.toFixed(4)}` +
      `&current=temperature_2m,apparent_temperature,precipitation,rain,showers,weather_code,wind_speed_10m` +
      `&hourly=temperature_2m,apparent_temperature,precipitation,rain,showers,precipitation_probability,weather_code,wind_speed_10m` +
      `&daily=precipitation_probability_max,precipitation_sum` +
      `&timezone=Asia%2FKolkata&forecast_days=7`;
    const t = makeTimeoutSignal(7000, signal);
    let res;
    try {
      res = await fetch(url, { signal: t.signal });
    } finally {
      t.cleanup();
    }
    if (!res.ok) throw new Error(`Open-Meteo HTTP ${res.status}`);
    const json = await res.json();
    forecast = {
      fetchedAt: Date.now(),
      hourly: json?.hourly || null,
      current: json?.current || null,
      daily: json?.daily || null,
    };
    WEATHER_CACHE.set(cacheKey, forecast);
  }

  return evaluateWeatherAtTime(forecast.hourly, passMs, forecast.current, forecast.daily);
}

export function evaluateWeatherAtTime(hourly, passMs, current = null, daily = null) {
  const times = hourly?.time;
  if (!Array.isArray(times) || !times.length) return null;
  const targetMs = passMs || Date.now();
  const targetDt = DateTime.fromMillis(targetMs, { zone: "Asia/Kolkata" }).startOf("hour");
  const targetHour = targetDt.toFormat("yyyy-LL-dd'T'HH:00");
  let idx = times.indexOf(targetHour);
  if (idx < 0) {
    // Find nearest available forecast hour instead of defaulting to midnight
    const targetMillis = targetDt.toMillis();
    let bestDiff = Infinity;
    for (let i = 0; i < times.length; i++) {
      const m = DateTime.fromISO(times[i], { zone: "Asia/Kolkata" }).toMillis();
      const diff = Math.abs(m - targetMillis);
      if (Number.isFinite(diff) && diff < bestDiff) {
        bestDiff = diff;
        idx = i;
      }
    }
    if (idx < 0) idx = 0;
  }

  const isNearNow = Math.abs(targetMs - Date.now()) < 45 * 60 * 1000;
  const rawPrecip = Number(hourly.precipitation?.[idx] ?? 0);
  const rawRain = Number(hourly.rain?.[idx] ?? 0) + Number(hourly.showers?.[idx] ?? 0);
  const curPrecip = isNearNow && current
    ? Math.max(
        Number(current.precipitation ?? 0) || 0,
        (Number(current.rain ?? 0) || 0) + (Number(current.showers ?? 0) || 0),
      )
    : 0;
  const precipitationMm = Math.max(
    Number.isFinite(rawPrecip) ? rawPrecip : 0,
    Number.isFinite(rawRain) ? rawRain : 0,
    curPrecip,
  );

  const rawProb = hourly.precipitation_probability?.[idx];
  let precipProbPct = rawProb != null && Number.isFinite(Number(rawProb)) ? Math.round(Number(rawProb)) : null;
  if (precipitationMm > 0 && (precipProbPct == null || precipProbPct < 50)) {
    precipProbPct = Math.max(precipProbPct || 0, 65);
  }

  let next3hProbPct = precipProbPct;
  for (let k = idx; k < Math.min(times.length, idx + 4); k++) {
    const p = hourly.precipitation_probability?.[k];
    if (p != null && Number.isFinite(Number(p))) {
      next3hProbPct = next3hProbPct == null ? Math.round(Number(p)) : Math.max(next3hProbPct, Math.round(Number(p)));
    }
  }
  const dayDate = targetDt.toFormat("yyyy-LL-dd");
  const dayIdx = Array.isArray(daily?.time) ? daily.time.indexOf(dayDate) : -1;
  const dailyMaxProbPct =
    dayIdx >= 0 && daily?.precipitation_probability_max?.[dayIdx] != null
      ? Math.round(Number(daily.precipitation_probability_max[dayIdx]))
      : null;

  const weatherCode = Number(
    (isNearNow && current?.weather_code != null ? current.weather_code : hourly.weather_code?.[idx]) ?? 0,
  );
  const tempC = isNearNow && current?.temperature_2m != null ? current.temperature_2m : hourly.temperature_2m?.[idx];
  const feelsLikeC =
    isNearNow && current?.apparent_temperature != null ? current.apparent_temperature : hourly.apparent_temperature?.[idx];
  const windKmh = isNearNow && current?.wind_speed_10m != null ? current.wind_speed_10m : hourly.wind_speed_10m?.[idx];
  return {
    timeIso: times[idx],
    temperatureC: Number.isFinite(Number(tempC)) ? Math.round(Number(tempC)) : null,
    feelsLikeC: Number.isFinite(Number(feelsLikeC)) ? Math.round(Number(feelsLikeC)) : null,
    windKmh: Number.isFinite(Number(windKmh)) ? Math.round(Number(windKmh)) : null,
    precipitationMm,
    precipProbPct,
    next3hProbPct,
    dailyMaxProbPct,
    weatherCode: Number.isFinite(weatherCode) ? weatherCode : 0,
    condition: describeWeatherCode(weatherCode),
  };
}

/**
 * RainViewer optional radar overlay — strictly uses `radar.past` frames ONLY,
 * never discontinued nowcast layers.
 */
export async function fetchRainViewerRadarFrame(signal) {
  const t = makeTimeoutSignal(6000, signal);
  let res;
  try {
    res = await fetch("https://api.rainviewer.com/public/weather-maps.json", {
      signal: t.signal,
    });
  } finally {
    t.cleanup();
  }
  if (!res.ok) throw new Error(`RainViewer HTTP ${res.status}`);
  const data = await res.json();
  const past = Array.isArray(data?.radar?.past) ? data.radar.past : [];
  if (!past.length || !data?.host) return null;
  const latest = past[past.length - 1];
  if (!latest?.path) return null;
  return {
    host: data.host,
    path: latest.path,
    timeUnix: latest.time,
    tileUrl: `${data.host}${latest.path}/256/{z}/{x}/{y}/2/1_1.png`,
  };
}

/**
 * Queries backend `environmental-proxy` for OpenTopography elevation samples,
 * reusing client cache and respecting throttling.
 */
export async function fetchRouteElevations(points, signal) {
  if (!Array.isArray(points) || !points.length) return [];
  const results = new Array(points.length).fill(null);
  const missing = [];

  for (let i = 0; i < points.length; i++) {
    const pt = points[i];
    if (!Array.isArray(pt) || pt.length < 2) continue;
    const cached = loadPersistedElevation(roundKey(pt[0], pt[1], 3));
    if (cached !== undefined) {
      results[i] = cached;
    } else {
      missing.push({ index: i, pt });
    }
  }

  if (!missing.length || !supabase) return results;

  // Throttle client requests to avoid redundant proxy calls during panning/sliders
  const now = Date.now();
  if (now - lastElevationRequestAt < 1200) {
    return results;
  }
  lastElevationRequestAt = now;

  try {
    const { data, error } = await supabase.functions.invoke("environmental-proxy", {
      body: { points: missing.map((m) => m.pt) },
      signal,
    });
    if (error || !Array.isArray(data?.elevations)) return results;

    const toPersist = [];
    for (let j = 0; j < missing.length; j++) {
      const val = data.elevations[j];
      if (Number.isFinite(val)) {
        const idx = missing[j].index;
        results[idx] = val;
        toPersist.push([roundKey(missing[j].pt[0], missing[j].pt[1], 3), val]);
      }
    }
    persistElevations(toPersist);
  } catch {
    /* graceful degradation when offline or Edge Function unlinked */
  }
  return results;
}

/**
 * Identifies low-lying terrain dips as flood-screening indicators ONLY
 * (explicitly not proof of flooding).
 */
export function detectLowLyingScreeningZones(points, elevations, weatherList = []) {
  if (!Array.isArray(points) || !Array.isArray(elevations) || points.length < 3) return [];
  const valid = elevations.filter((e) => Number.isFinite(e));
  if (valid.length < 3) return [];

  const sorted = [...valid].sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)];
  const zones = [];

  for (let i = 0; i < points.length; i++) {
    const elev = elevations[i];
    if (!Number.isFinite(elev)) continue;
    const prev = elevations[Math.max(0, i - 1)];
    const next = elevations[Math.min(elevations.length - 1, i + 1)];
    const localNeighbors = [prev, next].filter((v) => Number.isFinite(v));
    const localAvg = localNeighbors.length
      ? localNeighbors.reduce((s, v) => s + v, 0) / localNeighbors.length
      : median;
    const dipFromLocal = localAvg - elev;
    const dipFromMedian = median - elev;
    const maxDip = Math.max(dipFromLocal, dipFromMedian);

    if (maxDip >= 3.5) {
      const wx = weatherList[i] || null;
      const wetRisk =
        wx && (wx.precipitationMm >= 1.5 || wx.precipProbPct >= 55)
          ? "elevated"
          : "screening";
      zones.push({
        id: `flood-screen-${i}-${roundKey(points[i][0], points[i][1], 4)}`,
        coords: points[i],
        elevationM: elev,
        dipMetres: Math.round(maxDip * 10) / 10,
        precipitationMm: wx?.precipitationMm ?? 0,
        precipProbPct: wx?.precipProbPct ?? 0,
        wetRisk,
        verification_status: "predicted",
        source: `OpenTopography + ${wx?.source || "Open-Meteo"}`,
        disclaimer: "Elevation & rainfall screening indicator — not proof of flooding.",
      });
    }
  }
  return zones;
}

/**
 * Sample up to N evenly distributed coordinates along a route line with predicted passing times.
 */
export function sampleRoutePointsWithTimes(route, startMs = Date.now(), maxSamples = 8) {
  const coords = route?.line?.coordinates;
  if (!Array.isArray(coords) || coords.length < 2) return [];
  const count = Math.min(maxSamples, Math.max(3, Math.ceil((route.distance || 1000) / 800) + 1));
  const totalSec = Number(route.time) || 600;
  const samples = [];
  for (let i = 0; i < count; i++) {
    const frac = count === 1 ? 0 : i / (count - 1);
    const idx = Math.min(coords.length - 1, Math.round(frac * (coords.length - 1)));
    samples.push({
      coords: coords[idx],
      progress: frac,
      passMs: startMs + frac * totalSec * 1000,
    });
  }
  return samples;
}

export async function evaluateRouteWeatherAndElevation(route, startMs = Date.now(), signal) {
  const samples = sampleRoutePointsWithTimes(route, startMs, 7);
  if (!samples.length) {
    return { samples: [], floodScreeningZones: [], worstWeather: null };
  }

  const [weatherResults, elevations] = await Promise.all([
    Promise.all(
      samples.map((s) =>
        fetchOpenMeteoSegmentWeather(s.coords[0], s.coords[1], s.passMs, signal).catch(() => null),
      ),
    ),
    fetchRouteElevations(
      samples.map((s) => s.coords),
      signal,
    ),
  ]);

  const floodScreeningZones = detectLowLyingScreeningZones(
    samples.map((s) => s.coords),
    elevations,
    weatherResults,
  );

  let worstWeather = null;
  for (let i = 0; i < weatherResults.length; i++) {
    const w = weatherResults[i];
    if (!w) continue;
    if (
      !worstWeather ||
      w.precipitationMm > worstWeather.precipitationMm ||
      (w.precipitationMm === worstWeather.precipitationMm && w.precipProbPct > worstWeather.precipProbPct)
    ) {
      worstWeather = { ...w, passMs: samples[i].passMs };
    }
  }

  return {
    samples: samples.map((s, i) => ({
      ...s,
      weather: weatherResults[i] || null,
      elevationM: elevations[i] ?? null,
    })),
    floodScreeningZones,
    worstWeather,
  };
}

/**
 * Fetches active non-expired hazard observations from Supabase.
 */
export async function fetchActiveHazards(signal) {
  if (!supabase) return { rows: [], error: "Supabase not configured" };
  try {
    const nowIso = new Date().toISOString();
    let query = supabase
      .from("hazard_observations")
      .select("*")
      .neq("verification_status", "rejected")
      .neq("verification_status", "expired")
      .gt("expires_at", nowIso)
      .order("observed_at", { ascending: false })
      .limit(300);

    if (signal) query = query.abortSignal(AbortSignal.any([signal, AbortSignal.timeout(9000)]));
    const { data, error } = await query;
    if (error) {
      const msg = /schema cache|does not exist|404/i.test(error.message || "")
        ? "Hazard reporting table pending Supabase migration."
        : error.message;
      return { rows: [], error: msg };
    }
    return { rows: Array.isArray(data) ? data : [], error: "" };
  } catch (err) {
    return { rows: [], error: err?.message || "Could not load hazard observations" };
  }
}

export async function submitHazardObservation(payload) {
  if (!supabase) throw new Error("Sign in and Supabase configuration are required to submit hazards.");
  const { data, error } = await supabase.rpc("submit_hazard_observation", {
    p_hazard_type: payload.hazard_type,
    p_latitude: Number(payload.latitude),
    p_longitude: Number(payload.longitude),
    p_affected_modes: payload.affected_modes?.length
      ? payload.affected_modes
      : ["walk", "scooter", "car", "bus"],
    p_severity: payload.severity || "moderate",
    p_description: String(payload.description || "").trim(),
    p_image_ref: payload.image_ref || null,
    p_ttl_hours: Number(payload.ttl_hours) || 24,
  });
  if (error) throw new Error(error.message);
  return data;
}

export async function corroborateHazardObservation(observationId, vote = "confirm") {
  if (!supabase) throw new Error("Supabase not configured.");
  const { data, error } = await supabase.rpc("corroborate_hazard_observation", {
    p_observation_id: observationId,
    p_vote: vote,
  });
  if (error) throw new Error(error.message);
  return data;
}

export function normalizeTravelModeForHazard(mode) {
  const m = String(mode || "walk").toLowerCase();
  if (m === "motorcycle" || m === "two_wheeler" || m === "2 wheeler" || m === "scooter") {
    return "scooter";
  }
  if (m === "bus" || m === "transit") return "bus";
  if (m === "car" || m === "drive") return "car";
  return "walk";
}

function minDistanceToRouteLine(coords, lineCoords) {
  if (!Array.isArray(coords) || !Array.isArray(lineCoords) || !lineCoords.length) return Infinity;
  let minDist = Infinity;
  const step = Math.max(1, Math.floor(lineCoords.length / 80));
  for (let i = 0; i < lineCoords.length; i += step) {
    const d = haversineMetres(coords, lineCoords[i]);
    if (d < minDist) minDist = d;
  }
  return minDist;
}

/**
 * Matches active hazards + environmental screening to a route, deduplicates
 * same-incident clusters, applies mode-specific severity penalties, and builds explanations.
 */
export function matchHazardsToRoute({
  route,
  observations = [],
  weatherEval = null,
  mode = "walk",
  nowMs = Date.now(),
}) {
  const lineCoords = route?.line?.coordinates || [];
  const normalizedMode = normalizeTravelModeForHazard(mode);

  const active = observations.filter((obs) => {
    if (!obs || !Number.isFinite(obs.longitude) || !Number.isFinite(obs.latitude)) return false;
    if (obs.verification_status === "rejected" || obs.verification_status === "expired") return false;
    if (obs.expires_at && Date.parse(obs.expires_at) <= nowMs) return false;
    if (Array.isArray(obs.affected_modes) && obs.affected_modes.length > 0) {
      const normalizedAffected = obs.affected_modes.map(normalizeTravelModeForHazard);
      if (!normalizedAffected.includes(normalizedMode)) return false;
    }
    return true;
  });

  // Match to route within 65m and deduplicate by cluster_id (or proximity + type)
  const deduped = new Map();
  for (const obs of active) {
    const distM = minDistanceToRouteLine([obs.longitude, obs.latitude], lineCoords);
    if (distM > 65) continue;

    const clusterKey = obs.cluster_id
      ? `cluster:${obs.cluster_id}`
      : `${obs.hazard_type}:${Math.round(obs.latitude * 1500)}_${Math.round(obs.longitude * 1500)}`;

    const existing = deduped.get(clusterKey);
    const rankScore =
      (SEVERITY_RANK[obs.severity] || 2) * (Number(obs.confidence_score) || 0.5);
    if (!existing || rankScore > existing._rank) {
      deduped.set(clusterKey, { ...obs, distanceToRouteM: Math.round(distM), _rank: rankScore });
    }
  }

  const matchedHazards = [...deduped.values()];
  let hazardPenalty = 0;
  const explanations = [];
  let hasSevereVerifiedExclusion = false;

  for (const h of matchedHazards) {
    const sevWeight =
      h.severity === "severe" ? 9 : h.severity === "high" ? 5.5 : h.severity === "moderate" ? 3 : 1.5;
    const statusWeight =
      h.verification_status === "verified"
        ? 1.0
        : h.verification_status === "corroborated"
          ? 0.85
          : h.verification_status === "predicted"
            ? 0.55
            : 0.45;
    const confWeight = Math.max(0.25, Math.min(1, Number(h.confidence_score) || 0.5));
    const ageHours = h.observed_at
      ? Math.max(0, (nowMs - Date.parse(h.observed_at)) / 3600000)
      : 1;
    const freshnessWeight = Math.max(0.4, 1 - ageHours / 36);

    // Mode multiplier: two-wheelers & walkers feel potholes/waterlogging/excavation more severely
    let modeFactor = 1.0;
    if (normalizedMode === "scooter" && ["pothole", "loose_gravel", "waterlogging"].includes(h.hazard_type)) {
      modeFactor = 1.35;
    } else if (normalizedMode === "walk" && ["waterlogging", "fallen_branch", "animal_encounter"].includes(h.hazard_type)) {
      modeFactor = 1.25;
    }

    const penalty = Math.round(sevWeight * statusWeight * confWeight * freshnessWeight * modeFactor * 10) / 10;
    hazardPenalty += penalty;

    if (h.verification_status === "verified" && h.severity === "severe") {
      hasSevereVerifiedExclusion = true;
    }

    const label = HAZARD_TYPES[h.hazard_type]?.label || h.hazard_type;
    explanations.push(
      `${label} (${h.severity}, ${VERIFICATION_LABELS[h.verification_status] || h.verification_status}) within ${h.distanceToRouteM} m`,
    );
  }

  // Weather + Elevation flood screening penalty (moderate and strictly labeled as screening)
  const floodZones = weatherEval?.floodScreeningZones || [];
  const elevatedZones = floodZones.filter((z) => z.wetRisk === "elevated");
  if (elevatedZones.length > 0) {
    hazardPenalty += Math.min(5, elevatedZones.length * 2.5);
    explanations.push(
      `${elevatedZones.length} low-lying elevation dip(s) coincide with forecast rain (screening indicator)`,
    );
  } else if (weatherEval?.worstWeather?.precipitationMm >= 4) {
    hazardPenalty += 2;
    explanations.push(
      `Forecast rain (${weatherEval.worstWeather.precipitationMm.toFixed(1)} mm/h) at passing time`,
    );
  }

  return {
    matchedHazards,
    floodScreeningZones: floodZones,
    worstWeather: weatherEval?.worstWeather || null,
    hazardPenalty: Math.min(28, Math.round(hazardPenalty)),
    hasSevereVerifiedExclusion,
    explanations,
  };
}
