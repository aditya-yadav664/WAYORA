import { supabase } from "../supabase.js";
import { haversineMetres } from "./navigation.js";
import { recordIncidentEvent } from "./incidentVault.js";

const PLATE_REGEX = /\b([A-Z]{2}[\s-]?[0-9]{1,2}[\s-]?[A-Z]{0,3}[\s-]?[0-9]{3,4}|[0-9]{2}[\s-]?BH[\s-]?[0-9]{4}[\s-]?[A-Z]{1,2})\b/i;

/**
 * Extracts best candidate registration plate string from noisy OCR text.
 * Never treats OCR output as verified without explicit user confirmation.
 */
export function extractRegistrationCandidate(rawText) {
  if (!rawText || typeof rawText !== "string") return "";
  const normalized = rawText
    .toUpperCase()
    .replace(/[^A-Z0-9\s-]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const m = PLATE_REGEX.exec(normalized);
  if (m && m[1]) {
    return m[1].replace(/\s+/g, " ").trim();
  }
  const lines = rawText
    .toUpperCase()
    .split(/\r?\n/)
    .map((l) => l.replace(/[^A-Z0-9]/g, ""))
    .filter((l) => l.length >= 6 && l.length <= 12 && /[A-Z]/.test(l) && /[0-9]/.test(l));
  return lines[0] || "";
}

export function hasNativeVehicleScanner() {
  return (
    typeof window !== "undefined" &&
    typeof window.WayoraNative?.launchVehiclePlateScanner === "function"
  );
}

/**
 * Launches Android CameraX + ML Kit OCR scanner when running inside the WAYORA APK.
 */
export function launchNativeVehicleScanner() {
  return new Promise((resolve, reject) => {
    if (!hasNativeVehicleScanner()) {
      reject(new Error("CameraX ML Kit plate scanner is available inside the WAYORA Android app."));
      return;
    }
    const prev = window.WAYORA_NATIVE_OCR_RESULT;
    window.WAYORA_NATIVE_OCR_RESULT = (payloadJson) => {
      window.WAYORA_NATIVE_OCR_RESULT = prev;
      try {
        const parsed = typeof payloadJson === "string" ? JSON.parse(payloadJson) : payloadJson;
        resolve(parsed);
      } catch {
        reject(new Error("Could not parse native OCR result."));
      }
    };
    try {
      window.WayoraNative.launchVehiclePlateScanner();
    } catch (err) {
      window.WAYORA_NATIVE_OCR_RESULT = prev;
      reject(err);
    }
  });
}

export async function saveConfirmedVehicleJourney({
  userId = "",
  journeyId,
  confirmedRegistration,
  rawOcrText = "",
  coords = null,
  captureStatus = "manual_entry",
  confirmationStatus = "user_confirmed",
  sharedWithGuardian = false,
  preservePhotoDataUrl = null,
}) {
  const cleanPlate = String(confirmedRegistration || "").toUpperCase().trim();
  if (cleanPlate.length < 4) {
    throw new Error("Please enter or confirm a valid vehicle registration number.");
  }
  const nowIso = new Date().toISOString();
  const record = {
    journey_id: journeyId,
    user_id: userId || null,
    confirmed_registration: cleanPlate,
    raw_ocr_text: String(rawOcrText || "").slice(0, 240),
    boarding_timestamp: nowIso,
    boarding_lat: Array.isArray(coords) ? coords[1] : null,
    boarding_lon: Array.isArray(coords) ? coords[0] : null,
    photo_ref: preservePhotoDataUrl ? "user-approved-local" : null,
    capture_status: captureStatus,
    confirmation_status: confirmationStatus,
    shared_with_guardian: Boolean(sharedWithGuardian),
  };

  if (supabase && userId) {
    try {
      await supabase
        .from("safetrack_journeys")
        .upsert(
          {
            id: journeyId,
            user_id: userId,
            vehicle_plate: cleanPlate,
            vehicle_confirmed: confirmationStatus === "user_confirmed",
            vehicle_boarding_at: nowIso,
            updated_at: nowIso,
          },
          { onConflict: "id" },
        );
    } catch {
      /* ignore journey metadata upsert warning */
    }

    const { error } = await supabase.from("vehicle_journey_verifications").insert(record);
    if (error) {
      // Fall back gracefully without dropping timeline event
      console.warn("vehicle_journey_verifications insert warning:", error.message);
    }
  }

  await recordIncidentEvent({
    userId,
    journeyId,
    eventType: "vehicle_boarding",
    latitude: record.boarding_lat,
    longitude: record.boarding_lon,
    summaryPublic: `Vehicle boarded: ${cleanPlate} (${confirmationStatus === "user_confirmed" ? "User confirmed" : "Pending"})`,
    sensitiveDetails: {
      confirmedRegistration: cleanPlate,
      captureStatus,
      sharedWithGuardian: Boolean(sharedWithGuardian),
      ocrDisclaimer: "User-confirmed entry; OCR does not verify official registration or driver identity.",
    },
  });

  return {
    ...record,
    photoPreviewUrl: preservePhotoDataUrl || null,
  };
}

/**
 * Extended vehicle route monitoring (System 3):
 * evaluates distance from route, duration of deviation, unexpected turns/reversals,
 * possible traffic diversion near known road closures/excavations, and destination progress.
 */
export function evaluateVehicleRouteMonitoring({
  currentCoords,
  previousCoords = null,
  destinationCoords = null,
  offRouteMetres = 0,
  deviationDurationSec = 0,
  thresholdMeters = 500,
  activeHazards = [],
  prevDestDistM = null,
}) {
  const destDistM =
    Array.isArray(currentCoords) && Array.isArray(destinationCoords)
      ? haversineMetres(currentCoords, destinationCoords)
      : null;

  const progressingTowardDest =
    Number.isFinite(destDistM) && Number.isFinite(prevDestDistM)
      ? destDistM <= prevDestDistM + 35
      : true;

  // Check if route deviation coincides with a documented road closure/excavation diversion
  const nearClosureOrDiversion = Array.isArray(activeHazards)
    ? activeHazards.some(
        (h) =>
          ["road_excavation", "temporary_barricade", "road_obstruction"].includes(h?.hazard_type) &&
          Array.isArray(currentCoords) &&
          Number.isFinite(h.longitude) &&
          haversineMetres(currentCoords, [h.longitude, h.latitude]) <= 450,
      )
    : false;

  const offRoute = Number.isFinite(offRouteMetres) && offRouteMetres >= thresholdMeters;
  const sustainedDeviation = offRoute && deviationDurationSec >= 35;

  let status = "on_route";
  let alertGuardian = false;
  let notice = "Following planned route";

  if (offRoute) {
    if (nearClosureOrDiversion && progressingTowardDest) {
      status = "diversion_suspected";
      notice = `Detour (+${Math.round(offRouteMetres)} m) near mapped road closure/excavation — still heading toward destination.`;
      alertGuardian = sustainedDeviation && deviationDurationSec >= 120;
    } else if (!progressingTowardDest && offRouteMetres >= thresholdMeters) {
      status = "meaningful_deviation";
      notice = `Significant deviation (+${Math.round(offRouteMetres)} m, ${Math.round(deviationDurationSec)}s) — moving away from destination.`;
      alertGuardian = sustainedDeviation;
    } else if (sustainedDeviation) {
      status = "deviation_alert";
      notice = `Off planned route by ${Math.round(offRouteMetres)} m for ${Math.round(deviationDurationSec)}s.`;
      alertGuardian = true;
    } else {
      status = "minor_drift";
      notice = `Drifted ${Math.round(offRouteMetres)} m — checking next turn/progress.`;
    }
  } else if (previousCoords && Array.isArray(currentCoords)) {
    const moved = haversineMetres(previousCoords, currentCoords);
    if (moved > 10 && !progressingTowardDest && destDistM > 350) {
      status = "unexpected_reversal";
      notice = "Heading appears reversed relative to destination.";
    }
  }

  return {
    status,
    alertGuardian,
    notice,
    nearClosureOrDiversion,
    progressingTowardDest,
    destDistM: Number.isFinite(destDistM) ? Math.round(destDistM) : null,
  };
}
