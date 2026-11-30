import { streetSections } from "./streetActivity";
import { PlaceSuggestion } from "./PlaceSuggestion";
import { Overview, PlaceList, km, metrics } from "./Overview";
import { placeGroups } from "./discovery";
import { browserCoordinate } from "./geometry";
import {
  ArrowUpDown,
  ArrowUpRight,
  Bike,
  Camera,
  CarFront,
  Footprints,
  GitCompareArrows,
  LocateFixed,
  Navigation,
  ShieldCheck,
} from "lucide-react";
import along from "@turf/along";
import RouteInsightsModal from "./RouteInsightsModal";
import { DeparturePicker } from "./DeparturePicker";
import { LiveNavHUD } from "./LiveNavHUD";
import {
  computeNavProgress,
  formatNavDistance,
  haversineMetres,
  normalizeNavSteps,
  smoothGpsSample,
} from "./navigation";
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
const DEFAULT_POPULAR_DESTINATIONS = [
  {
    label: "Indiranagar Metro Station, Bengaluru, KA, India",
    coords: [77.6384, 12.9784],
    tag: "Transit & high evening activity",
    searches: 1,
  },
  {
    label: "Kempegowda Bus Station (Majestic), Bengaluru, KA, India",
    coords: [77.5714, 12.9774],
    tag: "Central bus & metro hub",
    searches: 1,
  },
  {
    label: "Koramangala 4th Block, Bengaluru, KA, India",
    coords: [77.6245, 12.9352],
    tag: "Commercial dining & shops",
    searches: 1,
  },
  {
    label: "MG Road Metro Station, Bengaluru, KA, India",
    coords: [77.6066, 12.9756],
    tag: "Central boulevard",
    searches: 1,
  },
  {
    label: "Whitefield ITPL Main Road, Bengaluru, KA, India",
    coords: [77.7369, 12.9854],
    tag: "Tech corridor",
    searches: 1,
  },
  {
    label: "Electronic City Phase 1, Bengaluru, KA, India",
    coords: [77.6602, 12.8452],
    tag: "Southern tech hub",
    searches: 1,
  },
];

