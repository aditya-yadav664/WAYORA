import { DateTime } from "luxon";
import { buildLiveTrackUrl, getOrCreateSafetySessionId } from "./liveTracking.js";

export const SAFETY_STORAGE_KEY = "wayora_safety_guard_v1";
export const SAFETY_LOG_KEY = "wayora_safety_alert_logs_v1";

const OLD_DEFAULT_NOTES = new Set([
  "If I stray off route without answering, please check my live location pin.",
  "Drift Limit Crosses...Track The Location Live",
]);

export const DEFAULT_SAFETY_CONFIG = {
  enabled: true,
  guardianName: "",
  guardianEmail: "",
  senderName: "",
  deviationMeters: 500,
  cooldownMinutes: 5,
  includeLiveLocation: true,
  customNote: "Drift Limit Crossed...Track The Location Live",
};

const VALID_EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function scopedKey(base, userId = "") {
  const clean = String(userId || "").replace(/[^a-zA-Z0-9_-]/g, "");
  return clean ? `${base}_${clean}` : base;
}

export function loadSafetyConfig(userId = "") {
  if (typeof localStorage === "undefined") return { ...DEFAULT_SAFETY_CONFIG };
  try {
    const raw = JSON.parse(
      localStorage.getItem(scopedKey(SAFETY_STORAGE_KEY, userId)) || "null",
    );
    if (!raw || typeof raw !== "object") return { ...DEFAULT_SAFETY_CONFIG };
    return {
      ...DEFAULT_SAFETY_CONFIG,
      ...raw,
      customNote:
        !raw.customNote || OLD_DEFAULT_NOTES.has(raw.customNote)
          ? DEFAULT_SAFETY_CONFIG.customNote
          : raw.customNote,
      deviationMeters: Math.max(
        50,
        Math.min(10000, Number(raw.deviationMeters) || DEFAULT_SAFETY_CONFIG.deviationMeters),
      ),
      cooldownMinutes: Math.max(
        1,
        Math.min(120, Number(raw.cooldownMinutes) || DEFAULT_SAFETY_CONFIG.cooldownMinutes),
      ),
    };
  } catch {
    return { ...DEFAULT_SAFETY_CONFIG };
  }
}

export function saveSafetyConfig(config, userId = "") {
  const clean = {
    ...DEFAULT_SAFETY_CONFIG,
    ...config,
    deviationMeters: Math.max(
      50,
      Math.min(10000, Math.round(Number(config?.deviationMeters) || 500)),
    ),
    cooldownMinutes: Math.max(
      1,
      Math.min(120, Math.round(Number(config?.cooldownMinutes) || 5)),
    ),
  };
  if (typeof localStorage !== "undefined") {
    try {
      localStorage.setItem(scopedKey(SAFETY_STORAGE_KEY, userId), JSON.stringify(clean));
    } catch {
      /* ignore */
    }
  }
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event("wayora-safety-config-changed"));
  }
  return clean;
}

export function loadAlertLogs(userId = "") {
  if (typeof localStorage === "undefined") return [];
  try {
    const rows = JSON.parse(
      localStorage.getItem(scopedKey(SAFETY_LOG_KEY, userId)) || "[]",
    );
    return Array.isArray(rows) ? rows : [];
  } catch {
    return [];
  }
}

export function appendAlertLog(entry, userId = "") {
  const next = [
    { ...entry, id: entry.id || `alert-${Date.now()}` },
    ...loadAlertLogs(userId),
  ].slice(0, 30);
  if (typeof localStorage !== "undefined") {
    try {
      localStorage.setItem(scopedKey(SAFETY_LOG_KEY, userId), JSON.stringify(next));
    } catch {
      /* ignore */
    }
  }
  return next;
}

/**
 * Pure threshold + cooldown check for live navigation route deviation.
 */
