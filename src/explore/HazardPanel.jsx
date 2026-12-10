import React, { useState } from "react";
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  CloudRain,
  Droplets,
  Layers,
  MapPin,
  ShieldAlert,
  Sparkles,
  Volume2,
  X,
} from "lucide-react";
import {
  HAZARD_TYPES,
  VERIFICATION_LABELS,
  corroborateHazardObservation,
  submitHazardObservation,
} from "./environmentalHazards";

const ANOMALY_LABELS = {
  pothole: "Corroborated Pothole",
  rough_road: "Rough Road Surface",
  speed_breaker: "Speed Breaker",
  vibration_spike: "Sudden Vibration Anomaly",
};

const ACOUSTIC_BAND_LABELS = {
  low: "Low Acoustic Activity",
  moderate: "Moderate Acoustic Activity",
  high: "High Acoustic Activity",
  insufficient: "Insufficient Data",
};

const MODES = [
  ["walk", "Walk"],
  ["scooter", "2 Wheeler"],
  ["car", "Car"],
  ["bus", "Bus / Metro"],
];

export function IntelligenceLayersBar({
  layers,
  onToggleLayer,
  hazardFilters,
  onChangeHazardFilters,
  acousticWindow,
  onChangeAcousticWindow,
  counts,
  loadingState,
  errorText,
  onOpenReportHazard,
  onClose,
}) {
  return (
    <div className="intel-layers-popover" role="dialog" aria-label="Map intelligence layers">
      <div className="intel-layers-head">
        <div>
          <strong>Intelligence Layers</strong>
          <small>Environmental, road-condition &amp; acoustic overlays</small>
        </div>
        {onClose && (
          <button type="button" className="intel-icon-btn" onClick={onClose} aria-label="Close layers">
            <X size={15} />
          </button>
        )}
      </div>

      <div className="intel-toggle-list">
        <label className="intel-toggle-item">
          <input
            type="checkbox"
            checked={Boolean(layers.hazards)}
            onChange={() => onToggleLayer("hazards")}
          />
          <span className="intel-swatch" style={{ background: "#f59e0b" }} />
          <span className="intel-toggle-copy">
            <strong>Environmental hazards</strong>
            <small>{counts.hazards} active observations</small>
          </span>
        </label>

        <label className="intel-toggle-item">
          <input
            type="checkbox"
            checked={Boolean(layers.floodScreening)}
            onChange={() => onToggleLayer("floodScreening")}
          />
          <span className="intel-swatch" style={{ background: "#38bdf8" }} />
          <span className="intel-toggle-copy">
            <strong>Flood-prone screening</strong>
            <small>{counts.floodZones} elevation + rain dips (screening only)</small>
          </span>
        </label>

        <label className="intel-toggle-item">
          <input
            type="checkbox"
            checked={Boolean(layers.radar)}
            onChange={() => onToggleLayer("radar")}
          />
          <span className="intel-swatch" style={{ background: "#60a5fa" }} />
          <span className="intel-toggle-copy">
            <strong>RainViewer radar</strong>
            <small>Recent radar frames overlay (optional)</small>
          </span>
        </label>

        <label className="intel-toggle-item">
          <input
            type="checkbox"
            checked={Boolean(layers.roadAnomalies)}
            onChange={() => onToggleLayer("roadAnomalies")}
          />
          <span className="intel-swatch" style={{ background: "#fb923c" }} />
          <span className="intel-toggle-copy">
            <strong>Road-condition anomalies</strong>
            <small>{counts.roadAnomalies} corroborated 2W segments</small>
          </span>
        </label>

        <label className="intel-toggle-item">
          <input
            type="checkbox"
            checked={Boolean(layers.acoustic)}
            onChange={() => onToggleLayer("acoustic")}
          />
          <span className="intel-swatch" style={{ background: "#a855f7" }} />
          <span className="intel-toggle-copy">
            <strong>Acoustic street activity</strong>
            <small>{counts.acoustic} aggregated segments</small>
          </span>
        </label>
      </div>

      {layers.hazards && (
        <div className="intel-filter-box">
          <small className="intel-kicker">Filter hazards</small>
          <div className="intel-filter-grid">
            <select
              aria-label="Filter hazard category"
              value={hazardFilters.category}
              onChange={(e) =>
                onChangeHazardFilters({ ...hazardFilters, category: e.target.value })
              }
            >
              <option value="all">All categories</option>
              {Object.entries(HAZARD_TYPES).map(([k, v]) => (
                <option key={k} value={k}>
                  {v.label}
                </option>
              ))}
            </select>
            <select
              aria-label="Filter hazard severity"
              value={hazardFilters.severity}
              onChange={(e) =>
                onChangeHazardFilters({ ...hazardFilters, severity: e.target.value })
              }
            >
              <option value="all">All severities</option>
              <option value="severe">Severe</option>
              <option value="high">High+</option>
              <option value="moderate">Moderate+</option>
            </select>
            <select
              aria-label="Filter hazard travel mode"
              value={hazardFilters.mode}
              onChange={(e) =>
                onChangeHazardFilters({ ...hazardFilters, mode: e.target.value })
              }
            >
              <option value="all">All modes</option>
              {MODES.map(([val, lbl]) => (
                <option key={val} value={val}>
                  {lbl}
                </option>
              ))}
            </select>
          </div>
        </div>
      )}

      {layers.acoustic && (
        <div className="intel-filter-box">
          <small className="intel-kicker">Acoustic time window</small>
          <div className="intel-window-pills">
            {[
              ["evening", "Evening"],
              ["late_evening", "Late Evening"],
              ["night", "Night"],
              ["early_morning", "Early Morning"],
            ].map(([val, lbl]) => (
              <button
                key={val}
                type="button"
                className={acousticWindow === val ? "active" : ""}
                onClick={() => onChangeAcousticWindow(val)}
              >
                {lbl}
              </button>
            ))}
          </div>
          <div className="intel-legend-row">
            <span><i style={{ background: "#38bdf8" }} /> Low</span>
            <span><i style={{ background: "#a3e635" }} /> Moderate</span>
            <span><i style={{ background: "#f59e0b" }} /> High</span>
            <span><i style={{ background: "#475569" }} /> Insufficient</span>
          </div>
        </div>
      )}

      {loadingState && <p className="intel-status-note">Refreshing intelligence layers…</p>}
      {errorText && <p className="intel-status-error">{errorText}</p>}
      {!loadingState && !errorText && layers.hazards && counts.hazards === 0 && (
        <p className="intel-status-note">No active environmental hazards match these filters right now.</p>
      )}

      <button type="button" className="intel-report-btn" onClick={onOpenReportHazard}>
        <AlertTriangle size={14} />
        Report environmental hazard
      </button>
    </div>
  );
}

