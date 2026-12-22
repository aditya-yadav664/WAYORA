import React, { useEffect, useMemo, useRef, useState } from "react";
import * as maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import workerURL from "maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url";
maplibregl.setWorkerUrl(workerURL);
import { mapStyle } from "./explore/style";
import { loadThemePreference, THEME_CHANGE_EVENT, useWayoraTheme } from "./theme";
import { reverse, resolveSearchItem, search as searchPlaces } from "./explore/api";
import {
  COMMUNITY_CATEGORIES,
  COOLDOWN_CATEGORIES,
  checkPostCooldown,
  classifyCommunityPost,
  recordPostCooldown,
  verifyPostTagWithGemini,
} from "./explore/communityTagging";
import { supabase } from "./supabase";
import {
  AlertTriangle,
  ArrowRight,
  CarFront,
  CheckCircle2,
  ChevronDown,
  Clock,
  CloudRain,
  LocateFixed,
  MapPin,
  MessageSquare,
  Mic,
  MicOff,
  Navigation,
  Plus,
  Radio,
  RotateCcw,
  Search,
  Send,
  ShieldCheck,
  Sparkles,
  ThumbsUp,
  Trash2,
  Users,
  Volume2,
  X,
} from "lucide-react";
import { DateTime } from "luxon";
import { CoRideModal } from "./explore/CoRideModal";
import {
  ACOUSTIC_BAND_COLORS,
  ACOUSTIC_BAND_LABELS,
  ACOUSTIC_CATEGORIES,
  TIME_WINDOW_LABELS,
  classifyActivityVisualBand,
  fetchAcousticObservations,
  hasNativeAcousticSensing,
  resolveAcousticTimeWindow,
  submitAggregatedAcousticObservation,
} from "./explore/acousticIntelligence";
import {
  HAZARD_TYPES,
  VERIFICATION_LABELS,
  corroborateHazardObservation,
  fetchActiveHazards,
  fetchOpenMeteoSegmentWeather,
  submitHazardObservation,
} from "./explore/environmentalHazards";
import {
  ANOMALY_LABELS,
  fetchCorroboratedRoadAnomalies,
} from "./explore/roadConditions";
import { GeminiVoiceAssistant } from "./explore/GeminiVoiceAssistant";
import { WavyDropMascot } from "./components/WavyDropMascot";
import {
  emitWavyState,
  openAskWavy,
  useGlobalWavyState,
} from "./lib/wavyStateBus";
import "./community-hub.css";

const CATEGORIES = ["All", ...COMMUNITY_CATEGORIES];
const ONE_HOUR_MS = 60 * 60 * 1000;
const LOCAL_LIVE_GPS_KEY = "wayora_live_gps_v1";
const LOCAL_COOLDOWN_KEY = "wayora_crowd_cooldown_v1";
const LOCAL_ACOUSTIC_KEY = "wayora_comm_acoustic_v1";
const LOCAL_HAZARDS_KEY = "wayora_comm_hazards_v1";
const DURATION_OPTIONS = [
  { mins: 30, label: "30 mins" },
  { mins: 60, label: "1 hour (60 mins)" },
  { mins: 90, label: "1 hr 30 mins" },
  { mins: 120, label: "2 hours" },
  { mins: 150, label: "2 hr 30 mins" },
  { mins: 180, label: "3 hours" },
  { mins: 240, label: "4 hours" },
];

