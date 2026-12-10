const FEATURE_SETTINGS_KEY = "wayora_feature_settings_v1";

export const DEFAULT_FEATURE_SETTINGS = {
  // Hazards & Environment
  enableEnvironmentalHazards: true,
  enableFloodScreening: true,
  enableRainViewerRadar: false,
  showRoadAnomaliesLayer: true,
  // Monitoring & Sensors (Opt-in by default)
  enableAcousticSensing: false,
  acousticBatteryConscious: true,
  showAcousticLayer: false,
  enableRoadConditionSensors: false,
  // Vehicle & Co-Ride Privacy
  enableVehicleVerifyPrompt: true,
  vehicleAutoShareGuardian: true,
  corideDefaultShareDest: false,
  corideDefaultShareLocation: false,
  // Proactive Gemini Safety & Visible SOS Capture (Opt-in for camera/audio)
  enableGeminiProactiveWelfare: true,
  enableEmergencyVisibleCapture: false,
  enableWakeWordWayora: true,
  // App-level master switch controlling whether services stay running in background
  allowBackgroundExecution: true,
};

function keyFor(userId = "") {
  const clean = String(userId || "").replace(/[^a-zA-Z0-9_-]/g, "");
  return clean ? `${FEATURE_SETTINGS_KEY}_${clean}` : FEATURE_SETTINGS_KEY;
}

export function loadFeatureSettings(userId = "") {
  if (typeof localStorage === "undefined") return { ...DEFAULT_FEATURE_SETTINGS };
  try {
    const raw = JSON.parse(localStorage.getItem(keyFor(userId)) || "null");
    if (!raw || typeof raw !== "object") return { ...DEFAULT_FEATURE_SETTINGS };
    return { ...DEFAULT_FEATURE_SETTINGS, ...raw };
  } catch {
    return { ...DEFAULT_FEATURE_SETTINGS };
  }
}

export function saveFeatureSettings(next, userId = "") {
  const clean = { ...DEFAULT_FEATURE_SETTINGS, ...(next || {}) };
  if (typeof localStorage !== "undefined") {
    try {
      localStorage.setItem(keyFor(userId), JSON.stringify(clean));
    } catch {
      /* ignore */
    }
  }
  if (typeof window !== "undefined") {
    window.WayoraNative?.setAllowBackgroundExecution?.(Boolean(clean.allowBackgroundExecution));
    window.dispatchEvent(new CustomEvent("wayora-feature-settings-changed", { detail: clean }));
  }
  return clean;
}
