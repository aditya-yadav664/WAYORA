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
  // Proactive Wavy Safety & Visible SOS Capture
  enableGeminiProactiveWelfare: true,
  enableEmergencyVisibleCapture: false,
  enableWakeWordWayora: false,
  // Granular Guardian live sharing channels + video quality ("battery" vs "hd_video")
  guardianShareGps: true,
  guardianShareCamera: true,
  guardianShareMic: true,
  sosVideoQuality: "battery",
  // Opt-in Google Drive recording (asks Drive permission only when enabled)
  enableGoogleDriveSosRecording: false,
  // App-level master switch controlling whether services stay running in background
  allowBackgroundExecution: true,
  // Opt-in Android floating companion over Google Maps (Overlay + Notification access)
  enableGoogleMapsCompanion: false,
  // Map graphics & performance (null = smart auto: ON on desktop, OFF on phones/WebView)
  enable3dBuildings: null,
  enableMapTilt: null,
  enableMobileGlassBlur: false,
};

export function isMobileOrWebView() {
  if (typeof window === "undefined") return false;
  if (window.WayoraNative) return true;
  return window.innerWidth < 768 || /android|iphone|ipad|mobile/i.test(navigator.userAgent || "");
}

export function getDeviceRamGb() {
  if (typeof window === "undefined") return 0;
  try {
    const nativeMb = Number(window.WayoraNative?.getDeviceRamMb?.() || 0);
    if (nativeMb > 0) return nativeMb / 1024;
  } catch {
    /* ignore */
  }
  const webMem = Number(navigator?.deviceMemory || 0);
  if (webMem > 0) return webMem;
  return 0;
}

export function isHighRamDevice() {
  const mobile = isMobileOrWebView();
  if (!mobile) return true;
  const gb = getDeviceRamGb();
  // > 4GB RAM threshold (6GB+ phones report ~5.4-5.8GB usable; 4GB phones report ~3.5-3.9GB)
  return gb > 4.1;
}

export function resolveMapGraphicsPrefs(settings) {
  const highRam = isHighRamDevice();
  return {
    enable3dBuildings:
      typeof settings?.enable3dBuildings === "boolean" ? settings.enable3dBuildings : highRam,
    enableMapTilt:
      typeof settings?.enableMapTilt === "boolean" ? settings.enableMapTilt : highRam,
    enableMobileGlassBlur: Boolean(settings?.enableMobileGlassBlur),
    deviceRamGb: getDeviceRamGb(),
  };
}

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
    window.WayoraNative?.setMapsCompanionEnabled?.(Boolean(clean.enableGoogleMapsCompanion));
    document.documentElement.classList.toggle("wayora-glass-on", Boolean(clean.enableMobileGlassBlur));
    window.dispatchEvent(new CustomEvent("wayora-feature-settings-changed", { detail: clean }));
  }
  return clean;
}
