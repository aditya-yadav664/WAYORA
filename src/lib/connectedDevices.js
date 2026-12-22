import { supabase } from "../supabase.js";
import { getOrCreateSafetySessionId } from "../explore/liveTracking.js";

const DEVICE_ID_KEY = "wayora_device_id_v1";
const KNOWN_DEVICES_PREFIX = "wayora_known_devices_v1_";
const ONLINE_STALE_MS = 90_000;

export function normalizeOwnerEmail(email = "") {
  return String(email || "").trim().toLowerCase();
}

export function getOwnerChannelKey(email = "") {
  const clean = normalizeOwnerEmail(email);
  if (!clean) return "";
  // Deterministic compact hash safe for Supabase Realtime channel names
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < clean.length; i += 1) {
    const ch = clean.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= ch + i;
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  return `${(h1 >>> 0).toString(36)}-${(h2 >>> 0).toString(36)}`;
}

export function getLocalDeviceId() {
  if (typeof localStorage === "undefined") {
    return `dev-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  }
  try {
    let id = localStorage.getItem(DEVICE_ID_KEY);
    if (!id || id.length < 6) {
      const prefix =
        typeof window !== "undefined" && window.WayoraNative ? "and" : "web";
      id = `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
      localStorage.setItem(DEVICE_ID_KEY, id);
    }
    return id;
  } catch {
    return `dev-${Date.now().toString(36)}`;
  }
}

