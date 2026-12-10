import React, { useEffect, useMemo, useRef, useState } from "react";
import { buildInviteQrMatrix } from "./explore/coRide";
import "./demo-landing.css";

const VORTEX_FEATURES = [
  {
    id: "navigation",
    tag: "01 · CORE NAVIGATION",
    title: "Live Street Navigation",
    short: "Navigation",
    tone: "lime",
    summary: "Compares multiple exits and parallel corridors side-by-side, lets you tap 'Prefer road' to steer your own spine, and promotes active turns into Android 16 Dynamic Island.",
    stack: "MapLibre GL + Overture Maps + Android 16 ProgressStyle",
    metrics: [
      ["Turn guidance", "Dynamic Island + PiP"],
      ["Custom steering", "Prefer road V1 pins"],
      ["Detour alerts", "Live drift watchdog"],
    ],
    ctaHref: "/explore",
    ctaLabel: "Compare routes now",
  },
  {
    id: "hey-wavy-sos",
    tag: "02 · VOICE & EMERGENCY",
    title: "Hey Wavy & Live SOS",
    short: "Hey Wavy + SOS",
    tone: "sky",
    summary: "Listen hands-free with 'Hey Wavy' standby wake even when minimized, run proactive welfare checks on dark detours, and stream encrypted live Cam/Mic/GPS + Guardian SOS mail if unanswered.",
    stack: "WakeWord Service + Gemini Live PCM + DistressStreamService",
    metrics: [
      ["Wake gate", "Local 100 ms voice check"],
      ["Guardian SOS", "Brevo mail + live feed"],
      ["HD Video", "Stride-clean Camera2"],
    ],
    ctaHref: "/explore",
    ctaLabel: "Try Wavy & SOS",
  },
  {
    id: "aes-vault",
    tag: "03 · RESILIENCE",
    title: "Offline AES SafeTrack Vault",
    short: "AES Vault",
    tone: "sage",
    summary: "Stores GPS breadcrumbs locally inside Android Keystore AES-256-GCM storage during cellular dead zones, replays without duplicates on recovery, and marks Live vs Last Confirmed fixes.",
    stack: "Android Keystore AES-256-GCM + Offline Queue + Guardian View",
    metrics: [
      ["Key protection", "Hardware Keystore"],
      ["Sync guarantee", "Deduplicated replay"],
      ["SMS perms", "Zero required"],
    ],
    ctaHref: "/safety",
    ctaLabel: "Open SafeTrack Vault",
  },
  {
    id: "street-activity",
    tag: "04 · PASSING-TIME SCORE",
    title: "Passing-Time Street Activity",
    short: "Street Activity",
    tone: "lime",
    summary: "A road busy at 5 PM can be dark at 10:30 PM. WAYORA evaluates shops, clinics, 24h medical bays, and CCTV hubs at the exact IST minute you pass each segment.",
    stack: "Overture Storefronts + OSM Opening Hours + 100-pt Ledger",
    metrics: [
      ["Ledger scale", "Deterministic 0-100"],
      ["Mode adaptive", "Walk · 2W · Car · Bus"],
      ["Honest gaps", "Unknown hours flagged"],
    ],
    ctaHref: "/explore",
    ctaLabel: "Inspect 100-pt score",
  },
  {
    id: "community-support",
    tag: "05 · BENGALURU CIRCLE",
    title: "Community Support Hub",
    short: "Community",
    tone: "amber",
    summary: "Real-time ~120 m fuzzed human intensity across Bengaluru streets alongside pinned commuter reports for dark stretches, reliable auto bays, and Metro gate conditions.",
    stack: "Supabase Community Circle + Auto-Tagging + Corroboration",
    metrics: [
      ["Location privacy", "~120 m fuzzed grid"],
      ["Verification", "Multi-commuter voting"],
      ["Auto-tags", "Light · Transit · Hazard"],
    ],
    ctaHref: "/community",
    ctaLabel: "Enter Community Hub",
  },
  {
    id: "coride-ocr",
    tag: "06 · SHARED AUTO & CAB",
    title: "Co-Ride & Plate OCR",
    short: "Co-Ride + OCR",
    tone: "ivory",
    summary: "Scan your auto or cab number plate on-device with CameraX + ML Kit for confirmation, and share a short-lived QR Co-Ride cab session while keeping your private Guardian isolated.",
    stack: "CameraX + ML Kit OCR + Supabase RLS Co-Ride",
    metrics: [
      ["Plate photo", "Stays local by default"],
      ["Co-Ride RLS", "Private destinations"],
      ["Arrival", "Independent per rider"],
    ],
    ctaHref: "/explore",
    ctaLabel: "Open Co-Ride & OCR",
  },
  {
    id: "weather-basin",
    tag: "07 · ENVIRONMENTAL",
    title: "Weather & Basin Flood Screen",
    short: "Weather + Rain",
    tone: "sky",
    summary: "Evaluates Open-Meteo hourly precipitation at your predicted segment arrival time and combines OpenTopography low-lying elevation screening with corroborated flood reports.",
    stack: "Open-Meteo API + OpenTopography + Hazard Layer",
    metrics: [
      ["Passing rain", "Segment-hour forecast"],
      ["Elevation", "Grid-cached screening"],
      ["Explanations", "Why route shifted"],
    ],
    ctaHref: "/explore",
    ctaLabel: "Check rain layer",
  },
  {
    id: "transit-gtfs",
    tag: "08 · MULTIMODAL",
    title: "Namma Metro & BMTC GTFS",
    short: "Metro + Bus",
    tone: "ivory",
    summary: "Compares Metro + Bus and Bus Only corridors with real Bengaluru GTFS schedules, Purple/Green Line interchange transfers, and first/last train timing checks.",
    stack: "BMTC Tiled GTFS + Namma Metro Timetable Engine",
    metrics: [
      ["Transit tiles", "Bengaluru GTFS stops"],
      ["Interchange", "Majestic & feeder pins"],
      ["Walking link", "Shortest unlit gap"],
    ],
    ctaHref: "/explore",
    ctaLabel: "Plan transit route",
  },
  {
    id: "road-acoustic",
    tag: "09 · ON-DEVICE SENSING",
    title: "2W Road & Acoustic Sense",
    short: "Road + Sound",
    tone: "amber",
    summary: "Detects corroborated speed breakers & potholes during opt-in 2W rides (filtering phone handling) and runs 0.96 s zeroed ambient sound classification with zero speech capture.",
    stack: "SensorManager + AudioRecord 16kHz (Buffer Zeroed)",
    metrics: [
      ["Handling gate", "Gyro > 1.65 rad/s ignored"],
      ["Raw audio", "Zeroed immediately"],
      ["Wavy alert", "90 m bump warning"],
    ],
    ctaHref: "/safety",
    ctaLabel: "Manage sensor privacy",
  },
  {
    id: "android-apk",
    tag: "10 · NATIVE ANDROID",
    title: "WAYORA Android Companion",
    short: "Android APK",
    tone: "sage",
    summary: "Native WebView + foreground services for lockscreen Wavy wake, Android 16 Live Updates Dynamic Island, CameraX OCR, Keystore vault, and hardware sensor intelligence.",
    stack: "Android 8.0-16 · arm64-v8a + armeabi-v7a · v1.2.3",
    metrics: [
      ["Build version", "v1.2.3 (b15)"],
      ["Cold load", "Cache-busted + fast splash"],
      ["Permissions", "Opt-in inside Settings"],
    ],
    ctaHref: "#download",
    ctaLabel: "Download APK",
  },
];

