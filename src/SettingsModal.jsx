import React, { useEffect, useMemo, useState } from "react";
import {
  Camera,
  ChevronLeft,
  ChevronRight,
  CloudRain,
  Download,
  Lock,
  MapPin,
  Mic,
  Moon,
  Search,
  ShieldCheck,
  Sun,
  Trash2,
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
  resolveMapGraphicsPrefs,
  saveFeatureSettings,
} from "./explore/featureSettings";
import {
  loadSafetyConfig,
  saveSafetyConfig,
} from "./explore/safetyAlerts";
import {
  getCachedGoogleProviderToken,
  getLinkedWayoraDriveFolder,
  getOrCreateWayoraDriveFolder,
  isGoogleDriveMarkedGranted,
  listWayoraDriveFolderFiles,
  requestGoogleDrivePermission,
} from "./explore/googleDriveSos";
import { supabase } from "./supabase";
import { clearWavyUserMemory } from "./lib/wavyUserMemory";
import { ConnectedDevicesSection } from "./components/ConnectedDevicesSection";

const TABS = [
  {
    id: "profile",
    label: "Profile & Appearance",
    shortLabel: "Identity & Light/Dark",
    summary: "Name, traveler tag, Light/Dark theme, Guardian contact",
    icon: User,
  },
  {
    id: "safetrack",
    label: "SafeTrack & SOS",
    shortLabel: "Guardian alerts & SOS",
    summary: "Deviation trigger, GPS/Cam/Mic channels, Evidence vault",
    icon: ShieldCheck,
  },
  {
    id: "hazards",
    label: "Map, Hazards & Weather",
    shortLabel: "3D view, layers & flood watch",
    summary: "3D buildings, tilt, glass blur, hazard clusters, rain radar",
    icon: CloudRain,
  },
  {
    id: "monitoring",
    label: "Voice & Sensors",
    shortLabel: "Hey Wavy & on-device",
    summary: "Wake word standby, street soundscape, two-wheeler bumps",
    icon: Mic,
  },
  {
    id: "vehicle_coride",
    label: "Cab & Co-Ride",
    shortLabel: "Plate check & peer privacy",
    summary: "OCR plate check, Guardian sharing, Co-Ride privacy",
    icon: Users,
  },
  {
    id: "permissions",
    label: "Permissions & Device",
    shortLabel: "GPS, Mic, Camera & background",
    summary: "Hardware access and background battery preferences",
    icon: Lock,
  },
  {
    id: "account",
    label: "Account & Data",
    shortLabel: "Devices, details & delete data",
    summary: "Connected devices, account details, stored emails, and wipe options",
    icon: Trash2,
  },
];

function SettingsSwitch({ checked, onChange, label, disabled = false }) {
  return (
    <label className={`ws-switch${checked ? " is-on" : ""}${disabled ? " is-disabled" : ""}`}>
      <input
        type="checkbox"
        checked={Boolean(checked)}
        disabled={disabled}
        aria-label={label}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span className="ws-switch-track" aria-hidden="true">
        <span className="ws-switch-thumb" />
      </span>
    </label>
  );
}