function loadPopularDestinations() {
  try {
    const raw = JSON.parse(localStorage.getItem("wayora_dest_counts_v1") || "[]");
    if (!Array.isArray(raw) || !raw.length) return DEFAULT_POPULAR_DESTINATIONS;
    const byLabel = new Map(DEFAULT_POPULAR_DESTINATIONS.map((d) => [d.label, { ...d }]));
    for (const item of raw) {
      if (!item?.label || !Array.isArray(item?.coords)) continue;
      const existing = byLabel.get(item.label);
      byLabel.set(item.label, {
        ...existing,
        ...item,
        searches: Math.max(item.searches || 1, existing?.searches || 1),
      });
    }
    return [...byLabel.values()].sort((a, b) => (b.searches || 1) - (a.searches || 1));
  } catch {
    return DEFAULT_POPULAR_DESTINATIONS;
  }
}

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
  const [popularDestinations, setPopularDestinations] = useState(loadPopularDestinations);
  function recordDestination(item) {
    if (!item?.label || !item?.coords) return;
    setPopularDestinations((curr) => {
      const idx = curr.findIndex((x) => x.label === item.label);
      const next =
        idx >= 0
          ? curr.map((x, i) =>
              i === idx ? { ...x, searches: (x.searches || 1) + 1 } : x,
            )
          : [{ label: item.label, coords: item.coords, searches: 2 }, ...curr];
      const sorted = [...next]
        .sort((a, b) => (b.searches || 1) - (a.searches || 1))
        .slice(0, 12);
      try {
        localStorage.setItem("wayora_dest_counts_v1", JSON.stringify(sorted));
      } catch {
        // ignore storage limits
      }
      return sorted;
    });
  }
  const [routes, setRoutes] = useState([]),
    [selected, select] = useState(""),
    [place, pick] = useState(""),
    [selectedMapPoi, setSelectedMapPoi] = useState(null),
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
  const [navActive, setNavActive] = useState(false),
    [navFollow, setNavFollow] = useState(true),
    [navGps, setNavGps] = useState(null),
    [navVoice, setNavVoice] = useState(true),
    [navGpsError, setNavGpsError] = useState(false),
    [navRerouting, setNavRerouting] = useState(false),
    [simActive, setSimActive] = useState(false),
    [simPlaying, setSimPlaying] = useState(false),
    [simDistanceKm, setSimDistanceKm] = useState(0);
  const controller = useRef(null),
    locateId = useRef(0),
    locateWatchRef = useRef(null),
    locateTimerRef = useRef(null),
    reverseRequest = useRef(null),
    rerouteAbortRef = useRef(null),
    offRouteStreakRef = useRef(0),
    rerouteCooldownRef = useRef(0),
    lastSpokenStepRef = useRef("");
  function stopNavigation() {
    rerouteAbortRef.current?.abort();
    if (typeof window !== "undefined" && window.speechSynthesis) {
      window.speechSynthesis.cancel();
    }
    setNavActive(false);
    setSimActive(false);
    setSimPlaying(false);
    setNavRerouting(false);
    setNavFollow(true);
    offRouteStreakRef.current = 0;
  }
  function invalidate(cancelLocation = true) {
    stopNavigation();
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
      if (locateWatchRef.current !== null && navigator.geolocation) {
        navigator.geolocation.clearWatch(locateWatchRef.current);
        locateWatchRef.current = null;
      }
      clearTimeout(locateTimerRef.current);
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
      rerouteAbortRef.current?.abort();
      locateId.current++;
      if (locateWatchRef.current !== null && navigator.geolocation) {
        navigator.geolocation.clearWatch(locateWatchRef.current);
      }
      clearTimeout(locateTimerRef.current);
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
    const allMerged = mergeGoogleIntoPlaces(
      basePlaces,
      googleRaw,
      r,
      nextWidth,
    ).filter((p) => p.metres <= nextWidth);
    // Keep very long routes (20-45 km) responsive while preserving every critical/help/open indicator
    let mergedPlaces = allMerged;
    if (allMerged.length > 3000) {
      const keep = [];
      const extra = [];
      for (const p of allMerged) {
        if (
          ["support", "hospital", "clinic", "transport", "fuel"].includes(p.group) ||
          p.googleData?.openNow === true ||
          p.p?.opening_hours
        ) {
          keep.push(p);
        } else {
          extra.push(p);
        }
      }
      const remSlots = Math.max(400, 3000 - keep.length);
      const step = Math.max(1, Math.ceil(extra.length / remSlots));
      mergedPlaces = [...keep, ...extra.filter((_, i) => i % step === 0).slice(0, remSlots)];
    }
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
      const result = await candidates(a.coords, b.coords, nextMode, c.signal);
      const out = new Array(result.routes.length);
      let completedCount = 0;

      // Score routes in bounded parallel pairs so Route A displays immediately and overall wait drops ~2x
      for (let i = 0; i < result.routes.length; i += 2) {
        const pair = result.routes.slice(i, i + 2);
        note(
          "Checking OSM & Google Maps places along routes " +
            (i + 1) +
            (pair.length > 1 ? "–" + (i + pair.length) : "") +
            " of " +
            result.routes.length +
            "…",
        );
        await Promise.all(
          pair.map(async (r, offset) => {
            const idx = i + offset;
            const analysed = await scoreCandidate(
              r,
              nextWidth,
              nextPages,
              start,
              c.signal,
            );
            c.signal.throwIfAborted();
            out[idx] = analysed;
            completedCount += 1;
            setRoutes(out.filter(Boolean));
            if (completedCount === 1 || idx === 0) select(analysed.id);
          }),
        );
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
    if (locateWatchRef.current !== null && navigator.geolocation) {
      navigator.geolocation.clearWatch(locateWatchRef.current);
      locateWatchRef.current = null;
    }
    clearTimeout(locateTimerRef.current);
    const id = ++locateId.current;
    setGeo("Locking high-precision GPS…");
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

    let bestFix = null;
    let appliedInitial = false;
    let reverseDone = false;

    const finishBurst = () => {
      if (locateWatchRef.current !== null && navigator.geolocation) {
        navigator.geolocation.clearWatch(locateWatchRef.current);
        locateWatchRef.current = null;
      }
      clearTimeout(locateTimerRef.current);
    };

    const applyFix = async (result) => {
      if (id !== locateId.current) return;
      const coords = browserCoordinate(result.coords);
      if (!coords) {
        if (!bestFix) failed();
        return;
      }
      const acc = result.coords.accuracy || 50;
      if (bestFix && acc > bestFix.accuracy * 1.4 && acc > 25) return;
      bestFix = {
        coords,
        accuracy: acc,
        timestamp: result.timestamp,
      };
      if (!appliedInitial) {
        appliedInitial = true;
        controller.current?.abort();
        setRoutes([]);
        work(false);
        pick("");
      }
      setPosition(bestFix);
      setFrom((curr) => ({
        label: curr.coords ? curr.label : "Your current location",
        coords,
      }));
      setGeo(
        acc <= 20
          ? `GPS locked (±${Math.round(acc)} m)`
          : `Refining GPS (±${Math.round(acc)} m)…`,
      );
      if (acc <= 18) {
        finishBurst();
        setGeo("");
      }
      if (!reverseDone || acc <= 20) {
        reverseDone = true;
        try {
          reverseRequest.current?.abort();
          const request = new AbortController();
          reverseRequest.current = request;
          const label = await reverse(coords, request.signal);
          if (id === locateId.current && label) setFrom({ label, coords });
        } catch {
          /* Coordinate remains usable. */
        }
      }
    };

    locateWatchRef.current = navigator.geolocation.watchPosition(
      applyFix,
      () => {
        if (!bestFix) failed();
        finishBurst();
      },
      { enableHighAccuracy: true, maximumAge: 0, timeout: 10000 },
    );
    locateTimerRef.current = setTimeout(() => {
      finishBurst();
      if (id === locateId.current && bestFix) setGeo("");
    }, 4500);
  }
  useEffect(() => {
    locate();
  }, []);
  const r = routes.find((x) => x.id === selected),
    poi = r?.places.find((p) => p.id === place);
  const sections = useMemo(() => streetSections(r), [r]);
  const navSteps = useMemo(() => (r ? normalizeNavSteps(r) : []), [r]);

  const simCoords = useMemo(() => {
    if (!simActive || !r?.line) return null;
    try {
      const pt = along(r.line, Math.min(r.km || 0.01, simDistanceKm));
      return pt?.geometry?.coordinates || null;
    } catch {
      return null;
    }
  }, [simActive, simDistanceKm, r]);

  const activeNavSample = simActive && simCoords
    ? { coords: simCoords, accuracy: 6, heading: null, speed: mode === "walk" ? 1.4 : mode === "bicycle" ? 4.8 : 9.2 }
    : navGps;

  const navProgress = useMemo(() => {
    if (!navActive || !r || !activeNavSample?.coords) return null;
    return computeNavProgress({
      route: r,
      steps: navSteps,
      coords: activeNavSample.coords,
      accuracy: activeNavSample.accuracy,
      rawHeading: activeNavSample.heading,
      speedMs: activeNavSample.speed,
    });
  }, [navActive, r, navSteps, activeNavSample]);

  function startNavigation(targetRoute = r) {
    if (!targetRoute) return;
    if (targetRoute.id !== selected) select(targetRoute.id);
    setSegment(null);
    openDiscovery(null);
    setInsightsTab(null);
    pick("");
    setPickingVia(false);
    offRouteStreakRef.current = 0;
    lastSpokenStepRef.current = "";
    setSimActive(false);
    setSimPlaying(false);
    setSimDistanceKm(0);
    setNavFollow(true);
    setNavGpsError(false);
    const useLiveSeed =
      position?.coords &&
      haversineMetres(position.coords, targetRoute.line.coordinates[0]) <= 2000;
    const seedCoords = useLiveSeed
      ? position.coords
      : targetRoute.line.coordinates[0];
    setNavGps({
      coords: seedCoords,
      accuracy: useLiveSeed ? position?.accuracy || 12 : 8,
      heading: null,
      speed: null,
      timestamp: Date.now(),
      remotePreview: !useLiveSeed,
    });
    setNavActive(true);
    if (typeof window !== "undefined" && window.innerWidth <= 760) {
      expand(false);
    }
  }

  function swapEndpoints() {
    if (!from.label && !to.label && !from.coords && !to.coords) return;
    const prevFrom = from;
    const prevTo = to;
    invalidate(false);
    setFrom(prevTo);
    setTo(prevFrom);
  }

  function applyDeparturePreset(targetDt) {
    invalidate(false);
    setDate(targetDt.setZone(zone).toFormat("yyyy-MM-dd'T'HH:mm"));
  }

  // High-frequency GPS tracking while live navigation is active
  useEffect(() => {
    if (!navActive || simActive) return;
    if (!window.isSecureContext || !navigator.geolocation) {
      setNavGpsError(true);
      return;
    }
    const watchId = navigator.geolocation.watchPosition(
      (res) => {
        const rawCoords = browserCoordinate(res.coords);
        if (!rawCoords) return;
        setNavGpsError(false);
        setNavGps((prev) => {
          const next = smoothGpsSample(
            prev,
            rawCoords,
            res.coords.accuracy,
            res.coords.heading,
            res.coords.speed,
            res.timestamp,
          );
          if (next) {
            setPosition({
              coords: next.coords,
              accuracy: next.accuracy,
              timestamp: next.timestamp,
            });
          }
          if (
            prev?.remotePreview &&
            r?.line?.coordinates?.[0] &&
            haversineMetres(rawCoords, r.line.coordinates[0]) > 5000
          ) {
            return prev;
          }
          return next;
        });
      },
      () => setNavGpsError(true),
      { enableHighAccuracy: true, maximumAge: 500, timeout: 10000 },
    );
    return () => navigator.geolocation.clearWatch(watchId);
  }, [navActive, simActive]);

  // Simulation playback along selected route (for testing turn-by-turn indoors)
  useEffect(() => {
    if (!navActive || !simActive || !simPlaying || !r) return;
    const stepKmPerTick =
      mode === "walk" ? 0.006 : mode === "bicycle" ? 0.015 : 0.024;
    const totalKm = r.km || 0.1;
    const timer = setInterval(() => {
      setSimDistanceKm((curr) => {
        const next = curr + stepKmPerTick;
        if (next >= totalKm) {
          setSimPlaying(false);
          return totalKm;
        }
        return next;
      });
    }, 300);
    return () => clearInterval(timer);
  }, [navActive, simActive, simPlaying, r, mode]);

  // Automatic off-route rerouting cleanly using customCandidate from current GPS point
  useEffect(() => {
    if (!navActive || simActive || !navProgress || !r || !to.coords) return;
    if (!navProgress.isOffRoute) {
      offRouteStreakRef.current = 0;
      return;
    }
    offRouteStreakRef.current += 1;
    const now = Date.now();
    if (
      offRouteStreakRef.current < 2 ||
      navRerouting ||
      now - rerouteCooldownRef.current < 8000
    )
      return;
    if (haversineMetres(navProgress.rawCoords, to.coords) > 60000) return;

    rerouteCooldownRef.current = now;
    offRouteStreakRef.current = 0;
    rerouteAbortRef.current?.abort();
    const c = new AbortController();
    rerouteAbortRef.current = c;
    setNavRerouting(true);
    (async () => {
      try {
        const startMs = DateTime.fromISO(date, { zone }).toMillis();
        const raw = await customCandidate(
          navProgress.rawCoords,
          [],
          to.coords,
          mode,
          c.signal,
        );
        const rerouted = await scoreCandidate(
          { ...raw, id: r.id },
          width,
          pages,
          Number.isFinite(startMs) ? startMs : Date.now(),
          c.signal,
        );
        c.signal.throwIfAborted();
        setRoutes((curr) =>
          curr.map((item) => (item.id === r.id ? rerouted : item)),
        );
      } catch {
        // Keep current route cleanly on transient failure
      } finally {
        if (!c.signal.aborted) setNavRerouting(false);
      }
    })();
  }, [navActive, simActive, navProgress, r, to.coords, mode, width, pages, date, navRerouting]);

  // Voice maneuver announcements (once per maneuver threshold, never spamming)
  useEffect(() => {
    if (
      !navActive ||
      !navVoice ||
      !navProgress ||
      typeof window === "undefined" ||
      !window.speechSynthesis
    )
      return;
    const bannerStep = navProgress.arrived
      ? navProgress.nextStep || navProgress.activeStep
      : navProgress.nextStep &&
          navProgress.nextStep.index !== navProgress.activeStep?.index
        ? navProgress.nextStep
        : navProgress.activeStep;
    if (!bannerStep) return;

    let cueKey = "";
    let spoken = "";
    if (navProgress.arrived) {
      cueKey = "arrived";
      spoken = "You have arrived at your destination.";
    } else if (navProgress.distanceToNextTurnM <= 45) {
      cueKey = `${bannerStep.index}:now`;
      spoken = bannerStep.instruction;
    } else if (
      navProgress.distanceToNextTurnM <= 180 &&
      navProgress.distanceToNextTurnM >= 90
    ) {
      cueKey = `${bannerStep.index}:approaching`;
      spoken = `In ${formatNavDistance(navProgress.distanceToNextTurnM)}, ${bannerStep.instruction}`;
    }
    if (!cueKey || lastSpokenStepRef.current === cueKey) return;
    lastSpokenStepRef.current = cueKey;
    try {
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(spoken);
      utter.rate = 1.02;
      window.speechSynthesis.speak(utter);
    } catch {
      // ignore speech synthesis restrictions
    }
  }, [navActive, navVoice, navProgress]);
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
        <div className="journey-head">
          <div className="kicker">WAYORA / EXPLORE</div>
        </div>
        <h1>Plan your journey.</h1>
        <p>Compare evening street activity &amp; start live turn-by-turn directions.</p>
        <form onSubmit={compare} className="journey-planner-card">
          <div className="route-endpoints-box">
            <div className="endpoint-row">
              <span className="endpoint-dot origin" aria-hidden="true" />
              <Search
                label="From"
                value={from}
                change={(v) => {
                  invalidate();
                  setFrom(v);
                }}
              />
            </div>
            <div className="endpoint-row">
              <span className="endpoint-dot dest" aria-hidden="true" />
              <Search
                label="To"
                value={to}
                bias={from.coords}
                popular={popularDestinations}
                onChoosePopular={recordDestination}
                change={(v) => {
                  invalidate(false);
                  setTo(v);
                }}
              />
            </div>
            <button
              type="button"
              className="swap-endpoints-btn"
              onClick={swapEndpoints}
              aria-label="Swap starting point and destination"
              title="Swap origin & destination"
            >
              <ArrowUpDown size={14} />
            </button>
          </div>
          <div className="journey-quick-actions">
            <button type="button" className="journey-chip-btn" onClick={locate}>
              <LocateFixed size={12} /> Use my location
            </button>
            {position && from.coords === position.coords && (
              <button
                className="journey-chip-btn"
                type="button"
                onClick={() => {
                  invalidate();
                  setFrom({ label: "" });
                  document
                    .querySelector(".journey input[role=combobox]")
                    ?.focus();
                }}
              >
                Edit origin
              </button>
            )}
            {position && (
              <button
                type="button"
                className="journey-chip-btn danger"
                onClick={() => {
                  const isOrigin = from.coords === position.coords;
                  locateId.current++;
                  if (locateWatchRef.current !== null && navigator.geolocation) {
                    navigator.geolocation.clearWatch(locateWatchRef.current);
                    locateWatchRef.current = null;
                  }
                  clearTimeout(locateTimerRef.current);
                  reverseRequest.current?.abort();
                  setGeo("");
                  setPosition(null);
                  if (isOrigin) {
                    invalidate();
                    setFrom({ label: "" });
                  }
                }}
              >
                Clear GPS
              </button>
            )}
          </div>
          {geo && (
            <p role="status">
              {geo}{" "}
              {geo.startsWith("We") && (
                <button type="button" className="locate" onClick={locate}>
                  Try again
                </button>
              )}
            </p>
          )}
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
                <Icon aria-hidden="true" size={22} />
                {label}
              </button>
            ))}
          </fieldset>
          <small className="mode-hint-text">
            {mode === "walk"
              ? "Walk weighting prioritizes open shops, medical/help points & minimal dark gaps."
              : "Ride/drive weighting balances open businesses with main-road share & fewer turns."}
          </small>
          <DeparturePicker
            value={date}
            zone={zone}
            onChange={(nextDate) => {
              invalidate(false);
              setDate(nextDate);
            }}
          />
          <button
            className="primary journey-primary-cta"
            disabled={busy || !apiKey || !from.coords || !to.coords}
          >
            {busy ? "Comparing routes…" : "Compare routes"}
          </button>
        </form>
        <p role="status">
          {apiKey
            ? message
            : "Geoapify key missing. Configure VITE_GEOAPIFY_API_KEY."}
        </p>
        {routes.map((x, i) => {
          const m = metrics(x).values;
          const isFastest = x.time === Math.min(...routes.map((y) => y.time));
          const isTopActivity =
            routes.length > 1 &&
            (x.score ?? Math.round((x.raw / (x.maxPoints || 90)) * 100)) ===
              Math.max(
                ...routes.map(
                  (y) => y.score ?? Math.round((y.raw / (y.maxPoints || 90)) * 100),
                ),
              );
          const scoreLabel =
            x.score === null
              ? `${Math.round((x.raw / 90) * 100)}–${Math.ceil(((x.raw + 90 - x.possible) / 90) * 100)}/100`
              : `${x.score}/100`;
          return (
            <button
              className="route-card"
              aria-pressed={selected === x.id}
              key={x.id}
              onClick={() => {
                stopNavigation();
                setSegment(null);
                select(x.id);
                pick("");
              }}
            >
              <div className="route-card-top">
                <strong>
                  Route {String.fromCharCode(65 + i)} · {Math.ceil(x.time / 60)}{" "}
                  min
                </strong>
                <span className="route-score-pill">
                  {x.score === null ? `Partial ${scoreLabel}` : scoreLabel}
                </span>
              </div>
              <div className="route-badges">
                <span className="route-badge">
                  {(x.distance / 1000).toFixed(2)} km
                </span>
                <span
                  className={`route-badge ${x.id === "custom_path" ? "custom" : ""}`}
                >
                  {x.id.replace("_", " ")}
                </span>
                {isFastest && <span className="route-badge fastest">Fastest</span>}
                {isTopActivity && (
                  <span className="route-badge active">Higher activity</span>
                )}
              </div>
              <span>{x.known.length}/{x.places.length} known hours</span>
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
            <button
              type="button"
              className="start-nav-cta"
              onClick={() => (navActive ? stopNavigation() : startNavigation(r))}
            >
              <Navigation size={16} />
              {navActive ? "Stop live directions" : "Start live directions"}
            </button>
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
          onPlace={(id, rawPoi) => {
            community.select(null);
            setSelectedMapPoi(rawPoi || null);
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
          navActive={navActive}
          navProgress={navProgress}
          followCamera={navFollow}
          onBreakFollow={() => setNavFollow(false)}
          navChildren={
            <LiveNavHUD
              route={r}
              steps={navSteps}
              progress={navProgress}
              followCamera={navFollow}
              onRecenter={() => setNavFollow(true)}
              voiceOn={navVoice}
              onToggleVoice={() => setNavVoice((v) => !v)}
              simActive={simActive}
              simPlaying={simPlaying}
              onToggleSim={() => {
                if (!simActive) {
                  setSimActive(true);
                  setSimPlaying(true);
                  setSimDistanceKm(0);
                  setNavFollow(true);
                } else {
                  setSimPlaying((p) => !p);
                }
              }}
              rerouting={navRerouting}
              gpsError={navGpsError}
              accuracy={activeNavSample?.accuracy}
              onExit={stopNavigation}
            />
          }
        />
        {community.selected && (
          <ReportInfo
            r={community.selected}
            close={() => community.select(null)}
          />
        )}
        {(poi || (selectedMapPoi?.id === place && selectedMapPoi)) && !community.selected && (
          <PlaceInfo
            findBusiness={r ? () => openDiscovery({ routeId: r.id, poi: poi || selectedMapPoi }) : undefined}
            p={poi || selectedMapPoi}
            close={() => {
              pick("");
              setSelectedMapPoi(null);
            }}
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
