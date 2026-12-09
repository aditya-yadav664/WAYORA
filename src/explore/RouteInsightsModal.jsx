import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Bike,
  Bus,
  Camera,
  CarFront,
  Footprints,
  GitCompareArrows,
  ShieldCheck,
  X,
} from "lucide-react";
import { activityWeights, weights } from "./config";
import { clock } from "./analysis";
import { loadCameraEvidence } from "./cameraEvidence";
import "./route-insights.css";

const MODE_OPTIONS = [
  ["drive", "Driving", CarFront],
  ["motorcycle", "2 Wheeler", Bike],
  ["bus", "Bus", Bus],
  ["walk", "Walking", Footprints],
];

const MODE_LABEL_MAP = {
  walk: "WALKING",
  motorcycle: "2 WHEELER",
  bus: "BMTC BUS",
  drive: "DRIVING",
};

const FACTOR_ORDER = [0, 5, 6, 2, 1, 3, 4];

function RoughRouteCameraMap({ route, cameras, showProxy }) {
  const [hovered, setHovered] = useState(null);

  const projected = useMemo(() => {
    const coords = route?.line?.coordinates || [];
    if (coords.length < 2) return null;
    let minLng = Infinity,
      maxLng = -Infinity,
      minLat = Infinity,
      maxLat = -Infinity;
    for (const [lng, lat] of coords) {
      if (lng < minLng) minLng = lng;
      if (lng > maxLng) maxLng = lng;
      if (lat < minLat) minLat = lat;
      if (lat > maxLat) maxLat = lat;
    }
    const midLat = (minLat + maxLat) / 2;
    const cosLat = Math.cos((midLat * Math.PI) / 180);
    const spanX = Math.max(0.004, (maxLng - minLng) * cosLat);
    const spanY = Math.max(0.004, maxLat - minLat);
    const W = 620,
      H = 260,
      pad = 28;
    const scale = Math.min((W - pad * 2) / spanX, (H - pad * 2) / spanY);
    const offsetX = (W - spanX * scale) / 2;
    const offsetY = (H - spanY * scale) / 2;

    const project = ([lng, lat]) => [
      offsetX + (lng - minLng) * cosLat * scale,
      H - (offsetY + (lat - minLat) * scale),
    ];

    const pathD = coords
      .map((pt, i) => {
        const [x, y] = project(pt);
        return `${i === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(" ");

    const startPt = project(coords[0]);
    const endPt = project(coords.at(-1));
    const pins = cameras
      .filter((c) => showProxy || c.kind === "mapped")
      .map((c) => {
        const [x, y] = project(c.coords);
        return { ...c, x, y };
      });

    return { W, H, pathD, startPt, endPt, pins };
  }, [route, cameras, showProxy]);

  if (!projected) return null;

  return (
    <div className="cctv-map-frame">
      <svg
        viewBox={`0 0 ${projected.W} ${projected.H}`}
        className="cctv-svg"
        role="img"
        aria-label="Route path with surveillance camera points"
      >
        <defs>
          <pattern
            id="wayora-grid"
            width="28"
            height="28"
            patternUnits="userSpaceOnUse"
          >
            <path
              d="M 28 0 L 0 0 0 28"
              fill="none"
              stroke="rgba(148,163,184,0.08)"
              strokeWidth="1"
            />
          </pattern>
          <filter id="cctv-glow" x="-50%" y="-50%" width="200%" height="200%">
            <feGaussianBlur stdDeviation="3" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>
        <rect width={projected.W} height={projected.H} fill="url(#wayora-grid)" />
        {/* Soft route glow */}
        <path
          d={projected.pathD}
          fill="none"
          stroke="rgba(244,247,238,0.16)"
          strokeWidth="10"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        {/* Crisp rough route line */}
        <path
          d={projected.pathD}
          fill="none"
          stroke="#f4f7ee"
          strokeWidth="3.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        {/* Endpoints A / B */}
        <circle
          cx={projected.startPt[0]}
          cy={projected.startPt[1]}
          r="7"
          fill="#c5f36a"
          stroke="#0b101b"
          strokeWidth="2"
        />
        <text
          x={projected.startPt[0]}
          y={projected.startPt[1] + 3.5}
          textAnchor="middle"
          fontSize="9"
          fontWeight="800"
          fill="#0b101b"
        >
          A
        </text>
        <circle
          cx={projected.endPt[0]}
          cy={projected.endPt[1]}
          r="7"
          fill="#f8fafc"
          stroke="#0b101b"
          strokeWidth="2"
        />
        <text
          x={projected.endPt[0]}
          y={projected.endPt[1] + 3.5}
          textAnchor="middle"
          fontSize="9"
          fontWeight="800"
          fill="#0b101b"
        >
          B
        </text>
        {/* Glowing CCTV camera dots */}
        {projected.pins.map((pin) => {
          const isMapped = pin.kind === "mapped";
          const color = isMapped ? "#22d3ee" : "#60a5fa";
          return (
            <g
              key={pin.id}
              transform={`translate(${pin.x}, ${pin.y})`}
              style={{ cursor: "pointer" }}
              onMouseEnter={() => setHovered(pin)}
              onClick={() => setHovered(pin)}
            >
              <circle
                r={isMapped ? 10 : 7}
                fill={isMapped ? "rgba(34,211,238,0.22)" : "rgba(96,165,250,0.16)"}
              />
              <circle
                r={isMapped ? 4.8 : 3.4}
                fill={color}
                stroke="#071019"
                strokeWidth="1.6"
                filter={isMapped ? "url(#cctv-glow)" : undefined}
              />
            </g>
          );
        })}
      </svg>
      <div className="cctv-legend-bar">
        <span>
          <span style={{ color: "#22d3ee" }}>●</span> Mapped OSM CCTV{" "}
          {showProxy && (
            <>
              · <span style={{ color: "#60a5fa" }}>●</span> Monitored hub (ATM / Police / Metro / Fuel)
            </>
          )}
        </span>
        <span>
          {hovered
            ? `${hovered.label} (${hovered.zone || hovered.type}) · ${hovered.metres} m from route`
            : "Click or hover a cyan dot to inspect camera details"}
        </span>
      </div>
    </div>
  );
}

export default function RouteInsightsModal({
  openTab,
  onClose,
  route,
  routes,
  onSelectRoute,
  showCamerasOnMap,
  onToggleCamerasOnMap,
  onCamerasLoaded,
}) {
  const dialog = useRef(null);
  const [tab, setTab] = useState(openTab || "score");
  const [previewMode, setPreviewMode] = useState(route?.mode || "walk");
  const [camState, setCamState] = useState({
    loading: false,
    error: "",
    data: null,
  });
  const [includeProxies, setIncludeProxies] = useState(false);

  useEffect(() => {
    if (openTab) setTab(openTab);
  }, [openTab]);

  useEffect(() => {
    if (route?.mode) setPreviewMode(route.mode);
  }, [route?.mode]);

  useEffect(() => {
    const d = dialog.current;
    if (!d) return;
    if (openTab && !d.open) d.showModal();
    else if (!openTab && d.open) d.close();
  }, [openTab]);

  useEffect(() => {
    if (!route?.line) return;
    const c = new AbortController();
    setCamState((s) => ({ ...s, loading: true, error: "" }));
    loadCameraEvidence(route, c.signal)
      .then((data) => {
        if (!c.signal.aborted) {
          setCamState({ loading: false, error: "", data });
          onCamerasLoaded?.(data);
        }
      })
      .catch((err) => {
        if (!c.signal.aborted) {
          setCamState({
            loading: false,
            error: err?.message || "Camera lookup unavailable.",
            data: null,
          });
        }
      });
    return () => c.abort();
  }, [route?.id, route?.km]);

  if (!openTab || !route) return null;

  const score = route.score;
  const radial = score ?? 0;
  const previewWeights = activityWeights(previewMode);
  const currentModeLabel = MODE_LABEL_MAP[route.mode] || "DRIVING";
  const previewModeLabel = MODE_LABEL_MAP[previewMode] || "DRIVING";

  const activeCamData = camState.data
    ? includeProxies
      ? camState.data.combined
      : camState.data.mapped
    : null;

  const bestScore = Math.max(
    ...routes.map((x) => x.score ?? Math.round((x.raw / (x.maxPoints || 100)) * 100)),
  );

  return (
    <dialog
      ref={dialog}
      className="insights-dialog"
      aria-label="Route safety and activity breakdown"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === dialog.current) onClose();
      }}
    >
      <div className="insights-shell">
        <header className="insights-topbar">
          <div className="insights-tabs" role="tablist" aria-label="Route insights views">
            <button
              type="button"
              role="tab"
              aria-selected={tab === "score"}
              onClick={() => setTab("score")}
            >
              <ShieldCheck size={15} /> Night Activity Score
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === "compare"}
              onClick={() => setTab("compare")}
            >
              <GitCompareArrows size={15} /> Compare Routes ({routes.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === "cctv"}
              onClick={() => setTab("cctv")}
            >
              <Camera size={15} /> CCTV &amp; Route Map
            </button>
          </div>
          <button
            type="button"
            className="insights-close"
            aria-label="Close popup"
            onClick={onClose}
          >
            <X size={18} />
          </button>
        </header>

        <div className="insights-body">
          {tab === "score" && (
            <>
              <div className="score-hero">
                <div>
                  <h2>Night Activity Score</h2>
                  <p>
                    Route {String.fromCharCode(65 + Math.max(0, routes.indexOf(route)))} ·{" "}
                    {Math.ceil(route.time / 60)} min · {(route.distance / 1000).toFixed(2)} km ·{" "}
                    {route.known.length}/{route.places.length} known schedules
                  </p>
                </div>
                <div className="score-ring">
                  <svg viewBox="0 0 42 42" aria-hidden="true">
                    <circle cx="21" cy="21" r="17" />
                    <circle
                      cx="21"
                      cy="21"
                      r="17"
                      pathLength="100"
                      strokeDasharray={`${radial} 100`}
                    />
                  </svg>
                  <b>
                    {score ?? "—"}
                    <small>{score === null ? "Partial" : "/ 100"}</small>
                  </b>
                </div>
              </div>

              <div className="travel-by-box">
                <span>Travel by</span>
                <div className="travel-by-buttons" role="group" aria-label="Preview weights by travel mode">
                  {MODE_OPTIONS.map(([id, label, Icon]) => (
                    <button
                      key={id}
                      type="button"
                      title={label}
                      aria-label={label}
                      aria-pressed={previewMode === id}
                      onClick={() => setPreviewMode(id)}
                    >
                      <Icon size={22} />
                    </button>
                  ))}
                </div>
              </div>

              <section className="glass-factor-card">
                <div className="glass-card-kicker">
                  {previewMode === route.mode
                    ? `${currentModeLabel} WEIGHTS`
                    : `${currentModeLabel} → ${previewModeLabel}`}
                </div>
                <h3>What goes into this score</h3>
                <div className="factor-rows">
                  {FACTOR_ORDER.map((idx, pos) => {
                    const comp = route.components[idx];
                    const maxWeight = previewWeights[idx];
                    const isSameMode = previewMode === route.mode;
                    const valueText = isSameMode
                      ? maxWeight === 0
                        ? "Context only"
                        : comp?.value === null
                          ? `— / ${maxWeight} pts`
                          : `${comp.value.toFixed(1)} / ${maxWeight} pts`
                      : maxWeight === 0
                        ? "0 pts"
                        : `${maxWeight} pts`;

                    const detailNote =
                      idx === 1
                        ? route.road === null
                          ? "Road classifications unavailable for part of this route."
                          : `Main roads are identified along ${Math.round(route.road * 100)}% of this route.`
                        : idx === 3 && route.longest !== null
                          ? `Longest gap without an open place: ${(route.longest / 1000).toFixed(2)} km.`
                          : idx === 0
                            ? `${route.activity} open shops & eateries at estimated passing time.`
                            : idx === 2
                              ? `${route.help.length} open clinics, hospitals, or police points${route.openFuel ? ` (+${route.openFuel} open fuel hubs)` : ""} nearby.`
                              : idx === 5
                                ? `${route.effectiveTransportCount ?? route.transport} active Metro stations, BMTC stops, or listed-open transit hubs along route.`
                                : idx === 6
                                  ? route.camerasSummary?.mapped
                                    ? `${route.camerasSummary.mapped.count} mapped cameras (${route.camerasSummary.mapped.index}/100) + monitored hubs (${route.camerasSummary.combined?.index ?? route.camerasSummary.mapped.index}/100).`
                                    : "Mapped CCTV & monitored ATM/Police/Metro hubs along this route."
                                  : null;

                    return (
                      <div className="factor-row" key={weights[idx][0]}>
                        <span className="factor-badge">{pos + 1}</span>
                        <div className="factor-text">
                          <strong>{weights[idx][0]}</strong>
                          {detailNote && <p>{detailNote}</p>}
                        </div>
                        <span className={`factor-pts ${maxWeight === 0 ? "muted" : ""}`}>
                          {valueText}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </section>
            </>
          )}

          {tab === "compare" && (
            <>
              <div className="score-hero">
                <div>
                  <h2>Route Comparison</h2>
                  <p>
                    In-depth safety, street activity, and schedule coverage across{" "}
                    {routes.length} distinct {routes.length === 1 ? "route" : "routes"}.
                  </p>
                </div>
              </div>
              <div className="compare-grid">
                {routes.map((x, i) => {
                  const active = x.id === route.id;
                  const xScore =
                    x.score ?? Math.round((x.raw / (x.maxPoints || 100)) * 100);
                  const isBest = xScore === bestScore && routes.length > 1;
                  return (
                    <section
                      key={x.id}
                      className={`compare-card ${active ? "active" : ""}`}
                    >
                      <div className="compare-head">
                        <div>
                          <h4>
                            Route {String.fromCharCode(65 + i)} ·{" "}
                            {Math.ceil(x.time / 60)} min
                          </h4>
                          <small style={{ color: "#94a3b8" }}>
                            {(x.distance / 1000).toFixed(2)} km ·{" "}
                            {x.id.replace("_", " ")} · Arrive{" "}
                            {clock(x.start + x.time * 1000)} IST
                          </small>
                        </div>
                        {isBest && (
                          <span className="compare-pill">Safer night pick</span>
                        )}
                      </div>
                      <dl className="compare-metrics">
                        <div>
                          <dt>Night Activity</dt>
                          <dd>{x.score === null ? `Partial (${xScore})` : `${x.score} / 100`}</dd>
                        </div>
                        <div>
                          <dt>Open shops</dt>
                          <dd>{x.activity} open</dd>
                        </div>
                        <div>
                          <dt>Help points</dt>
                          <dd>{x.help.length} open</dd>
                        </div>
                        <div>
                          <dt>Transport</dt>
                          <dd>{x.transport} open</dd>
                        </div>
                        <div>
                          <dt>Longest dark gap</dt>
                          <dd>
                            {x.longest !== null
                              ? `${(x.longest / 1000).toFixed(2)} km`
                              : "Unknown"}
                          </dd>
                        </div>
                        <div>
                          <dt>Main roads</dt>
                          <dd>
                            {x.road !== null
                              ? `${Math.round(x.road * 100)}%`
                              : "Unknown"}
                          </dd>
                        </div>
                        <div>
                          <dt>Turns</dt>
                          <dd>{x.turns ?? "Unknown"}</dd>
                        </div>
                        <div>
                          <dt>Known hours</dt>
                          <dd>
                            {x.known.length} / {x.places.length}
                          </dd>
                        </div>
                      </dl>
                      <button
                        type="button"
                        className="insights-btn"
                        aria-pressed={active}
                        onClick={() => onSelectRoute(x.id)}
                      >
                        {active ? "Selected on map" : `Switch to Route ${String.fromCharCode(65 + i)}`}
                      </button>
                    </section>
                  );
                })}
              </div>
            </>
          )}

          {tab === "cctv" && (
            <>
              <div className="score-hero">
                <div>
                  <h2>Surveillance &amp; Camera Points</h2>
                  <p>
                    {camState.loading
                      ? "Scanning mapped CCTV cameras within 60 m of this route…"
                      : camState.error
                        ? camState.error
                        : `Source: ${camState.data?.source || "OpenStreetMap"} · Unverified live status`}
                  </p>
                </div>
                {activeCamData && (
                  <div className="score-ring">
                    <svg viewBox="0 0 42 42" aria-hidden="true">
                      <circle cx="21" cy="21" r="17" />
                      <circle
                        cx="21"
                        cy="21"
                        r="17"
                        pathLength="100"
                        strokeDasharray={`${activeCamData.index} 100`}
                        style={{ stroke: "#22d3ee" }}
                      />
                    </svg>
                    <b>
                      {activeCamData.index}
                      <small>/ 100</small>
                    </b>
                  </div>
                )}
              </div>

              <RoughRouteCameraMap
                route={route}
                cameras={camState.data?.combined?.cameras || []}
                showProxy={includeProxies}
              />

              {activeCamData && (
                <section className="cctv-weights-card">
                  <div className="cctv-weights-head">
                    <span>CAMERA POINTS · WEIGHED TWO WAYS</span>
                    <strong>NEW</strong>
                  </div>
                  <div className="cctv-meter-row">
                    <div className="cctv-meter-labels">
                      <span>
                        How many{" "}
                        <small>{activeCamData.count} along this route</small>
                      </span>
                      <strong>60%</strong>
                    </div>
                    <div className="cctv-bar-track">
                      <div
                        className="cctv-bar-fill"
                        style={{ width: `${Math.round(activeCamData.density * 100)}%` }}
                      />
                    </div>
                  </div>
                  <div className="cctv-meter-row">
                    <div className="cctv-meter-labels">
                      <span>
                        How spread out{" "}
                        <small>
                          {activeCamData.occupied} of {activeCamData.sections} × 500 m sections
                        </small>
                      </span>
                      <strong>40%</strong>
                    </div>
                    <div className="cctv-bar-track">
                      <div
                        className="cctv-bar-fill"
                        style={{ width: `${Math.round(activeCamData.spread * 100)}%` }}
                      />
                    </div>
                  </div>
                </section>
              )}

              <div className="insights-actions-row">
                <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13, color: "#cbd5e1" }}>
                  <input
                    type="checkbox"
                    checked={includeProxies}
                    onChange={(e) => setIncludeProxies(e.target.checked)}
                  />
                  Include likely-monitored hubs (ATMs, Police, Metro, Fuel)
                </label>
                <button
                  type="button"
                  className="insights-btn"
                  aria-pressed={showCamerasOnMap}
                  onClick={onToggleCamerasOnMap}
                >
                  {showCamerasOnMap ? "Hide cameras on main map" : "Show cameras on main map"}
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </dialog>
  );
}
