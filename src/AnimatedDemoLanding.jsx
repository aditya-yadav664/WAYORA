import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowRight,
  Bus,
  Compass,
  GitBranch,
  Mic,
  Pause,
  Play,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import "./animated-demo-landing.css";

const VIDEO_DURATION = 30; // seconds loop

const CHAPTERS = [
  {
    id: 1,
    label: "1. Late-Night Hesitation",
    start: 0,
    end: 5,
    thoughtTag: "10:45 PM · Dim Side Street",
    thoughtText: "“The shortcut looks pitch dark… let me check WAYORA before I start walking.”",
    thoughtMood: "nervous",
    title: "Standing on a dim street at 10:45 PM — unsure which way is safe.",
    desc: "Instead of guessing a dark shortcut, the commuter pulls up WAYORA to check real street activity, lighting, and open shops before stepping out.",
  },
  {
    id: 2,
    label: "2. Real Route Comparison",
    start: 5,
    end: 10.5,
    thoughtTag: "WAYORA · Compare Routes",
    thoughtText: "“Shortcut is 11 min but has a 480 m dark gap. Route A has 16 open shops!”",
    thoughtMood: "reassured",
    title: "Avoid the 480 m dark gap. Pick the 94/100 well-lit route.",
    desc: "WAYORA scores both paths at your exact 10:45 PM passing time — comparing open shops, main-road coverage, max dark gap, and turns.",
  },
  {
    id: 3,
    label: "3. Live Passing Spots",
    start: 10.5,
    end: 16,
    thoughtTag: "Walking · 100 Feet Rd",
    thoughtText: "“MedPlus, 24x7 Shell & 6 CCTV cameras are right along this stretch.”",
    thoughtMood: "reassured",
    title: "See what stays open at the exact minute you walk past.",
    desc: "As you move along 100 Feet Rd, live POI cards show IST closing times, 24h medical/food hubs, and mapped CCTV camera clusters.",
  },
  {
    id: 4,
    label: "4. Prefer Road & Metro",
    start: 16,
    end: 21,
    thoughtTag: "Prefer Road + Purple Line",
    thoughtText: "“Locked to CMH Main Rd, and SV Road Metro’s last train is in 14 mins.”",
    thoughtMood: "reassured",
    title: "Stay on main roads with No-U-Turn Guard & catch the last Metro.",
    desc: "Toggle Prefer Road to keep routing on busy arterial roads without U-turn spurs, while live BMTC & Namma Metro schedules track your last train.",
  },
  {
    id: 5,
    label: "5. SafeTrack + Gemini Live",
    start: 21,
    end: 30,
    thoughtTag: "SafeTrack + Gemini Live",
    thoughtText: "“Took a wrong turn — SafeTrack alerted Mom, and Gemini guided me back.”",
    thoughtMood: "alert",
    title: "Instant Guardian alerts on drift + hands-free Gemini Live voice.",
    desc: "If you stray outside ±500 m, SafeTrack automatically alerts your trusted contact with a live tracking link while Gemini Live guides you back.",
  },
];

// Route A points inside phone map SVG (viewBox 0 0 280 185)
const ROUTE_A_PTS = [
  [30, 152],
  [76, 134],
  [124, 114],
  [172, 92],
  [216, 68],
  [248, 38],
];

function interpolatePoint(points, progress) {
  const clamped = Math.max(0, Math.min(1, progress));
  const scaled = clamped * (points.length - 1);
  const idx = Math.min(points.length - 2, Math.floor(scaled));
  const localT = scaled - idx;
  const [x1, y1] = points[idx];
  const [x2, y2] = points[idx + 1];
  return [x1 + (x2 - x1) * localT, y1 + (y2 - y1) * localT];
}

function formatClock(sec) {
  const s = Math.max(0, Math.floor(sec));
  return `0:${String(s).padStart(2, "0")}`;
}