const PHONE_SCENES = [
  {
    id: "nav",
    step: "01",
    label: "Live Navigation",
    island: "200 m -> Turn right CMH",
    tilt: "rotateY(-15deg) rotateX(6deg)",
    headline: "Live turn-by-turn routes steered around lit main spines.",
    sub: "Compare parallel corridors, drop 'Prefer road' pins, inspect Metro/BMTC transfers, and keep live turn directions pinned to your Android 16 Dynamic Island.",
  },
  {
    id: "wavy",
    step: "02",
    label: "Hey Wavy & SOS",
    island: "Hey Wavy · Listening",
    tilt: "rotateY(12deg) rotateX(4deg)",
    headline: "Hands-free Wavy guard with proactive SOS escalation.",
    sub: "Wake WAYORA even while minimized, hear upcoming speed-breaker warnings, ask for the nearest open pharmacy, or automatically alert Guardians with live Cam/Mic/GPS.",
  },
  {
    id: "vault",
    step: "03",
    label: "Offline AES Vault",
    island: "Vault · 12 pts Synced",
    tilt: "rotateY(-12deg) rotateX(-4deg)",
    headline: "Zero-blind-spot tracking encrypted with Keystore AES-GCM.",
    sub: "When mobile signal drops, GPS breadcrumbs and incident markers buffer inside hardware-encrypted local storage and replay seamlessly without duplicates on recovery.",
  },
  {
    id: "activity",
    step: "04",
    label: "Street Activity",
    island: "84/100 · 142 shops open",
    tilt: "rotateY(14deg) rotateX(6deg)",
    headline: "Know what is actually open when you reach each block.",
    sub: "Every segment is scored at your IST passing minute across open shops, 24h clinics, CCTV coverage, shortest dark gap, and Open-Meteo rainfall forecasts.",
  },
  {
    id: "community",
    step: "05",
    label: "Community Support",
    island: "Circle · SV Rd Verified",
    tilt: "rotateY(-10deg) rotateX(5deg)",
    headline: "Street-level notes verified by Bengaluru commuters.",
    sub: "See ~120 m fuzzed street intensity, dark alley advisories, Metro gate lighting updates, and multi-rider corroborated road hazards directly along your route.",
  },
  {
    id: "coride",
    step: "06",
    label: "Plate OCR & Co-Ride",
    island: "Co-Ride · KA 03 AB 5647",
    tilt: "rotateY(10deg) rotateX(-4deg)",
    headline: "Verify auto/cab plates and share rides privately.",
    sub: "Confirm registration numbers on-device with CameraX + ML Kit without uploading photos, and invite co-riders via expiring QR while keeping destinations private.",
  },
];

