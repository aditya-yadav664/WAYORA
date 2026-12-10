import React from "react";
import { BatteryCharging, Mic, Pause, Play, ShieldCheck, Square, Volume2, X } from "lucide-react";
import {
  ACOUSTIC_BAND_COLORS,
  ACOUSTIC_CATEGORIES,
  TIME_WINDOW_LABELS,
  hasNativeAcousticSensing,
} from "./acousticIntelligence";

export function AcousticIntelligencePanel({
  open,
  onClose,
  layerEnabled,
  onToggleLayer,
  timeWindow,
  onChangeTimeWindow,
  observations = [],
  sensingState = { running: false, paused: false, batteryConscious: true, statusLabel: "Idle", lastObservation: null },
  onStartSensing,
  onPauseSensing,
  onStopSensing,
  onToggleBatteryMode,
}) {
  if (!open) return null;

  const avgConf = observations.length
    ? Math.round(
        (observations.reduce((s, o) => s + Number(o.confidence || 0), 0) / observations.length) * 100,
      )
    : null;
  const totalObs = observations.reduce((s, o) => s + Number(o.observation_count || 1), 0);
  const latestUpdate = observations.reduce(
    (max, o) => Math.max(max, o.last_observed_at ? Date.parse(o.last_observed_at) : 0),
    0,
  );

  return (
    <div className="intel-layers-popover" style={{ width: "min(360px, calc(100vw - 24px))" }} role="dialog" aria-label="Acoustic street activity intelligence">
      <div className="intel-layers-head">
        <div>
          <strong>Acoustic Street Intelligence</strong>
          <small>Privacy-preserving ambient soundscape trends</small>
        </div>
        <button type="button" className="intel-icon-btn" onClick={onClose} aria-label="Close acoustic panel">
          <X size={15} />
        </button>
      </div>

      <label className="intel-toggle-item">
        <input type="checkbox" checked={layerEnabled} onChange={onToggleLayer} />
        <span className="intel-swatch" style={{ background: "#a855f7" }} />
        <span className="intel-toggle-copy">
          <strong>Show Acoustic Activity on Map</strong>
          <small>Color-coded road segments by typical ambient band</small>
        </span>
      </label>

      <div className="intel-filter-box">
        <small className="intel-kicker">Compare Time Window</small>
        <div className="intel-window-pills">
          {Object.entries(TIME_WINDOW_LABELS).map(([k, lbl]) => (
            <button
              key={k}
              type="button"
              className={timeWindow === k ? "active" : ""}
              onClick={() => onChangeTimeWindow(k)}
            >
              {lbl.split(" (")[0]}
            </button>
          ))}
        </div>
        <div className="intel-legend-row">
          <span><i style={{ background: ACOUSTIC_BAND_COLORS.low }} /> Low</span>
          <span><i style={{ background: ACOUSTIC_BAND_COLORS.moderate }} /> Moderate</span>
          <span><i style={{ background: ACOUSTIC_BAND_COLORS.high }} /> High</span>
          <span><i style={{ background: ACOUSTIC_BAND_COLORS.insufficient }} /> Insufficient</span>
        </div>
      </div>

      <div className="intel-detail-grid" style={{ padding: "8px 10px", borderRadius: 10, background: "rgba(255,255,255,0.03)" }}>
        <div><small>Contributing obs</small><strong>{totalObs}</strong></div>
        <div><small>Mean confidence</small><strong>{avgConf !== null ? `${avgConf}%` : "N/A"}</strong></div>
        <div><small>Visible segments</small><strong>{observations.length}</strong></div>
        <div><small>Last updated</small><strong>{latestUpdate ? new Date(latestUpdate).toLocaleTimeString() : "Waiting"}</strong></div>
      </div>

      <p className="intel-status-note">
        Acoustic classification reflects non-speech environmental sound bands (ambient quiet, traffic levels, crowd, or construction). Quiet does not automatically imply danger, and loud noise does not imply safety.
      </p>

      <div className="intel-filter-box">
        <small className="intel-kicker">On-Device Sensing Controls</small>
        <div style={{ fontSize: 11.5, color: "#cbd5e1", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
          <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
            <Mic size={13} color={sensingState.running && !sensingState.paused ? "#c5f36a" : "#94a3b8"} />
            {sensingState.running
              ? sensingState.paused
                ? "Paused"
                : "Active Sensing (No audio saved)"
              : sensingState.statusLabel || "Disabled"}
          </span>
          <label style={{ display: "inline-flex", alignItems: "center", gap: 5, fontSize: 11 }}>
            <input
              type="checkbox"
              checked={Boolean(sensingState.batteryConscious)}
              onChange={onToggleBatteryMode}
            />
            <BatteryCharging size={12} /> Battery-saver
          </label>
        </div>

        <div className="intel-detail-actions">
          {!sensingState.running ? (
            <button type="button" onClick={onStartSensing}>
              <Play size={13} /> Enable Opt-In Sensing
            </button>
          ) : (
            <>
              <button type="button" onClick={onPauseSensing}>
                {sensingState.paused ? <Play size={13} /> : <Pause size={13} />}
                {sensingState.paused ? "Resume" : "Pause"}
              </button>
              <button type="button" onClick={onStopSensing}>
                <Square size={13} /> Stop
              </button>
            </>
          )}
        </div>

        {sensingState.lastObservation && (
          <p className="intel-status-note">
            Latest local reading:{" "}
            <strong>{ACOUSTIC_CATEGORIES[sensingState.lastObservation.soundCategory] || sensingState.lastObservation.soundCategory}</strong>{" "}
            ({Math.round((sensingState.lastObservation.confidence || 0) * 100)}%, {sensingState.lastObservation.soundLevelBand})
          </p>
        )}

        <p className="intel-status-note" style={{ fontSize: 10.5 }}>
          <ShieldCheck size={11} style={{ verticalAlign: "text-bottom", marginRight: 4 }} />
          {hasNativeAcousticSensing()
            ? "Android native classifier active: audio buffers are discarded immediately after inference. Zero speech transcription or audio uploads."
            : "Requires Android app microphone classifier; desktop browser shows aggregated community acoustic segments only."}
        </p>
      </div>
    </div>
  );
}