export function getLocalDeviceInfo() {
  if (typeof window === "undefined") {
    return { label: "Wayora Device", platform: "unknown", isNative: false };
  }
  const isNative = Boolean(window.WayoraNative);
  const ua = String(navigator?.userAgent || "");
  let os = "Device";
  if (/android/i.test(ua)) os = "Android";
  else if (/iphone|ipad|ipod/i.test(ua)) os = "iOS";
  else if (/windows/i.test(ua)) os = "Windows";
  else if (/mac os x|macintosh/i.test(ua)) os = "macOS";
  else if (/linux/i.test(ua)) os = "Linux";

  if (isNative) {
    return { label: `WAYORA Android App`, platform: os, isNative: true };
  }
  let browser = "Browser";
  if (/edg\//i.test(ua)) browser = "Edge";
  else if (/chrome|crios/i.test(ua)) browser = "Chrome";
  else if (/firefox|fxios/i.test(ua)) browser = "Firefox";
  else if (/safari/i.test(ua)) browser = "Safari";
  return { label: `${browser} on ${os}`, platform: os, isNative: false };
}

function knownDevicesKey(email) {
  const key = getOwnerChannelKey(email);
  return key ? `${KNOWN_DEVICES_PREFIX}${key}` : "";
}

export function loadKnownDevices(email) {
  const k = knownDevicesKey(email);
  if (!k || typeof localStorage === "undefined") return [];
  try {
    const raw = JSON.parse(localStorage.getItem(k) || "[]");
    return Array.isArray(raw) ? raw : [];
  } catch {
    return [];
  }
}

function saveKnownDevices(email, devices) {
  const k = knownDevicesKey(email);
  if (!k || typeof localStorage === "undefined") return;
  try {
    const trimmed = (Array.isArray(devices) ? devices : []).slice(0, 12);
    localStorage.setItem(k, JSON.stringify(trimmed));
  } catch {
    /* ignore */
  }
}

function mergePresenceAndCache(email, liveEntries = []) {
  const now = Date.now();
  const byId = new Map();
  for (const d of loadKnownDevices(email)) {
    if (!d?.deviceId) continue;
    byId.set(d.deviceId, { ...d, online: false });
  }
  for (const d of liveEntries) {
    if (!d?.deviceId) continue;
    const prev = byId.get(d.deviceId) || {};
    byId.set(d.deviceId, {
      ...prev,
      ...d,
      online: true,
      lastSeenAt: d.lastSeenAt || now,
    });
  }
  const merged = Array.from(byId.values()).map((d) => ({
    ...d,
    online: Boolean(d.online && now - Number(d.lastSeenAt || 0) < ONLINE_STALE_MS * 4),
  }));
  merged.sort((a, b) => {
    if (a.online !== b.online) return a.online ? -1 : 1;
    return Number(b.lastSeenAt || 0) - Number(a.lastSeenAt || 0);
  });
  saveKnownDevices(email, merged);
  return merged;
}

function extractPresenceEntries(channel) {
  const out = [];
  if (!channel?.presenceState) return out;
  const state = channel.presenceState() || {};
  for (const [key, list] of Object.entries(state)) {
    if (!Array.isArray(list) || !list.length) continue;
    const newest = list.reduce((best, item) =>
      Number(item?.lastSeenAt || 0) >= Number(best?.lastSeenAt || 0) ? item : best,
    );
    out.push({
      ...newest,
      deviceId: newest.deviceId || key,
      online: true,
    });
  }
  return out;
}

function notifyDevicesUpdated(email, devices) {
  if (typeof window === "undefined") return;
  try {
    window.dispatchEvent(
      new CustomEvent("wayora-connected-devices-updated", {
        detail: { ownerEmail: normalizeOwnerEmail(email), devices },
      }),
    );
  } catch {
    /* ignore */
  }
}

/**
 * Registers the current signed-in device under the user's Google account
 * using Supabase Realtime Presence + Broadcast (no SQL migration required)
 * and listens for remote `start_gps` / `stop_gps` commands from the same account.
 */
export function startAccountDevicePresence({
  user,
  getState,
  onDevicesChange,
  onCommand,
} = {}) {
  const email = normalizeOwnerEmail(user?.email);
  const ownerKey = getOwnerChannelKey(email);
  if (!user?.id || !email || !ownerKey) {
    return { updateState: () => {}, stop: () => {} };
  }

  const deviceId = getLocalDeviceId();
  const deviceInfo = getLocalDeviceInfo();
  const defaultSid = getOrCreateSafetySessionId(user.id);
  let currentExtra = {};
  let presenceChannel = null;
  let ctrlChannel = null;
  let bc = null;
  let heartbeatTimer = null;
  let stopped = false;

  const buildPayload = () => {
    const dyn = typeof getState === "function" ? getState() || {} : {};
    return {
      deviceId,
      label: deviceInfo.label,
      platform: deviceInfo.platform,
      isNative: deviceInfo.isNative,
      email,
      userId: user.id,
      travelerName:
        dyn.travelerName ||
        user.user_metadata?.full_name ||
        email.split("@")[0] ||
        "Wayora Commuter",
      activeSid: dyn.activeSid || currentExtra.activeSid || defaultSid,
      gpsActive: Boolean(currentExtra.gpsActive ?? dyn.gpsActive),
      remoteGpsActive: Boolean(currentExtra.remoteGpsActive ?? dyn.remoteGpsActive),
      batteryPct: Number.isFinite(Number(currentExtra.batteryPct ?? dyn.batteryPct))
        ? Math.round(Number(currentExtra.batteryPct ?? dyn.batteryPct))
        : null,
      isCharging: Boolean(currentExtra.isCharging ?? dyn.isCharging),
      lastCoords: Array.isArray(currentExtra.lastCoords ?? dyn.lastCoords)
        ? currentExtra.lastCoords ?? dyn.lastCoords
        : null,
      lastSeenAt: Date.now(),
    };
  };

  const handleIncomingCommand = (payload) => {
    if (!payload || stopped) return;
    if (normalizeOwnerEmail(payload.byEmail) !== email) return;
    // Reject stale/replayed commands older than 60s
    const ts = Number(payload.ts || 0);
    if (ts > 0 && Math.abs(Date.now() - ts) > 60_000) return;
    if (payload.fromDeviceId === deviceId && payload.targetDeviceId !== deviceId) return;
    if (
      payload.targetDeviceId &&
      payload.targetDeviceId !== "all" &&
      payload.targetDeviceId !== deviceId
    ) {
      return;
    }
    if (payload.action === "start_gps" || payload.action === "stop_gps") {
      onCommand?.(payload);
    }
  };

  const emitDevices = () => {
    const live = extractPresenceEntries(presenceChannel);
    const local = { ...buildPayload(), online: true };
    const hasLocal = live.some((d) => d.deviceId === deviceId);
    const merged = mergePresenceAndCache(email, hasLocal ? live : [local, ...live]);
    onDevicesChange?.(merged);
    notifyDevicesUpdated(email, merged);
  };

  if (typeof BroadcastChannel !== "undefined") {
    try {
      bc = new BroadcastChannel(`wayora-acct-ctrl-${ownerKey}`);
      bc.onmessage = (ev) => {
        if (ev?.data?.type === "gps_cmd") handleIncomingCommand(ev.data.payload);
        if (ev?.data?.type === "ping") emitDevices();
      };
    } catch {
      bc = null;
    }
  }

  if (supabase) {
    try {
      presenceChannel = supabase.channel(`wayora-acct-devices-${ownerKey}`, {
        config: { presence: { key: deviceId } },
      });
      presenceChannel
        .on("presence", { event: "sync" }, emitDevices)
        .on("presence", { event: "join" }, emitDevices)
        .on("presence", { event: "leave" }, emitDevices)
        .subscribe((status) => {
          if (status === "SUBSCRIBED" && !stopped) {
            presenceChannel.track(buildPayload()).catch(() => {});
            emitDevices();
          }
        });

      ctrlChannel = supabase.channel(`wayora-acct-ctrl-${ownerKey}`, {
        config: { broadcast: { self: false } },
      });
      ctrlChannel
        .on("broadcast", { event: "gps_cmd" }, ({ payload }) =>
          handleIncomingCommand(payload),
        )
        .subscribe();
    } catch {
      /* fallback to local cache */
    }
  }

  emitDevices();

  // Periodic low-power presence heartbeat (every 45s while visible)
  heartbeatTimer = setInterval(() => {
    if (stopped) return;
    if (typeof document !== "undefined" && document.hidden && !currentExtra.gpsActive) {
      return;
    }
    if (presenceChannel) {
      presenceChannel.track(buildPayload()).catch(() => {});
    }
    emitDevices();
  }, 45_000);

  return {
    deviceId,
    updateState(partial = {}) {
      currentExtra = { ...currentExtra, ...partial };
      if (presenceChannel) {
        presenceChannel.track(buildPayload()).catch(() => {});
      }
      emitDevices();
    },
    stop() {
      stopped = true;
      if (heartbeatTimer) clearInterval(heartbeatTimer);
      try {
        bc?.close();
      } catch {
        /* ignore */
      }
      if (presenceChannel && supabase) {
        supabase.removeChannel(presenceChannel).catch(() => {});
      }
      if (ctrlChannel && supabase) {
        supabase.removeChannel(ctrlChannel).catch(() => {});
      }
    },
  };
}

/**
 * Observes devices signed in with the same Google account (read-only view for
 * SettingsModal and LiveTrackView) without overwriting this device's presence track.
 */
export function subscribeConnectedDevices({ ownerEmail, onDevicesChange } = {}) {
  const email = normalizeOwnerEmail(ownerEmail);
  const ownerKey = getOwnerChannelKey(email);
  if (!email || !ownerKey || typeof onDevicesChange !== "function") {
    return () => {};
  }

  const cached = loadKnownDevices(email);
  if (cached.length) onDevicesChange(cached);

  const onWindowEvent = (ev) => {
    if (ev?.detail?.ownerEmail === email && Array.isArray(ev.detail.devices)) {
      onDevicesChange(ev.detail.devices);
    }
  };
  if (typeof window !== "undefined") {
    window.addEventListener("wayora-connected-devices-updated", onWindowEvent);
  }

  let channel = null;
  if (supabase) {
    try {
      channel = supabase.channel(`wayora-acct-devices-${ownerKey}`, {
        config: { presence: { key: `observer-${getLocalDeviceId()}-${Math.random().toString(36).slice(2, 5)}` } },
      });
      const pushSync = () => {
        const entries = extractPresenceEntries(channel).filter(
          (d) => !String(d.deviceId || "").startsWith("observer-"),
        );
        const merged = mergePresenceAndCache(email, entries);
        onDevicesChange(merged);
      };
      channel
        .on("presence", { event: "sync" }, pushSync)
        .on("presence", { event: "join" }, pushSync)
        .on("presence", { event: "leave" }, pushSync)
        .subscribe((status) => {
          if (status === "SUBSCRIBED") pushSync();
        });
    } catch {
      channel = null;
    }
  }

  return () => {
    if (typeof window !== "undefined") {
      window.removeEventListener("wayora-connected-devices-updated", onWindowEvent);
    }
    if (channel && supabase) {
      supabase.removeChannel(channel).catch(() => {});
    }
  };
}

/**
 * Sends a remote GPS activation (`start_gps`) or stop (`stop_gps`) command
 * to a specific connected device (or `"all"`) under the same Google account.
 */
export async function sendRemoteGpsCommand({
  ownerEmail,
  targetDeviceId = "all",
  action = "start_gps",
  sessionId = "",
} = {}) {
  const email = normalizeOwnerEmail(ownerEmail);
  const ownerKey = getOwnerChannelKey(email);
  if (!email || !ownerKey) return { ok: false, error: "Sign in with Google first." };

  const payload = {
    action: action === "stop_gps" ? "stop_gps" : "start_gps",
    targetDeviceId: String(targetDeviceId || "all"),
    fromDeviceId: getLocalDeviceId(),
    byEmail: email,
    sessionId: sessionId || undefined,
    ts: Date.now(),
  };

  if (typeof BroadcastChannel !== "undefined") {
    try {
      const bc = new BroadcastChannel(`wayora-acct-ctrl-${ownerKey}`);
      bc.postMessage({ type: "gps_cmd", payload });
      bc.close();
    } catch {
      /* ignore */
    }
  }

  if (supabase) {
    try {
      const ch = supabase.channel(`wayora-acct-ctrl-${ownerKey}`, {
        config: { broadcast: { self: false } },
      });
      await new Promise((resolve) => {
        const tid = setTimeout(resolve, 2000);
        ch.subscribe((status) => {
          if (status === "SUBSCRIBED" || status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
            clearTimeout(tid);
            resolve();
          }
        });
      });
      await ch.send({ type: "broadcast", event: "gps_cmd", payload });
      setTimeout(() => {
        supabase.removeChannel(ch).catch(() => {});
      }, 700);
      return { ok: true, payload };
    } catch (err) {
      return { ok: false, error: err?.message || "Could not send remote GPS command." };
    }
  }
  return { ok: true, payload };
}
