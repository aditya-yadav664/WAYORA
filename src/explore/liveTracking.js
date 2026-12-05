import { supabase } from "../supabase.js";

const TRACK_STORAGE_PREFIX = "wayora_live_track_";
const SESSION_ID_KEY = "wayora_safety_session_id";

export function getOrCreateSafetySessionId(userId = "") {
  const cleanUid = String(userId || "").replace(/[^a-zA-Z0-9]/g, "").slice(0, 8);
  const storageKey = cleanUid ? `${SESSION_ID_KEY}_${cleanUid}` : SESSION_ID_KEY;
  if (typeof localStorage === "undefined") {
    return `ws-${cleanUid || "guest"}-${Date.now().toString(36)}`;
  }
  try {
    let sid = localStorage.getItem(storageKey);
    if (!sid || sid.length < 6) {
      sid = `ws-${cleanUid ? `${cleanUid}-` : ""}${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
      localStorage.setItem(storageKey, sid);
    }
    return sid;
  } catch {
    return `ws-${cleanUid || "guest"}-${Date.now().toString(36)}`;
  }
}

export function buildLiveTrackUrl({
  sessionId,
  travelerName = "Wayora Commuter",
  destinationLabel = "",
  coords = null,
  offRouteMetres = 0,
  thresholdMeters = 500,
  originOverride = "",
} = {}) {
  // Android's bundled WebView needs a public URL in email links so Android
  // App Links can open the same /track route in an installed WAYORA app.
  const isNativeApp =
    typeof window !== "undefined" && Boolean(window.WayoraNative);
  const origin =
    originOverride ||
    (isNativeApp
      ? "https://wayora.ai.studio"
      : typeof window !== "undefined"
        ? window.location.origin
        : "https://wayora.ai.studio");
  const sid = sessionId || getOrCreateSafetySessionId();
  const params = new URLSearchParams({
    sid,
    name: String(travelerName || "Wayora Commuter").slice(0, 60),
    threshold: String(Math.round(Number(thresholdMeters) || 500)),
  });
  if (destinationLabel) params.set("dest", String(destinationLabel).slice(0, 80));
  if (Number.isFinite(offRouteMetres) && offRouteMetres > 0) {
    params.set("drift", String(Math.round(offRouteMetres)));
  }
  if (
    Array.isArray(coords) &&
    coords.length >= 2 &&
    Number.isFinite(coords[0]) &&
    Number.isFinite(coords[1])
  ) {
    params.set("lat", coords[1].toFixed(6));
    params.set("lng", coords[0].toFixed(6));
  }
  return `${origin}/track?${params.toString()}`;
}

export function loadStoredTrackSnapshot(sid) {
  if (!sid || typeof localStorage === "undefined") return null;
  try {
    const raw = JSON.parse(localStorage.getItem(`${TRACK_STORAGE_PREFIX}${sid}`) || "null");
    return raw && typeof raw === "object" ? raw : null;
  } catch {
    return null;
  }
}

/**
 * Publishes continuous live GPS position + breadcrumb trail across local tabs
 * (BroadcastChannel + localStorage) and remote guardians via Supabase Realtime Broadcast.
 */
export function createLiveTrackBroadcaster(sid) {
  let channel = null;
  let subscribed = false;
  let bc = null;
  let trail = loadStoredTrackSnapshot(sid)?.trail || [];
  let latestPayload = null;

  if (typeof BroadcastChannel !== "undefined") {
    try {
      bc = new BroadcastChannel(`wayora-track-${sid}`);
    } catch {
      bc = null;
    }
  }

  if (supabase && sid) {
    try {
      channel = supabase.channel(`wayora-track-${sid}`, {
        config: { broadcast: { self: false } },
      });
      channel
        .on("broadcast", { event: "ping" }, () => {
          if (latestPayload && subscribed) {
            channel.send({ type: "broadcast", event: "loc", payload: latestPayload });
          }
        })
        .subscribe((status) => {
          subscribed = status === "SUBSCRIBED";
          if (subscribed && latestPayload) {
            channel.send({ type: "broadcast", event: "loc", payload: latestPayload });
          }
        });
    } catch {
      channel = null;
    }
  }

  function push(state) {
    if (!state?.coords || state.coords.length < 2) return;
    const pt = [Number(state.coords[0].toFixed(6)), Number(state.coords[1].toFixed(6))];
    const prev = trail[trail.length - 1];
    if (!prev || Math.hypot(prev[0] - pt[0], prev[1] - pt[1]) > 0.00004) {
      trail = [...trail, pt].slice(-160);
    }
    const payload = {
      sid,
      travelerName: state.travelerName || "Wayora Commuter",
      destinationLabel: state.destinationLabel || "Planned destination",
      coords: pt,
      trail,
      routeCoords: Array.isArray(state.routeCoords)
        ? state.routeCoords.slice(0, 120)
        : undefined,
      offRouteMetres: Math.round(Number(state.offRouteMetres) || 0),
      thresholdMeters: Math.round(Number(state.thresholdMeters) || 500),
      speedMs: Number.isFinite(state.speedMs) ? Number(state.speedMs.toFixed(1)) : null,
      accuracyM: Number.isFinite(state.accuracyM) ? Math.round(state.accuracyM) : null,
      updatedAt: Date.now(),
    };
    latestPayload = payload;
    if (typeof localStorage !== "undefined") {
      try {
        localStorage.setItem(`${TRACK_STORAGE_PREFIX}${sid}`, JSON.stringify(payload));
      } catch {
        /* ignore */
      }
    }
    try {
      bc?.postMessage({ type: "loc", payload });
    } catch {
      /* ignore */
    }
    if (channel && subscribed) {
      channel.send({ type: "broadcast", event: "loc", payload }).catch(() => {});
    }
  }

  function stop() {
    try {
      bc?.close();
    } catch {
      /* ignore */
    }
    if (channel && supabase) {
      supabase.removeChannel(channel).catch(() => {});
    }
  }

  return { push, stop };
}

/**
 * Subscribes a Guardian / viewer to a live moving session stream (`sid`).
 */
export function subscribeLiveTrack(sid, onUpdate) {
  let channel = null;
  let bc = null;

  const stored = loadStoredTrackSnapshot(sid);
  if (stored) onUpdate(stored);

  const handleStorage = (ev) => {
    if (ev.key === `${TRACK_STORAGE_PREFIX}${sid}` && ev.newValue) {
      try {
        onUpdate(JSON.parse(ev.newValue));
      } catch {
        /* ignore */
      }
    }
  };
  if (typeof window !== "undefined") {
    window.addEventListener("storage", handleStorage);
  }

  if (typeof BroadcastChannel !== "undefined") {
    try {
      bc = new BroadcastChannel(`wayora-track-${sid}`);
      bc.onmessage = (ev) => {
        if (ev?.data?.type === "loc" && ev.data.payload) {
          onUpdate(ev.data.payload);
        }
      };
    } catch {
      bc = null;
    }
  }

  if (supabase && sid) {
    try {
      channel = supabase.channel(`wayora-track-${sid}`);
      channel
        .on("broadcast", { event: "loc" }, ({ payload }) => {
          if (payload?.coords) onUpdate(payload);
        })
        .subscribe((status) => {
          if (status === "SUBSCRIBED") {
            channel.send({ type: "broadcast", event: "ping", payload: { ts: Date.now() } });
          }
        });
    } catch {
      channel = null;
    }
  }

  return () => {
    if (typeof window !== "undefined") {
      window.removeEventListener("storage", handleStorage);
    }
    try {
      bc?.close();
    } catch {
      /* ignore */
    }
    if (channel && supabase) {
      supabase.removeChannel(channel).catch(() => {});
    }
  };
}
