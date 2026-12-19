import React, { useId, useState } from "react";
import "./wavy-drop.css";

/**
 * WAYORA Cute Glowing Drop Mascot ("Wavy")
 * Matches the lime-to-mint luminescent teardrop character with glossy eyes,
 * stubby arms/feet (optional full-body), sonar/thinking/alert/happy reactions,
 * and glowing pulse ring.
 */
export function WavyDropMascot({
  size = 24,
  state = "idle",
  fullBody = false,
  withHalo = false,
  holdingPin = false,
  interactive = false,
  onTap,
  className = "",
}) {
  const uid = useId().replace(/:/g, "");
  const gradId = `wavy-drop-body-${uid}`;
  const innerGlowId = `wavy-drop-glow-${uid}`;
  const specId = `wavy-drop-spec-${uid}`;
  const ringGradId = `wavy-drop-ring-${uid}`;
  const [tapHappy, setTapHappy] = useState(false);

  const effectiveState = tapHappy ? "happy" : state;
  const active =
    effectiveState === "listening" ||
    effectiveState === "hearing" ||
    effectiveState === "speaking" ||
    effectiveState === "thinking" ||
    effectiveState === "happy" ||
    effectiveState === "alert";
  const isSpeaking = effectiveState === "speaking";
  const isListening = effectiveState === "listening" || effectiveState === "hearing";
  const isThinking = effectiveState === "thinking";
  const isHappy = effectiveState === "happy";
  const isAlert = effectiveState === "alert";
  const isMuted = effectiveState === "muted";

  const viewBox = fullBody ? "0 0 96 104" : "0 0 64 68";

  const handleClick = interactive
    ? () => {
        setTapHappy(true);
        window.setTimeout(() => setTapHappy(false), 1200);
        onTap?.();
      }
    : undefined;

  return (
    <svg
      width={size}
      height={fullBody ? Math.round(size * 1.08) : size}
      viewBox={viewBox}
      fill="none"
      onClick={handleClick}
      className={`wavy-drop-svg ${active ? `is-${effectiveState}` : ""} ${isMuted ? "is-muted" : ""} ${fullBody ? "is-full" : ""} ${interactive ? "is-interactive" : ""} ${className}`}
      aria-hidden={interactive ? undefined : "true"}
    >
      <defs>
        <radialGradient id={innerGlowId} cx="50%" cy="46%" r="54%">
          <stop offset="0%" stopColor={isAlert ? "#fb7185" : "#d9ff66"} stopOpacity="0.52" />
          <stop offset="60%" stopColor={isAlert ? "#f97316" : "#4ade80"} stopOpacity="0.18" />
          <stop offset="100%" stopColor={isAlert ? "#ef4444" : "#10b981"} stopOpacity="0" />
        </radialGradient>

        <linearGradient id={gradId} x1="20%" y1="8%" x2="82%" y2="94%">
          <stop offset="0%" stopColor={isAlert ? "#fde047" : "#ecff91"} />
          <stop offset="46%" stopColor={isAlert ? "#fb923c" : "#b8f560"} />
          <stop offset="82%" stopColor={isAlert ? "#f87171" : "#65e396"} />
          <stop offset="100%" stopColor={isAlert ? "#ef4444" : "#34d399"} />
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
      </defs>

      {fullBody ? (
        <g>
          {/* Glowing Base Halo Ring */}
          {(withHalo || active) && (
            <ellipse
              className="wavy-drop-halo"
              cx="48"
              cy="89"
              rx="30"
              ry="7.5"
              fill={isThinking ? "rgba(56,189,248,0.12)" : "rgba(197,243,106,0.14)"}
              stroke={isThinking ? "#38bdf8" : `url(#${ringGradId})`}
              strokeWidth="2.2"
            />
          )}

          {/* Soft ambient aura & sonar/sparkles */}
          <circle cx="48" cy="50" r="42" fill={`url(#${innerGlowId})`} />
          {(isListening || isAlert) && (
            <>
              <circle
                className="wavy-drop-ripple"
                cx="48"
                cy="52"
                r="34"
                stroke={isAlert ? "#f87171" : "#c5f36a"}
                strokeWidth="1.6"
                fill="none"
              />
              <circle
                className="wavy-drop-ripple wavy-drop-ripple--delay"
                cx="48"
                cy="52"
                r="34"
                stroke={isAlert ? "#fb923c" : "#34d399"}
                strokeWidth="1.4"
                fill="none"
              />
            </>
          )}
          <path
            className="wavy-drop-sparkle"
            d="M17 24 L18.5 28 L22.5 29.5 L18.5 31 L17 35 L15.5 31 L11.5 29.5 L15.5 28 Z"
            fill="#d9ff66"
          />
          <path
            className="wavy-drop-sparkle wavy-drop-sparkle--b"
            d="M78 21 L79.2 24 L82.2 25.2 L79.2 26.4 L78 29.4 L76.8 26.4 L73.8 25.2 L76.8 24 Z"
            fill="#6ee7b7"
          />

          {/* Tiny cute feet */}
          <ellipse cx="40" cy="84" rx="5.2" ry="3.6" fill="#46be7d" />
          <ellipse cx="56" cy="84" rx="5.2" ry="3.6" fill="#3bb174" />

          {/* Left stubby arm (raised playfully) */}
          <path
            className="wavy-drop-arm-l"
            d="M25 56 C17 51 15 44 19.5 41.5 C23.5 39.2 27 44.5 28.5 50.5 Z"
            fill="#9ae86a"
          />

          {/* Right stubby arm (either waving or holding location pin) */}
          {holdingPin ? (
            <g>
              <path
                d="M68 54 C76 50 79 44 75.5 41 C72 38.2 68 43 66 49 Z"
                fill="#5fd68c"
              />
              {/* Cute Location Pin */}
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
              fill="#62db8e"
            />
          )}

          {/* Main Plump Teardrop Body */}
          <path
            className="wavy-drop-body"
            d="M48 11 C48 11 73 39.5 73 59 C73 74.2 62 84.5 48 84.5 C34 84.5 23 74.2 23 59 C23 39.5 48 11 48 11 Z"
            fill={`url(#${gradId})`}
            stroke="rgba(241, 255, 198, 0.72)"
            strokeWidth="1.5"
          />

          {/* Specular Gloss Highlight */}
          <ellipse
            cx="37"
            cy="44"
            rx="7"
            ry="13"
            transform="rotate(-18 37 44)"
            fill={`url(#${specId})`}
          />

          {/* Cute Rosy Cheeks */}
          <ellipse cx="33" cy="60.5" rx="3.4" ry="2.1" fill="rgba(255, 148, 130, 0.34)" />
          <ellipse cx="63" cy="60.5" rx="3.4" ry="2.1" fill="rgba(255, 148, 130, 0.34)" />

          {/* Kawaii Eyes with Sparkle Catchlights */}
          <g className="wavy-eye">
            <ellipse cx="39.5" cy="54" rx="4" ry="5.1" fill="#0d1b16" />
            <circle cx="38.2" cy="52" r="1.55" fill="#ffffff" />
            <circle cx="40.8" cy="55.6" r="0.85" fill="rgba(255,255,255,0.75)" />
          </g>
          <g className="wavy-eye">
            <ellipse cx="56.5" cy="54" rx="4" ry="5.1" fill="#0d1b16" />
            <circle cx="55.2" cy="52" r="1.55" fill="#ffffff" />
            <circle cx="57.8" cy="55.6" r="0.85" fill="rgba(255,255,255,0.75)" />
          </g>

          {/* Expressive Mouth */}
          {isSpeaking ? (
            <path
              className="wavy-drop-mouth-talk"
              d="M44 61.5 Q48 67.5 52 61.5 Q48 63 44 61.5 Z"
              fill="#0d1b16"
              stroke="#0d1b16"
              strokeWidth="1.3"
              strokeLinejoin="round"
            />
          ) : isHappy ? (
            <path
              d="M43 60.5 Q48 67.2 53 60.5 Z"
              fill="#0d1b16"
              stroke="#0d1b16"
              strokeWidth="1.3"
              strokeLinejoin="round"
            />
          ) : isMuted ? (
            <line
              x1="44.5"
              y1="62.5"
              x2="51.5"
              y2="62.5"
              stroke="#0d1b16"
              strokeWidth="2.1"
              strokeLinecap="round"
            />
          ) : isThinking ? (
            <circle cx="48" cy="62.5" r="2.1" fill="#0d1b16" />
          ) : (
            <path
              d="M44 61 Q48 65.2 52 61"
              stroke="#0d1b16"
              strokeWidth="2.1"
              strokeLinecap="round"
              fill="none"
            />
          )}
        </g>
      ) : (
        <g>
          {withHalo && (
            <circle cx="32" cy="36" r="29" fill={`url(#${innerGlowId})`} />
          )}
          {/* Subtle cute side nubs for compact badge */}
          <ellipse cx="14.5" cy="40.5" rx="3.4" ry="4.4" transform="rotate(-24 14.5 40.5)" fill="#8ce473" />
          <ellipse cx="49.5" cy="40.5" rx="3.4" ry="4.4" transform="rotate(24 49.5 40.5)" fill="#5ad891" />

          {/* Plump Teardrop Shape */}
          <path
            className="wavy-drop-body"
            d="M32 6 C32 6 51.5 27.5 51.5 42.5 C51.5 54 43 62 32 62 C21 62 12.5 54 12.5 42.5 C12.5 27.5 32 6 32 6 Z"
            fill={`url(#${gradId})`}
            stroke="rgba(238, 255, 192, 0.78)"
            strokeWidth="1.6"
          />

          {/* Top-left gloss highlight */}
          <ellipse
            cx="23.5"
            cy="31"
            rx="5.4"
            ry="10.2"
            transform="rotate(-20 23.5 31)"
            fill={`url(#${specId})`}
          />

          {/* Cheek blush */}
          <ellipse cx="20.5" cy="44" rx="2.6" ry="1.7" fill="rgba(255, 144, 128, 0.34)" />
          <ellipse cx="43.5" cy="44" rx="2.6" ry="1.7" fill="rgba(255, 144, 128, 0.34)" />

          {/* Glossy eyes + sparkles */}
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

          {/* Mouth */}
          {isSpeaking ? (
            <path
              className="wavy-drop-mouth-talk"
              d="M28.6 45 Q32 50 35.4 45 Q32 46.5 28.6 45 Z"
              fill="#0d1b16"
              stroke="#0d1b16"
              strokeWidth="1.2"
              strokeLinejoin="round"
            />
          ) : isHappy ? (
            <path
              d="M28 44.2 Q32 49.8 36 44.2 Z"
              fill="#0d1b16"
              stroke="#0d1b16"
              strokeWidth="1.2"
              strokeLinejoin="round"
            />
          ) : isMuted ? (
            <line
              x1="29"
              y1="45.8"
              x2="35"
              y2="45.8"
              stroke="#0d1b16"
              strokeWidth="1.9"
              strokeLinecap="round"
            />
          ) : isThinking ? (
            <circle cx="32" cy="45.8" r="1.8" fill="#0d1b16" />
          ) : (
            <path
              d="M28.6 44.6 Q32 48.2 35.4 44.6"
              stroke="#0d1b16"
              strokeWidth="1.9"
              strokeLinecap="round"
              fill="none"
            />
          )}
        </g>
      )}
    </svg>
  );
}

export default WavyDropMascot;
