import React, { useEffect, useMemo, useRef, useState } from "react";
import * as maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import workerURL from "maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url";
maplibregl.setWorkerUrl(workerURL);
import {
  ArrowUpRight,
  Battery,
  BatteryCharging,
  Camera,
  CameraOff,
  LocateFixed,
  Mic,
  MicOff,
  Radio,
  ShieldCheck,
  Volume2,
  VolumeX,
} from "lucide-react";
import { DateTime } from "luxon";
import { useViewport } from "./useViewport";
import { MobileBottomSheet } from "./MobileBottomSheet";
import { mapStyle } from "./explore/style";
import { useWayoraTheme } from "./theme";
import {
  getOrCreateSafetySessionId,
  sendGuardianStreamCommand,
  subscribeDistressWebRtcViewer,
  subscribeLiveTrack,
} from "./explore/liveTracking";
import {
  SosDriveRecorder,
  getCachedGoogleProviderToken,
  getLinkedWayoraDriveFolder,
  isGoogleDriveMarkedGranted,
  requestGoogleDrivePermission,
} from "./explore/googleDriveSos";
import { supabase } from "./supabase";
import {
  EVENT_TYPE_LABELS,
  evaluateGuardianConnectionState,
} from "./explore/incidentVault";
import { ConnectedDevicesSection } from "./components/ConnectedDevicesSection";
import "./live-track.css";

