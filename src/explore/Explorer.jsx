import { streetSections } from "./streetActivity";
import { PlaceSuggestion } from "./PlaceSuggestion";
import { Overview, PlaceList, km, metrics } from "./Overview";
import { placeGroups } from "./discovery";
import { browserCoordinate } from "./geometry";
import {
  ArrowUpRight,
  Bike,
  Camera,
  CarFront,
  Footprints,
  GitCompareArrows,
  ShieldCheck,
} from "lucide-react";
import RouteInsightsModal from "./RouteInsightsModal";
import { Community, ReportInfo, useReports } from "./Community";
import BusinessDiscovery from "./BusinessDiscovery";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { DateTime } from "luxon";
import Search from "./Search";
import Atlas from "./Atlas";
import {
  apiKey,
  candidates,
  corridor,
  customCandidate,
  detail,
  reverse,
} from "./api";
import { analyse, zone } from "./analysis";
import {
  discoverGooglePlacesAlongRoute,
  enrichUnmatchedWithSearchText,
  mergeGoogleIntoPlaces,
} from "./googlePlaces";
import {
  fetchCatalogAlongRoute,
  mergeCatalogPlaces,
} from "./supabaseCatalog";
import { fetchLocalOvertureAlongRoute } from "./overtureTiles";

import { PlaceInfo } from "./Results";
import "./explore.css";
export default function Explorer({ user, login }) {
  const community = useReports();
  useEffect(() => {
    community.mark(null);
    community.pick(false);
  }, [user?.id]);
  const [from, setFrom] = useState({ label: "" }),
    [to, setTo] = useState({ label: "" }),
    [mode, setMode] = useState("walk"),
    [date, setDate] = useState(() =>
      DateTime.now().setZone(zone).toFormat("yyyy-MM-dd'T'HH:mm"),
    );
  const [routes, setRoutes] = useState([]),
    [selected, select] = useState(""),
    [place, pick] = useState(""),
    [filters, filter] = useState(placeGroups.map((g) => g[0])),
    [alternatives, toggle] = useState(true),
    [message, note] = useState(""),
    [busy, work] = useState(false),
    [drawer, expand] = useState(true);
  const [suggesting, setSuggesting] = useState(false);
  const [width, setWidth] = useState(300),
    [position, setPosition] = useState(null),
    [geo, setGeo] = useState(""),
    [segment, setSegment] = useState(null),
    [pages, setPages] = useState(6);
  const googleEnricher = useRef(null);
  const [discovery, openDiscovery] = useState(null);
  const [insightsTab, setInsightsTab] = useState(null);
  const [showCameras, setShowCameras] = useState(false);
  const [routeCameras, setRouteCameras] = useState([]);
  const [customVias, setCustomVias] = useState([]);
  const [pickingVia, setPickingVia] = useState(false);
  const controller = useRef(null),
    locateId = useRef(0),
    reverseRequest = useRef(null);
  function invalidate(cancelLocation = true) {
    setSegment(null);
    openDiscovery(null);
    setInsightsTab(null);
    setRouteCameras([]);
    setCustomVias([]);
    setPickingVia(false);
    controller.current?.abort();
    googleEnricher.current?.abort();
    if (cancelLocation) {
      locateId.current++;
      reverseRequest.current?.abort();
      setGeo("");
    }
    work(false);
    setRoutes([]);
    pick("");
    note("");
  }
  useEffect(
    () => () => {
      controller.current?.abort();
      googleEnricher.current?.abort();
      locateId.current++;
      reverseRequest.current?.abort();
    },
    [],
  );
  async function scoreCandidate(r, nextWidth, nextPages, start, signal) {
    const [catalogRows, localOvertureRows] = await Promise.all([
      fetchCatalogAlongRoute(r, nextWidth, signal).catch(() => []),
      fetchLocalOvertureAlongRoute(r, nextWidth, signal).catch(() => []),
    ]);
    const catalogPlaces = mergeCatalogPlaces(catalogRows, localOvertureRows);

    const [osmData, googleRaw] = await Promise.all([
      corridor(r, signal, nextWidth, nextPages),
      discoverGooglePlacesAlongRoute(r, nextWidth, signal).catch(() => []),
    ]);
    const basePlaces = mergeCatalogPlaces(osmData.places, catalogPlaces);
    const mergedPlaces = mergeGoogleIntoPlaces(
      basePlaces,
      googleRaw,
      r,
      nextWidth,
    ).filter((p) => p.metres <= nextWidth);
    return analyse(r, { ...osmData, places: mergedPlaces }, start);
  }

  function startBackgroundEnrichment(routeList) {
    const ge = new AbortController();
    googleEnricher.current = ge;
    const uniquePlaces = [
      ...new Map(
        routeList.flatMap((r) => r.places).map((p) => [p.id, p]),
      ).values(),
    ];
    void enrichUnmatchedWithSearchText(uniquePlaces, ge.signal, (updates) => {
      if (ge.signal.aborted || !updates.size) return;
      setRoutes((current) =>
        current.map((r) => {
          if (!r.places.some((p) => updates.has(p.id))) return r;
          const updatedPlaces = r.places.map((p) =>
            updates.has(p.id) ? { ...p, googleData: updates.get(p.id) } : p,
          );
          return analyse(
            r,
            {
              places: updatedPlaces,
              failed: r.failed,
              unavailable: r.unavailable,
              issues: r.issues,
              coverage: r.coverage,
            },
            r.start,
          );
        }),
      );
    });
  }

  async function addCustomVia(coords) {
    if (!from.coords || !to.coords) return;
    const nextVias = [...customVias.slice(-2), coords];
    setCustomVias(nextVias);
    setPickingVia(false);
    controller.current?.abort();
    googleEnricher.current?.abort();
    const c = new AbortController();
    controller.current = c;
    work(true);
    note("Routing through your chosen road…");
    try {
      const start = DateTime.fromISO(date, { zone }).toMillis();
      if (!Number.isFinite(start)) throw Error("Choose a valid departure time.");
      const raw = await customCandidate(
        from.coords,
        nextVias,
        to.coords,
        mode,
        c.signal,
      );
      const analysed = await scoreCandidate(raw, width, pages, start, c.signal);
      c.signal.throwIfAborted();
      setRoutes((current) => {
        const withoutOld = current.filter((x) => x.id !== "custom_path");
        const next = [...withoutOld, analysed];
        startBackgroundEnrichment([analysed]);
        return next;
      });
      select("custom_path");
      note("Custom road route added and scored.");
    } catch (e) {
      if (!c.signal.aborted) note(e.message || "Could not route through that road.");
    } finally {
      if (!c.signal.aborted) work(false);
    }
  }

  async function compare(
    e,
    nextMode = mode,
    nextWidth = width,
    nextPages = pages,
  ) {
    e?.preventDefault();
    setSegment(null);
    openDiscovery(null);
    setCustomVias([]);
    setPickingVia(false);
    controller.current?.abort();
    googleEnricher.current?.abort();
    const c = new AbortController();
    controller.current = c;
    work(true);
    pick("");
    setRoutes([]);
    note("Finding distinct routes…");
    try {
      const start = DateTime.fromISO(date, { zone }).toMillis();
      if (!Number.isFinite(start))
        throw Error("Choose a valid departure time.");
      const a = from,
        b = to;
      if (!a.coords || !b.coords) throw Error("Select both addresses first.");
      const result = await candidates(a.coords, b.coords, nextMode, c.signal),
        out = [];
      for (const [i, r] of result.routes.entries()) {
        note(
          "Checking OSM & Google Maps places along route " +
            (i + 1) +
            " of " +
            result.routes.length +
            "…",
        );
        const analysed = await scoreCandidate(
          r,
          nextWidth,
          nextPages,
          start,
          c.signal,
        );
        out.push(analysed);
        c.signal.throwIfAborted();
        setRoutes((current) => [...current, analysed]);
        if (i === 0) select(out[0].id);
      }
      c.signal.throwIfAborted();

      note(
        (out.length === 1
          ? "One distinct route returned."
          : "Compare " + out.length + " distinct routes.") +
          (result.failed ? " Some routing requests failed." : ""),
      );

      startBackgroundEnrichment(out);
    } catch (e) {
      if (!c.signal.aborted) note(e.message || "Comparison failed. Try again.");
    } finally {
      if (!c.signal.aborted) work(false);
    }
  }
  function locate() {
    reverseRequest.current?.abort();
    const id = ++locateId.current;
    setGeo("Finding your location…");
    const failed = () => {
      if (id === locateId.current)
        setGeo(
          "We couldn't access your current location. Enter your starting point instead.",
        );
    };
    if (!window.isSecureContext || !navigator.geolocation) {
      failed();
      return;
    }
    navigator.geolocation.getCurrentPosition(
      async (result) => {
        if (id !== locateId.current) return;
        const coords = browserCoordinate(result.coords);
        if (!coords) {
          failed();
          return;
        }
        controller.current?.abort();
        setRoutes([]);
        work(false);
        pick("");
        setPosition({
          coords,
          accuracy: result.coords.accuracy,
          timestamp: result.timestamp,
        });
        setFrom({ label: "Your current location", coords });
        setGeo("");
        try {
          const request = new AbortController();
          reverseRequest.current = request;
          const label = await reverse(coords, request.signal);
          if (id === locateId.current && label) setFrom({ label, coords });
        } catch {
          /* The coordinate remains usable. */
        }
      },
      failed,
      { enableHighAccuracy: true, maximumAge: 30000, timeout: 12000 },
    );
  }
  useEffect(() => {
    locate();
  }, []);
  const r = routes.find((x) => x.id === selected),
    poi = r?.places.find((p) => p.id === place);
  const sections = useMemo(() => streetSections(r), [r]);
  useEffect(() => {
    if (
      !poi?.p.place_id ||
      poi.schedule ||
      poi.detailsChecked ||
      poi.detailFailed
    )
      return;
    const c = new AbortController();
    async function enrich() {
      let extra,
        failed = false;
      try {
        extra = await detail(poi.p.place_id, c.signal);
      } catch {
        failed = true;
      }
      if (c.signal.aborted) return;
      setRoutes((current) =>
        current.map((route) => {
          if (route.id !== selected) return route;
          const places = route.places.map((p) =>
            p.id === poi.id
              ? {
                  ...p,
                  p: { ...p.p, ...extra },
                  detailsChecked: true,
                  detailFailed: failed,
                }
              : p,
          );
          return analyse(route, { ...route, places }, route.start);
        }),
      );
    }
    enrich();
    return () => c.abort();
  }, [poi, selected]);
  return (
    <main className="explore-app">
      <button
        className="drawer-toggle"
        aria-expanded={drawer}
        onClick={() => expand(!drawer)}
      >
        {drawer ? "Hide journey panel" : "Plan & compare routes"}
      </button>
      <aside className={drawer ? "journey" : "journey collapsed"}>
        <div className="kicker">WAYORA / EXPLORE</div>
        <h1>Plan your journey.</h1>
        <p>Compare street activity along routes in India.</p>
        <form onSubmit={compare}>
          <Search
            label="From"
            value={from}
            change={(v) => {
              invalidate();
              setFrom(v);
            }}
          />
          {position && from.coords === position.coords && (
            <button
              className="locate"
              type="button"
              onClick={() => {
                invalidate();
                setFrom({ label: "" });
                document
                  .querySelector(".journey input[role=combobox]")
                  ?.focus();
              }}
            >
              Change starting point
            </button>
          )}
          <button type="button" className="locate" onClick={locate}>
            Use my current location
          </button>
          {position && (
            <button
              type="button"
              className="locate"
              onClick={() => {
                const isOrigin = from.coords === position.coords;
                locateId.current++;
                reverseRequest.current?.abort();
                setGeo("");
                setPosition(null);
                if (isOrigin) {
                  invalidate();
                  setFrom({ label: "" });
                }
              }}
            >
              Clear current location
            </button>
          )}
          <Search
            label="To"
            value={to}
            bias={from.coords}
            change={(v) => {
              invalidate(false);
              setTo(v);
            }}
          />
          {geo && (
            <p role="status">
              {geo}{" "}
              {geo.startsWith("We") && (
                <button type="button" onClick={locate}>
                  Try again
                </button>
              )}
            </p>
          )}{" "}
          <label>
            Place coverage
            <select
              value={width}
              onChange={(e) => {
                const w = +e.target.value;
                invalidate();
                setWidth(w);
                setPages(6);
                if (from.coords && to.coords) compare(null, mode, w, 6);
              }}
            >
              <option value="150">150 m · Close (fastest)</option>
              <option value="300">300 m · Standard</option>
              <option value="500">500 m · Expanded (slower)</option>
            </select>
          </label>
          <small>
            Distance from route for place discovery. Narrower = faster &amp; more
            accurate. Each option now fetches up to 6 pages of 500 places per
            segment.
          </small>
          <fieldset className="travel-modes">
            <legend>Travel mode</legend>
            {[
              ["bicycle", "Cycle", Bike],
              ["drive", "Car", CarFront],
              ["walk", "Walk", Footprints],
            ].map(([value, label, Icon]) => (
              <button
                key={value}
                type="button"
                aria-pressed={mode === value}
                onClick={() => {
                  if (mode === value) return;
                  invalidate();
                  setMode(value);
                  if (from.coords && to.coords) compare(null, value);
                }}
              >
                <Icon aria-hidden="true" size={23} />
                {label}
              </button>
            ))}
          </fieldset>
          <label>
            Departure · India Standard Time
            <input
              type="datetime-local"
              required
              value={date}
              onChange={(e) => {
                invalidate();
                setDate(e.target.value);
              }}
            />
          </label>
          <button
            className="primary"
            disabled={busy || !apiKey || !from.coords || !to.coords}
          >
            {busy ? "Comparing…" : "Compare routes"}
          </button>
        </form>
        <p role="status">
          {apiKey
            ? message
            : "Geoapify key missing. Configure VITE_GEOAPIFY_API_KEY."}
        </p>
        {routes.map((x, i) => {
          const m = metrics(x).values;
          return (
            <button
              className="route-card"
              aria-pressed={selected === x.id}
              key={x.id}
              onClick={() => {
                setSegment(null);
                select(x.id);
                pick("");
              }}
            >
              <strong>
                Route {String.fromCharCode(65 + i)} · {Math.ceil(x.time / 60)}{" "}
                min
              </strong>
              <span>
                {(x.distance / 1000).toFixed(2)} km · {x.id.replace("_", " ")}
                {x.time === Math.min(...routes.map((y) => y.time))
                  ? " · Fastest"
                  : ""}
                {routes.length > 1 &&
                (x.score ?? Math.round((x.raw / (x.maxPoints || 90)) * 100)) ===
                  Math.max(
                    ...routes.map(
                      (y) => y.score ?? Math.round((y.raw / (y.maxPoints || 90)) * 100),
                    ),
                  )
                  ? " · Higher activity"
                  : ""}
              </span>
              <span>
                {x.score === null
                  ? `Partial · ${Math.round((x.raw / 90) * 100)}–${Math.ceil(((x.raw + 90 - x.possible) / 90) * 100)}/100`
                  : x.score + "/100 activity"}{" "}
                · {x.known.length}/{x.places.length} known hours
              </span>
              <span className="route-comparison">
                {m[0]} open shops · {m[1]} major roads
                <br />
                {m[3]} gap · {m[4]} turns
              </span>
              <meter
                aria-label="Travel time relative to longest option"
                min={0}
                max={Math.max(1, ...routes.map((y) => y.time))}
                value={x.time}
              />
            </button>
          );
        })}
        {r && (
          <>
            <div className="insights-trigger-grid">
              <button
                type="button"
                className="insights-trigger-btn"
                onClick={() => setInsightsTab("score")}
              >
                <span>
                  <strong>
                    <ShieldCheck size={14} style={{ verticalAlign: "-2px", marginRight: 5 }} />
                    Night Activity Score · {r.score ?? "Partial"}
                  </strong>
                  <small>What goes into this score &amp; travel-mode weights</small>
                </span>
                <ArrowUpRight size={17} aria-hidden="true" />
              </button>
              <button
                type="button"
                className="insights-trigger-btn"
                onClick={() => setInsightsTab("compare")}
              >
                <span>
                  <strong>
                    <GitCompareArrows size={14} style={{ verticalAlign: "-2px", marginRight: 5 }} />
                    Compare {routes.length} {routes.length === 1 ? "route" : "routes"} in depth
                  </strong>
                  <small>Side-by-side shops, gaps, roads &amp; safety factors</small>
                </span>
                <ArrowUpRight size={17} aria-hidden="true" />
              </button>
              <button
                type="button"
                className="insights-trigger-btn cctv"
                onClick={() => setInsightsTab("cctv")}
              >
                <span>
                  <strong>
                    <Camera size={14} style={{ verticalAlign: "-2px", marginRight: 5 }} />
                    CCTV surveillance spots
                  </strong>
                  <small>Route camera map &amp; 500 m spread indicator</small>
                </span>
                <ArrowUpRight size={17} aria-hidden="true" />
              </button>
            </div>
            <details>
              <summary>Nearby places</summary>
              <p>
                Google Maps information near selected sections of your journey.
              </p>
              <button
                className="secondary"
                onClick={() => openDiscovery({ routeId: r.id })}
              >
                Explore places around route
              </button>
            </details>
            <Overview
              r={r}
              reports={community.reports}
              sections={sections}
              comparison={routes.find((route) => route.id !== r.id)}
              onSegment={setSegment}
            />{" "}
            {pages < 6 && r.coverage?.some((g) => g.state === "limited") && (
              <p>
                More places may be available.{" "}
                <button
                  className="secondary"
                  onClick={() => {
                    setPages(6);
                    compare(null, mode, width, 6);
                  }}
                >
                  Expand discovery
                </button>
              </p>
            )}
          </>
        )}
        {r && (
          <PlaceList
            r={r}
            choose={(id) => {
              community.select(null);
              pick(id);
            }}
          />
        )}{" "}
        <label>
          <input
            type="checkbox"
            checked={alternatives}
            onChange={(e) => toggle(e.target.checked)}
          />
          Alternative routes · coral
        </label>
        <PlaceSuggestion
          user={user}
          login={login}
          map={community}
          active={suggesting && !!user}
          start={() => {
            setSuggesting(true);
            community.mark(null);
            community.pick(true);
          }}
          finish={() => {
            setSuggesting(false);
            community.mark(null);
            community.pick(false);
          }}
        />{" "}
        <Community
          key={user?.id || "guest"}
          map={community}
          route={r}
          user={user}
          login={login}
        />
        <p className="fine">
          Fewer listed indicators can reflect missing data. The estimate does
          not measure personal safety.
        </p>
      </aside>
      <div className="mapspace">
        <Atlas
          community={community}
          sections={sections}
          user={user}
          login={login}
          position={position}
          segment={segment}
          closeSegment={() => setSegment(null)}
          changeOrigin={(coords) => {
            invalidate();
            setFrom({ label: "Map-selected origin", coords });
          }}
          routes={routes}
          selected={selected}
          choose={(id) => {
            setSegment(null);
            select(id);
            pick("");
          }}
          onPlace={(id) => {
            community.select(null);
            pick(id);
          }}
          origin={from.coords}
          filters={filters}
          filter={filter}
          alternatives={alternatives}
          corridorWidth={width}
          routeCameras={routeCameras}
          showCameras={showCameras}
          onToggleCameras={() => setShowCameras((v) => !v)}
          onOpenCctv={() => setInsightsTab("cctv")}
          customVias={customVias}
          pickingVia={pickingVia}
          onTogglePickVia={() => {
            community.pick(false);
            setPickingVia((v) => !v);
          }}
          onPickVia={addCustomVia}
          onClearVias={() => {
            setCustomVias([]);
            setPickingVia(false);
            setRoutes((current) => {
              const next = current.filter((x) => x.id !== "custom_path");
              if (selected === "custom_path" && next[0]) select(next[0].id);
              note(
                next.length <= 1
                  ? next.length === 1
                    ? "One distinct route returned."
                    : ""
                  : "Compare " + next.length + " distinct routes.",
              );
              return next;
            });
          }}
        />
        {community.selected && (
          <ReportInfo
            r={community.selected}
            close={() => community.select(null)}
          />
        )}
        {poi && !community.selected && (
          <PlaceInfo
            findBusiness={() => openDiscovery({ routeId: r.id, poi })}
            p={poi}
            close={() => pick("")}
          />
        )}
      </div>
      {r && discovery?.routeId === r.id && (
        <BusinessDiscovery
          route={r}
          poi={discovery.poi}
          close={() => openDiscovery(null)}
        />
      )}
      <RouteInsightsModal
        openTab={insightsTab}
        onClose={() => setInsightsTab(null)}
        route={r}
        routes={routes}
        onSelectRoute={(id) => {
          setSegment(null);
          select(id);
          pick("");
        }}
        showCamerasOnMap={showCameras}
        onToggleCamerasOnMap={() => setShowCameras((v) => !v)}
        onCamerasLoaded={(data) => setRouteCameras(data?.mapped?.cameras || [])}
      />
    </main>
  );
}