export function shouldTriggerDeviationAlert(
  offRouteMetres,
  config,
  lastSentAt = 0,
  now = Date.now(),
) {
  if (!config?.enabled) return { trigger: false, reason: "disabled" };
  const email = String(config.guardianEmail || "").trim();
  if (!VALID_EMAIL_RE.test(email)) {
    return { trigger: false, reason: "missing_guardian_email" };
  }
  const threshold = Math.max(50, Number(config.deviationMeters) || 500);
  if (!Number.isFinite(offRouteMetres) || offRouteMetres < threshold) {
    return { trigger: false, reason: "within_route" };
  }
  const cooldownMs = Math.max(1, Number(config.cooldownMinutes) || 5) * 60000;
  if (lastSentAt > 0 && now - lastSentAt < cooldownMs) {
    return {
      trigger: false,
      reason: "cooldown",
      retryInSec: Math.ceil((cooldownMs - (now - lastSentAt)) / 1000),
    };
  }
  return {
    trigger: true,
    reason: "threshold_exceeded",
    offRouteMetres: Math.round(offRouteMetres),
    thresholdMeters: threshold,
  };
}

/**
 * Dispatches a live Brevo transactional email containing live GPS coordinates,
 * Google Maps link, destination context, and deviation distance.
 */
export async function sendBrevoDeviationAlert({
  config,
  userId = "",
  travelerName = "Wayora Commuter",
  destinationLabel = "Planned destination",
  plannedRouteLabel = "Active Wayora Route",
  coords = null,
  offRouteMetres = 0,
  accuracyM = null,
  sessionId = "",
  isTest = false,
  apiKeyOverride = "",
} = {}) {
  const cleanCfg = { ...DEFAULT_SAFETY_CONFIG, ...(config || {}) };
  const recipientEmail = String(cleanCfg.guardianEmail || "").trim();
  if (!VALID_EMAIL_RE.test(recipientEmail)) {
    throw new Error("Please enter a valid Guardian Email address first.");
  }

  const envKey =
    typeof import.meta !== "undefined" ? import.meta.env?.VITE_BREVO_API_KEY : "";
  const apiKey = String(apiKeyOverride || envKey || "").trim();
  if (!apiKey) {
    throw new Error("Alert email service is unavailable right now.");
  }

  const traveler = String(cleanCfg.senderName || travelerName || "Wayora Commuter").trim();
  const guardian = String(cleanCfg.guardianName || "Trusted Contact").trim();
  const timeIst = DateTime.now().setZone("Asia/Kolkata").toFormat("d LLL yyyy, h:mm a 'IST'");

  const hasCoords =
    cleanCfg.includeLiveLocation &&
    Array.isArray(coords) &&
    coords.length >= 2 &&
    Number.isFinite(coords[0]) &&
    Number.isFinite(coords[1]);
  const latStr = hasCoords ? coords[1].toFixed(6) : null;
  const lngStr = hasCoords ? coords[0].toFixed(6) : null;
  const sid = sessionId || getOrCreateSafetySessionId(userId);
  const wayoraLiveUrl = buildLiveTrackUrl({
    sessionId: sid,
    travelerName: traveler,
    destinationLabel,
    coords: hasCoords ? coords : null,
    offRouteMetres,
    thresholdMeters: cleanCfg.deviationMeters,
  });
  const googleMapsUrl = hasCoords
    ? `https://maps.google.com/?q=${latStr},${lngStr}`
    : null;

  const subject = isTest
    ? `[Wayora SafeTrack Test] Live Location Check for ${traveler}`
    : `[WAYORA SAFETRACK] ${traveler} deviated ${Math.round(offRouteMetres)}m from planned route`;

  const htmlContent = `
  <div style="font-family:Inter,Segoe UI,Arial,sans-serif;background:#0a0f12;color:#f1f5f9;padding:24px;border-radius:12px;max-width:560px;margin:auto;border:1px solid #1e293b;">
    <div style="font-size:11px;letter-spacing:1.4px;text-transform:uppercase;color:${isTest ? "#22c55e" : "#fb7185"};font-weight:700;">
      ${isTest ? "WAYORA SAFETRACK · LIVE TRACK TEST" : "WAYORA SAFETRACK · ROUTE DEVIATION ALERT"}
    </div>
    <h2 style="margin:8px 0 6px;color:#ffffff;font-size:20px;">
      ${isTest ? `Live Map Stream Test from ${traveler}` : `${traveler} has deviated from the planned route`}
    </h2>
    <p style="margin:0 0 16px;color:#94a3b8;font-size:14px;line-height:1.5;">
      Hi ${guardian}, ${
        isTest
          ? `this test shares ${traveler}'s real-time live location stream on Wayora.`
          : `Wayora detected that <strong>${traveler}</strong> moved <strong>${Math.round(offRouteMetres)} m</strong> off their original planned route (exceeding their <strong>${cleanCfg.deviationMeters} m</strong> guideline).`
      }
    </p>
    <div style="background:#111827;border:1px solid #334155;border-radius:10px;padding:14px;margin-bottom:16px;font-size:13px;">
      <div style="margin-bottom:6px;"><strong style="color:#cbd5e1;">Time:</strong> ${timeIst}</div>
      <div style="margin-bottom:6px;"><strong style="color:#cbd5e1;">Destination:</strong> ${destinationLabel}</div>
      <div style="margin-bottom:6px;"><strong style="color:#cbd5e1;">Route:</strong> ${plannedRouteLabel}</div>
      ${
        isTest
          ? `<div><strong style="color:#cbd5e1;">Threshold Guideline:</strong> ${cleanCfg.deviationMeters} m</div>`
          : `<div><strong style="color:#cbd5e1;">Drift from Original Route:</strong> ${Math.round(offRouteMetres)} m (Threshold: ${cleanCfg.deviationMeters} m)</div>`
      }
      ${cleanCfg.customNote ? `<div style="margin-top:8px;padding-top:8px;border-top:1px solid #1e293b;color:#e2e8f0;"><em>"${cleanCfg.customNote}"</em></div>` : ""}
    </div>
    <div style="background:#0f1f18;border:1px solid #22c55e55;border-radius:10px;padding:16px;margin-bottom:16px;">
      <div style="font-size:12px;color:#86efac;font-weight:700;margin-bottom:6px;">REAL-TIME MOVING MAP STREAM</div>
      ${
        hasCoords
          ? `<div style="font-size:13px;color:#e2e8f0;margin-bottom:12px;">Latest GPS: <code>${latStr}, ${lngStr}</code>${accuracyM ? ` (±${Math.round(accuracyM)}m)` : ""}</div>`
          : ""
      }
      <a href="${wayoraLiveUrl}" style="display:inline-block;background:#c5f36a;color:#111c0d;font-weight:800;text-decoration:none;padding:11px 16px;border-radius:9px;font-size:13.5px;margin-right:10px;">Watch Live Moving Map on WAYORA →</a>
      ${
        googleMapsUrl
          ? `<a href="${googleMapsUrl}" style="display:inline-block;color:#7dd3fc;text-decoration:underline;font-size:12px;margin-top:8px;">Open Snapshot in Google Maps</a>`
          : ""
      }
    </div>
    <div style="font-size:11px;color:#64748b;">The Wayora live link continuously updates the user's moving location on the map.</div>
  </div>`;

  const res = await fetch("https://api.brevo.com/v3/smtp/email", {
    method: "POST",
    headers: {
      accept: "application/json",
      "api-key": apiKey,
      "content-type": "application/json",
    },
    body: JSON.stringify({
      sender: {
        name: "Wayora SafeTrack",
        email: "adityadav664@gmail.com",
      },
      to: [{ email: recipientEmail, name: guardian }],
      subject,
      htmlContent,
      textContent: `${subject}\nTime: ${timeIst}\nDestination: ${destinationLabel}\nWatch Live Moving Map on WAYORA: ${wayoraLiveUrl}${
        googleMapsUrl ? `\nGoogle Maps Snapshot: ${googleMapsUrl}` : ""
      }`,
    }),
  });

  const payload = await res.json().catch(() => ({}));
  if (!res.ok) {
    const errMsg = payload?.message || `Email delivery failed (${res.status})`;
    appendAlertLog(
      {
        type: isTest ? "Test Alert" : "Route Deviation",
        status: "failed",
        recipientEmail,
        offRouteMetres: Math.round(offRouteMetres),
        thresholdMeters: cleanCfg.deviationMeters,
        coords: hasCoords ? [Number(lngStr), Number(latStr)] : null,
        detail: errMsg,
        createdAt: Date.now(),
      },
      userId,
    );
    throw new Error(errMsg);
  }

  appendAlertLog(
    {
      type: isTest ? "Test Alert" : "Route Deviation",
      status: "sent",
      recipientEmail,
      offRouteMetres: Math.round(offRouteMetres),
      thresholdMeters: cleanCfg.deviationMeters,
      coords: hasCoords ? [Number(lngStr), Number(latStr)] : null,
      messageId: payload?.messageId || "",
      createdAt: Date.now(),
    },
    userId,
  );
  return payload;
}
