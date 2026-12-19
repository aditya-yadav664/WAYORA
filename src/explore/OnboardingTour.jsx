import React, { useRef, useState } from "react";
import { Footprints, Mic, Moon, ShieldCheck } from "lucide-react";
import { WavyMascot } from "../components/WavyMascot";
import "./onboarding-tour.css";

export const ONBOARDING_STORAGE_KEY = "wayora_onboarding_v1_done";

const STEPS = [
  {
    header: "01 / Passing-Time Concept",
    pill: "THE WAYORA WAY",
    title: "Routes scored for the minute you get there.",
    body: "Standard maps check distance alone. Wayora evaluates open storefronts, street illumination, and pedestrian activity at your exact passing time.",
    cta: "Next (1/4) \u2192",
  },
  {
    header: "02 / Tap & Compare",
    pill: "SIMPLE CONTROLS",
    title: "Just tap or type where you're heading.",
    body: 'Say "Walk home at 10:15 PM" or tap sample routes. We compare active corridors against quieter shortcuts side by side.',
    cta: "Next (2/4) \u2192",
  },
  {
    header: "03 / Ask Wavy",
    pill: "AI COMPANION",
    title: "Your real-time street assistant.",
    body: "Ask Wavy for street lighting details, active evening spots, or safety tips as you walk.",
    cta: "Next (3/4) \u2192",
  },
  {
    header: "04 / Set & Go",
    pill: "READY TO EXPLORE",
    title: "Know your streets, choose your path.",
    body: "Enable location to anchor your starting point, or browse Bengaluru corridors freely without GPS anytime.",
    cta: "Enable Location and Get Started",
  },
];

function requestAndroidLocationPermission() {
  return new Promise((resolve) => {
    const bridge = typeof window !== "undefined" ? window.WayoraNative : null;
    if (!bridge || typeof bridge.requestLocationPermission !== "function") {
      resolve(null);
      return;
    }
    const id = Math.floor(100000 + Math.random() * 800000);
    const prev = window.WAYORA_NATIVE_PERMISSION;
    const timer = window.setTimeout(() => {
      window.WAYORA_NATIVE_PERMISSION = prev;
      resolve(false);
    }, 15000);
    window.WAYORA_NATIVE_PERMISSION = (reqId, granted) => {
      if (reqId === id) {
        window.clearTimeout(timer);
        window.WAYORA_NATIVE_PERMISSION = prev;
        resolve(Boolean(granted));
        return;
      }
      prev?.(reqId, granted);
    };
    try {
      bridge.requestLocationPermission(id);
    } catch {
      window.clearTimeout(timer);
      window.WAYORA_NATIVE_PERMISSION = prev;
      resolve(false);
    }
  });
}

function requestBrowserLocation() {
  return new Promise((resolve) => {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      resolve(false);
      return;
    }
    navigator.geolocation.getCurrentPosition(
      () => resolve(true),
      () => resolve(false),
      { enableHighAccuracy: false, timeout: 3500, maximumAge: 60000 },
    );
  });
}

