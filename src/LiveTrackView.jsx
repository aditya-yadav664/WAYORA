import React, { useEffect, useMemo, useRef, useState } from "react";
import * as maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import workerURL from "maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url";
maplibregl.setWorkerUrl(workerURL);
import {
  Activity,
  ArrowUpRight,
  Compass,
  LocateFixed,
  Navigation,
  Play,
  Radio,
  ShieldAlert,
  ShieldCheck,
  Square,
} from "lucide-react";
import { DateTime } from "luxon";
import { mapStyle } from "./explore/style";
import {
  createLiveTrackBroadcaster,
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
    coords: hasQueryCoords ? [initialLng, initialLat] : [77.644897, 12.985931],
    trail: hasQueryCoords ? [[initialLng, initialLat]] : [[77.644897, 12.985931]],
    offRouteMetres: Number(params.get("drift")) || 0,
    thresholdMeters: Number(params.get("threshold")) || 500,
    speedMs: null,
    accuracyM: null,
    updatedAt: Date.now(),
  }));
  const [followCam, setFollowCam] = useState(true);
  const [demoRunning, setDemoRunning] = useState(false);
  const [nowTick, setNowTick] = useState(Date.now());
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

  // Built-in live movement simulator so guardians/testers can verify real-time map tracking anytime
  useEffect(() => {
    if (!demoRunning) return;
    const broadcaster = createLiveTrackBroadcaster(sid);
    let step = 0;
    const base = snapshot.coords || [77.644897, 12.985931];
    const timer = setInterval(() => {
      step += 1;
      const nextCoords = [
        base[0] + step * 0.00052,
        base[1] + Math.sin(step * 0.4) * 0.00028 - step * 0.00018,
      ];
      broadcaster.push({
        travelerName: snapshot.travelerName,
        destinationLabel: snapshot.destinationLabel,
        coords: nextCoords,
        offRouteMetres: snapshot.thresholdMeters + step * 35,
        thresholdMeters: snapshot.thresholdMeters,
        speedMs: 4.8,
        accuracyM: 12,
      });
    }, 1500);
    return () => {
      clearInterval(timer);
      broadcaster.stop();
    };
  }, [demoRunning, sid]);

  useEffect(() => {
    if (!mapEl.current) return;
    const ac = new AbortController();
    let m;
    (async () => {
      try {
        const style = await mapStyle(ac.signal);
        if (ac.signal.aborted) return;
        m = new maplibregl.Map({
          container: mapEl.current,
          style,
          center: snapshot.coords || [77.644897, 12.985931],
          zoom: 15,
          attributionControl: false,
        });
        mapRef.current = m;
        m.addControl(new maplibregl.NavigationControl(), "top-right");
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
          markerRef.current = new maplibregl.Marker({ element: el })
            .setLngLat(snapshot.coords)
            .addTo(m);
          setMapReady(true);
        });
      } catch {
        /* ignore */
      }
    })();
    return () => {
      ac.abort();
      setMapReady(false);
      markerRef.current?.remove();
      m?.remove();
    };
  }, []);

  useEffect(() => {
    if (!mapReady || !mapRef.current || !snapshot.coords) return;
    markerRef.current?.setLngLat(snapshot.coords);
    if (followCam) {
      mapRef.current.easeTo({ center: snapshot.coords, duration: 750 });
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

  const secsAgo = Math.max(0, Math.round((nowTick - (snapshot.updatedAt || nowTick)) / 1000));
  const isDeviated = snapshot.offRouteMetres >= snapshot.thresholdMeters;
  const gMapsUrl = `https://maps.google.com/?q=${snapshot.coords[1].toFixed(6)},${snapshot.coords[0].toFixed(6)}`;

  return (
    <main className="lt-shell">
      <div ref={mapEl} className="lt-map" />

      {/* FLOATING HUD */}
      <section className="lt-hud">
        <div className="lt-hud-head">
          <span className={`lt-status-pill ${isDeviated ? "alert" : "ok"}`}>
            <Radio size={13} />
            {isDeviated ? "ROUTE DEVIATION LIVE" : "LIVE STREAM ACTIVE"}
          </span>
          <small className="lt-sid">Session {sid}</small>
        </div>

        <h1>{snapshot.travelerName} — Live Location Feed</h1>
        <p className="lt-dest">
          Heading toward <strong>{snapshot.destinationLabel}</strong>
        </p>

        <div className="lt-telemetry-grid">
          <div>
            <small>OFF-ROUTE DRIFT</small>
            <strong className={isDeviated ? "lt-danger" : "lt-ok"}>
              {snapshot.offRouteMetres} m
            </strong>
            <span>Limit {snapshot.thresholdMeters} m</span>
          </div>
          <div>
            <small>LAST GPS UPDATE</small>
            <strong>{secsAgo < 3 ? "Live now" : `${secsAgo}s ago`}</strong>
            <span>
              {DateTime.fromMillis(snapshot.updatedAt || Date.now())
                .setZone("Asia/Kolkata")
                .toFormat("h:mm:ss a")}
            </span>
          </div>
          <div>
            <small>LIVE COORDINATES</small>
            <strong className="lt-coords">
              {snapshot.coords[1].toFixed(5)}, {snapshot.coords[0].toFixed(5)}
            </strong>
            <span>{snapshot.trail?.length || 1} track points</span>
          </div>
        </div>

        <div className="lt-actions">
          <button
            type="button"
            className={`lt-btn ${followCam ? "active" : ""}`}
            onClick={() => setFollowCam((v) => !v)}
          >
            <LocateFixed size={14} /> {followCam ? "Following Pin" : "Center on Pin"}
          </button>

          <button
            type="button"
            className={`lt-btn ${demoRunning ? "stop" : ""}`}
            onClick={() => setDemoRunning((v) => !v)}
          >
            {demoRunning ? <Square size={13} /> : <Play size={13} />}
            {demoRunning ? "Stop Motion Sim" : "Simulate Live Move"}
          </button>

          <a
            className="lt-btn"
            href={gMapsUrl}
            target="_blank"
            rel="noopener noreferrer"
          >
            Google Maps <ArrowUpRight size={13} />
          </a>

          <a className="lt-btn primary" href="/safety">
            <ShieldCheck size={14} /> Safety Controls
          </a>
        </div>
      </section>
    </main>
  );
}
