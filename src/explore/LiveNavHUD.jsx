import React, { useState } from "react";
import {
  ArrowUp,
  ArrowUpLeft,
  ArrowUpRight,
  ChevronDown,
  ChevronUp,
  CornerUpLeft,
  CornerUpRight,
  Crosshair,
  Flag,
  Pause,
  Play,
  Radio,
  RefreshCw,
  RotateCcw,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { DateTime } from "luxon";
import { formatEtaDuration, formatNavDistance } from "./navigation";
import "./live-nav.css";

function ManeuverIcon({ kind, size = 28 }) {
  switch (kind) {
    case "arrive":
      return <Flag size={size} />;
    case "uturn":
      return <RotateCcw size={size} />;
    case "roundabout":
      return <RefreshCw size={size} />;
    case "left":
    case "sharp-left":
      return <CornerUpLeft size={size} />;
    case "slight-left":
      return <ArrowUpLeft size={size} />;
    case "right":
    case "sharp-right":
      return <CornerUpRight size={size} />;
    case "slight-right":
      return <ArrowUpRight size={size} />;
    default:
      return <ArrowUp size={size} />;
  }
}

export function LiveNavHUD({
  route,
  steps,
  progress,
  followCamera,
  onRecenter,
  voiceOn,
  onToggleVoice,
  simPlaying,
  simActive,
  onToggleSim,
  rerouting,
  gpsError,
  accuracy,
  onExit,
}) {
  const [showSteps, setShowSteps] = useState(false);

  if (!route || !progress) return null;

  const {
    arrived,
    isOffRoute,
    offRouteMetres,
    remainingMetres,
    remainingSec,
    activeStep,
    nextStep,
    thenStep,
    distanceToNextTurnM,
    turnApproaching,
    activeIndex,
  } = progress;

  // Surface upcoming turn when approaching (~140-165m lookahead) instead of staying on "straight"
  const bannerStep =
    arrived
      ? nextStep || activeStep
      : turnApproaching ||
          (nextStep && nextStep.index !== activeStep?.index && distanceToNextTurnM <= 180)
        ? nextStep
        : activeStep?.maneuver === "straight" && nextStep
          ? nextStep
          : activeStep;

  const etaClock = DateTime.now()
    .plus({ seconds: remainingSec })
    .setZone("Asia/Kolkata")
    .toFormat("h:mm a");
  const routeMetres = Math.max(1, (Number(route.km) || remainingMetres / 1000) * 1000);
  const progressPercent = Math.max(
    0,
    Math.min(100, Math.round(((routeMetres - remainingMetres) / routeMetres) * 100)),
  );

  return (
    <div className="nav-hud" role="region" aria-label="Live turn-by-turn navigation">
      {/* Google Maps-style Top Turn Banner */}
      <div className="nav-top-wrap">
        <div
          className={`nav-turn-banner ${arrived ? "arrived" : isOffRoute ? "offroute" : turnApproaching ? "approaching" : ""}`}
        >
          <div className="nav-banner-meta">
            <span className="nav-banner-brand"><i /> WAYORA</span>
            <span className="nav-banner-arrival">
              {arrived ? "Destination reached" : `Arrive ${etaClock} · now`}
            </span>
            <button
              type="button"
              className="nav-voice-btn"
              onClick={onToggleVoice}
              aria-label={voiceOn ? "Mute voice directions" : "Enable voice directions"}
              title={voiceOn ? "Voice guidance on" : "Voice guidance muted"}
            >
              {voiceOn ? <Volume2 size={17} /> : <VolumeX size={17} />}
            </button>
          </div>
          <button
            type="button"
            className="nav-banner-main"
            onClick={() => setShowSteps((v) => !v)}
            aria-expanded={showSteps}
          >
            <span className="nav-banner-copy">
              <strong className="nav-banner-dist">
                {arrived
                  ? "Arrived"
                  : isOffRoute
                    ? rerouting
                      ? "Rerouting…"
                      : `Off route · ${formatNavDistance(offRouteMetres)}`
                    : `${turnApproaching ? "In " : ""}${formatNavDistance(distanceToNextTurnM)}`}
              </strong>
              <span className="nav-banner-text">
                {arrived
                  ? "You have reached your destination"
                  : isOffRoute
                    ? "Wrong route — finding a faster path from your location…"
                    : bannerStep?.instruction || "Continue along route"}
              </span>
            </span>
            <span className="nav-maneuver-icon">
              <ManeuverIcon
                kind={arrived ? "arrive" : isOffRoute ? "uturn" : bannerStep?.maneuver}
                size={32}
              />
            </span>
            <span className="nav-expand-caret">
              {showSteps ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
            </span>
          </button>
          <div
            className="nav-route-progress"
            role="progressbar"
            aria-label="Route progress"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={progressPercent}
          >
            <span style={{ width: `${progressPercent}%` }} />
          </div>
          <div className="nav-banner-stats">
            <span>{formatNavDistance(remainingMetres)} left · {formatEtaDuration(remainingSec)}</span>
            <span className="nav-banner-live"><i /> {simActive ? "PREVIEW" : "LIVE"}</span>
          </div>
        </div>

        {/* Google Maps "Then [next maneuver]" dark pill */}
        {!arrived && thenStep && !isOffRoute && (
          <div className="nav-then-pill">
            <span>Then</span>
            <ManeuverIcon kind={thenStep.maneuver} size={15} />
            <span>{thenStep.street || thenStep.instruction}</span>
          </div>
        )}

        {/* Expandable full directions list */}
        {showSteps && (
          <div className="nav-steps-sheet">
            <div className="nav-steps-head">
              <span>Turn-by-turn directions ({steps.length} steps)</span>
              <button type="button" onClick={() => setShowSteps(false)} aria-label="Close steps list">
                <X size={15} />
              </button>
            </div>
            <ol>
              {steps.map((s) => (
                <li
                  key={s.index}
                  className={
                    s.index === activeIndex
                      ? "current"
                      : s.index < activeIndex
                        ? "passed"
                        : ""
                  }
                >
                  <ManeuverIcon kind={s.maneuver} size={16} />
                  <div>
                    <strong>{s.instruction}</strong>
                    {s.distanceM > 0 && (
                      <small>{formatNavDistance(s.distanceM)}</small>
                    )}
                  </div>
                </li>
              ))}
            </ol>
          </div>
        )}
      </div>

      {/* Floating Re-center button when user pans map manually */}
      {!followCamera && (
        <button
          type="button"
          className="nav-recenter-btn"
          onClick={onRecenter}
        >
          <Crosshair size={16} /> Re-center
        </button>
      )}

      {/* Google Maps-style Bottom ETA & Controls Bar */}
      <div className="nav-bottom-bar">
        <div className="nav-eta-block">
          <strong className={arrived ? "arrived" : ""}>
            {arrived ? "Destination reached" : formatEtaDuration(remainingSec)}
          </strong>
          <span>
            {formatNavDistance(remainingMetres)} · {etaClock} IST
          </span>
          <small className="nav-gps-pill">
            <Radio size={11} />
            {simActive
              ? simPlaying
                ? "Simulating live movement"
                : "Simulation paused"
              : gpsError
                ? "GPS signal low"
                : `Live GPS${accuracy ? ` · ±${Math.round(accuracy)} m` : ""}`}
          </small>
        </div>

        <div className="nav-bottom-actions">
          <button
            type="button"
            className={`nav-sim-btn ${simActive ? "active" : ""}`}
            onClick={onToggleSim}
            title="Preview turn-by-turn movement along route when indoors"
          >
            {simPlaying ? <Pause size={14} /> : <Play size={14} />}
            <span>{simPlaying ? "Pause sim" : simActive ? "Resume sim" : "Simulate"}</span>
          </button>
          <button
            type="button"
            className="nav-exit-btn"
            onClick={onExit}
          >
            <X size={16} /> Exit
          </button>
        </div>
      </div>
    </div>
  );
}
