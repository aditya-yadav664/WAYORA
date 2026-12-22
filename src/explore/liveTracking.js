import { supabase } from "../supabase.js";
import { getLinkedWayoraDriveFolder } from "./googleDriveSos.js";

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
  driveFolderLink = "",
  ownerEmail = "",
  batteryPct = null,
  isCharging = false,
  originOverride = "",
} = {}) {
  // Android's bundled WebView needs a public URL in email links so Android
  // App Links can open the same /track route in an installed WAYORA app.
  const isNativeApp =
    typeof window !== "undefined" && Boolean(window.WayoraNative);
  const configuredPublicOrigin =
    (typeof import.meta !== "undefined" && import.meta.env?.VITE_PUBLIC_APP_URL) || "";
  const origin =
    originOverride ||
    (isNativeApp
      ? configuredPublicOrigin || "https://wayora.ai.studio"
      : typeof window !== "undefined"
        ? window.location.origin
        : configuredPublicOrigin || "https://wayora.ai.studio");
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
  const resolvedDriveLink = driveFolderLink || getLinkedWayoraDriveFolder()?.webViewLink || "";
  if (resolvedDriveLink) {
    params.set("drive", resolvedDriveLink);
  }
  const cleanOwner = String(ownerEmail || "").trim().toLowerCase();
  if (cleanOwner) {
    params.set("owner", cleanOwner);
  }
  if (batteryPct !== null && Number.isFinite(Number(batteryPct))) {
    params.set("bat", String(Math.max(0, Math.min(100, Math.round(Number(batteryPct))))));
    if (isCharging) params.set("chg", "1");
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
      batteryPct: Number.isFinite(Number(state.batteryPct)) ? Math.round(Number(state.batteryPct)) : null,
      isCharging: Boolean(state.isCharging),
      ownerEmail: state.ownerEmail ? String(state.ownerEmail).trim().toLowerCase() : undefined,
      connectionState: state.connectionState || (typeof navigator !== "undefined" && navigator.onLine === false ? "offline" : "online"),
      pendingQueueCount: Number(state.pendingQueueCount) || 0,
      vehicleInfo: state.vehicleInfo || null,
      recentTimeline: Array.isArray(state.recentTimeline) ? state.recentTimeline.slice(0, 10) : undefined,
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
      // Also pull latest confirmed database state in case traveller lost connection after last sync
      supabase
        .from("safetrack_journeys")
        .select("*")
        .eq("id", sid)
        .maybeSingle()
        .then(({ data }) => {
          if (data && Number.isFinite(data.last_confirmed_lat) && Number.isFinite(data.last_confirmed_lon)) {
            onUpdate({
              sid,
              destinationLabel: data.destination_label || undefined,
              coords: [data.last_confirmed_lon, data.last_confirmed_lat],
              accuracyM: data.last_confirmed_accuracy_m,
              connectionState: data.sync_status === "offline" ? "offline" : "online",
              vehicleInfo: data.vehicle_plate
                ? { plate: data.vehicle_plate, confirmed: data.vehicle_confirmed, boardedAt: data.vehicle_boarding_at }
                : null,
              updatedAt: data.last_confirmed_at ? Date.parse(data.last_confirmed_at) : undefined,
            });
          }
        })
        .catch(() => {});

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

const RTC_ICE_CONFIG = {
  iceServers: [
    { urls: "stun:stun.l.google.com:19302" },
    { urls: "stun:stun1.l.google.com:19302" },
    ...(typeof import.meta !== "undefined" && import.meta.env?.VITE_TURN_URL
      ? [
          {
            urls: import.meta.env.VITE_TURN_URL,
            username: import.meta.env.VITE_TURN_USERNAME || "",
            credential: import.meta.env.VITE_TURN_CREDENTIAL || "",
          },
          ...(String(import.meta.env.VITE_TURN_URL).includes("expressturn.com:3478")
            ? [
                {
                  urls: "turn:free.expressturn.com:3478?transport=tcp",
                  username: import.meta.env.VITE_TURN_USERNAME || "",
                  credential: import.meta.env.VITE_TURN_CREDENTIAL || "",
                },
                {
                  urls: "turns:free.expressturn.com:5349?transport=tcp",
                  username: import.meta.env.VITE_TURN_USERNAME || "",
                  credential: import.meta.env.VITE_TURN_CREDENTIAL || "",
                },
              ]
            : []),
        ]
      : []),
  ],
};

let cachedTurnServers = null;
let cachedTurnAt = 0;

async function resolveDistressIceConfig() {
  if (
    typeof import.meta !== "undefined" &&
    import.meta.env?.VITE_TURN_URL &&
    RTC_ICE_CONFIG.iceServers.some((s) => String(s?.urls || "").startsWith("turn"))
  ) {
    return RTC_ICE_CONFIG;
  }
  if (cachedTurnServers && Date.now() - cachedTurnAt < 10 * 60 * 1000) {
    return { iceServers: [...cachedTurnServers, ...RTC_ICE_CONFIG.iceServers] };
  }
  if (supabase) {
    try {
      const { data, error } = await supabase.functions.invoke("turn-credentials");
      if (!error && Array.isArray(data?.iceServers) && data.iceServers.length > 0) {
        cachedTurnServers = data.iceServers;
        cachedTurnAt = Date.now();
        return { iceServers: [...cachedTurnServers, ...RTC_ICE_CONFIG.iceServers] };
      }
    } catch {
      /* turn-credentials edge function optional; fall back to STUN/env TURN */
    }
  }
  return RTC_ICE_CONFIG;
}

/**
 * Publishes an explicit, user-visible distress MediaStream (camera + microphone)
 * over WebRTC using ExpressTURN / STUN with reliable dual signaling
 * (Supabase Realtime Broadcast + same-origin BroadcastChannel), and an automatic
 * lightweight cellular relay fallback only if WebRTC fails to connect after 4s.
 */
export function startDistressWebRtcHost(sid, mediaStream, onViewerCount, onTransportMode) {
  if (!sid || !mediaStream) {
    return () => {};
  }
  const peers = new Map();
  const knownViewers = new Set();
  const startedAt = Date.now();
  let channel = null;
  let bc = null;
  let relayTimer = null;
  let audioRecorder = null;
  let captureVideoEl = null;
  let captureCanvas = null;

  const hasConnectedPeer = () => {
    for (const pc of peers.values()) {
      if (pc.connectionState === "connected") return true;
    }
    return false;
  };

  const updateCount = () => {
    const count = Math.max(peers.size, knownViewers.size);
    onViewerCount?.(count);
    onTransportMode?.(hasConnectedPeer() ? "webrtc" : count > 0 ? "relay" : "standby");
  };

  const sendSignal = (event, payload) => {
    try {
      bc?.postMessage({ type: event, payload });
    } catch {
      /* ignore */
    }
    if (channel) {
      channel.send({ type: "broadcast", event, payload }).catch(() => {});
    }
  };

  const createOfferFor = async (viewerId) => {
    if (!viewerId) return;
    knownViewers.add(viewerId);
    const existing = peers.get(viewerId);
    if (
      existing &&
      existing.signalingState !== "closed" &&
      !["failed", "closed", "disconnected"].includes(existing.connectionState)
    ) {
      updateCount();
      return;
    }
    if (typeof RTCPeerConnection === "undefined") {
      updateCount();
      return;
    }
    if (existing) {
      try {
        existing.close();
      } catch {
        /* ignore */
      }
      peers.delete(viewerId);
    }
    const iceConfig = await resolveDistressIceConfig();
    const pc = new RTCPeerConnection(iceConfig);
    peers.set(viewerId, pc);
    updateCount();

    mediaStream.getTracks().forEach((track) => pc.addTrack(track, mediaStream));

    pc.onicecandidate = (ev) => {
      if (ev.candidate) {
        sendSignal("rtc_ice", {
          to: viewerId,
          from: "host",
          candidate: ev.candidate,
        });
      }
    };
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === "connected") {
        updateCount();
      } else if (["failed", "closed", "disconnected"].includes(pc.connectionState)) {
        peers.delete(viewerId);
        updateCount();
      }
    };

    try {
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      sendSignal("rtc_offer", { to: viewerId, sdp: offer });
    } catch {
      peers.delete(viewerId);
      updateCount();
    }
  };

  const handleAnswer = async (payload) => {
    const pc = payload?.from ? peers.get(payload.from) : null;
    if (pc && payload?.sdp) {
      try {
        await pc.setRemoteDescription(new RTCSessionDescription(payload.sdp));
      } catch {
        /* ignore */
      }
    }
  };

  const handleIce = async (payload) => {
    if (payload?.to !== "host" || !payload?.from || !payload?.candidate) return;
    const pc = peers.get(payload.from);
    if (pc) {
      try {
        await pc.addIceCandidate(new RTCIceCandidate(payload.candidate));
      } catch {
        /* ignore */
      }
    }
  };

  if (typeof BroadcastChannel !== "undefined") {
    try {
      bc = new BroadcastChannel(`wayora-distress-rtc-${sid}`);
      bc.onmessage = (ev) => {
        const type = ev?.data?.type;
        const p = ev?.data?.payload;
        if (type === "viewer_join" && p?.viewerId) void createOfferFor(p.viewerId);
        else if (type === "rtc_answer") void handleAnswer(p);
        else if (type === "rtc_ice") void handleIce(p);
      };
    } catch {
      bc = null;
    }
  }

  if (supabase) {
    channel = supabase.channel(`wayora-distress-rtc-${sid}`, {
      config: { broadcast: { self: false } },
    });

    channel
      .on("broadcast", { event: "viewer_join" }, ({ payload }) => {
        if (payload?.viewerId) {
          void createOfferFor(payload.viewerId);
          setTimeout(captureAndSendPreviewFrame, 250);
        }
      })
      .on("broadcast", { event: "rtc_answer" }, ({ payload }) => {
        void handleAnswer(payload);
      })
      .on("broadcast", { event: "rtc_ice" }, ({ payload }) => {
        void handleIce(payload);
      })
      .subscribe((status) => {
        if (status === "SUBSCRIBED") {
          sendSignal("host_ready", { ts: Date.now() });
        }
      });
  }

  const hasRtcAudioTrack = mediaStream.getAudioTracks().length > 0;
  const canSendRelayFallback = () =>
    knownViewers.size > 0 && !hasConnectedPeer();

  const captureAndSendPreviewFrame = () => {
    if (!canSendRelayFallback() || !captureVideoEl || !captureCanvas || captureVideoEl.readyState < 2) {
      return;
    }
    try {
      const ctx = captureCanvas.getContext("2d");
      ctx.drawImage(captureVideoEl, 0, 0, captureCanvas.width, captureCanvas.height);
      const frame = captureCanvas.toDataURL("image/jpeg", 0.45);
      sendSignal("distress_frame", { frame, ts: Date.now() });
    } catch {
      /* ignore */
    }
  };

  // Adaptive lightweight fallback frame + audio chunk relay ONLY when WebRTC/TURN is unable to connect
  try {
    if (typeof document !== "undefined" && mediaStream.getVideoTracks().length > 0) {
      captureVideoEl = document.createElement("video");
      captureVideoEl.muted = true;
      captureVideoEl.playsInline = true;
      captureVideoEl.srcObject = mediaStream;
      captureVideoEl.play().catch(() => {});
      captureCanvas = document.createElement("canvas");
      captureCanvas.width = 320;
      captureCanvas.height = 240;
    }
    if (typeof MediaRecorder !== "undefined" && mediaStream.getAudioTracks().length > 0) {
      const audioOnly = new MediaStream(mediaStream.getAudioTracks());
      audioRecorder = new MediaRecorder(audioOnly, { audioBitsPerSecond: 16000 });
      audioRecorder.ondataavailable = (ev) => {
        if (!ev.data || ev.data.size < 200 || !canSendRelayFallback()) return;
        const reader = new FileReader();
        reader.onloadend = () => {
          const dataUrl = typeof reader.result === "string" ? reader.result : "";
          if (dataUrl && canSendRelayFallback()) {
            sendSignal("distress_audio", { dataUrl, ts: Date.now() });
          }
        };
        reader.readAsDataURL(ev.data);
      };
      audioRecorder.start(2200);
    }
  } catch {
    /* fallback best effort */
  }

  relayTimer = setInterval(() => {
    if (!hasConnectedPeer()) {
      sendSignal("host_ready", { ts: Date.now() });
    }
    captureAndSendPreviewFrame();
  }, 1500);

  const cleanup = () => {
    clearInterval(relayTimer);
    try {
      if (audioRecorder && audioRecorder.state !== "inactive") audioRecorder.stop();
    } catch {
      /* ignore */
    }
    if (captureVideoEl) {
      captureVideoEl.srcObject = null;
    }
    peers.forEach((pc) => {
      try {
        pc.close();
      } catch {
        /* ignore */
      }
    });
    peers.clear();
    knownViewers.clear();
    onViewerCount?.(0);
    onTransportMode?.("ended");
    sendSignal("host_stopped", { ts: Date.now() });
    try {
      bc?.close();
    } catch {
      /* ignore */
    }
    if (channel && supabase) {
      supabase.removeChannel(channel).catch(() => {});
    }
  };
  cleanup.sendAudio = (dataUrl) => {
    if (!dataUrl || knownViewers.size === 0) return;
    if (hasConnectedPeer() && hasRtcAudioTrack) return;
    sendSignal("distress_audio", { dataUrl, ts: Date.now() });
  };
  return cleanup;
}

