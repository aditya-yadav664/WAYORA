import React, { useEffect, useMemo, useState } from "react";
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  ArrowUpRight,
  Check,
  CheckCircle2,
  Compass,
  Copy,
  LocateFixed,
  Mail,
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
  subscribeLiveTrack,
} from "./explore/liveTracking";
import {
  loadAlertLogs,
  loadSafetyConfig,
  saveSafetyConfig,
  sendBrevoDeviationAlert,
} from "./explore/safetyAlerts";
import "./safety-guard.css";

const PRESET_METERS = [200, 350, 500, 750, 1000, 1500];

export function SafetyGuard({ user, sharedProfile, onSignIn }) {
  const userId = user?.id || "";
  const [config, setConfig] = useState(() => loadSafetyConfig(userId));
  const [driftDraft, setDriftDraft] = useState(() =>
    String(loadSafetyConfig(userId).deviationMeters),
  );
  const [logs, setLogs] = useState(() => loadAlertLogs(userId));
  const [savedNotice, setSavedNotice] = useState(false);
  const [sendingTest, setSendingTest] = useState(false);
  const [testStatus, setTestStatus] = useState({ kind: "", text: "" });
  const [liveSampleCoords, setLiveSampleCoords] = useState(null);
  const [liveAccuracyM, setLiveAccuracyM] = useState(null);
  const [copiedLink, setCopiedLink] = useState(false);

  const sessionId = useMemo(
    () => (userId ? getOrCreateSafetySessionId(userId) : ""),
    [userId],
  );

  useEffect(() => {
    const nextCfg = loadSafetyConfig(userId);
    setConfig(nextCfg);
    setDriftDraft(String(nextCfg.deviationMeters));
    setLogs(loadAlertLogs(userId));
  }, [userId]);

  function applyDriftMeters(val) {
    setConfig((c) => ({ ...c, deviationMeters: val }));
    setDriftDraft(String(val));
  }

  function commitDriftDraft() {
    const parsed = Number(driftDraft);
    const clamped =
      !driftDraft.trim() || !Number.isFinite(parsed) || parsed < 200
        ? 200
        : Math.min(10000, Math.round(parsed));
    applyDriftMeters(clamped);
    return clamped;
  }

  useEffect(() => {
    if (!sessionId) return;
    return subscribeLiveTrack(sessionId, (snap) => {
      if (Array.isArray(snap?.coords) && snap.coords.length >= 2) {
        setLiveSampleCoords(snap.coords);
        if (snap.accuracyM) setLiveAccuracyM(snap.accuracyM);
      }
    });
  }, [sessionId]);

  useEffect(() => {
    const syncLogs = () => setLogs(loadAlertLogs(userId));
    window.addEventListener("storage", syncLogs);
    return () => window.removeEventListener("storage", syncLogs);
  }, [userId]);

  const travelerName =
    config.senderName?.trim() ||
    sharedProfile?.fullName?.trim() ||
    user?.user_metadata?.full_name ||
    user?.email?.split("@")[0] ||
    "Wayora Commuter";

  function requestLiveGpsCoords() {
    return new Promise((resolve, reject) => {
      if (!navigator.geolocation) {
        reject(new Error("Device GPS is unavailable on this browser."));
        return;
      }
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          const c = [pos.coords.longitude, pos.coords.latitude];
          setLiveSampleCoords(c);
          setLiveAccuracyM(Math.round(pos.coords.accuracy || 25));
          resolve({ coords: c, accuracyM: Math.round(pos.coords.accuracy || 25) });
        },
        () => {
          navigator.geolocation.getCurrentPosition(
            (pos) => {
              const c = [pos.coords.longitude, pos.coords.latitude];
              setLiveSampleCoords(c);
              setLiveAccuracyM(Math.round(pos.coords.accuracy || 35));
              resolve({ coords: c, accuracyM: Math.round(pos.coords.accuracy || 35) });
            },
            () => reject(new Error("Allow location permission so your live GPS coordinates can be sent in the test email.")),
            { enableHighAccuracy: false, maximumAge: 60000, timeout: 7000 },
          );
        },
        { enableHighAccuracy: true, maximumAge: 15000, timeout: 8000 },
      );
    });
  }

  if (!user) {
    return (
      <main className="sg-shell">
        <div className="wrap sg-stage">
          <section className="sg-command-deck">
            <div className="sg-deck-left">
              <div className="sg-deck-badge-row">
                <span className="sg-sentinel-pill idle">
                  <span className="sg-dot-pulse" />
                  PERSONAL SETTINGS · SIGN-IN REQUIRED
                </span>
              </div>
              <h1>Wayora SafeTrack</h1>
              <p className="sg-lead">
                Guardian guidelines, drift thresholds, and your personal live-tracking
                link are private to your account. Sign in with Google to configure{" "}
                <strong>Wayora SafeTrack</strong> — appointed guardians can open your
                shared <code>/track</code> link without signing in.
              </p>
              <div className="sg-deck-controls">
                <button
                  type="button"
                  className="sg-action-lime"
                  onClick={() => onSignIn?.()}
                >
                  Sign in with Google <ArrowRight size={15} />
                </button>
                <a className="sg-action-ghost" href="/explore">
                  <Compass size={15} /> Back to Explorer
                </a>
              </div>
            </div>

            <div className="sg-visualizer-frame">
              <div className="sg-viz-header">
                <span>CORRIDOR ENVELOPE · ±500m</span>
                <span className="sg-viz-sub">GUARDED NAVIGATION</span>
              </div>
              <svg viewBox="0 0 420 200" className="sg-corridor-svg" role="img" aria-label="Wayora Sentinel preview">
                <rect width="420" height="200" rx="14" fill="#070b0d" />
                <path
                  d="M36 146 Q140 128 210 96 T384 56"
                  fill="none"
                  stroke="rgba(74, 222, 128, 0.16)"
                  strokeWidth="30"
                  strokeLinecap="round"
                />
                <path
                  d="M36 146 Q140 128 210 96 T384 56"
                  fill="none"
                  stroke="#22c55e"
                  strokeWidth="3.5"
                  strokeLinecap="round"
                />
                <circle cx="36" cy="146" r="5" fill="#c5f36a" />
                <circle cx="384" cy="56" r="5" fill="#4ade80" />
              </svg>
            </div>
          </section>
        </div>
      </main>
    );
  }

  const liveTrackUrl = buildLiveTrackUrl({
    sessionId,
    travelerName,
    destinationLabel: "Active Live Route",
    coords: liveSampleCoords,
    offRouteMetres: 0,
    thresholdMeters: config.deviationMeters,
  });

  function handleSave(e) {
    e.preventDefault();
    const saved = saveSafetyConfig(config, userId);
    setConfig(saved);
    setSavedNotice(true);
    setTimeout(() => setSavedNotice(false), 2600);
  }

  async function handleSendTest() {
    setTestStatus({ kind: "", text: "" });
    const saved = saveSafetyConfig(config, userId);
    setConfig(saved);
    setSendingTest(true);
    try {
      const gps = liveSampleCoords
        ? { coords: liveSampleCoords, accuracyM: liveAccuracyM }
        : await requestLiveGpsCoords();
      await sendBrevoDeviationAlert({
        config: saved,
        userId,
        travelerName,
        destinationLabel: "Live GPS Test Check",
        plannedRouteLabel: "Guardian Live Link Verification",
        coords: gps.coords,
        offRouteMetres: 0,
        accuracyM: gps.accuracyM,
        sessionId,
        isTest: true,
      });
      setLogs(loadAlertLogs(userId));
      setTestStatus({
        kind: "ok",
        text: `Test alert with your real live GPS sent to ${saved.guardianEmail}!`,
      });
    } catch (err) {
      setLogs(loadAlertLogs(userId));
      setTestStatus({
        kind: "err",
        text: err?.message || "Failed to send test alert email.",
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
  const corridorBandWidth = Math.round(
    22 + ((Math.min(2500, Math.max(100, config.deviationMeters)) - 100) / 2400) * 42,
  );

  return (
    <main className="sg-shell">
      <div className="wrap sg-stage">
        {/* COMMAND DECK HERO WITH INTERACTIVE CORRIDOR VISUALIZER */}
        <section className="sg-command-deck">
          <div className="sg-deck-left">
            <div className="sg-deck-badge-row">
              <span className={`sg-sentinel-pill ${isArmed ? "armed" : "idle"}`}>
                <span className="sg-dot-pulse" />
                {isArmed
                  ? "SAFETRACK ARMED · LIVE ALERTS ACTIVE"
                  : !config.enabled
                    ? "SAFETRACK PAUSED"
                    : "NEEDS GUARDIAN EMAIL"}
              </span>
              <span className="sg-session-tag">SID · {sessionId.slice(0, 14)}</span>
            </div>

            <h1>Wayora SafeTrack</h1>
            <p className="sg-lead">
              Precision off-route corridor guard. Deviation is measured strictly from your{" "}
              <strong>original planned route</strong> (even if the map reroutes) — stray
              beyond <strong>{config.deviationMeters} m</strong> and Wayora automatically
              sends a <strong>live moving-map link</strong> to your guardian.
            </p>

            <div className="sg-deck-controls">
              <label className="sg-tactile-switch">
                <input
                  type="checkbox"
                  checked={config.enabled}
                  onChange={(e) => {
                    const next = saveSafetyConfig(
                      { ...config, enabled: e.target.checked },
                      userId,
                    );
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

          <div className="sg-visualizer-frame">
            <div className="sg-viz-header">
              <span>ORIGINAL ROUTE ENVELOPE · ±{config.deviationMeters}m</span>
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

              <path
                d="M210 96 Q240 132 276 154"
                fill="none"
                stroke="#fb7185"
                strokeWidth="2.5"
                strokeDasharray="4 5"
              />
              <circle cx="276" cy="154" r="14" fill="rgba(251,113,133,0.22)" />
              <circle cx="276" cy="154" r="6" fill="#fb7185" stroke="#fff" strokeWidth="2" />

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
                Email + Live /track
              </text>

              <circle cx="36" cy="146" r="5" fill="#c5f36a" />
              <circle cx="384" cy="56" r="5" fill="#4ade80" />
            </svg>
          </div>
        </section>

        {/* SCULPTED SPLIT WORKSPACE */}
        <div className="sg-workspace-grid">
          <form className="sg-vault-card" onSubmit={handleSave}>
            <div className="sg-section-head">
              <div>
                <h2>
                  <Sliders size={17} /> Threshold &amp; Guardian Policy
                </h2>
                <small>Customize allowed drift from your original route</small>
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
                  min={200}
                  max={2500}
                  step={50}
                  value={Math.min(2500, Math.max(200, config.deviationMeters))}
                  onChange={(e) => applyDriftMeters(Number(e.target.value))}
                />
                <div className="sg-preset-strip">
                  {PRESET_METERS.map((m) => (
                    <button
                      key={m}
                      type="button"
                      aria-pressed={config.deviationMeters === m}
                      onClick={() => applyDriftMeters(m)}
                    >
                      {m >= 1000 ? `${m / 1000} km` : `${m}m`}
                    </button>
                  ))}
                  <input
                    type="text"
                    inputMode="numeric"
                    className="sg-num-input"
                    aria-label="Custom deviation threshold in meters"
                    value={driftDraft}
                    onChange={(e) => {
                      const raw = e.target.value.replace(/[^\d]/g, "");
                      setDriftDraft(raw);
                      const num = Number(raw);
                      if (raw && Number.isFinite(num) && num >= 200) {
                        setConfig((c) => ({
                          ...c,
                          deviationMeters: Math.min(10000, Math.round(num)),
                        }));
                      }
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        commitDriftDraft();
                      }
                    }}
                    onBlur={commitDriftDraft}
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
                Guardian Email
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
                <Mail size={13} /> Automated Email Alert
              </span>
              <span className="sg-chan active">
                <Radio size={13} /> Live Map Stream (/track)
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
                {sendingTest ? "Locating GPS & Sending…" : "Send Live Test Email"}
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

          {/* RIGHT: USER-SPECIFIC LIVE TRACKER LINK & TIMELINE */}
          <div className="sg-right-col">
            <div className="sg-vault-card sg-stream-card">
              <div className="sg-section-head">
                <div>
                  <h2>
                    <Radio size={17} /> Your Personal Live Tracker Link
                  </h2>
                  <small>
                    Streams automatically whenever SafeTrack is ON and Wayora is open
                  </small>
                </div>
                <span className="sg-saved-chip">
                  <LocateFixed size={12} />{" "}
                  {liveSampleCoords ? "GPS Streaming" : config.enabled ? "Connecting GPS…" : "Paused"}
                </span>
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
                {liveSampleCoords && (
                  <a
                    className="sg-action-ghost"
                    href={`https://maps.google.com/?q=${liveSampleCoords[1].toFixed(6)},${liveSampleCoords[0].toFixed(6)}`}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    Google Maps <ArrowUpRight size={13} />
                  </a>
                )}
              </div>
            </div>

            <div className="sg-vault-card">
              <div className="sg-section-head">
                <div>
                  <h2>
                    <Activity size={17} /> Dispatch Audit Timeline
                  </h2>
                  <small>Real-time off-route &amp; live test dispatches</small>
                </div>
                <span className="sg-count-chip">{logs.length}</span>
              </div>

              {logs.length === 0 ? (
                <div className="sg-empty-state">
                  <ShieldAlert size={18} />
                  <span>
                    No dispatches yet. Save a guardian email and tap{" "}
                    <strong>Send Live Test Email</strong> to verify email delivery with
                    your real live GPS location.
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