export function IntelligenceMarkerDetail({ item, onClose, user, onCorroborated }) {
  const [busy, setBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState("");
  const raw = item?.raw || item?.data || null;
  if (!item || !raw) return null;

  const isHazard = item.kind === "hazard";
  const isFloodScreen = item.kind === "flood_screen";
  const isAnomaly = item.kind === "road_anomaly";
  const isAcoustic = item.kind === "acoustic";

  async function handleVote(vote) {
    if (!user || !isHazard || !raw.id || busy) return;
    setBusy(true);
    setStatusMsg("");
    try {
      await corroborateHazardObservation(raw.id, vote);
      setStatusMsg(vote === "confirm" ? "Corroboration recorded." : "Resolution vote recorded.");
      onCorroborated?.();
    } catch (err) {
      setStatusMsg(err?.message || "Could not update hazard.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="intel-detail-card" role="dialog" aria-label="Intelligence observation details">
      <div className="intel-detail-head">
        <div>
          <span className="intel-kicker">
            {isHazard
              ? VERIFICATION_LABELS[raw.verification_status] || "Environmental hazard"
              : isFloodScreen
                ? "Elevation + Rain Screening"
                : isAnomaly
                  ? "Corroborated 2W Road Condition"
                  : "Aggregated Acoustic Segment"}
          </span>
          <h4>
            {isHazard
              ? HAZARD_TYPES[raw.hazard_type]?.label || raw.hazard_type || "Hazard"
              : isFloodScreen
                ? "Low-lying Terrain Dip"
                : isAnomaly
                  ? ANOMALY_LABELS[raw.anomaly_type] || raw.anomaly_type || "Road Anomaly"
                  : ACOUSTIC_BAND_LABELS[raw.activityBand] || "Acoustic Segment"}
          </h4>
        </div>
        <button type="button" className="intel-icon-btn" onClick={onClose} aria-label="Close detail">
          <X size={15} />
        </button>
      </div>

      <div className="intel-detail-grid">
        {isHazard && (
          <>
            <div><small>Severity</small><strong>{raw.severity || "moderate"}</strong></div>
            <div><small>Confidence</small><strong>{Math.round((raw.confidence_score ?? raw.confidence ?? 0.5) * 100)}%</strong></div>
            <div><small>Source</small><strong>{raw.source || "community"}</strong></div>
            <div><small>Observed</small><strong>{raw.observed_at ? new Date(raw.observed_at).toLocaleTimeString() : "Just now"}</strong></div>
            <div><small>Expires</small><strong>{raw.expires_at ? new Date(raw.expires_at).toLocaleString() : "Active"}</strong></div>
            <div><small>Reports</small><strong>{raw.corroboration_count || raw.report_count || 1} independent</strong></div>
          </>
        )}
        {isFloodScreen && (
          <>
            <div><small>Elevation</small><strong>{raw.elevationM ?? "—"} m</strong></div>
            <div><small>Local Dip</small><strong>-{raw.dipMetres ?? raw.localDropM ?? 0} m</strong></div>
            <div><small>Forecast Rain</small><strong>{raw.precipitationMm ?? 0} mm ({raw.precipProbPct ?? 0}%)</strong></div>
            <div><small>Status</small><strong>Predicted screening</strong></div>
          </>
        )}
        {isAnomaly && (
          <>
            <div><small>Confidence</small><strong>{Math.round((raw.confidence_score ?? raw.confidence ?? 0.6) * 100)}%</strong></div>
            <div><small>Sessions</small><strong>{raw.observation_count || raw.corroboration_count || 1} rider sessions</strong></div>
            <div><small>Last seen</small><strong>{raw.last_observed_at ? new Date(raw.last_observed_at).toLocaleDateString() : "Today"}</strong></div>
            <div><small>Affected</small><strong>{(raw.affected_modes || ["scooter"]).join(", ")}</strong></div>
          </>
        )}
        {isAcoustic && (
          <>
            <div><small>Activity Level</small><strong>{raw.activityLevel || "Measured"}</strong></div>
            <div><small>Confidence</small><strong>{Math.round((raw.confidence ?? 0.5) * 100)}%</strong></div>
            <div><small>Sessions</small><strong>{raw.observationCount ?? raw.observation_count ?? 1} observations</strong></div>
            <div><small>Category</small><strong>{raw.dominantCategory || raw.sound_category || "ambient"}</strong></div>
            <div><small>Freshness</small><strong>{raw.isCurrent ? "Current window" : "Historical pattern"}</strong></div>
            <div><small>Last update</small><strong>{raw.lastObservedAt ? new Date(raw.lastObservedAt).toLocaleTimeString() : "N/A"}</strong></div>
          </>
        )}
      </div>

      {isHazard && raw.description && (
        <p className="intel-detail-desc">{raw.description}</p>
      )}
      {isFloodScreen && (
        <p className="intel-detail-desc">
          Screening indicator only — compares SRTM elevation dips with hourly rain forecast; not proof of flooding.
        </p>
      )}
      {isAcoustic && (
        <p className="intel-detail-desc">
          Acoustic classification summarizes coarse ambient decibel bands and sound categories (traffic/crowd/construction) for this time window. Quiet does not automatically mean unsafe.
        </p>
      )}

      {isHazard && user && (
        <div className="intel-detail-actions">
          <button type="button" disabled={busy} onClick={() => handleVote("confirm")}>
            <CheckCircle2 size={13} /> Confirm hazard
          </button>
          <button type="button" disabled={busy} onClick={() => handleVote("resolved")}>
            Mark cleared
          </button>
        </div>
      )}
      {statusMsg && <p className="intel-status-note">{statusMsg}</p>}
    </div>
  );
}

export function HazardReportModal({
  open,
  onClose,
  coords,
  onStartPickOnMap,
  user,
  onLogin,
  onSubmitted,
}) {
  const [hazardType, setHazardType] = useState("waterlogging");
  const [severity, setSeverity] = useState("moderate");
  const [modes, setModes] = useState(["walk", "scooter", "car"]);
  const [description, setDescription] = useState("");
  const [photoName, setPhotoName] = useState("");
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState({ kind: "", text: "" });

  if (!open) return null;

  function toggleMode(m) {
    setModes((prev) =>
      prev.includes(m) ? prev.filter((x) => x !== m) : [...prev, m],
    );
  }

  async function handleSubmit(e) {
    e.preventDefault();
    if (!user) {
      onLogin?.();
      return;
    }
    if (!coords || coords.length < 2) {
      setStatus({ kind: "error", text: "Select a location on the map first." });
      return;
    }
    if (description.trim().length < 4) {
      setStatus({ kind: "error", text: "Please describe the hazard (at least 4 characters)." });
      return;
    }
    setBusy(true);
    setStatus({ kind: "", text: "" });
    try {
      const res = await submitHazardObservation({
        hazard_type: hazardType,
        longitude: coords[0],
        latitude: coords[1],
        affected_modes: modes.length ? modes : ["walk", "scooter", "car", "bus"],
        severity,
        description,
        image_ref: photoName || null,
      });
      const action = res?.action || "created";
      setStatus({
        kind: "ok",
        text:
          action === "corroborated"
            ? "Nearby matching report found — corroborated & confidence boosted!"
            : action === "duplicate"
              ? "Your recent report in this cluster is already active."
              : "Hazard reported cleanly! Other commuters can now corroborate it.",
      });
      setDescription("");
      onSubmitted?.(res?.observation);
    } catch (err) {
      setStatus({ kind: "error", text: err?.message || "Failed to submit hazard." });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="profile-editor-backdrop" onClick={onClose}>
      <form
        className="profile-editor-glass"
        role="dialog"
        aria-modal={true}
        aria-label="Report environmental hazard"
        onSubmit={handleSubmit}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="profile-editor-heading">
          <div>
            <span className="profile-editor-eyebrow">ENVIRONMENTAL HAZARD REPORT</span>
            <h2>Report road condition</h2>
            <p>Help fellow Bengaluru commuters spot waterlogging, potholes, or obstructions.</p>
          </div>
          <button type="button" className="profile-editor-close" onClick={onClose}>
            ×
          </button>
        </div>

        <div className="profile-editor-fields">
          <label>
            Hazard category
            <select value={hazardType} onChange={(e) => setHazardType(e.target.value)}>
              {Object.entries(HAZARD_TYPES).map(([k, v]) => (
                <option key={k} value={k}>
                  {v.label}
                </option>
              ))}
            </select>
          </label>
          <label>
            Severity
            <select value={severity} onChange={(e) => setSeverity(e.target.value)}>
              <option value="low">Low — minor caution</option>
              <option value="moderate">Moderate — slow down</option>
              <option value="high">High — risky pass</option>
              <option value="severe">Severe — impassable / dangerous</option>
            </select>
          </label>
        </div>

        <div className="intel-pin-row">
          <div>
            <small>Selected location</small>
            <strong>
              {coords ? `${coords[1].toFixed(5)}, ${coords[0].toFixed(5)}` : "No pin chosen"}
            </strong>
          </div>
          <button type="button" className="profile-editor-cancel" onClick={onStartPickOnMap}>
            <MapPin size={13} /> Pick on map
          </button>
        </div>

        <div className="intel-modes-row">
          <small>Affected travel modes</small>
          <div className="intel-window-pills">
            {MODES.map(([val, lbl]) => (
              <button
                key={val}
                type="button"
                className={modes.includes(val) ? "active" : ""}
                onClick={() => toggleMode(val)}
              >
                {lbl}
              </button>
            ))}
          </div>
        </div>

        <div className="profile-editor-fields" style={{ gridTemplateColumns: "1fr" }}>
          <label>
            Description
            <input
              type="text"
              placeholder="e.g. Knee-deep water near railway underpass entrance"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </label>
          <label>
            Optional photo (reference name / local attachment)
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp"
              onChange={(e) => setPhotoName(e.target.files?.[0]?.name || "")}
            />
          </label>
        </div>

        {status.text && (
          <p className="profile-editor-message" role="status">
            {status.text}
          </p>
        )}

        <div className="profile-editor-actions">
          <button type="button" className="profile-editor-cancel" onClick={onClose}>
            Close
          </button>
          <button type="submit" className="profile-editor-save" disabled={busy}>
            {busy ? "Submitting…" : user ? "Submit hazard" : "Sign in to submit"}
          </button>
        </div>
      </form>
    </div>
  );
}
