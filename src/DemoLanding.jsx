import React, { useEffect, useMemo, useRef, useState } from "react";
import "./demo-landing.css";
import { HeroDiorama3D } from "./components/HeroDiorama3D.jsx";
import { LiquidAccordion } from "./components/ui/liquid-glass-accordion.tsx";
import { LiquidGlassWordmarkFooter } from "./components/ui/liquid-glass-wordmark-footer.tsx";
import { SkylineFreelanceHero } from "./components/ui/skyline-freelance-hero.tsx";
import { WavyDropMascot } from "./components/WavyDropMascot.jsx";
import footerBackdropImg from "./assets/images/wayora_night_footer_backdrop_1797606218230.jpg";

const FOOTER_LINK_GROUPS = [
  {
    title: "Explore",
    links: [
      { label: "Route Explorer", href: "/explore" },
      { label: "Community Circle", href: "/community" },
      { label: "SafeTrack Vault", href: "/safety" },
    ],
  },
  {
    title: "Features",
    links: [
      { label: "3D Corridor Engine", href: "#top" },
      { label: "App Showcase", href: "#launch-film" },
      { label: "100-Point Scoring", href: "#formula" },
    ],
  },
  {
    title: "Resources",
    links: [
      { label: "FAQs", href: "#faq" },
      { label: "Remote Test Console", href: "/lab-remote" },
      { label: "GitHub Repository", href: "https://github.com/aditya-yadav664/WAYORA" },
    ],
  },
];

const WAYORA_FOOTER_MARK = (
  <svg width="24" height="24" viewBox="0 0 36 36" aria-hidden="true">
    <path fill="currentColor" d="M2 6h7l3 15 5-10h6L12 32H7zm19 18L30 5h6L22 32h-6z" />
  </svg>
);

const FAQ_ITEMS = [
  {
    id: "acoustic",
    question: "Does acoustic sensing record voices or audio?",
    answer:
      "No. Android AudioRecord evaluates 0.96 s ambient windows in memory and zeroes the buffer immediately on-device without speech transcription or audio uploads.",
  },
  {
    id: "apk",
    question: "Why install the Android APK alongside the web explorer?",
    answer:
      "The APK adds Android 16 Dynamic Island notifications, CameraX plate scanning, Keystore AES-GCM offline SafeTrack queuing, and Hey Wavy standby wake.",
  },
  {
    id: "guardian",
    question: "What triggers Guardian SOS emails automatically?",
    answer:
      "Going off-route beyond threshold, sustained missed check-ins, or unanswered Hey Wavy proactive checks during active SafeTrack sessions.",
  },
  {
    id: "passing-time",
    question: "How does passing-time scoring differ from standard ETA?",
    answer:
      "WAYORA checks which storefronts, pharmacies, lighting, and transit stations are open at the exact minute you walk or ride past each block—not just when you depart.",
  },
  {
    id: "offline",
    question: "What happens if mobile connectivity drops mid-journey?",
    answer:
      "SafeTrack encrypts your timeline and location pings locally using Android Keystore AES-GCM, then syncs the full record automatically once signal returns.",
  },
];

const HERO_MODELS = [
  {
    id: "time",
    shortLabel: "01 · Time-Shift",
    titlePre: "The shortest route at 6 PM is not the ",
    titleEm: "safest route at 10.",
    lead:
      "Standard maps optimize for distance alone. WAYORA compares multiple exits and parallel corridors side-by-side—checking open shops, transit activity, and closed shutters at the exact minute you pass each block.",
    defaultSub: 0,
    stops: [
      {
        id: "1800",
        label: "6:00 PM",
        note: "168 open storefronts · Even shortcuts stay busy before dusk",
        topTag: "Retail shutters open",
        tagDanger: false,
        calloutA: { title: "Active Corridor", body: "94/100 · 168 open storefronts" },
        calloutB: { title: "Parallel lane", body: "76/100 · Shops open" },
      },
      {
        id: "2030",
        label: "8:30 PM",
        note: "142 open storefronts · Side lanes thin out after dinner rush",
        topTag: "Evening dining rush",
        tagDanger: false,
        calloutA: { title: "Active Corridor", body: "90/100 · 142 open storefronts" },
        calloutB: { title: "Quiet shortcut", body: "58/100 · Thinning traffic" },
      },
      {
        id: "2215",
        label: "10:15 PM",
        note: "118 open storefronts · 24h pharmacy, cafe & Metro keep spine lit",
        topTag: "Closed at 9:30 PM",
        tagDanger: true,
        calloutA: { title: "Active Corridor", body: "88/100 · 118 open storefronts" },
        calloutB: { title: "Quiet / unlit shortcut", body: "42/100 · Retail shuttered" },
      },
      {
        id: "2345",
        label: "11:45 PM",
        note: "54 late storefronts · Only manned hubs & late corridors active",
        topTag: "Closed at 9:30 PM",
        tagDanger: true,
        calloutA: { title: "Active Corridor", body: "79/100 · 54 late storefronts" },
        calloutB: { title: "Quiet / unlit shortcut", body: "26/100 · Dark alley" },
      },
    ],
  },
  {
    id: "lux",
    shortLabel: "02 · Illumination",
    titlePre: "Route by the light, ",
    titleEm: "not by the darkness.",
    lead:
      "Mapping real-time streetlamp density, luminary footprints, unlit side stretches, and illuminated transit paths minute by minute along every candidate exit.",
    defaultSub: 0,
    stops: [
      {
        id: "dark",
        label: "Darkness",
        note: "38/100 Lux · Sparse side-street lighting after late shutdown",
        topTag: "34 active lamp posts",
        tagDanger: true,
        calloutA: { title: "Illumination Index", body: "38/100 · 34 lamps active" },
        calloutB: { title: "Dark corridor gap", body: "110m unlit stretch" },
      },
      {
        id: "partial",
        label: "Partial",
        note: "68/100 Lux · Main boulevard lit while side lanes dim",
        topTag: "78 active lamp posts",
        tagDanger: false,
        calloutA: { title: "Illumination Index", body: "68/100 · 78 lamps active" },
        calloutB: { title: "Side turn-off", body: "44/100 · Reduced lux" },
      },
      {
        id: "full",
        label: "Fully Lit · 94%",
        note: "94/100 Lux · 124 active lamp posts illuminating the active route",
        topTag: "124 active lamp posts",
        tagDanger: false,
        calloutA: { title: "Illumination Index", body: "94/100 · Continuous lux" },
        calloutB: { title: "Transit spine", body: "124 lit lamp pools" },
      },
    ],
  },
  {
    id: "crowd",
    shortLabel: "03 · Crowd-Pulse",
    titlePre: "Safety in numbers: ",
    titleEm: "walk where people are walking.",
    lead:
      "Tracking real evening pedestrian density, open night markets, warm café patios, and active transit footfalls so you always keep eyes on the street.",
    defaultSub: 0,
    stops: [
      {
        id: "quiet",
        label: "Quiet",
        note: "180+ walkers/hr · Lighter off-peak circulation outside hubs",
        topTag: "Light thermal flow",
        tagDanger: false,
        calloutA: { title: "Active pedestrian flow", body: "180+ per hour · Quiet" },
        calloutB: { title: "Open café zone", body: "4 late patios open" },
      },
      {
        id: "moderate",
        label: "Moderate",
        note: "460+ walkers/hr · Steady restaurant & commuter foot traffic",
        topTag: "Warm crowd cluster",
        tagDanger: false,
        calloutA: { title: "Active pedestrian flow", body: "460+ per hour · Steady" },
        calloutB: { title: "Night food stalls", body: "11 active kiosks" },
      },
      {
        id: "high",
        label: "High · Peak Pulse",
        note: "820+ walkers/hr · Vibrant café terraces, food trucks & crossings",
        topTag: "Peak evening pulse",
        tagDanger: false,
        calloutA: { title: "Active pedestrian flow", body: "820+ per hour" },
        calloutB: { title: "Café & Market Spine", body: "Peak flow until 11:30 PM" },
      },
    ],
  },
  {
    id: "haven",
    shortLabel: "04 · Safe Havens",
    titlePre: "Never more than ",
    titleEm: "2 minutes from help.",
    lead:
      "Pinpointing verified safe havens, staffed metro gates, 24/7 pharmacies, police aid kiosks, and nearby community guardians connected along every step.",
    defaultSub: 0,
    showRadar: true,
    stops: [
      {
        id: "nearest",
        label: "Nearest Hub · 90m",
        note: "Metro Gate 2 & 24/7 Pharmacy less than 1 minute along corridor",
        topTag: "Safe Haven: Metro Gate 2",
        tagDanger: false,
        calloutA: { title: "24/7 Hub", body: "Pharmacy & Store · Open" },
        calloutB: { title: "Haven density", body: "4 verified hubs nearby" },
      },
      {
        id: "network",
        label: "All 14 Nodes",
        note: "Metro Gate 2, police post & 24/7 pharmacy connected by safe paths",
        topTag: "Safe Haven: Metro Gate 2",
        tagDanger: false,
        calloutA: { title: "24/7 Hub: Pharmacy & Store", body: "Staffed · Medical & CCTV" },
        calloutB: { title: "Haven density", body: "14 nodes nearby" },
      },
    ],
  },
];

