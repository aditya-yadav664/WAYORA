import { DateTime } from "luxon";
import { buildLiveTrackUrl, getOrCreateSafetySessionId } from "./liveTracking.js";
import { supabase } from "../supabase.js";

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
  missedUpdateThresholdMin: 5,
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
    const fallback = userId
      ? JSON.parse(localStorage.getItem(SAFETY_STORAGE_KEY) || "null")
      : null;
    const merged = raw && typeof raw === "object" ? raw : fallback;
    if (!merged || typeof merged !== "object") return { ...DEFAULT_SAFETY_CONFIG };
    const guardianEmail =
      String(merged.guardianEmail || "").trim() ||
      String(fallback?.guardianEmail || "").trim();
    const guardianName =
      String(merged.guardianName || "").trim() ||
      String(fallback?.guardianName || "").trim();
    const senderName =
      String(merged.senderName || "").trim() ||
      String(fallback?.senderName || "").trim();
    return {
      ...DEFAULT_SAFETY_CONFIG,
      ...merged,
      guardianEmail,
      guardianName,
      senderName,
      customNote:
        !merged.customNote || OLD_DEFAULT_NOTES.has(merged.customNote)
          ? DEFAULT_SAFETY_CONFIG.customNote
          : merged.customNote,
      deviationMeters: Math.max(
        50,
        Math.min(10000, Number(merged.deviationMeters) || DEFAULT_SAFETY_CONFIG.deviationMeters),
      ),
      cooldownMinutes: Math.max(
        1,
        Math.min(120, Number(merged.cooldownMinutes) || DEFAULT_SAFETY_CONFIG.cooldownMinutes),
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
      if (userId && clean.guardianEmail) {
        localStorage.setItem(SAFETY_STORAGE_KEY, JSON.stringify(clean));
      }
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
 * Evaluates whether expected GPS updates have been missed beyond thresholdMin.
 */
export function shouldTriggerMissedUpdateAlert(
  lastUpdateMs,
  config,
  lastMissedAlertAt = 0,
  now = Date.now(),
) {
  if (!config?.enabled || !lastUpdateMs) return { trigger: false, reason: "inactive" };
  const email = String(config.guardianEmail || "").trim();
  if (!VALID_EMAIL_RE.test(email)) return { trigger: false, reason: "missing_guardian_email" };
  const thresholdMin = Math.max(1, Math.min(60, Number(config.missedUpdateThresholdMin) || 5));
  const ageMs = now - lastUpdateMs;
  if (ageMs < thresholdMin * 60000) return { trigger: false, reason: "within_threshold" };
  if (lastMissedAlertAt > 0 && now - lastMissedAlertAt < thresholdMin * 2 * 60000) {
    return { trigger: false, reason: "cooldown" };
  }
  return { trigger: true, missedMinutes: Math.round(ageMs / 60000), thresholdMin };
}

/**
 * Sends a missed-update Guardian email via Brevo (no SMS) clearly indicating the last confirmed position may be outdated.
 */
export async function sendMissedUpdateGuardianAlert({
  config,
  userId = "",
  travelerName = "Wayora Commuter",
  destinationLabel = "Planned destination",
  lastCoords = null,
  lastUpdateMs = 0,
  missedMinutes = 5,
  sessionId = "",
} = {}) {
  return sendBrevoDeviationAlert({
    alertType: "missed_update",
    config: {
      ...config,
      customNote: `No GPS update received for ${missedMinutes} min. Connection may be lost — the last confirmed location may be outdated.`,
    },
    userId,
    travelerName,
    destinationLabel,
    plannedRouteLabel: `Last confirmed ${lastUpdateMs ? DateTime.fromMillis(lastUpdateMs, { zone: "Asia/Kolkata" }).toFormat("h:mm a IST") : "unknown"}`,
    coords: lastCoords,
    offRouteMetres: 0,
    missedMinutes,
    sessionId,
    isTest: false,
  });
}

function escapeHtml(raw) {
  return String(raw ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function buildAlertCopy({
  alertType = "deviation",
  isTest = false,
  traveler = "Wayora Commuter",
  guardian = "Trusted Contact",
  offRouteMetres = 0,
  thresholdMeters = 500,
  missedMinutes = 5,
}) {
  const safeTraveler = escapeHtml(traveler);
  const safeGuardian = escapeHtml(guardian);
  if (isTest || alertType === "test") {
    return {
      eyebrow: "WAYORA SAFETRACK · LIVE TRACK TEST",
      accent: "#22c55e",
      subject: `[Wayora SafeTrack Test] Live Location Check for ${traveler}`,
      headline: `Live Map Stream Test from ${safeTraveler}`,
      intro: `Hi ${safeGuardian}, this test shares <strong>${safeTraveler}</strong>'s real-time live location stream on Wayora.`,
      metricLabel: "Threshold Guideline",
      metricValue: `${thresholdMeters} m`,
      logType: "Test Alert",
    };
  }
  if (alertType === "welfare_timeout") {
    return {
      eyebrow: "WAYORA SAFETRACK · UNANSWERED SAFETY CHECK",
      accent: "#ef4444",
      subject: `[URGENT WAYORA SOS] ${traveler} did not respond to safety check`,
      headline: `${traveler} did not reply to a safety check`,
      intro: `Hi ${guardian}, Wayora prompted <strong>${traveler}</strong> with a spoken safety check${offRouteMetres > 0 ? ` (${Math.round(offRouteMetres)} m off planned corridor in a low-activity stretch)` : ""} and received no confirmation before the timer ended.`,
      metricLabel: "Check-In Trigger",
      metricValue: offRouteMetres > 0 ? `Unanswered · ${Math.round(offRouteMetres)} m off route` : "Unanswered spoken safety check",
      logType: "Unanswered Welfare Check",
    };
  }
  if (alertType === "manual_sos") {
    return {
      eyebrow: "WAYORA SAFETRACK · TRAVELER SOS ALERT",
      accent: "#ef4444",
      subject: `[URGENT WAYORA SOS] ${traveler} requested Guardian help`,
      headline: `${traveler} triggered an emergency Guardian alert`,
      intro: `Hi ${guardian}, <strong>${traveler}</strong> manually requested immediate Guardian attention via WAYORA SafeTrack and Wavy. Check their live location & stream below right away.`,
      metricLabel: "Alert Source",
      metricValue: "Direct traveler / Wavy SOS trigger",
      logType: "Manual SOS Alert",
    };
  }
  if (alertType === "missed_update") {
    return {
      eyebrow: "WAYORA SAFETRACK · SIGNAL / UPDATE GAP",
      accent: "#f59e0b",
      subject: `[WAYORA SAFETRACK] Signal gap (${missedMinutes}m) for ${traveler}`,
      headline: `No GPS update from ${traveler} for ${missedMinutes} min`,
      intro: `Hi ${guardian}, Wayora stopped receiving live GPS check-ins from <strong>${traveler}</strong> for ${missedMinutes} minutes. Connectivity may be lost — the pin below marks their <strong>last confirmed location</strong>.`,
      metricLabel: "Signal Status",
      metricValue: `Last update ${missedMinutes} min ago (may be outdated)`,
      logType: "Signal Gap",
    };
  }
  if (alertType === "vehicle_deviation") {
    return {
      eyebrow: "WAYORA SAFETRACK · VEHICLE DEVIATION ALERT",
      accent: "#fb7185",
      subject: `[WAYORA VEHICLE ALERT] ${traveler}'s ride deviated ${Math.round(offRouteMetres)}m off route`,
      headline: `${traveler}'s vehicle moved off the planned route`,
      intro: `Hi ${guardian}, Wayora detected that <strong>${traveler}</strong>'s cab/auto moved <strong>${Math.round(offRouteMetres)} m</strong> away from their planned corridor without progressing toward the destination.`,
      metricLabel: "Vehicle Corridor Drift",
      metricValue: `${Math.round(offRouteMetres)} m off planned path`,
      logType: "Vehicle Deviation",
    };
  }
  if (alertType === "severe_hazard") {
    return {
      eyebrow: "WAYORA SAFETRACK · SEVERE HAZARD WARNING",
      accent: "#f59e0b",
      subject: `[WAYORA ADVISORY] ${traveler} near severe route hazard`,
      headline: `${traveler} is near a reported severe route hazard`,
      intro: `Hi ${guardian}, <strong>${traveler}</strong> is navigating near a corroborated severe hazard (flooding/road obstruction) and SafeTrack is sharing their live route stream.`,
      metricLabel: "Corridor Status",
      metricValue: offRouteMetres > 0 ? `${Math.round(offRouteMetres)} m off path near hazard` : "Active corridor near severe hazard",
      logType: "Severe Hazard Advisory",
    };
  }
  return {
    eyebrow: "WAYORA SAFETRACK · ROUTE DEVIATION ALERT",
    accent: "#fb7185",
    subject: `[WAYORA SAFETRACK] ${traveler} deviated ${Math.round(offRouteMetres)}m from planned route`,
    headline: `${traveler} has deviated from the planned route`,
    intro: `Hi ${guardian}, Wayora detected that <strong>${traveler}</strong> moved <strong>${Math.round(offRouteMetres)} m</strong> off their original planned route (exceeding their <strong>${thresholdMeters} m</strong> guideline).`,
    metricLabel: "Drift from Original Route",
    metricValue: `${Math.round(offRouteMetres)} m (Threshold: ${thresholdMeters} m)`,
    logType: "Route Deviation",
  };
}

/**
 * Dispatches a live Brevo transactional email tailored to the alert type,
 * containing live GPS coordinates, SafeTrack live viewer link, and optional distress stream notice.
 */
export async function sendBrevoDeviationAlert({
  alertType = "deviation",
  config,
  userId = "",
  travelerName = "Wayora Commuter",
  destinationLabel = "Planned destination",
  plannedRouteLabel = "Active Wayora Route",
  coords = null,
  offRouteMetres = 0,
  missedMinutes = 5,
  accuracyM = null,
  distressStreamActive = false,
  sessionId = "",
  ownerEmail = "",
  batteryPct = null,
  isCharging = false,
  isTest = false,
} = {}) {
  const cleanCfg = { ...DEFAULT_SAFETY_CONFIG, ...(config || {}) };
  const recipientEmail = String(cleanCfg.guardianEmail || "").trim();
  if (!VALID_EMAIL_RE.test(recipientEmail)) {
    throw new Error("Please enter a valid Guardian Email address first.");
  }

  if (!supabase) throw new Error("SafeTrack email service is unavailable right now.");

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
  const resolvedOwnerEmail =
    ownerEmail ||
    (typeof supabase?.auth?.getUser === "function"
      ? await supabase.auth.getUser().then(({ data }) => data?.user?.email || "").catch(() => "")
      : "");
  const wayoraLiveUrl = buildLiveTrackUrl({
    sessionId: sid,
    travelerName: traveler,
    destinationLabel,
    coords: hasCoords ? coords : null,
    offRouteMetres,
    thresholdMeters: cleanCfg.deviationMeters,
    ownerEmail: resolvedOwnerEmail,
    batteryPct,
    isCharging,
  });
  const googleMapsUrl = hasCoords
    ? `https://maps.google.com/?q=${latStr},${lngStr}`
    : null;

  const copy = buildAlertCopy({
    alertType: isTest ? "test" : alertType,
    isTest,
    traveler,
    guardian,
    offRouteMetres,
    thresholdMeters: cleanCfg.deviationMeters,
    missedMinutes,
  });
  const subject = copy.subject;

  const htmlContent = `
  <div style="font-family:Inter,Segoe UI,Arial,sans-serif;background:#0a0f12;color:#f1f5f9;padding:24px;border-radius:12px;max-width:560px;margin:auto;border:1px solid #1e293b;">
    <div style="font-size:11px;letter-spacing:1.4px;text-transform:uppercase;color:${copy.accent};font-weight:700;">
      ${copy.eyebrow}
    </div>
    <h2 style="margin:8px 0 6px;color:#ffffff;font-size:20px;">
      ${copy.headline}
    </h2>
    <p style="margin:0 0 16px;color:#94a3b8;font-size:14px;line-height:1.5;">
      ${copy.intro}
    </p>
    <div style="background:#111827;border:1px solid #334155;border-radius:10px;padding:14px;margin-bottom:16px;font-size:13px;">
      <div style="margin-bottom:6px;"><strong style="color:#cbd5e1;">Time:</strong> ${timeIst}</div>
      <div style="margin-bottom:6px;"><strong style="color:#cbd5e1;">Destination:</strong> ${destinationLabel}</div>
      <div style="margin-bottom:6px;"><strong style="color:#cbd5e1;">Route / Vehicle:</strong> ${plannedRouteLabel}</div>
      <div><strong style="color:#cbd5e1;">${copy.metricLabel}:</strong> ${copy.metricValue}</div>
      ${cleanCfg.customNote ? `<div style="margin-top:8px;padding-top:8px;border-top:1px solid #1e293b;color:#e2e8f0;"><em>"${cleanCfg.customNote}"</em></div>` : ""}
    </div>
    ${
      distressStreamActive
        ? `<div style="background:#2a1215;border:1px solid #ef444466;border-radius:10px;padding:12px 14px;margin-bottom:14px;font-size:12.5px;color:#fecaca;">
            <strong style="color:#fca5a5;">LIVE CAMERA &amp; AUDIO FEED ENABLED:</strong> Open the Wayora link below to view the traveler's live video &amp; mic feed in real time.
          </div>`
        : ""
    }
    <div style="background:#0f1f18;border:1px solid #22c55e55;border-radius:10px;padding:16px;margin-bottom:16px;">
      <div style="font-size:12px;color:#86efac;font-weight:700;margin-bottom:6px;">REAL-TIME MOVING MAP STREAM</div>
      ${
        hasCoords
          ? `<div style="font-size:13px;color:#e2e8f0;margin-bottom:12px;">Latest GPS: <code>${latStr}, ${lngStr}</code>${accuracyM ? ` (±${Math.round(accuracyM)}m)` : ""}</div>`
          : ""
      }
      <a href="${wayoraLiveUrl}" style="display:inline-block;background:#c5f36a;color:#111c0d;font-weight:800;text-decoration:none;padding:11px 16px;border-radius:9px;font-size:13.5px;margin-right:10px;">${distressStreamActive ? "Watch Live Map & Video Feed →" : "Watch Live Moving Map on WAYORA →"}</a>
      ${
        googleMapsUrl
          ? `<a href="${googleMapsUrl}" style="display:inline-block;color:#7dd3fc;text-decoration:underline;font-size:12px;margin-top:8px;">Open Snapshot in Google Maps</a>`
          : ""
      }
    </div>
    <div style="font-size:11px;color:#64748b;">The Wayora live link continuously updates the traveler's moving location on the map.</div>
  </div>`;

  const { data: payload, error: sendError } = await supabase.functions.invoke("safetrack-email", {
    body: {
      sender: {
        name: "Wayora SafeTrack",
        email: "adityadav664@gmail.com",
      },
      to: [{ email: recipientEmail, name: guardian }],
      subject,
      htmlContent,
      textContent: `${subject}\nTime: ${timeIst}\nDestination: ${destinationLabel}\n${copy.metricLabel}: ${copy.metricValue}\nWatch Live Moving Map on WAYORA: ${wayoraLiveUrl}${
        googleMapsUrl ? `\nGoogle Maps Snapshot: ${googleMapsUrl}` : ""
      }`,
    },
  });
  if (sendError || payload?.error) {
    const errMsg = payload?.error || sendError?.message || "Email delivery failed.";
    appendAlertLog(
      {
        type: copy.logType,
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
      type: copy.logType,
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