const APP_CORRIDORS = [
  {
    id: "c1",
    name: "Indiranagar -> MG Road",
    tag: "Walk · 1.85 km",
    windows: {
      "20:30": {
        score: "88/100",
        shops: "164 open",
        rain: "8% · 0.1 mm",
        segments: [
          { t: "20:30", name: "CMH Road -> High St Jct", meta: "48 open shops · Continuous lamps", badge: "92/100" },
          { t: "20:39", name: "Indiranagar Metro South", meta: "2 pharmacies open 24h · Guard booth", badge: "89/100" },
        ],
      },
      "21:45": {
        score: "82/100",
        shops: "118 open",
        rain: "24% · 0.6 mm",
        segments: [
          { t: "21:45", name: "CMH Road -> High St Jct", meta: "34 restaurants open until 23:00", badge: "86/100" },
          { t: "21:54", name: "Indiranagar Metro South", meta: "Auto stand active · Basin dry", badge: "83/100" },
        ],
      },
      "23:00": {
        score: "68/100",
        shops: "42 open",
        rain: "45% · 1.8 mm",
        segments: [
          { t: "23:00", name: "CMH Road -> High St Jct", meta: "6 late diners + 2 pharmacies open", badge: "72/100" },
          { t: "23:10", name: "Indiranagar Metro South", meta: "Concourse closing · Night bay open", badge: "67/100" },
        ],
      },
    },
  },
  {
    id: "c2",
    name: "SV Road Metro Feeder",
    tag: "Walk · 0.92 km",
    windows: {
      "20:30": {
        score: "84/100",
        shops: "76 open",
        rain: "12% · 0.2 mm",
        segments: [
          { t: "20:30", name: "SV Road Gate B -> Old Madras Rd", meta: "Metro exit floodlights · Bus bay active", badge: "87/100" },
          { t: "20:37", name: "CMH Cross Sidewalk", meta: "2W bump cluster cleared · Bright frontage", badge: "82/100" },
        ],
      },
      "21:45": {
        score: "77/100",
        shops: "51 open",
        rain: "31% · 0.9 mm",
        segments: [
          { t: "21:45", name: "SV Road Gate B -> Old Madras Rd", meta: "Security post manned · Auto queue present", badge: "81/100" },
          { t: "21:53", name: "CMH Cross Sidewalk", meta: "1 verified pothole slow-zone flagged", badge: "74/100" },
        ],
      },
      "23:00": {
        score: "63/100",
        shops: "19 open",
        rain: "52% · 2.1 mm",
        segments: [
          { t: "23:00", name: "SV Road Gate B -> Old Madras Rd", meta: "Last Purple Line arrivals · Bright gate", badge: "68/100" },
          { t: "23:08", name: "CMH Cross Sidewalk", meta: "Darker residential block · Stay centerlane", badge: "58/100" },
        ],
      },
    },
  },
  {
    id: "c3",
    name: "Koramangala 80ft Loop",
    tag: "2 Wheeler · 2.40 km",
    windows: {
      "20:30": {
        score: "90/100",
        shops: "190 open",
        rain: "6% · 0.0 mm",
        segments: [
          { t: "20:30", name: "Sony Signal -> 4th Block", meta: "High commercial pulse · Speed bump signed", badge: "92/100" },
          { t: "20:38", name: "St Johns Fuel Corridor", meta: "24h fuel pumps & hospital gate ahead", badge: "88/100" },
        ],
      },
      "21:45": {
        score: "85/100",
        shops: "146 open",
        rain: "18% · 0.4 mm",
        segments: [
          { t: "21:45", name: "Sony Signal -> 4th Block", meta: "Moderate acoustic band · Dense evening shops", badge: "87/100" },
          { t: "21:53", name: "St Johns Fuel Corridor", meta: "Open medical + illuminated median", badge: "84/100" },
        ],
      },
      "23:00": {
        score: "73/100",
        shops: "62 open",
        rain: "38% · 1.2 mm",
        segments: [
          { t: "23:00", name: "Sony Signal -> 4th Block", meta: "Late kitchens active · Acoustic moderate", badge: "75/100" },
          { t: "23:08", name: "St Johns Fuel Corridor", meta: "Emergency gate open 24h · Smooth tarmac", badge: "72/100" },
        ],
      },
    },
  },
];

const MODE_BREAKDOWN = {
  walk: [
    ["Open storefronts at passing min", 24],
    ["Medical, ATM & 24h support", 20],
    ["Shortest consecutive dark gap", 22],
    ["Direct turns along lit spines", 4],
    ["Active Metro & BMTC stops", 16],
    ["Mapped CCTV & manned hubs", 14],
  ],
  motorcycle: [
    ["Open roadside shops & fuel", 22],
    ["Emergency help & 24h bays", 18],
    ["Shortest unlit road stretch", 20],
    ["Fewer blind turn-offs", 12],
    ["Transit & intersection life", 16],
    ["CCTV & highway aid points", 12],
  ],
  bus: [
    ["Lit boarding & transfer stops", 24],
    ["24h pharmacies near stops", 18],
    ["Short walk gap to main stop", 18],
    ["Minimal transfer exposure", 12],
    ["Live BMTC/Metro arrivals", 18],
    ["Concourse CCTV & security", 10],
  ],
};

