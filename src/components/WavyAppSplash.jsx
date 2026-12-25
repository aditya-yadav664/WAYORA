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
    }, 260);
  };

  useEffect(() => {
    if (!visible) return undefined;
    const tDone = window.setTimeout(dismiss, 1450);
    return () => {
      window.clearTimeout(tDone);
    };
  }, [visible]);

  if (!visible) return null;

  return (
    <div
      className={`wavy-splash${leaving ? " is-leaving" : ""}`}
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
        </div>

        <div className="wavy-splash-mascot">
          <WavyDropMascot
            size={100}
            state="safe"
            fullBody
            withHalo={false}
            holdingPin
          />
        </div>

        <div className="wavy-splash-brand">
          <div style={{ display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 9 }}>
            <img
              src="/favicon.svg"
              alt=""
              width="26"
              height="26"
              style={{ borderRadius: 7, flexShrink: 0 }}
            />
            <span className="wavy-splash-wordmark">WAYORA</span>
          </div>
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
