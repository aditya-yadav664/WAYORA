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
  ArrowRight,
  CheckCircle2,
  Clock,
  LocateFixed,
  MapPin,
  MessageSquare,
  Radio,
  Search,
  Send,
  ShieldCheck,
  Sparkles,
  ThumbsUp,
  Trash2,
  Users,
} from "lucide-react";
import { DateTime } from "luxon";
import "./community-hub.css";

const CATEGORIES = ["All", ...COMMUNITY_CATEGORIES];
const ONE_HOUR_MS = 60 * 60 * 1000;
const LOCAL_LIVE_GPS_KEY = "wayora_live_gps_v1";
const LOCAL_COOLDOWN_KEY = "wayora_crowd_cooldown_v1";
const DURATION_OPTIONS = [
  { mins: 30, label: "30 mins" },
  { mins: 60, label: "1 hour (60 mins)" },
  { mins: 90, label: "1 hr 30 mins" },
  { mins: 120, label: "2 hours" },
  { mins: 150, label: "2 hr 30 mins" },
  { mins: 180, label: "3 hours" },
  { mins: 240, label: "4 hours" },
];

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
  const mapEl = useRef(null);
  const mapRef = useRef(null);
  const [mapReady, setMapReady] = useState(false);
  const [communityPopup, setCommunityPopup] = useState("");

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
    window.addEventListener("wayora:android-back", onBack);
    return () => window.removeEventListener("wayora:android-back", onBack);
  }, [communityPopup, pickingOnMap]);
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

  // Init MapLibre intensity map when signed in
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
          m.addLayer({
            id: "intensity-halo",
            type: "circle",
            source: "human-intensity",
            paint: {
              "circle-radius": ["*", ["get", "intensity"], 16],
              "circle-color": ["get", "color"],
              "circle-opacity": theme === "light" ? 0.2 : 0.24,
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
          m.on("click", "intensity-dot", (ev) => {
            const props = ev.features?.[0]?.properties;
            if (!props) return;
            new maplibregl.Popup({ maxWidth: "240px" })
              .setLngLat(ev.features[0].geometry.coordinates)
              .setHTML(
                `<div class="ch-map-pop"><strong>${props.displayName}</strong><span>${props.genderBadge ? props.genderBadge + " · " : ""}${props.areaName}</span><p>${props.note}</p></div>`,
              )
              .addTo(m);
          });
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
    const isLightTheme = theme === "light";
    const active = presenceList.filter((p) => p.expiresAt > Date.now());
    const features = active.map((p) => ({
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
    }));
    mapRef.current
      .getSource("human-intensity")
      ?.setData({ type: "FeatureCollection", features });
  }, [mapReady, presenceList, theme]);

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
      },
    );
  }

  function detectMyApproximateStreet() {
    setLocError("");
    setLocatingGps(true);
    readCurrentGpsPosition(
      (rawCoords) => {
        setLocatingGps(false);
        const fuzzed = fuzzStreetCoords(rawCoords);
        setShareCoords(fuzzed);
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
        setLocError("Could not read GPS — search any place or click Pick on map.");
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
    if (COOLDOWN_CATEGORIES.has(initialTag)) {
      setCooldowns((prev) => recordPostCooldown(areaName, initialTag, prev));
    }
    if (!overrideBody) setNewPostText("");

    // Background Gemini verification: keeps posting instant & spam-free
    verifyPostTagWithGemini(text, initialTag).then((refinedTag) => {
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
    return posts.filter((p) => {
      if (areaFilter !== "All" && p.areaName !== areaFilter) return false;
      if (catFilter !== "All" && p.category !== catFilter) return false;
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
  }, [posts, areaFilter, catFilter, searchQuery]);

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
      .slice(0, 4);
  }, [presenceList, posts]);

  const previewMeta = COMMUNITY_STAGE_META[previewStage] || COMMUNITY_STAGE_META.active;

  function focusAreaOnMapAndFeed(areaName) {
    setAreaFilter((curr) => (curr === areaName ? "All" : areaName));
    const match = presenceList.find(
      (p) => p.areaName?.toLowerCase() === areaName.toLowerCase() && Array.isArray(p.coords),
    );
    if (match) {
      mapRef.current?.flyTo({ center: match.coords, zoom: 14 });
    }
  }

  return (
    <main className="ch-shell">
      {/* HEADER BAR */}
      <header className="ch-header">
        <div className="wrap ch-header-inner">
          <div className="ch-brand-title">
            <small className="kicker">WAYORA COMMUNITY CIRCLE</small>
            <h1>Street Pulse &amp; Live Field Notes</h1>
          </div>

          {user && (
            <div className="ch-header-actions">
              <div className="ch-header-telemetry" aria-label="Network activity summary">
                <span>
                  <strong>{presenceList.filter((p) => p.expiresAt > Date.now()).length}</strong>{" "}
                  live beacons
                </span>
                <span>
                  <strong>{posts.length}</strong> corridor notes
                </span>
                <span>~120 m privacy grid</span>
              </div>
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
        <section className={`wrap ch-workspace ${communityPopup ? `ch-popup-${communityPopup}` : ""}`}>
          {communityPopup && (
            <button
              type="button"
              className="ch-modal-backdrop"
              aria-label="Close community popup"
              onClick={() => setCommunityPopup("")}
            />
          )}
          {/* LIVE GPS STREET ACTIVITY DOCK (GPS-ONLY ON APPROVAL, 30-MIN INTERVALS) */}
          <div className={`ch-card ch-live-activity-hero ${liveGpsActive ? "is-broadcasting" : ""}`}>
            <button
              type="button"
              className="ch-live-modal-close"
              aria-label="Close live location popup"
              onClick={() => setCommunityPopup("")}
            >
              ×
            </button>
            <div className="ch-card-head">
              <div className="ch-hero-title-group">
                <span>
                  <LocateFixed size={17} /> Live Device Beacon
                </span>
                <small className="ch-hero-sub">
                  Broadcasts real device GPS snapped to a ~120 m street cell so nearby commuters see
                  live evening presence.
                </small>
              </div>
              <span className={`ch-live-badge ${liveGpsActive ? "on" : ""}`}>
                {liveGpsActive ? (
                  <>
                    <Clock size={12} /> Broadcasting · {liveTimeText}
                  </>
                ) : (
                  "Standby · ~120 m cell"
                )}
              </span>
            </div>

            <div className="ch-live-hero-grid ch-live-hero-grid-2">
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
                Detected live corridor
                <input
                  type="text"
                  readOnly
                  className="ch-readonly-gps"
                  value={
                    liveGpsActive && liveGpsArea
                      ? liveGpsArea
                      : "Auto-detected from device GPS when approved"
                  }
                />
              </label>
            </div>

            <div className="ch-live-hero-footer">
              <label className="ch-anon-check">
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
                <LocateFixed size={15} />
                {liveGpsLoading
                  ? "Verifying device GPS…"
                  : liveGpsActive
                    ? `Stop Live Beacon (${liveTimeText})`
                    : `Approve & Share Live Location (${DURATION_OPTIONS.find((d) => d.mins === liveGpsDurationMin)?.label || `${liveGpsDurationMin}m`})`}
              </button>
            </div>

            {liveGpsError && <small className="ch-warn">{liveGpsError}</small>}
            {liveGpsExpiredNotice && (
              <div className="ch-expired-notice">
                Your live GPS sharing window ended automatically. Approve again whenever you want
                to resume broadcasting live street presence.
              </div>
            )}

            {liveGpsActive && liveGpsArea && (
              <div className="ch-presence-post-box">
                <div className="ch-presence-post-head">
                  <strong>Publish live note from {liveGpsArea}</strong>
                  <span className="ch-timer-pill">GPS Verified · {liveTimeText}</span>
                </div>
                <textarea
                  rows={2}
                  value={presencePostText}
                  onChange={(e) => setPresencePostText(e.target.value)}
                  placeholder={`Share live lighting, shops, or crowd level at ${liveGpsArea}…`}
                />
                <div className="ch-presence-post-actions">
                  <button
                    type="button"
                    className="secondary"
                    onClick={() =>
                      setPresencePostText(
                        `Live from ${liveGpsArea}: ${
                          liveGpsIntensity >= 3
                            ? "steady evening footfall and open shops right now."
                            : liveGpsIntensity === 2
                              ? "moderate street movement and active main road traffic."
                              : "stretch feels quiet right now — stay on main road."
                        }${liveGpsNote.trim() ? ` (${liveGpsNote.trim()})` : ""}`,
                      )
                    }
                  >
                    Auto-fill corridor note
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
                    <Send size={13} />{" "}
                    {presencePostSent ? "Published ✓" : "Publish to feed"}
                  </button>
                </div>
              </div>
            )}
          </div>

          <div className="ch-main-grid">
          {/* LEFT: STREET INTENSITY RADAR & REPORT */}
          <div className="ch-left-col">
            <div className="ch-card ch-live-hero">
              <button
                type="button"
                className="ch-live-modal-close"
                aria-label="Close street pulse popup"
                onClick={() => setCommunityPopup("")}
              >
                ×
              </button>
              <div className="ch-card-head">
                <div className="ch-hero-title-group">
                  <span>
                    <Radio size={17} /> Live Street Pulse &amp; Intensity Map
                  </span>
                  <small className="ch-hero-sub">
                    Click hotspots below to filter threads or pick any Bengaluru street on the map.
                  </small>
                </div>
                <span className={`ch-live-badge ${reportPulseShared ? "on" : ""}`}>
                  {reportPulseShared ? "Shared" : "Live Map"}
                </span>
              </div>

              <div className="ch-map-frame">
                <div ref={mapEl} className="ch-map-canvas" />
                <div className="ch-map-legend">
                  <span>
                    <i style={{ background: theme === "light" ? "#16a34a" : "#c5f36a" }} /> High crowd
                  </span>
                  <span>
                    <i style={{ background: theme === "light" ? "#0284c7" : "#38bdf8" }} /> Steady
                  </span>
                  <span>
                    <i style={{ background: theme === "light" ? "#d97706" : "#f59e0b" }} /> Quiet
                  </span>
                </div>
              </div>

              <div className="ch-density-strip">
                {areaDensity.length > 0 ? (
                  areaDensity.map(([area, score]) => (
                    <button
                      type="button"
                      key={area}
                      className={`ch-density-chip ${areaFilter === area ? "is-selected" : ""}`}
                      onClick={() => focusAreaOnMapAndFeed(area)}
                    >
                      <strong>{area}</strong>
                      <small>Pulse {score}</small>
                    </button>
                  ))
                ) : (
                  <div className="ch-density-empty">
                    Reported street hotspots will surface here in real time.
                  </div>
                )}
              </div>

              <div className="ch-pulse-divider" />

              <div className="ch-share-controls">
                <label>
                  Street / place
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
                    placeholder="Search any road, metro, college…"
                  />
                </label>
                <label>
                  Street intensity level
                  <select
                    value={shareIntensity}
                    onChange={(e) => setShareIntensity(Number(e.target.value))}
                  >
                    <option value={3}>High human presence</option>
                    <option value={2}>Steady footfall</option>
                    <option value={1}>Quiet stretch</option>
                  </select>
                </label>
              </div>

              <input
                type="text"
                className="ch-note-input"
                maxLength={90}
                value={shareNote}
                onChange={(e) => setShareNote(e.target.value)}
                placeholder="e.g. Shops open, active metro crowd"
              />

              <div className="ch-btn-row">
                <button
                  type="button"
                  className="secondary"
                  disabled={locatingGps}
                  onClick={detectMyApproximateStreet}
                >
                  <LocateFixed size={14} /> {locatingGps ? "Locating…" : "Use GPS"}
                </button>
                <button
                  type="button"
                  className="secondary"
                  aria-pressed={pickingOnMap}
                  onClick={() => setPickingOnMap((v) => !v)}
                >
                  <MapPin size={14} /> {pickingOnMap ? "Tap map now…" : "Pick on map"}
                </button>
                <label className="ch-anon-check">
                  <input
                    type="checkbox"
                    checked={shareAnon}
                    onChange={(e) => setShareAnon(e.target.checked)}
                  />
                  Anonymous
                </label>
              </div>

              {locError && <small className="ch-warn">{locError}</small>}

              <button
                type="button"
                className={`primary ch-share-cta ${reportPulseShared ? "active" : ""}`}
                onClick={toggleVoluntaryShare}
              >
                {reportPulseShared
                  ? "Remove street intensity report"
                  : "Pin street intensity to map"}
              </button>
            </div>
          </div>

          {/* RIGHT: STREET FEED, SEARCH & QUICK SAFETY PINGS */}
          <div className="ch-right-col">
            <form className="ch-card ch-composer" onSubmit={submitPost}>
              <div className="ch-card-head">
                <span>
                  <MessageSquare size={17} /> Post Street Update
                </span>
                <div className="ch-quick-pings">
                  <button
                    type="button"
                    onClick={() =>
                      submitPost(
                        null,
                        `Reached ${newPostArea.trim() || "this route"} safely — main street shops & streetlights are active.`,
                        "Safe Check-in",
                      )
                    }
                  >
                    <CheckCircle2 size={13} /> Safe-Arrival Ping
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setNewPostCat("Companion / Escort");
                      setNewPostText(
                        `Walking near ${newPostArea.trim() || "this route"} toward the main transit stop — happy to walk alongside nearby commuters.`,
                      );
                    }}
                  >
                    <Users size={13} /> Companion Ping
                  </button>
                </div>
              </div>

              <div className="ch-post-meta">
                <LocationSearchInput
                  value={newPostArea}
                  biasCoords={shareCoords}
                  onChange={setNewPostArea}
                  onSelectPlace={({ name }) => setNewPostArea(name)}
                  placeholder="Enter any street, metro, or area…"
                />
                <select value={newPostCat} onChange={(e) => setNewPostCat(e.target.value)}>
                  <option value="Auto">Auto-tag (AI verified)</option>
                  {COMMUNITY_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>

              <textarea
                rows={2}
                value={newPostText}
                onChange={(e) => setNewPostText(e.target.value)}
                placeholder="Share route advisories, open shops, metro/bus frequency, or quiet stretches…"
              />

              <div className="ch-composer-footer">
                <small className="ch-composer-hint">
                  Crowd &amp; dark-stretch updates enforce a 2h spot cooldown.
                </small>
                <button type="submit" className="primary compact" disabled={!newPostText.trim()}>
                  <Send size={14} /> Publish update
                </button>
              </div>
              {cooldownError && (
                <div className="ch-expired-notice">{cooldownError}</div>
              )}
            </form>

            <div className="ch-feed-toolbar">
              <div className="ch-search-box">
                <Search size={14} />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search streets, metro stops, or reports…"
                />
              </div>
              <select
                aria-label="Filter posts by location"
                value={areaFilter}
                onChange={(e) => setAreaFilter(e.target.value)}
              >
                <option value="All">All locations ({posts.length})</option>
                {postLocations.map(({ area, count }) => (
                  <option key={area} value={area}>
                    {area} ({count})
                  </option>
                ))}
              </select>
            </div>

            {postLocations.length > 0 && (
              <div className="ch-loc-filter-pills" aria-label="Filter comments by live post location">
                <button
                  type="button"
                  aria-pressed={areaFilter === "All"}
                  onClick={() => setAreaFilter("All")}
                >
                  All ({posts.length})
                </button>
                {postLocations.map(({ area, count }) => (
                  <button
                    key={area}
                    type="button"
                    aria-pressed={areaFilter === area}
                    onClick={() => setAreaFilter((curr) => (curr === area ? "All" : area))}
                  >
                    {area} · {count}
                  </button>
                ))}
              </div>
            )}

            <div className="ch-cat-pills">
              {CATEGORIES.map((c) => (
                <button
                  key={c}
                  type="button"
                  aria-pressed={catFilter === c}
                  onClick={() => setCatFilter(c)}
                >
                  {c}
                </button>
              ))}
            </div>

            <div className="ch-feed-list">
              {filteredPosts.length === 0 ? (
                <div className="ch-card ch-empty">
                  No street updates match this filter yet.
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
                              {[p.authorGender, p.areaName, timeStr].filter(Boolean).join(" · ")}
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
                          className={likedIds[p.id] ? "liked" : ""}
                          onClick={() => toggleHelpful(p.id)}
                        >
                          <ThumbsUp size={13} /> Helpful · {p.helpfulCount}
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

                      <div className="ch-reply-box">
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
          </div>
        </section>
      )}
    </main>
  );
}