function TileMiniArt({ id, light = false }) {
  const ink = light ? "#111613" : "#f4f6f1";
  const accent = light ? "#386b24" : "#c5f36a";
  switch (id) {
    case "navigation":
      return (
        <svg viewBox="0 0 140 140" className="vv-tile__svg" aria-hidden="true">
          <path d="M16 40 H124 M16 86 H124 M52 16 V124 M94 16 V124" stroke={light ? "rgba(0,0,0,0.08)" : "rgba(255,255,255,0.08)"} strokeWidth="5" />
          <path d="M22 108 L52 86 L94 86 L116 32" fill="none" stroke={accent} strokeWidth="7" strokeLinecap="round" strokeLinejoin="round" />
          <polygon points="118,22 126,45 114,38 102,42" fill={ink} />
          <circle cx="22" cy="108" r="7" fill="#38bdf8" />
        </svg>
      );
    case "hey-wavy-sos":
      return (
        <svg viewBox="0 0 140 140" className="vv-tile__svg" aria-hidden="true">
          <circle cx="70" cy="58" r="34" fill="rgba(56,189,248,0.12)" stroke="#38bdf8" strokeWidth="2.5" />
          <circle cx="58" cy="54" r="5" fill="#c5f36a" />
          <circle cx="82" cy="54" r="5" fill="#c5f36a" />
          <path d="M56 68 Q 70 76 84 68" fill="none" stroke="#f4f6f1" strokeWidth="3" strokeLinecap="round" />
          <rect x="34" y="100" width="72" height="22" rx="11" fill="#ef4444" />
          <text x="70" y="114" textAnchor="middle" fill="#ffffff" fontSize="10" fontWeight="700" fontFamily="Geist Mono, monospace">SOS LIVE</text>
        </svg>
      );
    case "aes-vault":
      return (
        <svg viewBox="0 0 140 140" className="vv-tile__svg" aria-hidden="true">
          <path d="M70 20 L108 35 V64 C108 90 92 108 70 116 C48 108 32 90 32 64 V35 Z" fill={light ? "rgba(56,107,36,0.12)" : "rgba(197,243,106,0.14)"} stroke={accent} strokeWidth="3" />
          <rect x="55" y="60" width="30" height="24" rx="5" fill={accent} />
          <path d="M61 60 V52 A9 9 0 0 1 79 52 V60" fill="none" stroke={accent} strokeWidth="3" />
        </svg>
      );
    case "street-activity":
      return (
        <svg viewBox="0 0 140 140" className="vv-tile__svg" aria-hidden="true">
          <circle cx="70" cy="70" r="40" fill="none" stroke={light ? "rgba(0,0,0,0.1)" : "rgba(255,255,255,0.12)"} strokeWidth="10" />
          <circle cx="70" cy="70" r="40" fill="none" stroke={accent} strokeWidth="10" strokeDasharray="210 42" strokeLinecap="round" transform="rotate(-90 70 70)" />
          <text x="70" y="76" textAnchor="middle" fill={ink} fontSize="24" fontWeight="700" fontFamily="Geist Mono, monospace">84</text>
        </svg>
      );
    case "community-support":
      return (
        <svg viewBox="0 0 140 140" className="vv-tile__svg" aria-hidden="true">
          <rect x="22" y="30" width="96" height="32" rx="10" fill={light ? "#ffffff" : "rgba(197,243,106,0.16)"} stroke={accent} strokeWidth="2.5" />
          <circle cx="38" cy="46" r="6" fill={accent} />
          <rect x="52" y="42" width="52" height="7" rx="3.5" fill={ink} />
          <rect x="22" y="76" width="96" height="32" rx="10" fill={light ? "#fffbeb" : "rgba(245,158,11,0.16)"} stroke="#f59e0b" strokeWidth="2.5" />
          <circle cx="38" cy="92" r="6" fill="#f59e0b" />
          <rect x="52" y="88" width="44" height="7" rx="3.5" fill={light ? "#92400e" : "#fde68a"} />
        </svg>
      );
    case "coride-ocr":
      return (
        <svg viewBox="0 0 140 140" className="vv-tile__svg" aria-hidden="true">
          <rect x="20" y="44" width="100" height="50" rx="10" fill="#f4f6f1" stroke="#111512" strokeWidth="2" />
          <text x="70" y="74" textAnchor="middle" fill="#111512" fontSize="15" fontWeight="700" fontFamily="Geist Mono, monospace">KA 03 AB</text>
          <line x1="14" y1="69" x2="126" y2="69" stroke="#38bdf8" strokeWidth="3" strokeDasharray="5 3" />
        </svg>
      );
    case "weather-basin":
      return (
        <svg viewBox="0 0 140 140" className="vv-tile__svg" aria-hidden="true">
          <circle cx="70" cy="64" r="38" fill="rgba(56,189,248,0.14)" stroke="#38bdf8" strokeWidth="2.5" strokeDasharray="6 4" />
          <line x1="70" y1="64" x2="98" y2="38" stroke="#38bdf8" strokeWidth="3.5" strokeLinecap="round" />
          <path d="M26 108 Q 70 92 114 108" fill="none" stroke="#f59e0b" strokeWidth="3.5" strokeLinecap="round" />
        </svg>
      );
    case "transit-gtfs":
      return (
        <svg viewBox="0 0 140 140" className="vv-tile__svg" aria-hidden="true">
          <rect x="38" y="24" width="64" height="78" rx="14" fill="#1e1b29" stroke="#a855f7" strokeWidth="3" />
          <rect x="48" y="36" width="44" height="28" rx="6" fill="rgba(168,85,247,0.34)" />
          <circle cx="53" cy="84" r="5" fill="#c5f36a" />
          <circle cx="87" cy="84" r="5" fill="#c5f36a" />
        </svg>
      );
    case "road-acoustic":
      return (
        <svg viewBox="0 0 140 140" className="vv-tile__svg" aria-hidden="true">
          {[32, 46, 60, 74, 88, 102].map((x, idx) => {
            const h = [24, 48, 70, 54, 34, 24][idx];
            return <rect key={x} x={x - 4} y={70 - h / 2} width="8" height={h} rx="4" fill={idx === 2 ? "#f59e0b" : accent} />;
          })}
        </svg>
      );
    default:
      return (
        <svg viewBox="0 0 140 140" className="vv-tile__svg" aria-hidden="true">
          <rect x="42" y="22" width="56" height="96" rx="12" fill={light ? "#111613" : "#151e18"} stroke={accent} strokeWidth="3" />
          <rect x="58" y="30" width="24" height="6" rx="3" fill={accent} />
          <path d="M56 74 L67 85 L86 60" fill="none" stroke="#c5f36a" strokeWidth="4" strokeLinecap="round" />
        </svg>
      );
  }
}

