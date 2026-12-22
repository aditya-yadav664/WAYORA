import React, { useId, useRef, useState } from "react";
import "./wavy-drop.css";

/**
 * WAYORA Multi-State Glowing Drop Mascot ("Wavy")
 * States supported across route search, safety scoring, live voice, acoustic metering, and alerts:
 * - idle / ready: gentle float, blinking eyes, glowing floor ripple ring
 * - searching / connecting: rotating radar sweep beam + dashed outer arc & radar blips
 * - safe / approved: celebratory raised arms, joyful smiling eyes, sparkles, glowing checkmark badge
 * - listening / hearing: serene attentive eyes + glowing dual equalizer bars
 * - thinking: dual counter-rotating orbital halo + bouncing thought bubbles + curious tilt
 * - routing: glowing dashed A→B route path with moving waypoint pin beacon
 * - analyzing: vertical laser scan sweep + pulsing corner scan brackets for safety/CCTV scoring
 * - comparing: alternating A/B floating cards weighing route choices beside Wavy
 * - weather: drifting sky-cyan cloudlet + falling raindrop streaks
 * - transit: horizontal transit track rail with speeding glowing pulse bead
 * - community: rising chat & heart pulse bubbles popping around Wavy
 * - hazard: pulsing amber-orange caution diamond + expanding warning shockwaves
 * - speaking: rhythmic cadence bob, open smiling mouth, radiating vocal ripples
 * - alert: amber beacon glow + pulsing caution diamond crest
 * - navigating: forward compass chevron aura for live turn-by-turn / live beacon
 * - acoustic: concentric dB soundscape rings during ambient spectrum measurement
 * - muted: calm dimmed sleep state
 */
