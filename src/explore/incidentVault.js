import { supabase } from "../supabase.js";

const WEB_QUEUE_KEY = "wayora_safetrack_offline_queue_v1";
const WEB_VAULT_KEY = "wayora_safetrack_vault_v1";
const WEB_AES_KEY_STORAGE = "wayora_vault_aes_jwk_v1";
const RETENTION_STORAGE_KEY = "wayora_vault_retention_days_v1";

export const EVENT_TYPE_LABELS = {
  journey_start: "Journey Started",
  journey_complete: "Journey Completed",
  gps_update: "Confirmed GPS Update",
  route_deviation: "Route Deviation",
  missed_checkin: "Missed Check-in / Signal Gap",
  network_loss: "Connection Unavailable",
  network_recovery: "Connection Restored & Synced",
  user_incident: "User Incident Marker",
  sensor_anomaly: "Sensor Anomaly",
  vehicle_boarding: "Vehicle Boarding Confirmed",
};

export function loadVaultRetentionDays(userId = "") {
  if (typeof localStorage === "undefined") return 30;
  try {
    const key = userId ? `${RETENTION_STORAGE_KEY}_${userId}` : RETENTION_STORAGE_KEY;
    const n = Number(localStorage.getItem(key) || "30");
    return Number.isFinite(n) && n >= 1 && n <= 365 ? Math.round(n) : 30;
  } catch {
    return 30;
  }
}

export function saveVaultRetentionDays(days, userId = "") {
  const clean = Math.max(1, Math.min(365, Math.round(Number(days) || 30)));
  if (typeof localStorage !== "undefined") {
    try {
      const key = userId ? `${RETENTION_STORAGE_KEY}_${userId}` : RETENTION_STORAGE_KEY;
      localStorage.setItem(key, String(clean));
    } catch {
      /* ignore */
    }
  }
  return clean;
}

export function isNativeOnline() {
  if (typeof window !== "undefined" && typeof window.WayoraNative?.isNetworkOnline === "function") {
    try {
      return Boolean(window.WayoraNative.isNetworkOnline());
    } catch {
      /* fallback */
    }
  }
  if (typeof navigator !== "undefined" && typeof navigator.onLine === "boolean") {
    return navigator.onLine;
  }
  return true;
}

async function getOrCreateWebAesKey() {
  if (typeof crypto === "undefined" || !crypto.subtle) return null;
  try {
    const existingRaw =
      typeof localStorage !== "undefined" ? localStorage.getItem(WEB_AES_KEY_STORAGE) : null;
    if (existingRaw) {
      return await crypto.subtle.importKey(
        "jwk",
        JSON.parse(existingRaw),
        { name: "AES-GCM", length: 256 },
        true,
        ["encrypt", "decrypt"],
      );
    }
    const key = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, true, [
      "encrypt",
      "decrypt",
    ]);
    const jwk = await crypto.subtle.exportKey("jwk", key);
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(WEB_AES_KEY_STORAGE, JSON.stringify(jwk));
    }
    return key;
  } catch {
    return null;
  }
}

export async function encryptVaultPayload(obj) {
  const json = JSON.stringify(obj ?? {});
  const key = await getOrCreateWebAesKey();
  if (!key || typeof crypto === "undefined") {
    return `plain:${btoa(unescape(encodeURIComponent(json)))}`;
  }
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encoded = new TextEncoder().encode(json);
  const cipher = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, encoded);
  const ivB64 = btoa(String.fromCharCode(...iv));
  const cB64 = btoa(String.fromCharCode(...new Uint8Array(cipher)));
  return `aesgcm:${ivB64}:${cB64}`;
}

export async function decryptVaultPayload(token) {
  if (!token || typeof token !== "string") return {};
  if (token.startsWith("plain:")) {
    try {
      return JSON.parse(decodeURIComponent(escape(atob(token.slice(6)))));
    } catch {
      return {};
    }
  }
  if (!token.startsWith("aesgcm:")) return {};
  try {
    const [, ivB64, cB64] = token.split(":");
    const key = await getOrCreateWebAesKey();
    if (!key) return {};
    const iv = Uint8Array.from(atob(ivB64), (c) => c.charCodeAt(0));
    const cipher = Uint8Array.from(atob(cB64), (c) => c.charCodeAt(0));
    const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, cipher);
    return JSON.parse(new TextDecoder().decode(plain));
  } catch {
    return {};
  }
}

