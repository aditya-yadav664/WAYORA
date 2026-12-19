import React, { useEffect, useState } from "react";
import {
  Activity,
  Camera,
  CloudRain,
  Lock,
  Mic,
  ShieldCheck,
  User,
  Users,
  X,
} from "lucide-react";
import {
  clearLocalVaultEntries,
  exportVaultEvidenceBundle,
  loadVaultRetentionDays,
  saveVaultRetentionDays,
} from "./explore/incidentVault";
import {
  loadFeatureSettings,
  saveFeatureSettings,
} from "./explore/featureSettings";
import {
  loadSafetyConfig,
  saveSafetyConfig,
} from "./explore/safetyAlerts";
import {
  isGoogleDriveMarkedGranted,
  requestGoogleDrivePermission,
} from "./explore/googleDriveSos";
import { supabase } from "./supabase";

const TABS = [
  { id: "profile", label: "Profile & Guardian", icon: User },
  { id: "safetrack", label: "SafeTrack & SOS", icon: ShieldCheck },
  { id: "hazards", label: "Hazards & Weather", icon: CloudRain },
  { id: "monitoring", label: "Voice & Sensors", icon: Mic },
  { id: "vehicle_coride", label: "Cab & Co-Ride", icon: Users },
  { id: "permissions", label: "Permissions", icon: Lock },
];