export function OnboardingTour({ open, onClose, onEnableLocation }) {
  const [step, setStep] = useState(0);
  const [locBusy, setLocBusy] = useState(false);
  const [locNote, setLocNote] = useState("");
  const touchStartX = useRef(null);

  if (!open) return null;

  const current = STEPS[step];

  const finishOnboarding = () => {
    try {
      localStorage.setItem(ONBOARDING_STORAGE_KEY, "1");
    } catch {
      /* ignore storage errors */
    }
    try {
      window.WayoraNative?.markOnboardingDone?.();
    } catch {
      /* ignore */
    }
    onClose?.();
  };

  const handlePrimaryAction = async () => {
    if (step < STEPS.length - 1) {
      setStep((s) => Math.min(STEPS.length - 1, s + 1));
      return;
    }
    setLocBusy(true);
    setLocNote("");
    try {
      const nativeResult = await requestAndroidLocationPermission();
      const granted =
        nativeResult === null ? await requestBrowserLocation() : nativeResult;
      if (granted) {
        onEnableLocation?.();
      } else {
        setLocNote("You can enable GPS anytime using the Locate button.");
      }
      finishOnboarding();
    } finally {
      setLocBusy(false);
    }
  };

  return (
    <div
      className="wo-overlay"
      role="dialog"
      aria-modal="true"
      aria-label="Welcome to WAYORA"
      onTouchStart={(e) => {
        touchStartX.current = e.changedTouches?.[0]?.clientX ?? null;
      }}
      onTouchEnd={(e) => {
        if (touchStartX.current == null) return;
        const dx = (e.changedTouches?.[0]?.clientX ?? 0) - touchStartX.current;
        touchStartX.current = null;
        if (dx < -45 && step < STEPS.length - 1) setStep((s) => s + 1);
        if (dx > 45 && step > 0) setStep((s) => s - 1);
      }}
    >
      <div className="wo-card">
        <div className="wo-topbar">
          <span className="wo-step-label">{current.header}</span>
          <button type="button" className="wo-skip" onClick={finishOnboarding}>
            SKIP
          </button>
        </div>

        <div className="wo-visual">
          {step === 0 && (
            <div className="wo-iso-stage">
              <svg viewBox="0 0 320 210" className="wo-iso-svg" aria-hidden="true">
                <defs>
                  <linearGradient id="woLitRoad" x1="150" y1="190" x2="255" y2="52" gradientUnits="userSpaceOnUse">
                    <stop offset="0%" stopColor="#c5f36a" />
                    <stop offset="100%" stopColor="#6ee7b7" />
                  </linearGradient>
                </defs>
                {/* Dim left shortcut */}
                <path d="M150 190 L145 126 L56 76" stroke="#28342e" strokeWidth="22" strokeLinecap="round" strokeLinejoin="round" fill="none" />
                <path d="M150 190 L145 126 L56 76" stroke="#44554c" strokeWidth="2" strokeDasharray="6 6" fill="none" />
                {/* Glowing active right corridor */}
                <path d="M150 190 L152 126 L252 64" stroke="rgba(197,243,106,0.22)" strokeWidth="28" strokeLinecap="round" strokeLinejoin="round" fill="none" />
                <path d="M150 190 L152 126 L252 64" stroke="url(#woLitRoad)" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" fill="none" />
                {/* Lit storefronts */}
                <g fill="#1c2b23" stroke="#9be75d" strokeWidth="1.2">
                  <rect x="206" y="106" width="24" height="20" rx="4" />
                  <rect x="242" y="84" width="24" height="20" rx="4" />
                  <rect x="172" y="72" width="22" height="18" rx="4" />
                </g>
                <g fill="#fde68a">
                  <rect x="212" y="113" width="12" height="7" rx="1.5" />
                  <rect x="248" y="91" width="12" height="7" rx="1.5" />
                  <rect x="177" y="78" width="10" height="6" rx="1.5" />
                </g>
              </svg>
              <div className="wo-iso-tag wo-iso-tag--dim">
                Quiet Shortcut
                <small>unlit at 10 PM</small>
              </div>
              <div className="wo-iso-tag wo-iso-tag--lit">
                Active Corridor
                <small>shops open till 11 PM</small>
              </div>
              <div className="wo-iso-mascot">
                <WavyMascot size={46} state="idle" showHalo />
              </div>
            </div>
          )}

          {step === 1 && (
            <div className="wo-compare-stage">
              <div className="wo-search-pill">
                <span>Walk to Indiranagar Metro around 9:45 PM</span>
                <Mic size={15} color="#c5f36a" />
              </div>
              <div className="wo-compare-cards">
                <div className="wo-route-mini is-best">
                  <div className="wo-route-score">
                    <span className="wo-dot-lime">{"\u25CF"} 88/100</span>
                    <Footprints size={14} color="#c5f36a" />
                  </div>
                  <strong>CMH Road</strong>
                  <small>Active, lit, 118 shops</small>
                </div>
                <div className="wo-route-mini">
                  <div className="wo-route-score">
                    <span className="wo-dot-coral">{"\u25CF"} 62/100</span>
                    <Moon size={14} color="#94a3b8" />
                  </div>
                  <strong>3rd Cross</strong>
                  <small>Quiet, dark after 9:30 PM</small>
                </div>
              </div>
              <div className="wo-compare-arc">
                <span>{"\u21B5"} Compare instantly {"\u21B4"}</span>
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="wo-wavy-stage">
              <WavyMascot size={74} state="speaking" showHalo />
              <div className="wo-wavy-sub">Wavy {"\u00B7"} AI Assistant</div>
              <div className="wo-wavy-headline">Ask Wavy anything about your street or route</div>
              <div className="wo-prompt-chip">{"\uD83D\uDCA1"} &ldquo;Is 3rd Cross lit after 10 PM?&rdquo;</div>
              <div className="wo-prompt-chip">{"\uD83C\uDFEA"} &ldquo;Which walk has open shops now?&rdquo;</div>
              <div className="wo-eq" aria-hidden="true">
                {[0.05, 0.22, 0.12, 0.35, 0.18, 0.42, 0.1, 0.3, 0.16, 0.25].map((delay, i) => (
                  <span key={i} style={{ animationDelay: `${delay}s` }} />
                ))}
              </div>
            </div>
          )}

          {step === 3 && (
            <div className="wo-ready-stage">
              <div className="wo-ready-hero">
                <ShieldCheck size={72} color="#a7f3d0" strokeWidth={1.5} className="wo-ready-shield" />
                <WavyMascot size={92} state="idle" showHalo withPin />
              </div>
              <span className="wo-privacy-note">Your location stays private on device</span>
            </div>
          )}
        </div>

        <div className="wo-copy">
          <span className="wo-pill">{current.pill}</span>
          <h2>{current.title}</h2>
          <p>{current.body}</p>
        </div>

        <div className="wo-footer">
          <div className="wo-dots" role="tablist" aria-label="Onboarding steps">
            {STEPS.map((s, idx) => (
              <button
                key={s.header}
                type="button"
                aria-label={`Step ${idx + 1} of 4`}
                aria-selected={idx === step}
                className={`wo-dot${idx === step ? " is-active" : ""}`}
                onClick={() => setStep(idx)}
              />
            ))}
          </div>
          {locNote && <p className="wo-loc-msg">{locNote}</p>}
          <button
            type="button"
            className="wo-cta"
            disabled={locBusy}
            onClick={handlePrimaryAction}
          >
            {locBusy ? "Requesting location..." : current.cta}
          </button>
          {step === STEPS.length - 1 && (
            <button type="button" className="wo-secondary" onClick={finishOnboarding}>
              Browse without location
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
