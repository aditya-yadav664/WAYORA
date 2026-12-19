import React, { useEffect, useState } from "react";
import { ArrowRight, Footprints, Mic, Moon, ShieldCheck } from "lucide-react";
import { WavyDropMascot } from "../components/WavyDropMascot";
import "./app-starter.css";

export const APP_STARTER_STORAGE_KEY = "wayora_starter_seen_v1";

const STARTER_STEPS = [
  {
    id: "concept",
    stepTag: "01 / Passing-Time Concept",
    badge: "THE WAYORA WAY",
    title: "Routes scored for the minute you get there.",
    body: "Standard maps check distance alone. Wayora evaluates open storefronts, street illumination, and pedestrian activity at your exact passing time.",
    cta: "Next (1/4)",
  },
  {
    id: "compare",
    stepTag: "02 / Tap & Compare",
    badge: "SIMPLE CONTROLS",
    title: "Just tap or type where you're heading.",
    body: "Say \"Walk home at 10:15 PM\" or tap sample routes. We compare active corridors against quieter shortcuts side by side.",
    cta: "Next (2/4)",
  },
  {
    id: "wavy",
    stepTag: "03 / Ask Wavy",
    badge: "AI COMPANION",
    title: "Your real-time street assistant.",
    body: "Ask Wavy for street lighting details, active evening spots, or safety tips as you walk.",
    cta: "Next (3/4)",
  },
  {
    id: "ready",
    stepTag: "04 / Set & Go",
    badge: "READY TO EXPLORE",
    title: "Know your streets, choose your path.",
    body: "Enable location to anchor your starting point, or browse Bengaluru corridors freely without GPS anytime.",
    cta: "Enable Location and Get Started",
  },
];

function IsometricConceptScene() {
  return (
    <div className="starter-visual starter-visual--concept" aria-hidden="true">
      <div className="starter-iso-chip starter-iso-chip--dim">
        <strong>Quiet Shortcut</strong>
        <span>(unlit at 10 PM)</span>
      </div>
      <div className="starter-iso-chip starter-iso-chip--lit">
        <strong>Active Corridor</strong>
        <span>(shops open till 11 PM)</span>
      </div>

      <svg className="starter-iso-svg" viewBox="0 0 340 230" fill="none">
        <defs>
          <radialGradient id="st-glow-stage" cx="56%" cy="62%" r="48%">
            <stop offset="0%" stopColor="#c5f36a" stopOpacity="0.22" />
            <stop offset="100%" stopColor="#0b1113" stopOpacity="0" />
          </radialGradient>
          <linearGradient id="st-road-lit" x1="25%" y1="100%" x2="80%" y2="20%">
            <stop offset="0%" stopColor="#a3e635" />
            <stop offset="100%" stopColor="#4ade80" />
          </linearGradient>
        </defs>

        <ellipse cx="172" cy="148" rx="145" ry="62" fill="url(#st-glow-stage)" />

        {/* Quiet dim road branch (top-left) */}
        <path
          d="M170 156 L58 98"
          stroke="#1f2d34"
          strokeWidth="22"
          strokeLinecap="round"
        />
        <path
          d="M170 156 L58 98"
          stroke="#475569"
          strokeWidth="2"
          strokeDasharray="5 6"
          strokeLinecap="round"
        />

        {/* Active Lit Corridor (bottom-left -> fork -> top-right) */}
        <path
          d="M95 215 L170 156 L292 84"
          stroke="#1a2c24"
          strokeWidth="30"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M95 215 L170 156 L292 84"
          stroke="url(#st-road-lit)"
          strokeWidth="3.5"
          strokeDasharray="8 6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />

        {/* Storefront Buildings along Active Corridor */}
        {/* Shop 1 */}
        <g transform="translate(152, 82)">
          <polygon points="0,16 26,3 50,16 24,29" fill="#25363d" />
          <polygon points="0,16 24,29 24,52 0,39" fill="#172328" />
          <polygon points="24,29 50,16 50,39 24,52" fill="#1e2d33" />
          <rect x="6" y="25" width="12" height="10" rx="1.5" transform="skewY(27)" fill="#fef08a" opacity="0.88" />
          <rect x="28" y="34" width="14" height="10" rx="1.5" transform="skewY(-27)" fill="#bef264" opacity="0.85" />
        </g>

        {/* Shop 2 */}
        <g transform="translate(216, 46)">
          <polygon points="0,14 24,2 46,14 22,26" fill="#293b42" />
          <polygon points="0,14 22,26 22,46 0,34" fill="#182429" />
          <polygon points="22,26 46,14 46,34 22,46" fill="#203137" />
          <rect x="25" y="31" width="14" height="9" rx="1.5" transform="skewY(-27)" fill="#86efac" opacity="0.9" />
        </g>

        {/* Streetlamps */}
        <g>
          <line x1="210" y1="128" x2="210" y2="94" stroke="#64748b" strokeWidth="2.2" />
          <circle cx="210" cy="92" r="5" fill="#fef08a" />
          <circle cx="210" cy="92" r="16" fill="#fde047" opacity="0.16" />

          <line x1="268" y1="95" x2="268" y2="63" stroke="#64748b" strokeWidth="2.2" />
          <circle cx="268" cy="61" r="4.5" fill="#fef08a" />
          <circle cx="268" cy="61" r="14" fill="#fde047" opacity="0.15" />
        </g>
      </svg>

      {/* Cute Drop Wavy standing on the lit fork */}
      <div className="starter-concept-mascot">
        <WavyDropMascot size={54} state="listening" fullBody withHalo />
      </div>
    </div>
  );
}