export function SettingsModal({
  open,
  initialTab = "profile",
  onClose,
  user,
  profile,
  profileDraft,
  setProfileDraft,
  profileFocusGuardian,
  enableSafeTrackAfterSave,
  profileSaving,
  profileError,
  onSubmitProfile,
}) {
  const userId = user?.id || "";
  const [activeTab, setActiveTab] = useState(initialTab);
  const [features, setFeatures] = useState(() => loadFeatureSettings(userId));
  const [safetyExtra, setSafetyExtra] = useState(() => loadSafetyConfig(userId));
  const [retentionDays, setRetentionDays] = useState(() => loadVaultRetentionDays(userId));
  const [vaultNote, setVaultNote] = useState("");
  const [permState, setPermState] = useState({
    location: "prompt",
    camera: "prompt",
    microphone: "prompt",
    notifications: "prompt",
    motionSensors: "prompt",
    backgroundBattery: "prompt",
    overlay: "prompt",
    wakeStatus: "stopped",
  });

  useEffect(() => {
    if (open) {
      setActiveTab(initialTab || "profile");
      setFeatures(loadFeatureSettings(userId));
      setSafetyExtra(loadSafetyConfig(userId));
      setRetentionDays(loadVaultRetentionDays(userId));
      setVaultNote("");
      void refreshPermissions();
      const onRefresh = () => {
        void refreshPermissions();
      };
      window.WAYORA_NATIVE_PERM_REFRESH = onRefresh;
      return () => {
        if (window.WAYORA_NATIVE_PERM_REFRESH === onRefresh) {
          delete window.WAYORA_NATIVE_PERM_REFRESH;
        }
      };
    }
    return undefined;
  }, [open, initialTab, userId]);

  async function refreshPermissions() {
    const next = {
      location: "prompt",
      camera: "prompt",
      microphone: "prompt",
      notifications: "prompt",
      motionSensors: typeof window !== "undefined" && window.DeviceMotionEvent ? "granted" : "prompt",
      backgroundBattery: "prompt",
      overlay: "prompt",
      wakeStatus: "stopped",
    };
    try {
      if (typeof window !== "undefined" && typeof window.WayoraNative?.getAllPermissionStatuses === "function") {
        const nativePerms = JSON.parse(window.WayoraNative.getAllPermissionStatuses() || "{}");
        if (nativePerms.location) next.location = nativePerms.location;
        if (nativePerms.camera) next.camera = nativePerms.camera;
        if (nativePerms.microphone) next.microphone = nativePerms.microphone;
        if (nativePerms.notifications) next.notifications = nativePerms.notifications;
        if (nativePerms.motionSensors) next.motionSensors = nativePerms.motionSensors;
        if (nativePerms.backgroundBattery) next.backgroundBattery = nativePerms.backgroundBattery;
        if (nativePerms.overlay) next.overlay = nativePerms.overlay;
        if (nativePerms.wakeStatus) next.wakeStatus = nativePerms.wakeStatus;
        setPermState(next);
        return;
      }
      if (typeof navigator !== "undefined" && navigator.permissions?.query) {
        for (const [k, name] of [
          ["location", "geolocation"],
          ["camera", "camera"],
          ["microphone", "microphone"],
          ["notifications", "notifications"],
        ]) {
          try {
            const st = await navigator.permissions.query({ name });
            next[k] = st.state;
          } catch {
            /* unsupported query name on some browsers */
          }
        }
      }
      if (typeof Notification !== "undefined" && Notification.permission) {
        next.notifications = Notification.permission === "default" ? "prompt" : Notification.permission;
      }
      if (typeof window !== "undefined" && typeof window.WayoraNative?.getAcousticStatus === "function") {
        const nativeSt = JSON.parse(window.WayoraNative.getAcousticStatus() || "{}");
        if (nativeSt.permissionGranted === true) next.microphone = "granted";
      }
      if (typeof window !== "undefined" && typeof window.WayoraNative?.isRoadSensorSupported === "function") {
        next.motionSensors = window.WayoraNative.isRoadSensorSupported() ? "granted" : "denied";
      }
    } catch {
      /* ignore */
    }
    setPermState(next);
  }

  if (!open || !profileDraft) return null;

  function updateFeature(key, val) {
    setFeatures((prev) => {
      const next = saveFeatureSettings({ ...prev, [key]: val }, userId);
      // Sync live Android sensors when toggled explicitly
      if (key === "enableAcousticSensing") {
        if (val) window.WayoraNative?.startAcousticSensing?.(Boolean(next.acousticBatteryConscious));
        else window.WayoraNative?.stopAcousticSensing?.();
      }
      if (key === "enableRoadConditionSensors") {
        if (!val) window.WayoraNative?.stopRoadConditionSensing?.();
      }
      if (key === "guardianShareCamera" || key === "guardianShareMic" || key === "guardianShareGps" || key === "sosVideoQuality") {
        window.WayoraNative?.updateNativeDistressChannels?.(
          Boolean(next.guardianShareCamera),
          Boolean(next.guardianShareMic),
          Boolean(next.guardianShareGps),
          next.sosVideoQuality || "battery",
        );
      }
      if (key === "enableWakeWordWayora") {
        if (val && next.allowBackgroundExecution !== false) {
          window.WayoraNative?.startWakeWordService?.();
        } else {
          window.WayoraNative?.stopWakeWordService?.();
        }
        window.dispatchEvent(new CustomEvent("wayora-wake-setting-changed", { detail: { enabled: Boolean(val) } }));
      }
      if (key === "allowBackgroundExecution") {
        window.WayoraNative?.setAllowBackgroundExecution?.(Boolean(val));
        if (!val) {
          window.WayoraNative?.stopWakeWordService?.();
          window.WayoraNative?.stopAcousticSensing?.();
          window.WayoraNative?.stopRoadConditionSensing?.();
        } else if (next.enableWakeWordWayora) {
          window.WayoraNative?.startWakeWordService?.();
        }
        setTimeout(() => void refreshPermissions(), 350);
      }
      return next;
    });
  }

  function handleSaveAll(e) {
    e.preventDefault();
    saveFeatureSettings(features, userId);
    saveVaultRetentionDays(retentionDays, userId);
    saveSafetyConfig(
      {
        ...loadSafetyConfig(userId),
        deviationMeters: safetyExtra.deviationMeters,
        cooldownMinutes: safetyExtra.cooldownMinutes,
        missedUpdateThresholdMin: safetyExtra.missedUpdateThresholdMin,
        includeLiveLocation: safetyExtra.includeLiveLocation,
      },
      userId,
    );
    onSubmitProfile?.(e);
  }

  const profileDisplayName =
    profile?.fullName?.trim() ||
    user?.user_metadata?.full_name ||
    user?.email?.split("@")[0] ||
    "Wayora Commuter";

  return (
    <div className="profile-editor-backdrop" onClick={onClose}>
      <form
        className="profile-editor-glass settings-glass-modal"
        role="dialog"
        aria-modal={true}
        aria-labelledby="wayora-settings-title"
        onSubmit={handleSaveAll}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="profile-editor-heading settings-modal-head">
          <div>
            <span className="profile-editor-eyebrow">YOUR WAYORA SETTINGS &amp; PRIVACY</span>
            <h2 id="wayora-settings-title">Account, Safety &amp; Sensor Controls</h2>
            <p>Manage profile details, SafeTrack thresholds, sensors, and explicit permissions in one place.</p>
          </div>
          <button
            type="button"
            className="profile-editor-close"
            aria-label="Close settings"
            onClick={onClose}
          >
            <X size={16} />
          </button>
        </div>

        <div className="settings-split-layout">
          <nav className="settings-sidebar" aria-label="Settings subdivisions">
            {TABS.map((t) => {
              const Icon = t.icon;
              return (
                <button
                  key={t.id}
                  type="button"
                  className={`settings-nav-btn ${activeTab === t.id ? "is-active" : ""}`}
                  onClick={() => setActiveTab(t.id)}
                >
                  <Icon size={15} />
                  <span>{t.label}</span>
                </button>
              );
            })}
          </nav>

          <div className="settings-content">
            {activeTab === "profile" && (
              <div className="settings-panel">
                <h3>Profile &amp; Guardian Details</h3>
                <p className="settings-subcopy">Traveller identity and SafeTrack guardian email synced across the app.</p>
                <div className="profile-editor-fields">
                  <label>
                    Name
                    <input
                      type="text"
                      value={profileDraft.fullName || ""}
                      autoComplete="name"
                      onChange={(e) => setProfileDraft((d) => ({ ...d, fullName: e.target.value }))}
                    />
                  </label>
                  <label>
                    Account email
                    <input type="email" value={user?.email || profile?.email || ""} readOnly />
                  </label>
                  <label>
                    Gender
                    <select
                      value={profileDraft.gender || "Prefer not to say"}
                      onChange={(e) => setProfileDraft((d) => ({ ...d, gender: e.target.value }))}
                    >
                      <option value="Prefer not to say">Prefer not to say</option>
                      <option value="Woman">Woman</option>
                      <option value="Man">Man</option>
                      <option value="Non-binary">Non-binary</option>
                    </select>
                  </label>
                  <label>
                    Traveller info
                    <select
                      value={profileDraft.commuterTag || "Daily Commuter"}
                      onChange={(e) => setProfileDraft((d) => ({ ...d, commuterTag: e.target.value }))}
                    >
                      <option value="Daily Commuter">Daily Commuter</option>
                      <option value="Evening Walker">Evening Walker</option>
                      <option value="Two-Wheeler Rider">Two-Wheeler Rider</option>
                      <option value="Student">Student</option>
                      <option value="Metro / BMTC Rider">Metro / BMTC Rider</option>
                    </select>
                  </label>
                </div>

                <div className="profile-editor-section" style={{ marginTop: 16, paddingTop: 14 }}>
                  <div>
                    <strong>SafeTrack Guardian</strong>
                    <span style={{ display: "block", textAlign: "left", maxWidth: "none" }}>
                      Required before turning on SafeTrack alerts or Distress Live Feed.
                    </span>
                  </div>
                </div>
                <div className="profile-editor-fields">
                  <label>
                    Guardian name
                    <input
                      type="text"
                      value={profileDraft.guardianName || ""}
                      placeholder="e.g. Mom, Aarav"
                      onChange={(e) => setProfileDraft((d) => ({ ...d, guardianName: e.target.value }))}
                    />
                  </label>
                  <label>
                    Guardian email
                    <input
                      type="email"
                      value={profileDraft.guardianEmail || ""}
                      placeholder="guardian@example.com"
                      autoFocus={profileFocusGuardian}
                      onChange={(e) => setProfileDraft((d) => ({ ...d, guardianEmail: e.target.value }))}
                    />
                  </label>
                  <label>
                    Name shown in alerts
                    <input
                      type="text"
                      value={profileDraft.senderName || ""}
                      placeholder={profileDisplayName}
                      onChange={(e) => setProfileDraft((d) => ({ ...d, senderName: e.target.value }))}
                    />
                  </label>
                </div>

                <div className="settings-inline-actions" style={{ marginTop: 14 }}>
                  <button
                    type="button"
                    className="profile-editor-cancel"
                    onClick={() => setActiveTab("permissions")}
                  >
                    Setup App Permissions &rarr;
                  </button>
                  <button
                    type="button"
                    className="profile-editor-cancel"
                    onClick={() => setActiveTab("monitoring")}
                  >
                    Voice Wake &amp; Sensors &rarr;
                  </button>
                </div>
              </div>
            )}

            {activeTab === "safetrack" && (
              <div className="settings-panel">
                <h3>SafeTrack &amp; Incident Timeline Vault</h3>
                <p className="settings-subcopy">
                  Guardian email is required before SafeTrack can be turned on. All timeline events are encrypted locally (Android Keystore / WebCrypto AES-256-GCM). No SMS is used.
                </p>
                <div className="profile-editor-fields">
                  <label>
                    Guardian name
                    <input
                      type="text"
                      value={profileDraft.guardianName || ""}
                      placeholder="e.g. Mom, Aarav"
                      onChange={(e) => setProfileDraft((d) => ({ ...d, guardianName: e.target.value }))}
                    />
                  </label>
                  <label>
                    Guardian email
                    <input
                      type="email"
                      value={profileDraft.guardianEmail || ""}
                      placeholder="guardian@example.com"
                      autoFocus={profileFocusGuardian}
                      onChange={(e) => setProfileDraft((d) => ({ ...d, guardianEmail: e.target.value }))}
                    />
                  </label>
                  <label>
                    Deviation limit (metres)
                    <input
                      type="number"
                      min={200}
                      max={10000}
                      step={50}
                      value={safetyExtra.deviationMeters}
                      onChange={(e) =>
                        setSafetyExtra((s) => ({ ...s, deviationMeters: Number(e.target.value) || 500 }))
                      }
                    />
                  </label>
                  <label>
                    Missed-update alert threshold
                    <select
                      value={safetyExtra.missedUpdateThresholdMin || 5}
                      onChange={(e) =>
                        setSafetyExtra((s) => ({ ...s, missedUpdateThresholdMin: Number(e.target.value) }))
                      }
                    >
                      <option value={3}>3 minutes without GPS</option>
                      <option value={5}>5 minutes without GPS</option>
                      <option value={10}>10 minutes without GPS</option>
                      <option value={15}>15 minutes without GPS</option>
                    </select>
                  </label>
                  <label>
                    Incident Vault retention
                    <select
                      value={retentionDays}
                      onChange={(e) => setRetentionDays(Number(e.target.value))}
                    >
                      <option value={7}>7 days (auto-purge)</option>
                      <option value={30}>30 days (auto-purge)</option>
                      <option value={90}>90 days (auto-purge)</option>
                    </select>
                  </label>
                </div>

                <div className="settings-toggle-row">
                  <div>
                    <strong>Include live moving link in Guardian emails</strong>
                    <small>Shares live /track map link; offline gaps show last confirmed position.</small>
                  </div>
                  <input
                    type="checkbox"
                    checked={Boolean(safetyExtra.includeLiveLocation)}
                    onChange={(e) => setSafetyExtra((s) => ({ ...s, includeLiveLocation: e.target.checked }))}
                  />
                </div>

                <label className="settings-toggle-row" style={{ marginTop: 10 }}>
                  <div>
                    <strong>Proactive Wavy Check-In &amp; Hazard Alerts</strong>
                    <small>Wavy asks if you&apos;re okay when suspicious deviations/night stops happen and warns ahead for speed breakers or hazards.</small>
                  </div>
                  <input
                    type="checkbox"
                    checked={Boolean(features.enableGeminiProactiveWelfare)}
                    onChange={(e) => updateFeature("enableGeminiProactiveWelfare", e.target.checked)}
                  />
                </label>
                <label className="settings-toggle-row">
                  <div>
                    <strong>Auto-Start Guardian Stream on Unanswered SOS</strong>
                    <small>Starts visible camera &amp; mic stream on your Guardian link if an off-route check-in goes unanswered.</small>
                  </div>
                  <input
                    type="checkbox"
                    checked={Boolean(features.enableEmergencyVisibleCapture)}
                    onChange={(e) => updateFeature("enableEmergencyVisibleCapture", e.target.checked)}
                  />
                </label>
                <label className="settings-toggle-row">
                  <div>
                    <strong>Guardian Stream · Share Live GPS</strong>
                    <small>Keeps sending GPS even when app is minimized or screen is off.</small>
                  </div>
                  <input
                    type="checkbox"
                    checked={Boolean(features.guardianShareGps)}
                    onChange={(e) => updateFeature("guardianShareGps", e.target.checked)}
                  />
                </label>
                <label className="settings-toggle-row">
                  <div>
                    <strong>Guardian Stream · Share Camera Video</strong>
                    <small>Can be disabled anytime by you or Wavy to conserve battery &amp; mobile data.</small>
                  </div>
                  <input
                    type="checkbox"
                    checked={Boolean(features.guardianShareCamera)}
                    onChange={(e) => updateFeature("guardianShareCamera", e.target.checked)}
                  />
                </label>
                <label className="settings-toggle-row">
                  <div>
                    <strong>Guardian Stream · Share Microphone Audio</strong>
                    <small>Disable to send only silent location/video to Guardian.</small>
                  </div>
                  <input
                    type="checkbox"
                    checked={Boolean(features.guardianShareMic)}
                    onChange={(e) => updateFeature("guardianShareMic", e.target.checked)}
                  />
                </label>
                <div className="profile-editor-fields" style={{ marginTop: 6 }}>
                  <label>
                    SOS Live Video Quality
                    <select
                      value={features.sosVideoQuality || "battery"}
                      onChange={(e) => updateFeature("sosVideoQuality", e.target.value)}
                    >
                      <option value="battery">Battery &amp; Data Saver (1.6s preview frames)</option>
                      <option value="hd_video">Smooth Live Video (480p higher frame rate)</option>
                    </select>
                  </label>
                </div>
                <label className="settings-toggle-row">
                  <div>
                    <strong>Record Live SOS Stream to Google Drive</strong>
                    <small>
                      Saves live video, mic &amp; GPS to your &ldquo;WAYORA SOS Recordings&rdquo; Drive folder.{" "}
                      {isGoogleDriveMarkedGranted()
                        ? "Google Drive connected."
                        : "Asks Drive permission only when enabled."}
                    </small>
                  </div>
                  <input
                    type="checkbox"
                    checked={Boolean(features.enableGoogleDriveSosRecording)}
                    onChange={async (e) => {
                      const nextVal = e.target.checked;
                      if (!nextVal) {
                        updateFeature("enableGoogleDriveSosRecording", false);
                        return;
                      }
                      if (isGoogleDriveMarkedGranted()) {
                        updateFeature("enableGoogleDriveSosRecording", true);
                        return;
                      }
                      updateFeature("enableGoogleDriveSosRecording", true);
                      try {
                        await requestGoogleDrivePermission(
                          supabase,
                          `${window.location.pathname}${window.location.search}`,
                        );
                      } catch (err) {
                        updateFeature("enableGoogleDriveSosRecording", false);
                        setStatus(err?.message || "Could not open Google Drive authorization.");
                      }
                    }}
                  />
                </label>
                <div className="settings-toggle-row" style={{ flexWrap: "wrap", gap: 8 }}>
                  <div style={{ flex: "1 1 220px" }}>
                    <strong>Google Maps Companion Overlay (Android)</strong>
                    <small>
                      Shows a compact floating WAYORA SafeTrack &amp; Wavy pill over Google Maps during active navigation.
                    </small>
                  </div>
                  <input
                    type="checkbox"
                    checked={Boolean(features.enableGoogleMapsCompanion)}
                    onChange={(e) => {
                      const enabled = e.target.checked;
                      updateFeature("enableGoogleMapsCompanion", enabled);
                      window.WayoraNative?.setMapsCompanionEnabled?.(enabled);
                      if (enabled && window.WayoraNative) {
                        if (!window.WayoraNative.hasOverlayPermission?.()) {
                          window.WayoraNative.requestOverlayPermission?.();
                        } else if (!window.WayoraNative.hasNotificationAccess?.()) {
                          window.WayoraNative.requestNotificationAccess?.();
                        }
                      }
                    }}
                  />
                  {typeof window !== "undefined" && window.WayoraNative && (
                    <div style={{ width: "100%", display: "flex", gap: 8, flexWrap: "wrap" }}>
                      <button
                        type="button"
                        className="profile-editor-cancel"
                        style={{ fontSize: 11.5, padding: "4px 10px" }}
                        onClick={() => window.WayoraNative?.requestOverlayPermission?.()}
                      >
                        {window.WayoraNative?.hasOverlayPermission?.()
                          ? "Overlay Allowed ✓"
                          : "Grant Overlay Permission"}
                      </button>
                      <button
                        type="button"
                        className="profile-editor-cancel"
                        style={{ fontSize: 11.5, padding: "4px 10px" }}
                        onClick={() => window.WayoraNative?.requestNotificationAccess?.()}
                      >
                        {window.WayoraNative?.hasNotificationAccess?.()
                          ? "Notification Access ✓"
                          : "Grant Notification Access"}
                      </button>
                    </div>
                  )}
                </div>

                <div className="settings-inline-actions">
                  <button
                    type="button"
                    className="profile-editor-cancel"
                    onClick={async () => {
                      const bundle = await exportVaultEvidenceBundle();
                      const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: "application/json" });
                      const url = URL.createObjectURL(blob);
                      const a = document.createElement("a");
                      a.href = url;
                      a.download = `wayora-vault-${Date.now()}.json`;
                      a.click();
                      URL.revokeObjectURL(url);
                      setVaultNote(`Exported ${bundle.entries.length} decrypted entries (${bundle.encryption}).`);
                    }}
                  >
                    Export Evidence JSON
                  </button>
                  <button
                    type="button"
                    className="profile-editor-cancel"
                    onClick={() => {
                      clearLocalVaultEntries();
                      setVaultNote("Local Incident Vault cleared.");
                    }}
                  >
                    Clear Local Vault
                  </button>
                </div>
                {vaultNote && <p className="intel-status-note">{vaultNote}</p>}
              </div>
            )}

            {activeTab === "hazards" && (
              <div className="settings-panel">
                <h3>Environmental Hazards &amp; Weather</h3>
                <p className="settings-subcopy">
                  Controls route scoring overlays powered by Open-Meteo hourly passing-time forecasts, OpenTopography elevation screening, RainViewer radar, and community hazard clusters.
                </p>
                <label className="settings-toggle-row">
                  <div>
                    <strong>Environmental Hazard Layer</strong>
                    <small>Display waterlogging, potholes, excavation &amp; barricades on MapLibre.</small>
                  </div>
                  <input
                    type="checkbox"
                    checked={features.enableEnvironmentalHazards}
                    onChange={(e) => updateFeature("enableEnvironmentalHazards", e.target.checked)}
                  />
                </label>
                <label className="settings-toggle-row">
                  <div>
                    <strong>Low-Lying Elevation Flood Screening</strong>
                    <small>Highlights terrain dips coinciding with forecast rain (screening indicator only).</small>
                  </div>
                  <input
                    type="checkbox"
                    checked={features.enableFloodScreening}
                    onChange={(e) => updateFeature("enableFloodScreening", e.target.checked)}
                  />
                </label>
                <label className="settings-toggle-row">
                  <div>
                    <strong>RainViewer Past-Radar Overlay</strong>
                    <small>Optional recent radar imagery over the Bengaluru map.</small>
                  </div>
                  <input
                    type="checkbox"
                    checked={features.enableRainViewerRadar}
                    onChange={(e) => updateFeature("enableRainViewerRadar", e.target.checked)}
                  />
                </label>
                <label className="settings-toggle-row">
                  <div>
                    <strong>Corroborated Road-Condition Anomalies</strong>
                    <small>Show road roughness &amp; potholes confirmed across multiple 2-wheeler rides.</small>
                  </div>
                  <input
                    type="checkbox"
                    checked={features.showRoadAnomaliesLayer}
                    onChange={(e) => updateFeature("showRoadAnomaliesLayer", e.target.checked)}
                  />
                </label>
              </div>
            )}

            {activeTab === "monitoring" && (
              <div className="settings-panel">
                <h3>Voice Wake, Acoustic &amp; Road Monitoring</h3>
                <p className="settings-subcopy">
                  Strictly opt-in on-device intelligence. Acoustic classification analyzes short ambient energy windows and immediately zeroes audio buffers; Hey Wayora Wake shows an ongoing notification while active.
                </p>
                <label className="settings-toggle-row">
                  <div>
                    <strong>Hands-Free &ldquo;Hey Wavy&rdquo; Voice Standby (Background)</strong>
                    <small>
                      Low-power standby mic listens for &ldquo;Wavy&rdquo; or &ldquo;Wayora&rdquo; even while minimized and wakes Wavy AI.{" "}
                      {window.WayoraNative ? (
                        <span style={{ color: permState.wakeStatus === "listening" ? "#c5f36a" : "#fde68a" }}>
                          Status: {permState.wakeStatus}
                        </span>
                      ) : null}
                    </small>
                  </div>
                  <input
                    type="checkbox"
                    checked={Boolean(features.enableWakeWordWayora)}
                    onChange={(e) => updateFeature("enableWakeWordWayora", e.target.checked)}
                  />
                </label>
                {window.WayoraNative && (
                  <div className="settings-inline-actions" style={{ marginTop: 0, marginBottom: 12 }}>
                    {(permState.microphone !== "granted" || permState.notifications !== "granted") && (
                      <button
                        type="button"
                        className="profile-editor-save"
                        onClick={() => window.WayoraNative?.requestAllSafetyPermissions?.()}
                      >
                        Allow Mic &amp; Notifications
                      </button>
                    )}
                    {permState.overlay !== "granted" && window.WayoraNative?.requestOverlayPermission && (
                      <button
                        type="button"
                        className="profile-editor-cancel"
                        onClick={() => window.WayoraNative.requestOverlayPermission()}
                      >
                        Allow Appear on Top
                      </button>
                    )}
                    {permState.backgroundBattery !== "granted" && window.WayoraNative?.requestIgnoreBatteryOptimizations && (
                      <button
                        type="button"
                        className="profile-editor-cancel"
                        onClick={() => window.WayoraNative.requestIgnoreBatteryOptimizations()}
                      >
                        Unrestricted Battery
                      </button>
                    )}
                    <button
                      type="button"
                      className="profile-editor-cancel"
                      onClick={() => {
                        onClose?.();
                        window.WAYORA_WAKE_WORD_TRIGGERED?.("Hey Wavy", "");
                      }}
                    >
                      Test Hey Wavy
                    </button>
                  </div>
                )}
                <label className="settings-toggle-row">
                  <div>
                    <strong>Enable Acoustic Street Activity Sensing</strong>
                    <small>Classifies urban ambient noise bands on-device during active sessions.</small>
                  </div>
                  <input
                    type="checkbox"
                    checked={features.enableAcousticSensing}
                    onChange={(e) => updateFeature("enableAcousticSensing", e.target.checked)}
                  />
                </label>
                <label className="settings-toggle-row">
                  <div>
                    <strong>Battery-Conscious Sampling (14s interval)</strong>
                    <small>Sleeps between short 0.96s classification bursts to minimize battery drain.</small>
                  </div>
                  <input
                    type="checkbox"
                    checked={features.acousticBatteryConscious}
                    onChange={(e) => updateFeature("acousticBatteryConscious", e.target.checked)}
                  />
                </label>
                <label className="settings-toggle-row">
                  <div>
                    <strong>Show Acoustic Activity Map Layer</strong>
                    <small>Color-codes road segments by aggregated time-of-day soundscape bands.</small>
                  </div>
                  <input
                    type="checkbox"
                    checked={features.showAcousticLayer}
                    onChange={(e) => updateFeature("showAcousticLayer", e.target.checked)}
                  />
                </label>
                <label className="settings-toggle-row">
                  <div>
                    <strong>Passive Two-Wheeler Road Condition Sensing</strong>
                    <small>Uses Accelerometer + Gyroscope during active 2W rides to flag candidate bumps/potholes without uploading raw sensor streams.</small>
                  </div>
                  <input
                    type="checkbox"
                    checked={features.enableRoadConditionSensors}
                    onChange={(e) => updateFeature("enableRoadConditionSensors", e.target.checked)}
                  />
                </label>
              </div>
            )}

            {activeTab === "vehicle_coride" && (
              <div className="settings-panel">
                <h3>Vehicle Verification &amp; Co-Ride Privacy</h3>
                <p className="settings-subcopy">
                  Plate OCR assists cab/auto entry and never auto-uploads images or verifies driver identity. Co-Ride peers never see your destination or Guardian without explicit consent.
                </p>
                <label className="settings-toggle-row">
                  <div>
                    <strong>Show Verify Vehicle Tool During Rides</strong>
                    <small>Enables CameraX + ML Kit plate scanner &amp; confirmation modal in live nav.</small>
                  </div>
                  <input
                    type="checkbox"
                    checked={features.enableVehicleVerifyPrompt}
                    onChange={(e) => updateFeature("enableVehicleVerifyPrompt", e.target.checked)}
                  />
                </label>
                <label className="settings-toggle-row">
                  <div>
                    <strong>Auto-Share Confirmed Plate with Guardian</strong>
                    <small>Attaches your edited plate number to your SafeTrack live tracker card.</small>
                  </div>
                  <input
                    type="checkbox"
                    checked={features.vehicleAutoShareGuardian}
                    onChange={(e) => updateFeature("vehicleAutoShareGuardian", e.target.checked)}
                  />
                </label>
                <label className="settings-toggle-row">
                  <div>
                    <strong>Co-Ride: Share Destination with Peers by Default</strong>
                    <small>Recommended OFF so fellow passengers only see your arrival status.</small>
                  </div>
                  <input
                    type="checkbox"
                    checked={features.corideDefaultShareDest}
                    onChange={(e) => updateFeature("corideDefaultShareDest", e.target.checked)}
                  />
                </label>
                <label className="settings-toggle-row">
                  <div>
                    <strong>Co-Ride: Share Live Link with Peers by Default</strong>
                    <small>Keep OFF unless you explicitly choose to share your route link with peers.</small>
                  </div>
                  <input
                    type="checkbox"
                    checked={features.corideDefaultShareLocation}
                    onChange={(e) => updateFeature("corideDefaultShareLocation", e.target.checked)}
                  />
                </label>
              </div>
            )}

            {activeTab === "permissions" && (
              <div className="settings-panel">
                <h3>Permissions &amp; Hardware Access</h3>
                <p className="settings-subcopy">
                  Set up or review your Android &amp; browser permissions here. WAYORA activates Camera, Mic, and 2W Motion Sensors only when you turn those features on.
                </p>
                <label className="settings-toggle-row" style={{ marginBottom: 12 }}>
                  <div>
                    <strong>Run in Background After Closing App</strong>
                    <small>
                      {features.allowBackgroundExecution !== false
                        ? "Allowed — Hey Wayora voice wake & background services stay active even when you swipe WAYORA closed."
                        : "Off — all active navigation & PiP continue while minimized, and stop automatically when you close/swipe WAYORA away."}
                    </small>
                  </div>
                  <input
                    type="checkbox"
                    checked={features.allowBackgroundExecution !== false}
                    onChange={(e) => updateFeature("allowBackgroundExecution", e.target.checked)}
                  />
                </label>
                <div className="settings-perm-list">
                  {[
                    [
                      "Location (GPS)",
                      permState.location,
                      "Live turn-by-turn navigation & SafeTrack corridor",
                      async () => {
                        if (window.WayoraNative?.requestLocationPermission) {
                          window.WayoraNative.requestLocationPermission();
                        } else {
                          navigator.geolocation?.getCurrentPosition?.(
                            () => void refreshPermissions(),
                            () => void refreshPermissions(),
                          );
                        }
                      },
                    ],
                    [
                      "Camera",
                      permState.camera,
                      "Optional CameraX plate OCR & visible SOS check-in capture",
                      async () => {
                        if (window.WayoraNative?.requestCameraPermission) {
                          window.WayoraNative.requestCameraPermission();
                        } else if (navigator.mediaDevices?.getUserMedia) {
                          try {
                            const s = await navigator.mediaDevices.getUserMedia({ video: true });
                            s.getTracks().forEach((t) => t.stop());
                          } catch {
                            /* user declined */
                          }
                          void refreshPermissions();
                        }
                      },
                    ],
                    [
                      "Microphone",
                      permState.microphone,
                      "Gemini Live voice, safety check-ins & Acoustic Street Classifier",
                      async () => {
                        if (window.WayoraNative?.requestMicrophonePermission) {
                          window.WayoraNative.requestMicrophonePermission(99);
                        } else if (navigator.mediaDevices?.getUserMedia) {
                          try {
                            const s = await navigator.mediaDevices.getUserMedia({ audio: true });
                            s.getTracks().forEach((t) => t.stop());
                          } catch {
                            /* user declined */
                          }
                          void refreshPermissions();
                        }
                      },
                    ],
                    [
                      "Motion Sensors (Accelerometer & Gyro)",
                      permState.motionSensors,
                      "Two-wheeler passive pothole & speed-breaker detection",
                      () => {
                        updateFeature("enableRoadConditionSensors", !features.enableRoadConditionSensors);
                        void refreshPermissions();
                      },
                      features.enableRoadConditionSensors ? "Active" : "Enable Sensor",
                    ],
                    [
                      "Notifications",
                      permState.notifications,
                      "Background route turns & Guardian warnings (Zero SMS used)",
                      async () => {
                        if (window.WayoraNative?.requestNotificationPermission) {
                          window.WayoraNative.requestNotificationPermission();
                        } else if (typeof Notification !== "undefined" && Notification.requestPermission) {
                          await Notification.requestPermission();
                          void refreshPermissions();
                        }
                      },
                    ],
                    ...(window.WayoraNative?.requestIgnoreBatteryOptimizations
                      ? [
                          [
                            "Background Execution (Unrestricted Battery)",
                            permState.backgroundBattery,
                            "Prevents Android from suspending background SafeTrack, distress mic/video, and live nav resume",
                            () => {
                              window.WayoraNative.requestIgnoreBatteryOptimizations();
                              setTimeout(() => void refreshPermissions(), 1200);
                            },
                          ],
                        ]
                      : []),
                    ...(window.WayoraNative?.requestOverlayPermission
                      ? [
                          [
                            "Appear on Top (Instant Background Wake)",
                            permState.overlay,
                            "Lets \"Hey Wayora\" open the app screen automatically from background on Android 10+",
                            () => {
                              window.WayoraNative.requestOverlayPermission();
                              setTimeout(() => void refreshPermissions(), 1200);
                            },
                          ],
                        ]
                      : []),
                  ].map(([title, statusVal, desc, reqFn, customBtn]) => (
                    <div className="settings-perm-row" key={title}>
                      <div>
                        <strong>{title}</strong>
                        <small>{desc}</small>
                      </div>
                      <div className="settings-perm-actions">
                        <span className={`perm-badge ${statusVal}`}>{statusVal}</span>
                        {reqFn && (statusVal !== "granted" || customBtn) && (
                          <button
                            type="button"
                            className="profile-editor-cancel settings-perm-btn"
                            onClick={reqFn}
                          >
                            {customBtn || "Allow"}
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
                <div className="settings-inline-actions">
                  {window.WayoraNative?.requestAllSafetyPermissions && (
                    <button
                      type="button"
                      className="profile-editor-save"
                      style={{ minHeight: 36, padding: "7px 13px", fontSize: 12 }}
                      onClick={() => window.WayoraNative.requestAllSafetyPermissions()}
                    >
                      Allow All Android Permissions
                    </button>
                  )}
                  {window.WayoraNative?.openAppSettings && (
                    <button
                      type="button"
                      className="profile-editor-cancel"
                      style={{ minHeight: 36, padding: "7px 13px" }}
                      onClick={() => window.WayoraNative.openAppSettings()}
                    >
                      Open Android App Settings
                    </button>
                  )}
                  <button
                    type="button"
                    className="profile-editor-cancel"
                    style={{ minHeight: 36, padding: "7px 13px" }}
                    onClick={() => void refreshPermissions()}
                  >
                    Refresh Status
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>

        {profileError && (
          <p className="profile-editor-message" aria-live="polite">
            {profileError}
          </p>
        )}

        <div className="profile-editor-actions">
          <button type="button" className="profile-editor-cancel" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="profile-editor-save" disabled={profileSaving}>
            {profileSaving
              ? "Saving…"
              : enableSafeTrackAfterSave
                ? "Save & turn on SafeTrack"
                : "Save all settings"}
          </button>
        </div>
      </form>
    </div>
  );
}
