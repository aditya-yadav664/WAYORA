import React, { useEffect, useRef, useState } from "react";
import * as maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import workerURL from "maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url";
maplibregl.setWorkerUrl(workerURL);
import { mapStyle } from "./explore/style";
import { search as searchPlaces } from "./explore/api";
import {
  fetchGoogleTrafficRoute,
  TRAFFIC_SPEED_COLOR as SPEED_COLOR,
  TRAFFIC_SPEED_LABEL as SPEED_LABEL,
} from "./explore/googleTraffic";
import {
  Activity,
  ArrowLeft,
  ArrowUpDown,
  Clock3,
  LocateFixed,
  MapPin,
  Navigation,
  RefreshCw,
} from "lucide-react";
import { DateTime } from "luxon";
import "./traffic-demo.css";

const PRESETS = [
  {
    id: "kora_ind",
    label: "Koramangala → Indiranagar Metro",
    originLabel: "Koramangala, Bengaluru",
    destLabel: "Indiranagar Metro Station, Bengaluru",
    origin: [77.6245, 12.9352],
    dest: [77.6384, 12.9784],
  },
  {
    id: "silk_wf",
    label: "Silk Board → Whitefield ITPL",
    originLabel: "Silk Board Junction, Bengaluru",
    destLabel: "ITPL Whitefield, Bengaluru",
    origin: [77.6227, 12.9177],
    dest: [77.7369, 12.9854],
  },
  {
    id: "maj_heb",
    label: "Majestic → Hebbal Flyover",
    originLabel: "Majestic Bus Stand, Bengaluru",
    destLabel: "Hebbal Flyover, Bengaluru",
    origin: [77.5714, 12.9774],
    dest: [77.5913, 13.0358],
  },
];

const BENGALURU_BIAS = [77.5946, 12.9716];

function makeEndpointMarker(letter, kind, title) {
  const el = document.createElement("div");
  el.className = `td-pin td-pin-${kind}`;
  el.title = title;
  el.innerHTML = `<span>${letter}</span>`;
  return el;
}

