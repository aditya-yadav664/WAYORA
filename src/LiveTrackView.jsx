import React, { useEffect, useMemo, useRef, useState } from "react";
import * as maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import workerURL from "maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url";
maplibregl.setWorkerUrl(workerURL);
import {
  ArrowUpRight,
  Camera,
  LocateFixed,
  Radio,
  ShieldCheck,
  Volume2,
  VolumeX,
} from "lucide-react";
import { DateTime } from "luxon";
import { useViewport } from "./useViewport";
import { MobileBottomSheet } from "./MobileBottomSheet";
import { mapStyle } from "./explore/style";
import {
  getOrCreateSafetySessionId,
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
    batteryPct: null,
    isCharging: false,
    driveFolderLink: params.get("drive") || "",
    updatedAt: hasQueryCoords ? Date.now() : null,
  }));
  const [followCam, setFollowCam] = useState(true);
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
    const t = setInterval(() => setNowTick(Date.now()), 1000);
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

  useEffect(() => {
    if (!mapEl.current) return;
    const ac = new AbortController();
    let m;
    let resizeObs;
    (async () => {
      try {
        const style = await mapStyle(ac.signal);
        if (ac.signal.aborted) return;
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
          m.addSource("planned-route", {
            type: "geojson",
            data: { type: "FeatureCollection", features: [] },
          });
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

          m.addSource("live-trail", {
            type: "geojson",
            data: { type: "FeatureCollection", features: [] },
          });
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
          m.addLayer({
            id: "live-trail-line",
            type: "line",
            source: "live-trail",
            paint: {
              "line-color": "#fb7185",
              "line-width": 4,
            },
          });

          const el = document.createElement("div");
          el.className = "lt-pulse-pin";
          el.innerHTML = '<span class="lt-pin-ring"></span><span class="lt-pin-core"></span>';
          const marker = new maplibregl.Marker({ element: el });
          if (snapshot.coords) {
            marker.setLngLat(snapshot.coords).addTo(m);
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
            <small className="lt-sid">Session {sid}</small>
          </div>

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
          {actionsJsx}
        </section>
      ) : (
        <>
          <div className="lt-mobile-top-badge">
            {statusPillJsx}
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
          </MobileBottomSheet>
        </>
      )}
    </main>
  );
}
