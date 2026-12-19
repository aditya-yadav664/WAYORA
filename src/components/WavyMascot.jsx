import React, { useId } from "react";
import "./wavy-mascot.css";

/**
 * Animated raindrop mascot for Wavy (WAYORA's AI companion).
 * @param {{ size?: number, state?: "idle"|"listening"|"speaking"|"thinking"|"alert", showHalo?: boolean, withPin?: boolean, className?: string }} props
 */
export function WavyMascot({
  size = 24,
  state = "idle",
  showHalo = false,
  withPin = false,
  className = "",
}) {
  const uid = useId().replace(/:/g, "");
  const gradId = `wavyDrop_${uid}`;
  const glossId = `wavyGloss_${uid}`;
  const pinGradId = `wavyPin_${uid}`;
  const isSpeaking = state === "speaking";
  const isListening = state === "listening";
  const isAlert = state === "alert";

  return (
    <span
      className={`wavy-cutie is-${state}${className ? ` ${className}` : ""}`}
      style={{ width: size, height: size }}
      aria-hidden="true"
    >
      {showHalo && <span className="wavy-cutie__halo" />}
      {showHalo && <span className="wavy-cutie__ring" />}
      <svg
        width={size}
        height={size}
        viewBox="0 0 64 64"
        fill="none"
        className="wavy-cutie__svg"
      >
        <defs>
          <radialGradient id={gradId} cx="36%" cy="28%" r="72%">
            <stop offset="0%" stopColor={isAlert ? "#FFE58F" : "#EBFF8A"} />
            <stop offset="48%" stopColor={isAlert ? "#FBBF24" : "#A6F34B"} />
            <stop offset="100%" stopColor={isAlert ? "#EA580C" : "#3FA947"} />
          </radialGradient>
          <linearGradient id={glossId} x1="20" y1="10" x2="36" y2="34" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.65" />
            <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
          </linearGradient>
          {withPin && (
            <linearGradient id={pinGradId} x1="44" y1="16" x2="58" y2="38" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#D9FF72" />
              <stop offset="100%" stopColor="#65D64B" />
            </linearGradient>
          )}
        </defs>

        {/* Little legs */}
        <path
          d="M25 51.5 C24.5 56, 22 57.5, 20.5 56.5 C19.5 55.8, 20.5 53, 22.5 50.5 Z"
          fill={isAlert ? "#EA580C" : "#44AD48"}
        />
        <path
          d="M39 51.5 C39.5 56, 42 57.5, 43.5 56.5 C44.5 55.8, 43.5 53, 41.5 50.5 Z"
          fill={isAlert ? "#EA580C" : "#44AD48"}
        />

        {/* Little arms */}
        <path
          d="M15.5 34.5 C11 33.5, 9 36.5, 11.2 38.8 C12.8 40.4, 15.5 39, 17 37 Z"
          fill={isAlert ? "#F59E0B" : "#7DE048"}
        />
        <g className="wavy-cutie__arm-r">
          <path
            d="M48 34.5 C52.5 32.5, 55.5 34.8, 53.6 37.8 C52 39.8, 49.2 39, 47.2 37 Z"
            fill={isAlert ? "#F59E0B" : "#86E64D"}
          />
        </g>

        {/* Raindrop body */}
        <path
          d="M32 6 C32 6, 51 24.5, 51 37.5 C51 48.2, 42.6 54.5, 32 54.5 C21.4 54.5, 13 48.2, 13 37.5 C13 24.5, 32 6, 32 6 Z"
          fill={`url(#${gradId})`}
          stroke={isAlert ? "rgba(255,237,213,0.45)" : "rgba(235,255,178,0.48)"}
          strokeWidth="1.2"
        />

        {/* Top-left glossy highlight */}
        <ellipse
          cx="25"
          cy="24"
          rx="4.2"
          ry="8.5"
          transform="rotate(24 25 24)"
          fill={`url(#${glossId})`}
        />

        {/* Rosy cheeks */}
        <ellipse cx="21" cy="40.5" rx="3" ry="1.8" fill="#FF9A8B" fillOpacity="0.45" />
        <ellipse cx="43" cy="40.5" rx="3" ry="1.8" fill="#FF9A8B" fillOpacity="0.45" />

        {/* Glossy dark eyes + catchlights */}
        <g className="wavy-cutie__eye">
          <circle cx="25.2" cy="36.2" r="2.8" fill="#0E1B12" />
          <circle cx="24.3" cy="35.1" r="0.95" fill="#FFFFFF" />
        </g>
        <g className="wavy-cutie__eye">
          <circle cx="38.8" cy="36.2" r="2.8" fill="#0E1B12" />
          <circle cx="37.9" cy="35.1" r="0.95" fill="#FFFFFF" />
        </g>

        {/* Expressive mouth */}
        {isSpeaking ? (
          <path
            d="M28.2 41.2 Q32 45.8 35.8 41.2 Z"
            fill="#0E1B12"
            stroke="#0E1B12"
            strokeWidth="1.4"
            strokeLinejoin="round"
          />
        ) : isListening ? (
          <ellipse cx="32" cy="42.4" rx="2.1" ry="2.4" fill="#0E1B12" />
        ) : (
          <path
            d="M28.6 41.4 Q32 44.6 35.4 41.4"
            stroke="#0E1B12"
            strokeWidth="2"
            strokeLinecap="round"
            fill="none"
          />
        )}

        {/* Optional location pin held on Onboarding Card 4 */}
        {withPin && (
          <g transform="translate(4, -2)">
            <path
              d="M52 16 C47.6 16, 44 19.5, 44 23.9 C44 29.6, 52 36.5, 52 36.5 C52 36.5, 60 29.6, 60 23.9 C60 19.5, 56.4 16, 52 16 Z"
              fill={`url(#${pinGradId})`}
              stroke="#0B160F"
              strokeWidth="1.4"
            />
            <circle cx="52" cy="23.6" r="2.8" fill="#0B160F" />
          </g>
        )}
      </svg>
    </span>
  );
}