const PHONE_SCENES = [
  {
    id: "nav",
    step: "01",
    label: "Smart Navigation",
    yaw: -18,
    pitch: 4,
    headline: "Navigate beyond the shortest route.",
    sub: "Time-aware routes evaluated using street activity, operating hours, road conditions and real-world travel conditions.",
  },
  {
    id: "wavy",
    step: "02",
    label: "Hey Wavy & SOS",
    yaw: 15,
    pitch: 3,
    headline: "Your journey. Your voice. Your Guardian.",
    sub: "Hands-free Gemini voice assistance, journey check-ins and Guardian alerts when you need support.",
  },
  {
    id: "vault",
    step: "03",
    label: "Offline Evidence Vault",
    yaw: -16,
    pitch: 4,
    headline: "Your journey history, even when connectivity disappears.",
    sub: "Encrypted journey records, offline location history and a timestamped incident timeline that syncs when connectivity returns.",
  },
  {
    id: "activity",
    step: "04",
    label: "Street Intelligence",
    yaw: 14,
    pitch: 3,
    headline: "Understand the street before you reach it.",
    sub: "Environmental hazards, acoustic activity, road conditions and time-based street intelligence.",
  },
  {
    id: "community",
    step: "05",
    label: "Community Support",
    yaw: -15,
    pitch: 4,
    headline: "Real observations. Better-informed journeys.",
    sub: "Crowdsourced road advisories, hazard reports and local travel updates that help improve route awareness.",
  },
  {
    id: "coride",
    step: "06",
    label: "Plate OCR & Co-Ride",
    yaw: 15,
    pitch: 3,
    headline: "More visibility. More accountability.",
    sub: "Vehicle plate capture, route deviation monitoring and connected journeys for shared rides.",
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



function WavyVoiceCanvas({ active, theme = "light" }) {
  const canvasRef = useRef(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    const ctx = canvas.getContext("2d");
    if (!ctx) return undefined;
    const isLight = theme === "light";

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const width = 260;
    const height = 74;
    canvas.width = width * dpr;
    canvas.height = height * dpr;
    ctx.scale(dpr, dpr);

    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const waves = isLight
      ? [
          { freq: 0.032, speed: 3.4, amp: 21, phase: 0.0, fill: "rgba(2, 132, 199, 0.22)", stroke: "rgba(2, 132, 199, 0.85)" },
          { freq: 0.048, speed: -2.7, amp: 18, phase: 1.4, fill: "rgba(22, 163, 74, 0.22)", stroke: "rgba(22, 163, 74, 0.9)" },
          { freq: 0.025, speed: 2.1, amp: 23, phase: 2.6, fill: "rgba(79, 70, 229, 0.16)", stroke: "rgba(79, 70, 229, 0.72)" },
          { freq: 0.062, speed: -3.9, amp: 13, phase: 0.7, fill: "rgba(13, 148, 136, 0.18)", stroke: "rgba(13, 148, 136, 0.8)" },
        ]
      : [
          { freq: 0.032, speed: 3.4, amp: 21, phase: 0.0, fill: "rgba(56, 189, 248, 0.36)", stroke: "rgba(125, 211, 252, 0.94)" },
          { freq: 0.048, speed: -2.7, amp: 18, phase: 1.4, fill: "rgba(197, 243, 106, 0.32)", stroke: "rgba(197, 243, 106, 0.95)" },
          { freq: 0.025, speed: 2.1, amp: 23, phase: 2.6, fill: "rgba(129, 140, 248, 0.3)", stroke: "rgba(165, 180, 252, 0.84)" },
          { freq: 0.062, speed: -3.9, amp: 13, phase: 0.7, fill: "rgba(45, 212, 191, 0.3)", stroke: "rgba(94, 234, 212, 0.88)" },
        ];

    const renderFrame = (timeSec) => {
      ctx.clearRect(0, 0, width, height);
      ctx.save();
      ctx.globalCompositeOperation = isLight ? "source-over" : "screen";
      const cy = height * 0.5;
      const energy = active ? 1 : 0.5;
      const cadence = 0.7 + 0.3 * Math.abs(Math.sin(timeSec * 2.3 + Math.sin(timeSec * 1.1)));
      const speechPulse = active ? cadence : 0.48;

      for (let w = 0; w < waves.length; w++) {
        const cfg = waves[w];
        const ampScale = cfg.amp * energy * speechPulse;
        ctx.beginPath();
        for (let x = 0; x <= width; x += 3) {
          const norm = x / width;
          const env = Math.pow(Math.sin(Math.PI * norm), 1.75);
          const harmonic = Math.sin(x * cfg.freq * 1.6 - timeSec * cfg.speed * 0.7) * 0.25;
          const y = cy + (Math.sin(x * cfg.freq + timeSec * cfg.speed + cfg.phase) + harmonic) * ampScale * env;
          if (x === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        for (let x = width; x >= 0; x -= 3) {
          const norm = x / width;
          const env = Math.pow(Math.sin(Math.PI * norm), 1.75);
          const harmonic = Math.sin(x * cfg.freq * 1.6 - timeSec * cfg.speed * 0.7) * 0.22;
          const y = cy - (Math.sin(x * cfg.freq + timeSec * cfg.speed + cfg.phase + 0.55) + harmonic) * ampScale * 0.86 * env;
          ctx.lineTo(x, y);
        }
        ctx.closePath();
        ctx.fillStyle = cfg.fill;
        ctx.fill();
        ctx.lineWidth = 1.25;
        ctx.strokeStyle = cfg.stroke;
        ctx.stroke();
      }

      // Luminous center vocal spine + subtle drifting voice motes
      ctx.beginPath();
      ctx.moveTo(8, cy);
      ctx.lineTo(width - 8, cy);
      ctx.strokeStyle = isLight ? "rgba(15, 23, 42, 0.22)" : "rgba(255, 255, 255, 0.42)";
      ctx.lineWidth = 0.9;
      ctx.stroke();

      for (let i = 0; i < 6; i++) {
        const px = ((timeSec * (26 + i * 7) + i * 44) % (width - 36)) + 18;
        const py = cy + Math.sin(timeSec * 3.2 + i * 1.7) * 14 * speechPulse;
        ctx.beginPath();
        ctx.arc(px, py, 1.35, 0, Math.PI * 2);
        ctx.fillStyle = isLight
          ? (i % 2 === 0 ? "rgba(22, 163, 74, 0.75)" : "rgba(2, 132, 199, 0.75)")
          : (i % 2 === 0 ? "rgba(197, 243, 106, 0.75)" : "rgba(125, 211, 252, 0.75)");
        ctx.fill();
      }
      ctx.restore();
    };

    if (reduced) {
      renderFrame(1.2);
      return undefined;
    }

    let raf = 0;
    const start = performance.now();
    const loop = (now) => {
      renderFrame((now - start) / 1000);
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [active, theme]);

  return <canvas ref={canvasRef} className="lf-wavy-canvas" aria-hidden="true" />;
}

function drawRoundedRectPath(ctx, x, y, w, h, r) {
  const rr = Math.min(r, w * 0.5, h * 0.5);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

function drawMapPill(ctx, text, cx, cy, opts = {}) {
  const { bg = "rgba(15, 23, 32, 0.9)", border = "rgba(148, 163, 184, 0.24)", color = "#cbd5e1", fontSize = 8.5 } = opts;
  ctx.save();
  ctx.font = `600 ${fontSize}px system-ui, -apple-system, sans-serif`;
  const padX = 6;
  const w = ctx.measureText(text).width + padX * 2;
  const h = fontSize + 7;
  drawRoundedRectPath(ctx, cx - w * 0.5, cy - h * 0.5, w, h, h * 0.5);
  ctx.fillStyle = bg;
  ctx.fill();
  ctx.strokeStyle = border;
  ctx.lineWidth = 0.8;
  ctx.stroke();
  ctx.fillStyle = color;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(text, cx, cy + 0.3);
  ctx.restore();
}

function NavMapCanvas({ preferRoad = true, variant = "nav", activeSensor = "acoustic", theme = "light" }) {
  const canvasRef = useRef(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    const ctx = canvas.getContext("2d");
    if (!ctx) return undefined;
    const isLight = theme === "light";

    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let width = 256;
    let height = 228;
    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      width = Math.max(200, Math.round(rect.width || 256));
      height = Math.max(170, Math.round(rect.height || 228));
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = width * dpr;
      canvas.height = height * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();

    // Gentle S-curve spine of a live corridor approaching main right turn
    const spineX = (wy) => {
      if (preferRoad) {
        return 0.02 * Math.sin(wy * 4.2) + Math.pow(Math.max(0, wy - 0.38), 1.65) * 0.42;
      }
      return -0.04 * Math.sin(wy * 5.0) + Math.pow(Math.max(0, wy - 0.25), 1.45) * 0.28;
    };

    // Perspective projection: wy = 0 (near bottom camera) .. 1.2 (horizon)
    const project = (wx, wy) => {
      const persp = 1 / (1 + wy * 1.95);
      const uMin = 1 / (1 + 1.2 * 1.95);
      const vNorm = (persp - uMin) / (1 - uMin);
      const sy = height * (0.04 + 0.96 * vNorm);
      const sx = width * 0.48 + wx * width * 0.92 * persp;
      return { x: sx, y: sy, scale: persp };
    };

    const drawQuad = (x1, y1, x2, y2, x3, y3, x4, y4, fill, stroke) => {
      const p1 = project(x1, y1);
      const p2 = project(x2, y2);
      const p3 = project(x3, y3);
      const p4 = project(x4, y4);
      ctx.beginPath();
      ctx.moveTo(p1.x, p1.y);
      ctx.lineTo(p2.x, p2.y);
      ctx.lineTo(p3.x, p3.y);
      ctx.lineTo(p4.x, p4.y);
      ctx.closePath();
      ctx.fillStyle = fill;
      ctx.fill();
      if (stroke) {
        ctx.strokeStyle = stroke;
        ctx.lineWidth = 0.7;
        ctx.stroke();
      }
    };

    // 2.5D extruded map building footprint
    const drawBuilding = (wx, wy, bw, bd, bh, isLitBlock) => {
      const basePts = [
        project(wx, wy),
        project(wx + bw, wy),
        project(wx + bw, wy + bd),
        project(wx, wy + bd),
      ];
      const lift = (p) => ({ x: p.x, y: p.y - bh * p.scale });
      const topPts = basePts.map(lift);

      ctx.beginPath();
      ctx.moveTo(basePts[0].x, basePts[0].y);
      ctx.lineTo(basePts[1].x, basePts[1].y);
      ctx.lineTo(topPts[1].x, topPts[1].y);
      ctx.lineTo(topPts[0].x, topPts[0].y);
      ctx.closePath();
      ctx.fillStyle = isLight ? "#cbd5e1" : "#0f1720";
      ctx.fill();

      const sideIdx = wx < 0 ? [1, 2] : [3, 0];
      ctx.beginPath();
      ctx.moveTo(basePts[sideIdx[0]].x, basePts[sideIdx[0]].y);
      ctx.lineTo(basePts[sideIdx[1]].x, basePts[sideIdx[1]].y);
      ctx.lineTo(topPts[sideIdx[1]].x, topPts[sideIdx[1]].y);
      ctx.lineTo(topPts[sideIdx[0]].x, topPts[sideIdx[0]].y);
      ctx.closePath();
      ctx.fillStyle = isLight ? "#dde5ea" : "#121c27";
      ctx.fill();

      ctx.beginPath();
      ctx.moveTo(topPts[0].x, topPts[0].y);
      ctx.lineTo(topPts[1].x, topPts[1].y);
      ctx.lineTo(topPts[2].x, topPts[2].y);
      ctx.lineTo(topPts[3].x, topPts[3].y);
      ctx.closePath();
      ctx.fillStyle = isLight
        ? (isLitBlock ? "#ffffff" : "#eef2f6")
        : (isLitBlock ? "#192634" : "#141e29");
      ctx.fill();
      ctx.strokeStyle = isLight
        ? (isLitBlock ? "rgba(15, 23, 42, 0.14)" : "rgba(15, 23, 42, 0.08)")
        : (isLitBlock ? "rgba(148, 163, 184, 0.14)" : "rgba(100, 116, 139, 0.09)");
      ctx.lineWidth = 0.6;
      ctx.stroke();
    };

    const drawRadarBeacon = (pt, rgb, symbol, timeSec, phase, emphasized) => {
      const pulse = (timeSec * 0.55 + phase) % 1;
      const rx = (emphasized ? 11 : 9) + pulse * 17;
      const ry = rx * 0.72;
      ctx.save();
      ctx.beginPath();
      ctx.ellipse(pt.x, pt.y, rx, ry, 0, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(${rgb}, ${(1 - pulse) * (emphasized ? 0.24 : 0.14)})`;
      ctx.fill();
      ctx.strokeStyle = `rgba(${rgb}, ${(1 - pulse) * 0.8})`;
      ctx.lineWidth = 1.25;
      ctx.stroke();

      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.ellipse(pt.x, pt.y, 12.5, 9, 0, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(${rgb}, 0.55)`;
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.beginPath();
      ctx.arc(pt.x, pt.y, emphasized ? 9.5 : 8.2, 0, Math.PI * 2);
      ctx.fillStyle = `rgb(${rgb})`;
      ctx.shadowColor = isLight ? "rgba(15,23,42,0.28)" : "rgba(0,0,0,0.55)";
      ctx.shadowBlur = 7;
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 1.2;
      ctx.stroke();

      ctx.fillStyle = "#ffffff";
      ctx.font = `800 ${emphasized ? 9.5 : 8.5}px system-ui, sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(symbol, pt.x, pt.y + 0.5);
      ctx.restore();
    };

    const renderFrame = (timeSec) => {
      const flow = (timeSec * 0.24) % 0.3;
      ctx.clearRect(0, 0, width, height);

      // Base terrain (bright clean daylight vs night indigo)
      const bgGrad = ctx.createLinearGradient(0, 0, 0, height);
      if (isLight) {
        bgGrad.addColorStop(0, "#e4ebe7");
        bgGrad.addColorStop(0.28, "#edf2ef");
        bgGrad.addColorStop(1, "#e8eeeb");
      } else {
        bgGrad.addColorStop(0, "#080e14");
        bgGrad.addColorStop(0.28, "#0c141c");
        bgGrad.addColorStop(1, "#0b131a");
      }
      ctx.fillStyle = bgGrad;
      ctx.fillRect(0, 0, width, height);

      // Park & water zones
      const parkShift = flow * 0.5;
      drawQuad(-0.95, 0.28 - parkShift, -0.32, 0.28 - parkShift, -0.28, 0.62 - parkShift, -0.95, 0.62 - parkShift, isLight ? "#ccebd4" : "#0f2219");
      drawQuad(0.32, 0.04, 0.98, 0.04, 0.98, 0.34, 0.36, 0.34, isLight ? "#d1eed9" : "#0f2119");
      drawQuad(-0.95, 0.68 - parkShift * 0.5, -0.44, 0.68 - parkShift * 0.5, -0.4, 1.05 - parkShift * 0.5, -0.95, 1.05 - parkShift * 0.5, isLight ? "#bae6fd" : "#0c1d30", isLight ? "rgba(14, 165, 233, 0.25)" : "rgba(56, 189, 248, 0.16)");

      // Scrolling city parcel blocks & cross streets
      const step = 0.3;
      for (let i = -1; i <= 5; i++) {
        const wy = i * step - flow;
        if (wy < -0.25 || wy > 1.25) continue;
        const cx = spineX(Math.max(0, wy));

        if (wy > -0.15 && wy < 1.05) {
          const blkColor = isLight ? "#e1e7e4" : "#101922";
          drawQuad(cx - 0.85, wy + 0.03, cx - 0.14, wy + 0.03, cx - 0.14, wy + 0.24, cx - 0.85, wy + 0.24, blkColor);
          drawQuad(cx + 0.14, wy + 0.03, cx + 0.88, wy + 0.03, cx + 0.88, wy + 0.24, cx + 0.14, wy + 0.24, blkColor);
        }

        const lOut = project(cx - 1.15, wy);
        const rOut = project(cx + 1.15, wy + 0.025);
        ctx.beginPath();
        ctx.moveTo(lOut.x, lOut.y);
        ctx.lineTo(rOut.x, rOut.y);
        ctx.strokeStyle = isLight ? "#cbd5e1" : "#070b10";
        ctx.lineWidth = Math.max(4, 11 * lOut.scale);
        ctx.stroke();

        ctx.beginPath();
        ctx.moveTo(lOut.x, lOut.y);
        ctx.lineTo(rOut.x, rOut.y);
        ctx.strokeStyle = isLight ? "#ffffff" : "#1c2834";
        ctx.lineWidth = Math.max(2.5, 8 * lOut.scale);
        ctx.stroke();
      }

      // Parallel side streets
      for (const offset of [-0.46, 0.54]) {
        ctx.beginPath();
        for (let s = 0; s <= 24; s++) {
          const wy = (s / 24) * 1.15;
          const p = project(spineX(wy) + offset, wy);
          if (s === 0) ctx.moveTo(p.x, p.y);
          else ctx.lineTo(p.x, p.y);
        }
        ctx.strokeStyle = isLight ? "#ffffff" : "#1a2531";
        ctx.lineWidth = 4.5;
        ctx.stroke();
      }

      // 2.5D Buildings
      for (let i = 4; i >= 0; i--) {
        const wy = i * step - flow;
        if (wy < -0.05 || wy > 1.05) continue;
        const cx = spineX(Math.max(0, wy));
        drawBuilding(cx - 0.42, wy + 0.055, 0.21, 0.14, 17, preferRoad);
        drawBuilding(cx - 0.72, wy + 0.06, 0.22, 0.13, 12, false);
        drawBuilding(cx + 0.19, wy + 0.055, 0.23, 0.14, 19, preferRoad);
        drawBuilding(cx + 0.49, wy + 0.065, 0.24, 0.13, 14, true);
      }

      // Main Avenue casing + asphalt + lane stripes
      const spinePts = [];
      for (let s = 0; s <= 36; s++) {
        const wy = (s / 36) * 1.16;
        spinePts.push({ wy, ...project(spineX(wy), wy) });
      }
      const drawSpineStroke = (baseW, color, dash) => {
        ctx.save();
        if (dash) {
          ctx.setLineDash(dash);
          ctx.lineDashOffset = (timeSec * 38) % 24;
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
      drawSpineStroke(40, isLight ? "#cbd5e1" : "#080e14");
      drawSpineStroke(33, isLight ? "#ffffff" : "#233240");
      drawSpineStroke(1.4, isLight ? "rgba(148, 163, 184, 0.45)" : "rgba(226, 232, 240, 0.22)", [8, 12]);

      // Lit storefront indicators
      for (let s = 2; s < spinePts.length - 4; s += 3) {
        const wy = spinePts[s].wy;
        const shiftedWy = (wy - flow * 0.9 + 1.2) % 1.05;
        if (shiftedWy < 0.04 || shiftedWy > 0.96) continue;
        const cx = spineX(shiftedWy);
        const side = s % 2 === 0 ? -0.145 : 0.145;
        const pt = project(cx + side, shiftedWy);
        if (!preferRoad && shiftedWy > 0.3 && shiftedWy < 0.72) continue;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, Math.max(1.2, 2.4 * pt.scale), 0, Math.PI * 2);
        ctx.fillStyle = isLight
          ? (preferRoad ? "rgba(22, 163, 74, 0.85)" : "rgba(217, 119, 6, 0.78)")
          : (preferRoad ? "rgba(197, 243, 106, 0.72)" : "rgba(245, 158, 11, 0.55)");
        ctx.fill();
      }

      // Active Route Ribbon
      const routePts = spinePts.filter((p) => p.wy >= 0.14 && p.wy <= 1.08);
      const getSegmentStyle = (wy) => {
        if (variant === "activity") {
          if (wy > 0.68) return isLight
            ? { halo: "rgba(225, 29, 72, 0.18)", casing: "#ffffff", core: "#e11d48" }
            : { halo: "rgba(239, 68, 68, 0.28)", casing: "#360b0d", core: "#ef4444" };
          if (wy > 0.42) return isLight
            ? { halo: "rgba(217, 119, 6, 0.18)", casing: "#ffffff", core: "#d97706" }
            : { halo: "rgba(245, 158, 11, 0.28)", casing: "#2f1b05", core: "#f59e0b" };
          return isLight
            ? { halo: "rgba(22, 163, 74, 0.2)", casing: "#ffffff", core: "#16a34a" }
            : { halo: "rgba(74, 222, 128, 0.25)", casing: "#062e19", core: "#34d399" };
        }
        if (variant === "community") {
          if (wy > 0.56) return isLight
            ? { halo: "rgba(217, 119, 6, 0.18)", casing: "#ffffff", core: "#d97706" }
            : { halo: "rgba(245, 158, 11, 0.28)", casing: "#2f1b05", core: "#f59e0b" };
          return isLight
            ? { halo: "rgba(22, 163, 74, 0.2)", casing: "#ffffff", core: "#16a34a" }
            : { halo: "rgba(74, 222, 128, 0.25)", casing: "#062e19", core: "#34d399" };
        }
        if (preferRoad) {
          return isLight
            ? { halo: "rgba(22, 163, 74, 0.2)", casing: "#ffffff", core: "#16a34a" }
            : { halo: "rgba(74, 222, 128, 0.24)", casing: "#062e19", core: "#34d399" };
        }
        return isLight
          ? { halo: "rgba(217, 119, 6, 0.18)", casing: "#ffffff", core: "#d97706" }
          : { halo: "rgba(245, 158, 11, 0.24)", casing: "#2f1b05", core: "#f59e0b" };
      };

      for (const [baseW, key] of [[22, "halo"], [13, "casing"], [8.5, "core"]]) {
        ctx.save();
        ctx.lineCap = "round";
        ctx.lineJoin = "round";
        for (let s = 0; s < routePts.length - 1; s++) {
          const a = routePts[s];
          const b = routePts[s + 1];
          const style = getSegmentStyle((a.wy + b.wy) * 0.5);
          ctx.beginPath();
          ctx.moveTo(a.x, a.y);
          ctx.lineTo(b.x, b.y);
          ctx.strokeStyle = style[key];
          ctx.lineWidth = Math.max(2.5, baseW * a.scale);
          ctx.stroke();
        }
        ctx.restore();
      }

      // Animated white directional chevrons gliding upward along the route
      const chevronOffset = (timeSec * 0.45) % 0.15;
      for (let wy = 0.22 + chevronOffset; wy < 0.94; wy += 0.15) {
        const p = project(spineX(wy), wy);
        const pNext = project(spineX(wy + 0.03), wy + 0.03);
        const ang = Math.atan2(pNext.y - p.y, pNext.x - p.x);
        const sz = Math.max(2.2, 4.4 * p.scale);
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(ang);
        ctx.beginPath();
        ctx.moveTo(-sz * 0.55, -sz * 0.75);
        ctx.lineTo(sz * 0.65, 0);
        ctx.lineTo(-sz * 0.55, sz * 0.75);
        ctx.strokeStyle = "rgba(255, 255, 255, 0.92)";
        ctx.lineWidth = Math.max(1.1, 1.7 * p.scale);
        ctx.lineCap = "round";
        ctx.lineJoin = "round";
        ctx.stroke();
        ctx.restore();
      }

      // Upcoming right-turn arrow painted on junction
      const turnPt = project(spineX(0.62), 0.62);
      ctx.save();
      ctx.translate(turnPt.x, turnPt.y);
      ctx.beginPath();
      ctx.moveTo(-2, 6);
      ctx.lineTo(-2, -3);
      ctx.quadraticCurveTo(-2, -7, 3, -7);
      ctx.lineTo(8, -7);
      ctx.strokeStyle = isLight ? "rgba(15, 23, 42, 0.45)" : "rgba(255, 255, 255, 0.72)";
      ctx.lineWidth = 1.7;
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(6, -10);
      ctx.lineTo(10, -7);
      ctx.lineTo(6, -4);
      ctx.fillStyle = isLight ? "rgba(15, 23, 42, 0.55)" : "rgba(255, 255, 255, 0.82)";
      ctx.fill();
      ctx.restore();

      // Mode-specific 3D on-map telemetry beacons
      if (variant === "activity") {
        const acousticPt = project(spineX(0.75) + 0.04, 0.75);
        const wetPt = project(spineX(0.49) - 0.17, 0.49);
        const visPt = project(spineX(0.32) + 0.24, 0.32);

        drawRadarBeacon(acousticPt, "225, 29, 72", ")))", timeSec, 0.0, activeSensor === "acoustic");
        drawRadarBeacon(wetPt, "217, 119, 6", "!", timeSec, 0.34, activeSensor === "wet");
        drawRadarBeacon(visPt, "2, 132, 199", "◉", timeSec, 0.68, activeSensor === "visibility");
      } else if (variant === "community") {
        const blockPt = project(spineX(0.7) + 0.02, 0.7);
        const lightPt = project(spineX(0.48) - 0.14, 0.48);
        drawRadarBeacon(blockPt, "217, 119, 6", "!", timeSec, 0.0, true);
        drawRadarBeacon(lightPt, "245, 158, 11", "⚡", timeSec, 0.45, false);
      } else {
        const metroPt = project(spineX(0.46) - 0.24, 0.46);
        ctx.save();
        ctx.beginPath();
        ctx.arc(metroPt.x, metroPt.y, 7, 0, Math.PI * 2);
        ctx.fillStyle = "#1d4ed8";
        ctx.fill();
        ctx.strokeStyle = "#ffffff";
        ctx.lineWidth = 1.2;
        ctx.stroke();
        ctx.fillStyle = "#ffffff";
        ctx.font = "700 8px system-ui, sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText("M", metroPt.x, metroPt.y + 0.5);
        ctx.restore();

        const pillOpts = isLight
          ? { bg: "rgba(255, 255, 255, 0.94)", border: "rgba(15, 23, 42, 0.16)", color: "#0f172a" }
          : {};
        const mainLbl = project(spineX(0.68) + 0.16, 0.68);
        drawMapPill(ctx, "12th Main", mainLbl.x + 14, mainLbl.y - 6, { ...pillOpts, fontSize: 7.8 });
        const cmhLbl = project(spineX(0.28) - 0.31, 0.28);
        drawMapPill(ctx, "CMH Rd", cmhLbl.x, cmhLbl.y, { ...pillOpts, fontSize: 7.5 });
      }

      // Navigation Puck with Forward Cone
      const puckWy = 0.17;
      const puck = project(spineX(puckWy), puckWy);
      const puckAhead = project(spineX(puckWy + 0.06), puckWy + 0.06);
      const heading = Math.atan2(puckAhead.y - puck.y, puckAhead.x - puck.x);

      ctx.save();
      ctx.translate(puck.x, puck.y);
      ctx.rotate(heading);

      const coneGrad = ctx.createRadialGradient(0, 0, 4, 0, 0, 58);
      if (isLight) {
        coneGrad.addColorStop(0, preferRoad ? "rgba(22, 163, 74, 0.34)" : "rgba(217, 119, 6, 0.32)");
        coneGrad.addColorStop(1, "rgba(22, 163, 74, 0)");
      } else {
        coneGrad.addColorStop(0, preferRoad ? "rgba(197, 243, 106, 0.44)" : "rgba(251, 191, 36, 0.42)");
        coneGrad.addColorStop(1, "rgba(197, 243, 106, 0)");
      }
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.arc(0, 0, 58, -0.44, 0.44);
      ctx.closePath();
      ctx.fillStyle = coneGrad;
      ctx.fill();

      const pulse = 0.5 + 0.5 * Math.sin(timeSec * 3.1);
      ctx.beginPath();
      ctx.arc(0, 0, 14 + pulse * 5, 0, Math.PI * 2);
      ctx.fillStyle = isLight
        ? (preferRoad ? "rgba(22, 163, 74, 0.16)" : "rgba(217, 119, 6, 0.16)")
        : (preferRoad ? "rgba(197, 243, 106, 0.18)" : "rgba(245, 158, 11, 0.18)");
      ctx.fill();

      ctx.beginPath();
      ctx.arc(0, 0, 11, 0, Math.PI * 2);
      ctx.fillStyle = "#ffffff";
      ctx.shadowColor = isLight ? "rgba(15,23,42,0.28)" : "rgba(0,0,0,0.65)";
      ctx.shadowBlur = 8;
      ctx.fill();
      ctx.shadowBlur = 0;

      ctx.beginPath();
      ctx.arc(0, 0, 8.6, 0, Math.PI * 2);
      ctx.fillStyle = isLight ? "#16a34a" : "#0e1d15";
      ctx.fill();

      ctx.beginPath();
      ctx.moveTo(5.6, 0);
      ctx.lineTo(-4.2, -4.4);
      ctx.lineTo(-2.1, 0);
      ctx.lineTo(-4.2, 4.4);
      ctx.closePath();
      ctx.fillStyle = isLight ? "#ffffff" : (preferRoad ? "#c5f36a" : "#fbbf24");
      ctx.fill();
      ctx.restore();

      // Circular Score 88 Node only on Live Nav view
      const scoreVal = variant === "nav" ? (preferRoad ? 88 : 64) : 86;
      if (variant === "nav") {
        const scoreX = width * 0.82;
        const scoreY = height * 0.49;
        const arcCol = isLight
          ? (preferRoad ? "#16a34a" : "#d97706")
          : (preferRoad ? "#c5f36a" : "#f59e0b");
        ctx.save();
        ctx.beginPath();
        ctx.arc(scoreX, scoreY, 17, 0, Math.PI * 2);
        ctx.fillStyle = isLight ? "rgba(255, 255, 255, 0.94)" : "rgba(10, 16, 15, 0.92)";
        ctx.fill();
        ctx.strokeStyle = isLight ? "rgba(15, 23, 42, 0.12)" : "rgba(255, 255, 255, 0.14)";
        ctx.lineWidth = 2.6;
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(scoreX, scoreY, 17, -Math.PI * 0.5, -Math.PI * 0.5 + (scoreVal / 100) * Math.PI * 2);
        ctx.strokeStyle = arcCol;
        ctx.lineWidth = 2.8;
        ctx.lineCap = "round";
        ctx.stroke();

        ctx.fillStyle = isLight ? "#0f172a" : "#f4f6f1";
        ctx.font = "700 10.5px Geist Mono, monospace";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(String(scoreVal), scoreX, scoreY + 0.5);

        ctx.fillStyle = isLight ? "rgba(15, 23, 42, 0.78)" : "rgba(203, 213, 225, 0.72)";
        ctx.font = "600 7.2px system-ui, sans-serif";
        ctx.fillText("Passing-Time Score", scoreX - 4, scoreY - 24);
        ctx.restore();
      }

      // Bottom watermarks
      if (variant !== "coride") {
        ctx.save();
        ctx.fillStyle = isLight ? "rgba(15, 23, 42, 0.72)" : "rgba(203, 213, 225, 0.65)";
        ctx.font = "600 9px system-ui, sans-serif";
        ctx.fillText("Live Corridor", 12, height - 10);

        ctx.textAlign = "right";
        ctx.fillStyle = isLight ? "rgba(51, 65, 85, 0.78)" : "rgba(186, 198, 206, 0.6)";
        ctx.font = "500 7.2px system-ui, sans-serif";
        ctx.fillText("Passing-Time Score", width - 12, height - 21);
        ctx.fillStyle = isLight ? "#0f172a" : "#f4f6f1";
        ctx.font = "700 11.5px Geist Mono, monospace";
        ctx.fillText(String(scoreVal), width - 12, height - 9);
        ctx.restore();
      }

      // Top atmospheric depth fog
      const topFog = ctx.createLinearGradient(0, 0, 0, height * 0.22);
      topFog.addColorStop(0, isLight ? "rgba(228, 235, 231, 0.88)" : "rgba(10, 16, 22, 0.86)");
      topFog.addColorStop(1, isLight ? "rgba(228, 235, 231, 0)" : "rgba(10, 16, 22, 0)");
      ctx.fillStyle = topFog;
      ctx.fillRect(0, 0, width, height * 0.22);
    };

    window.addEventListener("resize", resize);
    if (reduced) {
      renderFrame(1.4);
      return () => window.removeEventListener("resize", resize);
    }

    let raf = 0;
    const start = performance.now();
    const loop = (now) => {
      renderFrame((now - start) / 1000);
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", resize);
    };
  }, [preferRoad, variant, activeSensor, theme]);

  return <canvas ref={canvasRef} className="lf-nav-canvas" aria-hidden="true" />;
}

function PhoneScreenContent({ id, theme = "light" }) {
  const isLight = theme === "light";
  const [preferRoad, setPreferRoad] = useState(true);
  const [navDist, setNavDist] = useState(140);
  const [sosTested, setSosTested] = useState(false);
  const [vaultSynced, setVaultSynced] = useState(false);
  const [activeHazard, setActiveHazard] = useState("acoustic");
  const [verifiedPlus, setVerifiedPlus] = useState(false);
  const [plateIdx, setPlateIdx] = useState(0);

  // Subtle live turn-by-turn countdown when map navigation screens are active
  useEffect(() => {
    if (id !== "nav" && id !== "activity" && id !== "community") return undefined;
    setNavDist(140);
    const timer = window.setInterval(() => {
      setNavDist((prev) => (prev <= 60 ? 140 : prev - 10));
    }, 1100);
    return () => window.clearInterval(timer);
  }, [id]);

  if (id === "nav") {
    return (
      <div className="lf-ui lf-ui--nav">
        <div className="lf-turn-banner">
          <div className="lf-turn-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round">
              <path d="M9 18V9a4 4 0 0 1 4-4h6" />
              <polyline points="15 2 19 5 15 8" />
            </svg>
          </div>
          <div>
            <strong>Next turn</strong>
            <small>200m · 12th Main</small>
          </div>
        </div>

        <div className="lf-map-canvas">
          <NavMapCanvas preferRoad={preferRoad} theme={theme} />

          <button
            type="button"
            className={`lf-map-interactive-pill lf-map-interactive-pill--center${preferRoad ? " is-on" : ""}`}
            onClick={() => setPreferRoad((v) => !v)}
          >
            <span className="wl-pulse-dot" />
            <span>{preferRoad ? "Safe corridor" : "Shortcut · 64"}</span>
          </button>
        </div>

        <div className="lf-bottom-bar">
          <div>
            <strong>{navDist}m ahead</strong>
            <small>{preferRoad ? "ETA 12 min · 28 km/h" : "ETA 11 min · 420m dark gap"}</small>
            <small className="lf-bottom-meta">1.2 km · 4 mins</small>
          </div>
          <div className="lf-score-pill-end">
            <span className="lf-badge-lime">{preferRoad ? "88/100" : "64/100"}</span>
          </div>
        </div>
      </div>
    );
  }

  if (id === "wavy") {
    return (
      <div className="lf-ui lf-ui--wavy">
        <div className="lf-shield-head">
          <span className="lf-shield-title">
            <svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true">
              <path d="M10 2 L17 4.8 V9.6 C17 14 14 17 10 18.5 C6 17 3 14 3 9.6 V4.8 Z" fill={isLight ? "rgba(22,163,74,0.16)" : "rgba(197,243,106,0.22)"} stroke={isLight ? "#16a34a" : "#c5f36a"} strokeWidth="1.6" />
            </svg>
            <span>SafeTrack <strong>Guardian Shield</strong></span>
          </span>
          <span className="lf-bell-btn" aria-hidden="true">
            <svg viewBox="0 0 20 20" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.6">
              <path d="M10 3a4.5 4.5 0 0 0-4.5 4.5v3L4 13h12l-1.5-2.5v-3A4.5 4.5 0 0 0 10 3z" />
              <path d="M8.5 15.5a1.5 1.5 0 0 0 3 0" />
            </svg>
          </span>
        </div>

        <div className="lf-sos-stage">
          <button
            type="button"
            className={`lf-sos-core${sosTested ? " is-fired" : ""}`}
            onClick={() => setSosTested((v) => !v)}
            aria-pressed={sosTested}
            aria-label={sosTested ? "Guardian SOS Sent" : "Guardian SOS Shield"}
          >
            <span className="lf-sos-sweep" aria-hidden="true" />
            <span className="lf-sos-halo" aria-hidden="true" />
            <span className="lf-sos-halo lf-sos-halo--mid" aria-hidden="true" />
            <span className="lf-sos-halo lf-sos-halo--outer" aria-hidden="true" />
            <strong>{sosTested ? "SENT" : "SOS"}</strong>
          </button>
        </div>

        <div className={`lf-sos-strip${sosTested ? " is-fired" : ""}`}>
          <div className="lf-sos-strip-top">
            <span className="lf-sos-dot" />
            <span>{sosTested ? "Guardian Alert · Dispatched + Cam" : "Guardian Alert · Active"}</span>
            <span className="lf-sos-ping-pill">{sosTested ? "LIVE CAM" : "ARMED"}</span>
          </div>
          <small>{sosTested ? "Encrypted telemetry & plate log shared" : "SafeTrack Corridor · Monitored"}</small>
        </div>

        <div className="lf-wavy-wave-card">
          <div className="lf-wavy-wave-top">
            <span className="lf-wavy-title-row">
              <WavyDropMascot size={24} state={!sosTested ? "speaking" : "listening"} withHalo />
              <strong>Hey Wavy</strong>
              <span className="lf-wavy-eq" aria-hidden="true">
                <i /><i /><i />
              </span>
            </span>
            <span className="lf-wavy-mic" aria-hidden="true">
              <svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke={isLight ? "#16a34a" : "#c5f36a"} strokeWidth="1.5">
                <rect x="6" y="2" width="4" height="7" rx="2" />
                <path d="M3.5 7.5a4.5 4.5 0 0 0 9 0M8 12v2" />
              </svg>
            </span>
          </div>
          <div className="lf-wavy-prompt">"Find an open pharmacy along lit streets"</div>
          <div className="lf-wavy-ribbon">
            <WavyVoiceCanvas active={!sosTested} theme={theme} />
          </div>
          <div className="lf-wavy-caption">24h Pharmacy · 190m on lit main street</div>
        </div>
      </div>
    );
  }

  if (id === "vault") {
    const trailPath = "M 14 42 C 42 18, 70 44, 102 24 C 134 6, 162 34, 198 14";
    return (
      <div className="lf-ui lf-ui--vault">
        <div className="lf-vault-topbar">
          <span aria-hidden="true">&lsaquo;</span>
          <strong>Offline Vault</strong>
          <span />
        </div>

        <div className="lf-vault-orb">
          <span className="lf-vault-orbit" aria-hidden="true" />
          <span className="lf-vault-ring" aria-hidden="true" />
          <span className="lf-vault-scan" aria-hidden="true" />
          <svg viewBox="0 0 64 64" width="54" height="54" aria-hidden="true">
            <defs>
              <linearGradient id="lf-lock-grad" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%" stopColor="#c5f36a" />
                <stop offset="100%" stopColor="#2dd4bf" />
              </linearGradient>
            </defs>
            <path d="M32 7 L52 15 V30 C52 44 43 53 32 57 C21 53 12 44 12 30 V15 Z" fill="rgba(45, 212, 191, 0.16)" stroke="url(#lf-lock-grad)" strokeWidth="2.2" />
            <rect x="21" y="29" width="22" height="17" rx="4" fill="url(#lf-lock-grad)" />
            <path d="M25.5 29 V23.5 a6.5 6.5 0 0 1 13 0 V29" fill="none" stroke="url(#lf-lock-grad)" strokeWidth="2.8" strokeLinecap="round" />
            <circle cx="32" cy="37.5" r="2.2" fill="#091512" />
          </svg>
        </div>

        <div className="lf-vault-card-row">
          <div className="lf-vault-badge-card">
            <span className="lf-vault-mini-shield" aria-hidden="true">
              <svg viewBox="0 0 20 20" width="16" height="16">
                <path d="M10 2L17 5v5c0 4-3 7-7 8.5C6 17 3 14 3 10V5l7-3z" fill="rgba(45,212,191,0.2)" stroke="#2dd4bf" strokeWidth="1.5" />
              </svg>
            </span>
            <div>
              <strong>AES-256</strong>
              <small>Encrypted Journey Record</small>
            </div>
          </div>

          <div className="lf-vault-trail">
            <div className="lf-vault-trail-head">
              <span>Offline GPS Trail</span>
              <strong>13.4 km</strong>
            </div>
            <svg viewBox="0 0 210 56" width="100%" height="52" aria-hidden="true">
              <path d="M0 14 H210 M0 38 H210 M46 0 V56 M120 0 V56 M176 0 V56" stroke="rgba(255,255,255,0.055)" strokeWidth="1.5" />
              <path d={trailPath} fill="none" stroke="rgba(45, 212, 191, 0.24)" strokeWidth="6" strokeLinecap="round" />
              <path d={trailPath} fill="none" stroke="#2dd4bf" strokeWidth="2.6" strokeLinecap="round" className="lf-vault-path-draw" />
              <circle cx="14" cy="42" r="3" fill="#c5f36a" />
              <circle cx="198" cy="14" r="3.5" fill="#c5f36a" />
              <circle r="4.2" fill="#ffffff" stroke="#2dd4bf" strokeWidth="1.8">
                <animateMotion dur="3.8s" repeatCount="indefinite" path={trailPath} />
              </circle>
            </svg>
          </div>

          <div className="lf-vault-row">
            <span className="lf-v-clock" aria-hidden="true">◷</span>
            <div>
              <strong>Timestamped Incident Timeline</strong>
              <small>14:21 UTC · ±9m Hardware Keystore fix</small>
            </div>
          </div>
        </div>

        <button
          type="button"
          className={`lf-vault-sync-btn${vaultSynced ? " is-synced" : ""}`}
          onClick={() => setVaultSynced((v) => !v)}
        >
          <span className="wl-pulse-dot" />
          <span>{vaultSynced ? "12 Breadcrumbs Synced ✓" : "Queued · Syncs on reconnect"}</span>
        </button>
      </div>
    );
  }

  if (id === "activity") {
    return (
      <div className="lf-ui lf-ui--activity">
        <div className="lf-turn-banner lf-turn-banner--act">
          <div className="lf-turn-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round">
              <path d="M9 18V9a4 4 0 0 1 4-4h6" />
              <polyline points="15 2 19 5 15 8" />
            </svg>
          </div>
          <div className="lf-act-banner-copy">
            <small>Time of Day: 11:00 PM</small>
            <strong>Street Activity Score: <b>84</b><span className="lf-score-denom">/100</span></strong>
            <div className="lf-act-meter" aria-hidden="true">
              <i style={{ width: "84%" }} />
              <b className="lf-act-thumb" style={{ left: "84%" }} />
            </div>
          </div>
        </div>

        <div className="lf-map-canvas">
          <NavMapCanvas preferRoad={true} variant="activity" activeSensor={activeHazard} theme={theme} />

          <button
            type="button"
            className={`lf-map-sensor-pill lf-map-sensor-pill--red${activeHazard === "acoustic" ? " is-on" : ""}`}
            style={{ right: "8px", top: "14%" }}
            onClick={() => setActiveHazard("acoustic")}
          >
            <span className="lf-sensor-dot lf-sensor-dot--red" />
            <span>Acoustic Activity: High</span>
          </button>

          <button
            type="button"
            className={`lf-map-sensor-pill lf-map-sensor-pill--amber${activeHazard === "wet" ? " is-on" : ""}`}
            style={{ left: "8px", top: "39%" }}
            onClick={() => setActiveHazard("wet")}
          >
            <span>! Wet Surface / Darkened</span>
          </button>

          <button
            type="button"
            className="lf-map-interactive-pill"
            style={{ left: "10px", bottom: "40px" }}
            onClick={() => setActiveHazard("safe")}
          >
            <span className="wl-pulse-dot" />
            <span>Safe corridor</span>
          </button>

          <button
            type="button"
            className={`lf-map-sensor-pill lf-map-sensor-pill--blue${activeHazard === "visibility" ? " is-on" : ""}`}
            style={{ right: "8px", bottom: "40px" }}
            onClick={() => setActiveHazard("visibility")}
          >
            <span>Poor Visibility Area</span>
          </button>
        </div>

        <div className="lf-bottom-bar">
          <div>
            <strong>{navDist}m ahead</strong>
            <small>
              {activeHazard === "acoustic"
                ? "Acoustic spike · High traffic + crowd"
                : activeHazard === "visibility"
                  ? "Low streetlamp lux · Fog dip detected"
                  : activeHazard === "safe"
                    ? "Verified Safe Corridor · Open shops"
                    : "Wet Surface / Darkened · Open-Meteo"}
            </small>
          </div>
          <div className="lf-score-pill-end">
            <span className="lf-badge-lime">86/100</span>
          </div>
        </div>
      </div>
    );
  }

  if (id === "community") {
    return (
      <div className="lf-ui lf-ui--community">
        <div className="lf-turn-banner">
          <div className="lf-turn-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round">
              <path d="M9 18V9a4 4 0 0 1 4-4h6" />
              <polyline points="15 2 19 5 15 8" />
            </svg>
          </div>
          <div>
            <strong>Next turn</strong>
            <small>200m · 12th Main</small>
          </div>
        </div>

        <div className="lf-map-canvas">
          <NavMapCanvas preferRoad={true} variant="community" theme={theme} />

          <div className="lf-float-advisory lf-float-advisory--top">
            <div className="lf-adv-head">
              <span className="lf-adv-badge">
                <i className="lf-adv-dot" />
                Advisory
              </span>
              <button
                type="button"
                className={`lf-verify-btn${verifiedPlus ? " is-on" : ""}`}
                onClick={() => setVerifiedPlus((v) => !v)}
              >
                {verifiedPlus ? "+15 Verified ✓" : "+14 Verify"}
              </button>
            </div>
            <strong>Road Block ahead · Verified</strong>
            <small>High Foot Traffic · Live</small>
          </div>

          <button
            type="button"
            className="lf-map-interactive-pill"
            style={{ left: "10px", bottom: "110px" }}
            onClick={() => setPreferRoad((v) => !v)}
          >
            <span className="wl-pulse-dot" />
            <span>Safe corridor</span>
          </button>

          <div className="lf-float-advisory lf-float-advisory--low">
            <div className="lf-adv-head">
              <span className="lf-adv-warn">!</span>
              <strong>Streetlight Outage reported</strong>
            </div>
            <small>Unlit Alleyway · 5 min ago · ~120m radius</small>
          </div>
        </div>

        <div className="lf-bottom-bar">
          <div>
            <strong>{navDist}m ahead</strong>
            <small>ETA 12 min · 28 km/h</small>
            <small className="lf-bottom-meta">1.2 km · 4 mins</small>
          </div>
          <div className="lf-score-pill-end">
            <span className="lf-badge-lime">86/100</span>
          </div>
        </div>
      </div>
    );
  }

  const plates = ["KA 03 MJ 4821", "KA 01 AB 5647"];
  return (
    <div className="lf-ui lf-ui--coride">
      <div className="lf-vault-topbar">
        <span aria-hidden="true">&lsaquo;</span>
        <strong>Journey Protection</strong>
        <span className="lf-badge-lime">Live</span>
      </div>

      <div className="lf-map-canvas">
        <NavMapCanvas preferRoad={true} variant="coride" theme={theme} />

        <div className="lf-ocr-overlay">
          <div className="lf-ocr-overlay-head">
            <span className="lf-ocr-verified">
              <i className="wl-pulse-dot" />
              OCR: {plates[plateIdx]} · Verified ✓
            </span>
            <button
              type="button"
              className="lf-ocr-switch"
              onClick={() => setPlateIdx((p) => (p + 1) % plates.length)}
            >
              Next plate
            </button>
          </div>
          <div className="lf-plate-chip lf-plate-chip--compact">
            <strong>{plates[plateIdx]}</strong>
            <span className="lf-scan-beam" />
          </div>
          <div className="lf-ocr-track-pill">
            <span className="lf-sos-dot" />
            <span>Corridor Monitored · On Track</span>
          </div>
        </div>

        <div className="lf-coride-float-stack">
          <div className="lf-coride-mini-grid">
            <div className="lf-coride-mini">
              <small>Deviation Alert</small>
              <strong>20m off-route</strong>
              <span>Speed: 28 km/h</span>
            </div>
            <div className="lf-coride-mini">
              <small>On-Device Match</small>
              <strong>99% Verified</strong>
              <span>Token 44m</span>
            </div>
          </div>

          <div className="lf-coride-glass-card">
            <span className="lf-coride-link-ico" aria-hidden="true">⇄</span>
            <div>
              <strong>Connected Journey</strong>
              <small>Shared Ride Active · Guardian hidden</small>
            </div>
          </div>

          <div className="lf-coride-glass-card lf-coride-glass-card--green">
            <span className="lf-sos-dot" />
            <div>
              <strong>Guardian Status</strong>
              <small>Live &amp; Monitored</small>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export function DemoLanding({ user, theme = "light", onOpenDialog, onCommunityGoogleSignIn }) {
  const isLight = theme === "light";
  const [heroStage, setHeroStage] = useState({ modelIdx: 0, subIdx: 0 });
  const [heroManualNonce, setHeroManualNonce] = useState(0);
  const [heroFocusCorridor, setHeroFocusCorridor] = useState("active");
  const [heroOrbited, setHeroOrbited] = useState(false);
  const [heroOrbitResetTick, setHeroOrbitResetTick] = useState(0);
  const [phoneIdx, setPhoneIdx] = useState(0);
  const [prevPhoneIdx, setPrevPhoneIdx] = useState(0);
  const [phoneManualNonce, setPhoneManualNonce] = useState(0);
  const [scrollProgress, setScrollProgress] = useState(0);
  const [hoverTilt, setHoverTilt] = useState({ rx: 0, ry: 0, sx: 50, sy: 35, active: false });
  const [corridorId, setCorridorId] = useState("c1");
  const [depTime, setDepTime] = useState("21:45");
  const [activeSegIdx, setActiveSegIdx] = useState(0);
  const [formulaMode, setFormulaMode] = useState("walk");
  const [ciProgress, setCiProgress] = useState(0);
  const [ciMobileTab, setCiMobileTab] = useState(0);
  const [ciPaused, setCiPaused] = useState(false);
  const [isDesktop, setIsDesktop] = useState(() => (typeof window !== "undefined" ? window.innerWidth >= 1024 : true));
  const [tabletTilt, setTabletTilt] = useState({ rx: 0, ry: 0, sx: 50, sy: 35, active: false });
  const filmTrackRef = useRef(null);
  const filmInViewRef = useRef(false);
  const lastScrollRawIdxRef = useRef(0);
  const phoneColRef = useRef(null);
  const activeIdxRef = useRef(0);
  const insightsTrackRef = useRef(null);
  const tabletColRef = useRef(null);
  const footerSceneRef = useRef(null);
  const ciTickRef = useRef(0);

  const selectPhoneChapter = (nextIdx) => {
    setPhoneIdx((cur) => {
      if (cur !== nextIdx) {
        setPrevPhoneIdx(cur);
      }
      activeIdxRef.current = nextIdx;
      return nextIdx;
    });
  };

  const heroModelIdx = heroStage.modelIdx;
  const heroSubIdx = heroStage.subIdx;
  const activeHeroModel = HERO_MODELS[heroModelIdx] || HERO_MODELS[0];
  const heroStop = activeHeroModel.stops[heroSubIdx] || activeHeroModel.stops[0];

  const selectHeroModel = (nextModelIdx) => {
    setHeroStage({ modelIdx: nextModelIdx, subIdx: 0 });
    setHeroManualNonce((n) => n + 1);
    setHeroFocusCorridor("active");
  };

  const selectHeroSub = (nextSubIdx) => {
    setHeroStage((cur) => ({ modelIdx: cur.modelIdx, subIdx: nextSubIdx }));
    setHeroManualNonce((n) => n + 1);
  };

  const phoneScene = PHONE_SCENES[phoneIdx];
  const activeCorridor = APP_CORRIDORS.find((c) => c.id === corridorId) || APP_CORRIDORS[0];
  const windowData = activeCorridor.windows[depTime] || activeCorridor.windows["21:45"];
  const formulaRows = MODE_BREAKDOWN[formulaMode] || MODE_BREAKDOWN.walk;

  useEffect(() => {
    document.documentElement.dataset.ready = "1";
  }, []);

  // Auto-cycle sequentially through every sub-level of the active model before moving to the next model
  useEffect(() => {
    if (typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches) return undefined;
    const id = window.setInterval(() => {
      setHeroStage((cur) => {
        const stops = HERO_MODELS[cur.modelIdx]?.stops || [];
        if (cur.subIdx + 1 < stops.length) {
          return { modelIdx: cur.modelIdx, subIdx: cur.subIdx + 1 };
        }
        return { modelIdx: (cur.modelIdx + 1) % HERO_MODELS.length, subIdx: 0 };
      });
    }, 2300);
    return () => window.clearInterval(id);
  }, [heroManualNonce]);

  // 3D Scroll-Driven Scrubbing for #launch-film sticky showcase
  useEffect(() => {
    if (typeof window === "undefined") return undefined;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduced) return undefined;

    let raf = 0;
    let wasInView = false;
    const updateFromScroll = () => {
      raf = 0;
      const track = filmTrackRef.current;
      if (!track) return;
      const rect = track.getBoundingClientRect();
      const inView = rect.top < window.innerHeight * 0.6 && rect.bottom > window.innerHeight * 0.35;
      filmInViewRef.current = inView;

      if (window.innerWidth < 1024) return;
      const scrollable = Math.max(1, rect.height - window.innerHeight);
      const raw = Math.max(0, Math.min(1, -rect.top / scrollable));
      setScrollProgress(raw);
      if (rect.top <= 40 && rect.bottom >= window.innerHeight - 40) {
        const rawIdx = Math.min(PHONE_SCENES.length - 1, Math.floor(raw * PHONE_SCENES.length));
        if (!wasInView) {
          // Just entered the Features section: anchor scroll tracking to whatever feature is already shown
          lastScrollRawIdxRef.current = rawIdx;
          wasInView = true;
          return;
        }
        const delta = rawIdx - lastScrollRawIdxRef.current;
        if (delta !== 0) {
          lastScrollRawIdxRef.current = rawIdx;
          const nextIdx = Math.max(
            0,
            Math.min(PHONE_SCENES.length - 1, activeIdxRef.current + delta),
          );
          if (nextIdx !== activeIdxRef.current) {
            selectPhoneChapter(nextIdx);
          }
        }
      } else {
        wasInView = false;
      }
    };

    const onScroll = () => {
      if (!raf) raf = requestAnimationFrame(updateFromScroll);
    };
    updateFromScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll, { passive: true });
    return () => {
      if (raf) cancelAnimationFrame(raf);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
    };
  }, []);

  // Auto-cycle showcase chapters every 5 seconds ONLY while the Features section is in view
  useEffect(() => {
    if (typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches) return undefined;
    const id = window.setInterval(() => {
      if (!filmInViewRef.current) return;
      selectPhoneChapter((activeIdxRef.current + 1) % PHONE_SCENES.length);
    }, 5000);
    return () => window.clearInterval(id);
  }, [phoneManualNonce]);

  const jumpToPhoneStep = (idx) => {
    selectPhoneChapter(idx);
    lastScrollRawIdxRef.current = idx;
    setPhoneManualNonce((n) => n + 1);
    const track = filmTrackRef.current;
    if (track && window.innerWidth >= 1024) {
      const rect = track.getBoundingClientRect();
      const docTop = window.scrollY + rect.top;
      const scrollable = Math.max(1, rect.height - window.innerHeight);
      const targetProgress = (idx + 0.35) / PHONE_SCENES.length;
      window.scrollTo({
        top: Math.round(docTop + scrollable * targetProgress),
        behavior: "smooth",
      });
    }
  };

  // 3D Scroll-Driven 180-deg Flip for Core Idea <-> Mode-Adaptive Scoring
  useEffect(() => {
    if (typeof window === "undefined") return undefined;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    let raf = 0;
    const updateInsightsScroll = () => {
      raf = 0;
      const desktop = window.innerWidth >= 1024;
      setIsDesktop(desktop);
      const track = insightsTrackRef.current;
      if (!track || !desktop) return;
      const rect = track.getBoundingClientRect();
      const scrollable = Math.max(1, rect.height - window.innerHeight);
      const raw = Math.max(0, Math.min(1, -rect.top / scrollable));
      setCiProgress(reduced ? (raw >= 0.5 ? 1 : 0) : raw);
    };

    const onScroll = () => {
      if (!raf) raf = requestAnimationFrame(updateInsightsScroll);
    };
    updateInsightsScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll, { passive: true });
    return () => {
      if (raf) cancelAnimationFrame(raf);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
    };
  }, []);

  // Sync #formula / #app-frame anchor hash changes cleanly
  useEffect(() => {
    if (typeof window === "undefined") return undefined;
    const syncHash = () => {
      if (window.location.hash === "#formula") {
        setCiMobileTab(1);
        if (window.innerWidth >= 1024) setCiProgress(0.86);
      } else if (window.location.hash === "#app-frame") {
        setCiMobileTab(0);
        if (window.innerWidth >= 1024) setCiProgress(0);
      }
    };
    syncHash();
    window.addEventListener("hashchange", syncHash);
    return () => window.removeEventListener("hashchange", syncHash);
  }, []);

  const isScoringChapter = isDesktop ? ciProgress >= 0.5 : ciMobileTab === 1;

  // Live idle telemetry demo inside Core Idea and Mode-Adaptive Scoring
  useEffect(() => {
    if (ciPaused) return undefined;
    if (typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches) return undefined;
    const corridorSteps = [
      ["c1", "21:45"],
      ["c1", "23:00"],
      ["c3", "23:00"],
      ["c2", "20:30"],
      ["c1", "20:30"],
    ];
    const modeSteps = ["walk", "motorcycle", "bus"];
    const timer = window.setInterval(() => {
      ciTickRef.current += 1;
      if (isScoringChapter) {
        setFormulaMode(modeSteps[ciTickRef.current % modeSteps.length]);
      } else {
        const [cid, slot] = corridorSteps[ciTickRef.current % corridorSteps.length];
        setCorridorId(cid);
        setDepTime(slot);
        setActiveSegIdx(0);
      }
    }, isScoringChapter ? 2600 : 3200);
    return () => window.clearInterval(timer);
  }, [ciPaused, isScoringChapter]);

  const jumpToInsightsChapter = (idx) => {
    setCiMobileTab(idx);
    const reduced = typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduced) {
      setCiProgress(idx === 0 ? 0 : 1);
      return;
    }
    const track = insightsTrackRef.current;
    if (track && window.innerWidth >= 1024) {
      const rect = track.getBoundingClientRect();
      const docTop = window.scrollY + rect.top;
      const scrollable = Math.max(1, rect.height - window.innerHeight);
      const targetProgress = idx === 0 ? 0.14 : 0.86;
      window.scrollTo({
        top: Math.round(docTop + scrollable * targetProgress),
        behavior: "smooth",
      });
    }
  };

  const handlePhonePointerMove = (e) => {
    if (typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const box = phoneColRef.current?.getBoundingClientRect();
    if (!box) return;
    const nx = ((e.clientX - box.left) / box.width - 0.5) * 2;
    const ny = ((e.clientY - box.top) / box.height - 0.5) * 2;
    setHoverTilt({
      rx: -ny * 6,
      ry: nx * 8,
      sx: Math.round(((e.clientX - box.left) / box.width) * 100),
      sy: Math.round(((e.clientY - box.top) / box.height) * 100),
      active: true,
    });
  };

  const handlePhonePointerLeave = () => {
    setHoverTilt({ rx: 0, ry: 0, sx: 50, sy: 35, active: false });
  };

  const handleTabletPointerMove = (e) => {
    if (typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const box = tabletColRef.current?.getBoundingClientRect();
    if (!box) return;
    const nx = ((e.clientX - box.left) / box.width - 0.5) * 2;
    const ny = ((e.clientY - box.top) / box.height - 0.5) * 2;
    setTabletTilt({
      rx: -ny * 5,
      ry: nx * 7,
      sx: Math.round(((e.clientX - box.left) / box.width) * 100),
      sy: Math.round(((e.clientY - box.top) / box.height) * 100),
      active: true,
    });
  };

  const handleTabletPointerLeave = () => {
    setTabletTilt({ rx: 0, ry: 0, sx: 50, sy: 35, active: false });
  };

  const chapter3DTransform = `rotateY(${phoneScene.yaw}deg) rotateX(${phoneScene.pitch}deg)`;
  const hover3DTransform = `rotateY(${(hoverTilt.active ? hoverTilt.ry : 0).toFixed(2)}deg) rotateX(${(hoverTilt.active ? hoverTilt.rx : 0).toFixed(2)}deg)`;

  const ciRawT = Math.max(0, Math.min(1, (ciProgress - 0.34) / 0.32));
  const ciFlipEase = ciRawT < 0.5 ? 4 * ciRawT * ciRawT * ciRawT : 1 - Math.pow(-2 * ciRawT + 2, 3) / 2;
  const tabletYaw = isDesktop
    ? -11 + ciProgress * 6 + ciFlipEase * 180
    : ciMobileTab * 180;
  const tabletPitch = isDesktop
    ? 4 - Math.sin(ciFlipEase * Math.PI) * 5
    : 3;
  const tabletFlipTransform = `rotateY(${tabletYaw.toFixed(2)}deg) rotateX(${tabletPitch.toFixed(2)}deg)`;
  const tabletHoverTransform = `rotateY(${(tabletTilt.active ? tabletTilt.ry : 0).toFixed(2)}deg) rotateX(${(tabletTilt.active ? tabletTilt.rx : 0).toFixed(2)}deg)`;
  const scoreNumeric = parseInt(String(windowData.score), 10) || 82;
  const sparkPoints = useMemo(() => {
    const s20 = parseInt(activeCorridor.windows["20:30"].score, 10) || 86;
    const s21 = parseInt(activeCorridor.windows["21:45"].score, 10) || 80;
    const s23 = parseInt(activeCorridor.windows["23:00"].score, 10) || 68;
    const mapY = (v) => Math.max(10, Math.min(44, 52 - ((v - 50) / 48) * 38));
    const pts = [
      [6, mapY(Math.min(95, s20 + 4))],
      [34, mapY(s20)],
      [64, mapY((s20 + s21) * 0.5 + 2)],
      [92, mapY(s21)],
      [122, mapY((s21 + s23) * 0.5)],
      [152, mapY(s23)],
    ];
    const activeX = depTime === "20:30" ? pts[1] : depTime === "21:45" ? pts[3] : pts[5];
    const d = `M ${pts[0][0]} ${pts[0][1].toFixed(1)} C 20 ${pts[0][1].toFixed(1)}, 22 ${pts[1][1].toFixed(1)}, ${pts[1][0]} ${pts[1][1].toFixed(1)} S 52 ${pts[2][1].toFixed(1)}, ${pts[2][0]} ${pts[2][1].toFixed(1)} S 80 ${pts[3][1].toFixed(1)}, ${pts[3][0]} ${pts[3][1].toFixed(1)} S 110 ${pts[4][1].toFixed(1)}, ${pts[4][0]} ${pts[4][1].toFixed(1)} S 140 ${pts[5][1].toFixed(1)}, ${pts[5][0]} ${pts[5][1].toFixed(1)}`;
    const areaD = `${d} L 152 50 L 6 50 Z`;
    return { d, areaD, activeX };
  }, [activeCorridor, depTime]);

  const heroDenom = Math.max(1, activeHeroModel.stops.length - 1);

  return (
    <div className="wl-page">
      <main id="top">
        {/* 1. ATMOSPHERIC SKYLINE HERO WITH SCROLL-SCRUBBED 3D DIORAMA SHOWCASE */}
        <SkylineFreelanceHero
          brandName="WAYORA"
          headlineLine1="Read the street"
          headlineLine2="before your first step"
          subheadline="Check open storefronts, lighting, and real movement for the exact minute you pass through—then pick between high-activity corridors and faster alternatives without digging through menus."
          mobileSubheadline="Check open storefronts, lighting, and movement at the exact minute you pass through."
          primaryCtaLabel="Compare routes now"
          secondaryCtaLabel="Preview Android app"
          primaryHref="/explore"
          secondaryHref="#launch-film"
          showHeader={false}
          disableBezelBlur={true}
          tiltAngle={20}
          theme={theme}
          trustedByText="Live passing-time street intelligence across active urban corridors"
        >
          <div className="hh-bezel-shell">
            {/* Top Prominent Model Headline & Live Readout */}
            <div className="hh-bezel-head">
              <div className="hh-bezel-head__left">
                <strong className="hh-bezel-head__title">
                  {activeHeroModel.titlePre}
                  <em>{activeHeroModel.titleEm}</em>
                </strong>
                <span className="hh-bezel-head__meta">
                  Passing-Time · {heroStop.label} · {heroStop.note}
                </span>
              </div>
              <span className="hh-bezel-head__hint">Drag 3D view for 360° street POV</span>
            </div>

            {/* Interactive 3D WebGL Intersection Canvas */}
            <div className="hh-bezel-viewport">
              <div className="hh-bezel-stage">
                <HeroDiorama3D
                  modelIndex={heroModelIdx}
                  subStep={heroSubIdx}
                  focusCorridor={heroFocusCorridor}
                  resetOrbitTick={heroOrbitResetTick}
                  onOrbitChange={setHeroOrbited}
                  theme={theme}
                />

                <div className={`hh-callout hh-callout--top${heroStop.tagDanger ? " is-closed" : ""}`}>
                  <span>{heroStop.topTag}</span>
                </div>

                {heroOrbited && (
                  <button
                    type="button"
                    className="hh-reset-pov"
                    onClick={() => setHeroOrbitResetTick((n) => n + 1)}
                  >
                    Reset street POV
                  </button>
                )}

                {activeHeroModel.showRadar && (
                  <div className="hh-radar-hud" aria-hidden="true">
                    <span className="hh-radar-title">Proximity</span>
                    <div className="hh-radar-scope">
                      <span className="hh-radar-ring hh-radar-ring--1" />
                      <span className="hh-radar-ring hh-radar-ring--2" />
                      <span className="hh-radar-sweep" />
                      <span className="hh-radar-blip hh-radar-blip--1" />
                      <span className="hh-radar-blip hh-radar-blip--2" />
                      <span className="hh-radar-blip hh-radar-blip--3" />
                    </div>
                  </div>
                )}
              </div>

              <div className="hh-callout-pair">
                <button
                  type="button"
                  className={`hh-callout hh-callout--corridor${heroFocusCorridor === "active" ? " is-selected" : ""}`}
                  onClick={() => setHeroFocusCorridor("active")}
                >
                  <strong>{heroStop.calloutA.title}</strong>
                  <small>{heroStop.calloutA.body}</small>
                </button>

                <button
                  type="button"
                  className={`hh-callout hh-callout--shortcut${heroFocusCorridor === "shortcut" ? " is-selected" : ""}`}
                  onClick={() => setHeroFocusCorridor("shortcut")}
                >
                  <strong>{heroStop.calloutB.title}</strong>
                  <small>{heroStop.calloutB.body}</small>
                </button>
              </div>
            </div>

            {/* Bottom Workbench Bar: 4 Safety Models + Time/State Scrubber */}
            <div className="hh-bezel-controls">
              <div className="hh-model-tabs" role="tablist" aria-label="Safety intelligence 3D models">
                {HERO_MODELS.map((m, idx) => (
                  <button
                    key={m.id}
                    type="button"
                    role="tab"
                    aria-selected={heroModelIdx === idx}
                    className={`hh-model-tab${heroModelIdx === idx ? " is-active" : ""}`}
                    onClick={() => selectHeroModel(idx)}
                  >
                    {m.shortLabel}
                  </button>
                ))}
              </div>

              <div className="hh-bezel-scrubber" role="tablist" aria-label="Model state scrubbers">
                <div className="hh-time-stops">
                  {activeHeroModel.stops.map((stage, idx) => (
                    <button
                      key={stage.id}
                      type="button"
                      role="tab"
                      aria-selected={heroSubIdx === idx}
                      className={`hh-time-stop${heroSubIdx === idx ? " is-active" : ""}`}
                      onClick={() => selectHeroSub(idx)}
                    >
                      {heroSubIdx === idx ? `[ ${stage.label} ]` : stage.label}
                    </button>
                  ))}
                </div>
                <div className="hh-time-rail" aria-hidden="true">
                  <span className="hh-time-fill" style={{ width: `${(heroSubIdx / heroDenom) * 100}%` }} />
                  {activeHeroModel.stops.map((stage, idx) => (
                    <button
                      key={stage.id}
                      type="button"
                      tabIndex={-1}
                      aria-label={`Select ${stage.label}`}
                      className={`hh-time-dot${idx <= heroSubIdx ? " is-lit" : ""}${heroSubIdx === idx ? " is-thumb" : ""}`}
                      style={{ left: `${(idx / heroDenom) * 100}%` }}
                      onClick={() => selectHeroSub(idx)}
                    />
                  ))}
                </div>
              </div>
            </div>
          </div>
        </SkylineFreelanceHero>

        {/* 2. SCROLL-DRIVEN 3D LAUNCH FILM STAGE — Exact Video Format + Titanium iPhone */}
        <div className="lf-scroll-track" ref={filmTrackRef} id="launch-film">
          <section className="lf-studio" aria-labelledby="film-h">
            <div
              className="lf-ambient-glow"
              aria-hidden="true"
              style={{
                transform: `translate3d(${(Math.sin(scrollProgress * Math.PI * 2) * 26).toFixed(1)}px, 0, 0)`,
              }}
            />

            <div className="wrap lf-studio__grid">
              <div className="lf-copy">
                <div className="lf-tabs lf-grid-cards" role="tablist" aria-label="Phone feature reel">
                  {PHONE_SCENES.map((sc, idx) => (
                    <button
                      key={sc.id}
                      type="button"
                      role="tab"
                      aria-selected={phoneIdx === idx}
                      className={`lf-tab${phoneIdx === idx ? " is-active" : ""}`}
                      onClick={() => jumpToPhoneStep(idx)}
                    >
                      <span>{sc.step}</span>
                      <strong>{sc.label}</strong>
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

              <div
                className="lf-phone-col"
                ref={phoneColRef}
                onPointerMove={handlePhonePointerMove}
                onPointerLeave={handlePhonePointerLeave}
              >
                <div className="lf-phone-float">
                  <div className="lf-phone-swing" style={{ transform: chapter3DTransform }}>
                    <div
                      className="lf-phone-stage"
                      style={{
                        transform: hover3DTransform,
                        "--sheen-x": `${hoverTilt.sx}%`,
                        "--sheen-y": `${hoverTilt.sy}%`,
                      }}
                    >
                      <div className="lf-phone">
                        <span className="lf-phone__antenna lf-phone__antenna--t" aria-hidden="true" />
                        <span className="lf-phone__antenna lf-phone__antenna--b" aria-hidden="true" />
                        <span className="lf-phone__side-btn lf-phone__side-btn--l1" aria-hidden="true" />
                        <span className="lf-phone__side-btn lf-phone__side-btn--l2" aria-hidden="true" />
                        <span className="lf-phone__side-btn lf-phone__side-btn--r" aria-hidden="true" />
                        <span className="lf-phone__glass-glare" aria-hidden="true" />
                        <span className="lf-phone__sheen" aria-hidden="true" />
                        <div className="lf-phone__inner">
                          <div className="lf-statusbar">
                            <span>12:41</span>
                            <span className="lf-island" aria-hidden="true">
                              <i className="lf-island__lens" />
                            </span>
                            <span className="lf-status-icons" aria-hidden="true">
                              <svg viewBox="0 0 36 12" width="34" height="11" fill="currentColor">
                                <rect x="0" y="7" width="2.4" height="4" rx="0.8" />
                                <rect x="4" y="5" width="2.4" height="6" rx="0.8" />
                                <rect x="8" y="3" width="2.4" height="8" rx="0.8" />
                                <rect x="12" y="1" width="2.4" height="10" rx="0.8" />
                                <rect x="19" y="2" width="14" height="8" rx="2.2" fill="none" stroke="currentColor" strokeWidth="1.2" />
                                <rect x="20.6" y="3.6" width="10.2" height="4.8" rx="1" />
                                <rect x="34" y="4.5" width="1.6" height="3" rx="0.6" />
                              </svg>
                            </span>
                          </div>

                          <div className="lf-phone__screen-stack">
                            {prevPhoneIdx !== phoneIdx && (
                              <div className="lf-phone__screen lf-phone__screen--prev" key={`prev-${PHONE_SCENES[prevPhoneIdx].id}`} aria-hidden="true">
                                <PhoneScreenContent id={PHONE_SCENES[prevPhoneIdx].id} theme={theme} />
                              </div>
                            )}
                            <div className="lf-phone__screen lf-phone__screen--active" key={`scr-${phoneScene.id}`}>
                              <PhoneScreenContent id={phoneScene.id} theme={theme} />
                            </div>
                          </div>
                        </div>
                      </div>
                      <span className="lf-studio-star lf-studio-star--1" aria-hidden="true">✦</span>
                      <span className="lf-studio-star lf-studio-star--2" aria-hidden="true">✦</span>
                      <div className="lf-floor-shadow" aria-hidden="true" />
                    </div>
                  </div>
                </div>
              </div>
            </div>

          </section>
        </div>

        {/* 3 & 4. CORE IDEA + MODE-ADAPTIVE SCORING — 3D Scroll-Driven Dual-Face Telemetry Tablet */}
        <div className="ci-scroll-track" ref={insightsTrackRef}>
          <span id="app-frame" className="ci-anchor ci-anchor--top" aria-hidden="true" />
          <span id="formula" className="ci-anchor ci-anchor--mid" aria-hidden="true" />

          <section className="ci-studio" aria-labelledby={isScoringChapter ? "formula-h" : "app-frame-h"}>
            <div
              className="ci-ambient-glow"
              aria-hidden="true"
              style={{
                transform: `translate3d(${(Math.sin(ciProgress * Math.PI) * -28).toFixed(1)}px, 0, 0)`,
              }}
            />

            <div className="wrap ci-studio__grid">
              <div className="ci-copy">
                <div className="ci-chapter-pills" role="tablist" aria-label="Core telemetry modules">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={!isScoringChapter}
                    className={`ci-chapter-pill${!isScoringChapter ? " is-active" : ""}`}
                    onClick={() => jumpToInsightsChapter(0)}
                  >
                    <span>01</span>
                    <strong>Core Idea</strong>
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={isScoringChapter}
                    className={`ci-chapter-pill${isScoringChapter ? " is-active" : ""}`}
                    onClick={() => jumpToInsightsChapter(1)}
                  >
                    <span>02</span>
                    <strong>Mode-Adaptive Scoring</strong>
                  </button>
                </div>

                {!isScoringChapter ? (
                  <div className="lf-kinetic" key="ci-copy-idea">
                    <p className="vv-kicker">Core Idea</p>
                    <h2 id="app-frame-h">More than ETA: see what is open when you get there.</h2>
                    <p className="lf-sub">A road that feels busy at 5 PM can be completely shut at 10:30 PM. WAYORA checks real storefront schedules at the minute you pass each block.</p>
                  </div>
                ) : (
                  <div className="lf-kinetic" key="ci-copy-formula">
                    <p className="vv-kicker">Mode-Adaptive Scoring</p>
                    <h2 id="formula-h">Walking needs different evidence than driving.</h2>
                    <p className="lf-sub">WAYORA automatically shifts its 100-point formula weights depending on whether you walk, ride a two-wheeler, drive, or take Metro &amp; BMTC.</p>
                  </div>
                )}

                <div className="btn-row">
                  <a className="btn btn--primary" href="/explore">Explore live map</a>
                  <a className="btn btn--secondary" href="/safety">SafeTrack &amp; Vault</a>
                </div>
              </div>

              <div
                className="ci-tablet-col"
                ref={tabletColRef}
                onPointerMove={handleTabletPointerMove}
                onPointerLeave={handleTabletPointerLeave}
              >
                <div className="ci-tablet-float">
                  <div
                    className="ci-tablet-stage"
                    style={{
                      transform: tabletHoverTransform,
                      "--sheen-x": `${tabletTilt.sx}%`,
                      "--sheen-y": `${tabletTilt.sy}%`,
                    }}
                  >
                    <div className="ci-tablet-body" style={{ transform: tabletFlipTransform }}>
                      {/* Machined Titanium 3D Rim Sides visible mid-flip */}
                      <span className="ci-tablet-edge ci-tablet-edge--r" aria-hidden="true">
                        <i className="ci-edge-slit" />
                      </span>
                      <span className="ci-tablet-edge ci-tablet-edge--l" aria-hidden="true">
                        <i className="ci-edge-slit" />
                      </span>

                      {/* FRONT FACE: BENGALURU CORRIDORS (CORE IDEA) */}
                      <div className="ci-tablet-face ci-tablet-face--front" aria-hidden={isScoringChapter}>
                        <div className="ci-tablet-glare" aria-hidden="true" />
                        <div className="ci-tablet-dash">
                          <div className="ci-dash-left">
                            <div className="ci-dash-kicker">BENGALURU CORRIDORS</div>
                            <div className="ci-corridor-list">
                              {APP_CORRIDORS.map((c) => (
                                <button
                                  key={c.id}
                                  type="button"
                                  className={`ci-corridor-card${corridorId === c.id ? " is-on" : ""}`}
                                  onClick={() => {
                                    setCiPaused(true);
                                    setCorridorId(c.id);
                                    setActiveSegIdx(0);
                                  }}
                                >
                                  <div className="ci-corridor-top">
                                    <strong>{c.name}</strong>
                                    {corridorId === c.id && <span className="ci-corridor-chip">{windowData.score}</span>}
                                  </div>
                                  <small>{c.tag}</small>
                                </button>
                              ))}
                            </div>

                            <div className="ci-dep-block">
                              <span className="ci-dep-label">Departure window</span>
                              <div className="ci-dep-pills" role="tablist" aria-label="Departure time">
                                {["20:30", "21:45", "23:00"].map((slot) => (
                                  <button
                                    key={slot}
                                    type="button"
                                    role="tab"
                                    className={`ci-dep-pill${depTime === slot ? " is-on" : ""}`}
                                    aria-selected={depTime === slot}
                                    onClick={() => {
                                      setCiPaused(true);
                                      setDepTime(slot);
                                    }}
                                  >
                                    {slot}
                                  </button>
                                ))}
                              </div>
                            </div>
                          </div>

                          <div className="ci-dash-right">
                            <div className="ci-top-metrics">
                              <div className="ci-glass-tile">
                                <span>Corridor score</span>
                                <div className="ci-score-hero">
                                  <b>{scoreNumeric}</b>
                                  <em>/100</em>
                                </div>
                              </div>
                              <div className="ci-glass-tile ci-glass-tile--chart">
                                <span>Telemetry</span>
                                <svg viewBox="0 0 158 52" className="ci-sparkline" aria-hidden="true">
                                  <defs>
                                    <linearGradient id="ci-spark-stroke" x1="0" y1="0" x2="1" y2="0">
                                      <stop offset="0%" stopColor={isLight ? "#16a34a" : "#4ade80"} />
                                      <stop offset="100%" stopColor={isLight ? "#059669" : "#c5f36a"} />
                                    </linearGradient>
                                    <linearGradient id="ci-spark-fill" x1="0" y1="0" x2="0" y2="1">
                                      <stop offset="0%" stopColor={isLight ? "rgba(22, 163, 74, 0.25)" : "rgba(197, 243, 106, 0.32)"} />
                                      <stop offset="100%" stopColor="rgba(22, 163, 74, 0)" />
                                    </linearGradient>
                                  </defs>
                                  <path d={sparkPoints.areaD} fill="url(#ci-spark-fill)" />
                                  <path d={sparkPoints.d} fill="none" stroke="url(#ci-spark-stroke)" strokeWidth="2.4" strokeLinecap="round" />
                                  <circle cx={sparkPoints.activeX[0]} cy={sparkPoints.activeX[1]} r="5" fill={isLight ? "rgba(22, 163, 74, 0.22)" : "rgba(197, 243, 106, 0.28)"} />
                                  <circle cx={sparkPoints.activeX[0]} cy={sparkPoints.activeX[1]} r="2.8" fill={isLight ? "#16a34a" : "#c5f36a"} />
                                </svg>
                              </div>
                            </div>

                            <div className="ci-mid-metrics">
                              <div className="ci-glass-tile ci-glass-tile--compact">
                                <span>Open shops</span>
                                <strong>{windowData.shops}</strong>
                              </div>
                              <div className="ci-glass-tile ci-glass-tile--compact">
                                <span>Passing rain</span>
                                <strong>{windowData.rain}</strong>
                              </div>
                            </div>

                            <div className="ci-seg-stack">
                              {windowData.segments.map((seg, i) => (
                                <button
                                  key={seg.name}
                                  type="button"
                                  className={`ci-seg-card${activeSegIdx === i ? " is-on" : ""}`}
                                  onClick={() => {
                                    setCiPaused(true);
                                    setActiveSegIdx(i);
                                  }}
                                >
                                  <div className="ci-seg-card-head">
                                    <span className="ci-seg-kicker">
                                      <i className="wl-pulse-dot" />
                                      Passing-time stop
                                    </span>
                                    <span className="ci-seg-score">{seg.badge}</span>
                                  </div>
                                  <div className="ci-seg-card-main">
                                    <em>{seg.t}</em>
                                    <strong>{seg.name}</strong>
                                  </div>
                                  <small>{seg.meta}</small>
                                </button>
                              ))}
                            </div>
                          </div>
                        </div>
                      </div>

                      {/* BACK FACE: MODE-ADAPTIVE SCORING */}
                      <div className="ci-tablet-face ci-tablet-face--back" aria-hidden={!isScoringChapter}>
                        <div className="ci-tablet-glare" aria-hidden="true" />
                        <div className="ci-scoring-screen">
                          <div className="ci-scoring-head">
                            <span className="ci-dash-kicker">100-POINT FORMULA WEIGHTS</span>
                            <div className="ci-mode-tabs" role="tablist" aria-label="Travel mode weights">
                              {[["walk", "Walk mode"], ["motorcycle", "2 Wheeler"], ["bus", "Bus / Metro"]].map(([m, label]) => (
                                <button
                                  key={m}
                                  type="button"
                                  role="tab"
                                  className={`ci-mode-tab${formulaMode === m ? " is-on" : ""}`}
                                  aria-selected={formulaMode === m}
                                  onClick={() => {
                                    setCiPaused(true);
                                    setFormulaMode(m);
                                  }}
                                >
                                  {label}
                                </button>
                              ))}
                            </div>
                          </div>

                          <div className="ci-bars-stack">
                            {formulaRows.map(([label, pts]) => (
                              <div key={label} className="ci-bar-card">
                                <div className="ci-bar-top">
                                  <span>{label}</span>
                                  <strong className="mono">{pts} pts</strong>
                                </div>
                                <div className="ci-bar-track">
                                  <div
                                    className="ci-bar-fill"
                                    style={{ width: `${Math.min(100, (pts / 26) * 100)}%` }}
                                  />
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>
                      </div>
                    </div>

                    <span className="lf-studio-star ci-star--1" aria-hidden="true">✦</span>
                    <span className="lf-studio-star ci-star--2" aria-hidden="true">✦</span>
                    <div className="ci-floor-shadow" aria-hidden="true" />
                  </div>
                </div>
              </div>
            </div>

          </section>
        </div>

        {/* 5. FAQS — DARK LIQUID GLASS ACCORDION */}
        <section className="section wl-section faq-stage" id="faq" aria-labelledby="faq-h">
          <div className="faq-stage__glow" aria-hidden="true" />
          <div className="wrap faq-stage__grid">
            <div className="faq-stage__copy">
              <h2 id="faq-h" className="faq-stage__title">FAQS</h2>
              <p className="faq-stage__lead">
                How WAYORA scores live blocks, protects privacy on-device, and keeps SafeTrack reliable across Bengaluru.
              </p>
            </div>
            <div className="faq-stage__card-col">
              <LiquidAccordion
                items={FAQ_ITEMS}
                defaultOpen={0}
                tone={theme}
                style={{ maxWidth: 800 }}
              />
            </div>
          </div>
        </section>
      </main>

      <footer className="closing wl-page wl-footer-stage">
        <div
          ref={footerSceneRef}
          className="wl-footer-scene"
          style={{ backgroundImage: `url("${footerBackdropImg}")` }}
          aria-hidden="true"
        />
        <div className="wl-footer-scrim" aria-hidden="true" />
        <div className="wrap wl-footer-wrap">
          <div className="wl-footer-cta-head">
            <h2>Plan your next evening trip with street-level clarity.</h2>
            <p className="closing__sub">
              Compare real routes, live business hours, preferred roads, and CCTV coverage before every journey.
            </p>
            <div className="btn-row">
              <a className="btn btn--primary" href="/explore">Compare routes now</a>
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

          <div className="wl-footer-card-wrap">
            <LiquidGlassWordmarkFooter
              wordmark="Wayora"
              brand="WAYORA"
              brandIcon={WAYORA_FOOTER_MARK}
              brandHref="#top"
              theme={theme}
              accent={isLight ? "#16a34a" : "#c5f36a"}
              glass={
                isLight
                  ? {
                      blur: 22,
                      opacity: 0.72,
                      saturation: 1.25,
                      edge: 0.75,
                      distortion: 28,
                      tint: "#ffffff",
                    }
                  : {
                      blur: 20,
                      opacity: 0.24,
                      saturation: 1.28,
                      edge: 0.72,
                      distortion: 34,
                      tint: "#16201b",
                    }
              }
              refractionImage={footerBackdropImg}
              refractionTargetRef={footerSceneRef}
              refractionOverlay={isLight ? "rgba(244, 247, 245, 0.78)" : "rgba(8, 12, 11, 0.56)"}
              title="Know more than the way."
              description="Street-level passing-time scoring, acoustic sensing, and offline SafeTrack protection built for everyday commuters."
              groups={FOOTER_LINK_GROUPS}
              copyright="© 2026 WAYORA"
              subscriptionNote="Saved locally for WAYORA release notes and coverage updates."
              onSubscribe={async (emailInput) => {
                const clean = String(emailInput || "").trim();
                if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean)) {
                  throw new Error("Invalid email");
                }
                try {
                  localStorage.setItem("wayora_updates_email_v1", clean);
                } catch {
                  /* ignore storage errors */
                }
              }}
            />
          </div>
        </div>
      </footer>
    </div>
  );
}
export default DemoLanding;
