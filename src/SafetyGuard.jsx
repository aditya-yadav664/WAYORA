import React, { useEffect, useState } from "react";
import {
  Activity,
  AlertTriangle,
  BellRing,
  CheckCircle2,
  Compass,
  LocateFixed,
  Mail,
  MapPin,
  MessageSquare,
  PhoneCall,
  Radio,
  Save,
  Send,
  ShieldAlert,
  ShieldCheck,
  Sliders,
} from "lucide-react";
import { DateTime } from "luxon";
import {
  loadAlertLogs,
  loadSafetyConfig,
  saveSafetyConfig,
  sendBrevoDeviationAlert,
} from "./explore/safetyAlerts";
import "./safety-guard.css";

const PRESET_METERS = [200, 350, 500, 750, 1000, 1500];

export function SafetyGuard({ user, sharedProfile }) {
  const [config, setConfig] = useState(loadSafetyConfig);
  const [logs, setLogs] = useState(loadAlertLogs);
  const [savedNotice, setSavedNotice] = useState(false);
  const [sendingTest, setSendingTest] = useState(false);
  const [testStatus, setTestStatus] = useState({ kind: "", text: "" });
  const [liveSampleCoords, setLiveSampleCoords] = useState(null);
  const [locStatus, setLocStatus] = useState("Ready on demand");

  const travelerName =
    config.senderName?.trim() ||
    sharedProfile?.fullName?.trim() ||
    user?.user_metadata?.full_name ||
    user?.email?.split("@")[0] ||
    "Aditya Yadav";

  useEffect(() => {
    const syncLogs = () => setLogs(loadAlertLogs());
    window.addEventListener("storage", syncLogs);
    return () => window.removeEventListener("storage", syncLogs);
  }, []);

  function detectSampleGps() {
    if (!navigator.geolocation) {
      setLocStatus("GPS unavailable — fallback preview ready");
      return;
    }
    setLocStatus("Acquiring GPS…");
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLiveSampleCoords([pos.coords.longitude, pos.coords.latitude]);
        setLocStatus(
          `Locked (${pos.coords.latitude.toFixed(4)}, ${pos.coords.longitude.toFixed(4)})`,
        );
      },
      () => setLocStatus("GPS blocked — preview coordinates used for test"),
      { enableHighAccuracy: false, maximumAge: 60000, timeout: 6000 },
    );
  }

  function handleSave(e) {
    e.preventDefault();
    const saved = saveSafetyConfig(config);
    setConfig(saved);
    setSavedNotice(true);
    setTimeout(() => setSavedNotice(false), 2600);
  }

  async function handleSendTest() {
    setTestStatus({ kind: "", text: "" });
    const saved = saveSafetyConfig(config);
    setConfig(saved);
    setSendingTest(true);
    try {
      const coords = liveSampleCoords || [77.644897, 12.985931];
      await sendBrevoDeviationAlert({
        config: saved,
        travelerName,
        destinationLabel: "Swami Vivekananda Road Metro Station",
        plannedRouteLabel: "Safe Corridor Test · Wayora",
        coords,
        offRouteMetres: saved.deviationMeters + 45,
        accuracyM: liveSampleCoords ? 18 : 35,
        isTest: true,
      });
      setLogs(loadAlertLogs());
      setTestStatus({
        kind: "ok",
        text: `Test email dispatched via Brevo to ${saved.guardianEmail}!`,
      });
    } catch (err) {
      setLogs(loadAlertLogs());
      setTestStatus({
        kind: "err",
        text: err?.message || "Failed to send Brevo test alert.",
      });
    } finally {
      setSendingTest(false);
    }
  }

  const emailValid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(
    String(config.guardianEmail || "").trim(),
  );
  const isArmed = Boolean(config.enabled && emailValid);

  return (
    <main className="sg-shell">
      <div className="wrap sg-container">
        {/* TOP EXECUTIVE HEADER */}
        <section className="sg-topbar">
          <div>
            <span className="sg-eyebrow">
              <ShieldCheck size={14} /> WAYORA GUARDIAN SHIELD
            </span>
            <h1>Automated Route Deviation &amp; Guardian Alert Protocol</h1>
            <p className="sg-subtitle">
              Set a strict route corridor threshold. Whenever live turn-by-turn
              navigation detects that you deviate past your limit, Wayora dispatches
              an instant live-location email via Brevo to your appointed guardian.
            </p>
          </div>
          <div className="sg-topbar-actions">
            <label className="sg-arm-switch">
              <input
                type="checkbox"
                checked={config.enabled}
                onChange={(e) => {
                  const next = saveSafetyConfig({
                    ...config,
                    enabled: e.target.checked,
                  });
                  setConfig(next);
                }}
              />
              <span>{config.enabled ? "Shield Armed" : "Shield Paused"}</span>
            </label>
            <a className="sg-explore-cta" href="/explore">
              <Compass size={15} /> Open Live Navigation
            </a>
          </div>
        </section>

        {/* TELEMETRY KPI STRIP */}
        <section className="sg-kpi-strip" aria-label="Guardian Shield status summary">
          <div className={`sg-kpi-card ${isArmed ? "armed" : "warn"}`}>
            <small>ACTIVE MONITOR</small>
            <strong>
              {isArmed
                ? "Armed for Navigation"
                : !config.enabled
                  ? "Paused by User"
                  : "Needs Guardian Email"}
            </strong>
            <span>Auto-triggers during active Explore navigation</span>
          </div>

          <div className="sg-kpi-card">
            <small>DEVIATION THRESHOLD</small>
            <strong className="sg-num">{config.deviationMeters} m</strong>
            <span>2-tick GPS confirmation + {config.cooldownMinutes}m cooldown</span>
          </div>

          <div className="sg-kpi-card">
            <small>DISPATCH ENGINE</small>
            <strong>Brevo Transactional Email</strong>
            <span>Includes live Google Maps pin · SMS &amp; WhatsApp expandable</span>
          </div>
        </section>

        {/* ASYMMETRIC BENTO GRID */}
        <div className="sg-bento">
          {/* LEFT: GUIDELINES & TRUSTED GUARDIAN FORM */}
          <form className="sg-panel" onSubmit={handleSave}>
            <div className="sg-panel-head">
              <div>
                <h2>
                  <Sliders size={18} /> Route Deviation Guideline &amp; Guardian
                </h2>
                <small>Saved locally &amp; enforced live during navigation</small>
              </div>
              {savedNotice && (
                <span className="sg-saved-pill">
                  <CheckCircle2 size={13} /> Guideline Saved
                </span>
              )}
            </div>

            <div className="sg-threshold-box">
              <div className="sg-threshold-top">
                <span>Maximum allowed off-route drift</span>
                <strong className="sg-threshold-readout">
                  {config.deviationMeters} m
                </strong>
              </div>

              <input
                type="range"
                min={100}
                max={2500}
                step={50}
                value={Math.min(2500, Math.max(100, config.deviationMeters))}
                onChange={(e) =>
                  setConfig((c) => ({
                    ...c,
                    deviationMeters: Number(e.target.value),
                  }))
                }
              />

              <div className="sg-preset-row">
                {PRESET_METERS.map((m) => (
                  <button
                    key={m}
                    type="button"
                    aria-pressed={config.deviationMeters === m}
                    onClick={() =>
                      setConfig((c) => ({ ...c, deviationMeters: m }))
                    }
                  >
                    {m >= 1000 ? `${m / 1000} km` : `${m} m`}
                  </button>
                ))}
                <label className="sg-custom-m">
                  Custom (m):
                  <input
                    type="number"
                    min={50}
                    max={10000}
                    step={25}
                    value={config.deviationMeters}
                    onChange={(e) =>
                      setConfig((c) => ({
                        ...c,
                        deviationMeters: Number(e.target.value) || 500,
                      }))
                    }
                  />
                </label>
              </div>
            </div>

            <div className="sg-form-grid">
              <label>
                Appointed Guardian Name
                <input
                  type="text"
                  placeholder="e.g. Mom, Rahul, Sister"
                  value={config.guardianName}
                  onChange={(e) =>
                    setConfig((c) => ({ ...c, guardianName: e.target.value }))
                  }
                />
              </label>

              <label>
                Appointed Guardian Email (Brevo target)
                <input
                  type="email"
                  required
                  placeholder="guardian@example.com"
                  value={config.guardianEmail}
                  onChange={(e) =>
                    setConfig((c) => ({ ...c, guardianEmail: e.target.value }))
                  }
                />
              </label>

              <label>
                Your Name on Alert Email
                <input
                  type="text"
                  placeholder={travelerName}
                  value={config.senderName}
                  onChange={(e) =>
                    setConfig((c) => ({ ...c, senderName: e.target.value }))
                  }
                />
              </label>

              <label>
                Alert Re-send Cooldown
                <select
                  value={config.cooldownMinutes}
                  onChange={(e) =>
                    setConfig((c) => ({
                      ...c,
                      cooldownMinutes: Number(e.target.value),
                    }))
                  }
                >
                  <option value={2}>Every 2 minutes</option>
                  <option value={5}>Every 5 minutes</option>
                  <option value={10}>Every 10 minutes</option>
                  <option value={15}>Every 15 minutes</option>
                </select>
              </label>
            </div>

            <label className="sg-field-full">
              Emergency Guideline Note for Guardian
              <textarea
                rows={2}
                value={config.customNote}
                onChange={(e) =>
                  setConfig((c) => ({ ...c, customNote: e.target.value }))
                }
                placeholder="Instructions shown inside the alert email…"
              />
            </label>

            <label className="sg-checkbox-row">
              <input
                type="checkbox"
                checked={config.includeLiveLocation}
                onChange={(e) =>
                  setConfig((c) => ({
                    ...c,
                    includeLiveLocation: e.target.checked,
                  }))
                }
              />
              <span>
                Attach live GPS coordinates + direct Google Maps pin link in every
                alert email
              </span>
            </label>

            <div className="sg-channels-box">
              <small>ALERT DELIVERY CHANNELS</small>
              <div className="sg-channel-pills">
                <span className="sg-ch active">
                  <Mail size={13} /> Brevo Email · Active
                </span>
                <span className="sg-ch soon">
                  <MessageSquare size={13} /> WhatsApp Alert · Extensible
                </span>
                <span className="sg-ch soon">
                  <PhoneCall size={13} /> SMS Fallback · Extensible
                </span>
              </div>
            </div>

            <div className="sg-panel-footer">
              <button type="submit" className="sg-btn-primary">
                <Save size={15} /> Save Safety Guideline
              </button>
              <button
                type="button"
                className="sg-btn-secondary"
                disabled={sendingTest || !emailValid}
                onClick={handleSendTest}
              >
                <Send size={14} />{" "}
                {sendingTest ? "Sending via Brevo…" : "Send Live Test Email"}
              </button>
            </div>

            {testStatus.text && (
              <div className={`sg-status-banner ${testStatus.kind}`}>
                {testStatus.kind === "ok" ? (
                  <CheckCircle2 size={15} />
                ) : (
                  <AlertTriangle size={15} />
                )}
                <span>{testStatus.text}</span>
              </div>
            )}
          </form>

          {/* RIGHT: EMAIL TELEMETRY PREVIEW + GPS LOCK + AUDIT LOG */}
          <div className="sg-right-stack">
            <div className="sg-panel sg-preview-card">
              <div className="sg-panel-head">
                <div>
                  <h2>
                    <BellRing size={17} /> Guardian Email Dispatch Preview
                  </h2>
                  <small>Exact live-location payload sent when off-route triggers</small>
                </div>
                <button
                  type="button"
                  className="sg-mini-gps"
                  onClick={detectSampleGps}
                >
                  <LocateFixed size={13} /> Lock GPS
                </button>
              </div>

              <div className="sg-email-mock">
                <div className="sg-email-meta">
                  <div>
                    <strong>To:</strong>{" "}
                    {config.guardianEmail || "Set guardian email on left"}
                  </div>
                  <div>
                    <strong>Subject:</strong>{" "}
                    <span className="sg-alert-text">
                      [WAYORA ALERT] {travelerName} deviated{" "}
                      {config.deviationMeters + 45}m off route
                    </span>
                  </div>
                </div>
                <div className="sg-email-body">
                  <p>
                    Route deviation detected past your{" "}
                    <strong>{config.deviationMeters} m</strong> guideline.
                  </p>
                  <div className="sg-email-gps-pill">
                    <MapPin size={14} />
                    <span>
                      {liveSampleCoords
                        ? `${liveSampleCoords[1].toFixed(5)}, ${liveSampleCoords[0].toFixed(5)} · Google Maps Link`
                        : `Live GPS Pin Included (${locStatus})`}
                    </span>
                  </div>
                </div>
              </div>
            </div>

            <div className="sg-panel sg-log-card">
              <div className="sg-panel-head">
                <div>
                  <h2>
                    <Activity size={17} /> Alert Dispatch Log
                  </h2>
                  <small>Recent Brevo emails &amp; deviation triggers</small>
                </div>
                <span className="sg-count-pill">{logs.length}</span>
              </div>

              {logs.length === 0 ? (
                <div className="sg-empty-log">
                  <ShieldAlert size={18} />
                  <span>
                    No deviation alerts dispatched yet. Use{" "}
                    <strong>Send Live Test Email</strong> once your guardian email is
                    entered to verify Brevo delivery.
                  </span>
                </div>
              ) : (
                <ul className="sg-log-list">
                  {logs.map((entry) => (
                    <li key={entry.id} className={entry.status}>
                      <div>
                        <strong>
                          {entry.type} · {entry.recipientEmail}
                        </strong>
                        <small>
                          {DateTime.fromMillis(entry.createdAt)
                            .setZone("Asia/Kolkata")
                            .toFormat("d LLL, h:mm a")}{" "}
                          · Drift {entry.offRouteMetres}m / {entry.thresholdMeters}m
                        </small>
                        {entry.detail && (
                          <em className="sg-err-detail">{entry.detail}</em>
                        )}
                      </div>
                      <span className={`sg-log-badge ${entry.status}`}>
                        {entry.status === "sent" ? "Delivered ✓" : "Error"}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </div>
      </div>
    </main>
  );
}