export function SettingsModal({
  open,
  initialTab = "profile",
  theme = "light",
  onChangeTheme,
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
  const resolvedInitialTab = initialTab && initialTab !== "all" ? initialTab : "profile";
  const [activeTab, setActiveTab] = useState(resolvedInitialTab);
  const [mobileView, setMobileView] = useState(initialTab === "all" ? "index" : "detail");
  const [searchQuery, setSearchQuery] = useState("");
  const [features, setFeatures] = useState(() => loadFeatureSettings(userId));
  const [safetyExtra, setSafetyExtra] = useState(() => loadSafetyConfig(userId));
  const [retentionDays, setRetentionDays] = useState(() => loadVaultRetentionDays(userId));
  const [vaultNote, setVaultNote] = useState("");
  const [driveFolder, setDriveFolder] = useState(() => getLinkedWayoraDriveFolder());
  const [driveFiles, setDriveFiles] = useState([]);
  const [driveLoading, setDriveLoading] = useState(false);
  const [driveNote, setDriveNote] = useState("");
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
      const nextTab = initialTab && initialTab !== "all" ? initialTab : "profile";
      setActiveTab(nextTab);
      setMobileView(initialTab === "all" ? "index" : "detail");
      setSearchQuery("");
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

  function updateFeature(key, val) {
    setFeatures((prev) => {
      const next = saveFeatureSettings({ ...prev, [key]: val }, userId);
      if (key === "enableAcousticSensing") {
        if (val) window.WayoraNative?.startAcousticSensing?.(Boolean(next.acousticBatteryConscious));
        else window.WayoraNative?.stopAcousticSensing?.();
      }
      if (key === "enableRoadConditionSensors") {
        if (!val) window.WayoraNative?.stopRoadConditionSensing?.();
      }
      if (
        key === "guardianShareCamera" ||
        key === "guardianShareMic" ||
        key === "guardianShareGps" ||
        key === "sosVideoQuality"
      ) {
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

  // Live active counters per section (e.g. "4 of 6 on") matching the clean summary vibe
  const sectionCounters = useMemo(() => {
    const safetrackVals = [
      Boolean(safetyExtra.includeLiveLocation),
      Boolean(features.enableGeminiProactiveWelfare),
      Boolean(features.enableEmergencyVisibleCapture),
      Boolean(features.guardianShareGps),
      Boolean(features.guardianShareCamera),
      Boolean(features.guardianShareMic),
    ];
    const hazardVals = [
      Boolean(features.enableEnvironmentalHazards),
      Boolean(features.enableFloodScreening),
      Boolean(features.enableRainViewerRadar),
      Boolean(features.showRoadAnomaliesLayer),
    ];
    const monitoringVals = [
      Boolean(features.enableWakeWordWayora),
      Boolean(features.enableAcousticSensing),
      Boolean(features.acousticBatteryConscious),
      Boolean(features.showAcousticLayer),
      Boolean(features.enableRoadConditionSensors),
    ];
    const corideVals = [
      Boolean(features.enableVehicleVerifyPrompt),
      Boolean(features.vehicleAutoShareGuardian),
      Boolean(features.corideDefaultShareDest),
      Boolean(features.corideDefaultShareLocation),
    ];
    const permGranted = [
      permState.location === "granted",
      permState.camera === "granted",
      permState.microphone === "granted",
      permState.notifications === "granted",
    ];
    return {
      profile: theme === "dark" ? "Dark mode" : "Light mode",
      safetrack: `${safetrackVals.filter(Boolean).length} of ${safetrackVals.length} on`,
      hazards: `${hazardVals.filter(Boolean).length} of ${hazardVals.length} on`,
      monitoring: `${monitoringVals.filter(Boolean).length} of ${monitoringVals.length} on`,
      vehicle_coride: `${corideVals.filter(Boolean).length} of ${corideVals.length} on`,
      permissions: `${permGranted.filter(Boolean).length} of ${permGranted.length} granted`,
    };
  }, [features, safetyExtra, permState, theme]);

  // Flat searchable toggle index so any setting across any category is 1 tap away
  const searchableToggles = useMemo(
    () => [
      {
        tab: "safetrack",
        tabLabel: "SafeTrack & SOS",
        title: "Include live moving link in Guardian emails",
        desc: "Shares live /track map link; offline gaps show last confirmed position.",
        checked: Boolean(safetyExtra.includeLiveLocation),
        onChange: (v) => setSafetyExtra((s) => ({ ...s, includeLiveLocation: v })),
      },
      {
        tab: "safetrack",
        tabLabel: "SafeTrack & SOS",
        title: "Proactive Wavy Check-In & Hazard Alerts",
        desc: "Wavy asks if you're okay on unexpected detours or stops and warns ahead for speed breakers.",
        checked: Boolean(features.enableGeminiProactiveWelfare),
        onChange: (v) => updateFeature("enableGeminiProactiveWelfare", v),
      },
      {
        tab: "safetrack",
        tabLabel: "SafeTrack & SOS",
        title: "Auto-Start Guardian Stream on Unanswered SOS",
        desc: "Starts camera & mic stream on your Guardian link if an off-route check-in goes unanswered.",
        checked: Boolean(features.enableEmergencyVisibleCapture),
        onChange: (v) => updateFeature("enableEmergencyVisibleCapture", v),
      },
      {
        tab: "safetrack",
        tabLabel: "SafeTrack & SOS",
        title: "Distress Channel: Live GPS",
        desc: "Keeps sending GPS even when app is minimized or screen is off.",
        checked: Boolean(features.guardianShareGps),
        onChange: (v) => updateFeature("guardianShareGps", v),
      },
      {
        tab: "safetrack",
        tabLabel: "SafeTrack & SOS",
        title: "Distress Channel: Camera Video",
        desc: "Streams live camera frames during active SOS; toggle off anytime to save battery.",
        checked: Boolean(features.guardianShareCamera),
        onChange: (v) => updateFeature("guardianShareCamera", v),
      },
      {
        tab: "safetrack",
        tabLabel: "SafeTrack & SOS",
        title: "Distress Channel: Microphone Audio",
        desc: "Include ambient audio on your Guardian emergency stream.",
        checked: Boolean(features.guardianShareMic),
        onChange: (v) => updateFeature("guardianShareMic", v),
      },
      {
        tab: "hazards",
        tabLabel: "Hazards & Weather",
        title: "Environmental Hazard Layer",
        desc: "Display waterlogging, potholes, excavation & barricades on the route map.",
        checked: Boolean(features.enableEnvironmentalHazards),
        onChange: (v) => updateFeature("enableEnvironmentalHazards", v),
      },
      {
        tab: "hazards",
        tabLabel: "Hazards & Weather",
        title: "Low-Lying Elevation Flood Screening",
        desc: "Highlights terrain dips coinciding with forecast rain (screening indicator only).",
        checked: Boolean(features.enableFloodScreening),
        onChange: (v) => updateFeature("enableFloodScreening", v),
      },
      {
        tab: "hazards",
        tabLabel: "Hazards & Weather",
        title: "RainViewer Past-Radar Overlay",
        desc: "Optional recent precipitation radar overlay on the route map.",
        checked: Boolean(features.enableRainViewerRadar),
        onChange: (v) => updateFeature("enableRainViewerRadar", v),
      },
      {
        tab: "hazards",
        tabLabel: "Hazards & Weather",
        title: "Corroborated Road-Condition Anomalies",
        desc: "Show road roughness & potholes confirmed across multiple two-wheeler rides.",
        checked: Boolean(features.showRoadAnomaliesLayer),
        onChange: (v) => updateFeature("showRoadAnomaliesLayer", v),
      },
      {
        tab: "monitoring",
        tabLabel: "Voice & Sensors",
        title: 'Hands-Free "Hey Wavy" Voice Standby',
        desc: 'Low-power standby mic listens for "Wavy" or "Wayora" while minimized.',
        checked: Boolean(features.enableWakeWordWayora),
        onChange: (v) => updateFeature("enableWakeWordWayora", v),
      },
      {
        tab: "monitoring",
        tabLabel: "Voice & Sensors",
        title: "Acoustic Street Activity Sensing",
        desc: "Classifies urban ambient noise bands on-device during active trips.",
        checked: Boolean(features.enableAcousticSensing),
        onChange: (v) => updateFeature("enableAcousticSensing", v),
      },
      {
        tab: "monitoring",
        tabLabel: "Voice & Sensors",
        title: "Battery-Conscious Sampling (14s interval)",
        desc: "Sleeps between short 0.96s classification bursts to save battery.",
        checked: Boolean(features.acousticBatteryConscious),
        onChange: (v) => updateFeature("acousticBatteryConscious", v),
      },
      {
        tab: "monitoring",
        tabLabel: "Voice & Sensors",
        title: "Show Acoustic Activity Map Layer",
        desc: "Color-codes road segments by aggregated time-of-day soundscape bands.",
        checked: Boolean(features.showAcousticLayer),
        onChange: (v) => updateFeature("showAcousticLayer", v),
      },
      {
        tab: "monitoring",
        tabLabel: "Voice & Sensors",
        title: "Passive Two-Wheeler Road Condition Sensing",
        desc: "Uses Accelerometer + Gyroscope during rides to flag bumps without uploading raw streams.",
        checked: Boolean(features.enableRoadConditionSensors),
        onChange: (v) => updateFeature("enableRoadConditionSensors", v),
      },
      {
        tab: "vehicle_coride",
        tabLabel: "Cab & Co-Ride",
        title: "Show Verify Vehicle Tool During Rides",
        desc: "Enables CameraX + ML Kit plate scanner & confirmation dialog in live navigation.",
        checked: Boolean(features.enableVehicleVerifyPrompt),
        onChange: (v) => updateFeature("enableVehicleVerifyPrompt", v),
      },
      {
        tab: "vehicle_coride",
        tabLabel: "Cab & Co-Ride",
        title: "Auto-Share Confirmed Plate with Guardian",
        desc: "Attaches your confirmed cab/auto plate number to your SafeTrack live link.",
        checked: Boolean(features.vehicleAutoShareGuardian),
        onChange: (v) => updateFeature("vehicleAutoShareGuardian", v),
      },
      {
        tab: "vehicle_coride",
        tabLabel: "Cab & Co-Ride",
        title: "Co-Ride: Share Destination with Peers by Default",
        desc: "Recommended OFF so fellow passengers only see your arrival status.",
        checked: Boolean(features.corideDefaultShareDest),
        onChange: (v) => updateFeature("corideDefaultShareDest", v),
      },
      {
        tab: "vehicle_coride",
        tabLabel: "Cab & Co-Ride",
        title: "Co-Ride: Share Live Link with Peers by Default",
        desc: "Keep OFF unless you explicitly choose to share your live route link with peers.",
        checked: Boolean(features.corideDefaultShareLocation),
        onChange: (v) => updateFeature("corideDefaultShareLocation", v),
      },
      {
        tab: "permissions",
        tabLabel: "Permissions & Device",
        title: "Run in Background After Closing App",
        desc: "Keeps Hey Wavy voice wake and SafeTrack listeners alive after swiping WAYORA away.",
        checked: features.allowBackgroundExecution !== false,
        onChange: (v) => updateFeature("allowBackgroundExecution", v),
      },
    ],
    [features, safetyExtra],
  );

  React.useLayoutEffect(() => {
    if (!open || !profileDraft) return undefined;
    const wasActive = document.documentElement.classList.contains("wayora-native-map-active");
    if (!wasActive) return undefined;
    document.documentElement.classList.remove("wayora-native-map-active");
    try {
      window.WayoraNative?.setNativeMapEnabled?.(false);
    } catch {
      /* ignore */
    }
    return () => {
      document.documentElement.classList.add("wayora-native-map-active");
      try {
        window.WayoraNative?.setNativeMapEnabled?.(true);
      } catch {
        /* ignore */
      }
    };
  }, [open, Boolean(profileDraft)]);

  if (!open || !profileDraft) return null;

  const profileDisplayName =
    profile?.fullName?.trim() ||
    user?.user_metadata?.full_name ||
    user?.email?.split("@")[0] ||
    "Wayora Commuter";

  const currentTabMeta = TABS.find((t) => t.id === activeTab) || TABS[0];
  const normalizedQuery = searchQuery.trim().toLowerCase();
  const filteredToggles = normalizedQuery
    ? searchableToggles.filter(
        (item) =>
          item.title.toLowerCase().includes(normalizedQuery) ||
          item.desc.toLowerCase().includes(normalizedQuery) ||
          item.tabLabel.toLowerCase().includes(normalizedQuery),
      )
    : [];
  const matchesThemeSearch =
    normalizedQuery &&
    ("appearance dark mode light mode theme".includes(normalizedQuery) ||
      "light".includes(normalizedQuery) ||
      "dark".includes(normalizedQuery));
  const matchesGuardianSearch =
    normalizedQuery &&
    "guardian email name sender contact profile".includes(normalizedQuery);

  const openTabFromMobileIndex = (tabId) => {
    setActiveTab(tabId);
    setMobileView("detail");
  };

  return (
    <div className="profile-editor-backdrop" onClick={onClose}>
      <form
        className={`profile-editor-glass settings-glass-modal ws-settings-sheet is-mobile-${mobileView}`}
        role="dialog"
        aria-modal={true}
        aria-labelledby="wayora-settings-title"
        onSubmit={handleSaveAll}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Header */}
        <div className="ws-head">
          <div className="ws-head-row">
            <div className="ws-head-titles">
              {mobileView === "detail" && !normalizedQuery ? (
                <button
                  type="button"
                  className="ws-mobile-back-btn"
                  onClick={() => setMobileView("index")}
                >
                  <ChevronLeft size={16} /> All Settings
                </button>
              ) : (
                <span className="ws-eyebrow">WAYORA SETTINGS</span>
              )}
              <h2 id="wayora-settings-title">
                {mobileView === "detail" && !normalizedQuery ? currentTabMeta.label : "Settings"}
              </h2>
            </div>
            <button
              type="button"
              className="ws-close-btn"
              aria-label="Close settings"
              onClick={onClose}
            >
              <X size={16} />
            </button>
          </div>

          <div className="ws-search-wrap">
            <Search size={15} className="ws-search-icon" aria-hidden="true" />
            <input
              type="search"
              className="ws-search-input"
              placeholder="Search settings, sensors, guardian, dark mode…"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              aria-label="Search settings"
            />
            {searchQuery && (
              <button
                type="button"
                className="ws-search-clear"
                aria-label="Clear search"
                onClick={() => setSearchQuery("")}
              >
                <X size={13} />
              </button>
            )}
          </div>
        </div>

        {/* Main Body: Search Results OR Desktop Split / Mobile Drill-down */}
        {normalizedQuery ? (
          <div className="ws-search-results">
            <div className="ws-panel-head">
              <h3>Matching Settings</h3>
              <span className="ws-count-pill">
                {filteredToggles.length + (matchesThemeSearch ? 1 : 0) + (matchesGuardianSearch ? 1 : 0)} found
              </span>
            </div>

            {matchesThemeSearch && (
              <div className="ws-inset-card" style={{ marginBottom: 14 }}>
                <div className="ws-inset-row">
                  <div>
                    <strong>Appearance Mode</strong>
                    <small>Light mode is the default; switch anytime for low-light glare relief.</small>
                  </div>
                  <div className="ws-seg-control" role="group" aria-label="Appearance mode">
                    <button
                      type="button"
                      className={`ws-seg-btn${theme === "light" ? " is-active" : ""}`}
                      onClick={() => onChangeTheme?.("light")}
                    >
                      <Sun size={13} /> Light
                    </button>
                    <button
                      type="button"
                      className={`ws-seg-btn${theme === "dark" ? " is-active" : ""}`}
                      onClick={() => onChangeTheme?.("dark")}
                    >
                      <Moon size={13} /> Dark
                    </button>
                  </div>
                </div>
              </div>
            )}

            {matchesGuardianSearch && (
              <div className="ws-inset-card" style={{ marginBottom: 14 }}>
                <div className="ws-inset-row">
                  <div>
                    <strong>Profile &amp; Guardian Email</strong>
                    <small>
                      {profileDraft.guardianEmail
                        ? `Current guardian: ${profileDraft.guardianEmail}`
                        : "Add your guardian email for SafeTrack alerts"}
                    </small>
                  </div>
                  <button
                    type="button"
                    className="ws-inline-link-btn"
                    onClick={() => {
                      setSearchQuery("");
                      setActiveTab("profile");
                      setMobileView("detail");
                    }}
                  >
                    Open <ChevronRight size={14} />
                  </button>
                </div>
              </div>
            )}

            {filteredToggles.length > 0 ? (
              <div className="ws-rows-group">
                {filteredToggles.map((item) => (
                  <div className="ws-row" key={item.title}>
                    <div className="ws-row-copy">
                      <span className="ws-row-kicker">{item.tabLabel}</span>
                      <strong>{item.title}</strong>
                      <small>{item.desc}</small>
                    </div>
                    <SettingsSwitch
                      checked={item.checked}
                      onChange={item.onChange}
                      label={item.title}
                    />
                  </div>
                ))}
              </div>
            ) : !matchesThemeSearch && !matchesGuardianSearch ? (
              <div className="ws-empty-search">
                <strong>No settings match &ldquo;{searchQuery}&rdquo;</strong>
                <small>Try searching for guardian, radar, mic, camera, light mode, or background.</small>
              </div>
            ) : null}
          </div>
        ) : (
          <div className="settings-split-layout ws-split-layout">
            {/* Desktop Sidebar / Mobile Index Hub List */}
            <nav className="settings-sidebar ws-nav-rail" aria-label="Settings categories">
              {TABS.map((t) => {
                const Icon = t.icon;
                const isActive = activeTab === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    className={`settings-nav-btn ws-nav-item${isActive ? " is-active" : ""}`}
                    onClick={() => openTabFromMobileIndex(t.id)}
                  >
                    <span className="ws-nav-icon" aria-hidden="true">
                      <Icon size={16} />
                    </span>
                    <span className="ws-nav-copy">
                      <strong>{t.label}</strong>
                      <small className="ws-nav-mobile-sub">{t.shortLabel}</small>
                    </span>
                    <span className="ws-nav-right">
                      <span className="ws-nav-count">{sectionCounters[t.id]}</span>
                      <ChevronRight size={15} className="ws-nav-chevron" />
                    </span>
                  </button>
                );
              })}
            </nav>

            {/* Right / Mobile Detail Pane */}
            <div className="settings-content ws-content-pane">
              {activeTab === "profile" && (
                <div className="ws-panel">
                  <div className="ws-panel-head">
                    <div>
                      <h3>Profile &amp; Appearance</h3>
                      <p className="ws-panel-sub">Your commuter identity, visual theme, and SafeTrack guardian.</p>
                    </div>
                    <span className="ws-count-pill">{sectionCounters.profile}</span>
                  </div>

                  <div className="ws-inset-card" style={{ marginBottom: 16 }}>
                    <div className="ws-inset-row">
                      <div>
                        <strong>Appearance</strong>
                        <small>Light mode is calibrated for crisp daytime &amp; evening readability; switch to Dark anytime.</small>
                      </div>
                      <div className="ws-seg-control" role="group" aria-label="Website appearance theme">
                        <button
                          type="button"
                          className={`ws-seg-btn${theme === "light" ? " is-active" : ""}`}
                          aria-pressed={theme === "light"}
                          onClick={() => onChangeTheme?.("light")}
                        >
                          <Sun size={13} /> Light
                        </button>
                        <button
                          type="button"
                          className={`ws-seg-btn${theme === "dark" ? " is-active" : ""}`}
                          aria-pressed={theme === "dark"}
                          onClick={() => onChangeTheme?.("dark")}
                        >
                          <Moon size={13} /> Dark
                        </button>
                      </div>
                    </div>
                  </div>

                  <div className="ws-field-grid">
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
                      Traveller profile
                      <select
                        value={profileDraft.commuterTag || "Daily Commuter"}
                        onChange={(e) => setProfileDraft((d) => ({ ...d, commuterTag: e.target.value }))}
                      >
                        <option value="Daily Commuter">Daily Commuter</option>
                        <option value="Evening Walker">Evening Walker</option>
                        <option value="Two-Wheeler Rider">Two-Wheeler Rider</option>
                        <option value="Student">Student</option>
                        <option value="Public Transit Rider">Public Transit Rider</option>
                      </select>
                    </label>
                  </div>

                  <div className="ws-section-divider">
                    <strong>SafeTrack Guardian Contact</strong>
                    <small>Required before turning on live guardian alerts or distress streaming.</small>
                  </div>

                  <div className="ws-field-grid">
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
                </div>
              )}

              {activeTab === "safetrack" && (
                <div className="ws-panel">
                  <div className="ws-panel-head">
                    <div>
                      <h3>SafeTrack &amp; SOS</h3>
                      <p className="ws-panel-sub">All incident entries stay encrypted locally. Zero SMS used.</p>
                    </div>
                    <span className="ws-count-pill">{sectionCounters.safetrack}</span>
                  </div>

                  {/* Clean Column-Header Channel Matrix inspired by modern SaaS notification layouts */}
                  <div className="ws-matrix-card">
                    <div className="ws-matrix-header">
                      <span className="ws-matrix-heading">Live Distress Channels</span>
                      <div className="ws-matrix-cols">
                        <span><MapPin size={13} /> GPS</span>
                        <span><Camera size={13} /> Cam</span>
                        <span><Mic size={13} /> Mic</span>
                      </div>
                    </div>
                    <div className="ws-matrix-row">
                      <div className="ws-row-copy">
                        <strong>Guardian Emergency Stream</strong>
                        <small>Active sensors sent on your Guardian link during SOS or off-route check-ins.</small>
                      </div>
                      <div className="ws-matrix-switches">
                        <SettingsSwitch
                          label="Share live GPS in distress stream"
                          checked={Boolean(features.guardianShareGps)}
                          onChange={(v) => updateFeature("guardianShareGps", v)}
                        />
                        <SettingsSwitch
                          label="Share camera video in distress stream"
                          checked={Boolean(features.guardianShareCamera)}
                          onChange={(v) => updateFeature("guardianShareCamera", v)}
                        />
                        <SettingsSwitch
                          label="Share microphone audio in distress stream"
                          checked={Boolean(features.guardianShareMic)}
                          onChange={(v) => updateFeature("guardianShareMic", v)}
                        />
                      </div>
                    </div>
                  </div>

                  {/* Hairline-separated toggles */}
                  <div className="ws-rows-group">
                    <div className="ws-row">
                      <div className="ws-row-copy">
                        <strong>Live Moving Link in Guardian Emails</strong>
                        <small>Includes your real-time /track map link; offline gaps hold your last confirmed point.</small>
                      </div>
                      <SettingsSwitch
                        label="Live moving link in Guardian emails"
                        checked={Boolean(safetyExtra.includeLiveLocation)}
                        onChange={(v) => setSafetyExtra((s) => ({ ...s, includeLiveLocation: v }))}
                      />
                    </div>
                    <div className="ws-row">
                      <div className="ws-row-copy">
                        <strong>Proactive Wavy Check-In &amp; Hazard Alerts</strong>
                        <small>Wavy checks on you during unexpected detours or late pauses and alerts before bumps.</small>
                      </div>
                      <SettingsSwitch
                        label="Proactive Wavy check-in"
                        checked={Boolean(features.enableGeminiProactiveWelfare)}
                        onChange={(v) => updateFeature("enableGeminiProactiveWelfare", v)}
                      />
                    </div>
                    <div className="ws-row">
                      <div className="ws-row-copy">
                        <strong>Auto-Start Stream on Unanswered SOS</strong>
                        <small>Begins visible camera &amp; mic stream automatically if an off-route prompt times out.</small>
                      </div>
                      <SettingsSwitch
                        label="Auto-start Guardian stream"
                        checked={Boolean(features.enableEmergencyVisibleCapture)}
                        onChange={(v) => updateFeature("enableEmergencyVisibleCapture", v)}
                      />
                    </div>
                  </div>

                  {/* Inset Card for Video Quality & Thresholds */}
                  <div className="ws-inset-card" style={{ marginTop: 14 }}>
                    <div className="ws-inset-row">
                      <div>
                        <strong>SOS Video Quality</strong>
                        <small>Choose battery conservation or smooth 480p live framing.</small>
                      </div>
                      <div className="ws-seg-control">
                        <button
                          type="button"
                          className={`ws-seg-btn${(features.sosVideoQuality || "battery") === "battery" ? " is-active" : ""}`}
                          onClick={() => updateFeature("sosVideoQuality", "battery")}
                        >
                          Battery Saver
                        </button>
                        <button
                          type="button"
                          className={`ws-seg-btn${features.sosVideoQuality === "hd_video" ? " is-active" : ""}`}
                          onClick={() => updateFeature("sosVideoQuality", "hd_video")}
                        >
                          Smooth 480p
                        </button>
                      </div>
                    </div>

                    <div className="ws-inset-row" style={{ marginTop: 12, flexWrap: "wrap", gap: 8 }}>
                      <div style={{ flex: "1 1 220px" }}>
                        <strong>Record Live SOS Stream to Google Drive</strong>
                        <small>
                          Saves live video, mic &amp; GPS to your &ldquo;WAYORA SOS Recordings&rdquo; Drive folder.{" "}
                          {isGoogleDriveMarkedGranted()
                            ? "Google Drive connected."
                            : "Asks Drive permission only when enabled."}
                        </small>
                      </div>
                      <SettingsSwitch
                        checked={Boolean(features.enableGoogleDriveSosRecording)}
                        label="Record Live SOS Stream to Google Drive"
                        onChange={async (nextVal) => {
                          setDriveNote("");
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
                            setDriveFolder(getLinkedWayoraDriveFolder());
                          } catch (err) {
                            updateFeature("enableGoogleDriveSosRecording", false);
                            setDriveNote(err?.message || "Could not open Google Drive authorization.");
                          }
                        }}
                      />
                      {driveNote && (
                        <small style={{ width: "100%", color: "#f87171" }}>{driveNote}</small>
                      )}
                      {isGoogleDriveMarkedGranted() && (
                        <div style={{ width: "100%", display: "flex", flexDirection: "column", gap: 6 }}>
                          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                            {driveFolder?.webViewLink && (
                              <a
                                href={driveFolder.webViewLink}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="ws-seg-btn"
                                style={{ textDecoration: "none" }}
                              >
                                Open Drive Folder ↗
                              </a>
                            )}
                            <button
                              type="button"
                              className="ws-seg-btn"
                              disabled={driveLoading}
                              onClick={async () => {
                                setDriveLoading(true);
                                setDriveNote("");
                                try {
                                  const token = getCachedGoogleProviderToken();
                                  if (!token) {
                                    setDriveNote("Drive session expired — toggle Drive off and on to reconnect.");
                                    return;
                                  }
                                  const folder = await getOrCreateWayoraDriveFolder(token, { shareWithLink: true });
                                  setDriveFolder(folder);
                                  const files = await listWayoraDriveFolderFiles(token, folder.id);
                                  setDriveFiles(files);
                                  if (!files.length) setDriveNote("Folder linked! No SOS recordings saved yet.");
                                } catch (err) {
                                  setDriveNote(err?.message || "Could not load WAYORA Drive folder.");
                                } finally {
                                  setDriveLoading(false);
                                }
                              }}
                            >
                              {driveLoading ? "Loading…" : driveFolder ? "View Recordings" : "Link Drive Folder"}
                            </button>
                          </div>
                          {driveFiles.length > 0 && (
                            <div style={{ display: "flex", flexDirection: "column", gap: 4, maxHeight: 130, overflowY: "auto" }}>
                              {driveFiles.slice(0, 8).map((f) => (
                                <a
                                  key={f.id}
                                  href={f.webViewLink}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  style={{
                                    display: "flex",
                                    justifyContent: "space-between",
                                    fontSize: 11.5,
                                    padding: "4px 8px",
                                    borderRadius: 8,
                                    textDecoration: "none",
                                    border: "1px solid var(--w-border, rgba(148,163,184,0.22))",
                                  }}
                                >
                                  <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{f.name}</span>
                                  <span style={{ flexShrink: 0, marginLeft: 8 }}>Open ↗</span>
                                </a>
                              ))}
                            </div>
                          )}
                        </div>
                      )}
                    </div>

                    <div className="ws-inset-row" style={{ marginTop: 12, flexWrap: "wrap", gap: 8 }}>
                      <div style={{ flex: "1 1 220px" }}>
                        <strong>Google Maps Companion Overlay (Android)</strong>
                        <small>
                          Shows a compact floating WAYORA pill over Google Maps during active navigation.
                        </small>
                      </div>
                      <SettingsSwitch
                        checked={Boolean(features.enableGoogleMapsCompanion)}
                        label="Google Maps Companion Overlay"
                        onChange={(enabled) => {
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
                        <div style={{ width: "100%", display: "flex", gap: 6, flexWrap: "wrap" }}>
                          <button
                            type="button"
                            className="ws-seg-btn"
                            onClick={() => window.WayoraNative?.requestOverlayPermission?.()}
                          >
                            {window.WayoraNative?.hasOverlayPermission?.() ? "Overlay Allowed ✓" : "Allow Overlay"}
                          </button>
                          <button
                            type="button"
                            className="ws-seg-btn"
                            onClick={() => window.WayoraNative?.requestNotificationAccess?.()}
                          >
                            {window.WayoraNative?.hasNotificationAccess?.() ? "Notification Access ✓" : "Grant Notification Access"}
                          </button>
                        </div>
                      )}
                    </div>

                    <div className="ws-field-grid ws-field-grid-3" style={{ marginTop: 12 }}>
                      <label>
                        Deviation limit (m)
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
                        Missed GPS alert
                        <select
                          value={safetyExtra.missedUpdateThresholdMin || 5}
                          onChange={(e) =>
                            setSafetyExtra((s) => ({ ...s, missedUpdateThresholdMin: Number(e.target.value) }))
                          }
                        >
                          <option value={3}>3 min gap</option>
                          <option value={5}>5 min gap</option>
                          <option value={10}>10 min gap</option>
                          <option value={15}>15 min gap</option>
                        </select>
                      </label>
                      <label>
                        Vault retention
                        <select
                          value={retentionDays}
                          onChange={(e) => setRetentionDays(Number(e.target.value))}
                        >
                          <option value={7}>7 days</option>
                          <option value={30}>30 days</option>
                          <option value={90}>90 days</option>
                        </select>
                      </label>
                    </div>
                  </div>

                  <div className="ws-vault-actions">
                    <button
                      type="button"
                      className="ws-secondary-btn"
                      onClick={async () => {
                        const bundle = await exportVaultEvidenceBundle();
                        const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: "application/json" });
                        const url = URL.createObjectURL(blob);
                        const a = document.createElement("a");
                        a.href = url;
                        a.download = `wayora-vault-${Date.now()}.json`;
                        a.click();
                        URL.revokeObjectURL(url);
                        setVaultNote(`Exported ${bundle.entries.length} entries (${bundle.encryption}).`);
                      }}
                    >
                      <Download size={14} /> Export Evidence JSON
                    </button>
                    <button
                      type="button"
                      className="ws-secondary-btn is-danger"
                      onClick={() => {
                        clearLocalVaultEntries();
                        setVaultNote("Local Incident Vault cleared.");
                      }}
                    >
                      <Trash2 size={14} /> Clear Local Vault
                    </button>
                  </div>
                  {vaultNote && <p className="ws-inline-note">{vaultNote}</p>}
                </div>
              )}

              {activeTab === "hazards" && (
                <div className="ws-panel">
                  <div className="ws-panel-head">
                    <div>
                      <h3>Hazards &amp; Weather</h3>
                      <p className="ws-panel-sub">Passing-time rain, terrain flood dips, and community street reports.</p>
                    </div>
                    <span className="ws-count-pill">{sectionCounters.hazards}</span>
                  </div>

                  <div className="ws-rows-group">
                    <div className="ws-row">
                      <div className="ws-row-copy">
                        <strong>3D Extruded Buildings</strong>
                        <small>Render 3D building heights at street zoom. Off by default on phones to stay smooth.</small>
                      </div>
                      <SettingsSwitch
                        label="3D Extruded Buildings"
                        checked={resolveMapGraphicsPrefs(features).enable3dBuildings}
                        onChange={(v) => updateFeature("enable3dBuildings", v)}
                      />
                    </div>
                    <div className="ws-row">
                      <div className="ws-row-copy">
                        <strong>3D Map Tilt (60° Angle)</strong>
                        <small>Allow tilting the map camera for angled views. Keep off on older phones for faster panning.</small>
                      </div>
                      <SettingsSwitch
                        label="3D Map Tilt"
                        checked={resolveMapGraphicsPrefs(features).enableMapTilt}
                        onChange={(v) => updateFeature("enableMapTilt", v)}
                      />
                    </div>
                    <div className="ws-row">
                      <div className="ws-row-copy">
                        <strong>Glass Blur Effects (Mobile)</strong>
                        <small>Enable frosted blur behind menus &amp; dock on phones. Uses more GPU &amp; battery.</small>
                      </div>
                      <SettingsSwitch
                        label="Glass Blur Effects (Mobile)"
                        checked={resolveMapGraphicsPrefs(features).enableMobileGlassBlur}
                        onChange={(v) => updateFeature("enableMobileGlassBlur", v)}
                      />
                    </div>
                    <div className="ws-row">
                      <div className="ws-row-copy">
                        <strong>Environmental Hazard Layer</strong>
                        <small>Display waterlogging, potholes, excavation &amp; barricades on the route map.</small>
                      </div>
                      <SettingsSwitch
                        label="Environmental Hazard Layer"
                        checked={features.enableEnvironmentalHazards}
                        onChange={(v) => updateFeature("enableEnvironmentalHazards", v)}
                      />
                    </div>
                    <div className="ws-row">
                      <div className="ws-row-copy">
                        <strong>Low-Lying Elevation Flood Screening</strong>
                        <small>Flags terrain dips coinciding with forecast rain (screening indicator only).</small>
                      </div>
                      <SettingsSwitch
                        label="Low-lying flood screening"
                        checked={features.enableFloodScreening}
                        onChange={(v) => updateFeature("enableFloodScreening", v)}
                      />
                    </div>
                    <div className="ws-row">
                      <div className="ws-row-copy">
                        <strong>RainViewer Past-Radar Overlay</strong>
                        <small>Optional recent precipitation imagery over the city map.</small>
                      </div>
                      <SettingsSwitch
                        label="RainViewer Past-Radar Overlay"
                        checked={features.enableRainViewerRadar}
                        onChange={(v) => updateFeature("enableRainViewerRadar", v)}
                      />
                    </div>
                    <div className="ws-row">
                      <div className="ws-row-copy">
                        <strong>Corroborated Road-Condition Anomalies</strong>
                        <small>Show roughness &amp; potholes confirmed across multiple two-wheeler trips.</small>
                      </div>
                      <SettingsSwitch
                        label="Corroborated Road-Condition Anomalies"
                        checked={features.showRoadAnomaliesLayer}
                        onChange={(v) => updateFeature("showRoadAnomaliesLayer", v)}
                      />
                    </div>
                  </div>
                </div>
              )}

              {activeTab === "monitoring" && (
                <div className="ws-panel">
                  <div className="ws-panel-head">
                    <div>
                      <h3>Voice &amp; Sensors</h3>
                      <p className="ws-panel-sub">Opt-in on-device intelligence. Short sound windows are zeroed immediately.</p>
                    </div>
                    <span className="ws-count-pill">{sectionCounters.monitoring}</span>
                  </div>

                  <div className="ws-rows-group">
                    <div className="ws-row">
                      <div className="ws-row-copy">
                        <strong>Hands-Free &ldquo;Hey Wavy&rdquo; Voice Standby</strong>
                        <small>
                          Low-power standby mic listens for &ldquo;Wavy&rdquo; or &ldquo;Wayora&rdquo; while minimized.{" "}
                          {window.WayoraNative ? (
                            <span className="ws-status-tag">Status: {permState.wakeStatus}</span>
                          ) : null}
                        </small>
                      </div>
                      <SettingsSwitch
                        label="Hands-free Hey Wavy voice standby"
                        checked={Boolean(features.enableWakeWordWayora)}
                        onChange={(v) => updateFeature("enableWakeWordWayora", v)}
                      />
                    </div>

                    {window.WayoraNative && (
                      <div className="ws-inset-card" style={{ margin: "6px 0 10px" }}>
                        <div className="ws-vault-actions" style={{ marginTop: 0 }}>
                          {(permState.microphone !== "granted" || permState.notifications !== "granted") && (
                            <button
                              type="button"
                              className="ws-secondary-btn is-accent"
                              onClick={() => window.WayoraNative?.requestAllSafetyPermissions?.()}
                            >
                              Allow Mic &amp; Notifications
                            </button>
                          )}
                          {permState.overlay !== "granted" && window.WayoraNative?.requestOverlayPermission && (
                            <button
                              type="button"
                              className="ws-secondary-btn"
                              onClick={() => window.WayoraNative.requestOverlayPermission()}
                            >
                              Allow Appear on Top
                            </button>
                          )}
                          {permState.backgroundBattery !== "granted" && window.WayoraNative?.requestIgnoreBatteryOptimizations && (
                            <button
                              type="button"
                              className="ws-secondary-btn"
                              onClick={() => window.WayoraNative.requestIgnoreBatteryOptimizations()}
                            >
                              Unrestricted Battery
                            </button>
                          )}
                          <button
                            type="button"
                            className="ws-secondary-btn"
                            onClick={() => {
                              onClose?.();
                              window.WAYORA_WAKE_WORD_TRIGGERED?.("Hey Wavy", "");
                            }}
                          >
                            Test Hey Wavy
                          </button>
                        </div>
                      </div>
                    )}

                    <div className="ws-row">
                      <div className="ws-row-copy">
                        <strong>Acoustic Street Activity Sensing</strong>
                        <small>Classifies urban ambient noise bands on-device during active sessions.</small>
                      </div>
                      <SettingsSwitch
                        label="Acoustic Street Activity Sensing"
                        checked={features.enableAcousticSensing}
                        onChange={(v) => updateFeature("enableAcousticSensing", v)}
                      />
                    </div>
                    <div className="ws-row">
                      <div className="ws-row-copy">
                        <strong>Battery-Conscious Sampling (14s interval)</strong>
                        <small>Sleeps between brief 0.96s sound checks to conserve battery.</small>
                      </div>
                      <SettingsSwitch
                        label="Battery-conscious sampling"
                        checked={features.acousticBatteryConscious}
                        onChange={(v) => updateFeature("acousticBatteryConscious", v)}
                      />
                    </div>
                    <div className="ws-row">
                      <div className="ws-row-copy">
                        <strong>Show Acoustic Activity Map Layer</strong>
                        <small>Color-codes road segments by aggregated time-of-day soundscape bands.</small>
                      </div>
                      <SettingsSwitch
                        label="Show Acoustic Activity Map Layer"
                        checked={features.showAcousticLayer}
                        onChange={(v) => updateFeature("showAcousticLayer", v)}
                      />
                    </div>
                    <div className="ws-row">
                      <div className="ws-row-copy">
                        <strong>Passive Two-Wheeler Road Sensing</strong>
                        <small>Uses motion sensors during 2W rides to flag candidate bumps/potholes locally.</small>
                      </div>
                      <SettingsSwitch
                        label="Passive Two-Wheeler Road Sensing"
                        checked={features.enableRoadConditionSensors}
                        onChange={(v) => updateFeature("enableRoadConditionSensors", v)}
                      />
                    </div>
                  </div>
                </div>
              )}

              {activeTab === "vehicle_coride" && (
                <div className="ws-panel">
                  <div className="ws-panel-head">
                    <div>
                      <h3>Cab &amp; Co-Ride Privacy</h3>
                      <p className="ws-panel-sub">Plate OCR never auto-uploads images; Co-Ride peers never see your Guardian.</p>
                    </div>
                    <span className="ws-count-pill">{sectionCounters.vehicle_coride}</span>
                  </div>

                  <div className="ws-rows-group">
                    <div className="ws-row">
                      <div className="ws-row-copy">
                        <strong>Verify Vehicle Tool During Rides</strong>
                        <small>Enables CameraX + ML Kit plate scanner &amp; quick confirmation during live navigation.</small>
                      </div>
                      <SettingsSwitch
                        label="Verify Vehicle tool during rides"
                        checked={features.enableVehicleVerifyPrompt}
                        onChange={(v) => updateFeature("enableVehicleVerifyPrompt", v)}
                      />
                    </div>
                    <div className="ws-row">
                      <div className="ws-row-copy">
                        <strong>Auto-Share Confirmed Plate with Guardian</strong>
                        <small>Attaches your verified cab/auto plate number to your SafeTrack live tracker card.</small>
                      </div>
                      <SettingsSwitch
                        label="Auto-share confirmed plate"
                        checked={features.vehicleAutoShareGuardian}
                        onChange={(v) => updateFeature("vehicleAutoShareGuardian", v)}
                      />
                    </div>
                    <div className="ws-row">
                      <div className="ws-row-copy">
                        <strong>Co-Ride: Share Destination by Default</strong>
                        <small>Recommended OFF so fellow passengers only see arrival checkpoints.</small>
                      </div>
                      <SettingsSwitch
                        label="Share destination with Co-Ride peers"
                        checked={features.corideDefaultShareDest}
                        onChange={(v) => updateFeature("corideDefaultShareDest", v)}
                      />
                    </div>
                    <div className="ws-row">
                      <div className="ws-row-copy">
                        <strong>Co-Ride: Share Live Link by Default</strong>
                        <small>Keep OFF unless you explicitly choose to share your route link with peers.</small>
                      </div>
                      <SettingsSwitch
                        label="Share live link with Co-Ride peers"
                        checked={features.corideDefaultShareLocation}
                        onChange={(v) => updateFeature("corideDefaultShareLocation", v)}
                      />
                    </div>
                  </div>
                </div>
              )}

              {activeTab === "permissions" && (
                <div className="ws-panel">
                  <div className="ws-panel-head">
                    <div>
                      <h3>Permissions &amp; Device</h3>
                      <p className="ws-panel-sub">Camera, Mic, and motion sensors activate only when you turn those tools on.</p>
                    </div>
                    <span className="ws-count-pill">{sectionCounters.permissions}</span>
                  </div>

                  <div className="ws-rows-group" style={{ marginBottom: 14 }}>
                    <div className="ws-row">
                      <div className="ws-row-copy">
                        <strong>Run in Background After Closing App</strong>
                        <small>
                          {features.allowBackgroundExecution !== false
                            ? "Allowed — Hey Wavy voice wake & background services stay ready if swiped closed."
                            : "Off — active navigation continues while minimized and stops automatically when swiped away."}
                        </small>
                      </div>
                      <SettingsSwitch
                        label="Run in background after closing app"
                        checked={features.allowBackgroundExecution !== false}
                        onChange={(v) => updateFeature("allowBackgroundExecution", v)}
                      />
                    </div>
                  </div>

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
                        "Optional plate OCR & visible SOS check-in capture",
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
                        "Wavy Live voice, safety check-ins & Acoustic Street Classifier",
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
                        "Motion Sensors",
                        permState.motionSensors,
                        "Two-wheeler passive pothole & speed-breaker detection",
                        () => {
                          updateFeature("enableRoadConditionSensors", !features.enableRoadConditionSensors);
                          void refreshPermissions();
                        },
                        features.enableRoadConditionSensors ? "Active" : "Enable",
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
                              "Unrestricted Battery",
                              permState.backgroundBattery,
                              "Prevents OS from pausing background SafeTrack & distress feeds",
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
                              "Appear on Top",
                              permState.overlay,
                              "Lets Hey Wavy open from background automatically",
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
                              className="ws-secondary-btn ws-perm-btn"
                              onClick={reqFn}
                            >
                              {customBtn || "Allow"}
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>

                  <div className="ws-vault-actions">
                    {window.WayoraNative?.requestAllSafetyPermissions && (
                      <button
                        type="button"
                        className="ws-secondary-btn is-accent"
                        onClick={() => window.WayoraNative.requestAllSafetyPermissions()}
                      >
                        Allow All Android Permissions
                      </button>
                    )}
                    {window.WayoraNative?.openAppSettings && (
                      <button
                        type="button"
                        className="ws-secondary-btn"
                        onClick={() => window.WayoraNative.openAppSettings()}
                      >
                        Open Device Settings
                      </button>
                    )}
                    <button
                      type="button"
                      className="ws-secondary-btn"
                      onClick={() => void refreshPermissions()}
                    >
                      Refresh Status
                    </button>
                  </div>
                </div>
              )}

              {activeTab === "account" && (
                <div className="ws-section">
                  <div className="ws-section-head">
                    <h3>Account &amp; Stored Data</h3>
                    <p>Review your signed-in account details and manage stored Wayora data.</p>
                  </div>
                  <div
                    style={{
                      display: "grid",
                      gap: 10,
                      padding: "12px 14px",
                      borderRadius: 12,
                      border: "1px solid var(--w-border)",
                      background: "var(--w-surface-inset)",
                      marginBottom: 12,
                      fontSize: 12.5,
                    }}
                  >
                    <div style={{ display: "flex", justifyContent: "space-between", gap: 10 }}>
                      <span style={{ opacity: 0.72 }}>Status</span>
                      <strong>{user?.id ? "Signed in" : "Guest (local only)"}</strong>
                    </div>
                    <div style={{ display: "flex", justifyContent: "space-between", gap: 10 }}>
                      <span style={{ opacity: 0.72 }}>Account name</span>
                      <strong>
                        {user?.user_metadata?.full_name || user?.user_metadata?.display_name || "—"}
                      </strong>
                    </div>
                    <div style={{ display: "flex", justifyContent: "space-between", gap: 10 }}>
                      <span style={{ opacity: 0.72 }}>Email</span>
                      <strong style={{ wordBreak: "break-all" }}>{user?.email || "—"}</strong>
                    </div>
                    <div style={{ display: "flex", justifyContent: "space-between", gap: 10 }}>
                      <span style={{ opacity: 0.72 }}>Sign-in provider</span>
                      <strong style={{ textTransform: "capitalize" }}>
                        {user?.app_metadata?.provider || "—"}
                      </strong>
                    </div>
                    <div style={{ display: "flex", justifyContent: "space-between", gap: 10 }}>
                      <span style={{ opacity: 0.72 }}>User ID</span>
                      <strong style={{ fontFamily: "monospace", fontSize: 11.5 }}>
                        {user?.id ? `${user.id.slice(0, 8)}…${user.id.slice(-4)}` : "—"}
                      </strong>
                    </div>
                  </div>
                  <ConnectedDevicesSection ownerEmail={user?.email} />
                  <DeleteAllDataSection user={user} />
                </div>
              )}
            </div>
          </div>
        )}

        {profileError && (
          <p className="profile-editor-message" aria-live="polite">
            {profileError}
          </p>
        )}

        <div className="ws-footer">
          <button type="button" className="ws-cancel-btn" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="ws-save-btn" disabled={profileSaving}>
            {profileSaving
              ? "Saving…"
              : enableSafeTrackAfterSave
                ? "Save & turn on SafeTrack"
                : "Save changes"}
          </button>
        </div>
      </form>
    </div>
  );
}