export function LiveTrackView() {
  const params = useMemo(() => {
    if (typeof window === "undefined") return new URLSearchParams();
    return new URLSearchParams(window.location.search);
  }, []);

  const sid = params.get("sid") || getOrCreateSafetySessionId();
  const initialLat = Number(params.get("lat"));
  const initialLng = Number(params.get("lng"));
  const hasQueryCoords =
    Number.isFinite(initialLat) &&
    Number.isFinite(initialLng) &&
    Math.abs(initialLat) <= 90 &&
    Math.abs(initialLng) <= 180 &&
    (initialLat !== 0 || initialLng !== 0);

  const [snapshot, setSnapshot] = useState(() => ({
    sid,
    travelerName: params.get("name") || "Wayora Commuter",
    destinationLabel: params.get("dest") || "Planned Bengaluru Route",
    coords: hasQueryCoords ? [initialLng, initialLat] : null,
    trail: hasQueryCoords ? [[initialLng, initialLat]] : [],
    offRouteMetres: Number(params.get("drift")) || 0,
    thresholdMeters: Number(params.get("threshold")) || 500,
    speedMs: null,
    accuracyM: null,
    batteryPct: params.get("bat") != null && Number.isFinite(Number(params.get("bat")))
      ? Number(params.get("bat"))
      : null,
    isCharging: params.get("chg") === "1",
    ownerEmail: String(params.get("owner") || "").trim().toLowerCase(),
    driveFolderLink: params.get("drive") || "",
    updatedAt: hasQueryCoords ? Date.now() : null,
  }));
  const [followCam, setFollowCam] = useState(true);
  const [theme] = useWayoraTheme();
  const loadedThemeRef = useRef(theme);
  const [nowTick, setNowTick] = useState(Date.now());
  const { isMobile } = useViewport();
  const [sheetSnap, setSheetSnap] = useState("peek");
  const mapEl = useRef(null);
  const mapRef = useRef(null);
  const markerRef = useRef(null);
  const [mapReady, setMapReady] = useState(false);
  const [distressStream, setDistressStream] = useState(null);
  const [relayFrame, setRelayFrame] = useState(null);
  const [distressStatus, setDistressStatus] = useState("idle"); // idle | connecting | streaming | relay | ended
  const [distressMuted, setDistressMuted] = useState(false);
  const [audioAutoplayBlocked, setAudioAutoplayBlocked] = useState(false);
  const distressVideoRef = useRef(null);
  const distressMutedRef = useRef(false);
  distressMutedRef.current = distressMuted;
  const relayFrameRef = useRef(null);
  relayFrameRef.current = relayFrame;
  const distressStreamRef = useRef(null);
  distressStreamRef.current = distressStream;
  const snapshotRef = useRef(snapshot);
  snapshotRef.current = snapshot;
  const driveRecorderRef = useRef(null);
  const [driveRecording, setDriveRecording] = useState(false);
  const [driveBusy, setDriveBusy] = useState(false);
  const [driveResult, setDriveResult] = useState(null);
  const [driveError, setDriveError] = useState("");
  const [viewerEmail, setViewerEmail] = useState("");
  const [remoteVideoOn, setRemoteVideoOn] = useState(true);
  const [remoteAudioOn, setRemoteAudioOn] = useState(true);
  const [ctrlBusy, setCtrlBusy] = useState(false);

  useEffect(() => {
    if (!supabase?.auth?.getUser) return undefined;
    let alive = true;
    supabase.auth
      .getUser()
      .then(({ data }) => {
        if (alive) setViewerEmail(String(data?.user?.email || "").trim().toLowerCase());
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  const ownerEmail = String(snapshot.ownerEmail || params.get("owner") || "").trim().toLowerCase();
  const isSameGmailOwner = Boolean(viewerEmail && ownerEmail && viewerEmail === ownerEmail);

  async function toggleRemoteMedia(kind) {
    if (!isSameGmailOwner || ctrlBusy) return;
    setCtrlBusy(true);
    try {
      const nextVideo = kind === "video" ? !remoteVideoOn : remoteVideoOn;
      const nextAudio = kind === "audio" ? !remoteAudioOn : remoteAudioOn;
      const ok = await sendGuardianStreamCommand(sid, {
        shareVideo: nextVideo,
        shareAudio: nextAudio,
        byEmail: viewerEmail,
      });
      if (ok) {
        setRemoteVideoOn(nextVideo);
        setRemoteAudioOn(nextAudio);
      }
    } finally {
      setCtrlBusy(false);
    }
  }

  async function toggleGuardianDriveRecording() {
    setDriveError("");
    if (driveRecording && driveRecorderRef.current) {
      setDriveBusy(true);
      try {
        const token = getCachedGoogleProviderToken();
        const res = await driveRecorderRef.current.stopAndUpload({
          accessToken: token,
          sessionId: sid,
          role: "guardian",
        });
        setDriveRecording(false);
        if (res?.ok) {
          setDriveResult(res);
        } else if (res?.needsAuth) {
          setDriveError("Google Drive session expired. Click Record to Drive to reconnect.");
        }
      } catch (err) {
        setDriveRecording(false);
        setDriveError(err?.message || "Google Drive upload failed.");
      } finally {
        setDriveBusy(false);
      }
      return;
    }

    if (!isGoogleDriveMarkedGranted()) {
      try {
        await requestGoogleDrivePermission(
          supabase,
          `${window.location.pathname}${window.location.search}`,
        );
      } catch (err) {
        setDriveError(err?.message || "Could not start Google Drive authorization.");
      }
      return;
    }

    try {
      const rec = new SosDriveRecorder();
      rec.start({
        getVideoElement: () => distressVideoRef.current,
        getRelayFrameUrl: () => relayFrameRef.current,
        getMediaStream: () => distressStreamRef.current,
        getLocationSnapshot: () => {
          const snap = snapshotRef.current;
          return snap?.coords
            ? { coords: snap.coords, accuracy: snap.accuracy, source: "guardian_live" }
            : null;
        },
        sessionId: sid,
        role: "guardian",
      });
      driveRecorderRef.current = rec;
      setDriveResult(null);
      setDriveRecording(true);
    } catch (err) {
      setDriveError(err?.message || "Could not start Guardian Google Drive recording.");
    }
  }

  useEffect(() => {
    const unsubRtc = subscribeDistressWebRtcViewer(
      sid,
      (stream) => setDistressStream(stream),
      (st) => setDistressStatus(st),
      (frame) => setRelayFrame(frame),
      (audioDataUrl) => {
        if (distressMutedRef.current || !audioDataUrl) return;
        try {
          const a = new Audio(audioDataUrl);
          a.play()
            .then(() => setAudioAutoplayBlocked(false))
            .catch(() => setAudioAutoplayBlocked(true));
        } catch {
          setAudioAutoplayBlocked(true);
        }
      },
    );
    return unsubRtc;
  }, [sid]);

  useEffect(() => {
    if (distressStream || relayFrame || distressStatus === "streaming" || distressStatus === "relay") {
      setSheetSnap((s) => (s === "peek" ? "half" : s));
    }
  }, [distressStream, relayFrame, distressStatus]);

  useEffect(() => {
    if (distressVideoRef.current) {
      distressVideoRef.current.srcObject = distressStream || null;
      if (distressStream) distressVideoRef.current.play().catch(() => {});
    }
  }, [distressStream]);

  useEffect(() => {
    const t = setInterval(() => {
      if (typeof document !== "undefined" && document.hidden) return;
      setNowTick(Date.now());
    }, 1000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    const unsub = subscribeLiveTrack(sid, (next) => {
      if (!next?.coords) return;
      setSnapshot((curr) => ({
        ...curr,
        ...next,
        trail: next.trail?.length ? next.trail : [...(curr.trail || []), next.coords],
      }));
    });
    return unsub;
  }, [sid]);

  function ensureTrackLayers(m) {
    if (!m) return;
    if (!m.getSource("planned-route")) {
      m.addSource("planned-route", {
        type: "geojson",
        data: { type: "FeatureCollection", features: [] },
      });
    }
    if (!m.getLayer("planned-route-line")) {
      m.addLayer({
        id: "planned-route-line",
        type: "line",
        source: "planned-route",
        paint: {
          "line-color": "#22c55e",
          "line-width": 4,
          "line-opacity": 0.65,
          "line-dasharray": [2, 2],
        },
      });
    }
    if (!m.getSource("live-trail")) {
      m.addSource("live-trail", {
        type: "geojson",
        data: { type: "FeatureCollection", features: [] },
      });
    }
    if (!m.getLayer("live-trail-glow")) {
      m.addLayer({
        id: "live-trail-glow",
        type: "line",
        source: "live-trail",
        paint: {
          "line-color": "#fb7185",
          "line-width": 9,
          "line-opacity": 0.28,
        },
      });
    }
    if (!m.getLayer("live-trail-line")) {
      m.addLayer({
        id: "live-trail-line",
        type: "line",
        source: "live-trail",
        paint: {
          "line-color": "#fb7185",
          "line-width": 4,
        },
      });
    }
    const snap = snapshotRef.current;
    if (snap?.trail?.length >= 2) {
      m.getSource("live-trail")?.setData({
        type: "Feature",
        geometry: { type: "LineString", coordinates: snap.trail },
      });
    }
    if (snap?.routeCoords?.length >= 2) {
      m.getSource("planned-route")?.setData({
        type: "Feature",
        geometry: { type: "LineString", coordinates: snap.routeCoords },
      });
    }
  }

  useEffect(() => {
    if (!mapEl.current) return;
    const ac = new AbortController();
    let m;
    let resizeObs;
    const initTheme = theme;
    (async () => {
      try {
        const style = await mapStyle(ac.signal, initTheme);
        if (ac.signal.aborted) return;
        loadedThemeRef.current = initTheme;
        m = new maplibregl.Map({
          container: mapEl.current,
          style,
          center: snapshot.coords || [77.5946, 12.9716],
          zoom: snapshot.coords ? 15 : 12,
          attributionControl: false,
        });
        mapRef.current = m;
        m.addControl(new maplibregl.NavigationControl(), "top-right");
        resizeObs = new ResizeObserver(() => m.resize());
        resizeObs.observe(mapEl.current);
        m.on("load", () => {
          ensureTrackLayers(m);

          const el = document.createElement("div");
          el.className = "lt-pulse-pin";
          el.innerHTML = '<span class="lt-pin-ring"></span><span class="lt-pin-core"></span>';
          const marker = new maplibregl.Marker({ element: el });
          if (snapshotRef.current.coords) {
            marker.setLngLat(snapshotRef.current.coords).addTo(m);
          }
          markerRef.current = marker;
          setMapReady(true);
        });
      } catch {
        /* ignore */
      }
    })();
    return () => {
      ac.abort();
      resizeObs?.disconnect();
      setMapReady(false);
      markerRef.current?.remove();
      m?.remove();
    };
  }, []);

  useEffect(() => {
    if (!mapReady || !mapRef.current) return undefined;
    if (loadedThemeRef.current === theme) return undefined;
    const ac = new AbortController();
    const m = mapRef.current;
    (async () => {
      try {
        const nextStyle = await mapStyle(ac.signal, theme);
        if (ac.signal.aborted || !mapRef.current) return;
        loadedThemeRef.current = theme;
        m.once("style.load", () => {
          if (!ac.signal.aborted) ensureTrackLayers(m);
        });
        m.setStyle(nextStyle);
      } catch {
        /* ignore */
      }
    })();
    return () => ac.abort();
  }, [mapReady, theme]);

  useEffect(() => {
    if (!mapReady || !mapRef.current || !snapshot.coords) return;
    if (markerRef.current) {
      markerRef.current.setLngLat(snapshot.coords);
      if (!markerRef.current._map) markerRef.current.addTo(mapRef.current);
    }
    if (followCam) {
      mapRef.current.easeTo({
        center: snapshot.coords,
        zoom: Math.max(15, mapRef.current.getZoom()),
        duration: 750,
      });
    }
    if (snapshot.trail?.length >= 2) {
      mapRef.current.getSource("live-trail")?.setData({
        type: "Feature",
        geometry: { type: "LineString", coordinates: snapshot.trail },
      });
    }
    if (snapshot.routeCoords?.length >= 2) {
      mapRef.current.getSource("planned-route")?.setData({
        type: "Feature",
        geometry: { type: "LineString", coordinates: snapshot.routeCoords },
      });
    }
  }, [mapReady, snapshot, followCam]);

  const hasCoords = Array.isArray(snapshot.coords) && snapshot.coords.length >= 2;
  const connEval = evaluateGuardianConnectionState(snapshot, nowTick, 5);
  const secsAgo = connEval.ageSec;
  const isWaitingForGps = connEval.statusKind !== "live";
  const ageText =
    secsAgo === null
      ? "Waiting…"
      : secsAgo < 3
        ? "Live now"
        : secsAgo >= 60
          ? `${Math.floor(secsAgo / 60)}m ${secsAgo % 60}s ago`
          : `${secsAgo}s ago`;
  const isDeviated = hasCoords && snapshot.offRouteMetres >= snapshot.thresholdMeters;
  const gMapsUrl = hasCoords
    ? `https://maps.google.com/?q=${snapshot.coords[1].toFixed(6)},${snapshot.coords[0].toFixed(6)}`
    : null;

  const statusPillJsx = (
    <span
      className={`lt-status-pill ${
        connEval.statusKind === "offline" || connEval.statusKind === "missed"
          ? "alert"
          : isWaitingForGps
            ? "waiting"
            : isDeviated
              ? "alert"
              : "ok"
      }`}
    >
      <Radio size={13} />
      {connEval.statusKind === "offline"
        ? "CONNECTION UNAVAILABLE"
        : connEval.statusKind === "missed"
          ? "LAST CONFIRMED (SIGNAL GAP)"
          : connEval.statusKind === "confirmed"
            ? "LAST CONFIRMED POSITION"
            : isWaitingForGps
              ? "WAITING FOR LIVE GPS"
              : isDeviated
                ? "ROUTE DEVIATION LIVE"
                : "LIVE GPS ACTIVE"}
    </span>
  );

  const telemetryGridJsx = (
    <div className="lt-telemetry-grid">
      <div>
        <small>OFF-ROUTE DRIFT</small>
        <strong className={isDeviated ? "lt-danger" : "lt-ok"}>
          {hasCoords ? `${snapshot.offRouteMetres} m` : "—"}
        </strong>
        <span>Limit {snapshot.thresholdMeters} m</span>
      </div>
      <div>
        <small>{connEval.isOutdated ? "LAST CONFIRMED UPDATE" : "LIVE GPS UPDATE"}</small>
        <strong>{ageText}</strong>
        <span>
          {snapshot.updatedAt
            ? DateTime.fromMillis(snapshot.updatedAt)
                .setZone("Asia/Kolkata")
                .toFormat("h:mm:ss a")
            : "Start Explore navigation"}
          {" · "}{connEval.accuracyLabel}
        </span>
      </div>
      <div>
        <small>SYNC &amp; BATTERY</small>
        <strong>
          {connEval.syncLabel}
          {Number.isFinite(Number(snapshot.batteryPct))
            ? ` · ${Math.round(Number(snapshot.batteryPct))}%${snapshot.isCharging ? " ⚡" : ""}`
            : ""}
        </strong>
        <span>
          {hasCoords
            ? `${snapshot.coords[1].toFixed(4)}, ${snapshot.coords[0].toFixed(4)}`
            : "No GPS fix yet"}
        </span>
      </div>
    </div>
  );

  const distressPanelJsx =
    distressStatus === "streaming" || distressStatus === "relay" || distressStatus === "connecting" || distressStream || relayFrame ? (
      <div
        style={{
          margin: "8px 0 10px",
          padding: 10,
          borderRadius: 12,
          background: "rgba(38, 12, 16, 0.85)",
          border: "1px solid rgba(239, 68, 68, 0.55)",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, marginBottom: 6 }}>
          <strong style={{ fontSize: 12, color: "#fecaca", display: "flex", alignItems: "center", gap: 6 }}>
            <Camera size={13} color="#ef4444" />
            {distressStatus === "streaming"
              ? "LIVE DISTRESS VIDEO & MIC FEED"
              : distressStatus === "relay" || relayFrame
                ? "LIVE CELLULAR RELAY (CAM & MIC)"
                : "Connecting live distress feed…"}
          </strong>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            <button
              type="button"
              className="lt-btn"
              style={{
                padding: "4px 9px",
                fontSize: 11,
                borderColor: driveRecording ? "#ef4444" : undefined,
                color: driveRecording ? "#fecaca" : undefined,
              }}
              disabled={driveBusy}
              onClick={toggleGuardianDriveRecording}
              title="Record live video, mic & GPS stream to your Google Drive"
            >
              {driveBusy
                ? "Uploading…"
                : driveRecording
                  ? "Stop & Save to Drive"
                  : "Record to Drive"}
            </button>
            <button
              type="button"
              className="lt-btn"
              style={{ padding: "4px 9px", fontSize: 11 }}
              onClick={() => {
                const nextMuted = !distressMuted;
                setDistressMuted(nextMuted);
                if (!nextMuted) {
                  setAudioAutoplayBlocked(false);
                  if (distressVideoRef.current) {
                    distressVideoRef.current.muted = false;
                    distressVideoRef.current.play().catch(() => {});
                  }
                }
              }}
            >
              {distressMuted ? <VolumeX size={12} /> : <Volume2 size={12} />}
              {distressMuted ? "Unmute Audio" : audioAutoplayBlocked ? "Tap to Hear Audio" : "Mute Audio"}
            </button>
          </div>
        </div>
        {distressStream ? (
          <video
            ref={distressVideoRef}
            autoPlay
            playsInline
            muted={distressMuted}
            style={{ width: "100%", maxHeight: 200, borderRadius: 8, background: "#050a0c", objectFit: "cover" }}
          />
        ) : relayFrame ? (
          <img
            src={relayFrame}
            alt="Traveler live distress camera feed"
            style={{ width: "100%", maxHeight: 200, borderRadius: 8, background: "#050a0c", objectFit: "cover", display: "block" }}
          />
        ) : null}
        {driveError && (
          <p style={{ margin: "6px 0 0", fontSize: 11, color: "#fca5a5" }}>{driveError}</p>
        )}
        {driveResult?.ok && (
          <p style={{ margin: "6px 0 0", fontSize: 11, color: "#c5f36a" }}>
            Saved to Google Drive ({driveResult.durationSec}s · {driveResult.pointsCount} GPS pts){" "}
            {driveResult.videoLink && (
              <a
                href={driveResult.videoLink}
                target="_blank"
                rel="noopener noreferrer"
                style={{ color: "#e9ff9c", textDecoration: "underline", marginLeft: 4 }}
              >
                Open in Drive
              </a>
            )}
          </p>
        )}
      </div>
    ) : null;

  const linkedDriveFolderUrl =
    driveResult?.folderLink ||
    snapshot.driveFolderLink ||
    params.get("drive") ||
    getLinkedWayoraDriveFolder()?.webViewLink ||
    "";

  const actionsJsx = (
    <div className="lt-actions">
      <button
        type="button"
        className={`lt-btn ${followCam ? "active" : ""}`}
        onClick={() => setFollowCam((v) => !v)}
      >
        <LocateFixed size={14} /> {followCam ? "Following Pin" : "Center on Pin"}
      </button>

      {gMapsUrl && (
        <a
          className="lt-btn"
          href={gMapsUrl}
          target="_blank"
          rel="noopener noreferrer"
        >
          Google Maps <ArrowUpRight size={13} />
        </a>
      )}

      {linkedDriveFolderUrl && (
        <a
          className="lt-btn"
          href={linkedDriveFolderUrl}
          target="_blank"
          rel="noopener noreferrer"
          title="Open the shared WAYORA SOS Recordings Google Drive folder"
        >
          WAYORA Drive Folder <ArrowUpRight size={13} />
        </a>
      )}

      <button
        type="button"
        className={`lt-btn ${driveRecording ? "active" : ""}`}
        disabled={driveBusy}
        onClick={toggleGuardianDriveRecording}
        title="Record live GPS, mic & video stream to your Google Drive"
      >
        <Radio size={14} />{" "}
        {driveBusy ? "Uploading…" : driveRecording ? "Stop & Save Drive" : "Record to Drive"}
      </button>

      <a className="lt-btn primary" href="/safety">
        <ShieldCheck size={14} /> Safety Controls
      </a>
    </div>
  );

  return (
    <main className="lt-shell">
      <div ref={mapEl} className="lt-map" />

      {!isMobile ? (
        <section className="lt-hud">
          <div className="lt-hud-head">
            {statusPillJsx}
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              {Number.isFinite(Number(snapshot.batteryPct)) && (
                <span
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 4,
                    padding: "3px 8px",
                    borderRadius: 999,
                    fontSize: 11.5,
                    fontWeight: 700,
                    background:
                      Number(snapshot.batteryPct) <= 20
                        ? "rgba(239, 68, 68, 0.2)"
                        : "rgba(34, 197, 94, 0.16)",
                    color:
                      Number(snapshot.batteryPct) <= 20 ? "#fca5a5" : "#86efac",
                    border:
                      Number(snapshot.batteryPct) <= 20
                        ? "1px solid rgba(239, 68, 68, 0.45)"
                        : "1px solid rgba(34, 197, 94, 0.35)",
                  }}
                >
                  {snapshot.isCharging ? <BatteryCharging size={12} /> : <Battery size={12} />}
                  {Math.round(Number(snapshot.batteryPct))}%
                </span>
              )}
              <small className="lt-sid">Session {sid}</small>
            </div>
          </div>
          {isSameGmailOwner && (
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 8,
                flexWrap: "wrap",
                margin: "6px 0 8px",
                padding: "7px 10px",
                borderRadius: 10,
                background: "rgba(197, 243, 106, 0.08)",
                border: "1px solid rgba(197, 243, 106, 0.26)",
                fontSize: 11.5,
              }}
            >
              <span style={{ opacity: 0.9 }}>
                Same-account battery saver · <b>Location stays ON</b>
              </span>
              <div style={{ display: "flex", gap: 6 }}>
                <button
                  type="button"
                  className="lt-btn"
                  disabled={ctrlBusy}
                  onClick={() => toggleRemoteMedia("video")}
                  title="Remotely turn traveler video off/on to preserve battery"
                >
                  {remoteVideoOn ? <Camera size={12} /> : <CameraOff size={12} />}
                  {remoteVideoOn ? " Video On" : " Video Off"}
                </button>
                <button
                  type="button"
                  className="lt-btn"
                  disabled={ctrlBusy}
                  onClick={() => toggleRemoteMedia("audio")}
                  title="Remotely turn traveler mic off/on to preserve battery"
                >
                  {remoteAudioOn ? <Mic size={12} /> : <MicOff size={12} />}
                  {remoteAudioOn ? " Mic On" : " Mic Off"}
                </button>
              </div>
            </div>
          )}

          <h1>{snapshot.travelerName} — {connEval.isOutdated ? "Last Confirmed Feed" : "Live Location Feed"}</h1>
          <p className="lt-dest">
            Heading toward <strong>{snapshot.destinationLabel}</strong>
            {hasCoords && isWaitingForGps && (
              <span className="lt-reconnect-note">
                {" "}
                · {connEval.statusLabel} (never extrapolated as live GPS).
              </span>
            )}
          </p>
          {snapshot.vehicleInfo?.plate && (
            <p className="lt-dest" style={{ color: "#c5f36a", marginTop: 4 }}>
              Vehicle noted ({snapshot.vehicleInfo.confirmed ? "User confirmed" : "Pending confirmation"}):{" "}
              <strong>{snapshot.vehicleInfo.plate}</strong>
            </p>
          )}
          {Array.isArray(snapshot.recentTimeline) && snapshot.recentTimeline.length > 0 && (
            <div style={{ margin: "6px 0 10px", fontSize: 11.5, color: "#cbd5e1" }}>
              <strong>Journey Events:</strong>{" "}
              {snapshot.recentTimeline.slice(0, 3).map((ev, i) => (
                <span key={i} style={{ marginRight: 10 }}>
                  • {EVENT_TYPE_LABELS[ev.eventType] || ev.eventType}
                </span>
              ))}
            </div>
          )}

          {distressPanelJsx}
          {telemetryGridJsx}
          {viewerEmail && (!ownerEmail || viewerEmail === ownerEmail) && (
            <ConnectedDevicesSection
              ownerEmail={viewerEmail}
              compact={true}
              darkSurface={true}
              onSelectSession={(dev) => {
                if (!dev?.activeSid) return;
                const next = new URLSearchParams(window.location.search);
                next.set("sid", dev.activeSid);
                next.set("owner", viewerEmail);
                if (dev.travelerName) next.set("name", dev.travelerName);
                if (Number.isFinite(Number(dev.batteryPct))) {
                  next.set("bat", String(Math.round(Number(dev.batteryPct))));
                }
                if (dev.isCharging) next.set("chg", "1");
                else next.delete("chg");
                window.location.assign(`/track?${next.toString()}`);
              }}
            />
          )}
          {actionsJsx}
        </section>
      ) : (
        <>
          <div className="lt-mobile-top-badge">
            <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
              {statusPillJsx}
              {Number.isFinite(Number(snapshot.batteryPct)) && (
                <span
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 4,
                    padding: "4px 8px",
                    borderRadius: 999,
                    fontSize: 11.5,
                    fontWeight: 700,
                    backdropFilter: "blur(8px)",
                    background:
                      Number(snapshot.batteryPct) <= 20
                        ? "rgba(239, 68, 68, 0.25)"
                        : "rgba(16, 40, 28, 0.85)",
                    color:
                      Number(snapshot.batteryPct) <= 20 ? "#fecaca" : "#86efac",
                    border:
                      Number(snapshot.batteryPct) <= 20
                        ? "1px solid rgba(239, 68, 68, 0.5)"
                        : "1px solid rgba(34, 197, 94, 0.4)",
                  }}
                >
                  {snapshot.isCharging ? <BatteryCharging size={12} /> : <Battery size={12} />}
                  {Math.round(Number(snapshot.batteryPct))}%
                </span>
              )}
            </div>
            <button
              type="button"
              className="lt-mobile-recenter"
              aria-label={followCam ? "Following GPS pin" : "Center on GPS pin"}
              onClick={() => setFollowCam(true)}
            >
              <LocateFixed size={17} />
            </button>
          </div>
          <MobileBottomSheet
            open={true}
            snap={sheetSnap}
            onSnapChange={setSheetSnap}
            canClose={false}
            noBackdrop={sheetSnap === "peek"}
            title={snapshot.travelerName}
            subtitle={`Heading toward ${snapshot.destinationLabel} · ${ageText}`}
            peekContent={
              <div className="lt-mobile-peek">
                {distressPanelJsx}
                {isSameGmailOwner && (
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: 6,
                      flexWrap: "wrap",
                      margin: "0 0 8px",
                      padding: "6px 9px",
                      borderRadius: 10,
                      background: "rgba(197, 243, 106, 0.08)",
                      border: "1px solid rgba(197, 243, 106, 0.28)",
                      fontSize: 11,
                    }}
                  >
                    <span style={{ opacity: 0.9 }}>
                      Battery saver · <b>Location ON</b>
                    </span>
                    <div style={{ display: "flex", gap: 6 }}>
                      <button
                        type="button"
                        className="lt-btn"
                        style={{ padding: "4px 8px", fontSize: 11 }}
                        disabled={ctrlBusy}
                        onClick={() => toggleRemoteMedia("video")}
                      >
                        {remoteVideoOn ? <Camera size={12} /> : <CameraOff size={12} />}
                        {remoteVideoOn ? " Video On" : " Video Off"}
                      </button>
                      <button
                        type="button"
                        className="lt-btn"
                        style={{ padding: "4px 8px", fontSize: 11 }}
                        disabled={ctrlBusy}
                        onClick={() => toggleRemoteMedia("audio")}
                      >
                        {remoteAudioOn ? <Mic size={12} /> : <MicOff size={12} />}
                        {remoteAudioOn ? " Mic On" : " Mic Off"}
                      </button>
                    </div>
                  </div>
                )}
                <div className="lt-mobile-kpis">
                  <span>
                    Drift:{" "}
                    <strong className={isDeviated ? "lt-danger" : "lt-ok"}>
                      {hasCoords ? `${snapshot.offRouteMetres} m` : "—"}
                    </strong>
                  </span>
                  <span>Updated: <strong>{ageText}</strong></span>
                  <span>
                    {Number.isFinite(Number(snapshot.batteryPct))
                      ? <>Battery: <strong>{Math.round(Number(snapshot.batteryPct))}%{snapshot.isCharging ? " ⚡" : ""}</strong></>
                      : <>Points: <strong>{snapshot.trail?.length || 0}</strong></>}
                  </span>
                </div>
                {actionsJsx}
              </div>
            }
            ariaLabel="Live location tracker details"
          >
            <p className="lt-dest" style={{ marginBottom: 10 }}>
              Session <code>{sid}</code>
              {hasCoords && isWaitingForGps && (
                <span className="lt-reconnect-note">
                  {" "}
                  · Showing last known spot — resumes automatically when GPS reconnects.
                </span>
              )}
            </p>
            {telemetryGridJsx}
            {viewerEmail && (!ownerEmail || viewerEmail === ownerEmail) && (
              <div style={{ marginTop: 10 }}>
                <ConnectedDevicesSection
                  ownerEmail={viewerEmail}
                  compact={true}
                  darkSurface={true}
                  onSelectSession={(dev) => {
                    if (!dev?.activeSid) return;
                    const next = new URLSearchParams(window.location.search);
                    next.set("sid", dev.activeSid);
                    next.set("owner", viewerEmail);
                    if (dev.travelerName) next.set("name", dev.travelerName);
                    if (Number.isFinite(Number(dev.batteryPct))) {
                      next.set("bat", String(Math.round(Number(dev.batteryPct))));
                    }
                    if (dev.isCharging) next.set("chg", "1");
                    else next.delete("chg");
                    window.location.assign(`/track?${next.toString()}`);
                  }}
                />
              </div>
            )}
          </MobileBottomSheet>
        </>
      )}
    </main>
  );
}
