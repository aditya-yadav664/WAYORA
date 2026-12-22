import React, { useEffect, useState } from "react";
import { WavyDropMascot } from "./WavyDropMascot";
import "./wavy-app-splash.css";

const SESSION_KEY = "wayora_splash_seen_v1";

const MOMENTS = [
  { state: "routing", caption: "Mapping safe evening paths…", sub: "Street lights & open spots" },
  { state: "searching", caption: "Wavy is peeking ahead…", sub: "Live Bengaluru corridors" },
  { state: "safe", caption: "All set! Let's go.", sub: "Tap anywhere to skip" },
];

export function WavyAppSplash({ onDone }) {
  const [visible, setVisible] = useState(() => {
    if (typeof window === "undefined") return false;
    try {
      if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return false;
      // Show on fresh app session (or native launch)
      return sessionStorage.getItem(SESSION_KEY) !== "1";
    } catch {
      return false;
    }
  });
  const [step, setStep] = useState(0);
  const [leaving, setLeaving] = useState(false);

  const dismiss = () => {
    if (leaving) return;
    setLeaving(true);
    try {
      sessionStorage.setItem(SESSION_KEY, "1");
    } catch {
      /* ignore storage errors */
    }
    window.setTimeout(() => {
      setVisible(false);
      onDone?.();
    }, 340);
  };

  useEffect(() => {
    if (!visible) return undefined;
    const t1 = window.setTimeout(() => setStep(1), 620);
    const t2 = window.setTimeout(() => setStep(2), 1280);
    const t3 = window.setTimeout(dismiss, 1980);
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      window.clearTimeout(t3);
    };
  }, [visible]);

  if (!visible) return null;

  const moment = MOMENTS[step] || MOMENTS[0];

  return (
    <div
      className={`wavy-splash${leaving ? " is-leaving" : ""} step-${step}`}
      role="status"
      aria-live="polite"
      aria-label="Opening Wayora"
      onClick={dismiss}
    >
      <div className="wavy-splash-ambient" aria-hidden="true" />
      <div className="wavy-splash-stage">
        <div className="wavy-splash-ripples" aria-hidden="true">
          <span className="r1" />
          <span className="r2" />
          <span className="r3" />
        </div>

        <div className="wavy-splash-sparkles" aria-hidden="true">
          <i className="sp s1" />
          <i className="sp s2" />
          <i className="sp s3" />
          <i className="sp s4" />
        </div>

        <div className={`wavy-splash-mascot step-${step}`}>
          <WavyDropMascot
            size={104}
            state={moment.state}
            fullBody
            withHalo
            holdingPin={step === 2}
          />
        </div>

        <div className="wavy-splash-brand">
          <span className="wavy-splash-wordmark">WAYORA</span>
          <p className="wavy-splash-caption">{moment.caption}</p>
          <span className="wavy-splash-sub">{moment.sub}</span>
        </div>

        <div className="wavy-splash-bar" aria-hidden="true">
          <span />
        </div>
      </div>
    </div>
  );
}

export function WavyRouteLoader({ state = "routing", size = 56 }) {
  return (
    <div className="wavy-route-loader" role="status" aria-label="Loading">
      <div className="wavy-route-loader-ring" aria-hidden="true" />
      <div className="wavy-route-loader-mascot">
        <WavyDropMascot size={size} state={state} fullBody withHalo />
      </div>
    </div>
  );
}

export default WavyAppSplash;