function escapeHtml(raw = "") {
  return String(raw)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

const SEED_PRESENCE = [
  {
    id: "seed-1",
    displayName: "Ananya R.",
    genderBadge: "Woman",
    areaName: "Indiranagar",
    coords: [77.6408, 12.9781],
    note: "100 Ft Rd cafes & metro exit busy",
    intensity: 3,
    expiresAt: Date.now() + ONE_HOUR_MS,
  },
  {
    id: "seed-2",
    displayName: "Rohan K.",
    genderBadge: "Man",
    areaName: "Koramangala",
    coords: [77.6246, 12.9355],
    note: "80 Ft Rd active evening footfall",
    intensity: 3,
    expiresAt: Date.now() + ONE_HOUR_MS,
  },
  {
    id: "seed-3",
    displayName: "Commuter",
    genderBadge: "Woman",
    areaName: "Domlur",
    coords: [77.6386, 12.9611],
    note: "Bus bay well populated near flyover",
    intensity: 2,
    expiresAt: Date.now() + ONE_HOUR_MS,
  },
  {
    id: "seed-4",
    displayName: "Meera S.",
    genderBadge: "Woman",
    areaName: "Whitefield",
    coords: [77.7365, 12.9852],
    note: "ITPL Main Rd steady crowd till 10:30 PM",
    intensity: 2,
    expiresAt: Date.now() + ONE_HOUR_MS,
  },
];

const SEED_ACOUSTIC = [
  {
    segment_id: "seed-ac-indiranagar",
    areaName: "Indiranagar",
    center_lon: 77.6412,
    center_lat: 12.9765,
    sound_category: "general_crowd",
    sound_level_band: "high",
    confidence: 0.84,
    observation_count: 6,
    contributing_sessions: 4,
    estimated_db: 68,
    time_window: resolveAcousticTimeWindow(),
    last_observed_at: new Date(Date.now() - 12 * 60000).toISOString(),
  },
  {
    segment_id: "seed-ac-koramangala",
    areaName: "Koramangala",
    center_lon: 77.6262,
    center_lat: 12.9344,
    sound_category: "moderate_traffic",
    sound_level_band: "moderate",
    confidence: 0.78,
    observation_count: 4,
    contributing_sessions: 3,
    estimated_db: 61,
    time_window: resolveAcousticTimeWindow(),
    last_observed_at: new Date(Date.now() - 19 * 60000).toISOString(),
  },
  {
    segment_id: "seed-ac-hsr",
    areaName: "HSR / Bellandur",
    center_lon: 77.6474,
    center_lat: 12.9128,
    sound_category: "quiet_ambient",
    sound_level_band: "quiet",
    confidence: 0.72,
    observation_count: 3,
    contributing_sessions: 2,
    estimated_db: 44,
    time_window: resolveAcousticTimeWindow(),
    last_observed_at: new Date(Date.now() - 28 * 60000).toISOString(),
  },
];

const SEED_HAZARDS = [
  {
    id: "seed-haz-1",
    hazard_type: "waterlogging",
    severity: "moderate",
    verification_status: "corroborated",
    areaName: "Domlur",
    longitude: 77.6368,
    latitude: 12.9592,
    affected_modes: ["walk", "scooter"],
    description: "Slow drain ponding near inner service lane curb after evening drizzle.",
    corroboration_count: 3,
    observed_at: new Date(Date.now() - 25 * 60000).toISOString(),
    expires_at: new Date(Date.now() + 8 * ONE_HOUR_MS).toISOString(),
  },
  {
    id: "seed-haz-2",
    hazard_type: "road_excavation",
    severity: "high",
    verification_status: "corroborated",
    areaName: "Koramangala",
    longitude: 77.6215,
    latitude: 12.9378,
    affected_modes: ["scooter", "car", "walk"],
    description: "Half-lane utility trench barricaded near 4th Block cross junction.",
    corroboration_count: 5,
    observed_at: new Date(Date.now() - 40 * 60000).toISOString(),
    expires_at: new Date(Date.now() + 12 * ONE_HOUR_MS).toISOString(),
  },
];

const SEED_POSTS = [
  {
    id: "post-1",
    authorName: "Ananya R.",
    authorGender: "Woman",
    areaName: "Indiranagar",
    category: "Active Crowd",
    body: "100 Feet Road from CMH Junction toward 12th Main has most medical shops and eateries open right now with steady pedestrian crowd.",
    helpfulCount: 14,
    replies: [
      {
        author: "Karthik V.",
        text: "Thanks! Also verified 201 & 335E buses running regularly at Domlur stop.",
      },
    ],
    createdAt: Date.now() - 18 * 60000,
  },
  {
    id: "post-2",
    authorName: "Divya M.",
    authorGender: "Woman",
    areaName: "Koramangala",
    category: "Route Advisory",
    body: "Preferring 80 Feet Road over the inner 4th Cross shortcut after 9:30 PM — much more footfall and well-occupied corners.",
    helpfulCount: 9,
    replies: [],
    createdAt: Date.now() - 42 * 60000,
  },
  {
    id: "post-3",
    authorName: "Pranav G.",
    authorGender: "Man",
    areaName: "HSR / Bellandur",
    category: "Quiet / Dark Stretch",
    body: "Inner sector lanes behind 27th Main turn quiet early past 10 PM; stick to 27th Main commercial stretch for walking.",
    helpfulCount: 11,
    replies: [],
    createdAt: Date.now() - 75 * 60000,
  },
];

const LOCAL_POSTS_KEY = "wayora_comm_posts_v2";

function normalizePostCategory(post) {
  if (!post) return post;
  const legacyMap = {
    "Quiet Advisory": "Quiet / Dark Stretch",
  };
  const base = legacyMap[post.category] || post.category || "Route Advisory";
  return {
    ...post,
    category: classifyCommunityPost(post.body, base),
  };
}

function loadInitialPosts() {
  try {
    const saved = JSON.parse(localStorage.getItem(LOCAL_POSTS_KEY) || "null");
    if (Array.isArray(saved) && saved.length) {
      return saved.map(normalizePostCategory);
    }
  } catch {
    /* ignore */
  }
  return SEED_POSTS.map(normalizePostCategory);
}

function formatShortPlaceName(rawLabel = "") {
  const parts = String(rawLabel || "")
    .split(",")
    .map((p) => p.trim())
    .filter(
      (p) =>
        p &&
        !/^(bengaluru|bangalore|karnataka|india|\d{6})$/i.test(p) &&
        !/urban|district/i.test(p),
    );
  if (parts.length >= 2) return `${parts[0]}, ${parts[1]}`;
  return parts[0] || String(rawLabel || "").trim();
}

function LocationSearchInput({
  value,
  onChange,
  onSelectPlace,
  placeholder = "Type any road, metro, college, or area…",
  biasCoords,
  id,
}) {
  const [hits, setHits] = useState([]);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const timerRef = useRef(null);
  const abortRef = useRef(null);

  useEffect(() => {
    return () => {
      clearTimeout(timerRef.current);
      abortRef.current?.abort();
    };
  }, []);

  function handleInput(val) {
    onChange(val);
    clearTimeout(timerRef.current);
    abortRef.current?.abort();
    const q = val.trim();
    if (q.length < 2) {
      setHits([]);
      setOpen(false);
      return;
    }
    timerRef.current = setTimeout(async () => {
      const ac = new AbortController();
      abortRef.current = ac;
      setLoading(true);
      try {
        const res = await searchPlaces(q, ac.signal, false, biasCoords);
        if (!ac.signal.aborted) {
          setHits((res || []).slice(0, 6));
          setOpen(true);
        }
      } catch {
        if (!ac.signal.aborted) setHits([]);
      } finally {
        if (!ac.signal.aborted) setLoading(false);
      }
    }, 240);
  }

  async function pickSuggestion(item) {
    setOpen(false);
    setHits([]);
    const shortName = formatShortPlaceName(item.label) || item.label;
    onChange(shortName);
    try {
      const resolved = await resolveSearchItem(item);
      onSelectPlace?.({
        name: shortName,
        coords: resolved?.coords || item.coords || null,
      });
    } catch {
      onSelectPlace?.({
        name: shortName,
        coords: item.coords || null,
      });
    }
  }

  return (
    <div className="ch-loc-search">
      <input
        id={id}
        type="text"
        value={value}
        onChange={(e) => handleInput(e.target.value)}
        onFocus={() => hits.length > 0 && setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 180)}
        placeholder={placeholder}
        autoComplete="off"
      />
      {loading && <span className="ch-loc-spinner">…</span>}
      {open && hits.length > 0 && (
        <ul className="ch-loc-suggest" role="listbox">
          {hits.map((item, idx) => (
            <li key={`${item.label}-${idx}`}>
              <button
                type="button"
                onMouseDown={(e) => {
                  e.preventDefault();
                  pickSuggestion(item);
                }}
              >
                <MapPin size={12} />
                <span>{item.label}</span>
                {item.source && <em>{item.source}</em>}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Fuzz coordinates to a ~120 m street grid cell so voluntary presence never exposes exact home addresses. */
function fuzzStreetCoords([lng, lat]) {
  const step = 0.0011;
  return [
    Math.round(lng / step) * step + step * 0.5,
    Math.round(lat / step) * step + step * 0.5,
  ];
}

const COMMUNITY_LOOP_SEC = 8.4;

const COMMUNITY_STAGE_META = {
  quiet: {
    status: "Quiet Stretch",
    pillText: "Low Footfall · ~120 m Cell",
    stripTitle: "1 Nearby Beacon · Side Lane Quiet",
    stripMetric: "1/3 pulse",
    modeLabel: "QUIET STRETCH SIGNAL",
    headline: "Spotted low activity before turning in",
    note: "Side streets clear out early at night — nearby commuters flag dim blocks ahead.",
    tone: "quiet",
    bars: 1,
  },
  joining: {
    status: "Activity Rising",
    pillText: "Open Shops · Beacons Joining",
    stripTitle: "5 Commuter Beacons · Evening Shops Open",
    stripMetric: "2/3 pulse",
    modeLabel: "LIVE PRESENCE MERGING",
    headline: "Stepping onto an active lit corridor",
    note: "~120 m fuzzed signals light up as nearby walkers, shops, and transit stops connect.",
    tone: "joining",
    bars: 2,
  },
  active: {
    status: "Active Crowd",
    pillText: "Main Avenue · Storefronts Open",
    stripTitle: "12+ Live Beacons · Steady Footfall",
    stripMetric: "3/3 pulse",
    modeLabel: "VERIFIED CROWD PULSE",
    headline: "High street presence verified live",
    note: "Occupied sidewalks, open storefronts, and active transit stops confirmed by the circle.",
    tone: "active",
    bars: 3,
  },
};

function lerpVal(a, b, t) {
  return a + (b - a) * t;
}

function lerpRgb(c1, c2, t) {
  const r = Math.round(lerpVal(c1[0], c2[0], t));
  const g = Math.round(lerpVal(c1[1], c2[1], t));
  const b = Math.round(lerpVal(c1[2], c2[2], t));
  return `rgb(${r}, ${g}, ${b})`;
}

function drawCommunityMapPill(ctx, text, x, y, tone = "neutral", isLight = false) {
  ctx.save();
  ctx.font = "600 8.5px system-ui, -apple-system, sans-serif";
  const w = ctx.measureText(text).width + 13;
  const h = 17;
  if (isLight) {
    ctx.fillStyle =
      tone === "active"
        ? "rgba(240, 253, 244, 0.96)"
        : tone === "quiet"
          ? "rgba(255, 251, 235, 0.96)"
          : "rgba(255, 255, 255, 0.95)";
  } else {
    ctx.fillStyle =
      tone === "active"
        ? "rgba(14, 28, 20, 0.9)"
        : tone === "quiet"
          ? "rgba(32, 22, 10, 0.9)"
          : "rgba(10, 18, 22, 0.88)";
  }
  ctx.beginPath();
  ctx.roundRect(x - w / 2, y - h / 2, w, h, 8.5);
  ctx.fill();
  if (isLight) {
    ctx.strokeStyle =
      tone === "active"
        ? "rgba(22, 163, 74, 0.42)"
        : tone === "quiet"
          ? "rgba(217, 119, 6, 0.45)"
          : "rgba(15, 29, 22, 0.14)";
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle =
      tone === "active" ? "#15803d" : tone === "quiet" ? "#b45309" : "#1e293b";
  } else {
    ctx.strokeStyle =
      tone === "active"
        ? "rgba(197, 243, 106, 0.45)"
        : tone === "quiet"
          ? "rgba(245, 158, 11, 0.46)"
          : "rgba(255, 255, 255, 0.14)";
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle =
      tone === "active" ? "#ecfccb" : tone === "quiet" ? "#fde68a" : "#dce6e1";
  }
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(text, x, y + 0.5);
  ctx.restore();
}

function CommunityFootfallCanvas({ onPhaseChange }) {
  const canvasRef = useRef(null);
  const phaseChangeRef = useRef(onPhaseChange);
  phaseChangeRef.current = onPhaseChange;
  const themeRef = useRef(loadThemePreference());

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    const ctx = canvas.getContext("2d");
    if (!ctx) return undefined;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let width = 360;
    let height = 220;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    let lastStage = "";
    themeRef.current = loadThemePreference();

    const resize = () => {
      const rect = canvas.parentElement?.getBoundingClientRect();
      width = Math.max(260, Math.round(rect?.width || 360));
      height = Math.max(180, Math.round(rect?.height || 220));
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
    };
    resize();

    const step = 0.28;
    const totalScroll = step * 3;
    const easeInOut = (x) =>
      x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2;

    const beaconSeeds = [
      { side: -0.26, baseWy: 0.22, speed: 0.22, threshold: 0.05 },
      { side: 0.28, baseWy: 0.48, speed: 0.22, threshold: 0.32 },
      { side: -0.29, baseWy: 0.64, speed: 0.22, threshold: 0.45 },
      { side: 0.25, baseWy: 0.82, speed: 0.22, threshold: 0.58 },
      { side: -0.24, baseWy: 0.96, speed: 0.22, threshold: 0.72 },
    ];

    const renderFrame = (timeSec) => {
      const cycleT = timeSec % COMMUNITY_LOOP_SEC;
      const streetScroll = (cycleT / COMMUNITY_LOOP_SEC) * totalScroll;
      const flow = streetScroll % step;

      // Smoothly rises from quiet side lane (0.12) -> commuters joining (0.55) -> active main avenue (1.0)
      let vitality = 0.12;
      if (cycleT < 2.2) {
        vitality = 0.12;
      } else if (cycleT < 4.8) {
        vitality = 0.12 + 0.88 * easeInOut((cycleT - 2.2) / 2.6);
      } else if (cycleT < 7.1) {
        vitality = 1.0;
      } else {
        vitality = 1.0 - 0.88 * easeInOut((cycleT - 7.1) / (COMMUNITY_LOOP_SEC - 7.1));
      }

      const stage = vitality < 0.38 ? "quiet" : vitality < 0.78 ? "joining" : "active";
      if (stage !== lastStage) {
        lastStage = stage;
        phaseChangeRef.current?.(stage);
      }

      const isLight = themeRef.current === "light";
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = isLight ? "#eef3f0" : "#0b1116";
      ctx.fillRect(0, 0, width, height);

      const vpX = width * 0.5;
      const vpY = height * -0.14;
      const bottomY = height * 1.05;
      const spineX = (wy) => 0.048 * Math.sin(wy * 3.0 - 0.45) + (wy - 0.2) * 0.032;

      const project = (wx, wy) => {
        const persp = 0.24 + 0.76 * (1 - wy * 0.78);
        return {
          x: vpX + wx * (width * 0.44) * persp,
          y: bottomY - wy * (bottomY - vpY) * 0.88,
          scale: persp,
        };
      };

      const drawQuad = (wx1, wy1, wx2, wy2, wx3, wy3, wx4, wy4, fill) => {
        const p1 = project(wx1, wy1);
        const p2 = project(wx2, wy2);
        const p3 = project(wx3, wy3);
        const p4 = project(wx4, wy4);
        ctx.beginPath();
        ctx.moveTo(p1.x, p1.y);
        ctx.lineTo(p2.x, p2.y);
        ctx.lineTo(p3.x, p3.y);
        ctx.lineTo(p4.x, p4.y);
        ctx.closePath();
        ctx.fillStyle = fill;
        ctx.fill();
      };

      const drawBuilding = (wx, wy, wW, wD, roofH, litStrength) => {
        const fl = project(wx, wy);
        const fr = project(wx + wW, wy);
        const br = project(wx + wW, wy + wD);
        const bl = project(wx, wy + wD);
        const rise = roofH * fl.scale;
        const rfl = { x: fl.x, y: fl.y - rise };
        const rfr = { x: fr.x, y: fr.y - rise };
        const rbr = { x: br.x, y: br.y - rise * 0.92 };
        const rbl = { x: bl.x, y: bl.y - rise * 0.92 };

        ctx.beginPath();
        ctx.moveTo(fl.x, fl.y);
        ctx.lineTo(fr.x, fr.y);
        ctx.lineTo(rfr.x, rfr.y);
        ctx.lineTo(rfl.x, rfl.y);
        ctx.closePath();
        ctx.fillStyle = isLight ? "#cad6d0" : "#121c25";
        ctx.fill();

        ctx.beginPath();
        ctx.moveTo(rfl.x, rfl.y);
        ctx.lineTo(rfr.x, rfr.y);
        ctx.lineTo(rbr.x, rbr.y);
        ctx.lineTo(rbl.x, rbl.y);
        ctx.closePath();
        ctx.fillStyle = isLight
          ? lerpRgb([229, 236, 233], [236, 253, 245], litStrength)
          : lerpRgb([19, 29, 39], [31, 49, 55], litStrength);
        ctx.fill();
        ctx.strokeStyle = isLight
          ? `rgba(22, 163, 74, ${(0.12 + litStrength * 0.24).toFixed(2)})`
          : `rgba(197, 243, 106, ${(0.06 + litStrength * 0.22).toFixed(2)})`;
        ctx.lineWidth = 0.85;
        ctx.stroke();
      };

      // Cross streets & neighborhood blocks
      for (let i = -1; i <= 5; i++) {
        const wy = i * step - flow;
        const cx = spineX(Math.max(0, wy));
        if (wy > -0.15 && wy < 1.05) {
          drawQuad(
            cx - 0.88,
            wy + 0.03,
            cx - 0.14,
            wy + 0.03,
            cx - 0.14,
            wy + 0.24,
            cx - 0.88,
            wy + 0.24,
            isLight ? "#e1eae5" : "#0f1821",
          );
          drawQuad(
            cx + 0.14,
            wy + 0.03,
            cx + 0.88,
            wy + 0.03,
            cx + 0.88,
            wy + 0.24,
            cx + 0.14,
            wy + 0.24,
            isLight ? "#e1eae5" : "#0f1821",
          );
        }
        const lOut = project(cx - 1.15, wy);
        const rOut = project(cx + 1.15, wy + 0.015);
        ctx.beginPath();
        ctx.moveTo(lOut.x, lOut.y);
        ctx.lineTo(rOut.x, rOut.y);
        ctx.strokeStyle = isLight ? "#ffffff" : "#192430";
        ctx.lineWidth = Math.max(2.5, 8.5 * lOut.scale);
        ctx.stroke();
      }

      // Parallel side lanes
      for (const offset of [-0.48, 0.52]) {
        ctx.beginPath();
        for (let s = 0; s <= 20; s++) {
          const wy = (s / 20) * 1.14;
          const p = project(spineX(wy) + offset, wy);
          if (s === 0) ctx.moveTo(p.x, p.y);
          else ctx.lineTo(p.x, p.y);
        }
        ctx.strokeStyle = isLight ? "#ffffff" : "#17222d";
        ctx.lineWidth = 4.2;
        ctx.stroke();
      }

      // 2.5D Buildings brighten smoothly as evening activity increases
      for (let i = 4; i >= 0; i--) {
        const wy = i * step - flow;
        if (wy < -0.05 || wy > 1.05) continue;
        const cx = spineX(Math.max(0, wy));
        drawBuilding(cx - 0.44, wy + 0.055, 0.21, 0.14, 16, vitality);
        drawBuilding(cx - 0.74, wy + 0.06, 0.22, 0.13, 12, vitality * 0.45);
        drawBuilding(cx + 0.2, wy + 0.055, 0.22, 0.14, 17, vitality);
        drawBuilding(cx + 0.52, wy + 0.065, 0.22, 0.13, 13, vitality * 0.45);
      }

      // Main Corridor Avenue
      const spinePts = [];
      for (let s = 0; s <= 32; s++) {
        const wy = (s / 32) * 1.14;
        spinePts.push({ wy, ...project(spineX(wy), wy) });
      }
      const drawSpine = (baseW, color, dash) => {
        ctx.save();
        if (dash) {
          ctx.setLineDash(dash);
          ctx.lineDashOffset = (streetScroll * 165) % 24;
        }
        ctx.lineCap = "round";
        ctx.lineJoin = "round";
        for (let s = 0; s < spinePts.length - 1; s++) {
          const a = spinePts[s];
          const b = spinePts[s + 1];
          ctx.beginPath();
          ctx.moveTo(a.x, a.y);
          ctx.lineTo(b.x, b.y);
          ctx.strokeStyle = color;
          ctx.lineWidth = Math.max(2, baseW * a.scale);
          ctx.stroke();
        }
        ctx.restore();
      };
      drawSpine(38, isLight ? "#cbd5e1" : "#070c11", null);
      drawSpine(31, isLight ? "#ffffff" : "#202f3d", null);
      drawSpine(
        1.4,
        isLight ? "rgba(100, 116, 139, 0.28)" : "rgba(226, 232, 240, 0.22)",
        [8, 12],
      );

      // Glowing open-storefront beads ignite dynamically as vitality climbs
      for (let s = 1; s < spinePts.length - 2; s += 2) {
        const wy = spinePts[s].wy;
        const shiftedWy = (wy - flow * 0.9 + 1.2) % 1.05;
        if (shiftedWy < 0.05 || shiftedWy > 0.95) continue;
        const appear = Math.max(0, Math.min(1, (vitality - (s % 4) * 0.14) * 1.5));
        if (appear <= 0.05) continue;
        const cx = spineX(shiftedWy);
        const side = s % 2 === 0 ? -0.145 : 0.145;
        const pt = project(cx + side, shiftedWy);
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, Math.max(1.2, 2.6 * pt.scale), 0, Math.PI * 2);
        ctx.fillStyle = isLight
          ? `rgba(22, 163, 74, ${(0.35 + 0.55 * appear).toFixed(2)})`
          : `rgba(197, 243, 106, ${(0.25 + 0.65 * appear).toFixed(2)})`;
        ctx.fill();
      }

      // Route ribbon shifts cleanly from Amber Quiet Stretch -> Emerald Active Corridor
      const routePts = spinePts.filter((p) => p.wy >= 0.12 && p.wy <= 1.05);
      const ribbonCore = isLight
        ? lerpRgb([217, 119, 6], [22, 163, 74], vitality)
        : lerpRgb([245, 158, 11], [52, 211, 153], vitality);
      const ribbonCasing = isLight
        ? "rgb(255, 255, 255)"
        : lerpRgb([47, 27, 5], [6, 46, 25], vitality);
      const ribbonHalo = isLight
        ? vitality > 0.55
          ? `rgba(22, 163, 74, ${(0.14 + vitality * 0.1).toFixed(2)})`
          : "rgba(217, 119, 6, 0.18)"
        : vitality > 0.55
          ? `rgba(74, 222, 128, ${(0.18 + vitality * 0.12).toFixed(2)})`
          : "rgba(245, 158, 11, 0.22)";

      for (const [baseW, color] of [
        [20, ribbonHalo],
        [11, ribbonCasing],
        [7, ribbonCore],
      ]) {
        ctx.save();
        ctx.lineCap = "round";
        ctx.lineJoin = "round";
        for (let s = 0; s < routePts.length - 1; s++) {
          const a = routePts[s];
          const b = routePts[s + 1];
          ctx.beginPath();
          ctx.moveTo(a.x, a.y);
          ctx.lineTo(b.x, b.y);
          ctx.strokeStyle = color;
          ctx.lineWidth = Math.max(2, baseW * a.scale);
          ctx.stroke();
        }
        ctx.restore();
      }

      // Directional navigation chevrons
      const chevronOffset = (timeSec * 0.42) % 0.16;
      for (let wy = 0.2 + chevronOffset; wy < 0.94; wy += 0.16) {
        const p = project(spineX(wy), wy);
        const pNext = project(spineX(wy + 0.03), wy + 0.03);
        const ang = Math.atan2(pNext.y - p.y, pNext.x - p.x);
        const sz = Math.max(2, 4 * p.scale);
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(ang);
        ctx.beginPath();
        ctx.moveTo(-sz * 0.55, -sz * 0.72);
        ctx.lineTo(sz * 0.65, 0);
        ctx.lineTo(-sz * 0.55, sz * 0.72);
        ctx.strokeStyle = "rgba(255, 255, 255, 0.92)";
        ctx.lineWidth = Math.max(1.1, 1.6 * p.scale);
        ctx.lineCap = "round";
        ctx.lineJoin = "round";
        ctx.stroke();
        ctx.restore();
      }

      // ~120 m Privacy-Fuzzed Community Beacons along the corridor
      beaconSeeds.forEach((b, idx) => {
        const vis = Math.max(0, Math.min(1, (vitality - b.threshold + 0.22) * 2.2));
        if (vis <= 0.04) return;
        const wy = ((b.baseWy - flow * 1.15 + 1.12) % 0.96) + 0.08;
        const bx = spineX(wy) + b.side;
        const pt = project(bx, wy);
        const pulse = (timeSec * 0.55 + idx * 0.21) % 1;
        const isPrimary = idx % 2 === 0;
        const col = isLight
          ? isPrimary
            ? "22, 163, 74"
            : "2, 132, 199"
          : isPrimary
            ? "197, 243, 106"
            : "56, 189, 248";

        // Expanding ~120 m privacy ring
        ctx.save();
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, (10 + pulse * 19) * pt.scale * Math.max(0.75, vis), 0, Math.PI * 2);
        ctx.fillStyle = `rgba(${col}, ${(0.16 * (1 - pulse) * vis).toFixed(3)})`;
        ctx.fill();
        ctx.strokeStyle = `rgba(${col}, ${(0.52 * (1 - pulse * 0.6) * vis).toFixed(3)})`;
        ctx.lineWidth = 1.25;
        ctx.stroke();

        // Commuter beacon core dot
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, Math.max(2.8, 4.2 * pt.scale), 0, Math.PI * 2);
        ctx.fillStyle = `rgba(${col}, ${vis.toFixed(2)})`;
        ctx.fill();
        ctx.strokeStyle = isLight ? "#ffffff" : "#091012";
        ctx.lineWidth = 1.4;
        ctx.stroke();
        ctx.restore();
      });

      // Generic conceptual map pills (zero hardcoded city names)
      const mainLbl = project(spineX(0.7) - 0.36, 0.7);
      drawCommunityMapPill(
        ctx,
        vitality > 0.62 ? "Open Shops" : "Quiet Block",
        mainLbl.x,
        mainLbl.y,
        vitality > 0.62 ? "active" : "quiet",
        isLight,
      );
      const sideLbl = project(spineX(0.42) + 0.4, 0.42);
      drawCommunityMapPill(
        ctx,
        vitality > 0.45 ? "~120m Beacons" : "~120m Grid",
        sideLbl.x,
        sideLbl.y,
        "neutral",
        isLight,
      );

      // Live Commuter Navigation Puck
      const puckWy = 0.22;
      const puck = project(spineX(puckWy), puckWy);
      const puckNext = project(spineX(puckWy + 0.08), puckWy + 0.08);
      const heading = Math.atan2(puckNext.y - puck.y, puckNext.x - puck.x);

      ctx.save();
      ctx.translate(puck.x, puck.y);
      ctx.rotate(heading);

      const coneGrad = ctx.createRadialGradient(0, 0, 4, 0, 0, 52);
      coneGrad.addColorStop(
        0,
        isLight
          ? vitality > 0.5
            ? "rgba(22, 163, 74, 0.36)"
            : "rgba(217, 119, 6, 0.36)"
          : vitality > 0.5
            ? "rgba(197, 243, 106, 0.44)"
            : "rgba(245, 158, 11, 0.4)",
      );
      coneGrad.addColorStop(1, "rgba(22, 163, 74, 0)");
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.arc(0, 0, 52, -0.44, 0.44);
      ctx.closePath();
      ctx.fillStyle = coneGrad;
      ctx.fill();

      const pPulse = 0.5 + 0.5 * Math.sin(timeSec * 3.1);
      ctx.beginPath();
      ctx.arc(0, 0, 13 + pPulse * 5, 0, Math.PI * 2);
      ctx.fillStyle = isLight
        ? vitality > 0.5
          ? "rgba(22, 163, 74, 0.18)"
          : "rgba(217, 119, 6, 0.18)"
        : vitality > 0.5
          ? "rgba(197, 243, 106, 0.2)"
          : "rgba(245, 158, 11, 0.2)";
      ctx.fill();

      ctx.beginPath();
      ctx.arc(0, 0, 10.2, 0, Math.PI * 2);
      ctx.fillStyle = "#ffffff";
      ctx.shadowColor = isLight ? "rgba(15, 29, 22, 0.28)" : "rgba(0,0,0,0.65)";
      ctx.shadowBlur = 8;
      ctx.fill();
      ctx.shadowBlur = 0;

      ctx.beginPath();
      ctx.arc(0, 0, 8, 0, Math.PI * 2);
      ctx.fillStyle = isLight ? "#14532d" : "#0e1d15";
      ctx.fill();

      ctx.beginPath();
      ctx.moveTo(5.2, 0);
      ctx.lineTo(-3.8, -4.1);
      ctx.lineTo(-1.8, 0);
      ctx.lineTo(-3.8, 4.1);
      ctx.closePath();
      ctx.fillStyle = isLight
        ? vitality > 0.5
          ? "#4ade80"
          : "#fbbf24"
        : vitality > 0.5
          ? "#c5f36a"
          : "#fbbf24";
      ctx.fill();
      ctx.restore();

      const topFog = ctx.createLinearGradient(0, 0, 0, height * 0.24);
      topFog.addColorStop(0, isLight ? "rgba(238, 243, 240, 0.9)" : "rgba(11, 17, 22, 0.86)");
      topFog.addColorStop(1, isLight ? "rgba(238, 243, 240, 0)" : "rgba(11, 17, 22, 0)");
      ctx.fillStyle = topFog;
      ctx.fillRect(0, 0, width, height * 0.24);
    };

    const onThemeChange = () => {
      themeRef.current = loadThemePreference();
      if (reduced) renderFrame(5.8);
    };
    window.addEventListener("resize", resize);
    window.addEventListener(THEME_CHANGE_EVENT, onThemeChange);
    if (reduced) {
      renderFrame(5.8);
      return () => {
        window.removeEventListener("resize", resize);
        window.removeEventListener(THEME_CHANGE_EVENT, onThemeChange);
      };
    }

    let raf = 0;
    const start = performance.now();
    const loop = (now) => {
      renderFrame((now - start) / 1000);
      raf = window.requestAnimationFrame(loop);
    };
    raf = window.requestAnimationFrame(loop);
    return () => {
      window.cancelAnimationFrame(raf);
      window.removeEventListener("resize", resize);
      window.removeEventListener(THEME_CHANGE_EVENT, onThemeChange);
    };
  }, []);

  return <canvas ref={canvasRef} className="ch-corridor-canvas" aria-hidden="true" />;
}

export function CommunityHub({
  user,
  sharedProfile,
  onSharedProfileChange,
  onSignIn,
  onDemoSignIn,
}) {
  const [theme] = useWayoraTheme();
  const wavyGlobalState = useGlobalWavyState();
  const [isMobileView, setIsMobileView] = useState(() =>
    typeof window !== "undefined" ? window.matchMedia("(max-width: 1023px)").matches : false,
  );
  useEffect(() => {
    if (typeof window === "undefined") return undefined;
    const mq = window.matchMedia("(max-width: 1023px)");
    const onChange = (e) => setIsMobileView(e.matches);
    setIsMobileView(mq.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);
  const mapEl = useRef(null);
  const mapRef = useRef(null);
  const [mapReady, setMapReady] = useState(false);
  const [communityPopup, setCommunityPopup] = useState("");
  const [mobileTab, setMobileTab] = useState("feed"); // 'feed' | 'map'
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);
  const [openReplyId, setOpenReplyId] = useState(null);
  const [activeModal, setActiveModal] = useState(""); // '' | 'post' | 'beacon' | 'acoustic' | 'hazard'
  const [rightFieldTab, setRightFieldTab] = useState("pulse"); // 'pulse' | 'acoustic' | 'hazard'
  const [rightListTab, setRightListTab] = useState("hotspots"); // 'hotspots' | 'checkins'
  const [coRideOpen, setCoRideOpen] = useState(false);
  const [postMapOpen, setPostMapOpen] = useState(false);
  const [postPickerCoords, setPostPickerCoords] = useState(null);
  const postMapEl = useRef(null);
  const postMapRef = useRef(null);
  const postMarkerRef = useRef(null);
  const composerOpen = activeModal === "post";
  const setComposerOpen = (val) =>
    setActiveModal((curr) => {
      const next = typeof val === "function" ? val(curr === "post") : val;
      return next ? "post" : curr === "post" ? "" : curr;
    });
  const [timeWindow, setTimeWindow] = useState("all"); // 'all' | '1h' | '6h' | '24h'
  const [sortBy, setSortBy] = useState("recent"); // 'recent' | 'helpful' | 'discussed'
  const [mapLayers, setMapLayers] = useState({ high: true, steady: true, quiet: true });
  const [overlayVisible, setOverlayVisible] = useState({
    presence: true,
    acoustic: true,
    hazards: true,
  });
  const [onlyCorridor, setOnlyCorridor] = useState(false);
  const [inspectorDismissed, setInspectorDismissed] = useState(false);
  const [quickVoteMsg, setQuickVoteMsg] = useState("");

  // Acoustic street soundscape sharing state (Web Audio + Native DSP fallback)
  const [acousticWindow, setAcousticWindow] = useState(() => resolveAcousticTimeWindow());
  const [acousticSegments, setAcousticSegments] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(LOCAL_ACOUSTIC_KEY) || "null");
      if (Array.isArray(saved) && saved.length) return saved;
    } catch {
      /* ignore */
    }
    return SEED_ACOUSTIC;
  });
  const [micActive, setMicActive] = useState(false);
  const [micDb, setMicDb] = useState(54);
  const [micCategory, setMicCategory] = useState("moderate_traffic");
  const [micBand, setMicBand] = useState("moderate");
  const [micConfidence, setMicConfidence] = useState(0.76);
  const [micError, setMicError] = useState("");
  const [acousticSubmitting, setAcousticSubmitting] = useState(false);
  const [acousticMsg, setAcousticMsg] = useState("");
  const [alsoPostAcoustic, setAlsoPostAcoustic] = useState(true);
  const audioStreamRef = useRef(null);
  const audioCtxRef = useRef(null);
  const audioTimerRef = useRef(null);

  // Environmental hazards, 2W road anomalies & Open-Meteo corridor weather state
  const [hazardsList, setHazardsList] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(LOCAL_HAZARDS_KEY) || "null");
      if (Array.isArray(saved) && saved.length) return saved;
    } catch {
      /* ignore */
    }
    return SEED_HAZARDS;
  });
  const [roadAnomalies, setRoadAnomalies] = useState([]);
  const [hazardType, setHazardType] = useState("waterlogging");
  const [hazardSeverity, setHazardSeverity] = useState("moderate");
  const [hazardModes, setHazardModes] = useState(["walk", "scooter"]);
  const [hazardDesc, setHazardDesc] = useState("");
  const [hazardBusy, setHazardBusy] = useState(false);
  const [hazardMsg, setHazardMsg] = useState("");
  const [corroboratedIds, setCorroboratedIds] = useState({});
  const [corridorWeather, setCorridorWeather] = useState(null);

  const [localProfile, setLocalProfile] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem("wayora_comm_profile_v1") || "null");
      if (saved) return saved;
    } catch {
      /* ignore */
    }
    return {
      fullName: user?.user_metadata?.full_name || user?.email?.split("@")[0] || "",
      email: user?.email || "",
      gender: user?.user_metadata?.gender || "Prefer not to say",
      commuterTag: user?.user_metadata?.commuter_tag || "Daily Commuter",
    };
  });
  const profile = sharedProfile || localProfile;

  const initialLiveGps = useMemo(() => {
    try {
      const raw = JSON.parse(localStorage.getItem(LOCAL_LIVE_GPS_KEY) || "null");
      if (raw && raw.expiresAt > Date.now()) return raw;
      if (raw) localStorage.removeItem(LOCAL_LIVE_GPS_KEY);
    } catch {
      /* ignore */
    }
    return null;
  }, []);

  const [presenceList, setPresenceList] = useState(() =>
    initialLiveGps?.entry ? [initialLiveGps.entry, ...SEED_PRESENCE] : SEED_PRESENCE,
  );
  const [posts, setPosts] = useState(loadInitialPosts);

  // Box 1: Big Main Live GPS Activity Box (GPS-only on approval, 30-min interval expiry)
  const [liveGpsActive, setLiveGpsActive] = useState(Boolean(initialLiveGps));
  const [liveGpsDurationMin, setLiveGpsDurationMin] = useState(
    initialLiveGps?.durationMin || 60,
  );
  const [liveGpsExpiresAt, setLiveGpsExpiresAt] = useState(
    initialLiveGps?.expiresAt || null,
  );
  const [liveGpsCoords, setLiveGpsCoords] = useState(
    initialLiveGps?.coords || null,
  );
  const [liveGpsArea, setLiveGpsArea] = useState(initialLiveGps?.areaName || "");
  const [liveGpsIntensity, setLiveGpsIntensity] = useState(
    initialLiveGps?.intensity || 3,
  );
  const [liveGpsNote, setLiveGpsNote] = useState(
    initialLiveGps?.note || "Live street activity nearby",
  );
  const [liveGpsAnon, setLiveGpsAnon] = useState(Boolean(initialLiveGps?.anon));
  const [liveGpsLoading, setLiveGpsLoading] = useState(false);
  const [liveGpsError, setLiveGpsError] = useState("");
  const [liveGpsExpiredNotice, setLiveGpsExpiredNotice] = useState(false);
  const [nowTick, setNowTick] = useState(Date.now());
  const [presencePostText, setPresencePostText] = useState("");
  const [presencePostSent, setPresencePostSent] = useState(false);

  // Box 2: Street Pulse & Intensity Report Box (custom/map/GPS, NO time limit)
  const [reportPulseShared, setReportPulseShared] = useState(false);
  const [shareCoords, setShareCoords] = useState([77.6384, 12.9784]);
  const [shareArea, setShareArea] = useState("");
  const [shareNote, setShareNote] = useState("Active evening street presence");
  const [shareIntensity, setShareIntensity] = useState(3);
  const [shareAnon, setShareAnon] = useState(false);
  const [pickingOnMap, setPickingOnMap] = useState(false);

  useEffect(() => {
    const onBack = (ev) => {
      if (ev.defaultPrevented) return;
      if (activeModal) {
        setActiveModal("");
        ev.preventDefault();
        return;
      }
      if (communityPopup) {
        setCommunityPopup("");
        ev.preventDefault();
        return;
      }
      if (pickingOnMap) {
        setPickingOnMap(false);
        ev.preventDefault();
      }
    };
    const onKeyDown = (ev) => {
      if (ev.key === "Escape") {
        if (activeModal) setActiveModal("");
        else if (communityPopup) setCommunityPopup("");
      }
    };
    window.addEventListener("wayora:android-back", onBack);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("wayora:android-back", onBack);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [activeModal, communityPopup, pickingOnMap]);

  // Embedded Choose-on-Map Location Picker inside the Glassy Post Composer Modal
  useEffect(() => {
    if (activeModal !== "post" || !postMapOpen || !postMapEl.current) return undefined;
    const ac = new AbortController();
    let pm = null;
    let disposed = false;

    const placePickerMarker = (coords) => {
      if (!pm || !coords) return;
      if (!postMarkerRef.current) {
        const el = document.createElement("div");
        el.className = "ch-picker-pin";
        postMarkerRef.current = new maplibregl.Marker({ element: el })
          .setLngLat(coords)
          .addTo(pm);
      } else {
        postMarkerRef.current.setLngLat(coords);
      }
    };

    (async () => {
      try {
        const style = await mapStyle(ac.signal, theme);
        if (disposed || !postMapEl.current) return;
        const startCenter = postPickerCoords || liveGpsCoords || shareCoords || [77.6384, 12.9784];
        pm = new maplibregl.Map({
          container: postMapEl.current,
          style,
          center: startCenter,
          zoom: 14,
          attributionControl: false,
        });
        postMapRef.current = pm;
        pm.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-right");

        pm.on("load", () => {
          if (disposed) return;
          placePickerMarker(startCenter);
          pm.resize();
        });

        pm.on("click", (ev) => {
          const fuzzed = fuzzStreetCoords([ev.lngLat.lng, ev.lngLat.lat]);
          setPostPickerCoords(fuzzed);
          setShareCoords(fuzzed);
          placePickerMarker(fuzzed);
          reverse(fuzzed)
            .then((label) => {
              const name = formatShortPlaceName(label);
              if (name) {
                setNewPostArea(name);
                setShareArea(name);
              }
            })
            .catch(() => {
              const fallback = `Near ${fuzzed[1].toFixed(3)}, ${fuzzed[0].toFixed(3)}`;
              setNewPostArea(fallback);
              setShareArea(fallback);
            });
        });
      } catch {
        /* ignore init abort */
      }
    })();

    return () => {
      disposed = true;
      ac.abort();
      postMarkerRef.current?.remove();
      postMarkerRef.current = null;
      postMapRef.current = null;
      pm?.remove();
    };
  }, [activeModal, postMapOpen, theme]);

  useEffect(() => {
    if (!postMapRef.current || !postPickerCoords) return;
    postMapRef.current.flyTo({ center: postPickerCoords, zoom: 14.2, essential: true });
    if (postMarkerRef.current) {
      postMarkerRef.current.setLngLat(postPickerCoords);
    }
  }, [postPickerCoords]);
  const [locatingGps, setLocatingGps] = useState(false);
  const [locError, setLocError] = useState("");

  // 2-hour cooldown for Active Crowd & Quiet / Dark Stretch posts per spot
  const [cooldowns, setCooldowns] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem(LOCAL_COOLDOWN_KEY) || "{}") || {};
    } catch {
      return {};
    }
  });
  const [cooldownError, setCooldownError] = useState("");

  // Permanent feed filters & composer
  const [searchQuery, setSearchQuery] = useState("");
  const [areaFilter, setAreaFilter] = useState("All");
  const [catFilter, setCatFilter] = useState("All");
  const [newPostArea, setNewPostArea] = useState(initialLiveGps?.areaName || "");
  const [newPostCat, setNewPostCat] = useState("Auto");
  const [newPostText, setNewPostText] = useState("");
  const [replyDrafts, setReplyDrafts] = useState({});
  const [likedIds, setLikedIds] = useState({});
  const [previewStage, setPreviewStage] = useState("quiet");

  const displayName =
    profile.fullName?.trim() ||
    user?.user_metadata?.full_name ||
    user?.email?.split("@")[0] ||
    "Wayora Commuter";

  // Auto-sync Google profile metadata
  useEffect(() => {
    if (!user) return;
    const updater = (prev) => ({
      ...prev,
      fullName: prev.fullName || user.user_metadata?.full_name || user.email?.split("@")[0] || "",
      email: user.email || prev.email || "",
      gender: user.user_metadata?.gender || prev.gender || "Prefer not to say",
      commuterTag: prev.commuterTag || user.user_metadata?.commuter_tag || "Daily Commuter",
    });
    if (onSharedProfileChange) onSharedProfileChange(updater);
    else setLocalProfile(updater);
  }, [user, onSharedProfileChange]);

  // Tick countdown & enforce chosen 30-min interval expiry on Live GPS Activity
  useEffect(() => {
    if (!liveGpsActive || !liveGpsExpiresAt) return;
    const timer = setInterval(() => {
      const now = Date.now();
      setNowTick(now);
      if (now >= liveGpsExpiresAt) {
        setLiveGpsActive(false);
        setLiveGpsExpiresAt(null);
        setLiveGpsExpiredNotice(true);
        setPresenceList((curr) => curr.filter((p) => p.id !== "me-live"));
        try {
          localStorage.removeItem(LOCAL_LIVE_GPS_KEY);
        } catch {
          /* ignore */
        }
        if (supabase && user) {
          Promise.resolve(
            supabase.from("community_presence").delete().eq("user_id", user.id),
          ).catch(() => {});
        }
      }
    }, 10000);
    return () => clearInterval(timer);
  }, [liveGpsActive, liveGpsExpiresAt, user]);

  // Keep feed synced with street reports submitted from /explore
  useEffect(() => {
    function syncFromStorage() {
      setPosts(loadInitialPosts());
    }
    window.addEventListener("storage", syncFromStorage);
    window.addEventListener("focus", syncFromStorage);
    return () => {
      window.removeEventListener("storage", syncFromStorage);
      window.removeEventListener("focus", syncFromStorage);
    };
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(LOCAL_COOLDOWN_KEY, JSON.stringify(cooldowns));
    } catch {
      /* ignore */
    }
  }, [cooldowns]);

  // Persist user-created posts locally so they remain permanently with zero time limit
  useEffect(() => {
    try {
      localStorage.setItem(LOCAL_POSTS_KEY, JSON.stringify(posts.slice(0, 80)));
    } catch {
      /* ignore */
    }
  }, [posts]);

  // Load persisted posts & presence from Supabase when available (permanent posts: no expiry filter)
  useEffect(() => {
    if (!supabase) return;
    (async () => {
      try {
        const { data: pData } = await supabase
          .from("community_presence")
          .select("*")
          .gt("expires_at", new Date().toISOString())
          .limit(80);
        if (pData?.length) {
          setPresenceList((curr) => [
            ...pData.map((r) => ({
              id: `db-${r.user_id}`,
              displayName: r.display_name,
              genderBadge: r.gender_badge,
              areaName: r.area_name,
              coords: [r.longitude, r.latitude],
              note: r.activity_note,
              intensity: r.intensity,
              expiresAt: Date.parse(r.expires_at),
            })),
            ...curr.filter((x) => !String(x.id).startsWith("db-")),
          ]);
        }
      } catch {
        /* fallback cleanly */
      }
      try {
        const { data: feedData } = await supabase
          .from("community_posts")
          .select("*")
          .order("created_at", { ascending: false })
          .limit(60);
        if (feedData?.length) {
          setPosts((curr) => {
            const dbPosts = feedData.map((p) =>
              normalizePostCategory({
                id: `db-post-${p.id}`,
                dbId: p.id,
                userId: p.user_id,
                authorName: p.author_name,
                authorGender: p.author_gender,
                areaName: p.area_name,
                category: p.category,
                body: p.body,
                helpfulCount: p.helpful_count || 0,
                replies: [],
                createdAt: Date.parse(p.created_at),
              }),
            );
            const merged = [...dbPosts];
            for (const item of curr) {
              if (!merged.some((d) => d.id === item.id)) merged.push(item);
            }
            return merged;
          });
        }
      } catch {
        /* fallback cleanly */
      }
    })();
  }, []);

  // Sync native Android acoustic & road anomaly listeners + load acoustic / hazard / weather layers
  useEffect(() => {
    try {
      localStorage.setItem(LOCAL_ACOUSTIC_KEY, JSON.stringify(acousticSegments.slice(0, 60)));
    } catch {
      /* ignore */
    }
  }, [acousticSegments]);

  useEffect(() => {
    try {
      localStorage.setItem(LOCAL_HAZARDS_KEY, JSON.stringify(hazardsList.slice(0, 60)));
    } catch {
      /* ignore */
    }
  }, [hazardsList]);

  useEffect(() => {
    if (!user) return;
    let alive = true;
    fetchAcousticObservations(acousticWindow)
      .then(({ rows }) => {
        if (!alive || !rows?.length) return;
        setAcousticSegments((curr) => {
          const merged = [...rows];
          for (const item of curr) {
            if (!merged.some((r) => r.segment_id === item.segment_id && r.time_window === item.time_window)) {
              merged.push(item);
            }
          }
          return merged;
        });
      })
      .catch(() => {});

    fetchActiveHazards()
      .then(({ rows }) => {
        if (!alive || !rows?.length) return;
        setHazardsList((curr) => {
          const merged = [...rows];
          for (const item of curr) {
            if (!merged.some((r) => r.id === item.id)) merged.push(item);
          }
          return merged;
        });
      })
      .catch(() => {});

    fetchCorroboratedRoadAnomalies()
      .then(({ rows }) => {
        if (alive && rows?.length) setRoadAnomalies(rows);
      })
      .catch(() => {});

    return () => {
      alive = false;
    };
  }, [user, acousticWindow]);

  useEffect(() => {
    function stopAllAudio() {
      clearInterval(audioTimerRef.current);
      audioTimerRef.current = null;
      audioStreamRef.current?.getTracks().forEach((t) => t.stop());
      audioStreamRef.current = null;
      if (audioCtxRef.current && audioCtxRef.current.state !== "closed") {
        audioCtxRef.current.close().catch(() => {});
      }
      audioCtxRef.current = null;
      if (hasNativeAcousticSensing()) {
        window.WayoraNative?.stopAcousticSensing?.();
      }
    }

    const onNativeAcoustic = (ev) => {
      const d = ev?.detail;
      if (!d) return;
      if (d.soundCategory) setMicCategory(d.soundCategory);
      if (d.soundLevelBand) setMicBand(d.soundLevelBand);
      if (Number.isFinite(Number(d.confidence))) setMicConfidence(Number(d.confidence));
      if (Number.isFinite(Number(d.db))) setMicDb(Math.round(Number(d.db)));
    };
    window.addEventListener("WAYORA_NATIVE_ACOUSTIC_OBSERVATION", onNativeAcoustic);
    return () => {
      window.removeEventListener("WAYORA_NATIVE_ACOUSTIC_OBSERVATION", onNativeAcoustic);
      stopAllAudio();
    };
  }, []);

  // Init MapLibre multi-layer operations map (Presence + Acoustic + Hazards)
  useEffect(() => {
    if (!user || !mapEl.current) return;
    const c = new AbortController();
    let m;
    let resizeObs;
    (async () => {
      try {
        const style = await mapStyle(c.signal, theme);
        if (c.signal.aborted) return;
        m = new maplibregl.Map({
          container: mapEl.current,
          style,
          center: [77.624, 12.968],
          zoom: 12,
          attributionControl: false,
        });
        mapRef.current = m;
        m.addControl(new maplibregl.NavigationControl());
        resizeObs = new ResizeObserver(() => m.resize());
        resizeObs.observe(mapEl.current);
        m.on("click", (ev) => {
          setPickingOnMap((picking) => {
            if (!picking) return false;
            const rawCoords = [ev.lngLat.wrap().lng, ev.lngLat.lat];
            const fuzzed = fuzzStreetCoords(rawCoords);
            setShareCoords(fuzzed);
            reverse(fuzzed)
              .then((label) => {
                const name = formatShortPlaceName(label);
                if (name) {
                  setShareArea(name);
                  setNewPostArea(name);
                }
              })
              .catch(() => {
                setShareArea(
                  `Near ${fuzzed[1].toFixed(3)}, ${fuzzed[0].toFixed(3)}`,
                );
              });
            return false;
          });
        });
        m.on("load", () => {
          m.addSource("human-intensity", {
            type: "geojson",
            data: { type: "FeatureCollection", features: [] },
          });
          m.addSource("acoustic-segments", {
            type: "geojson",
            data: { type: "FeatureCollection", features: [] },
          });
          m.addSource("hazard-markers", {
            type: "geojson",
            data: { type: "FeatureCollection", features: [] },
          });

          // Acoustic glow layer
          m.addLayer({
            id: "acoustic-halo",
            type: "circle",
            source: "acoustic-segments",
            paint: {
              "circle-radius": 24,
              "circle-color": ["get", "color"],
              "circle-opacity": theme === "light" ? 0.16 : 0.2,
              "circle-stroke-width": 1.2,
              "circle-stroke-color": ["get", "color"],
              "circle-stroke-opacity": 0.45,
            },
          });
          m.addLayer({
            id: "acoustic-dot",
            type: "circle",
            source: "acoustic-segments",
            paint: {
              "circle-radius": 6,
              "circle-color": ["get", "color"],
              "circle-stroke-width": 1.5,
              "circle-stroke-color": theme === "light" ? "#ffffff" : "#0b1113",
            },
          });

          // Human presence layer
          m.addLayer({
            id: "intensity-halo",
            type: "circle",
            source: "human-intensity",
            paint: {
              "circle-radius": ["*", ["get", "intensity"], 16],
              "circle-color": ["get", "color"],
              "circle-opacity": theme === "light" ? 0.18 : 0.22,
            },
          });
          m.addLayer({
            id: "intensity-dot",
            type: "circle",
            source: "human-intensity",
            paint: {
              "circle-radius": 7,
              "circle-color": ["get", "color"],
              "circle-stroke-width": 2,
              "circle-stroke-color": theme === "light" ? "#ffffff" : "#0b1113",
            },
          });

          // Environmental & 2W Road hazards layer
          m.addLayer({
            id: "hazard-ring",
            type: "circle",
            source: "hazard-markers",
            paint: {
              "circle-radius": 13,
              "circle-color": ["get", "color"],
              "circle-opacity": 0.18,
              "circle-stroke-width": 1.8,
              "circle-stroke-color": ["get", "color"],
            },
          });
          m.addLayer({
            id: "hazard-dot",
            type: "circle",
            source: "hazard-markers",
            paint: {
              "circle-radius": 5,
              "circle-color": ["get", "color"],
              "circle-stroke-width": 1.5,
              "circle-stroke-color": theme === "light" ? "#ffffff" : "#0b1113",
            },
          });

          m.on("click", "intensity-dot", (ev) => {
            const props = ev.features?.[0]?.properties;
            if (!props) return;
            if (props.areaName) {
              setAreaFilter(props.areaName);
              setInspectorDismissed(false);
            }
            new maplibregl.Popup({ maxWidth: "240px" })
              .setLngLat(ev.features[0].geometry.coordinates)
              .setHTML(
                `<div class="ch-map-pop"><strong>${escapeHtml(props.displayName)}</strong><span>${props.genderBadge ? escapeHtml(props.genderBadge) + " · " : ""}${escapeHtml(props.areaName)}</span><p>${escapeHtml(props.note)}</p></div>`,
              )
              .addTo(m);
          });

          m.on("click", "acoustic-dot", (ev) => {
            const props = ev.features?.[0]?.properties;
            if (!props) return;
            if (props.areaName) {
              setAreaFilter(props.areaName);
              setInspectorDismissed(false);
            }
            new maplibregl.Popup({ maxWidth: "240px" })
              .setLngLat(ev.features[0].geometry.coordinates)
              .setHTML(
                `<div class="ch-map-pop"><strong>${escapeHtml(props.title)}</strong><span>${escapeHtml(props.subtitle)}</span><p>${escapeHtml(props.meta)}</p></div>`,
              )
              .addTo(m);
          });

          m.on("click", "hazard-ring", (ev) => {
            const props = ev.features?.[0]?.properties;
            if (!props) return;
            if (props.areaName) {
              setAreaFilter(props.areaName);
              setInspectorDismissed(false);
            }
            new maplibregl.Popup({ maxWidth: "250px" })
              .setLngLat(ev.features[0].geometry.coordinates)
              .setHTML(
                `<div class="ch-map-pop"><strong>${escapeHtml(props.title)}</strong><span>${escapeHtml(props.severity)} · ${escapeHtml(props.statusLabel)}</span><p>${escapeHtml(props.desc)}</p></div>`,
              )
              .addTo(m);
          });

          for (const layerId of ["intensity-dot", "acoustic-dot", "hazard-ring"]) {
            m.on("mouseenter", layerId, () => {
              m.getCanvas().style.cursor = "pointer";
            });
            m.on("mouseleave", layerId, () => {
              m.getCanvas().style.cursor = "";
            });
          }
          setMapReady(true);
        });
      } catch {
        /* ignore init abort */
      }
    })();
    return () => {
      c.abort();
      resizeObs?.disconnect();
      setMapReady(false);
      m?.remove();
    };
  }, [user, theme]);

  useEffect(() => {
    if (!mapReady || !mapRef.current) return;
    const m = mapRef.current;
    const isLightTheme = theme === "light";
    const now = Date.now();

    const activePresence = overlayVisible.presence
      ? presenceList.filter((p) => {
          if (p.expiresAt <= now) return false;
          const lvl = p.intensity || 2;
          if (lvl >= 3 && !mapLayers.high) return false;
          if (lvl === 2 && !mapLayers.steady) return false;
          if (lvl <= 1 && !mapLayers.quiet) return false;
          if (
            onlyCorridor &&
            areaFilter !== "All" &&
            String(p.areaName || "").toLowerCase() !== areaFilter.toLowerCase()
          ) {
            return false;
          }
          return true;
        })
      : [];

    m.getSource("human-intensity")?.setData({
      type: "FeatureCollection",
      features: activePresence.map((p) => ({
        type: "Feature",
        geometry: { type: "Point", coordinates: p.coords },
        properties: {
          displayName: p.displayName,
          genderBadge: p.genderBadge || "",
          areaName: p.areaName,
          note: p.note,
          intensity: p.intensity || 2,
          color:
            p.intensity >= 3
              ? isLightTheme
                ? "#16a34a"
                : "#c5f36a"
              : p.intensity === 2
                ? isLightTheme
                  ? "#0284c7"
                  : "#38bdf8"
                : isLightTheme
                  ? "#d97706"
                  : "#f59e0b",
        },
      })),
    });

    const activeAcoustic = overlayVisible.acoustic
      ? acousticSegments.filter(
          (o) =>
            (!o.time_window || o.time_window === acousticWindow) &&
            Number.isFinite(Number(o.center_lon)) &&
            Number.isFinite(Number(o.center_lat)),
        )
      : [];

    m.getSource("acoustic-segments")?.setData({
      type: "FeatureCollection",
      features: activeAcoustic.map((o) => {
        const band = classifyActivityVisualBand(o);
        const color =
          ACOUSTIC_BAND_COLORS[band] ||
          (o.sound_level_band === "high"
            ? "#f59e0b"
            : o.sound_level_band === "quiet"
              ? "#38bdf8"
              : "#a3e635");
        return {
          type: "Feature",
          geometry: { type: "Point", coordinates: [Number(o.center_lon), Number(o.center_lat)] },
          properties: {
            areaName: o.areaName || "",
            title: ACOUSTIC_CATEGORIES[o.sound_category] || "Acoustic Soundscape",
            subtitle: `${o.areaName ? o.areaName + " · " : ""}${ACOUSTIC_BAND_LABELS[band] || "Soundscape"}`,
            meta: `${o.estimated_db ? `~${o.estimated_db} dB · ` : ""}${o.observation_count || 1} local pass(es)`,
            color,
          },
        };
      }),
    });

    const activeHazardPts = overlayVisible.hazards
      ? [
          ...hazardsList.filter(
            (h) => Number.isFinite(Number(h.longitude)) && Number.isFinite(Number(h.latitude)),
          ),
          ...roadAnomalies
            .filter((r) => Number.isFinite(Number(r.longitude)) && Number.isFinite(Number(r.latitude)))
            .map((r) => ({
              id: `road-${r.segment_key}`,
              hazard_type: r.anomaly_type,
              severity: "moderate",
              verification_status: r.status || "corroborated",
              longitude: r.longitude,
              latitude: r.latitude,
              areaName: "Road Segment",
              description: `${ANOMALY_LABELS[r.anomaly_type] || r.anomaly_type} flagged across ${r.distinct_journeys || 2} commuter rides.`,
            })),
        ]
      : [];

    m.getSource("hazard-markers")?.setData({
      type: "FeatureCollection",
      features: activeHazardPts.map((h) => {
        const meta = HAZARD_TYPES[h.hazard_type];
        return {
          type: "Feature",
          geometry: { type: "Point", coordinates: [Number(h.longitude), Number(h.latitude)] },
          properties: {
            areaName: h.areaName || "",
            title: meta?.label || ANOMALY_LABELS[h.hazard_type] || "Street Hazard",
            severity: String(h.severity || "moderate").toUpperCase(),
            statusLabel: VERIFICATION_LABELS[h.verification_status] || "Reported",
            desc: h.description || "Commuter reported surface hazard.",
            color: meta?.color || "#ef4444",
          },
        };
      }),
    });
  }, [
    mapReady,
    presenceList,
    acousticSegments,
    acousticWindow,
    hazardsList,
    roadAnomalies,
    theme,
    mapLayers,
    overlayVisible,
    onlyCorridor,
    areaFilter,
  ]);

  function readCurrentGpsPosition(onSuccess, onFailure) {
    if (!navigator.geolocation) {
      onFailure("Device GPS is unavailable on this browser.");
      return;
    }
    let settled = false;
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        settled = true;
        onSuccess([pos.coords.longitude, pos.coords.latitude]);
      },
      () => {
        navigator.geolocation.getCurrentPosition(
          (pos) => {
            if (!settled) onSuccess([pos.coords.longitude, pos.coords.latitude]);
          },
          () => onFailure("Location permission denied or GPS unavailable."),
          { enableHighAccuracy: true, maximumAge: 10000, timeout: 9000 },
        );
      },
      { enableHighAccuracy: false, maximumAge: 60000, timeout: 6000 },
    );
  }

  async function toggleLiveGpsShare() {
    if (!user) return;
    if (liveGpsActive) {
      setLiveGpsActive(false);
      setLiveGpsExpiresAt(null);
      setPresenceList((curr) => curr.filter((p) => p.id !== "me-live"));
      try {
        localStorage.removeItem(LOCAL_LIVE_GPS_KEY);
      } catch {
        /* ignore */
      }
      if (supabase && user) {
        Promise.resolve(
          supabase.from("community_presence").delete().eq("user_id", user.id),
        ).catch(() => {});
      }
      return;
    }
    setLiveGpsError("");
    setLiveGpsExpiredNotice(false);
    setLiveGpsLoading(true);
    readCurrentGpsPosition(
      async (rawCoords) => {
        const fuzzed = fuzzStreetCoords(rawCoords);
        let detectedName = `Near ${fuzzed[1].toFixed(3)}, ${fuzzed[0].toFixed(3)}`;
        try {
          const label = await reverse(fuzzed);
          const clean = formatShortPlaceName(label);
          if (clean) detectedName = clean;
        } catch {
          /* keep fallback */
        }
        const expiresAt = Date.now() + liveGpsDurationMin * 60000;
        const expIso = new Date(expiresAt).toISOString();
        const shortName = liveGpsAnon
          ? "Commuter"
          : displayName.split(" ")[0] +
            (displayName.split(" ")[1] ? " " + displayName.split(" ")[1][0] + "." : "");
        const genderLabel =
          profile.gender && profile.gender !== "Prefer not to say" ? profile.gender : "";
        const myLiveEntry = {
          id: "me-live",
          displayName: shortName,
          genderBadge: genderLabel,
          areaName: detectedName,
          coords: fuzzed,
          note: liveGpsNote.trim() || "Live GPS street activity",
          intensity: liveGpsIntensity,
          expiresAt,
        };
        setLiveGpsLoading(false);
        setLiveGpsCoords(fuzzed);
        setLiveGpsArea(detectedName);
        setNewPostArea(detectedName);
        setLiveGpsActive(true);
        setLiveGpsExpiresAt(expiresAt);
        setNowTick(Date.now());
        emitWavyState("navigating", 2400);
        setPresenceList((curr) => [
          myLiveEntry,
          ...curr.filter((p) => p.id !== "me-live"),
        ]);
        try {
          localStorage.setItem(
            LOCAL_LIVE_GPS_KEY,
            JSON.stringify({
              areaName: detectedName,
              coords: fuzzed,
              note: myLiveEntry.note,
              intensity: liveGpsIntensity,
              anon: liveGpsAnon,
              durationMin: liveGpsDurationMin,
              expiresAt,
              entry: myLiveEntry,
            }),
          );
        } catch {
          /* ignore */
        }
        mapRef.current?.flyTo({ center: fuzzed, zoom: 14 });
        if (supabase && user) {
          Promise.resolve(
            supabase
              .from("community_presence")
              .upsert({
                user_id: user.id,
                display_name: shortName,
                gender_badge: genderLabel || "Commuter",
                area_name: detectedName,
                longitude: fuzzed[0],
                latitude: fuzzed[1],
                activity_note: myLiveEntry.note,
                intensity: liveGpsIntensity,
                expires_at: expIso,
                updated_at: new Date().toISOString(),
              }),
          ).catch(() => {});
        }
      },
      (errMsg) => {
        setLiveGpsLoading(false);
        setLiveGpsError(errMsg);
        emitWavyState("alert", 2000);
      },
    );
  }

  function detectMyApproximateStreet() {
    setLocError("");
    setLocatingGps(true);
    emitWavyState("searching", 4500);
    readCurrentGpsPosition(
      (rawCoords) => {
        setLocatingGps(false);
        const fuzzed = fuzzStreetCoords(rawCoords);
        setShareCoords(fuzzed);
        setPostPickerCoords(fuzzed);
        emitWavyState("safe", 1800);
        mapRef.current?.flyTo({ center: fuzzed, zoom: 14 });
        reverse(fuzzed)
          .then((label) => {
            const clean = formatShortPlaceName(label);
            if (clean) {
              setShareArea(clean);
              setNewPostArea(clean);
            }
          })
          .catch(() => {});
      },
      () => {
        setLocatingGps(false);
        emitWavyState("idle");
        setLocError("Could not read GPS — search any place or click Choose on map.");
      },
    );
  }

  async function toggleVoluntaryShare() {
    if (!user) return;
    if (reportPulseShared) {
      setReportPulseShared(false);
      setPresenceList((curr) => curr.filter((p) => p.id !== "me-report"));
      return;
    }
    const cleanArea = shareArea.trim() || "Local Corridor";
    const fuzzed = fuzzStreetCoords(shareCoords);
    const shortName = shareAnon
      ? "Commuter"
      : displayName.split(" ")[0] +
        (displayName.split(" ")[1] ? " " + displayName.split(" ")[1][0] + "." : "");
    const genderLabel =
      profile.gender && profile.gender !== "Prefer not to say" ? profile.gender : "";
    const myEntry = {
      id: "me-report",
      displayName: shortName,
      genderBadge: genderLabel,
      areaName: cleanArea,
      coords: fuzzed,
      note: shareNote.trim() || "Street intensity report",
      intensity: shareIntensity,
      expiresAt: Date.now() + 365 * 24 * ONE_HOUR_MS,
    };
    setReportPulseShared(true);
    setNewPostArea(cleanArea);
    setPresenceList((curr) => [myEntry, ...curr.filter((p) => p.id !== "me-report")]);
    mapRef.current?.flyTo({ center: fuzzed, zoom: 14 });
  }

  async function submitPost(e, overrideBody, overrideCat, overrideArea) {
    if (e) e.preventDefault();
    setCooldownError("");
    const text = (overrideBody ?? newPostText).trim();
    const requestedCat = overrideCat ?? newPostCat;
    const areaName = (overrideArea ?? newPostArea).trim() || "Local Corridor";
    if (!user || !text) return false;

    const initialTag = classifyCommunityPost(
      text,
      requestedCat === "Auto" ? "Route Advisory" : requestedCat,
    );
    const cd = checkPostCooldown(areaName, initialTag, cooldowns);
    if (cd.blocked) {
      const h = Math.floor(cd.remainingMin / 60);
      const m = cd.remainingMin % 60;
      const leftLabel = h > 0 ? `${h}h ${m}m` : `${m}m`;
      setCooldownError(
        `2-hour cooldown active for ${areaName} (${leftLabel} left) — ${initialTag} updates change over time at a spot.`,
      );
      return false;
    }

    const postId = `local-${Date.now()}`;
    const genderLabel =
      profile.gender && profile.gender !== "Prefer not to say" ? profile.gender : "";
    const entry = {
      id: postId,
      userId: user.id,
      authorName: displayName,
      authorGender: genderLabel,
      areaName,
      category: initialTag,
      body: text,
      helpfulCount: 1,
      replies: [],
      createdAt: Date.now(),
    };
    setPosts((curr) => [entry, ...curr]);
    emitWavyState("thinking", 2500);
    if (COOLDOWN_CATEGORIES.has(initialTag)) {
      setCooldowns((prev) => recordPostCooldown(areaName, initialTag, prev));
    }
    if (!overrideBody) {
      setNewPostText("");
      setActiveModal((curr) => (curr === "post" ? "" : curr));
    }

    // Background Gemini verification: keeps posting instant & spam-free
    verifyPostTagWithGemini(text, initialTag).then((refinedTag) => {
      emitWavyState("community", 2600);
      if (!refinedTag) return;
      setPosts((curr) =>
        curr.map((item) =>
          item.id === postId
            ? { ...item, category: refinedTag, aiVerified: true }
            : item,
        ),
      );
      if (COOLDOWN_CATEGORIES.has(refinedTag)) {
        setCooldowns((prev) => recordPostCooldown(areaName, refinedTag, prev));
      }
      if (supabase && user) {
        Promise.resolve(
          supabase
            .from("community_posts")
            .update({ category: refinedTag })
            .eq("user_id", user.id)
            .eq("body", text),
        ).catch(() => {});
      }
    });

    if (supabase && user) {
      Promise.resolve(
        supabase
          .from("community_posts")
          .insert({
            user_id: user.id,
            author_name: entry.authorName,
            author_gender: entry.authorGender || "Commuter",
            area_name: entry.areaName,
            category: entry.category,
            body: entry.body,
            helpful_count: 1,
          }),
      ).catch(() => {});
    }
    return true;
  }

  function toggleHelpful(postId) {
    const already = !!likedIds[postId];
    setLikedIds((curr) => ({ ...curr, [postId]: !already }));
    setPosts((curr) =>
      curr.map((item) =>
        item.id === postId
          ? { ...item, helpfulCount: Math.max(0, (item.helpfulCount || 0) + (already ? -1 : 1)) }
          : item,
      ),
    );
  }

  function deletePost(post) {
    setPosts((curr) => curr.filter((item) => item.id !== post.id));
    if (supabase && post.dbId && user) {
      Promise.resolve(
        supabase.from("community_posts").delete().eq("id", post.dbId),
      ).catch(() => {});
    }
  }

  function addReply(postId) {
    const txt = (replyDrafts[postId] || "").trim();
    if (!txt || !user) return;
    setPosts((curr) =>
      curr.map((p) =>
        p.id === postId
          ? {
              ...p,
              replies: [...(p.replies || []), { author: displayName, text: txt }],
            }
          : p,
      ),
    );
    setReplyDrafts((curr) => ({ ...curr, [postId]: "" }));
  }

  const postLocations = useMemo(() => {
    const counts = new Map();
    for (const p of posts) {
      const loc = String(p.areaName || "").trim();
      if (!loc) continue;
      counts.set(loc, (counts.get(loc) || 0) + 1);
    }
    return [...counts.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .map(([area, count]) => ({ area, count }));
  }, [posts]);

  const filteredPosts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const now = Date.now();
    const windowMs =
      timeWindow === "1h"
        ? ONE_HOUR_MS
        : timeWindow === "6h"
          ? 6 * ONE_HOUR_MS
          : timeWindow === "24h"
            ? 24 * ONE_HOUR_MS
            : 0;
    const list = posts.filter((p) => {
      if (areaFilter !== "All" && p.areaName !== areaFilter) return false;
      if (catFilter !== "All" && p.category !== catFilter) return false;
      if (windowMs && now - (p.createdAt || 0) > windowMs) return false;
      if (
        q &&
        !p.body.toLowerCase().includes(q) &&
        !p.areaName.toLowerCase().includes(q) &&
        !p.authorName.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
    const sorted = [...list];
    if (sortBy === "helpful") {
      sorted.sort((a, b) => (b.helpfulCount || 0) - (a.helpfulCount || 0));
    } else if (sortBy === "discussed") {
      sorted.sort((a, b) => (b.replies?.length || 0) - (a.replies?.length || 0));
    } else {
      sorted.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    }
    return sorted;
  }, [posts, areaFilter, catFilter, searchQuery, timeWindow, sortBy]);

  const liveMinsLeft =
    liveGpsActive && liveGpsExpiresAt
      ? Math.max(1, Math.ceil((liveGpsExpiresAt - nowTick) / 60000))
      : 0;
  const liveTimeText =
    liveMinsLeft >= 60
      ? `${Math.floor(liveMinsLeft / 60)}h ${liveMinsLeft % 60}m left`
      : `${liveMinsLeft}m left`;

  const areaDensity = useMemo(() => {
    const counts = {};
    for (const p of presenceList) {
      if (String(p.id).startsWith("seed-")) continue;
      const key = String(p.areaName || "").trim();
      if (!key) continue;
      counts[key] = (counts[key] || 0) + (p.intensity || 1);
    }
    for (const post of posts) {
      if (["post-1", "post-2", "post-3"].includes(post.id)) continue;
      const key = String(post.areaName || "").trim();
      if (!key) continue;
      counts[key] = (counts[key] || 0) + 1;
    }
    return Object.entries(counts)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5);
  }, [presenceList, posts]);

  const maxAreaDensity = useMemo(
    () => Math.max(1, ...areaDensity.map(([, v]) => v)),
    [areaDensity],
  );

  const previewMeta = COMMUNITY_STAGE_META[previewStage] || COMMUNITY_STAGE_META.active;

  const activeBeacons = useMemo(
    () => presenceList.filter((p) => p.expiresAt > nowTick),
    [presenceList, nowTick],
  );

  const visibleBeacons = useMemo(
    () =>
      activeBeacons.filter((p) => {
        const lvl = p.intensity || 2;
        if (lvl >= 3 && !mapLayers.high) return false;
        if (lvl === 2 && !mapLayers.steady) return false;
        if (lvl <= 1 && !mapLayers.quiet) return false;
        if (
          onlyCorridor &&
          areaFilter !== "All" &&
          String(p.areaName || "").toLowerCase() !== areaFilter.toLowerCase()
        ) {
          return false;
        }
        return true;
      }),
    [activeBeacons, mapLayers, onlyCorridor, areaFilter],
  );

  const categoryCounts = useMemo(() => {
    const map = { All: posts.length };
    for (const c of COMMUNITY_CATEGORIES) map[c] = 0;
    for (const p of posts) {
      map[p.category] = (map[p.category] || 0) + 1;
    }
    return map;
  }, [posts]);

  const recentContributors = useMemo(() => {
    const seen = new Set();
    const list = [];
    for (const b of activeBeacons) {
      const name = b.displayName || "Commuter";
      if (seen.has(name)) continue;
      seen.add(name);
      list.push({
        id: b.id,
        name,
        area: b.areaName,
        note: b.note,
        intensity: b.intensity,
        coords: b.coords,
      });
    }
    return list.slice(0, 6);
  }, [activeBeacons]);

  const activeCorridorName =
    areaFilter !== "All" ? areaFilter : postLocations[0]?.area || "";

  const corridorStats = useMemo(() => {
    if (!activeCorridorName) return null;
    const areaLower = activeCorridorName.toLowerCase();
    const areaPosts = posts.filter((p) => p.areaName === activeCorridorName);
    const activeCount = areaPosts.filter(
      (p) => p.category === "Active Crowd" || p.category === "Safe Check-in",
    ).length;
    const quietCount = areaPosts.filter(
      (p) => p.category === "Quiet / Dark Stretch",
    ).length;
    const opsCount = Math.max(0, areaPosts.length - activeCount - quietCount);
    const beaconsHere = activeBeacons.filter(
      (b) => String(b.areaName || "").toLowerCase() === areaLower,
    );
    const acousticHere = acousticSegments.filter(
      (a) =>
        (!a.time_window || a.time_window === acousticWindow) &&
        String(a.areaName || "").toLowerCase() === areaLower,
    );
    const hazardsHere = hazardsList.filter(
      (h) => String(h.areaName || "").toLowerCase() === areaLower,
    );
    const total = Math.max(1, areaPosts.length);
    const latestCoords =
      beaconsHere[0]?.coords ||
      (acousticHere[0] ? [acousticHere[0].center_lon, acousticHere[0].center_lat] : null) ||
      (hazardsHere[0] ? [hazardsHere[0].longitude, hazardsHere[0].latitude] : null) ||
      shareCoords;
    return {
      name: activeCorridorName,
      totalPosts: areaPosts.length,
      activeCount,
      quietCount,
      opsCount,
      activePct: Math.round((activeCount / total) * 100),
      quietPct: Math.round((quietCount / total) * 100),
      opsPct: Math.max(
        0,
        100 - Math.round((activeCount / total) * 100) - Math.round((quietCount / total) * 100),
      ),
      beaconCount: beaconsHere.length,
      acousticCount: acousticHere.length,
      topAcoustic: acousticHere[0] || null,
      hazardCount: hazardsHere.length,
      latestCoords,
    };
  }, [activeCorridorName, posts, activeBeacons, acousticSegments, acousticWindow, hazardsList, shareCoords]);

  // Live Open-Meteo passing weather check for the inspected street corridor
  useEffect(() => {
    if (!user || !corridorStats?.latestCoords) return;
    const [lon, lat] = corridorStats.latestCoords;
    const ac = new AbortController();
    fetchOpenMeteoSegmentWeather(lon, lat, Date.now(), ac.signal)
      .then((wx) => {
        if (!ac.signal.aborted && wx) setCorridorWeather(wx);
      })
      .catch(() => {});
    return () => ac.abort();
  }, [user, corridorStats?.name, corridorStats?.latestCoords?.[0], corridorStats?.latestCoords?.[1]]);

  const visibleAcousticSegments = useMemo(
    () =>
      acousticSegments.filter(
        (o) => !o.time_window || o.time_window === acousticWindow,
      ),
    [acousticSegments, acousticWindow],
  );

  const combinedHazardsCount = hazardsList.length + roadAnomalies.length;

  const hasActiveFilter =
    catFilter !== "All" ||
    areaFilter !== "All" ||
    timeWindow !== "all" ||
    searchQuery.trim().length > 0;

  function resetAllFilters() {
    setCatFilter("All");
    setAreaFilter("All");
    setTimeWindow("all");
    setSearchQuery("");
  }

  function toggleLayer(key) {
    setMapLayers((curr) => ({ ...curr, [key]: !curr[key] }));
  }

  function toggleOverlayLayer(key) {
    setOverlayVisible((curr) => ({ ...curr, [key]: !curr[key] }));
  }

  function focusAreaOnMapAndFeed(areaName) {
    setAreaFilter((curr) => {
      const next = curr === areaName ? "All" : areaName;
      if (next !== "All") setInspectorDismissed(false);
      return next;
    });
    const match =
      presenceList.find(
        (p) => p.areaName?.toLowerCase() === areaName.toLowerCase() && Array.isArray(p.coords),
      ) ||
      acousticSegments.find(
        (a) => a.areaName?.toLowerCase() === areaName.toLowerCase() && Number.isFinite(a.center_lon),
      );
    if (match) {
      const center = match.coords || [match.center_lon, match.center_lat];
      mapRef.current?.flyTo({ center, zoom: 14 });
    }
  }

  function stopWebAcousticMeter() {
    clearInterval(audioTimerRef.current);
    audioTimerRef.current = null;
    audioStreamRef.current?.getTracks().forEach((t) => t.stop());
    audioStreamRef.current = null;
    if (audioCtxRef.current && audioCtxRef.current.state !== "closed") {
      audioCtxRef.current.close().catch(() => {});
    }
    audioCtxRef.current = null;
    if (hasNativeAcousticSensing()) {
      window.WayoraNative?.stopAcousticSensing?.();
    }
    setMicActive(false);
    emitWavyState("idle");
  }

  async function toggleAcousticMeter() {
    setMicError("");
    if (micActive) {
      stopWebAcousticMeter();
      return;
    }
    if (hasNativeAcousticSensing()) {
      try {
        window.WayoraNative.startAcousticSensing();
        setMicActive(true);
        emitWavyState("acoustic");
      } catch {
        setMicError("Native acoustic sensor could not start — select ambience manually below.");
      }
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      setMicError("Microphone access unavailable in this browser — pick ambience manually below.");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      const ctx = new AudioCtx();
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 1024;
      analyser.smoothingTimeConstant = 0.72;
      source.connect(analyser);

      audioStreamRef.current = stream;
      audioCtxRef.current = ctx;
      setMicActive(true);
      emitWavyState("acoustic");

      const timeBuf = new Uint8Array(analyser.fftSize);
      const freqBuf = new Uint8Array(analyser.frequencyBinCount);

      audioTimerRef.current = setInterval(() => {
        analyser.getByteTimeDomainData(timeBuf);
        analyser.getByteFrequencyData(freqBuf);
        let sumSq = 0;
        for (let i = 0; i < timeBuf.length; i++) {
          const v = (timeBuf[i] - 128) / 128;
          sumSq += v * v;
        }
        const rms = Math.sqrt(sumSq / timeBuf.length);
        const estDb = Math.max(32, Math.min(92, Math.round(92 + 20 * Math.log10(Math.max(rms, 0.001)))));

        let lowEnergy = 0;
        let midEnergy = 0;
        for (let i = 1; i < Math.min(80, freqBuf.length); i++) {
          if (i < 16) lowEnergy += freqBuf[i];
          else midEnergy += freqBuf[i];
        }
        let band = "moderate";
        let cat = "moderate_traffic";
        let conf = 0.78;
        if (estDb < 46) {
          band = "quiet";
          cat = "quiet_ambient";
          conf = 0.81;
        } else if (estDb < 57) {
          band = "moderate";
          cat = midEnergy > lowEnergy * 1.1 ? "general_crowd" : "light_traffic";
          conf = 0.79;
        } else if (estDb < 70) {
          band = "moderate";
          cat = midEnergy > lowEnergy * 1.3 ? "general_crowd" : "moderate_traffic";
          conf = 0.83;
        } else {
          band = "high";
          cat = estDb >= 80 ? "construction_activity" : "heavy_traffic";
          conf = 0.86;
        }
        setMicDb(estDb);
        setMicBand(band);
        setMicCategory(cat);
        setMicConfidence(conf);
      }, 280);
    } catch {
      setMicError("Mic permission declined — choose street ambience manually below instead.");
    }
  }

  async function handleShareAcoustic(e) {
    if (e) e.preventDefault();
    if (!user) return;
    setAcousticSubmitting(true);
    setAcousticMsg("");
    const areaLabel = shareArea.trim() || activeCorridorName || "Local Corridor";
    const coords = fuzzStreetCoords(liveGpsCoords || shareCoords);
    const segId = `seg_${Math.round(coords[1] * 350)}_${Math.round(coords[0] * 350)}`;
    const bandValue =
      micCategory === "quiet_ambient"
        ? "quiet"
        : micCategory === "heavy_traffic" || micCategory === "construction_activity" || micCategory === "unusually_loud"
          ? "high"
          : micBand;

    const newObs = {
      segment_id: segId,
      areaName: areaLabel,
      center_lon: coords[0],
      center_lat: coords[1],
      sound_category: micCategory,
      sound_level_band: bandValue,
      confidence: micConfidence,
      observation_count: 2,
      contributing_sessions: 1,
      estimated_db: micDb,
      time_window: acousticWindow,
      last_observed_at: new Date().toISOString(),
    };

    try {
      await submitAggregatedAcousticObservation({
        coords,
        soundCategory: micCategory,
        confidence: micConfidence,
        soundLevelBand: bandValue,
        sourceType: hasNativeAcousticSensing() ? "ondevice_dsp" : "web_audio_spectrum",
      }).catch(() => {});

      setAcousticSegments((curr) => [
        newObs,
        ...curr.filter((s) => !(s.segment_id === segId && s.time_window === acousticWindow)),
      ]);
      setOverlayVisible((prev) => ({ ...prev, acoustic: true }));
      mapRef.current?.flyTo({ center: coords, zoom: 14 });

      if (alsoPostAcoustic) {
        const readable = ACOUSTIC_CATEGORIES[micCategory] || micCategory;
        await submitPost(
          null,
          `Soundscape at ${areaLabel}: ${readable} (~${micDb} dB ambient level, zero audio saved).`,
          bandValue === "quiet" ? "Quiet / Dark Stretch" : "Active Crowd",
          areaLabel,
        );
      }
      setAcousticMsg(`Shared acoustic snapshot for ${areaLabel} (~${micDb} dB).`);
      emitWavyState("safe", 2400);
      setTimeout(() => setAcousticMsg(""), 3800);
    } finally {
      setAcousticSubmitting(false);
    }
  }

  async function handleSubmitHazard(e) {
    if (e) e.preventDefault();
    if (!user) return;
    setHazardBusy(true);
    setHazardMsg("");
    const areaLabel = shareArea.trim() || activeCorridorName || "Local Corridor";
    const coords = fuzzStreetCoords(liveGpsCoords || shareCoords);
    const meta = HAZARD_TYPES[hazardType] || { label: hazardType };
    const cleanDesc =
      hazardDesc.trim() ||
      `${meta.label} reported on ${areaLabel} — watch footing / 2W braking distance.`;

    const localHazard = {
      id: `haz-${Date.now()}`,
      hazard_type: hazardType,
      severity: hazardSeverity,
      verification_status: "reported",
      areaName: areaLabel,
      longitude: coords[0],
      latitude: coords[1],
      affected_modes: hazardModes.length ? hazardModes : ["walk", "scooter"],
      description: cleanDesc,
      corroboration_count: 1,
      observed_at: new Date().toISOString(),
      expires_at: new Date(Date.now() + 18 * ONE_HOUR_MS).toISOString(),
    };

    try {
      await submitHazardObservation({
        hazard_type: hazardType,
        latitude: coords[1],
        longitude: coords[0],
        affected_modes: localHazard.affected_modes,
        severity: hazardSeverity,
        description: cleanDesc,
      }).catch(() => {});

      setHazardsList((curr) => [localHazard, ...curr]);
      setOverlayVisible((prev) => ({ ...prev, hazards: true }));
      mapRef.current?.flyTo({ center: coords, zoom: 14 });
      setHazardDesc("");
      setHazardMsg(`Logged ${meta.label} (${hazardSeverity}) near ${areaLabel}.`);
      emitWavyState("hazard", 2800);
      setTimeout(() => setHazardMsg(""), 3800);
    } finally {
      setHazardBusy(false);
    }
  }

  async function handleCorroborateHazard(h) {
    if (!h?.id || corroboratedIds[h.id]) return;
    setCorroboratedIds((curr) => ({ ...curr, [h.id]: true }));
    setHazardsList((curr) =>
      curr.map((item) =>
        item.id === h.id
          ? {
              ...item,
              corroboration_count: (item.corroboration_count || 1) + 1,
              verification_status:
                (item.corroboration_count || 1) + 1 >= 2 ? "corroborated" : item.verification_status,
            }
          : item,
      ),
    );
    if (!String(h.id).startsWith("seed-") && !String(h.id).startsWith("haz-")) {
      corroborateHazardObservation(h.id, "confirm").catch(() => {});
    }
  }

  function handleQuickCorridorVote(corridorName, intensityLvl) {
    if (!user) return;
    const match = presenceList.find(
      (p) => p.areaName?.toLowerCase() === corridorName.toLowerCase() && Array.isArray(p.coords),
    );
    const coords = fuzzStreetCoords(match?.coords || shareCoords);
    const labelText =
      intensityLvl >= 3
        ? "Busy evening crowd & open shops"
        : intensityLvl === 2
          ? "Steady pedestrian movement"
          : "Quiet stretch reported by commuter";
    const entry = {
      id: "me-report",
      displayName: displayName.split(" ")[0],
      genderBadge: profile.gender && profile.gender !== "Prefer not to say" ? profile.gender : "",
      areaName: corridorName,
      coords,
      note: labelText,
      intensity: intensityLvl,
      expiresAt: Date.now() + 2 * ONE_HOUR_MS,
    };
    setReportPulseShared(true);
    setShareArea(corridorName);
    setShareIntensity(intensityLvl);
    setShareNote(labelText);
    setPresenceList((curr) => [entry, ...curr.filter((p) => p.id !== "me-report")]);
    mapRef.current?.flyTo({ center: coords, zoom: 14 });
    setQuickVoteMsg(`Pinned "${intensityLvl >= 3 ? "Busy" : intensityLvl === 2 ? "Steady" : "Quiet"}" pulse at ${corridorName}`);
    setTimeout(() => setQuickVoteMsg(""), 3200);
  }

  // Trigger map resize cleanly if user switches to Map tab on mobile
  useEffect(() => {
    if (mobileTab === "map" && mapRef.current) {
      requestAnimationFrame(() => mapRef.current?.resize());
    }
  }, [mobileTab]);

  const getCommunityVoiceContext = () => ({
    screen: "community",
    activeCorridor: activeCorridorName || "All Bengaluru corridors",
    categoryFilter: catFilter,
    weather: corridorWeather
      ? {
          temperatureC: corridorWeather.temperatureC,
          condition: corridorWeather.condition,
          precipitationMm: corridorWeather.precipitationMm,
        }
      : null,
    corridorStats: corridorStats
      ? {
          name: corridorStats.name,
          totalPosts: corridorStats.totalPosts,
          activeCrowdCount: corridorStats.activeCount,
          quietStretchCount: corridorStats.quietCount,
          beaconCount: corridorStats.beaconCount,
          acousticCount: corridorStats.acousticCount,
          hazardCount: corridorStats.hazardCount,
        }
      : null,
    recentReports: posts.slice(0, 8).map((p) => ({
      author: p.authorName,
      area: p.areaName,
      category: p.category,
      note: p.body,
      helpfulCount: p.helpfulCount || 0,
    })),
    activeBeacons: activeBeacons.slice(0, 6).map((b) => ({
      area: b.areaName,
      note: b.note,
      intensity: b.intensity,
    })),
    acousticSegments: visibleAcousticSegments.slice(0, 5).map((a) => ({
      area: a.areaName,
      category: ACOUSTIC_CATEGORIES[a.sound_category] || a.sound_category,
      estimatedDb: a.estimated_db,
    })),
    activeHazards: hazardsList.slice(0, 6).map((h) => ({
      area: h.areaName,
      type: HAZARD_TYPES[h.hazard_type]?.label || h.hazard_type,
      severity: h.severity,
      description: h.description,
    })),
  });

  const handleCommunityVoiceToolCall = async (name, args = {}) => {
    if (name === "open_navigation_screen") {
      const target = String(args?.screen || "/explore").trim();
      if (target && target !== window.location.pathname) {
        window.location.assign(target);
      }
      return { ok: true, navigatedTo: target };
    }
    if (name === "filter_corridor" || name === "search_corridor") {
      const q = String(args?.corridor || args?.query || "").trim();
      if (q) {
        focusAreaOnMapAndFeed(q);
        return { ok: true, focusedCorridor: q };
      }
    }
    if (name === "open_community_action") {
      const act = String(args?.action || "post").toLowerCase();
      if (act === "beacon" || act === "live") setActiveModal("beacon");
      else if (act === "acoustic" || act === "sound") setActiveModal("acoustic");
      else if (act === "hazard" || act === "flood") setActiveModal("hazard");
      else if (act === "map") setMobileTab("map");
      else setActiveModal("post");
      return { ok: true, opened: act };
    }
    if (name === "get_live_gps") {
      detectMyApproximateStreet();
      return { ok: true, requested: true };
    }
    return { ok: true, info: "Community context returned from current live feed." };
  };

  const communityStarterPrompts = useMemo(
    () => [
      {
        label: `Any quiet stretches near ${activeCorridorName || "Indiranagar"}?`,
        prompt: `Are there any quiet or dark stretches reported near ${activeCorridorName || "Indiranagar"} right now, and what streets are active instead?`,
      },
      {
        label: "Where are open shops & busy crowds?",
        prompt: "Summarize which corridors currently have the most active crowds, open medical/shops, and live commuter beacons.",
      },
      {
        label: "Check hazards & evening soundscape",
        prompt: "Tell me about active hazards, flooded lanes, and noise/crowd soundscape observations reported nearby tonight.",
      },
    ],
    [activeCorridorName],
  );

  return (
    <main className="ch-shell">
      {/* HEADER BAR */}
      <header className="ch-header">
        <div className="wrap ch-header-inner">
          <div className="ch-brand-title">
            <small className="kicker">WAYORA COMMUNITY CIRCLE</small>
            <h1>Community Intel &amp; Street Pulse</h1>
            <p className="ch-mobile-sub">
              <span className="ch-live-status-dot" aria-hidden="true" />
              Bengaluru · {activeBeacons.length} beacons · {posts.length} street updates
            </p>
          </div>

          {user && (
            <div className="ch-header-actions">
              <button
                type="button"
                className={`ch-hdr-beacon-btn ${liveGpsActive ? "is-live" : ""}`}
                onClick={() => {
                  setActiveModal((curr) => (curr === "beacon" ? "" : "beacon"));
                  if (document.documentElement.classList.contains("wayora-native-app")) {
                    setCommunityPopup("live");
                  }
                }}
              >
                <LocateFixed size={15} />
                <span>{liveGpsActive ? `Live · ${liveTimeText}` : isMobileView ? "Live" : "Share Live (~120 m)"}</span>
              </button>

              <button
                type="button"
                className="ch-hdr-report-btn"
                onClick={() => setActiveModal((curr) => (curr === "post" ? "" : "post"))}
              >
                <Plus size={15} />
                <span>{isMobileView ? "Report" : "Post Street Update"}</span>
              </button>

              {/* Compact Native App Launchers */}
              <button
                type="button"
                className="ch-action-launch"
                onClick={() => setCommunityPopup("live")}
              >
                <LocateFixed size={15} />
                Live location
              </button>
              <button
                type="button"
                className="ch-action-launch pulse"
                onClick={() => setCommunityPopup("pulse")}
              >
                <Radio size={15} />
                Street pulse
              </button>
            </div>
          )}
        </div>
      </header>

      {/* ATMOSPHERIC INTERACTIVE ENTRANCE WHEN NOT SIGNED IN */}
      {!user ? (
        <section className="wrap ch-entrance">
          <div className="ch-entrance-hero">
            <div className="ch-entrance-copy">
              <span className="ch-eyebrow">
                <Sparkles size={13} /> COMMUNITY NIGHT NETWORK · LIVE STREET INTELLIGENCE
              </span>
              <h2>See real human footfall before you step out.</h2>
              <p>
                Verified commuters broadcast ~120 m privacy-fuzzed street presence, open storefront
                observations, transit updates, and companion walk check-ins across evening streets.
              </p>

              <div className="ch-entrance-cta">
                <button type="button" className="primary ch-google-hero-btn" onClick={onSignIn}>
                  Continue with Google — Enter Community <ArrowRight size={17} />
                </button>
                {onDemoSignIn && (
                  <button type="button" className="wl-demo-secondary-btn" onClick={onDemoSignIn}>
                    <Sparkles size={14} /> Instant Demo Login (Preview Signed-In Workspace)
                  </button>
                )}
                <small>
                  <ShieldCheck size={14} /> 1-click Google Sign-In · Permanent street reports ·
                  ~120 m privacy grid
                </small>
              </div>

              <div className="ch-entrance-metrics">
                <div>
                  <strong>Live</strong>
                  <span>Street beacons</span>
                </div>
                <div>
                  <strong>AI-tagged</strong>
                  <span>Corridor notes</span>
                </div>
                <div>
                  <strong>~120 m</strong>
                  <span>Privacy grid cell</span>
                </div>
              </div>
            </div>

            <div className="ch-entrance-preview">
              <div className="ch-radar-panel">
                <div className="ch-radar-top">
                  <span className="ch-radar-title-live">
                    <i className={`ch-live-dot is-${previewMeta.tone}`} aria-hidden="true" />
                    CORRIDOR FOOTFALL RADAR · LIVE PREVIEW
                  </span>
                  <span className={`is-${previewMeta.tone}`}>{previewMeta.status}</span>
                </div>

                <div className="ch-radar-stage">
                  <div className="ch-phone-map-stage">
                    <CommunityFootfallCanvas onPhaseChange={setPreviewStage} />
                    <div className="ch-stage-overlay-top">
                      <span className={`ch-stage-pill is-${previewMeta.tone}`}>
                        <i className={`ch-live-dot is-${previewMeta.tone}`} aria-hidden="true" />
                        {previewMeta.pillText}
                      </span>
                    </div>
                    <div className={`ch-stage-strip is-${previewMeta.tone}`}>
                      <strong>{previewMeta.stripTitle}</strong>
                      <span>{previewMeta.stripMetric}</span>
                    </div>
                  </div>

                  <div className={`ch-radar-readout is-${previewMeta.tone}`}>
                    <div>
                      <small>{previewMeta.modeLabel}</small>
                      <strong>{previewMeta.headline}</strong>
                      <p>{previewMeta.note}</p>
                    </div>
                    <div className="ch-radar-meter">
                      <span>Intensity {previewMeta.bars}/3</span>
                      <div className="ch-intensity-bars" aria-hidden="true">
                        {[1, 2, 3].map((stepIdx) => (
                          <i
                            key={stepIdx}
                            className={
                              stepIdx <= previewMeta.bars
                                ? previewMeta.tone === "quiet"
                                  ? "quiet"
                                  : "filled"
                                : ""
                            }
                          />
                        ))}
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              <div className="ch-preview-feed">
                <small>
                  <i className={`ch-live-dot is-${previewMeta.tone}`} aria-hidden="true" />
                  LIVE COMMUNITY FIELD STREAM
                </small>
                {previewStage === "quiet" ? (
                  <>
                    <div className="ch-preview-post is-quiet ch-fade-slide" key="feed-quiet">
                      <div className="ch-preview-post-meta">
                        <strong>Commuter Note · Side Lane</strong>
                        <span>Quiet / Dark Stretch</span>
                      </div>
                      <p>
                        Inner lane clears out after dusk — stick to the lit main avenue one block
                        over where late cafes stay open.
                      </p>
                    </div>
                    <div className="ch-preview-post" key="feed-grid">
                      <div className="ch-preview-post-meta">
                        <strong>Privacy-First Presence · ~120 m</strong>
                        <span>Fuzzed grid active</span>
                      </div>
                      <p>
                        Live GPS snaps automatically to a ~120 m street square so nearby commuters see
                        crowd activity without exact addresses.
                      </p>
                    </div>
                  </>
                ) : (
                  <>
                    <div className="ch-preview-post is-active ch-fade-slide" key="feed-active">
                      <div className="ch-preview-post-meta">
                        <strong>Commuter Note · Main Avenue</strong>
                        <span>Active Crowd</span>
                      </div>
                      <p>
                        Pharmacies, restaurants, and transit stops are brightly lit with steady
                        evening pedestrian movement along the corridor.
                      </p>
                    </div>
                    <div className="ch-preview-post" key="feed-transit">
                      <div className="ch-preview-post-meta">
                        <strong>Safe Check-In · Transit Stop</strong>
                        <span>Companion walk open</span>
                      </div>
                      <p>
                        Verified riders sharing evening arrivals and open storefronts near the
                        station exit.
                      </p>
                    </div>
                  </>
                )}
              </div>
            </div>
          </div>

          <div className="ch-pillars-strip">
            <div className="ch-pillar-item">
              <Radio size={17} />
              <div>
                <strong>Live Intensity Map</strong>
                <span>~120 m fuzzed presence &amp; open storefront signals</span>
              </div>
            </div>
            <div className="ch-pillar-item">
              <MessageSquare size={17} />
              <div>
                <strong>Permanent Corridor Threads</strong>
                <span>AI-classified crowd, lighting &amp; transit reports</span>
              </div>
            </div>
            <div className="ch-pillar-item">
              <Users size={17} />
              <div>
                <strong>Companion &amp; Safe-Arrival Pings</strong>
                <span>One-tap transit &amp; walk companion coordination</span>
              </div>
            </div>
            <div className="ch-pillar-item">
              <CheckCircle2 size={17} />
              <div>
                <strong>Anti-Spam 2h Cooldown</strong>
                <span>Accurate time-boxed street condition reports</span>
              </div>
            </div>
          </div>
        </section>
      ) : (
        <section
          className={`wrap ch-workspace ch-v2-workspace ${
            communityPopup ? `ch-popup-${communityPopup}` : ""
          }`}
        >
          {communityPopup && (
            <button
              type="button"
              className="ch-modal-backdrop"
              aria-label="Close community popup"
              onClick={() => setCommunityPopup("")}
            />
          )}

          {/* FROSTED GLASS UTILITY DOCK (Zero Redundant Beacon Card — Acoustic, Hazards & Co-Ride) */}
          <div className="ch-glass-dock" role="region" aria-label="Street sensing and commuter tools">
            <button
              type="button"
              className={`ch-dock-card ${activeModal === "acoustic" ? "is-open" : ""} ${micActive ? "is-live" : ""}`}
              onClick={() => setActiveModal("acoustic")}
            >
              <div className="ch-dock-icon is-ac">
                <Volume2 size={16} />
              </div>
              <div className="ch-dock-meta">
                <strong>Acoustic Soundscape</strong>
                <small>
                  {micActive
                    ? `Live ${micDb} dB · ${ACOUSTIC_CATEGORIES[micCategory] || micBand}`
                    : `${visibleAcousticSegments.length} segments · zero audio stored`}
                </small>
              </div>
              <ArrowRight size={14} className="ch-dock-arrow" />
            </button>

            <button
              type="button"
              className={`ch-dock-card ${activeModal === "hazard" ? "is-open" : ""}`}
              onClick={() => setActiveModal("hazard")}
            >
              <div className="ch-dock-icon is-hz">
                <AlertTriangle size={16} />
              </div>
              <div className="ch-dock-meta">
                <strong>Hazards &amp; 2W Surface</strong>
                <small>{combinedHazardsCount} flood, trench &amp; bump alerts live</small>
              </div>
              <ArrowRight size={14} className="ch-dock-arrow" />
            </button>

            <button
              type="button"
              className="ch-dock-card is-coride"
              onClick={() => setCoRideOpen(true)}
            >
              <div className="ch-dock-icon is-cr">
                <CarFront size={16} />
              </div>
              <div className="ch-dock-meta">
                <strong>Co-Ride Companion</strong>
                <small>20-min QR auto/cab pair · Private Guardian</small>
              </div>
              <ArrowRight size={14} className="ch-dock-arrow" />
            </button>
          </div>

          {/* GLASSY POPUP MODALS (Post Update w/ Map Picker, Live Beacon, Acoustic, Hazards) */}
          {(activeModal || communityPopup === "live") && (
            <div
              className="ch-glass-modal-backdrop"
              role="dialog"
              aria-modal="true"
              aria-label={
                activeModal === "post"
                  ? "Post Street Update"
                  : activeModal === "acoustic"
                    ? "Acoustic Soundscape Studio"
                    : activeModal === "hazard"
                      ? "Report Street Hazard"
                      : "Share Live Street Presence"
              }
              onClick={(e) => {
                if (e.target === e.currentTarget) {
                  setActiveModal("");
                  setCommunityPopup("");
                }
              }}
            >
              <div
                className={`ch-glass-modal ${
                  activeModal === "acoustic" || activeModal === "hazard" ? "is-wide" : ""
                }`}
              >
                {activeModal === "post" && (
                  <form className="ch-modal-body" onSubmit={submitPost}>
                    <div className="ch-modal-head">
                      <div>
                        <small className="ch-drawer-kicker">WAYORA STREET LOG · ~120 M PRIVACY</small>
                        <h3>Post Street Update</h3>
                      </div>
                      <button
                        type="button"
                        className="ch-close-inline"
                        aria-label="Close post popup"
                        onClick={() => setActiveModal("")}
                      >
                        <X size={15} />
                      </button>
                    </div>

                    {/* Street / Corridor + GPS + Choose on Map */}
                    <div className="ch-modal-loc-block">
                      <div className="ch-modal-loc-row">
                        <label className="ch-modal-field is-grow">
                          Street, metro or corridor
                          <LocationSearchInput
                            value={newPostArea}
                            biasCoords={postPickerCoords || shareCoords}
                            onChange={setNewPostArea}
                            onSelectPlace={({ name, coords }) => {
                              setNewPostArea(name);
                              setShareArea(name);
                              if (coords) {
                                const fuzzed = fuzzStreetCoords(coords);
                                setPostPickerCoords(fuzzed);
                                setShareCoords(fuzzed);
                              }
                            }}
                            placeholder="Search street, metro, or landmark…"
                          />
                        </label>
                        <div className="ch-modal-loc-btns">
                          <button
                            type="button"
                            className="ch-glass-chip-btn"
                            disabled={locatingGps}
                            onClick={detectMyApproximateStreet}
                          >
                            <LocateFixed size={14} />
                            {locatingGps ? "Locating…" : "Use GPS"}
                          </button>
                          <button
                            type="button"
                            className={`ch-glass-chip-btn ${postMapOpen ? "is-active" : ""}`}
                            aria-pressed={postMapOpen}
                            onClick={() => setPostMapOpen((v) => !v)}
                          >
                            <MapPin size={14} />
                            {postMapOpen ? "Hide map" : "Choose on map"}
                          </button>
                        </div>
                      </div>

                      {liveGpsActive && liveGpsArea && newPostArea !== liveGpsArea && (
                        <button
                          type="button"
                          className="ch-use-beacon-link"
                          onClick={() => {
                            setNewPostArea(liveGpsArea);
                            if (liveGpsCoords) setPostPickerCoords(liveGpsCoords);
                          }}
                        >
                          <Radio size={12} /> Snap to active live beacon ({liveGpsArea})
                        </button>
                      )}

                      {postMapOpen && (
                        <div className="ch-post-map-wrap">
                          <div ref={postMapEl} className="ch-post-map-canvas" />
                          <div className="ch-post-map-hint">
                            <span>
                              <MapPin size={12} />{" "}
                              {postPickerCoords
                                ? `Selected cell ~${postPickerCoords[1].toFixed(3)}, ${postPickerCoords[0].toFixed(3)}`
                                : "Tap anywhere on map to snap a ~120 m street cell"}
                            </span>
                            {newPostArea && <strong>{newPostArea}</strong>}
                          </div>
                        </div>
                      )}
                      {locError && <small className="ch-warn">{locError}</small>}
                    </div>

                    {/* Quick Templates + Category */}
                    <div className="ch-modal-templates-row">
                      <div className="ch-template-chips" role="group" aria-label="Quick update templates">
                        {[
                          {
                            label: "Shops & crowd active",
                            cat: "Active Crowd",
                            text: `Steady evening crowd and open shops along ${newPostArea.trim() || activeCorridorName || "this street"} right now.`,
                          },
                          {
                            label: "Safe arrival",
                            cat: "Safe Check-in",
                            text: `Reached ${newPostArea.trim() || activeCorridorName || "this stop"} safely — bright street lighting and regular autos.`,
                          },
                          {
                            label: "Walk companion",
                            cat: "Companion / Escort",
                            text: `Walking near ${newPostArea.trim() || activeCorridorName || "this corridor"} toward main transit — happy to walk alongside nearby commuters.`,
                          },
                          {
                            label: "Quiet stretch",
                            cat: "Quiet / Dark Stretch",
                            text: `Side stretch near ${newPostArea.trim() || activeCorridorName || "this lane"} is quiet after 9 PM — stick to the lit main road.`,
                          },
                        ].map((tpl) => (
                          <button
                            key={tpl.label}
                            type="button"
                            className="ch-tpl-btn"
                            onClick={() => {
                              setNewPostCat(tpl.cat);
                              setNewPostText(tpl.text);
                            }}
                          >
                            {tpl.label}
                          </button>
                        ))}
                      </div>

                      <label className="ch-modal-field is-cat">
                        Category
                        <select value={newPostCat} onChange={(e) => setNewPostCat(e.target.value)}>
                          <option value="Auto">Auto-tag (AI verified)</option>
                          {COMMUNITY_CATEGORIES.map((c) => (
                            <option key={c} value={c}>
                              {c}
                            </option>
                          ))}
                        </select>
                      </label>
                    </div>

                    <label className="ch-modal-field">
                      What are you noticing right now?
                      <textarea
                        rows={3}
                        value={newPostText}
                        onChange={(e) => setNewPostText(e.target.value)}
                        placeholder="Share open shops, metro/bus frequency, lighting, or quiet stretches…"
                      />
                    </label>

                    {cooldownError && <div className="ch-expired-notice">{cooldownError}</div>}

                    <div className="ch-modal-footer">
                      <small className="ch-composer-hint">
                        Crowd &amp; dark-stretch updates enforce a 2h spot cooldown.
                      </small>
                      <div className="ch-modal-cta-pair">
                        <button
                          type="button"
                          className="secondary"
                          onClick={() => setActiveModal("")}
                        >
                          Cancel
                        </button>
                        <button
                          type="submit"
                          className="primary compact"
                          disabled={!newPostText.trim()}
                        >
                          <Send size={14} /> Publish update
                        </button>
                      </div>
                    </div>
                  </form>
                )}

                {(activeModal === "beacon" || communityPopup === "live") && (
                  <div className="ch-modal-body">
                    <div className="ch-modal-head">
                      <div>
                        <small className="ch-drawer-kicker">PRIVACY-FUZZED LOCATION BEACON</small>
                        <h3>Share Live Street Presence (~120 m Cell)</h3>
                      </div>
                      <button
                        type="button"
                        className="ch-close-inline"
                        aria-label="Close live beacon popup"
                        onClick={() => {
                          setActiveModal("");
                          setCommunityPopup("");
                        }}
                      >
                        <X size={15} />
                      </button>
                    </div>

                    <div className="ch-beacon-grid">
                      <label>
                        Broadcast window
                        <select
                          value={liveGpsDurationMin}
                          disabled={liveGpsActive}
                          onChange={(e) => setLiveGpsDurationMin(Number(e.target.value))}
                        >
                          {DURATION_OPTIONS.map((opt) => (
                            <option key={opt.mins} value={opt.mins}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      </label>

                      <label>
                        Detected street cell
                        <input
                          type="text"
                          readOnly
                          className="ch-readonly-gps"
                          value={
                            liveGpsActive && liveGpsArea
                              ? liveGpsArea
                              : "Auto-snaps to ~120 m grid on approval"
                          }
                        />
                      </label>

                      <label className="ch-anon-check ch-beacon-anon">
                        <input
                          type="checkbox"
                          checked={liveGpsAnon}
                          onChange={(e) => setLiveGpsAnon(e.target.checked)}
                        />
                        Broadcast anonymously
                      </label>

                      <button
                        type="button"
                        className={`primary ch-share-cta ${liveGpsActive ? "active" : ""}`}
                        disabled={liveGpsLoading}
                        onClick={toggleLiveGpsShare}
                      >
                        <LocateFixed size={14} />
                        {liveGpsLoading
                          ? "Verifying GPS…"
                          : liveGpsActive
                            ? `Stop Beacon (${liveTimeText})`
                            : "Enable Live Beacon"}
                      </button>
                    </div>

                    {liveGpsError && <small className="ch-warn">{liveGpsError}</small>}
                    {liveGpsExpiredNotice && (
                      <div className="ch-expired-notice">
                        Your live GPS window ended automatically. Enable again anytime.
                      </div>
                    )}

                    {liveGpsActive && liveGpsArea && (
                      <div className="ch-presence-post-box">
                        <div className="ch-presence-post-head">
                          <strong>Quick field note from {liveGpsArea}</strong>
                          <span className="ch-timer-pill">{liveTimeText}</span>
                        </div>
                        <textarea
                          rows={2}
                          value={presencePostText}
                          onChange={(e) => setPresencePostText(e.target.value)}
                          placeholder={`Share open storefronts, lighting, or footfall at ${liveGpsArea}…`}
                        />
                        <div className="ch-presence-post-actions">
                          <button
                            type="button"
                            className="secondary"
                            onClick={() =>
                              setPresencePostText(
                                `Live from ${liveGpsArea}: steady evening footfall and open shops right now.`,
                              )
                            }
                          >
                            Auto-fill
                          </button>
                          <button
                            type="button"
                            className="primary compact"
                            disabled={!presencePostText.trim()}
                            onClick={async () => {
                              const ok = await submitPost(
                                null,
                                presencePostText,
                                "Auto",
                                liveGpsArea,
                              );
                              if (ok) {
                                setPresencePostText("");
                                setPresencePostSent(true);
                                setTimeout(() => setPresencePostSent(false), 3000);
                              }
                            }}
                          >
                            <Send size={12} /> {presencePostSent ? "Published" : "Publish to feed"}
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {activeModal === "acoustic" && communityPopup !== "live" && (
                  <div className="ch-modal-body">
                    <div className="ch-modal-head">
                      <div>
                        <small className="ch-drawer-kicker">ON-DEVICE ACOUSTIC SOUNDSCAPE · ZERO AUDIO SAVED</small>
                        <h3>Share Ambient Street Activity &amp; Compare Windows</h3>
                      </div>
                      <button
                        type="button"
                        className="ch-close-inline"
                        aria-label="Close acoustic popup"
                        onClick={() => setActiveModal("")}
                      >
                        <X size={15} />
                      </button>
                    </div>

                    <div className="ch-workbench-split">
                      <form className="ch-workbench-form" onSubmit={handleShareAcoustic}>
                        <div className="ch-meter-card">
                          <div className="ch-meter-top">
                            <button
                              type="button"
                              className={`ch-mic-btn ${micActive ? "is-listening" : ""}`}
                              onClick={toggleAcousticMeter}
                            >
                              {micActive ? <MicOff size={14} /> : <Mic size={14} />}
                              {micActive ? "Stop Local Meter" : "Measure Ambient Mic (Optional)"}
                            </button>
                            <span className="ch-db-readout">
                              <strong>~{micDb}</strong> dB · {Math.round(micConfidence * 100)}% conf
                            </span>
                          </div>
                          <div className="ch-db-bar-track" aria-hidden="true">
                            <span
                              className={`ch-db-bar-fill is-${micBand}`}
                              style={{ width: `${Math.min(100, Math.max(8, ((micDb - 30) / 62) * 100))}%` }}
                            />
                          </div>
                          <small className="ch-privacy-note">
                            Computes decibel &amp; spectrum in memory only — raw speech/audio never touches disk or servers.
                          </small>
                          {micError && <small className="ch-warn">{micError}</small>}
                        </div>

                        <div className="ch-wb-row-2">
                          <label>
                            Street / Corridor
                            <LocationSearchInput
                              value={shareArea}
                              biasCoords={shareCoords}
                              onChange={setShareArea}
                              onSelectPlace={({ name, coords }) => {
                                setShareArea(name);
                                setNewPostArea(name);
                                if (coords) setShareCoords(fuzzStreetCoords(coords));
                              }}
                              placeholder="Search corridor…"
                            />
                          </label>
                          <label>
                            Sound classification
                            <select
                              value={micCategory}
                              onChange={(e) => {
                                const cat = e.target.value;
                                setMicCategory(cat);
                                setMicBand(
                                  cat === "quiet_ambient"
                                    ? "quiet"
                                    : cat === "heavy_traffic" || cat === "construction_activity" || cat === "unusually_loud"
                                      ? "high"
                                      : "moderate",
                                );
                              }}
                            >
                              {Object.entries(ACOUSTIC_CATEGORIES).map(([k, label]) => (
                                <option key={k} value={k}>
                                  {label}
                                </option>
                              ))}
                            </select>
                          </label>
                        </div>

                        <div className="ch-wb-footer">
                          <label className="ch-anon-check">
                            <input
                              type="checkbox"
                              checked={alsoPostAcoustic}
                              onChange={(e) => setAlsoPostAcoustic(e.target.checked)}
                            />
                            Also add note to street feed
                          </label>
                          <button
                            type="submit"
                            className="primary compact"
                            disabled={acousticSubmitting}
                          >
                            <Volume2 size={14} />{" "}
                            {acousticSubmitting ? "Sharing…" : "Share Acoustic Segment"}
                          </button>
                        </div>
                        {acousticMsg && <div className="ch-vote-toast">{acousticMsg}</div>}
                      </form>

                      <div className="ch-workbench-side">
                        <div className="ch-wb-side-head">
                          <span>Window:</span>
                          <select
                            aria-label="Acoustic time window"
                            value={acousticWindow}
                            onChange={(e) => setAcousticWindow(e.target.value)}
                          >
                            {Object.entries(TIME_WINDOW_LABELS).map(([k, lbl]) => (
                              <option key={k} value={k}>
                                {lbl}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div className="ch-wb-list">
                          {visibleAcousticSegments.length === 0 ? (
                            <div className="ch-density-empty">
                              No acoustic segments logged for this window yet.
                            </div>
                          ) : (
                            visibleAcousticSegments.slice(0, 5).map((seg) => {
                              const band = classifyActivityVisualBand(seg);
                              const color =
                                ACOUSTIC_BAND_COLORS[band] ||
                                (seg.sound_level_band === "high" ? "#f59e0b" : "#38bdf8");
                              return (
                                <button
                                  key={`${seg.segment_id}-${seg.time_window}`}
                                  type="button"
                                  className="ch-wb-item"
                                  onClick={() => {
                                    if (Number.isFinite(Number(seg.center_lon))) {
                                      mapRef.current?.flyTo({
                                        center: [Number(seg.center_lon), Number(seg.center_lat)],
                                        zoom: 14,
                                      });
                                    }
                                    if (seg.areaName) setAreaFilter(seg.areaName);
                                    setActiveModal("");
                                  }}
                                >
                                  <span className="ch-wb-dot" style={{ background: color }} />
                                  <div className="ch-wb-item-main">
                                    <strong>{seg.areaName || "Street Segment"}</strong>
                                    <small>{ACOUSTIC_CATEGORIES[seg.sound_category] || seg.sound_category}</small>
                                  </div>
                                  <span className="ch-wb-metric">
                                    {seg.estimated_db ? `~${seg.estimated_db} dB` : `${seg.observation_count || 1}x`}
                                  </span>
                                </button>
                              );
                            })
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {activeModal === "hazard" && communityPopup !== "live" && (
                  <div className="ch-modal-body">
                    <div className="ch-modal-head">
                      <div>
                        <small className="ch-drawer-kicker">WEATHER &amp; 2-WHEELER ROAD SURFACE INTELLIGENCE</small>
                        <h3>Report Flood Spots, Excavations &amp; Rough Patches</h3>
                      </div>
                      <button
                        type="button"
                        className="ch-close-inline"
                        aria-label="Close hazards popup"
                        onClick={() => setActiveModal("")}
                      >
                        <X size={15} />
                      </button>
                    </div>

                    <div className="ch-workbench-split">
                      <form className="ch-workbench-form" onSubmit={handleSubmitHazard}>
                        <div className="ch-wb-row-2">
                          <label>
                            Corridor / Location
                            <LocationSearchInput
                              value={shareArea}
                              biasCoords={shareCoords}
                              onChange={setShareArea}
                              onSelectPlace={({ name, coords }) => {
                                setShareArea(name);
                                if (coords) setShareCoords(fuzzStreetCoords(coords));
                              }}
                              placeholder="Junction or cross road…"
                            />
                          </label>
                          <label>
                            Hazard category
                            <select
                              value={hazardType}
                              onChange={(e) => setHazardType(e.target.value)}
                            >
                              {Object.entries(HAZARD_TYPES).map(([k, meta]) => (
                                <option key={k} value={k}>
                                  {meta.label}
                                </option>
                              ))}
                            </select>
                          </label>
                        </div>

                        <div className="ch-wb-row-2">
                          <label>
                            Severity
                            <div className="ch-intensity-seg" role="group" aria-label="Hazard severity">
                              {[
                                { id: "low", label: "Low" },
                                { id: "moderate", label: "Moderate" },
                                { id: "high", label: "High" },
                                { id: "severe", label: "Severe" },
                              ].map((s) => (
                                <button
                                  key={s.id}
                                  type="button"
                                  className={hazardSeverity === s.id ? `is-selected lvl-${s.id === "low" ? 3 : s.id === "moderate" ? 2 : 1}` : ""}
                                  onClick={() => setHazardSeverity(s.id)}
                                >
                                  {s.label}
                                </button>
                              ))}
                            </div>
                          </label>

                          <label>
                            Short details
                            <input
                              type="text"
                              className="ch-note-input"
                              value={hazardDesc}
                              onChange={(e) => setHazardDesc(e.target.value)}
                              placeholder="e.g. Knee-deep puddle near underpass"
                            />
                          </label>
                        </div>

                        <div className="ch-wb-footer">
                          <div className="ch-mode-checks">
                            {[
                              { id: "walk", label: "Walk" },
                              { id: "scooter", label: "2W / Bike" },
                              { id: "car", label: "Car" },
                              { id: "bus", label: "Bus" },
                            ].map((m) => (
                              <label key={m.id} className="ch-anon-check">
                                <input
                                  type="checkbox"
                                  checked={hazardModes.includes(m.id)}
                                  onChange={(e) =>
                                    setHazardModes((curr) =>
                                      e.target.checked
                                        ? [...curr, m.id]
                                        : curr.filter((x) => x !== m.id),
                                    )
                                  }
                                />
                                {m.label}
                              </label>
                            ))}
                          </div>
                          <button type="submit" className="primary compact" disabled={hazardBusy}>
                            <AlertTriangle size={14} /> {hazardBusy ? "Saving…" : "Log Street Hazard"}
                          </button>
                        </div>
                        {hazardMsg && <div className="ch-vote-toast">{hazardMsg}</div>}
                      </form>

                      <div className="ch-workbench-side">
                        <div className="ch-wb-side-head">
                          <span>Active Reports &amp; 2W Anomalies</span>
                          <small>{combinedHazardsCount} live</small>
                        </div>
                        <div className="ch-wb-list">
                          {hazardsList.slice(0, 5).map((h) => {
                            const meta = HAZARD_TYPES[h.hazard_type];
                            const voted = !!corroboratedIds[h.id];
                            return (
                              <div key={h.id} className="ch-wb-hazard-row">
                                <button
                                  type="button"
                                  className="ch-wb-hazard-main"
                                  onClick={() => {
                                    if (Number.isFinite(Number(h.longitude))) {
                                      mapRef.current?.flyTo({
                                        center: [Number(h.longitude), Number(h.latitude)],
                                        zoom: 14,
                                      });
                                    }
                                    if (h.areaName) setAreaFilter(h.areaName);
                                    setActiveModal("");
                                  }}
                                >
                                  <span
                                    className="ch-wb-dot"
                                    style={{ background: meta?.color || "#f59e0b" }}
                                  />
                                  <div>
                                    <strong>
                                      {meta?.short || h.hazard_type} · {h.areaName || "Street"}
                                    </strong>
                                    <small>{h.description}</small>
                                  </div>
                                </button>
                                <button
                                  type="button"
                                  className={`ch-confirm-haz ${voted ? "is-done" : ""}`}
                                  disabled={voted}
                                  onClick={() => handleCorroborateHazard(h)}
                                >
                                  {voted ? "Verified" : `Still there · ${h.corroboration_count || 1}`}
                                </button>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* MOBILE-ONLY COMPACT QUICK CHIPS (Replaces bulky desktop dock cards on phones) */}
          <div className="ch-mobile-quick-strip" role="region" aria-label="Quick field tools">
            <button
              type="button"
              className={`ch-mchip ${micActive ? "is-live" : ""}`}
              onClick={() => setActiveModal("acoustic")}
            >
              <Volume2 size={14} />
              <span>{micActive ? `${micDb} dB` : "Sound"}</span>
            </button>
            <button
              type="button"
              className="ch-mchip"
              onClick={() => setActiveModal("hazard")}
            >
              <AlertTriangle size={14} />
              <span>Hazards ({combinedHazardsCount})</span>
            </button>
            <button
              type="button"
              className="ch-mchip"
              onClick={() => setCoRideOpen(true)}
            >
              <CarFront size={14} />
              <span>Co-Ride</span>
            </button>
            <button
              type="button"
              className={`ch-mchip ${mobileFiltersOpen || hasActiveFilter ? "is-active" : ""}`}
              onClick={() => setMobileFiltersOpen((v) => !v)}
            >
              <Search size={14} />
              <span>{mobileFiltersOpen ? "Hide filters" : "Filter"}</span>
            </button>
          </div>

          {/* MOBILE SWITCHER (2 Clean Views: Street Feed vs Map & Sensing) */}
          <div className="ch-mobile-tabs" role="tablist" aria-label="Community views">
            <button
              type="button"
              role="tab"
              aria-selected={mobileTab === "feed"}
              className={mobileTab === "feed" ? "active" : ""}
              onClick={() => setMobileTab("feed")}
            >
              <MessageSquare size={14} />
              Feed ({filteredPosts.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mobileTab === "map"}
              className={mobileTab === "map" ? "active" : ""}
              onClick={() => setMobileTab("map")}
            >
              <MapPin size={14} />
              Live Map ({visibleBeacons.length + hazardsList.length})
            </button>
          </div>

          {/* REIMAGINED 60 / 40 ASYMMETRIC OPERATIONS GRID */}
          <div className={`ch-op-grid is-mobile-${mobileTab}`}>
            {/* LEFT (~60%): FILTER RIBBON, CORRIDOR WEATHER & PULSE BRIEF, AND COMMUTER STREAM */}
            <div className="ch-op-stream ch-col-feed">
              {/* Mobile-only clean scrollable category pill strip (Photo-1 inspired) */}
              <div className="ch-mobile-cat-pills" role="tablist" aria-label="Filter reports by category">
                {CATEGORIES.map((c) => {
                  const shortLbl =
                    c === "All"
                      ? `All`
                      : c === "Quiet / Dark Stretch"
                        ? "Quiet"
                        : c === "Companion / Escort"
                          ? "Companion"
                          : c === "Transit / Metro"
                            ? "Transit"
                            : c;
                  const count = c === "All" ? posts.length : categoryCounts[c] || 0;
                  return (
                    <button
                      key={c}
                      type="button"
                      role="tab"
                      aria-selected={catFilter === c}
                      className={`ch-mpill ${catFilter === c ? "is-active" : ""}`}
                      onClick={() => setCatFilter(c)}
                    >
                      <span>{shortLbl}</span>
                      {c !== "All" && count > 0 && <b>{count}</b>}
                    </button>
                  );
                })}
              </div>

              {/* Inline Search + Compact Filters Ribbon (Always visible on desktop; collapsible on mobile) */}
              <div className={`ch-filter-ribbon ${mobileFiltersOpen ? "is-mobile-open" : ""}`}>
                <div className="ch-search-box">
                  <Search size={15} />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search roads, stops, or reports…"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      className="ch-clear-search"
                      aria-label="Clear search"
                      onClick={() => setSearchQuery("")}
                    >
                      <X size={14} />
                    </button>
                  )}
                </div>

                <select
                  aria-label="Filter by category"
                  className="ch-ribbon-select"
                  value={catFilter}
                  onChange={(e) => setCatFilter(e.target.value)}
                >
                  {CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c === "All" ? `All categories (${posts.length})` : `${c} (${categoryCounts[c] || 0})`}
                    </option>
                  ))}
                </select>

                <select
                  aria-label="Filter by corridor"
                  className="ch-ribbon-select"
                  value={areaFilter}
                  onChange={(e) => {
                    const val = e.target.value;
                    if (val === "All") setAreaFilter("All");
                    else focusAreaOnMapAndFeed(val);
                  }}
                >
                  <option value="All">All corridors ({postLocations.length})</option>
                  {postLocations.map(({ area, count }) => (
                    <option key={area} value={area}>
                      {area} ({count})
                    </option>
                  ))}
                </select>

                <div className="ch-sort-seg" role="group" aria-label="Recency window">
                  {[
                    { id: "all", label: "All" },
                    { id: "1h", label: "1h" },
                    { id: "6h", label: "6h" },
                  ].map((w) => (
                    <button
                      key={w.id}
                      type="button"
                      className={timeWindow === w.id ? "is-selected" : ""}
                      onClick={() => setTimeWindow(w.id)}
                    >
                      {w.label}
                    </button>
                  ))}
                </div>

                <div className="ch-sort-seg" role="group" aria-label="Sort street updates">
                  {[
                    { id: "recent", label: "Latest" },
                    { id: "helpful", label: "Helpful" },
                    { id: "discussed", label: "Replies" },
                  ].map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      className={sortBy === s.id ? "is-selected" : ""}
                      onClick={() => setSortBy(s.id)}
                    >
                      {s.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Action Strip (Triggers Glassy Popups) */}
              <div className="ch-stream-actions">
                <button
                  type="button"
                  className="ch-quick-btn is-primary-outline"
                  onClick={() => setActiveModal("post")}
                >
                  <Plus size={14} />
                  <span>Write street update</span>
                </button>
                <button
                  type="button"
                  className="ch-quick-btn"
                  onClick={() =>
                    submitPost(
                      null,
                      `Reached ${newPostArea.trim() || activeCorridorName || "this route"} safely — main street shops & lighting active.`,
                      "Safe Check-in",
                    )
                  }
                >
                  <CheckCircle2 size={14} />
                  <span>Safe arrival ping</span>
                </button>
                <button
                  type="button"
                  className="ch-quick-btn"
                  onClick={() => {
                    setNewPostCat("Companion / Escort");
                    setNewPostText(
                      `Walking near ${newPostArea.trim() || activeCorridorName || "this route"} toward the main transit stop — happy to walk alongside nearby commuters.`,
                    );
                    setActiveModal("post");
                  }}
                >
                  <Users size={14} />
                  <span>Walk companion</span>
                </button>
                <button
                  type="button"
                  className="ch-quick-btn"
                  onClick={() => setActiveModal("acoustic")}
                >
                  <Volume2 size={14} />
                  <span>Share sound</span>
                </button>
                <button
                  type="button"
                  className="ch-quick-btn"
                  onClick={() => setActiveModal("hazard")}
                >
                  <AlertTriangle size={14} />
                  <span>Log hazard</span>
                </button>
              </div>

              {/* Corridor Weather, Acoustic & Street Signal Brief */}
              {corridorStats && !inspectorDismissed && (areaFilter !== "All" || posts.length > 0) && (
                <section className="ch-corridor-brief" aria-label={`Corridor brief for ${corridorStats.name}`}>
                  <div className="ch-inspector-head">
                    <div>
                      <small className="ch-inspector-kicker">
                        {areaFilter !== "All" ? "SELECTED CORRIDOR BRIEF" : "TOP ACTIVE CORRIDOR"}
                      </small>
                      <div className="ch-brief-title-row">
                        <h3>{corridorStats.name}</h3>
                        {corridorWeather && (
                          <span className="ch-wx-inline">
                            <CloudRain size={13} />
                            {corridorWeather.temperatureC != null ? `${corridorWeather.temperatureC}°C · ` : ""}
                            {corridorWeather.condition}
                            {corridorWeather.precipitationMm > 0
                              ? ` (${corridorWeather.precipitationMm.toFixed(1)} mm/h)`
                              : ""}
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="ch-inspector-right">
                      <span className="ch-inspector-stat">
                        <strong>{corridorStats.totalPosts}</strong> notes ·{" "}
                        <strong>{corridorStats.beaconCount}</strong> pins ·{" "}
                        <strong>{corridorStats.acousticCount}</strong> acoustic ·{" "}
                        <strong>{corridorStats.hazardCount}</strong> hazards
                      </span>
                      <button
                        type="button"
                        className="ch-close-inline"
                        aria-label="Collapse corridor brief"
                        onClick={() => {
                          if (areaFilter !== "All") setAreaFilter("All");
                          else setInspectorDismissed(true);
                        }}
                      >
                        <X size={14} />
                      </button>
                    </div>
                  </div>

                  <div className="ch-ratio-track" aria-hidden="true">
                    {corridorStats.activePct > 0 && (
                      <span className="ch-ratio-seg is-active" style={{ width: `${corridorStats.activePct}%` }} />
                    )}
                    {corridorStats.opsPct > 0 && (
                      <span className="ch-ratio-seg is-ops" style={{ width: `${corridorStats.opsPct}%` }} />
                    )}
                    {corridorStats.quietPct > 0 && (
                      <span className="ch-ratio-seg is-quiet" style={{ width: `${corridorStats.quietPct}%` }} />
                    )}
                  </div>

                  <div className="ch-inspector-foot">
                    <div className="ch-ratio-legend">
                      <span>
                        <i className="is-active" /> Active / Safe ({corridorStats.activeCount})
                      </span>
                      <span>
                        <i className="is-ops" /> Transit / Advisories ({corridorStats.opsCount})
                      </span>
                      <span>
                        <i className="is-quiet" /> Quiet Stretch ({corridorStats.quietCount})
                      </span>
                      {corridorStats.topAcoustic && (
                        <span>
                          <Volume2 size={12} />{" "}
                          {ACOUSTIC_CATEGORIES[corridorStats.topAcoustic.sound_category] || "Acoustic"}
                        </span>
                      )}
                    </div>

                    <div className="ch-pulse-vote" role="group" aria-label={`Vote current street pulse at ${corridorStats.name}`}>
                      <small>Pulse now:</small>
                      <button
                        type="button"
                        className="is-quiet"
                        onClick={() => handleQuickCorridorVote(corridorStats.name, 1)}
                      >
                        Quiet
                      </button>
                      <button
                        type="button"
                        className="is-steady"
                        onClick={() => handleQuickCorridorVote(corridorStats.name, 2)}
                      >
                        Steady
                      </button>
                      <button
                        type="button"
                        className="is-busy"
                        onClick={() => handleQuickCorridorVote(corridorStats.name, 3)}
                      >
                        Busy Crowd
                      </button>
                    </div>
                  </div>
                  {quickVoteMsg && <div className="ch-vote-toast">{quickVoteMsg}</div>}
                </section>
              )}

              {/* Photo-1 Interactive Wavy Banner inside Community Stream */}
              <div className="ch-wavy-ask-bar" role="region" aria-label="Ask Wavy about local street reports">
                <div className="ch-wavy-ask-mascot" aria-hidden="true">
                  <WavyDropMascot size={42} state={wavyGlobalState} fullBody withHalo />
                </div>
                <button
                  type="button"
                  className="ch-wavy-ask-main"
                  onClick={() => openAskWavy({})}
                >
                  <strong>Ask Wavy about local reports</strong>
                  <span>
                    Check open shops, quiet blocks or hazards on{" "}
                    {activeCorridorName || "Bengaluru corridors"} tonight
                  </span>
                </button>
                <button
                  type="button"
                  className="ch-wavy-ask-mic"
                  aria-label="Ask Wavy by voice"
                  onClick={() => openAskWavy({})}
                >
                  <Mic size={16} />
                </button>
              </div>

              {hasActiveFilter && (
                <div className="ch-active-filter-strip">
                  <span>
                    Showing <strong>{filteredPosts.length}</strong> of {posts.length} updates
                    {catFilter !== "All" ? ` · ${catFilter}` : ""}
                    {areaFilter !== "All" ? ` · ${areaFilter}` : ""}
                    {timeWindow !== "all" ? ` · Last ${timeWindow}` : ""}
                  </span>
                  <button type="button" onClick={resetAllFilters}>
                    Reset filters
                  </button>
                </div>
              )}

              {/* PRESERVED MESSAGE & REPLY FEED */}
              <div className="ch-feed-list">
                {filteredPosts.length === 0 ? (
                  <div className="ch-empty">
                    <p>No street updates match this filter yet.</p>
                    {hasActiveFilter && (
                      <button type="button" className="secondary" onClick={resetAllFilters}>
                        Show all updates
                      </button>
                    )}
                  </div>
                ) : (
                  filteredPosts.map((p) => {
                    const isMine =
                      p.userId === user.id || p.authorName === displayName;
                    const initials = String(p.authorName || "W")
                      .split(" ")
                      .map((s) => s[0])
                      .join("")
                      .slice(0, 2)
                      .toUpperCase();
                    const timeStr = DateTime.fromMillis(p.createdAt)
                      .setZone("Asia/Kolkata")
                      .toFormat("d LLL, h:mm a");
                    return (
                      <article className="ch-post-card" key={p.id}>
                        <div className="ch-post-head">
                          <div className="ch-post-author-row">
                            <span className="ch-author-monogram" aria-hidden="true">
                              {initials}
                            </span>
                            <div>
                              <strong>{p.authorName}</strong>
                              <small>
                                {p.authorGender ? `${p.authorGender} · ` : ""}
                                <button
                                  type="button"
                                  className="ch-inline-loc-btn"
                                  title={`Focus map & feed on ${p.areaName}`}
                                  onClick={() => focusAreaOnMapAndFeed(p.areaName)}
                                >
                                  {p.areaName}
                                </button>
                                {` · ${timeStr}`}
                              </small>
                            </div>
                          </div>
                          <span
                            className="ch-cat-badge"
                            title={p.aiVerified ? "Verified by Gemini AI" : "Smart street tag"}
                          >
                            {p.category}
                          </span>
                        </div>
                        <p>{p.body}</p>
                        <div className="ch-post-actions">
                          <button
                            type="button"
                            className="ch-card-map-btn"
                            onClick={() => {
                              focusAreaOnMapAndFeed(p.areaName);
                              if (isMobileView) setMobileTab("map");
                            }}
                          >
                            <MapPin size={13} /> Map
                          </button>
                          <button
                            type="button"
                            className={likedIds[p.id] ? "liked" : ""}
                            onClick={() => toggleHelpful(p.id)}
                          >
                            <ThumbsUp size={13} /> {p.helpfulCount}
                          </button>
                          <button
                            type="button"
                            className={`ch-reply-toggle ${openReplyId === p.id ? "is-open" : ""}`}
                            onClick={() =>
                              setOpenReplyId((curr) => (curr === p.id ? null : p.id))
                            }
                          >
                            <MessageSquare size={13} />{" "}
                            {p.replies?.length ? `Reply (${p.replies.length})` : "Reply"}
                          </button>
                          {isMine && (
                            <button
                              type="button"
                              className="ch-del-btn"
                              onClick={() => deletePost(p)}
                              title="Delete your post"
                            >
                              <Trash2 size={13} /> Remove
                            </button>
                          )}
                        </div>

                        {p.replies?.length > 0 && (
                          <div className="ch-replies">
                            {p.replies.map((rep, idx) => (
                              <div key={idx}>
                                <strong>{rep.author}</strong> · {rep.text}
                              </div>
                            ))}
                          </div>
                        )}

                        <div className={`ch-reply-box ${openReplyId === p.id ? "is-open" : ""}`}>
                          <input
                            type="text"
                            placeholder="Add a street reply…"
                            value={replyDrafts[p.id] || ""}
                            onChange={(e) =>
                              setReplyDrafts((curr) => ({ ...curr, [p.id]: e.target.value }))
                            }
                            onKeyDown={(e) => {
                              if (e.key === "Enter") {
                                e.preventDefault();
                                addReply(p.id);
                              }
                            }}
                          />
                          <button type="button" onClick={() => addReply(p.id)}>
                            Reply
                          </button>
                        </div>
                      </article>
                    );
                  })
                )}
              </div>
            </div>

            {/* RIGHT (~40% STICKY): FROSTED CORRIDOR MAP WITH FLOATING GLASS HUD & FIELD STUDIO */}
            <aside className="ch-right-dock ch-col-map" aria-label="Live Corridor Map and Field Tools">
              <div className="ch-rail-surface ch-live-hero">
                <button
                  type="button"
                  className="ch-live-modal-close"
                  aria-label="Close street pulse popup"
                  onClick={() => setCommunityPopup("")}
                >
                  ×
                </button>
                <div className="ch-rail-head">
                  <div>
                    <h2>Live Corridor Map</h2>
                    <small className="ch-rail-sub">
                      {visibleBeacons.length} presence · {visibleAcousticSegments.length} acoustic ·{" "}
                      {combinedHazardsCount} hazards
                    </small>
                  </div>
                  <button
                    type="button"
                    className="ch-recenter-btn"
                    title="Post update pinned on map"
                    onClick={() => {
                      setPostMapOpen(true);
                      setActiveModal("post");
                    }}
                  >
                    <MapPin size={12} />
                    Drop Post
                  </button>
                </div>

                {/* Map Frame with Floating Translucent Glass HUD Overlays */}
                <div className="ch-map-frame">
                  <div ref={mapEl} className="ch-map-canvas" />

                  <div className="ch-map-hud-top">
                    <div className="ch-hud-layers" role="group" aria-label="Toggle map intelligence layers">
                      <button
                        type="button"
                        className={overlayVisible.presence ? "is-on" : ""}
                        onClick={() => toggleOverlayLayer("presence")}
                      >
                        <Users size={11} /> Presence
                      </button>
                      <button
                        type="button"
                        className={overlayVisible.acoustic ? "is-on is-ac" : ""}
                        onClick={() => toggleOverlayLayer("acoustic")}
                      >
                        <Volume2 size={11} /> Acoustic
                      </button>
                      <button
                        type="button"
                        className={overlayVisible.hazards ? "is-on is-hz" : ""}
                        onClick={() => toggleOverlayLayer("hazards")}
                      >
                        <AlertTriangle size={11} /> Hazards
                      </button>
                    </div>

                    <div className="ch-hud-actions">
                      <button
                        type="button"
                        className={`ch-hud-pill ${onlyCorridor ? "is-on" : ""}`}
                        onClick={() => setOnlyCorridor((v) => !v)}
                        title="Show only selected corridor pins"
                      >
                        <Navigation size={11} />
                        {onlyCorridor ? "Corridor" : "City"}
                      </button>
                      <button
                        type="button"
                        className="ch-hud-pill"
                        title="Recenter Bengaluru map"
                        onClick={() => mapRef.current?.flyTo({ center: [77.624, 12.968], zoom: 12 })}
                      >
                        <RotateCcw size={11} />
                      </button>
                    </div>
                  </div>

                  <div className="ch-map-legend" role="group" aria-label="Toggle crowd intensity layers">
                    <button
                      type="button"
                      className={mapLayers.high ? "is-on" : ""}
                      onClick={() => toggleLayer("high")}
                    >
                      <i style={{ background: theme === "light" ? "#16a34a" : "#c5f36a" }} /> High
                    </button>
                    <button
                      type="button"
                      className={mapLayers.steady ? "is-on" : ""}
                      onClick={() => toggleLayer("steady")}
                    >
                      <i style={{ background: theme === "light" ? "#0284c7" : "#38bdf8" }} /> Steady
                    </button>
                    <button
                      type="button"
                      className={mapLayers.quiet ? "is-on" : ""}
                      onClick={() => toggleLayer("quiet")}
                    >
                      <i style={{ background: theme === "light" ? "#d97706" : "#f59e0b" }} /> Quiet
                    </button>
                  </div>
                </div>

                {/* Tabbed Field Action Studio Below Map */}
                <div className="ch-field-studio">
                  <div className="ch-studio-tabs" role="tablist" aria-label="Map field contribution mode">
                    <button
                      type="button"
                      role="tab"
                      aria-selected={rightFieldTab === "pulse"}
                      className={rightFieldTab === "pulse" ? "is-selected" : ""}
                      onClick={() => setRightFieldTab("pulse")}
                    >
                      <MapPin size={13} /> Pin Pulse
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={rightFieldTab === "acoustic"}
                      className={rightFieldTab === "acoustic" ? "is-selected" : ""}
                      onClick={() => setRightFieldTab("acoustic")}
                    >
                      <Volume2 size={13} /> Sound
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={rightFieldTab === "hazard"}
                      className={rightFieldTab === "hazard" ? "is-selected" : ""}
                      onClick={() => setRightFieldTab("hazard")}
                    >
                      <AlertTriangle size={13} /> Hazard
                    </button>
                  </div>

                  {/* Common Geo Picker Row */}
                  <div className="ch-studio-loc">
                    <LocationSearchInput
                      value={shareArea}
                      biasCoords={shareCoords}
                      onChange={(val) => setShareArea(val)}
                      onSelectPlace={({ name, coords }) => {
                        setShareArea(name);
                        setNewPostArea(name);
                        if (coords) {
                          const fuzzed = fuzzStreetCoords(coords);
                          setShareCoords(fuzzed);
                          mapRef.current?.flyTo({ center: fuzzed, zoom: 14 });
                        }
                      }}
                      placeholder="Search street or pick on map…"
                    />
                    <div className="ch-btn-row">
                      <button
                        type="button"
                        className="secondary"
                        disabled={locatingGps}
                        onClick={detectMyApproximateStreet}
                      >
                        <LocateFixed size={13} /> {locatingGps ? "Locating…" : "GPS"}
                      </button>
                      <button
                        type="button"
                        className="secondary"
                        aria-pressed={pickingOnMap}
                        onClick={() => setPickingOnMap((v) => !v)}
                      >
                        <MapPin size={13} /> {pickingOnMap ? "Tap map now…" : "Pick on map"}
                      </button>
                    </div>
                    {locError && <small className="ch-warn">{locError}</small>}
                  </div>

                  {rightFieldTab === "pulse" && (
                    <div className="ch-studio-pane">
                      <div className="ch-intensity-seg" role="group" aria-label="Street intensity level">
                        {[
                          { val: 1, label: "Quiet" },
                          { val: 2, label: "Steady" },
                          { val: 3, label: "Busy Crowd" },
                        ].map((opt) => (
                          <button
                            key={opt.val}
                            type="button"
                            className={shareIntensity === opt.val ? `is-selected lvl-${opt.val}` : ""}
                            onClick={() => setShareIntensity(opt.val)}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>

                      <input
                        type="text"
                        className="ch-note-input"
                        maxLength={90}
                        value={shareNote}
                        onChange={(e) => setShareNote(e.target.value)}
                        placeholder="Short note (e.g. Shops open till 11 PM)"
                      />

                      <div className="ch-studio-cta-row">
                        <label className="ch-anon-check">
                          <input
                            type="checkbox"
                            checked={shareAnon}
                            onChange={(e) => setShareAnon(e.target.checked)}
                          />
                          Anon
                        </label>
                        <button
                          type="button"
                          className={`primary ch-share-cta ${reportPulseShared ? "active" : ""}`}
                          onClick={toggleVoluntaryShare}
                        >
                          {reportPulseShared ? "Remove pulse pin" : "Pin street pulse to map"}
                        </button>
                      </div>
                    </div>
                  )}

                  {rightFieldTab === "acoustic" && (
                    <form className="ch-studio-pane" onSubmit={handleShareAcoustic}>
                      <div className="ch-studio-ac-row">
                        <button
                          type="button"
                          className={`ch-mic-btn ${micActive ? "is-listening" : ""}`}
                          onClick={toggleAcousticMeter}
                        >
                          {micActive ? <MicOff size={13} /> : <Mic size={13} />}
                          {micActive ? `Stop (${micDb} dB)` : "Measure Mic"}
                        </button>
                        <select
                          aria-label="Acoustic sound category"
                          value={micCategory}
                          onChange={(e) => setMicCategory(e.target.value)}
                        >
                          {Object.entries(ACOUSTIC_CATEGORIES).map(([k, lbl]) => (
                            <option key={k} value={k}>
                              {lbl}
                            </option>
                          ))}
                        </select>
                      </div>
                      {micError && <small className="ch-warn">{micError}</small>}
                      <button
                        type="submit"
                        className="primary ch-share-cta"
                        disabled={acousticSubmitting}
                      >
                        <Volume2 size={14} /> Share Soundscape (~{micDb} dB)
                      </button>
                      {acousticMsg && <div className="ch-vote-toast">{acousticMsg}</div>}
                    </form>
                  )}

                  {rightFieldTab === "hazard" && (
                    <form className="ch-studio-pane" onSubmit={handleSubmitHazard}>
                      <div className="ch-studio-ac-row">
                        <select
                          aria-label="Hazard type"
                          value={hazardType}
                          onChange={(e) => setHazardType(e.target.value)}
                        >
                          {Object.entries(HAZARD_TYPES).map(([k, m]) => (
                            <option key={k} value={k}>
                              {m.label}
                            </option>
                          ))}
                        </select>
                        <select
                          aria-label="Hazard severity"
                          value={hazardSeverity}
                          onChange={(e) => setHazardSeverity(e.target.value)}
                        >
                          <option value="low">Low</option>
                          <option value="moderate">Moderate</option>
                          <option value="high">High</option>
                          <option value="severe">Severe</option>
                        </select>
                      </div>
                      <input
                        type="text"
                        className="ch-note-input"
                        value={hazardDesc}
                        onChange={(e) => setHazardDesc(e.target.value)}
                        placeholder="Describe pothole, waterlogging, or blockage…"
                      />
                      <button type="submit" className="primary ch-share-cta" disabled={hazardBusy}>
                        <AlertTriangle size={14} /> Pin Hazard to Corridor
                      </button>
                      {hazardMsg && <div className="ch-vote-toast">{hazardMsg}</div>}
                    </form>
                  )}
                </div>

                {/* Compact Switcher: Corridor Hotspots vs Nearby Check-Ins */}
                <div className="ch-rail-subblock">
                  <div className="ch-rail-subtabs" role="tablist" aria-label="Hotspots and check-ins">
                    <button
                      type="button"
                      role="tab"
                      aria-selected={rightListTab === "hotspots"}
                      className={rightListTab === "hotspots" ? "is-selected" : ""}
                      onClick={() => setRightListTab("hotspots")}
                    >
                      Corridor Hotspots ({areaDensity.length})
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={rightListTab === "checkins"}
                      className={rightListTab === "checkins" ? "is-selected" : ""}
                      onClick={() => setRightListTab("checkins")}
                    >
                      Nearby Check-Ins ({recentContributors.length})
                    </button>
                  </div>

                  {rightListTab === "hotspots" ? (
                    <div className="ch-pulse-list">
                      {areaDensity.length > 0 ? (
                        areaDensity.map(([area, score]) => {
                          const pct = Math.max(14, Math.round((score / maxAreaDensity) * 100));
                          return (
                            <button
                              type="button"
                              key={area}
                              className={`ch-pulse-row ${areaFilter === area ? "is-selected" : ""}`}
                              onClick={() => focusAreaOnMapAndFeed(area)}
                            >
                              <div className="ch-pulse-row-top">
                                <strong>{area}</strong>
                                <span>Pulse {score}</span>
                              </div>
                              <div className="ch-pulse-track" aria-hidden="true">
                                <span className="ch-pulse-fill" style={{ width: `${pct}%` }} />
                              </div>
                            </button>
                          );
                        })
                      ) : (
                        <div className="ch-density-empty">
                          Reported street hotspots will appear here in real time.
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="ch-contributors-list">
                      {recentContributors.map((c) => (
                        <button
                          key={c.id}
                          type="button"
                          className="ch-contributor-row"
                          onClick={() => {
                            if (Array.isArray(c.coords)) {
                              mapRef.current?.flyTo({ center: c.coords, zoom: 14 });
                            }
                            if (c.area) {
                              setAreaFilter(c.area);
                              setInspectorDismissed(false);
                            }
                          }}
                        >
                          <div className="ch-contributor-main">
                            <strong>{c.name}</strong>
                            <small>{c.area}</small>
                          </div>
                          <span className={`ch-intensity-tag lvl-${c.intensity || 2}`}>
                            {c.intensity >= 3 ? "High" : c.intensity === 2 ? "Steady" : "Quiet"}
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </aside>
          </div>
        </section>
      )}

      {/* Privacy-First Shared Auto / Cab Companion Modal */}
      <CoRideModal
        open={coRideOpen}
        onClose={() => setCoRideOpen(false)}
        user={user}
        onLogin={onSignIn}
        displayName={displayName}
        destinationLabel={activeCorridorName || shareArea}
      />

      {/* Live Wavy AI Companion inside Community Section */}
      <GeminiVoiceAssistant
        getContext={getCommunityVoiceContext}
        onToolCall={handleCommunityVoiceToolCall}
        gpsReady={Boolean(liveGpsCoords)}
        onRequestGps={detectMyApproximateStreet}
        isMobile={isMobileView}
        hideFab={isMobileView}
        subtitleTag="Community AI"
        starterPrompts={communityStarterPrompts}
      />
    </main>
  );
}