const USER_DATA_TABLES = [
  "incident_timeline_events",
  "safetrack_journeys",
  "vehicle_journey_verifications",
  "plate_driver_reviews",
  "community_profiles",
  "community_posts",
  "community_presence",
  "street_reports",
  "place_suggestions",
  "hazard_observations",
  "road_condition_anomalies",
  "co_ride_member_peers",
];

function DeleteAllDataSection({ user }) {
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [statusMsg, setStatusMsg] = useState("");

  async function handleDeleteAll() {
    if (deleting) return;
    setDeleting(true);
    setStatusMsg("");
    try {
      const uid = String(user?.id || "").trim();
      const email = String(user?.email || "").trim();

      if (uid && supabase) {
        // Best-effort deletion across all user-scoped Supabase tables
        await Promise.allSettled(
          USER_DATA_TABLES.map((tbl) =>
            supabase.from(tbl).delete().eq("user_id", uid),
          ),
        );
        if (email) {
          await Promise.allSettled([
            supabase.from("community_profiles").delete().eq("email", email),
          ]);
        }
        // Clear Wavy memory & saved profile/guardian metadata in Supabase Auth
        await clearWavyUserMemory(user).catch(() => {});
        await supabase.auth
          .updateUser({
            data: {
              wayora_wavy_memory: null,
              guardian_email: null,
              guardian_name: null,
              guardian_phone: null,
              full_name: null,
              display_name: null,
              phone: null,
            },
          })
          .catch(() => {});
      }

      // Clear local encrypted AES Vault
      try {
        await clearLocalVaultEntries();
      } catch {
        /* ignore */
      }

      // Remove all Wayora localStorage & sessionStorage entries (saved emails, guardian info, Drive links, caches)
      if (typeof window !== "undefined") {
        try {
          Object.keys(window.localStorage).forEach((k) => {
            if (/^wayora/i.test(k) || k.includes("guardian") || k.includes("wavy")) {
              window.localStorage.removeItem(k);
            }
          });
          window.sessionStorage.clear();
        } catch {
          /* ignore */
        }
      }

      // Sign out and return to home cleanly
      if (supabase?.auth?.signOut) {
        await supabase.auth.signOut().catch(() => {});
      }
      setStatusMsg("All your local & synced Wayora data has been deleted. Reloading…");
      setTimeout(() => {
        if (typeof window !== "undefined") window.location.href = "/";
      }, 650);
    } catch (err) {
      setStatusMsg(err?.message || "Could not finish deleting all data. Please try again.");
      setDeleting(false);
    }
  }

  return (
    <div
      style={{
        margin: "12px 16px 6px",
        padding: "12px 14px",
        borderRadius: 12,
        border: "1px solid rgba(239, 68, 68, 0.36)",
        background: "rgba(239, 68, 68, 0.08)",
        display: "flex",
        flexDirection: "column",
        gap: 8,
      }}
    >
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, flexWrap: "wrap" }}>
        <div>
          <strong style={{ fontSize: 12.5, color: "#fca5a5", display: "flex", alignItems: "center", gap: 6 }}>
            <Trash2 size={13} /> Delete all my data
          </strong>
          <small style={{ display: "block", fontSize: 11, opacity: 0.8, marginTop: 2 }}>
            Wipes saved emails, Guardian details, Wavy memory, offline Vault, and synced database records, then signs you out.
          </small>
        </div>
        {!confirmOpen && (
          <button
            type="button"
            className="ws-secondary-btn"
            style={{ borderColor: "rgba(239, 68, 68, 0.55)", color: "#fca5a5" }}
            onClick={() => setConfirmOpen(true)}
          >
            Delete all data
          </button>
        )}
      </div>
      {confirmOpen && (
        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          <button
            type="button"
            disabled={deleting}
            style={{
              padding: "6px 12px",
              borderRadius: 8,
              border: "1px solid rgba(239, 68, 68, 0.7)",
              background: "#dc2626",
              color: "#fff",
              fontSize: 12,
              fontWeight: 700,
              cursor: deleting ? "wait" : "pointer",
            }}
            onClick={() => void handleDeleteAll()}
          >
            {deleting ? "Deleting…" : "Yes, permanently delete everything"}
          </button>
          <button
            type="button"
            className="ws-cancel-btn"
            disabled={deleting}
            onClick={() => setConfirmOpen(false)}
          >
            Cancel
          </button>
        </div>
      )}
      {statusMsg && (
        <p style={{ margin: 0, fontSize: 11.5, color: "#fecaca" }} role="status">
          {statusMsg}
        </p>
      )}
    </div>
  );
}