/**
 * Guardian-side viewer connecting to the traveler's live WebRTC video/mic stream
 * over ExpressTURN / STUN (zero Supabase media bandwidth) + automatic fallback.
 */
export function subscribeDistressWebRtcViewer(
  sid,
  onRemoteStream,
  onStatusChange,
  onRelayFrame = null,
  onRelayAudio = null,
) {
  if (!sid) {
    return () => {};
  }
  const viewerId = `guard-${Math.random().toString(36).slice(2, 9)}`;
  let pc = null;
  let channel = null;
  let bc = null;
  let connectedOrEnded = false;

  const resetPeer = () => {
    if (pc) {
      try {
        pc.close();
      } catch {
        /* ignore */
      }
      pc = null;
    }
  };

  const sendSignalToHost = (event, payload) => {
    try {
      bc?.postMessage({ type: event, payload });
    } catch {
      /* ignore */
    }
    if (channel) {
      channel.send({ type: "broadcast", event, payload }).catch(() => {});
    }
  };

  const handleOffer = async (payload) => {
    if (payload?.to !== viewerId || !payload?.sdp || typeof RTCPeerConnection === "undefined") return;
    connectedOrEnded = false;
    resetPeer();
    onStatusChange?.("connecting");
    const iceConfig = await resolveDistressIceConfig();
    pc = new RTCPeerConnection(iceConfig);
    const remoteStream = new MediaStream();
    pc.ontrack = (ev) => {
      if (ev.track) remoteStream.addTrack(ev.track);
      onRemoteStream?.(remoteStream);
      onStatusChange?.("streaming");
    };
    pc.onicecandidate = (ev) => {
      if (ev.candidate) {
        sendSignalToHost("rtc_ice", { to: "host", from: viewerId, candidate: ev.candidate });
      }
    };
    pc.onconnectionstatechange = () => {
      if (pc?.connectionState === "connected") {
        connectedOrEnded = true;
        onStatusChange?.("streaming");
      } else if (pc && ["failed", "disconnected", "closed"].includes(pc.connectionState)) {
        resetPeer();
      }
    };
    try {
      await pc.setRemoteDescription(new RTCSessionDescription(payload.sdp));
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      sendSignalToHost("rtc_answer", { from: viewerId, sdp: answer });
    } catch {
      resetPeer();
    }
  };

  const handleIce = async (payload) => {
    if (payload?.to !== viewerId || !payload?.candidate || !pc) return;
    try {
      await pc.addIceCandidate(new RTCIceCandidate(payload.candidate));
    } catch {
      /* ignore */
    }
  };

  const handleStopped = () => {
    connectedOrEnded = true;
    resetPeer();
    onRemoteStream?.(null);
    onRelayFrame?.(null);
    onStatusChange?.("ended");
  };

  if (typeof BroadcastChannel !== "undefined") {
    try {
      bc = new BroadcastChannel(`wayora-distress-rtc-${sid}`);
      bc.onmessage = (ev) => {
        const type = ev?.data?.type;
        const p = ev?.data?.payload;
        if (type === "host_ready" && !pc) {
          onStatusChange?.("connecting");
          sendSignalToHost("viewer_join", { viewerId });
        } else if (type === "distress_frame" && p?.frame) {
          onRelayFrame?.(p.frame, p.ts);
          if (!connectedOrEnded) onStatusChange?.("relay");
        } else if (type === "distress_audio" && p?.dataUrl) {
          onRelayAudio?.(p.dataUrl, p.ts);
          if (!connectedOrEnded) onStatusChange?.("relay");
        } else if (type === "host_stopped") handleStopped();
        else if (type === "rtc_offer") void handleOffer(p);
        else if (type === "rtc_ice") void handleIce(p);
      };
      sendSignalToHost("viewer_join", { viewerId });
    } catch {
      bc = null;
    }
  }

  if (supabase) {
    channel = supabase.channel(`wayora-distress-rtc-${sid}`, {
      config: { broadcast: { self: false } },
    });

    channel
      .on("broadcast", { event: "host_ready" }, () => {
        if (!pc) {
          onStatusChange?.("connecting");
          sendSignalToHost("viewer_join", { viewerId });
        }
      })
      .on("broadcast", { event: "distress_frame" }, ({ payload }) => {
        if (payload?.frame) {
          onRelayFrame?.(payload.frame, payload.ts);
          if (!connectedOrEnded) onStatusChange?.("relay");
        }
      })
      .on("broadcast", { event: "distress_audio" }, ({ payload }) => {
        if (payload?.dataUrl) {
          onRelayAudio?.(payload.dataUrl, payload.ts);
          if (!connectedOrEnded) onStatusChange?.("relay");
        }
      })
      .on("broadcast", { event: "host_stopped" }, handleStopped)
      .on("broadcast", { event: "rtc_offer" }, ({ payload }) => {
        void handleOffer(payload);
      })
      .on("broadcast", { event: "rtc_ice" }, ({ payload }) => {
        void handleIce(payload);
      })
      .subscribe((status) => {
        if (status === "SUBSCRIBED") {
          sendSignalToHost("viewer_join", { viewerId });
        }
      });
  }

  const retryTimer = setInterval(() => {
    if (!pc && !connectedOrEnded) {
      sendSignalToHost("viewer_join", { viewerId });
    }
  }, 2500);

  return () => {
    clearInterval(retryTimer);
    resetPeer();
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

/**
 * Allows a Guardian signed in with the SAME Gmail account as the sharing user
 * to remotely toggle Video / Mic off to preserve battery — NEVER live location.
 */
export async function sendGuardianStreamCommand(sessionId, { shareVideo, shareAudio, byEmail } = {}) {
  const sid = String(sessionId || "").trim();
  const email = String(byEmail || "").trim().toLowerCase();
  if (!sid || !email) return false;
  const payload = {
    sid,
    byEmail: email,
    ...(typeof shareVideo === "boolean" ? { shareVideo } : {}),
    ...(typeof shareAudio === "boolean" ? { shareAudio } : {}),
    shareGps: true, // live location can never be disabled remotely
    ts: Date.now(),
  };

  if (typeof BroadcastChannel !== "undefined") {
    try {
      const bc = new BroadcastChannel(`wayora-guardian-ctrl-${sid}`);
      bc.postMessage(payload);
      bc.close();
    } catch {
      /* ignore */
    }
  }

  if (supabase) {
    try {
      const ch = supabase.channel(`wayora-guardian-ctrl-${sid}`, {
        config: { broadcast: { self: false } },
      });
      await new Promise((resolve) => {
        const tid = setTimeout(resolve, 1800);
        ch.subscribe((status) => {
          if (status === "SUBSCRIBED" || status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
            clearTimeout(tid);
            resolve();
          }
        });
      });
      await ch.send({ type: "broadcast", event: "media_ctrl", payload });
      setTimeout(() => {
        supabase.removeChannel(ch).catch(() => {});
      }, 600);
      return true;
    } catch {
      return false;
    }
  }
  return true;
}

export function subscribeGuardianStreamCommands(sessionId, onCommand) {
  const sid = String(sessionId || "").trim();
  if (!sid || typeof onCommand !== "function") return () => {};
  let bc = null;
  let channel = null;
  const handle = (payload) => {
    if (!payload || payload.sid !== sid) return;
    onCommand({
      byEmail: String(payload.byEmail || "").trim().toLowerCase(),
      ...(typeof payload.shareVideo === "boolean" ? { shareVideo: payload.shareVideo } : {}),
      ...(typeof payload.shareAudio === "boolean" ? { shareAudio: payload.shareAudio } : {}),
      ts: payload.ts || Date.now(),
    });
  };

  if (typeof BroadcastChannel !== "undefined") {
    try {
      bc = new BroadcastChannel(`wayora-guardian-ctrl-${sid}`);
      bc.onmessage = (ev) => handle(ev.data);
    } catch {
      /* ignore */
    }
  }
  if (supabase) {
    channel = supabase
      .channel(`wayora-guardian-ctrl-${sid}`, {
        config: { broadcast: { self: false } },
      })
      .on("broadcast", { event: "media_ctrl" }, ({ payload }) => handle(payload))
      .subscribe();
  }
  return () => {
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