function TapCompareScene() {
  return (
    <div className="starter-visual starter-visual--compare" aria-hidden="true">
      <div className="starter-search-preview">
        <span>Walk to Indiranagar Metro around 9:45 PM</span>
        <Mic size={15} className="starter-search-mic" />
      </div>

      <div className="starter-compare-cards">
        <div className="starter-route-tile is-active">
          <div className="starter-tile-top">
            <span className="starter-tile-score">
              <i /> 88/100
            </span>
            <Footprints size={14} />
          </div>
          <strong>CMH Road</strong>
          <small>Active, lit, 118 shops</small>
        </div>

        <div className="starter-route-tile is-dim">
          <div className="starter-tile-top">
            <span className="starter-tile-score is-warn">
              <i /> 62/100
            </span>
            <Moon size={14} />
          </div>
          <strong>3rd Cross</strong>
          <small>Quiet, dark after 9:30 PM</small>
        </div>
      </div>

      <div className="starter-compare-arc">
        <svg viewBox="0 0 180 28" width="170" height="24" fill="none">
          <path
            d="M18 4 Q90 28 162 4"
            stroke="#64748b"
            strokeWidth="1.5"
            strokeDasharray="4 4"
            strokeLinecap="round"
          />
          <polyline points="157,2 163,4 160,10" stroke="#64748b" strokeWidth="1.5" fill="none" />
        </svg>
        <span>Compare instantly</span>
      </div>
    </div>
  );
}

function AskWavyScene() {
  return (
    <div className="starter-visual starter-visual--wavy" aria-hidden="true">
      <div className="starter-wavy-badge">
        <WavyDropMascot size={54} state="speaking" withHalo />
      </div>
      <div className="starter-wavy-card">
        <span className="starter-wavy-sub">Wavy · AI Assistant</span>
        <strong>Ask Wavy anything about your street or route</strong>
        <div className="starter-wavy-prompts">
          <div>“Is 3rd Cross lit after 10 PM?”</div>
          <div>“Which walk has open shops now?”</div>
        </div>
        <div className="starter-wavy-wave" aria-hidden="true">
          {Array.from({ length: 19 }).map((_, idx) => (
            <span key={idx} style={{ animationDelay: `${(idx % 6) * 0.14}s` }} />
          ))}
        </div>
      </div>
    </div>
  );
}

function SetAndGoScene() {
  return (
    <div className="starter-visual starter-visual--ready" aria-hidden="true">
      <div className="starter-ready-stage">
        <div className="starter-ready-skyline" />
        <div className="starter-ready-mascot">
          <WavyDropMascot size={92} state="idle" fullBody withHalo holdingPin />
        </div>
        <div className="starter-ready-shield">
          <ShieldCheck size={34} />
        </div>
      </div>
      <small className="starter-privacy-note">Your location stays private on device</small>
    </div>
  );
}

export function AppStarterModal({
  open,
  onSkipOrBrowse,
  onEnableLocation,
}) {
  const [stepIndex, setStepIndex] = useState(0);

  useEffect(() => {
    if (open) setStepIndex(0);
  }, [open]);

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => {
      if (e.key === "Escape") onSkipOrBrowse?.();
      else if (e.key === "ArrowRight" && stepIndex < STARTER_STEPS.length - 1) {
        setStepIndex((n) => n + 1);
      } else if (e.key === "ArrowLeft" && stepIndex > 0) {
        setStepIndex((n) => n - 1);
      }
    };
    const onAndroidBack = (ev) => {
      ev.preventDefault();
      if (stepIndex > 0) setStepIndex((n) => n - 1);
      else onSkipOrBrowse?.();
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("wayora:android-back", onAndroidBack);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("wayora:android-back", onAndroidBack);
    };
  }, [open, stepIndex, onSkipOrBrowse]);

  if (!open) return null;

  const step = STARTER_STEPS[stepIndex] || STARTER_STEPS[0];
  const isLast = stepIndex === STARTER_STEPS.length - 1;

  return (
    <div
      className="starter-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="WAYORA app starter guide"
    >
      <div className="starter-shell">
        <header className="starter-topbar">
          <span className="starter-step-label">{step.stepTag}</span>
          <button
            type="button"
            className="starter-skip-btn"
            onClick={onSkipOrBrowse}
          >
            SKIP
          </button>
        </header>

        <div className="starter-stage">
          {step.id === "concept" && <IsometricConceptScene />}
          {step.id === "compare" && <TapCompareScene />}
          {step.id === "wavy" && <AskWavyScene />}
          {step.id === "ready" && <SetAndGoScene />}
        </div>

        <div className="starter-copy">
          <span className="starter-badge">{step.badge}</span>
          <h2>{step.title}</h2>
          <p>{step.body}</p>
        </div>

        <footer className="starter-footer">
          <div className="starter-dots" role="tablist" aria-label="Onboarding slides">
            {STARTER_STEPS.map((s, idx) => (
              <button
                key={s.id}
                type="button"
                role="tab"
                aria-selected={idx === stepIndex}
                aria-label={`Step ${idx + 1}: ${s.title}`}
                className={idx === stepIndex ? "is-active" : ""}
                onClick={() => setStepIndex(idx)}
              />
            ))}
          </div>

          {!isLast ? (
            <button
              type="button"
              className="starter-primary-btn"
              onClick={() => setStepIndex((n) => Math.min(STARTER_STEPS.length - 1, n + 1))}
            >
              <span>{step.cta}</span>
              <ArrowRight size={16} />
            </button>
          ) : (
            <div className="starter-final-actions">
              <button
                type="button"
                className="starter-primary-btn"
                onClick={onEnableLocation}
              >
                {step.cta}
              </button>
              <button
                type="button"
                className="starter-secondary-link"
                onClick={onSkipOrBrowse}
              >
                Browse without location
              </button>
            </div>
          )}
        </footer>
      </div>
    </div>
  );
}

export default AppStarterModal;