function readWebArray(key) {
  if (typeof localStorage === "undefined") return [];
  try {
    const parsed = JSON.parse(localStorage.getItem(key) || "[]");
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeWebArray(key, arr) {
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.setItem(key, JSON.stringify(arr));
  } catch {
    /* ignore */
  }
}

export function getOfflineQueueCount() {
  if (typeof window !== "undefined" && typeof window.WayoraNative?.getQueuedSafeTrackCount === "function") {
    try {
      return Number(window.WayoraNative.getQueuedSafeTrackCount()) || 0;
    } catch {
      /* fallback */
    }
  }
  return readWebArray(WEB_QUEUE_KEY).length;
}

/**
 * Records an incident timeline event into both:
 * 1) Encrypted local vault (Android Keystore when native, WebCrypto AES-256-GCM on web)
 * 2) Offline-resilient deduplicated sync queue (flushed automatically when online)
 */
export async function recordIncidentEvent({
  userId = "",
  journeyId,
  eventType,
  latitude = null,
  longitude = null,
  accuracyM = null,
  summaryPublic = "",
  sensitiveDetails = {},
  retentionDays,
}) {
  if (!journeyId) return null;
  const nowMs = Date.now();
  const clientEventId = `${journeyId}-${eventType}-${nowMs}-${Math.random().toString(36).slice(2, 6)}`;
  const retDays = retentionDays ?? loadVaultRetentionDays(userId);
  const expiresAtMs = nowMs + retDays * 86_400_000;

  // 1. Save in local encrypted Incident Timeline Vault (never uploads raw sensor or covert media)
  const sensitivePayload = JSON.stringify({
    ...sensitiveDetails,
    latitude,
    longitude,
    accuracyM,
    recordedAtIso: new Date(nowMs).toISOString(),
  });

  if (typeof window !== "undefined" && typeof window.WayoraNative?.appendVaultEvent === "function") {
    try {
      window.WayoraNative.appendVaultEvent(
        JSON.stringify({
          clientEventId,
          journeyId,
          eventType,
          summaryPublic: summaryPublic || EVENT_TYPE_LABELS[eventType] || eventType,
          occurredAtMs: nowMs,
          sensitiveJson: sensitivePayload,
        }),
        retDays,
      );
    } catch {
      /* ignore native error */
    }
  } else {
    const encryptedBlob = await encryptVaultPayload(JSON.parse(sensitivePayload));
    const current = readWebArray(WEB_VAULT_KEY).filter((x) => (x.expiresAtMs || Infinity) > nowMs);
    current.push({
      clientEventId,
      journeyId,
      eventType,
      summaryPublic: summaryPublic || EVENT_TYPE_LABELS[eventType] || eventType,
      occurredAtMs: nowMs,
      expiresAtMs,
      encryptedBlob,
    });
    writeWebArray(WEB_VAULT_KEY, current.slice(-500));
  }

  // 2. Queue for deduplicated Supabase upload
  const encryptedForCloud = await encryptVaultPayload(JSON.parse(sensitivePayload));
  const queueEntry = {
    clientEventId,
    journeyId,
    eventType,
    latitude,
    longitude,
    accuracyM,
    summaryPublic: summaryPublic || EVENT_TYPE_LABELS[eventType] || eventType,
    encryptedPayload: encryptedForCloud,
    occurredAt: new Date(nowMs).toISOString(),
    retentionUntil: new Date(expiresAtMs).toISOString(),
  };

  if (typeof window !== "undefined" && typeof window.WayoraNative?.queueSafeTrackEvent === "function") {
    try {
      window.WayoraNative.queueSafeTrackEvent(JSON.stringify(queueEntry));
    } catch {
      /* ignore */
    }
  } else {
    const q = readWebArray(WEB_QUEUE_KEY);
    if (!q.some((x) => x.clientEventId === clientEventId)) {
      q.push(queueEntry);
      writeWebArray(WEB_QUEUE_KEY, q.slice(-1500));
    }
  }

  // Attempt immediate sync if online & signed in
  if (userId && isNativeOnline()) {
    void flushOfflineSafeTrackQueue(userId);
  }

  return queueEntry;
}

export async function flushOfflineSafeTrackQueue(userId) {
  if (!userId || !supabase || !isNativeOnline()) {
    return { synced: 0, remaining: getOfflineQueueCount() };
  }

  let items = [];
  const hasNative =
    typeof window !== "undefined" &&
    typeof window.WayoraNative?.getQueuedSafeTrackEvents === "function";

  if (hasNative) {
    try {
      items = JSON.parse(window.WayoraNative.getQueuedSafeTrackEvents() || "[]");
    } catch {
      items = [];
    }
  } else {
    items = readWebArray(WEB_QUEUE_KEY);
  }

  if (!items.length) return { synced: 0, remaining: 0 };

  const ackedIds = [];
  // Ensure journey rows exist before inserting timeline events
  const journeyIds = [...new Set(items.map((x) => x.journeyId).filter(Boolean))];
  for (const jId of journeyIds) {
    const latestFix = [...items].reverse().find((x) => x.journeyId === jId && Number.isFinite(x.latitude));
    await supabase
      .from("safetrack_journeys")
      .upsert(
        {
          id: jId,
          user_id: userId,
          status: "active",
          sync_status: "synced",
          ...(latestFix
            ? {
                last_confirmed_lat: latestFix.latitude,
                last_confirmed_lon: latestFix.longitude,
                last_confirmed_accuracy_m: latestFix.accuracyM,
                last_confirmed_at: latestFix.occurredAt,
              }
            : {}),
          updated_at: new Date().toISOString(),
        },
        { onConflict: "id" },
      )
      .catch(() => {});
  }

  const batchRows = items.slice(0, 100).map((it) => ({
    client_event_id: it.clientEventId,
    journey_id: it.journeyId,
    user_id: userId,
    event_type: it.eventType || "gps_update",
    latitude: Number.isFinite(it.latitude) ? it.latitude : null,
    longitude: Number.isFinite(it.longitude) ? it.longitude : null,
    accuracy_m: Number.isFinite(it.accuracyM) ? it.accuracyM : null,
    summary_public: String(it.summaryPublic || "").slice(0, 200),
    encrypted_payload: it.encryptedPayload || null,
    occurred_at: it.occurredAt || new Date().toISOString(),
    retention_until: it.retentionUntil || new Date(Date.now() + 30 * 86_400_000).toISOString(),
  }));

  const { error } = await supabase
    .from("incident_timeline_events")
    .upsert(batchRows, { onConflict: "user_id,client_event_id", ignoreDuplicates: true });

  if (!error) {
    for (const r of batchRows) ackedIds.push(r.client_event_id);
  }

  if (ackedIds.length) {
    if (hasNative && typeof window.WayoraNative?.ackSyncedSafeTrackEvents === "function") {
      window.WayoraNative.ackSyncedSafeTrackEvents(JSON.stringify(ackedIds));
    } else {
      const ackSet = new Set(ackedIds);
      writeWebArray(
        WEB_QUEUE_KEY,
        items.filter((x) => !ackSet.has(x.clientEventId)),
      );
    }
  }

  return { synced: ackedIds.length, remaining: getOfflineQueueCount() };
}

export async function listVaultTimelineEntries(journeyId = "") {
  const nowMs = Date.now();
  if (typeof window !== "undefined" && typeof window.WayoraNative?.listVaultEvents === "function") {
    try {
      const arr = JSON.parse(window.WayoraNative.listVaultEvents(false) || "[]");
      return arr
        .filter((e) => (!journeyId || e.journeyId === journeyId) && (e.expiresAtMs || Infinity) > nowMs)
        .sort((a, b) => (b.occurredAtMs || 0) - (a.occurredAtMs || 0));
    } catch {
      /* fallback */
    }
  }
  const kept = readWebArray(WEB_VAULT_KEY).filter((e) => (e.expiresAtMs || Infinity) > nowMs);
  writeWebArray(WEB_VAULT_KEY, kept);
  return kept
    .filter((e) => !journeyId || e.journeyId === journeyId)
    .sort((a, b) => (b.occurredAtMs || 0) - (a.occurredAtMs || 0));
}

export async function exportVaultEvidenceBundle(journeyId = "") {
  if (typeof window !== "undefined" && typeof window.WayoraNative?.listVaultEvents === "function") {
    try {
      const raw = JSON.parse(window.WayoraNative.listVaultEvents(true) || "[]");
      const filtered = raw
        .filter((e) => !journeyId || e.journeyId === journeyId)
        .map((e) => ({
          ...e,
          details: (() => {
            try {
              return JSON.parse(e.decryptedPayload || "{}");
            } catch {
              return {};
            }
          })(),
        }));
      return { exportedAt: new Date().toISOString(), encryption: "AndroidKeyStore-AES256-GCM", entries: filtered };
    } catch {
      /* fallback */
    }
  }
  const rows = await listVaultTimelineEntries(journeyId);
  const decrypted = await Promise.all(
    rows.map(async (r) => ({
      clientEventId: r.clientEventId,
      journeyId: r.journeyId,
      eventType: r.eventType,
      summaryPublic: r.summaryPublic,
      occurredAt: new Date(r.occurredAtMs).toISOString(),
      expiresAt: new Date(r.expiresAtMs).toISOString(),
      details: await decryptVaultPayload(r.encryptedBlob),
    })),
  );
  return { exportedAt: new Date().toISOString(), encryption: "WebCrypto-AES256-GCM", entries: decrypted };
}

export function clearLocalVaultEntries() {
  if (typeof window !== "undefined" && typeof window.WayoraNative?.clearVault === "function") {
    try {
      window.WayoraNative.clearVault();
    } catch {
      /* ignore */
    }
  }
  if (typeof localStorage !== "undefined") {
    localStorage.removeItem(WEB_VAULT_KEY);
    localStorage.removeItem(WEB_QUEUE_KEY);
  }
}

/**
 * Explicitly classifies Guardian connection state without ever presenting stale/predicted positions as live GPS.
 */
export function evaluateGuardianConnectionState(snapshot, nowMs = Date.now(), missedThresholdMin = 5) {
  const updatedAt = Number(snapshot?.updatedAt) || 0;
  const ageSec = updatedAt > 0 ? Math.max(0, Math.round((nowMs - updatedAt) / 1000)) : null;
  const thresholdSec = Math.max(60, (Number(missedThresholdMin) || 5) * 60);
  const queuePending = Number(snapshot?.pendingQueueCount) || 0;
  const explicitOffline = snapshot?.connectionState === "offline";

  let statusKind = "waiting";
  let statusLabel = "Waiting for initial GPS fix";
  let isOutdated = true;

  if (updatedAt > 0) {
    if (explicitOffline) {
      statusKind = "offline";
      statusLabel = "Connection unavailable — showing last confirmed location";
      isOutdated = true;
    } else if (ageSec <= 45) {
      statusKind = "live";
      statusLabel = "Live GPS active";
      isOutdated = false;
    } else if (ageSec <= thresholdSec) {
      statusKind = "confirmed";
      statusLabel = `Last confirmed location (${Math.floor(ageSec / 60)}m ${ageSec % 60}s ago)`;
      isOutdated = true;
    } else {
      statusKind = "missed";
      statusLabel = `Signal gap (${Math.round(ageSec / 60)} min) — last confirmed location may be outdated`;
      isOutdated = true;
    }
  }

  return {
    statusKind,
    statusLabel,
    isOutdated,
    ageSec,
    accuracyLabel: Number.isFinite(snapshot?.accuracyM) ? `±${Math.round(snapshot.accuracyM)} m` : "Accuracy unknown",
    syncLabel:
      queuePending > 0
        ? `Sync pending (${queuePending} queued)`
        : explicitOffline
          ? "Offline queue ready"
          : "Synced",
  };
}