export function AnimatedDemoLanding({ onOpenDialog, theme = "light" }) {
  const isLight = theme === "light";
  const [videoTime, setVideoTime] = useState(0);
  const [playing, setPlaying] = useState(true);
  const trackRef = useRef(null);

  useEffect(() => {
    if (!playing) return undefined;
    let rafId = 0;
    let lastTs = performance.now();

    const tick = (now) => {
      const dt = Math.min(0.1, (now - lastTs) / 1000);
      lastTs = now;
      setVideoTime((prev) => (prev + dt) % VIDEO_DURATION);
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [playing]);

  const chapter = useMemo(() => {
    return (
      CHAPTERS.find((c) => videoTime >= c.start && videoTime < c.end) ||
      CHAPTERS[0]
    );
  }, [videoTime]);

  const beaconProgress = useMemo(() => {
    if (chapter.id <= 2) return 0.04;
    if (chapter.id === 3) return 0.1 + ((videoTime - 10.5) / 5.5) * 0.55;
    if (chapter.id === 4) return 0.65 + ((videoTime - 16) / 5) * 0.2;
    return 0.85;
  }, [chapter.id, videoTime]);

  const [bx, by] = useMemo(
    () => interpolatePoint(ROUTE_A_PTS, beaconProgress),
    [beaconProgress]
  );

  // SafeTrack drift happens between 21.8s and 25.6s, then Gemini Live takes over 25.6s -> 30s
  const isDrifting = videoTime >= 21.8 && videoTime < 25.6;
  const isGeminiActive = videoTime >= 25.6;
  const liveGpsX = isDrifting ? bx + 26 : bx;
  const liveGpsY = isDrifting ? by + 26 : by;

  const passingTimeText = useMemo(() => {
    const offset = Math.round(beaconProgress * 14);
    return `10:${String(45 + offset).padStart(2, "0")} PM`;
  }, [beaconProgress]);

  const handleSeek = (e) => {
    const rect = trackRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return;
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    setVideoTime(ratio * VIDEO_DURATION);
  };

  return (
    <div className="adl-page">
      <main className="adl-main">
        {/* Compact Page Header */}
        <div className="adl-header-row">
          <div>
            <div className="adl-pill">
              <span className="adl-live-dot" />
              Night Commute Story · Real WAYORA App Preview
            </div>
            <h1 className="adl-h1">
              Alone at 10:45 PM? <span>Check the street before you walk.</span>
            </h1>
          </div>
          <p className="adl-subtitle">
            Watch how a hesitant late-night commuter opens WAYORA, skips a dark 480 m shortcut,
            walks past open shops &amp; CCTV, and stays protected with SafeTrack + Gemini Live.
          </p>
        </div>

        {/* Video Theater */}
        <section className="adl-video-stage" aria-label="WAYORA late-night story video">
          <div className="adl-stage-ambient">
            {/* LEFT: Person in late-night street + Real WAYORA Phone UI */}
            <div className="adl-cinema-scene">
              {/* Person & Dim Street Scene */}
              <div className="adl-person-stage">
                <div
                  className={`adl-thought-bubble ${
                    chapter.thoughtMood === "reassured"
                      ? "is-reassured"
                      : chapter.thoughtMood === "alert" && isDrifting
                      ? "is-alert"
                      : chapter.thoughtMood === "alert"
                      ? "is-reassured"
                      : ""
                  }`}
                >
                  <span className="adl-thought-time">{chapter.thoughtTag}</span>
                  <div>
                    {isGeminiActive
                      ? "“Gemini Live guided me back onto CMH Rd — Metro Gate B is 200 m ahead.”"
                      : chapter.thoughtText}
                  </div>
                </div>

                {/* SVG: Dim Bengaluru Night Street + Person Pulling Up Phone */}
                <svg
                  viewBox="0 0 220 340"
                  className="adl-night-svg"
                  role="img"
                  aria-label="Commuter standing under a streetlamp at night looking at WAYORA on their phone"
                >
                  <defs>
                    <radialGradient id="lampGlow" cx="50%" cy="20%" r="65%">
                      <stop
                        offset="0%"
                        stopColor={
                          chapter.id === 1
                            ? isLight
                              ? "rgba(245,158,11,0.28)"
                              : "rgba(251,191,36,0.28)"
                            : isLight
                              ? "rgba(22,163,74,0.20)"
                              : "rgba(184,255,46,0.20)"
                        }
                      />
                      <stop offset="100%" stopColor="rgba(0,0,0,0)" />
                    </radialGradient>
                    <linearGradient id="phoneGlow" x1="0%" y1="0%" x2="100%" y2="0%">
                      <stop offset="0%" stopColor={isLight ? "rgba(22,163,74,0.32)" : "rgba(184,255,46,0.35)"} />
                      <stop offset="100%" stopColor="rgba(56,189,248,0)" />
                    </linearGradient>
                  </defs>

                  {/* Dim background buildings & shuttered alley */}
                  <rect
                    x="8"
                    y="130"
                    width="52"
                    height="190"
                    rx="3"
                    fill={isLight ? "#cbd5e1" : "#090e12"}
                    stroke={isLight ? "rgba(15,29,22,0.08)" : "rgba(255,255,255,0.05)"}
                  />
                  <rect
                    x="148"
                    y="150"
                    width="60"
                    height="170"
                    rx="3"
                    fill={isLight ? "#c2cedb" : "#090f14"}
                    stroke={isLight ? "rgba(15,29,22,0.08)" : "rgba(255,255,255,0.05)"}
                  />

                  {/* Streetlamp pole & warm cone */}
                  <rect x="40" y="68" width="5" height="252" fill={isLight ? "#64748b" : "#1e293b"} />
                  <path d="M 42 70 Q 52 54 78 58" stroke={isLight ? "#475569" : "#334155"} strokeWidth="4" fill="none" />
                  <ellipse
                    cx="78"
                    cy="61"
                    rx="9"
                    ry="4"
                    fill={chapter.id === 1 ? (isLight ? "#f59e0b" : "#fbbf24") : isLight ? "#4ade80" : "#d9f99d"}
                  />
                  <polygon points="72,64 84,64 138,318 20,318" fill="url(#lampGlow)" />

                  {/* Sidewalk */}
                  <rect x="0" y="316" width="220" height="24" fill={isLight ? "#94a3b8" : "#070a0d"} />
                  <line x1="0" y1="316" x2="220" y2="316" stroke={isLight ? "rgba(15,29,22,0.14)" : "rgba(255,255,255,0.08)"} />

                  {/* Person silhouette standing & holding up phone */}
                  {/* Legs */}
                  <path d="M 96 244 L 90 316 M 114 244 L 122 316" stroke={isLight ? "#334155" : "#18222c"} strokeWidth="13" strokeLinecap="round" />
                  {/* Jacket / Torso */}
                  <path
                    d="M 82 178 Q 105 168 128 178 L 124 248 L 86 248 Z"
                    fill={isLight ? "#475569" : "#1e293b"}
                    stroke={isLight ? "rgba(15,29,22,0.12)" : "rgba(255,255,255,0.1)"}
                  />
                  {/* Head (slightly tilted down toward phone; looking tense in Ch1) */}
                  <circle cx="105" cy="150" r="17" fill={isLight ? "#334155" : "#27323f"} />
                  {/* Subtle face light from phone screen */}
                  <path
                    d="M 110 140 A 15 15 0 0 1 118 158"
                    stroke={isLight ? "rgba(22,163,74,0.6)" : "rgba(184,255,46,0.45)"}
                    strokeWidth="2.5"
                    fill="none"
                  />

                  {/* Arm raised holding phone */}
                  <path
                    d={chapter.id === 1 ? "M 122 186 L 146 206 L 154 190" : "M 122 186 L 152 198 L 160 176"}
                    stroke={isLight ? "#334155" : "#283546"}
                    strokeWidth="10"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    fill="none"
                  />
                  {/* Glowing mini phone in hand */}
                  <rect
                    x={chapter.id === 1 ? "150" : "156"}
                    y={chapter.id === 1 ? "176" : "162"}
                    width="9"
                    height="17"
                    rx="2"
                    fill={isLight ? "#16a34a" : "#b8ff2e"}
                  />
                  <polygon
                    points={
                      chapter.id === 1
                        ? "150,180 118,150 118,176 150,190"
                        : "156,166 118,144 118,170 156,178"
                    }
                    fill="url(#phoneGlow)"
                  />
                </svg>
              </div>

              {/* REAL WAYORA APP REPLICA IN PHONE */}
              <div className={`adl-phone-wrap ${chapter.id >= 2 ? "is-zoomed" : ""}`}>
                <div className="adl-phone">
                  <div className="adl-phone-screen">
                    {/* App Top Bar */}
                    <div className="adl-app-header">
                      <div className="adl-app-brand">
                        <span className="adl-app-logo">W/</span>
                        <span>WAYORA</span>
                      </div>
                      <span
                        className={`adl-app-safetrack-pill ${isDrifting ? "is-alert" : ""}`}
                      >
                        {isDrifting ? (
                          <ShieldAlert size={10} />
                        ) : (
                          <ShieldCheck size={10} />
                        )}
                        {isDrifting ? "SafeTrack +560m" : "SafeTrack On"}
                      </span>
                    </div>

                    {/* Real Explorer Map Canvas */}
                    <div className="adl-app-map">
                      {/* Top Explorer Map Toolbar */}
                      <div className="adl-map-toolbar">
                        <span className="adl-map-chip">Fit route</span>
                        <span className={`adl-map-chip ${chapter.id >= 3 ? "is-on" : ""}`}>
                          CCTV spots
                        </span>
                        <span className={`adl-map-chip ${chapter.id >= 4 ? "is-on" : ""}`}>
                          Prefer road
                        </span>
                      </div>

                      {/* SafeTrack Deviation Banner */}
                      {isDrifting && (
                        <div className="adl-inphone-banner">
                          <ShieldAlert size={14} color={isLight ? "#e11d48" : "#f87171"} style={{ flexShrink: 0, marginTop: 1 }} />
                          <div>
                            <div style={{ fontSize: 9.5, fontWeight: 800, color: isLight ? "#9f1239" : "#fff" }}>
                              SafeTrack Alert (+560 m off route)
                            </div>
                            <div style={{ fontSize: 8.2, color: isLight ? "#be123c" : "#fecaca", lineHeight: 1.3 }}>
                              Email + live link sent to Mom (Guardian).
                            </div>
                          </div>
                        </div>
                      )}

                      {/* Gemini Live Voice Banner */}
                      {isGeminiActive && (
                        <div className="adl-inphone-banner is-voice">
                          <Mic size={14} color={isLight ? "#15803d" : "#b8ff2e"} style={{ flexShrink: 0, marginTop: 1 }} />
                          <div>
                            <div style={{ fontSize: 9.5, fontWeight: 800, color: isLight ? "#14532d" : "#fff" }}>
                              Gemini Live Co-Pilot
                            </div>
                            <div style={{ fontSize: 8.2, color: isLight ? "#334155" : "#cbd5db", lineHeight: 1.3 }}>
                              “Stay on CMH Main Rd — 5 open shops &amp; Metro Gate B 200 m ahead.”
                            </div>
                          </div>
                        </div>
                      )}

                      {/* Live POI Inspection Card (Scene 3 & 4) */}
                      {(chapter.id === 3 || chapter.id === 4) && (
                        <div className="adl-poi-popup">
                          <div className="adl-poi-title">
                            {chapter.id === 3 ? "MedPlus Pharmacy" : "SV Road Metro"}
                          </div>
                          <div className="adl-poi-meta">
                            {chapter.id === 3
                              ? `42 m from route · Passing ${passingTimeText}`
                              : "Purple Line · Last train 11:05 PM"}
                          </div>
                          <span className="adl-poi-status">
                            {chapter.id === 3 ? "● Open till 11:30 PM" : "● 14 mins until last train"}
                          </span>
                        </div>
                      )}

                      {/* MapLibre-style Bengaluru Street Vector Map */}
                      <svg
                        viewBox="0 0 280 185"
                        style={{ width: "100%", height: "100%", display: "block" }}
                        role="img"
                        aria-label="WAYORA Bengaluru Explorer map"
                      >
                        {/* City building footprints */}
                        <g
                          fill={isLight ? "#dce5e0" : "#101c23"}
                          stroke={isLight ? "#cbd5e1" : "#182730"}
                          strokeWidth="0.8"
                        >
                          <rect x="14" y="24" width="38" height="26" rx="2" />
                          <rect x="64" y="20" width="46" height="28" rx="2" />
                          <rect x="122" y="26" width="40" height="22" rx="2" />
                          <rect x="180" y="18" width="52" height="30" rx="2" />
                          <rect x="20" y="64" width="34" height="36" rx="2" />
                          <rect x="74" y="68" width="44" height="30" rx="2" />
                          <rect x="136" y="64" width="36" height="28" rx="2" />
                          <rect x="190" y="66" width="46" height="34" rx="2" />
                          <rect x="24" y="114" width="48" height="28" rx="2" />
                          <rect x="92" y="122" width="46" height="32" rx="2" />
                          <rect x="158" y="120" width="50" height="30" rx="2" />
                        </g>

                        {/* Arterial roads (100 Ft Rd & CMH Rd) */}
                        <g stroke={isLight ? "#ffffff" : "#1e2f39"} strokeWidth="5.5" fill="none" strokeLinecap="round">
                          <path d="M 10 156 L 265 34" />
                          <path d="M 35 12 L 105 178" />
                          <path d="M 148 12 L 210 176" />
                          <path d="M 15 96 L 265 104" />
                        </g>

                        {/* SafeTrack +-500m corridor */}
                        {chapter.id === 5 && (
                          <path
                            d="M 30 152 L 76 134 L 124 114 L 172 92 L 216 68 L 248 38"
                            fill="none"
                            stroke={
                              isDrifting
                                ? isLight
                                  ? "rgba(225,29,72,0.2)"
                                  : "rgba(248,113,113,0.22)"
                                : isLight
                                  ? "rgba(22,163,74,0.16)"
                                  : "rgba(184,255,46,0.16)"
                            }
                            strokeWidth="34"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          />
                        )}

                        {/* Route B (Shorter Dark Shortcut - Coral) */}
                        <path
                          d="M 30 152 Q 112 162 174 134 T 248 38"
                          fill="none"
                          stroke={isLight ? "#e11d48" : "#f87171"}
                          strokeWidth="3"
                          strokeDasharray="5 4"
                          opacity={chapter.id === 2 ? 0.9 : 0.45}
                        />

                        {/* Route A (Chosen Lit Route) */}
                        <path
                          d="M 30 152 L 76 134 L 124 114 L 172 92 L 216 68 L 248 38"
                          fill="none"
                          stroke={isLight ? "#16a34a" : "#b8ff2e"}
                          strokeWidth="5"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        />

                        {/* Prefer Road flow dashes */}
                        {chapter.id >= 4 && (
                          <path
                            d="M 30 152 L 76 134 L 124 114 L 172 92 L 216 68 L 248 38"
                            fill="none"
                            stroke="#ffffff"
                            strokeWidth="1.8"
                            className="adl-dash-flow"
                            opacity="0.85"
                          />
                        )}

                        {/* Real POI markers (Shops, Medical, CCTV, Metro) */}
                        <circle cx="76" cy="134" r="4" fill={isLight ? "#16a34a" : "#b8ff2e"} stroke={isLight ? "#ffffff" : "#06090b"} strokeWidth="1.2" />
                        <circle cx="104" cy="122" r="4" fill={isLight ? "#0284c7" : "#38bdf8"} stroke={isLight ? "#ffffff" : "#06090b"} strokeWidth="1.2" />
                        <circle cx="148" cy="103" r="4" fill={isLight ? "#16a34a" : "#b8ff2e"} stroke={isLight ? "#ffffff" : "#06090b"} strokeWidth="1.2" />
                        <circle cx="188" cy="83" r="4" fill={isLight ? "#d97706" : "#fbbf24"} stroke={isLight ? "#ffffff" : "#06090b"} strokeWidth="1.2" />
                        <circle cx="248" cy="38" r="5.5" fill="#9333ea" stroke="#ffffff" strokeWidth="1.4" />

                        {/* Start A & End B */}
                        <circle cx="30" cy="152" r="6" fill={isLight ? "#0284c7" : "#38bdf8"} stroke={isLight ? "#ffffff" : "#06090b"} strokeWidth="1.5" />
                        <text x="27.5" y="155" fill={isLight ? "#ffffff" : "#06090b"} fontSize="7" fontWeight="900">
                          A
                        </text>

                        {/* Live Moving GPS Beacon */}
                        <g transform={`translate(${liveGpsX}, ${liveGpsY})`}>
                          <circle
                            r="12"
                            fill={
                              isDrifting
                                ? isLight
                                  ? "rgba(225,29,72,0.28)"
                                  : "rgba(248,113,113,0.32)"
                                : isLight
                                  ? "rgba(22,163,74,0.25)"
                                  : "rgba(184,255,46,0.28)"
                            }
                          />
                          <circle
                            r="5.5"
                            fill={isDrifting ? (isLight ? "#e11d48" : "#f87171") : isLight ? "#16a34a" : "#b8ff2e"}
                            stroke="#ffffff"
                            strokeWidth="1.8"
                          />
                        </g>
                      </svg>

                      {/* Bottom-Right Gemini Live FAB (matches Explorer.jsx) */}
                      <div className={`adl-gemini-fab ${isGeminiActive ? "is-active" : ""}`}>
                        <Sparkles size={10} />
                        Gemini Live
                      </div>
                    </div>

                    {/* Real Explorer Bottom Drawer (From/To + Mode + Route A/B 4-stat cards) */}
                    <div className="adl-app-drawer">
                      <div className="adl-route-inputs-mini">
                        <div className="adl-route-fromto">
                          <strong>Indiranagar 100 Ft</strong> → <strong>SV Road Metro</strong>
                        </div>
                        <div className="adl-mode-strip">
                          <span className={`adl-mode-mini ${chapter.id !== 4 ? "is-active" : ""}`}>
                            Walk
                          </span>
                          <span className={`adl-mode-mini ${chapter.id === 4 ? "is-active" : ""}`}>
                            Bus+Metro
                          </span>
                        </div>
                      </div>

                      {/* Real Route A Card */}
                      <div className="adl-real-route-card">
                        <div className="adl-real-card-head">
                          <span>Route A · 14 min (1.1 km)</span>
                          <span className="adl-score-pill">94 / 100 · Well-lit</span>
                        </div>
                        <div className="adl-stat-grid-4">
                          <div className="adl-stat-box">
                            <div className="adl-stat-val">16</div>
                            <div className="adl-stat-lbl">open shops</div>
                          </div>
                          <div className="adl-stat-box">
                            <div className="adl-stat-val">88%</div>
                            <div className="adl-stat-lbl">main roads</div>
                          </div>
                          <div className="adl-stat-box">
                            <div className="adl-stat-val">95 m</div>
                            <div className="adl-stat-lbl">max gap</div>
                          </div>
                          <div className="adl-stat-box">
                            <div className="adl-stat-val">3</div>
                            <div className="adl-stat-lbl">turns</div>
                          </div>
                        </div>
                      </div>

                      {/* Show Route B Comparison in Chapter 2 */}
                      {chapter.id === 2 && (
                        <div className="adl-real-route-card is-alt">
                          <div className="adl-real-card-head">
                            <span>Route B · 11 min (Shortcut)</span>
                            <span className="adl-score-pill is-bad">58 / 100 · Dark gap</span>
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* RIGHT: Synced Story Narrative & Feature Breakdown */}
            <div className="adl-story-pane">
              <div className="adl-chapter-counter">
                <Compass size={14} />
                Scene 0{chapter.id} / 0{CHAPTERS.length} · {chapter.label.replace(/^\d+\.\s*/, "")}
              </div>

              <h2 className="adl-story-title">{chapter.title}</h2>
              <p className="adl-story-desc">{chapter.desc}</p>

              <div className="adl-story-card">
                {chapter.id === 1 && (
                  <>
                    <div className="adl-story-row is-alert">
                      <span>Unlit inner shortcut</span>
                      <span className="adl-badge-danger">480 m dark stretch</span>
                    </div>
                    <div className="adl-story-row is-active">
                      <span>Opening WAYORA at 10:45 PM</span>
                      <span className="adl-badge-open">Live check</span>
                    </div>
                  </>
                )}

                {chapter.id === 2 && (
                  <>
                    <div className="adl-story-row is-active">
                      <strong>Route A · 100 Ft Rd + CMH Rd</strong>
                      <span className="adl-badge-open">94 / 100 · 16 open</span>
                    </div>
                    <div className="adl-story-row is-alert">
                      <strong>Route B · 11-min Shortcut</strong>
                      <span className="adl-badge-danger">58 / 100 · 480 m gap</span>
                    </div>
                  </>
                )}

                {chapter.id === 3 && (
                  <>
                    <div className="adl-story-row is-active">
                      <span>MedPlus Pharmacy (100 Ft Rd)</span>
                      <span className="adl-badge-open">Open till 11:30 PM</span>
                    </div>
                    <div className="adl-story-row is-active">
                      <span>Mapped CCTV Hubs</span>
                      <span className="adl-badge-open">6 cameras on route</span>
                    </div>
                  </>
                )}

                {chapter.id === 4 && (
                  <>
                    <div className="adl-story-row is-active">
                      <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                        <GitBranch size={14} color={isLight ? "#15803d" : "#b8ff2e"} />
                        Prefer Road + No-U-Turn Guard
                      </span>
                      <span className="adl-badge-open">Active ✓</span>
                    </div>
                    <div className="adl-story-row">
                      <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                        <Bus size={14} color={isLight ? "#b45309" : "#fbbf24"} />
                        SV Road Metro · Last Train
                      </span>
                      <span className="adl-badge-warn">11:05 PM IST</span>
                    </div>
                  </>
                )}

                {chapter.id === 5 && (
                  <>
                    <div className={`adl-story-row ${isDrifting ? "is-alert" : "is-active"}`}>
                      <span>SafeTrack Guardian Shield (±500 m)</span>
                      <span className={isDrifting ? "adl-badge-danger" : "adl-badge-open"}>
                        {isDrifting ? "+560 m · Alert Sent!" : "Back on Route ✓"}
                      </span>
                    </div>
                    <div className="adl-story-row is-active">
                      <span style={{ display: "inline-flex", alignItems: "center", gap: 7 }}>
                        <Mic size={14} color={isLight ? "#15803d" : "#b8ff2e"} />
                        Gemini Live Voice Co-Pilot
                      </span>
                      <div className="adl-eq" aria-hidden="true">
                        <span className="adl-eq-bar" />
                        <span className="adl-eq-bar" />
                        <span className="adl-eq-bar" />
                        <span className="adl-eq-bar" />
                        <span className="adl-eq-bar" />
                      </div>
                    </div>
                  </>
                )}
              </div>

              <div>
                <a href="/explore" className="adl-btn-primary">
                  Open Real WAYORA Explorer
                  <ArrowRight size={15} />
                </a>
              </div>
            </div>
          </div>

          {/* Video Timeline & Chapter Controls */}
          <div className="adl-player-bar">
            <div
              ref={trackRef}
              className="adl-timeline-track"
              onClick={handleSeek}
              role="slider"
              aria-label="Video playback timeline"
              aria-valuemin={0}
              aria-valuemax={VIDEO_DURATION}
              aria-valuenow={Math.round(videoTime)}
              tabIndex={0}
            >
              <div
                className="adl-timeline-fill"
                style={{ width: `${(videoTime / VIDEO_DURATION) * 100}%` }}
              />
            </div>

            <div className="adl-player-controls">
              <div className="adl-player-left">
                <button
                  type="button"
                  className="adl-play-circle"
                  onClick={() => setPlaying((p) => !p)}
                  aria-label={playing ? "Pause video" : "Play video"}
                >
                  {playing ? <Pause size={14} /> : <Play size={14} />}
                </button>
                <button
                  type="button"
                  className="adl-btn-ghost"
                  onClick={() => {
                    setVideoTime(0);
                    setPlaying(true);
                  }}
                >
                  <RotateCcw size={12} />
                  Replay
                </button>
                <span className="adl-time-readout">
                  {formatClock(videoTime)} / {formatClock(VIDEO_DURATION)}
                </span>
              </div>

              <div className="adl-chapter-pills">
                {CHAPTERS.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    className={`adl-chapter-pill ${chapter.id === c.id ? "is-active" : ""}`}
                    onClick={() => {
                      setVideoTime(c.start + 0.15);
                      setPlaying(true);
                    }}
                  >
                    {c.label}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </section>
      </main>
    </div>
  );
}
