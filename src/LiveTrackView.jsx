import React, { useEffect, useMemo, useRef, useState } from "react";
import * as maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import workerURL from "maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url";
maplibregl.setWorkerUrl(workerURL);
import {
  ArrowUpRight,
  LocateFixed,
  Radio,
  ShieldCheck,
} from "lucide-react";
import { DateTime } from "luxon";
import { useViewport } from "./useViewport";
import { MobileBottomSheet } from "./MobileBottomSheet";
import { mapStyle } from "./explore/style";
import {
  getOrCreateSafetySessionId,
  subscribeLiveTrack,
} from "./explore/liveTracking";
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
  const secsAgo = snapshot.updatedAt
    ? Math.max(0, Math.round((nowTick - snapshot.updatedAt) / 1000))
    : null;
  const isWaitingForGps = !hasCoords || secsAgo === null || secsAgo > 200;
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
        isWaitingForGps ? "waiting" : isDeviated ? "alert" : "ok"
      }`}
    >
      <Radio size={13} />
      {isWaitingForGps
        ? "WAITING FOR LIVE GPS"
        : isDeviated
          ? "ROUTE DEVIATION LIVE"
          : "LIVE STREAM ACTIVE"}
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
        <small>LAST GPS UPDATE</small>
        <strong>{ageText}</strong>
        <span>
          {snapshot.updatedAt
            ? DateTime.fromMillis(snapshot.updatedAt)
                .setZone("Asia/Kolkata")
                .toFormat("h:mm:ss a")
            : "Start Explore navigation"}
        </span>
      </div>
      <div>
        <small>LIVE COORDINATES</small>
        <strong className="lt-coords">
          {hasCoords
            ? `${snapshot.coords[1].toFixed(5)}, ${snapshot.coords[0].toFixed(5)}`
            : "No GPS fix yet"}
        </strong>
        <span>{snapshot.trail?.length || 0} track points</span>
      </div>
    </div>
  );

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

          <h1>{snapshot.travelerName} — Live Location Feed</h1>
          <p className="lt-dest">
            Heading toward <strong>{snapshot.destinationLabel}</strong>
            {hasCoords && isWaitingForGps && (
              <span className="lt-reconnect-note">
                {" "}
                · Showing last known spot — tracking resumes automatically when GPS reconnects.
              </span>
            )}
          </p>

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
                <div className="lt-mobile-kpis">
                  <span>
                    Drift:{" "}
                    <strong className={isDeviated ? "lt-danger" : "lt-ok"}>
                      {hasCoords ? `${snapshot.offRouteMetres} m` : "—"}
                    </strong>
                  </span>
                  <span>Updated: <strong>{ageText}</strong></span>
                  <span>Points: <strong>{snapshot.trail?.length || 0}</strong></span>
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
