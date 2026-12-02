import React, { useEffect, useMemo, useState } from "react";
import {
  Activity,
  AlertTriangle,
  ArrowUpRight,
  BellRing,
  Check,
  CheckCircle2,
  Compass,
  Copy,
  LocateFixed,
  Mail,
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
  buildLiveTrackUrl,
  getOrCreateSafetySessionId,
} from "./explore/liveTracking";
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
  const [copiedLink, setCopiedLink] = useState(false);

  const sessionId = useMemo(() => getOrCreateSafetySessionId(), []);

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

  const previewCoords = liveSampleCoords || [77.644897, 12.985931];
  const liveTrackUrl = buildLiveTrackUrl({
    sessionId,
    travelerName,
    destinationLabel: "Active Bengaluru Route",
    coords: previewCoords,
    offRouteMetres: config.deviationMeters + 45,
    thresholdMeters: config.deviationMeters,
  });

  function detectSampleGps() {
    if (!navigator.geolocation) return;
    navigator.geolocation.getCurrentPosition(
      (pos) => setLiveSampleCoords([pos.coords.longitude, pos.coords.latitude]),
      () => {},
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
      await sendBrevoDeviationAlert({
        config: saved,
        travelerName,
        destinationLabel: "Swami Vivekananda Road Metro Station",
        plannedRouteLabel: "Active Corridor · Wayora",
        coords: previewCoords,
        offRouteMetres: saved.deviationMeters + 45,
        accuracyM: liveSampleCoords ? 18 : 35,
        sessionId,
        isTest: true,
      });
      setLogs(loadAlertLogs());
      setTestStatus({
        kind: "ok",
        text: `Live map link + Brevo alert sent to ${saved.guardianEmail}!`,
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

  function copyTrackerUrl() {
    if (typeof navigator !== "undefined" && navigator.clipboard) {
      navigator.clipboard.writeText(liveTrackUrl).catch(() => {});
    }
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 2000);
  }

  const emailValid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(
    String(config.guardianEmail || "").trim(),
  );
  const isArmed = Boolean(config.enabled && emailValid);
  // Dynamic corridor envelope width for the visual HUD SVG (24px .. 64px)
  const corridorBandWidth = Math.round(
    22 + ((Math.min(2500, Math.max(100, config.deviationMeters)) - 100) / 2400) * 42,
  );

  return (
    <main className="sg-shell">
      <div className="wrap sg-stage">
        {/* COMMAND DECK HERO WITH LIVE RADAR & INTERACTIVE CORRIDOR VISUALIZER */}
        <section className="sg-command-deck">
          <div className="sg-deck-left">
            <div className="sg-deck-badge-row">
              <span className={`sg-sentinel-pill ${isArmed ? "armed" : "idle"}`}>
                <span className="sg-dot-pulse" />
                {isArmed
                  ? "SENTINEL ARMED · BREVO LIVE"
                  : !config.enabled
                    ? "SENTINEL PAUSED"
                    : "NEEDS GUARDIAN EMAIL"}
              </span>
              <span className="sg-session-tag">SID · {sessionId.slice(0, 12)}</span>
            </div>

            <h1>Wayora Sentinel</h1>
            <p className="sg-lead">
              Precision off-route corridor guard. Stray beyond your{" "}
              <strong>{config.deviationMeters} m</strong> envelope and Brevo automatically
              beams a <strong>live moving-map Wayora stream</strong> to your guardian.
            </p>

            <div className="sg-deck-controls">
              <label className="sg-tactile-switch">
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
                <span className="sg-switch-track">
                  <span className="sg-switch-thumb" />
                </span>
                <span>{config.enabled ? "Auto-Guard On" : "Auto-Guard Paused"}</span>
              </label>

              <a className="sg-action-lime" href="/explore">
                <Compass size={15} /> Start Guarded Navigation
              </a>
              <a className="sg-action-ghost" href={liveTrackUrl}>
                <Radio size={15} /> Open Live Tracker View <ArrowUpRight size={14} />
              </a>
            </div>
          </div>

          {/* RIGHT OF HERO: ANIMATED RADAR & DYNAMIC CORRIDOR ENVELOPE VISUALIZER */}
          <div className="sg-visualizer-frame">
            <div className="sg-viz-header">
              <span>CORRIDOR ENVELOPE · ±{config.deviationMeters}m</span>
              <span className="sg-viz-sub">2-TICK GPS CONFIRM</span>
            </div>
            <svg
              viewBox="0 0 420 200"
              className="sg-corridor-svg"
              role="img"
              aria-label={`Corridor deviation visualizer set to ${config.deviationMeters} meters`}
            >
              <defs>
                <pattern id="sg-blueprint" width="28" height="28" patternUnits="userSpaceOnUse">
                  <path
                    d="M 28 0 L 0 0 0 28"
                    fill="none"
                    stroke="rgba(148,163,184,0.08)"
                    strokeWidth="1"
                  />
                </pattern>
              </defs>
              <rect width="420" height="200" rx="14" fill="url(#sg-blueprint)" />

              {/* Safety envelope scaling live with custom deviationMeters */}
              <path
                d="M36 146 Q140 128 210 96 T384 56"
                fill="none"
                stroke="rgba(74, 222, 128, 0.14)"
                strokeWidth={corridorBandWidth}
                strokeLinecap="round"
              />
              <path
                d="M36 146 Q140 128 210 96 T384 56"
                fill="none"
                stroke="#22c55e"
                strokeWidth="3.5"
                strokeLinecap="round"
              />

              {/* Drift vector outside corridor */}
              <path
                d="M210 96 Q240 132 276 154"
                fill="none"
                stroke="#fb7185"
                strokeWidth="2.5"
                strokeDasharray="4 5"
              />
              {/* Pulsing drifted traveler dot */}
              <circle cx="276" cy="154" r="14" fill="rgba(251,113,133,0.22)" />
              <circle cx="276" cy="154" r="6" fill="#fb7185" stroke="#fff" strokeWidth="2" />

              {/* Beacon Signal to Guardian node */}
              <path
                d="M282 148 Q330 128 362 146"
                fill="none"
                stroke="#38bdf8"
                strokeWidth="1.8"
                strokeDasharray="3 4"
              />
              <rect
                x="306"
                y="136"
                width="102"
                height="34"
                rx="8"
                fill="rgba(11,19,23,0.92)"
                stroke="rgba(56,189,248,0.45)"
              />
              <text x="316" y="151" fill="#7dd3fc" fontSize="9.5" fontWeight="700">
                GUARDIAN ALERT
              </text>
              <text x="316" y="163" fill="#e2e8f0" fontSize="8.5" fontFamily="Consolas, monospace">
                Brevo + Live /track
              </text>

              <circle cx="36" cy="146" r="5" fill="#c5f36a" />
              <circle cx="384" cy="56" r="5" fill="#4ade80" />
            </svg>
          </div>
        </section>

        {/* SCULPTED SPLIT WORKSPACE */}
        <div className="sg-workspace-grid">
          {/* LEFT: GUARDIAN POLICY & PRECISION THRESHOLD CONSOLE */}
          <form className="sg-vault-card" onSubmit={handleSave}>
            <div className="sg-section-head">
              <div>
                <h2>
                  <Sliders size={17} /> Threshold &amp; Guardian Policy
                </h2>
                <small>Customize allowed drift before automatic dispatch</small>
              </div>
              {savedNotice && (
                <span className="sg-saved-chip">
                  <CheckCircle2 size={13} /> Saved
                </span>
              )}
            </div>

            <div className="sg-dial-deck">
              <div className="sg-dial-value">
                <small>DRIFT LIMIT</small>
                <strong>{config.deviationMeters}</strong>
                <span>metres</span>
              </div>
              <div className="sg-dial-controls">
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
                <div className="sg-preset-strip">
                  {PRESET_METERS.map((m) => (
                    <button
                      key={m}
                      type="button"
                      aria-pressed={config.deviationMeters === m}
                      onClick={() =>
                        setConfig((c) => ({ ...c, deviationMeters: m }))
                      }
                    >
                      {m >= 1000 ? `${m / 1000} km` : `${m}m`}
                    </button>
                  ))}
                  <input
                    type="number"
                    className="sg-num-input"
                    min={50}
                    max={10000}
                    step={25}
                    aria-label="Custom deviation threshold in meters"
                    value={config.deviationMeters}
                    onChange={(e) =>
                      setConfig((c) => ({
                        ...c,
                        deviationMeters: Number(e.target.value) || 500,
                      }))
                    }
                  />
                </div>
              </div>
            </div>

            <div className="sg-fields-row">
              <label>
                Guardian Name
                <input
                  type="text"
                  placeholder="e.g. Mom, Aarav"
                  value={config.guardianName}
                  onChange={(e) =>
                    setConfig((c) => ({ ...c, guardianName: e.target.value }))
                  }
                />
              </label>

              <label>
                Guardian Email (Brevo target)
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
                Your Alert Name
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
                Alert Cooldown
                <select
                  value={config.cooldownMinutes}
                  onChange={(e) =>
                    setConfig((c) => ({
                      ...c,
                      cooldownMinutes: Number(e.target.value),
                    }))
                  }
                >
                  <option value={2}>2 min interval</option>
                  <option value={5}>5 min interval</option>
                  <option value={10}>10 min interval</option>
                  <option value={15}>15 min interval</option>
                </select>
              </label>
            </div>

            <label className="sg-note-field">
              Note Included in Guardian Dispatch
              <textarea
                rows={2}
                value={config.customNote}
                onChange={(e) =>
                  setConfig((c) => ({ ...c, customNote: e.target.value }))
                }
              />
            </label>

            <div className="sg-channels-strip">
              <span className="sg-chan active">
                <Mail size={13} /> Brevo Live Email
              </span>
              <span className="sg-chan active">
                <Radio size={13} /> Live Map Stream (/track)
              </span>
              <span className="sg-chan muted">
                <MessageSquare size={13} /> WhatsApp (Extensible)
              </span>
              <span className="sg-chan muted">
                <PhoneCall size={13} /> SMS (Extensible)
              </span>
            </div>

            <div className="sg-vault-actions">
              <button type="submit" className="sg-action-lime">
                <Save size={15} /> Save Policy
              </button>
              <button
                type="button"
                className="sg-action-ghost"
                disabled={sendingTest || !emailValid}
                onClick={handleSendTest}
              >
                <Send size={14} />{" "}
                {sendingTest ? "Sending via Brevo…" : "Send Live Test Email"}
              </button>
            </div>

            {testStatus.text && (
              <div className={`sg-toast ${testStatus.kind}`}>
                {testStatus.kind === "ok" ? (
                  <CheckCircle2 size={15} />
                ) : (
                  <AlertTriangle size={15} />
                )}
                <span>{testStatus.text}</span>
              </div>
            )}
          </form>

          {/* RIGHT: LIVE MOVING TRACKER STREAM CARD & TIMELINE */}
          <div className="sg-right-col">
            <div className="sg-vault-card sg-stream-card">
              <div className="sg-section-head">
                <div>
                  <h2>
                    <Radio size={17} /> Wayora Live Tracker Link
                  </h2>
                  <small>Streams moving GPS coordinates in real time on our site</small>
                </div>
                <button
                  type="button"
                  className="sg-chip-btn"
                  onClick={detectSampleGps}
                >
                  <LocateFixed size={13} /> Refresh GPS
                </button>
              </div>

              <div className="sg-url-bar">
                <code>{liveTrackUrl}</code>
                <button type="button" onClick={copyTrackerUrl} title="Copy live tracking link">
                  {copiedLink ? <Check size={14} /> : <Copy size={14} />}
                </button>
              </div>

              <div className="sg-stream-actions">
                <a className="sg-action-lime" href={liveTrackUrl}>
                  Open Live Moving Map in Wayora →
                </a>
                <a
                  className="sg-action-ghost"
                  href={`https://maps.google.com/?q=${previewCoords[1].toFixed(6)},${previewCoords[0].toFixed(6)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Google Maps Fallback <ArrowUpRight size={13} />
                </a>
              </div>
            </div>

            <div className="sg-vault-card">
              <div className="sg-section-head">
                <div>
                  <h2>
                    <Activity size={17} /> Dispatch Audit Timeline
                  </h2>
                  <small>Real-time off-route &amp; test dispatches</small>
                </div>
                <span className="sg-count-chip">{logs.length}</span>
              </div>

              {logs.length === 0 ? (
                <div className="sg-empty-state">
                  <ShieldAlert size={18} />
                  <span>
                    No dispatches yet. Save a guardian email and tap{" "}
                    <strong>Send Live Test Email</strong> to test Brevo delivery + open
                    the moving Wayora map stream.
                  </span>
                </div>
              ) : (
                <ul className="sg-timeline">
                  {logs.map((entry) => (
                    <li key={entry.id} className={entry.status}>
                      <span className="sg-tl-dot" />
                      <div className="sg-tl-body">
                        <div className="sg-tl-top">
                          <strong>{entry.type}</strong>
                          <span>{entry.status === "sent" ? "Delivered ✓" : "Failed"}</span>
                        </div>
                        <small>
                          {entry.recipientEmail} ·{" "}
                          {DateTime.fromMillis(entry.createdAt)
                            .setZone("Asia/Kolkata")
                            .toFormat("d LLL, h:mm a")}{" "}
                          · Drift {entry.offRouteMetres}m / {entry.thresholdMeters}m
                        </small>
                        {entry.detail && <em>{entry.detail}</em>}
                      </div>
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
