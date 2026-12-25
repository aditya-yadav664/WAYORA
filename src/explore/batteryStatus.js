/**
 * Cross-platform battery status helper.
 * Uses Android's native BatteryManager bridge (`window.WayoraNative.getBatteryStatus()`)
 * when running inside the WAYORA Android app, and falls back to `navigator.getBattery()`
 * on desktop/mobile web browsers.
 */
export async function readDeviceBatteryStatus() {
  if (typeof window !== "undefined" && typeof window.WayoraNative?.getBatteryPercent === "function") {
    try {
      const pct = Number(window.WayoraNative.getBatteryPercent());
      if (Number.isFinite(pct) && pct >= 0 && pct <= 100) {
        const charging = Boolean(window.WayoraNative?.isBatteryCharging?.());
        return {
          level: Math.round(pct),
          charging,
          powerSaveMode: false,
          isLow: pct <= 20 && !charging,
          isCritical: pct <= 15 && !charging,
          source: "android-native",
        };
      }
    } catch {
      /* fall through */
    }
  }
  if (typeof window !== "undefined" && typeof window.WayoraNative?.getBatteryStatus === "function") {
    try {
      const raw = window.WayoraNative.getBatteryStatus();
      const parsed = typeof raw === "string" ? JSON.parse(raw) : raw;
      const level = Number.isFinite(Number(parsed?.level))
        ? Math.max(0, Math.min(100, Math.round(Number(parsed.level))))
        : null;
      const charging = Boolean(parsed?.charging);
      const powerSaveMode = Boolean(parsed?.powerSaveMode);
      return {
        level,
        charging,
        powerSaveMode,
        isLow: level !== null && level <= 20 && !charging,
        isCritical: level !== null && level <= 15 && !charging,
        source: "android",
      };
    } catch {
      /* fall through to web Battery API */
    }
  }

  if (typeof navigator !== "undefined" && typeof navigator.getBattery === "function") {
    try {
      const mgr = await navigator.getBattery();
      const level = Number.isFinite(mgr?.level)
        ? Math.max(0, Math.min(100, Math.round(mgr.level * 100)))
        : null;
      const charging = Boolean(mgr?.charging);
      return {
        level,
        charging,
        powerSaveMode: false,
        isLow: level !== null && level <= 20 && !charging,
        isCritical: level !== null && level <= 15 && !charging,
        source: "web",
      };
    } catch {
      /* ignore */
    }
  }

  return {
    level: null,
    charging: false,
    powerSaveMode: false,
    isLow: false,
    isCritical: false,
    source: "unknown",
  };
}

export function shouldUseBatterySaver(status) {
  if (!status) return false;
  if (status.powerSaveMode) return true;
  return status.level !== null && status.level <= 20 && !status.charging;
}