export function TrafficDemo() {
  const mapEl = useRef(null);
  const mapRef = useRef(null);
  const originMarkerRef = useRef(null);
  const destMarkerRef = useRef(null);
  const mapPickRef = useRef(null);

  const [ready, setReady] = useState(false);
  const [presetId, setPresetId] = useState("kora_ind");
  const [origin, setOrigin] = useState(PRESETS[0].origin);
  const [dest, setDest] = useState(PRESETS[0].dest);
  const [originText, setOriginText] = useState(PRESETS[0].originLabel);
  const [destText, setDestText] = useState(PRESETS[0].destLabel);
  const [originHits, setOriginHits] = useState([]);
  const [destHits, setDestHits] = useState([]);
  const [activeField, setActiveField] = useState(null);
  const [mapPick, setMapPick] = useState(null);
  const [travelMode, setTravelMode] = useState("DRIVE");
  const [autoRefresh, setAutoRefresh] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [trafficData, setTrafficData] = useState(null);
  const [countdown, setCountdown] = useState(30);

  mapPickRef.current = mapPick;

  function applyPreset(id) {
    const p = PRESETS.find((item) => item.id === id);
    if (!p) return;
    setPresetId(id);
    setOrigin(p.origin);
    setDest(p.dest);
    setOriginText(p.originLabel);
    setDestText(p.destLabel);
    setOriginHits([]);
    setDestHits([]);
    setMapPick(null);
  }

  function swapEndpoints() {
    setPresetId("custom");
    setOrigin(dest);
    setDest(origin);
    setOriginText(destText);
    setDestText(originText);
    setOriginHits([]);
    setDestHits([]);
  }

  function useMyLocation() {
    if (!navigator.geolocation) {
      setError("Geolocation is not supported in this browser.");
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const coords = [
          Number(pos.coords.longitude.toFixed(6)),
          Number(pos.coords.latitude.toFixed(6)),
        ];
        setPresetId("custom");
        setOrigin(coords);
        setOriginText(`My location (${coords[1].toFixed(4)}, ${coords[0].toFixed(4)})`);
        setOriginHits([]);
      },
      (err) => setError(err?.message || "Could not get GPS location."),
      { enableHighAccuracy: true, timeout: 10000 },
    );
  }

  useEffect(() => {
    const c = new AbortController();
    let m;
    (async () => {
      try {
        const style = await mapStyle(c.signal);
        if (c.signal.aborted) return;
        m = new maplibregl.Map({
          container: mapEl.current,
          style,
          center: [77.63, 12.96],
          zoom: 12.5,
          attributionControl: false,
        });
        mapRef.current = m;
        m.addControl(new maplibregl.NavigationControl());
        m.on("load", () => {
          m.addSource("gtraffic-route", {
            type: "geojson",
            data: { type: "FeatureCollection", features: [] },
          });
          m.addLayer({
            id: "gtraffic-casing",
            type: "line",
            source: "gtraffic-route",
            layout: { "line-cap": "round", "line-join": "round" },
            paint: { "line-color": "#091012", "line-width": 10, "line-opacity": 0.9 },
          });
          m.addLayer({
            id: "gtraffic-segments",
            type: "line",
            source: "gtraffic-route",
            layout: { "line-cap": "round", "line-join": "round" },
            paint: {
              "line-color": ["get", "color"],
              "line-width": 6,
              "line-opacity": 0.95,
            },
          });
          setReady(true);
        });
        m.on("click", (ev) => {
          const mode = mapPickRef.current;
          if (!mode) return;
          const pt = [Number(ev.lngLat.lng.toFixed(6)), Number(ev.lngLat.lat.toFixed(6))];
          const label = `Pinned (${pt[1].toFixed(4)}, ${pt[0].toFixed(4)})`;
          setPresetId("custom");
          if (mode === "origin") {
            setOrigin(pt);
            setOriginText(label);
            setOriginHits([]);
            setMapPick("dest");
          } else {
            setDest(pt);
            setDestText(label);
            setDestHits([]);
            setMapPick(null);
          }
        });
      } catch (e) {
        if (!c.signal.aborted) setError(e.message || "Map failed to load");
      }
    })();
    return () => {
      c.abort();
      originMarkerRef.current?.remove();
      destMarkerRef.current?.remove();
      m?.remove();
    };
  }, []);

  // Keep Start (A) & End (B) pins visible and synced on the map
  useEffect(() => {
    const m = mapRef.current;
    if (!ready || !m) return;
    if (origin) {
      if (!originMarkerRef.current) {
        originMarkerRef.current = new maplibregl.Marker({
          element: makeEndpointMarker("A", "origin", originText || "Starting point"),
          anchor: "center",
        })
          .setLngLat(origin)
          .addTo(m);
      } else {
        originMarkerRef.current.setLngLat(origin);
        originMarkerRef.current.getElement().title = originText || "Starting point";
      }
    }
    if (dest) {
      if (!destMarkerRef.current) {
        destMarkerRef.current = new maplibregl.Marker({
          element: makeEndpointMarker("B", "dest", destText || "Destination"),
          anchor: "center",
        })
          .setLngLat(dest)
          .addTo(m);
      } else {
        destMarkerRef.current.setLngLat(dest);
        destMarkerRef.current.getElement().title = destText || "Destination";
      }
    }
  }, [ready, origin, dest, originText, destText]);

  // Autocomplete search for From / To
  useEffect(() => {
    if (activeField !== "origin" || originText.trim().length < 2) {
      setOriginHits([]);
      return;
    }
    const c = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const res = await searchPlaces(originText, c.signal, false, BENGALURU_BIAS);
        if (!c.signal.aborted) setOriginHits(res);
      } catch {
        if (!c.signal.aborted) setOriginHits([]);
      }
    }, 240);
    return () => {
      c.abort();
      clearTimeout(timer);
    };
  }, [originText, activeField]);

  useEffect(() => {
    if (activeField !== "dest" || destText.trim().length < 2) {
      setDestHits([]);
      return;
    }
    const c = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const res = await searchPlaces(destText, c.signal, false, BENGALURU_BIAS);
        if (!c.signal.aborted) setDestHits(res);
      } catch {
        if (!c.signal.aborted) setDestHits([]);
      }
    }, 240);
    return () => {
      c.abort();
      clearTimeout(timer);
    };
  }, [destText, activeField]);

  async function fetchLiveTraffic(fitView = false) {
    if (!origin || !dest) return;
    setLoading(true);
    setError("");
    try {
      const result = await fetchGoogleTrafficRoute({ origin, dest, travelMode });
      if (mapRef.current && mapRef.current.isStyleLoaded() && mapRef.current.getSource("gtraffic-route")) {
        mapRef.current
          .getSource("gtraffic-route")
          ?.setData({ type: "FeatureCollection", features: result.features });
        if (fitView && result.coords.length >= 2) {
          const b = new maplibregl.LngLatBounds();
          b.extend(origin);
          b.extend(dest);
          result.coords.forEach((pt) => b.extend(pt));
          mapRef.current.fitBounds(b, { padding: 70, duration: 400 });
        }
      }
      setTrafficData(result);
      setCountdown(30);
    } catch (e) {
      setError(e.message || "Traffic fetch failed");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (!ready || !origin || !dest) return;
    fetchLiveTraffic(true);
  }, [ready, origin, dest, travelMode]);

  useEffect(() => {
    if (!ready || !autoRefresh) return;
    const t = setInterval(() => {
      setCountdown((c) => {
        if (c <= 1) {
          fetchLiveTraffic(false);
          return 30;
        }
        return c - 1;
      });
    }, 1000);
    return () => clearInterval(t);
  }, [ready, autoRefresh, origin, dest, travelMode]);

  return (
    <main className="td-shell">
      <div className="td-banner">
        <div className="td-banner-inner">
          <span>
            <strong>TRAFFIC SANDBOX (/traffic-demo)</strong> — Testing real-time Google Maps
            <code> TRAFFIC_ON_POLYLINE </code> extraction before merging to <code>/explore</code>
          </span>
          <a href="/explore">
            <ArrowLeft size={14} /> Back to Explorer
          </a>
        </div>
      </div>

      <div className="td-grid">
        <aside className="td-sidebar">
          <h1>Live Google Traffic Test</h1>
          <p className="td-sub">
            Choose any Start (A) &amp; End (B) location — type a place, use GPS, or click on
            the map to inspect live Google congestion segments.
          </p>

          <div className="td-route-box">
            <div className="td-input-wrap">
              <label>
                <span className="td-dot td-dot-a">A</span> Start
              </label>
              <input
                type="text"
                value={originText}
                placeholder="Search starting point..."
                onFocus={() => setActiveField("origin")}
                onBlur={() => setTimeout(() => setActiveField((f) => (f === "origin" ? null : f)), 180)}
                onChange={(e) => {
                  setPresetId("custom");
                  setOriginText(e.target.value);
                }}
              />
              {activeField === "origin" && originHits.length > 0 && (
                <ul className="td-suggest">
                  {originHits.map((hit, i) => (
                    <li key={i}>
                      <button
                        type="button"
                        onMouseDown={() => {
                          setPresetId("custom");
                          setOrigin(hit.coords);
                          setOriginText(hit.label);
                          setOriginHits([]);
                          setActiveField(null);
                        }}
                      >
                        {hit.label}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="td-input-wrap">
              <label>
                <span className="td-dot td-dot-b">B</span> End
              </label>
              <input
                type="text"
                value={destText}
                placeholder="Search destination..."
                onFocus={() => setActiveField("dest")}
                onBlur={() => setTimeout(() => setActiveField((f) => (f === "dest" ? null : f)), 180)}
                onChange={(e) => {
                  setPresetId("custom");
                  setDestText(e.target.value);
                }}
              />
              {activeField === "dest" && destHits.length > 0 && (
                <ul className="td-suggest">
                  {destHits.map((hit, i) => (
                    <li key={i}>
                      <button
                        type="button"
                        onMouseDown={() => {
                          setPresetId("custom");
                          setDest(hit.coords);
                          setDestText(hit.label);
                          setDestHits([]);
                          setActiveField(null);
                        }}
                      >
                        {hit.label}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="td-quick-actions">
              <button type="button" onClick={useMyLocation} title="Set Start (A) to your GPS">
                <LocateFixed size={13} /> Use GPS
              </button>
              <button
                type="button"
                aria-pressed={!!mapPick}
                onClick={() => setMapPick((m) => (m ? null : "origin"))}
              >
                <MapPin size={13} /> {mapPick ? "Cancel pick" : "Pick on map"}
              </button>
              <button type="button" onClick={swapEndpoints} title="Swap Start and End">
                <ArrowUpDown size={13} /> Swap
              </button>
            </div>
          </div>

          <label className="td-field">
            Quick Bengaluru Presets
            <select value={presetId} onChange={(e) => applyPreset(e.target.value)}>
              <option value="custom" disabled>
                Custom route
              </option>
              {PRESETS.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </select>
          </label>

          <div className="td-mode-row">
            {[
              ["DRIVE", "Car Traffic"],
              ["TWO_WHEELER", "2-Wheeler Traffic"],
            ].map(([id, label]) => (
              <button
                key={id}
                type="button"
                aria-pressed={travelMode === id}
                onClick={() => setTravelMode(id)}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="td-controls">
            <button
              type="button"
              className="primary"
              disabled={loading}
              onClick={() => fetchLiveTraffic(true)}
            >
              <RefreshCw size={15} className={loading ? "td-spin" : ""} />
              {loading ? "Extracting live traffic…" : "Refresh traffic now"}
            </button>
            <label className="td-toggle">
              <input
                type="checkbox"
                checked={autoRefresh}
                onChange={(e) => setAutoRefresh(e.target.checked)}
              />
              Auto-sync every 30s {autoRefresh && `(${countdown}s)`}
            </label>
          </div>

          {error && <div className="td-error">{error}</div>}

          {trafficData && (
            <div className="td-stats-card">
              <div className="td-stats-head">
                <span>
                  <Clock3 size={15} /> {trafficData.provider || "Live"} ETA vs Free-flow
                </span>
                <small>Updated {trafficData.updatedIst} IST</small>
              </div>
              <div className="td-kpi-row">
                <div>
                  <strong>{trafficData.liveMin} min</strong>
                  <small>Live Traffic ETA</small>
                </div>
                <div>
                  <strong>{trafficData.staticMin} min</strong>
                  <small>No-traffic ETA</small>
                </div>
                <div>
                  <strong className={trafficData.delayMin > 5 ? "warn" : "ok"}>
                    +{trafficData.delayMin} min
                  </strong>
                  <small>Traffic delay ({trafficData.distanceKm} km)</small>
                </div>
              </div>

              <div className="td-legend-bars">
                <div className="td-seg-bar">
                  <span style={{ width: `${trafficData.normalPct}%`, background: "#22c55e" }} />
                  <span style={{ width: `${trafficData.slowPct}%`, background: "#f59e0b" }} />
                  <span style={{ width: `${trafficData.jamPct}%`, background: "#ef4444" }} />
                </div>
                <div className="td-pct-row">
                  <span>
                    <i style={{ background: "#22c55e" }} /> Normal {trafficData.normalPct}%
                  </span>
                  <span>
                    <i style={{ background: "#f59e0b" }} /> Slow {trafficData.slowPct}%
                  </span>
                  <span>
                    <i style={{ background: "#ef4444" }} /> Jam {trafficData.jamPct}%
                  </span>
                </div>
              </div>

              <div className="td-intervals">
                <small>
                  <Activity size={13} /> {trafficData.intervalsCount} Google polyline speed segments
                </small>
                <ul>
                  {trafficData.intervals.slice(0, 8).map((iv, idx) => (
                    <li key={idx}>
                      <i style={{ background: SPEED_COLOR[iv.speed] || "#22c55e" }} />
                      <span>
                        Pts {iv.startPolylinePointIndex || 0} → {iv.endPolylinePointIndex}
                      </span>
                      <strong>{SPEED_LABEL[iv.speed] || iv.speed}</strong>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          )}
        </aside>

        <div className={`td-map-wrap ${mapPick ? "picking" : ""}`}>
          <div ref={mapEl} className="td-map" />
          <div className="td-map-pill">
            <Navigation size={14} /> Live Google Maps Congestion Overlay
          </div>
          {mapPick && (
            <div className="td-pick-banner">
              <span>
                Click map to set{" "}
                <strong>{mapPick === "origin" ? "Start (A)" : "End (B)"}</strong>
              </span>
              <button
                type="button"
                aria-pressed={mapPick === "origin"}
                onClick={() => setMapPick("origin")}
              >
                Start (A)
              </button>
              <button
                type="button"
                aria-pressed={mapPick === "dest"}
                onClick={() => setMapPick("dest")}
              >
                End (B)
              </button>
              <button type="button" onClick={() => setMapPick(null)}>
                Done
              </button>
            </div>
          )}
        </div>
      </div>
    </main>
  );
}
