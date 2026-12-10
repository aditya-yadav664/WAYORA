import React, { useEffect, useState } from "react";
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
  online = true,
  queueCount = 0,
  verifiedVehicle = null,
  vehicleMonitor = null,
  onOpenVerifyVehicle,
  onOpenCoRide,
  onMarkIncident,
  onOpenSosCam,
  onExit,
}) {
  const [showSteps, setShowSteps] = useState(false);

  useEffect(() => {
    const onCloseSteps = (ev) => {
      if (showSteps) {
        setShowSteps(false);
        ev.preventDefault();
      }
    };
    window.addEventListener("wayora:close-nav-steps", onCloseSteps);
    return () => window.removeEventListener("wayora:close-nav-steps", onCloseSteps);
  }, [showSteps]);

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

  return (
    <div className="nav-hud" role="region" aria-label="Live turn-by-turn navigation">
      {/* Google Maps-style Top Turn Banner */}
      <div className="nav-top-wrap">
        <div
          className={`nav-turn-banner ${arrived ? "arrived" : isOffRoute ? "offroute" : turnApproaching ? "approaching" : ""}`}
        >
          <button
            type="button"
            className="nav-banner-main"
            onClick={() => setShowSteps((v) => !v)}
            aria-expanded={showSteps}
          >
            <span className="nav-maneuver-icon">
              <ManeuverIcon
                kind={arrived ? "arrive" : isOffRoute ? "uturn" : bannerStep?.maneuver}
                size={32}
              />
            </span>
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
            <span className="nav-expand-caret">
              {showSteps ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
            </span>
          </button>

          <button
            type="button"
            className="nav-voice-btn"
            onClick={onToggleVoice}
            aria-label={voiceOn ? "Mute voice directions" : "Enable voice directions"}
            title={voiceOn ? "Voice guidance on" : "Voice guidance muted"}
          >
            {voiceOn ? <Volume2 size={18} /> : <VolumeX size={18} />}
          </button>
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
            {" · "}
            {online ? (queueCount > 0 ? `Syncing ${queueCount}` : "Online") : `Offline (${queueCount} queued)`}
            {verifiedVehicle?.confirmed_registration
              ? ` · Plate ${verifiedVehicle.confirmed_registration}`
              : ""}
          </small>
          {vehicleMonitor && vehicleMonitor.status !== "on_route" && (
            <small style={{ color: vehicleMonitor.alertGuardian ? "#fca5a5" : "#fde68a", fontSize: 10.5 }}>
              {vehicleMonitor.notice}
            </small>
          )}
        </div>

        <div className="nav-bottom-actions">
          {onOpenVerifyVehicle && (
            <button
              type="button"
              className="nav-sim-btn"
              onClick={onOpenVerifyVehicle}
              title="Verify cab or auto registration number"
            >
              <span>{verifiedVehicle ? verifiedVehicle.confirmed_registration : "Verify Vehicle"}</span>
            </button>
          )}
          {onOpenCoRide && (
            <button
              type="button"
              className="nav-sim-btn"
              onClick={onOpenCoRide}
              title="Create or join a shared Co-Ride session"
            >
              <span>Co-Ride</span>
            </button>
          )}
          {onMarkIncident && (
            <button
              type="button"
              className="nav-sim-btn"
              onClick={onMarkIncident}
              title="Save an encrypted checkpoint marker to your SafeTrack Incident Vault"
            >
              <span>Mark Incident</span>
            </button>
          )}
          {onOpenSosCam && (
            <button
              type="button"
              className="nav-sim-btn"
              style={{ borderColor: "rgba(239,68,68,0.6)", color: "#fecaca", background: "rgba(185,28,28,0.22)" }}
              onClick={onOpenSosCam}
              title="Start live camera & microphone stream with Guardian + save to SafeTrack Vault"
            >
              <span>SOS Cam</span>
            </button>
          )}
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