function PhoneScreenContent({ id }) {
  if (id === "nav") {
    return (
      <div className="lf-ui lf-ui--nav">
        <div className="lf-turn-banner">
          <span className="lf-turn-arrow">&rarr;</span>
          <div>
            <strong>200 m · Turn right</strong>
            <small>CMH Road Spine · 142 shops open</small>
          </div>
        </div>

        <div className="lf-map-canvas">
          <svg viewBox="0 0 230 165" className="lf-map-svg">
            <rect width="230" height="165" fill="#0d1416" />
            <path d="M0 44 H230 M0 98 H230 M0 138 H230 M56 0 V165 M122 0 V165 M184 0 V165" stroke="rgba(255,255,255,0.06)" strokeWidth="6" />
            <path d="M22 142 L56 98 L122 98 L184 44 L212 26" fill="none" stroke="#c5f36a" strokeWidth="5.5" strokeLinecap="round" strokeLinejoin="round" className="wl-route-draw" />
            <circle cx="88" cy="98" r="4" fill="#c5f36a" />
            <circle cx="144" cy="78" r="4.5" fill="#38bdf8" />
            <circle cx="184" cy="44" r="5" fill="#c5f36a" />
            <circle r="6" fill="#ffffff">
              <animateMotion dur="3.8s" repeatCount="indefinite" path="M22 142 L56 98 L122 98 L184 44 L212 26" />
            </circle>
          </svg>
        </div>

        <div className="lf-bottom-bar">
          <div>
            <strong>14 min · 1.03 km</strong>
            <small>Prefer road active · Arrive 21:37</small>
          </div>
          <span className="lf-badge-lime">84/100</span>
        </div>
      </div>
    );
  }

  if (id === "wavy") {
    return (
      <div className="lf-ui lf-ui--wavy">
        <div className="lf-wavy-orb">
          <div className="lf-wavy-face">
            <i />
            <i />
          </div>
          <span className="lf-wavy-ring" />
        </div>
        <div className="lf-wavy-eq" aria-hidden="true">
          {[0.1, 0.35, 0.15, 0.5, 0.25, 0.4, 0.2].map((d, idx) => (
            <span key={idx} style={{ animationDelay: `${d}s` }} />
          ))}
        </div>
        <div className="lf-chat-bubble lf-chat-bubble--user">&ldquo;Take me to nearest open medical&rdquo;</div>
        <div className="lf-chat-bubble lf-chat-bubble--bot">Apollo 24h Pharmacy is 190 m ahead on lit CMH Rd. Guiding now.</div>
        <div className="lf-sos-strip">
          <span className="lf-sos-dot" />
          <span>SOS Stream Ready · Cam + Mic + GPS</span>
        </div>
      </div>
    );
  }

  if (id === "vault") {
    return (
      <div className="lf-ui lf-ui--vault">
        <div className="lf-vault-head">
          <span className="lf-badge-lime">AES-256-GCM</span>
          <small>Keystore Protected</small>
        </div>
        <div className="lf-vault-rows">
          <div className="lf-vault-row">
            <span className="lf-v-time">21:44</span>
            <div>
              <strong>12 offline GPS fixes synced</strong>
              <small>Deduplicated · Guardian updated</small>
            </div>
          </div>
          <div className="lf-vault-row is-warn">
            <span className="lf-v-time">21:42</span>
            <div>
              <strong>Signal dropped · Queued locally</strong>
              <small>Last Confirmed GPS (±9 m)</small>
            </div>
          </div>
          <div className="lf-vault-row">
            <span className="lf-v-time">21:35</span>
            <div>
              <strong>SafeTrack session encrypted</strong>
              <small>Auto-delete retention: 7 days</small>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (id === "activity") {
    return (
      <div className="lf-ui lf-ui--activity">
        <div className="lf-score-head">
          <div className="lf-score-ring">
            <strong>84</strong>
            <small>/100</small>
          </div>
          <div>
            <strong>High Passing Activity</strong>
            <small>21:30 IST · 0% Rain (Open-Meteo)</small>
          </div>
        </div>
        <div className="lf-mini-bars">
          {[
            ["Open shops", "24/24", 100],
            ["24h Medical / Aid", "20/20", 100],
            ["Shortest dark gap", "18/22", 82],
            ["Metro & BMTC", "16/16", 100],
          ].map(([k, v, w]) => (
            <div key={k} className="lf-mini-bar">
              <div><span>{k}</span><strong>{v}</strong></div>
              <i><b style={{ width: `${w}%` }} /></i>
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (id === "community") {
    return (
      <div className="lf-ui lf-ui--community">
        <div className="lf-comm-top">
          <strong>Bengaluru Circle</strong>
          <span className="lf-badge-lime">~120m Live Grid</span>
        </div>
        <div className="lf-comm-card">
          <span className="lf-tag-lime">TRANSIT · VERIFIED</span>
          <strong>SV Road Metro Gate B</strong>
          <small>Floodlights bright · 6 autos queued (+14)</small>
        </div>
        <div className="lf-comm-card">
          <span className="lf-tag-amber">HAZARD · CORROBORATED</span>
          <strong>Domlur Service Rd Dip</strong>
          <small>Waterlogged curb after rain · Bypass active</small>
        </div>
      </div>
    );
  }

  return (
    <div className="lf-ui lf-ui--coride">
      <div className="lf-ocr-box">
        <span className="lf-ocr-label">CameraX On-Device OCR</span>
        <div className="lf-plate-chip">
          <strong>KA 03 AB 5647</strong>
          <span className="lf-scan-beam" />
        </div>
        <small>Photo stays local unless you share</small>
      </div>
      <div className="lf-coride-card">
        <strong>Co-Ride QR Session Active</strong>
        <small>Your Guardian &amp; drop stay hidden from co-riders</small>
        <div className="lf-coride-pills">
          <span>Token 44m</span>
          <span>Arrive independently</span>
        </div>
      </div>
    </div>
  );
}

export function DemoLanding({ user, onOpenDialog, onCommunityGoogleSignIn }) {
  const [angle, setAngle] = useState(0);
  const [orbitPaused, setOrbitPaused] = useState(false);
  const [selectedFeatureId, setSelectedFeatureId] = useState(null);
  const [phoneIdx, setPhoneIdx] = useState(0);
  const [phonePaused, setPhonePaused] = useState(false);
  const [corridorId, setCorridorId] = useState("c1");
  const [depTime, setDepTime] = useState("21:45");
  const [activeSegIdx, setActiveSegIdx] = useState(0);
  const [formulaMode, setFormulaMode] = useState("walk");
  const mouseBiasRef = useRef(0);

  const selectedFeature = useMemo(
    () => VORTEX_FEATURES.find((f) => f.id === selectedFeatureId) || null,
    [selectedFeatureId],
  );
  const phoneScene = PHONE_SCENES[phoneIdx];
  const activeCorridor = APP_CORRIDORS.find((c) => c.id === corridorId) || APP_CORRIDORS[0];
  const windowData = activeCorridor.windows[depTime] || activeCorridor.windows["21:45"];
  const formulaRows = MODE_BREAKDOWN[formulaMode] || MODE_BREAKDOWN.walk;

  const apkUrl = useMemo(() => {
    const origin = typeof window !== "undefined" ? window.location.origin : "https://wayora.app";
    return `${origin}/downloads/WAYORA-latest.apk`;
  }, []);
  const qrMatrix = useMemo(() => buildInviteQrMatrix(apkUrl), [apkUrl]);

  useEffect(() => {
    document.documentElement.dataset.ready = "1";
  }, []);

  useEffect(() => {
    if (orbitPaused || selectedFeatureId) return;
    if (typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let raf = 0;
    let last = performance.now();
    const tick = (now) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      setAngle((prev) => (prev + dt * 0.065) % (Math.PI * 2));
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(tick);
  }, [orbitPaused, selectedFeatureId]);

  useEffect(() => {
    if (phonePaused) return;
    if (typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const id = window.setInterval(() => {
      setPhoneIdx((prev) => (prev + 1) % PHONE_SCENES.length);
    }, 4500);
    return () => window.clearInterval(id);
  }, [phonePaused]);

  const cycleSelected = (delta) => {
    const cur = VORTEX_FEATURES.findIndex((f) => f.id === selectedFeatureId);
    if (cur < 0) return;
    const next = (cur + delta + VORTEX_FEATURES.length) % VORTEX_FEATURES.length;
    setSelectedFeatureId(VORTEX_FEATURES[next].id);
  };

  return (
    <div className="wl-page">
      <main id="top">
        {/* 1. VELARA VORTEX HERO — Original WAYORA Copy + Enlarged Constant-Speed Orbit */}
        <section className="vv-hero" aria-labelledby="hero-h">
          <div className="vv-watermark" aria-hidden="true">WAYORA</div>

          <div className="wrap vv-hero__grid">
            <div className="vv-hero__copy">
              <p className="vv-kicker">(PASSING-TIME ROUTE INTELLIGENCE)</p>
              <h1 id="hero-h">
                Know which streets stay <em>active &amp; safe.</em>
              </h1>
              <p className="vv-lead">
                Most maps optimize for distance alone. WAYORA compares multiple exits and parallel corridors side-by-side—checking which shops, clinics, and transit stops are open at the exact minute you pass them, mapping CCTV coverage, and letting you click your own preferred road.
              </p>

              <div className="vv-cta-row">
                <a className="vv-link-cta" href="/explore">
                  <span>Compare routes now</span>
                  <span aria-hidden="true">&rarr;</span>
                </a>
                <a className="btn btn--secondary vv-apk-pill" href="#download">
                  Download Android APK
                </a>
              </div>
              <p className="vv-hint">Click any orbiting WAYORA feature card to expand details.</p>
            </div>

            <div
              className="vv-ring-stage"
              onMouseEnter={() => setOrbitPaused(true)}
              onMouseLeave={() => setOrbitPaused(false)}
            >
              <div className="vv-ring-orbit" role="list" aria-label="Interactive WAYORA capabilities">
                {VORTEX_FEATURES.map((feat, i) => {
                  const n = VORTEX_FEATURES.length;
                  const theta = angle + (i / n) * Math.PI * 2;
                  const x = Math.cos(theta) * 236;
                  const y = Math.sin(theta) * 194;
                  const depth = (Math.sin(theta) + 1) * 0.5;
                  const scale = 0.8 + depth * 0.34;
                  const zIndex = Math.round(10 + depth * 30);
                  const blurPx = (1 - depth) * 1.1;
                  const isSel = selectedFeatureId === feat.id;
                  const isLight = feat.tone === "ivory";

                  return (
                    <button
                      key={feat.id}
                      type="button"
                      role="listitem"
                      className={`vv-card vv-card--${feat.tone}${isSel ? " is-selected" : ""}`}
                      onClick={() => setSelectedFeatureId(feat.id)}
                      aria-label={`${feat.title} — click to expand`}
                      style={{
                        zIndex: isSel ? 60 : zIndex,
                        transform: `translate(-50%, -50%) translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) scale(${scale.toFixed(3)})`,
                        filter: blurPx > 0.35 && !isSel ? `blur(${blurPx.toFixed(2)}px)` : "none",
                      }}
                    >
                      <span className="vv-card__cap">{feat.short}</span>
                      <TileMiniArt id={feat.id} light={isLight} />
                    </button>
                  );
                })}
              </div>

              {selectedFeature && (
                <div className="vv-expand-panel" role="dialog" aria-label={selectedFeature.title}>
                  <div className="vv-expand-head">
                    <span className="mono vv-expand-tag">{selectedFeature.tag}</span>
                    <button
                      type="button"
                      className="vv-expand-close"
                      aria-label="Close feature details"
                      onClick={() => setSelectedFeatureId(null)}
                    >
                      &times;
                    </button>
                  </div>
                  <h3>{selectedFeature.title}</h3>
                  <p>{selectedFeature.summary}</p>
                  <div className="vv-expand-stack">{selectedFeature.stack}</div>
                  <div className="vv-expand-metrics">
                    {selectedFeature.metrics.map(([k, v]) => (
                      <div key={k} className="vv-expand-stat">
                        <span>{k}</span>
                        <strong>{v}</strong>
                      </div>
                    ))}
                  </div>
                  <div className="vv-expand-actions">
                    <a className="btn btn--primary" href={selectedFeature.ctaHref}>
                      {selectedFeature.ctaLabel}
                    </a>
                    <div className="vv-expand-nav">
                      <button type="button" onClick={() => cycleSelected(-1)} aria-label="Previous card">&larr;</button>
                      <button type="button" onClick={() => cycleSelected(1)} aria-label="Next card">&rarr;</button>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        </section>

        {/* 2. THREEUI LAUNCH FILM STAGE — 6 Distinct Animated App Screens on Mirror Studio Floor */}
        <section
          className="lf-studio"
          id="launch-film"
          aria-labelledby="film-h"
          onMouseEnter={() => setPhonePaused(true)}
          onMouseLeave={() => setPhonePaused(false)}
        >
          <div className="lf-sparks" aria-hidden="true">
            {[8, 16, 24, 34, 46, 58, 67, 75, 84, 92].map((leftPct, idx) => (
              <span
                key={leftPct}
                style={{
                  left: `${leftPct}%`,
                  animationDelay: `${idx * 0.55}s`,
                  animationDuration: `${4.2 + (idx % 3) * 1.1}s`,
                }}
              />
            ))}
          </div>
          <div className="lf-floor-horizon" aria-hidden="true" />
          <div className="wrap lf-studio__grid">
            <div className="lf-copy">
              <div className="lf-tabs" role="tablist" aria-label="Phone feature reel">
                {PHONE_SCENES.map((sc, idx) => (
                  <button
                    key={sc.id}
                    type="button"
                    role="tab"
                    aria-selected={phoneIdx === idx}
                    className={`lf-tab${phoneIdx === idx ? " is-active" : ""}`}
                    onClick={() => setPhoneIdx(idx)}
                  >
                    <span>{sc.step}</span> {sc.label}
                  </button>
                ))}
              </div>

              <div className="lf-kinetic" key={phoneScene.id}>
                <h2 id="film-h">{phoneScene.headline}</h2>
                <p className="lf-sub">{phoneScene.sub}</p>
              </div>

              <div className="btn-row">
                <a className="btn btn--primary" href="/explore">Explore live map</a>
                <a className="btn btn--secondary" href="/safety">SafeTrack &amp; Vault</a>
              </div>
            </div>

            <div className="lf-phone-col">
              <div className="lf-phone-stage" style={{ transform: phoneScene.tilt }}>
                <div className="lf-phone">
                  <div className="lf-phone__inner">
                    <div className="lf-statusbar">
                      <span>9:41</span>
                      <span className="lf-island">
                        <i className="wl-pulse-dot" />
                        <span>{phoneScene.island}</span>
                      </span>
                      <span>5G</span>
                    </div>

                    <div className="lf-phone__screen" key={`scr-${phoneScene.id}`}>
                      <div className="lf-screen-brand">
                        <strong>WAYORA</strong>
                        <a href="/explore" className="lf-mini-pill">LIVE APP</a>
                      </div>
                      <PhoneScreenContent id={phoneScene.id} />
                    </div>
                  </div>
                </div>

                {/* Glossy Mirror Reflection on Dark Studio Floor */}
                <div className="lf-phone-reflection" aria-hidden="true">
                  <div className="lf-phone__inner">
                    <PhoneScreenContent id={phoneScene.id} />
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* 3. CORE IDEA — ORIGINAL WAYORA COPY + INTERACTIVE CORRIDOR SIMULATOR */}
        <section className="section wl-section" id="app-frame" aria-labelledby="app-frame-h">
          <div className="wrap stack-5">
            <div className="section-head">
              <p className="vv-kicker">Core Idea</p>
              <h2 id="app-frame-h">More than ETA: see what is open when you get there.</h2>
              <p>A road that feels busy at 5 PM can be completely shut at 10:30 PM. WAYORA checks real storefront schedules at the minute you pass each block.</p>
            </div>

            <div className="wl-sim-shell">
              <div className="wl-sim-controls">
                <div>
                  <div className="wl-app__label">Bengaluru Corridors</div>
                  <div className="wl-app__corridors">
                    {APP_CORRIDORS.map((c) => (
                      <button
                        key={c.id}
                        type="button"
                        className={`wl-app__btn${corridorId === c.id ? " is-on" : ""}`}
                        onClick={() => {
                          setCorridorId(c.id);
                          setActiveSegIdx(0);
                        }}
                      >
                        <strong>{c.name}</strong>
                        <small>{c.tag}</small>
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <div className="wl-app__label">Departure window (IST)</div>
                  <div className="tabs" role="tablist" aria-label="Departure time">
                    {["20:30", "21:45", "23:00"].map((slot) => (
                      <button
                        key={slot}
                        type="button"
                        role="tab"
                        className="tab"
                        aria-selected={depTime === slot}
                        onClick={() => setDepTime(slot)}
                      >
                        {slot}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div className="wl-sim-visual">
                <div className="wl-app__statrow">
                  <div className="wl-stat-box">
                    <span>Corridor score</span>
                    <strong style={{ color: "#c5f36a" }}>{windowData.score}</strong>
                  </div>
                  <div className="wl-stat-box">
                    <span>Open shops</span>
                    <strong>{windowData.shops}</strong>
                  </div>
                  <div className="wl-stat-box">
                    <span>Passing rain</span>
                    <strong>{windowData.rain}</strong>
                  </div>
                </div>

                <div className="wl-seg-list">
                  {windowData.segments.map((seg, i) => (
                    <button
                      key={seg.name}
                      type="button"
                      className={`wl-seg-row${activeSegIdx === i ? " is-on" : ""}`}
                      onClick={() => setActiveSegIdx(i)}
                    >
                      <span className="wl-seg-time">{seg.t}</span>
                      <span>
                        <strong className="wl-seg-name" style={{ display: "block" }}>{seg.name}</strong>
                        <span className="wl-seg-sub">{seg.meta}</span>
                      </span>
                      <span className="wl-hud-tag">{seg.badge}</span>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* 4. DOWNLOAD ANDROID APK */}
        <section className="section wl-section" id="download" aria-labelledby="download-h">
          <div className="wrap">
            <div className="wl-download-band">
              <div>
                <span className="wl-app__label" style={{ color: "#c5f36a" }}>Native Android Companion App</span>
                <h2 id="download-h">Download the WAYORA Android APK.</h2>
                <p style={{ marginTop: 12, color: "#cfd6ce", maxWidth: "56ch" }}>
                  Includes non-blocking splash resilience, web cache busting on updates, arm64-v8a + armeabi-v7a compatibility, Android 16 Dynamic Island, CameraX plate OCR, and Keystore SafeTrack.
                </p>

                <div className="wl-dl-meta">
                  <span className="wl-dl-spec">Version 1.2.3 (b15)</span>
                  <span className="wl-dl-spec">arm64-v8a + armv7</span>
                  <span className="wl-dl-spec">Android 8.0 - 16</span>
                  <span className="wl-dl-spec">HD Live SOS Stream</span>
                </div>

                <div className="btn-row">
                  <a className="btn btn--primary" href="/downloads/WAYORA-latest.apk" download="WAYORA-v1.2.3-b15.apk">
                    Download Android APK
                  </a>
                  <a className="btn btn--secondary" href="https://github.com/aditya-yadav664/WAYORA" target="_blank" rel="noreferrer">
                    View GitHub Source
                  </a>
                </div>
              </div>

              <div className="wl-qr-card">
                <span className="mono" style={{ fontSize: 12, color: "#c5f36a" }}>SCAN TO INSTALL ON PHONE</span>
                <div className="wl-qr-frame">
                  <svg
                    width="164"
                    height="164"
                    viewBox={`-2 -2 ${qrMatrix.length + 4} ${qrMatrix.length + 4}`}
                    shapeRendering="crispEdges"
                    role="img"
                    aria-label="Scannable QR code to download WAYORA Android APK"
                  >
                    <rect x="-2" y="-2" width={qrMatrix.length + 4} height={qrMatrix.length + 4} fill="#f4f6f1" />
                    {qrMatrix.map((row, y) =>
                      row.map((on, x) =>
                        on ? <rect key={`${x}-${y}`} x={x} y={y} width="1" height="1" fill="#111613" /> : null,
                      ),
                    )}
                  </svg>
                </div>
                <span style={{ fontSize: 12.5, color: "#b7bdb8" }}>
                  {typeof window !== "undefined" && (window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1")
                    ? "Live ISO QR (open on your LAN IP or hosted URL to scan directly from mobile)."
                    : "Enable \"Install unknown apps\" in Android Settings after download."}
                </span>
              </div>
            </div>
          </div>
        </section>

        {/* 5. MODE-ADAPTIVE SCORING */}
        <section className="section wl-section" id="formula" aria-labelledby="formula-h">
          <div className="wrap stack-5">
            <div className="section-head">
              <p className="vv-kicker">Mode-Adaptive Scoring</p>
              <h2 id="formula-h">Walking needs different evidence than driving.</h2>
              <p>WAYORA automatically shifts its 100-point formula weights depending on whether you walk, ride a two-wheeler, drive, or take Metro &amp; BMTC.</p>
            </div>

            <div className="tabs" role="tablist" aria-label="Travel mode weights">
              {[["walk", "Walk mode"], ["motorcycle", "2 Wheeler"], ["bus", "Bus / Metro"]].map(([m, label]) => (
                <button
                  key={m}
                  type="button"
                  role="tab"
                  className="tab"
                  aria-selected={formulaMode === m}
                  onClick={() => setFormulaMode(m)}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="wl-formula-bars">
              {formulaRows.map(([label, pts]) => (
                <div key={label} className="wl-bar-item">
                  <span>{label}</span>
                  <div className="wl-bar-track"><div className="wl-bar-fill" style={{ width: `${(pts / 26) * 100}%` }} /></div>
                  <strong className="mono">{pts} pts</strong>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* 6. HONEST EVIDENCE & FAQ */}
        <section className="section wl-section" id="faq" aria-labelledby="faq-h">
          <div className="wrap stack-5">
            <div className="section-head">
              <p className="vv-kicker">Honest Evidence</p>
              <h2 id="faq-h">Clear about what is known. Honest where data is partial.</h2>
            </div>
            <div className="faq">
              {[
                ["Does acoustic sensing record voices or audio?", "No. Android AudioRecord evaluates 0.96 s ambient windows in memory and zeroes the buffer immediately on-device without speech transcription or audio uploads."],
                ["Why install the Android APK alongside the web explorer?", "The APK adds Android 16 Dynamic Island notifications, CameraX plate scanning, Keystore AES-GCM offline SafeTrack queuing, and Hey Wavy standby wake."],
                ["What triggers Guardian SOS emails automatically?", "Going off-route beyond threshold, sustained missed check-ins, or unanswered Hey Wavy proactive checks during active SafeTrack sessions."],
              ].map(([q, a]) => (
                <details key={q} className="faq__item">
                  <summary>{q}</summary>
                  <div className="faq__body"><p>{a}</p></div>
                </details>
              ))}
            </div>
          </div>
        </section>
      </main>

      <footer className="closing wl-page">
        <div className="wrap">
          <div className="closing__cta">
            <h2>Plan your next evening trip with street-level clarity.</h2>
            <p className="closing__sub">Compare real routes, live business hours, preferred roads, and CCTV coverage across Bengaluru.</p>
            <div className="btn-row">
              <a className="btn btn--primary" href="/explore">Compare routes now</a>
              <a className="btn btn--secondary" href="#download">Download APK</a>
              {!user && onOpenDialog && (
                <button type="button" className="btn btn--secondary" onClick={() => onOpenDialog("Log in")}>
                  Sign in for SafeTrack
                </button>
              )}
              {!user && onCommunityGoogleSignIn && (
                <button type="button" className="btn btn--secondary" onClick={onCommunityGoogleSignIn}>
                  Google Sign in
                </button>
              )}
            </div>
          </div>

          <div className="footer">
            <div>
              <strong>WAYORA</strong>
              <p style={{ marginTop: 8, color: "var(--muted)", fontSize: 14 }}>Know more than the way.</p>
            </div>
            <div>
              <p className="t-label">Product</p>
              <a href="/explore">Route Explorer</a>
              <a href="/community">Community Circle</a>
              <a href="/safety">SafeTrack Vault</a>
              <a href="/lab-remote">Remote Test Console</a>
            </div>
            <div>
              <p className="t-label">Resources</p>
              <a href="#download">Android APK Download</a>
              <a href="#launch-film">Feature Showcase</a>
              <a href="#formula">100-Point Rubric</a>
              <a href="https://github.com/aditya-yadav664/WAYORA" target="_blank" rel="noreferrer">GitHub Repository</a>
            </div>
            <div>
              <p className="t-label">Built for commuters</p>
              <span style={{ color: "var(--muted)", fontSize: 14 }}>Bengaluru coverage · Overture Maps, OSM, Open-Meteo &amp; MapLibre</span>
            </div>
          </div>
        </div>
      </footer>
    </div>
  );
}
export default DemoLanding;