export function WavyDropMascot({
  size = 24,
  state = "idle",
  fullBody = false,
  withHalo = false,
  holdingPin = false,
  className = "",
}) {
  const uid = useId().replace(/:/g, "");
  const [isHopping, setIsHopping] = useState(false);
  const hopTimerRef = useRef(null);
  const triggerPlayfulHop = () => {
    setIsHopping(true);
    if (hopTimerRef.current) window.clearTimeout(hopTimerRef.current);
    hopTimerRef.current = window.setTimeout(() => {
      setIsHopping(false);
      hopTimerRef.current = null;
    }, 640);
  };
  const gradId = `wavy-drop-body-${uid}`;
  const alertGradId = `wavy-drop-alert-${uid}`;
  const innerGlowId = `wavy-drop-glow-${uid}`;
  const specId = `wavy-drop-spec-${uid}`;
  const ringGradId = `wavy-drop-ring-${uid}`;
  const sweepGradId = `wavy-drop-sweep-${uid}`;

  const normState =
    state === "connecting"
      ? "searching"
      : state === "approved"
        ? "safe"
        : state === "hearing"
          ? "listening"
          : state || "idle";

  const isSearching = normState === "searching";
  const isSafe = normState === "safe";
  const isListening = normState === "listening";
  const isThinking = normState === "thinking";
  const isSpeaking = normState === "speaking";
  const isAlert = normState === "alert" || normState === "hazard";
  const isHazard = normState === "hazard";
  const isNavigating = normState === "navigating";
  const isAcoustic = normState === "acoustic";
  const isMuted = normState === "muted";
  const isRouting = normState === "routing";
  const isAnalyzing = normState === "analyzing";
  const isComparing = normState === "comparing";
  const isWeather = normState === "weather";
  const isTransit = normState === "transit";
  const isCommunity = normState === "community";
  const isCoolTint = isWeather || isTransit || isAnalyzing;

  const viewBox = fullBody ? "-38 -20 172 132" : "-12 -10 88 88";

  const activeGradient = isAlert
    ? `url(#${alertGradId})`
    : isCoolTint
      ? `url(#${innerGlowId}-cool)`
      : `url(#${gradId})`;

  const renderFullBodyOverlays = () => (
    <>
      {isSearching && (
        <g className="wavy-radar-fx" aria-hidden="true">
          <path
            className="wavy-radar-arc"
            d="M 48 6 A 46 46 0 0 1 94 52"
            stroke="rgba(197, 243, 106, 0.36)"
            strokeWidth="1.4"
            strokeDasharray="3 4"
            fill="none"
          />
          <path
            className="wavy-radar-arc"
            d="M 48 -10 A 62 62 0 0 1 110 52"
            stroke="rgba(163, 230, 53, 0.55)"
            strokeWidth="1.5"
            strokeDasharray="3 5"
            fill="none"
          />
          <path
            className="wavy-radar-arc"
            d="M 48 -20 A 72 72 0 0 1 120 52"
            stroke="rgba(56, 189, 248, 0.38)"
            strokeWidth="1.2"
            strokeDasharray="2 5"
            fill="none"
          />
          <circle cx="84" cy="18" r="2.6" fill="#c5f36a" className="wavy-radar-blip" />
          <circle cx="102" cy="34" r="2.4" fill="#4ade80" className="wavy-radar-blip is-d2" />
          <circle cx="64" cy="-6" r="2.8" fill="#d9f99d" className="wavy-radar-blip is-d3" />
          <g className="wavy-radar-sweep">
            <path
              d="M48 48 L36 -16 A65 65 0 0 1 106 14 Z"
              fill={`url(#${sweepGradId})`}
            />
            <line
              x1="48"
              y1="48"
              x2="106"
              y2="14"
              stroke="#c5f36a"
              strokeWidth="2"
              strokeLinecap="round"
            />
          </g>
        </g>
      )}

      {isSafe && (
        <g className="wavy-safe-fx" aria-hidden="true">
          {/* Glowing Checkmark Badge top-right */}
          <g className="wavy-safe-badge" transform="translate(76, 4)">
            <rect x="0" y="0" width="26" height="26" rx="8" fill="#16a34a" stroke="#c5f36a" strokeWidth="2" />
            <path
              d="M7 13.4 L11.4 17.6 L19.4 8.6"
              stroke="#f0fdf4"
              strokeWidth="2.8"
              strokeLinecap="round"
              strokeLinejoin="round"
              fill="none"
            />
          </g>
          {/* Sparkle bokeh stars */}
          <path className="wavy-sparkle is-s1" d="M6 26 L8.5 18 L11 26 L19 28.5 L11 31 L8.5 39 L6 31 L-2 28.5 Z" fill="#d9f99d" />
          <path className="wavy-sparkle is-s2" d="M98 52 L100 46 L102 52 L108 54 L102 56 L100 62 L98 56 L92 54 Z" fill="#4ade80" />
          <circle className="wavy-sparkle is-s3" cx="14" cy="70" r="2.8" fill="#c5f36a" />
          <circle className="wavy-sparkle is-s2" cx="-10" cy="48" r="2.1" fill="#86efac" />
          <circle className="wavy-sparkle is-s1" cx="86" cy="74" r="2.4" fill="#bef264" />
        </g>
      )}

      {isListening && (
        <g className="wavy-eq-fx" aria-hidden="true">
          {/* Left 5-Bar Equalizer Wave */}
          <rect className="wavy-eq-bar b1" x="-28" y="47" width="4" height="10" rx="2" fill="#4ade80" />
          <rect className="wavy-eq-bar b2" x="-20" y="39" width="4.2" height="26" rx="2.1" fill="#65e396" />
          <rect className="wavy-eq-bar b3" x="-12" y="31" width="4.4" height="42" rx="2.2" fill="#c5f36a" />
          <rect className="wavy-eq-bar b2" x="-4" y="37" width="4.2" height="30" rx="2.1" fill="#86efac" />
          <rect className="wavy-eq-bar b1" x="4" y="43" width="4" height="18" rx="2" fill="#34d399" />
          {/* Right 5-Bar Equalizer Wave */}
          <rect className="wavy-eq-bar b1" x="88" y="43" width="4" height="18" rx="2" fill="#34d399" />
          <rect className="wavy-eq-bar b2" x="96" y="37" width="4.2" height="30" rx="2.1" fill="#86efac" />
          <rect className="wavy-eq-bar b3" x="104" y="31" width="4.4" height="42" rx="2.2" fill="#c5f36a" />
          <rect className="wavy-eq-bar b2" x="112" y="39" width="4.2" height="26" rx="2.1" fill="#65e396" />
          <rect className="wavy-eq-bar b1" x="120" y="47" width="4" height="10" rx="2" fill="#4ade80" />
        </g>
      )}

      {isThinking && (
        <g className="wavy-think-fx-wrap" aria-hidden="true">
          <g className="wavy-think-fx">
            <circle cx="48" cy="50" r="46" stroke="rgba(56, 189, 248, 0.46)" strokeWidth="1.8" strokeDasharray="6 6" fill="none" />
            <circle cx="48" cy="4" r="4.2" fill="#38bdf8" />
            <circle cx="88" cy="70" r="3.4" fill="#c5f36a" />
            <circle cx="10" cy="68" r="3" fill="#60a5fa" />
          </g>
          <circle cx="48" cy="50" r="38" stroke="rgba(197, 243, 106, 0.28)" strokeWidth="1.3" strokeDasharray="3 7" fill="none" className="wavy-think-inner-ring" />
          {/* Floating thought cloud with bouncing dots */}
          <g className="wavy-thought-bubble" transform="translate(72, -12)">
            <circle cx="-4" cy="24" r="2.6" fill="#e0f2fe" opacity="0.88" />
            <circle cx="2" cy="18" r="3.6" fill="#e0f2fe" opacity="0.92" />
            <rect x="2" y="-3" width="32" height="17" rx="8.5" fill="rgba(14, 29, 38, 0.94)" stroke="#38bdf8" strokeWidth="1.6" />
            <circle className="wavy-tdot d1" cx="11" cy="5.5" r="2.3" fill="#38bdf8" />
            <circle className="wavy-tdot d2" cx="18" cy="5.5" r="2.3" fill="#c5f36a" />
            <circle className="wavy-tdot d3" cx="25" cy="5.5" r="2.3" fill="#4ade80" />
          </g>
        </g>
      )}

      {isRouting && (
        <g className="wavy-route-fx" aria-hidden="true">
          <path
            d="M-12 72 Q 16 14 48 14 T 108 30"
            stroke="rgba(197, 243, 106, 0.65)"
            strokeWidth="2.4"
            strokeDasharray="6 5"
            strokeLinecap="round"
            fill="none"
            className="wavy-route-dash"
          />
          <circle cx="-12" cy="72" r="4.5" fill="#38bdf8" stroke="#0c1c24" strokeWidth="1.5" />
          <g transform="translate(101, 16)">
            <path d="M7 0 C3.1 0 0 3.1 0 7 C0 12 7 18 7 18 C7 18 14 12 14 7 C14 3.1 10.9 0 7 0 Z" fill="#c5f36a" stroke="#0f231a" strokeWidth="1.4" />
            <circle cx="7" cy="7" r="2.4" fill="#0f231a" />
          </g>
          <circle className="wavy-route-beacon" cx="48" cy="14" r="4.4" fill="#fef08a" />
        </g>
      )}

      {isAnalyzing && (
        <g className="wavy-analyze-fx" aria-hidden="true">
          <path d="M12 24 V12 H24 M72 12 H84 V24 M84 74 V86 H72 M24 86 H12 V74" stroke="#38bdf8" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" fill="none" className="wavy-scan-brackets" />
          <line x1="14" y1="48" x2="82" y2="48" stroke="#c5f36a" strokeWidth="2.8" strokeLinecap="round" className="wavy-scan-beam" />
          <circle cx="88" cy="10" r="2.6" fill="#38bdf8" className="wavy-radar-blip" />
          <circle cx="8" cy="84" r="2.4" fill="#c5f36a" className="wavy-radar-blip is-d2" />
        </g>
      )}

      {isComparing && (
        <g className="wavy-compare-fx" aria-hidden="true">
          <g className="wavy-card-a" transform="translate(-14, 18)">
            <rect x="0" y="0" width="24" height="28" rx="6" fill="rgba(16, 36, 26, 0.94)" stroke="#c5f36a" strokeWidth="1.8" />
            <text x="12" y="19" textAnchor="middle" fill="#c5f36a" fontSize="13" fontWeight="800">A</text>
          </g>
          <g className="wavy-card-b" transform="translate(86, 18)">
            <rect x="0" y="0" width="24" height="28" rx="6" fill="rgba(14, 29, 38, 0.94)" stroke="#38bdf8" strokeWidth="1.8" />
            <text x="12" y="19" textAnchor="middle" fill="#7dd3fc" fontSize="13" fontWeight="800">B</text>
          </g>
        </g>
      )}

      {isWeather && (
        <g className="wavy-weather-fx" aria-hidden="true">
          <g className="wavy-cloud" transform="translate(66, -6)">
            <path d="M10 18 H34 A8 8 0 0 0 32 2 A11 11 0 0 0 12 4 A7 7 0 0 0 10 18 Z" fill="#bae6fd" stroke="#38bdf8" strokeWidth="1.4" />
          </g>
          <line className="wavy-raindrop r1" x1="78" y1="18" x2="74" y2="28" stroke="#38bdf8" strokeWidth="2.2" strokeLinecap="round" />
          <line className="wavy-raindrop r2" x1="88" y1="19" x2="84" y2="29" stroke="#7dd3fc" strokeWidth="2.2" strokeLinecap="round" />
          <line className="wavy-raindrop r3" x1="98" y1="17" x2="94" y2="27" stroke="#38bdf8" strokeWidth="2.2" strokeLinecap="round" />
        </g>
      )}

      {isTransit && (
        <g className="wavy-transit-fx" aria-hidden="true">
          <line x1="-10" y1="78" x2="106" y2="78" stroke="rgba(56, 189, 248, 0.45)" strokeWidth="3" strokeLinecap="round" strokeDasharray="8 6" className="wavy-track-line" />
          <circle className="wavy-transit-runner" cx="-6" cy="78" r="5" fill="#38bdf8" stroke="#e0f2fe" strokeWidth="1.5" />
          <g transform="translate(76, 4)" className="wavy-safe-badge">
            <rect x="0" y="0" width="24" height="20" rx="5" fill="#0284c7" stroke="#bae6fd" strokeWidth="1.6" />
            <rect x="4" y="4" width="16" height="7" rx="2" fill="#e0f2fe" />
            <circle cx="7" cy="15" r="1.8" fill="#c5f36a" />
            <circle cx="17" cy="15" r="1.8" fill="#c5f36a" />
          </g>
        </g>
      )}

      {isCommunity && (
        <g className="wavy-community-fx" aria-hidden="true">
          <g className="wavy-chat-pop c1" transform="translate(-14, 14)">
            <rect x="0" y="0" width="26" height="18" rx="7" fill="rgba(16, 42, 26, 0.94)" stroke="#86efac" strokeWidth="1.6" />
            <line x1="6" y1="7" x2="20" y2="7" stroke="#c5f36a" strokeWidth="2" strokeLinecap="round" />
            <line x1="6" y1="12" x2="15" y2="12" stroke="#86efac" strokeWidth="2" strokeLinecap="round" />
          </g>
          <g className="wavy-chat-pop c2" transform="translate(84, 8)">
            <circle cx="11" cy="11" r="11" fill="#16a34a" stroke="#d9f99d" strokeWidth="1.6" />
            <path d="M6.5 11.5 L9.8 14.5 L15.8 7.8" stroke="#fff" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" fill="none" />
          </g>
          <circle className="wavy-sparkle is-s1" cx="98" cy="48" r="3" fill="#c5f36a" />
          <circle className="wavy-sparkle is-s2" cx="-4" cy="54" r="2.6" fill="#4ade80" />
        </g>
      )}

      {isSpeaking && (
        <g className="wavy-speak-fx" aria-hidden="true">
          <path d="M84 36 Q94 50 84 64" stroke="#c5f36a" strokeWidth="2.6" strokeLinecap="round" fill="none" className="wavy-speak-arc a1" />
          <path d="M94 27 Q108 50 94 73" stroke="#34d399" strokeWidth="2.4" strokeLinecap="round" fill="none" className="wavy-speak-arc a2" />
          <path d="M12 36 Q2 50 12 64" stroke="#c5f36a" strokeWidth="2.6" strokeLinecap="round" fill="none" className="wavy-speak-arc a1" />
          <path d="M2 27 Q-12 50 2 73" stroke="#34d399" strokeWidth="2.4" strokeLinecap="round" fill="none" className="wavy-speak-arc a2" />
        </g>
      )}

      {isAlert && (
        <g className="wavy-alert-fx" aria-hidden="true">
          {isHazard && (
            <>
              <circle className="wavy-hazard-wave w1" cx="48" cy="52" r="40" stroke="rgba(251, 146, 60, 0.72)" strokeWidth="2.2" fill="none" />
              <circle className="wavy-hazard-wave w2" cx="48" cy="52" r="52" stroke="rgba(245, 158, 11, 0.55)" strokeWidth="1.6" fill="none" />
            </>
          )}
          <g className="wavy-alert-badge" transform="translate(74, 4)">
            <polygon points="12,1 23,21 1,21" fill="#f59e0b" stroke="#fef3c7" strokeWidth="1.5" strokeLinejoin="round" />
            <line x1="12" y1="7" x2="12" y2="13.5" stroke="#181207" strokeWidth="2.4" strokeLinecap="round" />
            <circle cx="12" cy="17.2" r="1.4" fill="#181207" />
          </g>
        </g>
      )}

      {isNavigating && (
        <g className="wavy-nav-fx" aria-hidden="true">
          <circle cx="48" cy="52" r="46" stroke="rgba(56, 189, 248, 0.5)" strokeWidth="1.8" strokeDasharray="5 5" fill="none" />
          <path d="M39 0 L48 -9 L57 0" stroke="#c5f36a" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" fill="none" />
        </g>
      )}

      {isAcoustic && (
        <g className="wavy-acoustic-fx" aria-hidden="true">
          <circle className="wavy-ac-ring r1" cx="48" cy="52" r="42" stroke="#38bdf8" strokeWidth="2" fill="none" />
          <circle className="wavy-ac-ring r2" cx="48" cy="52" r="54" stroke="#c5f36a" strokeWidth="1.6" fill="none" />
        </g>
      )}
    </>
  );

  const renderBadgeOverlays = () => (
    <>
      {isSearching && (
        <g className="wavy-radar-fx" aria-hidden="true">
          <g className="wavy-radar-sweep-badge">
            <path d="M32 34 L10 6 A28 28 0 0 1 38 4 Z" fill={`url(#${sweepGradId})`} />
            <line x1="32" y1="34" x2="32" y2="4" stroke="#c5f36a" strokeWidth="1.5" strokeLinecap="round" />
          </g>
        </g>
      )}

      {isSafe && (
        <g className="wavy-safe-badge" transform="translate(46, 2)" aria-hidden="true">
          <rect x="0" y="0" width="18" height="18" rx="6" fill="#16a34a" stroke="#c5f36a" strokeWidth="1.5" />
          <path d="M4.8 9.2 L8 12.2 L13.4 6" stroke="#f0fdf4" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" fill="none" />
        </g>
      )}

      {isListening && (
        <g className="wavy-eq-fx" aria-hidden="true">
          <rect className="wavy-eq-bar b1" x="-5" y="29" width="3" height="11" rx="1.5" fill="#65e396" />
          <rect className="wavy-eq-bar b2" x="0" y="24" width="3" height="20" rx="1.5" fill="#c5f36a" />
          <rect className="wavy-eq-bar b2" x="61" y="24" width="3" height="20" rx="1.5" fill="#c5f36a" />
          <rect className="wavy-eq-bar b1" x="66" y="29" width="3" height="11" rx="1.5" fill="#65e396" />
        </g>
      )}

      {isThinking && (
        <g className="wavy-think-fx" aria-hidden="true">
          <circle cx="32" cy="34" r="29" stroke="rgba(56, 189, 248, 0.52)" strokeWidth="1.6" strokeDasharray="5 5" fill="none" />
          <circle cx="32" cy="5" r="3" fill="#38bdf8" />
          <circle cx="57" cy="48" r="2.2" fill="#c5f36a" />
        </g>
      )}

      {isRouting && (
        <g className="wavy-route-fx" aria-hidden="true">
          <circle cx="32" cy="34" r="29" stroke="rgba(197, 243, 106, 0.6)" strokeWidth="1.7" strokeDasharray="6 4" fill="none" className="wavy-route-dash" />
          <circle cx="54" cy="14" r="3.4" fill="#c5f36a" className="wavy-radar-blip" />
        </g>
      )}

      {isAnalyzing && (
        <g className="wavy-analyze-fx" aria-hidden="true">
          <path d="M6 16 V6 H16 M48 6 H58 V16 M58 52 V62 H48 M16 62 H6 V52" stroke="#38bdf8" strokeWidth="1.9" strokeLinecap="round" fill="none" className="wavy-scan-brackets" />
          <line x1="8" y1="34" x2="56" y2="34" stroke="#c5f36a" strokeWidth="2.1" strokeLinecap="round" className="wavy-scan-beam-sm" />
        </g>
      )}

      {isComparing && (
        <g className="wavy-compare-fx" aria-hidden="true">
          <circle cx="6" cy="24" r="6" fill="#10241a" stroke="#c5f36a" strokeWidth="1.5" className="wavy-card-a" />
          <circle cx="58" cy="24" r="6" fill="#0e1d26" stroke="#38bdf8" strokeWidth="1.5" className="wavy-card-b" />
        </g>
      )}

      {isWeather && (
        <g className="wavy-weather-fx" aria-hidden="true">
          <line className="wavy-raindrop r1" x1="12" y1="10" x2="9" y2="18" stroke="#38bdf8" strokeWidth="2" strokeLinecap="round" />
          <line className="wavy-raindrop r2" x1="54" y1="12" x2="51" y2="20" stroke="#7dd3fc" strokeWidth="2" strokeLinecap="round" />
        </g>
      )}

      {isTransit && (
        <g className="wavy-transit-fx" aria-hidden="true">
          <circle cx="32" cy="34" r="28" stroke="rgba(56, 189, 248, 0.55)" strokeWidth="1.6" strokeDasharray="7 5" fill="none" className="wavy-think-fx" />
          <circle cx="52" cy="14" r="3" fill="#38bdf8" className="wavy-radar-blip" />
        </g>
      )}

      {isCommunity && (
        <g className="wavy-community-fx" aria-hidden="true">
          <circle className="wavy-sparkle is-s1" cx="6" cy="16" r="3" fill="#c5f36a" />
          <circle className="wavy-sparkle is-s2" cx="58" cy="14" r="3.4" fill="#4ade80" />
        </g>
      )}

      {isSpeaking && (
        <g className="wavy-speak-fx" aria-hidden="true">
          <path d="M56 26 Q62 34 56 42" stroke="#c5f36a" strokeWidth="2" strokeLinecap="round" fill="none" className="wavy-speak-arc a1" />
          <path d="M8 26 Q2 34 8 42" stroke="#c5f36a" strokeWidth="2" strokeLinecap="round" fill="none" className="wavy-speak-arc a1" />
        </g>
      )}

      {isAlert && (
        <g className="wavy-alert-badge" transform="translate(46, 2)" aria-hidden="true">
          <polygon points="9,1 17,15 1,15" fill="#f59e0b" stroke="#fef3c7" strokeWidth="1.2" strokeLinejoin="round" />
          <line x1="9" y1="5.5" x2="9" y2="10" stroke="#181207" strokeWidth="1.8" strokeLinecap="round" />
          <circle cx="9" cy="12.5" r="1" fill="#181207" />
        </g>
      )}

      {isNavigating && (
        <g className="wavy-nav-fx" aria-hidden="true">
          <circle cx="32" cy="34" r="28" stroke="rgba(56, 189, 248, 0.55)" strokeWidth="1.5" strokeDasharray="4 4" fill="none" />
          <path d="M27 3 L32 -2 L37 3" stroke="#c5f36a" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" fill="none" />
        </g>
      )}

      {isAcoustic && (
        <g className="wavy-acoustic-fx" aria-hidden="true">
          <circle className="wavy-ac-ring r1" cx="32" cy="34" r="26" stroke="#38bdf8" strokeWidth="1.6" fill="none" />
          <circle className="wavy-ac-ring r2" cx="32" cy="34" r="32" stroke="#c5f36a" strokeWidth="1.2" fill="none" />
        </g>
      )}
    </>
  );

  return (
    <svg
      width={size}
      height={fullBody ? Math.round(size * 1.04) : size}
      viewBox={viewBox}
      fill="none"
      className={`wavy-drop-svg is-${normState} ${fullBody ? "is-full" : ""} ${isHopping ? "is-hopping" : ""} ${className}`}
      onPointerDown={triggerPlayfulHop}
      aria-hidden="true"
    >
      <defs>
        <radialGradient id={innerGlowId} cx="50%" cy="46%" r="54%">
          <stop offset="0%" stopColor={isAlert ? "#fbbf24" : "#d9ff66"} stopOpacity="0.48" />
          <stop offset="60%" stopColor={isAlert ? "#f59e0b" : "#4ade80"} stopOpacity="0.16" />
          <stop offset="100%" stopColor="#10b981" stopOpacity="0" />
        </radialGradient>

        <linearGradient id={gradId} x1="20%" y1="8%" x2="82%" y2="94%">
          <stop offset="0%" stopColor="#ecff91" />
          <stop offset="46%" stopColor="#b8f560" />
          <stop offset="82%" stopColor="#65e396" />
          <stop offset="100%" stopColor="#34d399" />
        </linearGradient>

        <linearGradient id={alertGradId} x1="20%" y1="8%" x2="82%" y2="94%">
          <stop offset="0%" stopColor="#fef08a" />
          <stop offset="50%" stopColor="#facc15" />
          <stop offset="100%" stopColor="#f59e0b" />
        </linearGradient>

        <linearGradient id={`${innerGlowId}-cool`} x1="20%" y1="8%" x2="82%" y2="94%">
          <stop offset="0%" stopColor="#e0f2fe" />
          <stop offset="44%" stopColor="#7dd3fc" />
          <stop offset="82%" stopColor="#34d399" />
          <stop offset="100%" stopColor="#10b981" />
        </linearGradient>

        <radialGradient id={specId} cx="36%" cy="32%" r="40%">
          <stop offset="0%" stopColor="#ffffff" stopOpacity="0.72" />
          <stop offset="55%" stopColor="#ffffff" stopOpacity="0.16" />
          <stop offset="100%" stopColor="#ffffff" stopOpacity="0" />
        </radialGradient>

        <linearGradient id={ringGradId} x1="0%" y1="0%" x2="100%" y2="0%">
          <stop offset="0%" stopColor="#84cc16" stopOpacity="0.2" />
          <stop offset="50%" stopColor="#c5f36a" stopOpacity="0.95" />
          <stop offset="100%" stopColor="#34d399" stopOpacity="0.2" />
        </linearGradient>

        <linearGradient id={sweepGradId} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#c5f36a" stopOpacity="0.45" />
          <stop offset="100%" stopColor="#34d399" stopOpacity="0.02" />
        </linearGradient>
      </defs>

      {fullBody ? (
        <g>
          {renderFullBodyOverlays()}

          {/* Glowing Base Halo Ring */}
          {(withHalo || normState !== "idle") && (
            <ellipse
              className="wavy-drop-halo"
              cx="48"
              cy="89"
              rx="30"
              ry="7.5"
              fill={
                isThinking || isAcoustic
                  ? "rgba(56,189,248,0.14)"
                  : isAlert
                    ? "rgba(245,158,11,0.18)"
                    : "rgba(197,243,106,0.14)"
              }
              stroke={
                isThinking || isAcoustic
                  ? "#38bdf8"
                  : isAlert
                    ? "#fbbf24"
                    : `url(#${ringGradId})`
              }
              strokeWidth="2.2"
            />
          )}

          <circle cx="48" cy="50" r="42" fill={`url(#${innerGlowId})`} />

          {/* Tiny cute animated feet */}
          <ellipse className="wavy-foot-l" cx="40" cy="84" rx="5.2" ry="3.6" fill={isAlert ? "#d97706" : "#46be7d"} />
          <ellipse className="wavy-foot-r" cx="56" cy="84" rx="5.2" ry="3.6" fill={isAlert ? "#b45309" : "#3bb174"} />

          <g className="wavy-character-rig">
          {/* Left stubby arm */}
          <path
            className="wavy-drop-arm-l"
            d="M25 56 C17 51 15 44 19.5 41.5 C23.5 39.2 27 44.5 28.5 50.5 Z"
            fill={isAlert ? "#fde047" : "#9ae86a"}
          />

          {/* Right stubby arm */}
          {holdingPin ? (
            <g className="wavy-pin-wave">
              <path
                d="M68 54 C76 50 79 44 75.5 41 C72 38.2 68 43 66 49 Z"
                fill="#5fd68c"
              />
              <g transform="translate(65, 22)">
                <path
                  d="M12 0 C5.6 0 0.5 5.1 0.5 11.4 C0.5 19.4 10.6 28.6 11.4 29.4 C11.8 29.7 12.2 29.7 12.6 29.4 C13.4 28.6 23.5 19.4 23.5 11.4 C23.5 5.1 18.4 0 12 0 Z"
                  fill="#c5f36a"
                  stroke="#0f231a"
                  strokeWidth="1.6"
                />
                <circle cx="12" cy="11.2" r="4.2" fill="#0d2219" />
              </g>
            </g>
          ) : (
            <path
              className="wavy-drop-arm-r"
              d="M70 53 C77.5 46 79 38.5 74.5 36.2 C70.5 34.2 66.5 40 65.5 47 Z"
              fill={isAlert ? "#facc15" : "#62db8e"}
            />
          )}

          {/* Main Plump Teardrop Body */}
          <path
            className="wavy-drop-body"
            d="M48 11 C48 11 73 39.5 73 59 C73 74.2 62 84.5 48 84.5 C34 84.5 23 74.2 23 59 C23 39.5 48 11 48 11 Z"
            fill={activeGradient}
            stroke={isAlert ? "rgba(254, 240, 138, 0.85)" : "rgba(241, 255, 198, 0.72)"}
            strokeWidth="1.5"
          />

          {/* Specular Gloss Highlight */}
          <ellipse
            className="wavy-drop-gloss"
            cx="37"
            cy="44"
            rx="7"
            ry="13"
            transform="rotate(-18 37 44)"
            fill={`url(#${specId})`}
          />

          {/* Cute Rosy Cheeks */}
          <ellipse className="wavy-cheek" cx="33" cy="60.5" rx="3.4" ry="2.1" fill="rgba(255, 148, 130, 0.34)" />
          <ellipse className="wavy-cheek" cx="63" cy="60.5" rx="3.4" ry="2.1" fill="rgba(255, 148, 130, 0.34)" />

          {/* Expressive Eyes by State */}
          {isSafe || isCommunity ? (
            <>
              <path d="M35.5 55 Q39.5 49.5 43.5 55" stroke="#0d1b16" strokeWidth="2.5" strokeLinecap="round" fill="none" />
              <path d="M52.5 55 Q56.5 49.5 60.5 55" stroke="#0d1b16" strokeWidth="2.5" strokeLinecap="round" fill="none" />
            </>
          ) : isListening ? (
            <>
              <path d="M35.5 54 Q39.5 57.5 43.5 54" stroke="#0d1b16" strokeWidth="2.4" strokeLinecap="round" fill="none" />
              <path d="M52.5 54 Q56.5 57.5 60.5 54" stroke="#0d1b16" strokeWidth="2.4" strokeLinecap="round" fill="none" />
            </>
          ) : (
            <>
              <g className={`wavy-eye ${isThinking || isComparing ? "is-glancing" : "is-curious"}`}>
                <ellipse cx="39.5" cy="54" rx="4" ry="5.1" fill="#0d1b16" />
                <circle cx="38.2" cy="52" r="1.55" fill="#ffffff" />
                <circle cx="40.8" cy="55.6" r="0.85" fill="rgba(255,255,255,0.75)" />
              </g>
              <g className={`wavy-eye ${isThinking || isComparing ? "is-glancing" : "is-curious"}`}>
                <ellipse cx="56.5" cy="54" rx="4" ry="5.1" fill="#0d1b16" />
                <circle cx="55.2" cy="52" r="1.55" fill="#ffffff" />
                <circle cx="57.8" cy="55.6" r="0.85" fill="rgba(255,255,255,0.75)" />
              </g>
            </>
          )}

          {/* Expressive Mouth */}
          {isSpeaking || isSafe ? (
            <path
              className={isSpeaking ? "wavy-mouth-talk" : undefined}
              d="M44 61.5 Q48 67.5 52 61.5 Q48 63 44 61.5 Z"
              fill="#0d1b16"
              stroke="#0d1b16"
              strokeWidth="1.3"
              strokeLinejoin="round"
            />
          ) : isMuted ? (
            <line x1="44.5" y1="62.5" x2="51.5" y2="62.5" stroke="#0d1b16" strokeWidth="2.1" strokeLinecap="round" />
          ) : isThinking || isAlert ? (
            <circle cx="48" cy="62.5" r="2.2" fill="#0d1b16" />
          ) : (
            <path d="M44 61 Q48 65.2 52 61" stroke="#0d1b16" strokeWidth="2.1" strokeLinecap="round" fill="none" />
          )}
          </g>
        </g>
      ) : (
        <g>
          {withHalo && <circle cx="32" cy="36" r="29" fill={`url(#${innerGlowId})`} />}
          {renderBadgeOverlays()}

          {/* Cute side nubs */}
          <ellipse cx="14.5" cy="40.5" rx="3.4" ry="4.4" transform="rotate(-24 14.5 40.5)" fill={isAlert ? "#fde047" : "#8ce473"} className="wavy-drop-arm-l" />
          <ellipse cx="49.5" cy="40.5" rx="3.4" ry="4.4" transform="rotate(24 49.5 40.5)" fill={isAlert ? "#facc15" : "#5ad891"} className="wavy-drop-arm-r" />

          {/* Plump Teardrop Shape */}
          <path
            className="wavy-drop-body"
            d="M32 6 C32 6 51.5 27.5 51.5 42.5 C51.5 54 43 62 32 62 C21 62 12.5 54 12.5 42.5 C12.5 27.5 32 6 32 6 Z"
            fill={activeGradient}
            stroke={isAlert ? "rgba(254, 240, 138, 0.9)" : "rgba(238, 255, 192, 0.78)"}
            strokeWidth="1.6"
          />

          <ellipse
            cx="23.5"
            cy="31"
            rx="5.4"
            ry="10.2"
            transform="rotate(-20 23.5 31)"
            fill={`url(#${specId})`}
          />

          <ellipse cx="20.5" cy="44" rx="2.6" ry="1.7" fill="rgba(255, 144, 128, 0.34)" />
          <ellipse cx="43.5" cy="44" rx="2.6" ry="1.7" fill="rgba(255, 144, 128, 0.34)" />

          {isSafe ? (
            <>
              <path d="M22.2 39.2 Q25.2 35 28.2 39.2" stroke="#0d1b16" strokeWidth="2.1" strokeLinecap="round" fill="none" />
              <path d="M35.8 39.2 Q38.8 35 41.8 39.2" stroke="#0d1b16" strokeWidth="2.1" strokeLinecap="round" fill="none" />
            </>
          ) : isListening ? (
            <>
              <path d="M22.2 38.5 Q25.2 41.2 28.2 38.5" stroke="#0d1b16" strokeWidth="2" strokeLinecap="round" fill="none" />
              <path d="M35.8 38.5 Q38.8 41.2 41.8 38.5" stroke="#0d1b16" strokeWidth="2" strokeLinecap="round" fill="none" />
            </>
          ) : (
            <>
              <g className="wavy-eye">
                <ellipse cx="25.2" cy="38.5" rx="3.2" ry="4.2" fill="#0d1b16" />
                <circle cx="24.2" cy="36.9" r="1.35" fill="#ffffff" />
                <circle cx="26.2" cy="39.8" r="0.7" fill="rgba(255,255,255,0.72)" />
              </g>
              <g className="wavy-eye">
                <ellipse cx="38.8" cy="38.5" rx="3.2" ry="4.2" fill="#0d1b16" />
                <circle cx="37.8" cy="36.9" r="1.35" fill="#ffffff" />
                <circle cx="39.8" cy="39.8" r="0.7" fill="rgba(255,255,255,0.72)" />
              </g>
            </>
          )}

          {isSpeaking || isSafe ? (
            <path
              d="M28.6 45 Q32 50 35.4 45 Q32 46.5 28.6 45 Z"
              fill="#0d1b16"
              stroke="#0d1b16"
              strokeWidth="1.2"
              strokeLinejoin="round"
            />
          ) : isMuted ? (
            <line x1="29" y1="45.8" x2="35" y2="45.8" stroke="#0d1b16" strokeWidth="1.9" strokeLinecap="round" />
          ) : isThinking || isAlert ? (
            <circle cx="32" cy="45.8" r="1.9" fill="#0d1b16" />
          ) : (
            <path d="M28.6 44.6 Q32 48.2 35.4 44.6" stroke="#0d1b16" strokeWidth="1.9" strokeLinecap="round" fill="none" />
          )}
        </g>
      )}
    </svg>
  );
}

export default WavyDropMascot;
