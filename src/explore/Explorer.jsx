import { streetSections } from "./streetActivity";
import { Overview, PlaceList, km, metrics } from "./Overview";
import { placeGroups } from "./discovery";
import { browserCoordinate } from "./geometry";
import { useViewport } from "../useViewport";
import { MobileBottomSheet } from "../MobileBottomSheet";
import {
  ArrowUpDown,
  ArrowUpRight,
  Bike,
  Bus,
  Camera,
  CarFront,
  ChevronRight,
  CloudSun,
  CornerUpRight,
  Footprints,
  GitBranch,
  GitCompareArrows,
  HelpCircle,
  Layers,
  LocateFixed,
  MapPin,
  Maximize2,
  MessageSquarePlus,
  Navigation,
  Search as SearchIcon,
  ShieldAlert,
  ShieldCheck,
  Volume2,
  X,
} from "lucide-react";
import along from "@turf/along";
import nearest from "@turf/nearest-point-on-line";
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
import { fetchGoogleTrafficRoute, isGoogleQuotaBlocked } from "./googleTraffic";
import { applyGoogleTrafficToRoute, calibrateRouteBaselineTime } from "./travelTime";
import { GeminiVoiceAssistant } from "./GeminiVoiceAssistant";
import AppStarterModal, { APP_STARTER_STORAGE_KEY } from "./AppStarterModal";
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
  fastReroute,
  request,
  reverse,
  search as geocodePlace,
  viewportPlaces,
} from "./api";
import { analyse, clock, zone } from "./analysis";
import {
  discoverGooglePlacesAlongRoute,
  enrichUnmatchedWithSearchText,
  mergeGoogleIntoPlaces,
} from "./googlePlaces";
import {
  fetchCatalogAlongRoute,
  mergeCatalogPlaces,
} from "./supabaseCatalog";
import { fetchLocalOvertureAlongRoute, fetchLocalOvertureInBbox } from "./overtureTiles";
import { inferPlaceSearchCategories, rankNearbyPlaces } from "./geminiLive";
import { findBusStopsAlongRoute, findNearbyBusSchedules } from "./busSchedule";
import { findNearbyMetroSchedules, loadMetroStations } from "./metroSearch";
import { findNearbyCameras, loadCameraEvidence } from "./cameraEvidence";
import { createNavVoiceSpeaker, formatSpokenDirection } from "./navVoice";
import {
  loadSafetyConfig,
  saveSafetyConfig,
  sendBrevoDeviationAlert,
  shouldTriggerDeviationAlert,
} from "./safetyAlerts";
import { loadThemePreference, setThemePreference } from "../theme";
import { loadWavyUserMemory, saveWavyUserMemory } from "../lib/wavyUserMemory";
import {
  createLiveTrackBroadcaster,
  getOrCreateSafetySessionId,
  subscribeGuardianStreamCommands,
} from "./liveTracking";
import { readDeviceBatteryStatus, shouldUseBatterySaver } from "./batteryStatus";
import {
  getCachedGoogleProviderToken,
  getLinkedWayoraDriveFolder,
  getOrCreateWayoraDriveFolder,
  isGoogleDriveMarkedGranted,
  listWayoraDriveFolderFiles,
} from "./googleDriveSos";
import {
  HAZARD_TYPES,
  SEVERITY_RANK,
  evaluateRouteWeatherAndElevation,
  fetchActiveHazards,
  fetchRainViewerRadarFrame,
  matchHazardsToRoute,
  normalizeTravelModeForHazard,
} from "./environmentalHazards";
import {
  HazardReportModal,
  IntelligenceLayersBar,
  IntelligenceMarkerDetail,
} from "./HazardPanel";
import {
  flushOfflineSafeTrackQueue,
  getOfflineQueueCount,
  isNativeOnline,
  recordIncidentEvent,
} from "./incidentVault";
import {
  evaluateVehicleRouteMonitoring,
} from "./vehicleVerification";
import { VehicleVerifyModal } from "./VehicleVerifyModal";
import {
  ACOUSTIC_BAND_COLORS,
  ACOUSTIC_CATEGORIES,
  classifyActivityVisualBand,
  evaluateAcousticRouteSupport,
  fetchAcousticObservations,
  fetchAllActiveAcousticObservations,
  submitAggregatedAcousticObservation,
} from "./acousticIntelligence";
import { AcousticIntelligencePanel } from "./AcousticPanel";
import {
  fetchCorroboratedRoadAnomalies,
  matchRoadAnomaliesToRoute,
  submitRoadAnomalyCandidate,
} from "./roadConditions";
import { CoRideModal } from "./CoRideModal";
import { loadFeatureSettings, saveFeatureSettings } from "./featureSettings";
import { DEMO_TRIGGER_EVENT } from "./remoteDemoBridge";
import {
  ProactiveWelfareCheck,
  speakSafetyCheckPrompt,
} from "./ProactiveWelfareCheck";

import { PlaceInfo } from "./Results";
import "./explore.css";
const DEFAULT_BLR_CENTER = [77.5946, 12.9716];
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
      // Auto-heal old misplaced Overture SV Road Metro coordinates cached in localStorage
      const fixedItem =
        /swami vivekananda road metro/i.test(item.label) &&
        Math.abs(item.coords[0] - 77.6554) < 0.002 &&
        Math.abs(item.coords[1] - 12.99166) < 0.002
          ? { ...item, coords: [77.644897, 12.985931] }
          : item;
      const existing = byLabel.get(fixedItem.label);
      byLabel.set(fixedItem.label, {
        ...existing,
        ...fixedItem,
        searches: Math.max(fixedItem.searches || 1, existing?.searches || 1),
      });
    }
    return [...byLabel.values()].sort((a, b) => (b.searches || 1) - (a.searches || 1));
  } catch {
    return DEFAULT_POPULAR_DESTINATIONS;
  }
}

export default function Explorer({ user, login }) {
  const community = useReports();
  const safetySessionId = useMemo(
    () => getOrCreateSafetySessionId(user?.id || ""),
    [user?.id],
  );
  useEffect(() => {
    community.mark(null);
    community.pick(false);
  }, [user?.id]);
  const [from, setFrom] = useState({ label: "" }),
    [to, setTo] = useState({ label: "" }),
    [mode, setMode] = useState("motorcycle"),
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
    [busy, work] = useState(false);
  const [directionsOpen, setDirectionsOpen] = useState(false);
  const [detailsPopupOpen, setDetailsPopupOpen] = useState(true);
  const [routesMenuOpen, setRoutesMenuOpen] = useState(false);
  const [routesMenuPinned, setRoutesMenuPinned] = useState(false);
  const [locatingForRoute, setLocatingForRoute] = useState(false);
  const routesHoverTimerRef = useRef(null);
  const [communityStandaloneOpen, setCommunityStandaloneOpen] = useState(false);
  const [suggesting, setSuggesting] = useState(false);
  const [width, setWidth] = useState(300),
    [position, setPosition] = useState(null),
    [recenterSeq, setRecenterSeq] = useState(0),
    [transitFilter, setTransitFilter] = useState("all"),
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
  const [mapPickMode, setMapPickMode] = useState(null);
  const [liveNowSync, setLiveNowSync] = useState(true);
  const { isMobile } = useViewport();
  const [mobileSheet, setMobileSheet] = useState(null); // null | "planner" | "routes" | "layers" | "place" | "report"
  const [mobileSnap, setMobileSnap] = useState("half"); // "peek" | "half" | "full"
  const [mobileLayersTab, setMobileLayersTab] = useState("layers"); // "layers" | "activity" | "actions" | "legend"
  const [mobilePrevSheet, setMobilePrevSheet] = useState(null);
  const [mobileVoiceOpen, setMobileVoiceOpen] = useState(false);
  const [sidebarTab, setSidebarTab] = useState("summary");
  const [starterOpen, setStarterOpen] = useState(() => {
    try {
      if (typeof window === "undefined") return false;
      const qs = new URLSearchParams(window.location.search);
      if (qs.get("starter") === "1") return true;
      if (typeof navigator !== "undefined" && navigator.webdriver) return false;
      return !localStorage.getItem(APP_STARTER_STORAGE_KEY);
    } catch {
      return false;
    }
  });
  const [activityMode, setActivityMode] = useState("typical");
  const isCompactMobile =
    typeof window !== "undefined" &&
    (Boolean(window.WayoraNative) || window.innerWidth < 768);
  const [poiScope, setPoiScopeState] = useState(() => (isCompactMobile ? "none" : "route"));
  const userPickedPoiScopeRef = useRef(false);
  const setPoiScope = useCallback((nextScope) => {
    userPickedPoiScopeRef.current = true;
    setPoiScopeState(nextScope);
  }, []);
  const [atlasApi, setAtlasApi] = useState(null);
  // Unified Intelligence Layers State (Hazards, Flood Screening, RainViewer, Anomalies, Acoustic)
  const [showIntelPanel, setShowIntelPanel] = useState(false);
  const [featurePrefs, setFeaturePrefs] = useState(() => loadFeatureSettings(user?.id || ""));
  const [intelLayers, setIntelLayers] = useState(() => {
    const f = loadFeatureSettings(user?.id || "");
    return {
      hazards: f.enableEnvironmentalHazards,
      floodScreening: f.enableFloodScreening,
      radar: f.enableRainViewerRadar,
      roadAnomalies: f.showRoadAnomaliesLayer,
      acoustic: f.showAcousticLayer,
    };
  });

  useEffect(() => {
    const syncFeatures = (ev) => {
      const f = ev?.detail || loadFeatureSettings(user?.id || "");
      setFeaturePrefs(f);
      setIntelLayers({
        hazards: f.enableEnvironmentalHazards,
        floodScreening: f.enableFloodScreening,
        radar: f.enableRainViewerRadar,
        roadAnomalies: f.showRoadAnomaliesLayer,
        acoustic: f.showAcousticLayer,
      });
    };
    window.addEventListener("wayora-feature-settings-changed", syncFeatures);
    return () => window.removeEventListener("wayora-feature-settings-changed", syncFeatures);
  }, [user?.id]);

  const [hazardFilters, setHazardFilters] = useState({
    category: "all",
    severity: "all",
    mode: "all",
  });
  const [acousticWindow, setAcousticWindow] = useState("late_evening");
  const [activeHazards, setActiveHazards] = useState([]);
  const [hazardsLoading, setHazardsLoading] = useState(false);
  const [hazardsError, setHazardsError] = useState("");
  const [radarFrame, setRadarFrame] = useState(null);
  const [selectedIntelMarker, setSelectedIntelMarker] = useState(null);
  const [hazardReportOpen, setHazardReportOpen] = useState(false);
  const [pickingHazardPin, setPickingHazardPin] = useState(false);
  const [hazardDraftCoords, setHazardDraftCoords] = useState(null);
  const [hazardsRevision, setHazardsRevision] = useState(0);
  // Acoustic Street Activity State (Phase 4)
  const [showAcousticPanel, setShowAcousticPanel] = useState(false);
  const [acousticObservations, setAcousticObservations] = useState([]);
  const [acousticSensing, setAcousticSensing] = useState({
    running: false,
    paused: false,
    batteryConscious: true,
    statusLabel: "Idle",
    lastObservation: null,
  });
  // Road Condition Anomalies (Phase 5)
  const [roadAnomalies, setRoadAnomalies] = useState([]);

  useEffect(() => {
    const ac = new AbortController();
    fetchCorroboratedRoadAnomalies(ac.signal).then(({ rows }) => {
      if (!ac.signal.aborted) setRoadAnomalies(rows);
    });
    return () => ac.abort();
  }, [hazardsRevision]);

  useEffect(() => {
    const ac = new AbortController();
    fetchAcousticObservations(acousticWindow, ac.signal).then(({ rows }) => {
      if (!ac.signal.aborted) setAcousticObservations(rows);
    });
    return () => ac.abort();
  }, [acousticWindow, hazardsRevision]);

  // SafeTrack Vault + Vehicle Verification State (Phases 2 & 3)
  const [networkOnline, setNetworkOnline] = useState(() => isNativeOnline());
  const [vaultQueueCount, setVaultQueueCount] = useState(() => getOfflineQueueCount());
  const [deviceBattery, setDeviceBattery] = useState({
    level: null,
    charging: false,
    powerSaveMode: false,
    isLow: false,
    isCritical: false,
    source: "unknown",
  });

  useEffect(() => {
    let mounted = true;
    const pollBattery = async () => {
      if (typeof document !== "undefined" && document.hidden) return;
      const status = await readDeviceBatteryStatus();
      if (!mounted) return;
      setDeviceBattery(status);
      if (shouldUseBatterySaver(status)) {
        setAcousticSensing((prev) =>
          prev.batteryConscious ? prev : { ...prev, batteryConscious: true },
        );
      }
      if (status.isCritical) {
        setFeaturePrefs((prev) => {
          if (prev.sosVideoQuality === "battery") return prev;
          const next = { ...prev, sosVideoQuality: "battery" };
          saveFeatureSettings(next, user?.id || "");
          return next;
        });
        window.WayoraNative?.pauseWakeWordService?.();
      }
    };
    pollBattery();
    const timer = window.setInterval(() => {
      if (typeof document !== "undefined" && document.hidden) return;
      pollBattery();
    }, 120000);
    return () => {
      mounted = false;
      window.clearInterval(timer);
    };
  }, [user?.id]);
  const [vehicleVerifyOpen, setVehicleVerifyOpen] = useState(false);
  const [verifiedVehicle, setVerifiedVehicle] = useState(null);
  const [coRideOpen, setCoRideOpen] = useState(false);
  const [vehicleMonitorState, setVehicleMonitorState] = useState(null);
  const [welfareAlert, setWelfareAlert] = useState(null);
  const [sosCaptureOpen, setSosCaptureOpen] = useState(false);
  const [sosEmailStatus, setSosEmailStatus] = useState(null);
  const lastSosMailSentRef = useRef(0);
  const lastWelfareAutoAtRef = useRef(0);
  const deviationStartedAtRef = useRef(0);
  const prevDestDistRef = useRef(null);
  const prevCoordsRef = useRef(null);

  useEffect(() => {
    const syncConn = async () => {
      const online = isNativeOnline();
      setNetworkOnline(online);
      if (online && user?.id) {
        await flushOfflineSafeTrackQueue(user.id).catch(() => {});
      }
      setVaultQueueCount(getOfflineQueueCount());
    };
    window.addEventListener("online", syncConn);
    window.addEventListener("offline", syncConn);
    const prevHook = window.WAYORA_NATIVE_CONNECTIVITY_CHANGE;
    window.WAYORA_NATIVE_CONNECTIVITY_CHANGE = (on) => {
      prevHook?.(on);
      void syncConn();
    };
    return () => {
      window.removeEventListener("online", syncConn);
      window.removeEventListener("offline", syncConn);
    };
  }, [user?.id]);

  useEffect(() => {
    const ac = new AbortController();
    setHazardsLoading(true);
    fetchActiveHazards(ac.signal).then(({ rows, error }) => {
      if (ac.signal.aborted) return;
      setActiveHazards(rows);
      setHazardsError(error || "");
      setHazardsLoading(false);
    });
    return () => ac.abort();
  }, [hazardsRevision]);

  useEffect(() => {
    if (!intelLayers.radar) return;
    const ac = new AbortController();
    fetchRainViewerRadarFrame(ac.signal)
      .then((frame) => {
        if (!ac.signal.aborted) setRadarFrame(frame);
      })
      .catch(() => {
        if (!ac.signal.aborted) setRadarFrame(null);
      });
    return () => ac.abort();
  }, [intelLayers.radar]);
  const [navActive, setNavActive] = useState(false),
    [navFullscreen, setNavFullscreen] = useState(false),
    [navFollow, setNavFollow] = useState(true),
    [navGps, setNavGps] = useState(null),
    [navVoice, setNavVoice] = useState(true),
    [navGpsError, setNavGpsError] = useState(false),
    [navRerouting, setNavRerouting] = useState(false),
    [simActive, setSimActive] = useState(false),
    [simPlaying, setSimPlaying] = useState(false),
    [simDistanceKm, setSimDistanceKm] = useState(0);
  const quickDestRef = useRef(null);
  const latestPosRef = useRef(null);
  latestPosRef.current = position;
  useEffect(() => {
    const openGemini = () => {
      setMobileSheet(null);
      setMobileVoiceOpen(true);
    };
    const openStarter = () => {
      setMobileSheet(null);
      setStarterOpen(true);
    };
    window.addEventListener("wayora:open-gemini", openGemini);
    window.addEventListener("wayora:open-starter", openStarter);
    window.WAYORA_OPEN_SHARED_PLACE = async (jsonStr) => {
      try {
        const data = typeof jsonStr === "string" ? JSON.parse(jsonStr) : jsonStr;
        if (!data) return;
        let coords =
          Number.isFinite(Number(data.lng)) && Number.isFinite(Number(data.lat))
            ? [Number(data.lng), Number(data.lat)]
            : null;
        let label = String(data.name || "Shared Google Maps Location").trim();
        if (!coords && label) {
          const hits = await geocodePlace(label, undefined, false, latestPosRef.current?.coords).catch(() => []);
          if (hits?.[0]?.coords) {
            coords = hits[0].coords;
            label = hits[0].label || label;
          }
        }
        let originCoords =
          Number.isFinite(Number(data.originLng)) && Number.isFinite(Number(data.originLat))
            ? [Number(data.originLng), Number(data.originLat)]
            : null;
        let originLabel = String(data.originName || "").trim();
        if (!originCoords && originLabel) {
          const oHits = await geocodePlace(originLabel, undefined, false, latestPosRef.current?.coords).catch(() => []);
          if (oHits?.[0]?.coords) {
            originCoords = oHits[0].coords;
            originLabel = oHits[0].label || originLabel;
          }
        }
        if (originCoords) {
          setFrom({ label: originLabel || "Shared origin", coords: originCoords });
        }
        if (coords) {
          setStarterOpen(false);
          note(
            originCoords
              ? `Imported Google Maps route: ${originLabel || "Start"} → ${label}`
              : `Loaded from Google Maps: ${label}`,
          );
          if (typeof quickDestRef.current === "function") {
            void quickDestRef.current({ label, coords });
          } else {
            setTo({ label, coords });
          }
        }
      } catch {
        /* ignore malformed shared intent */
      }
    };
    return () => {
      window.removeEventListener("wayora:open-gemini", openGemini);
      window.removeEventListener("wayora:open-starter", openStarter);
      delete window.WAYORA_OPEN_SHARED_PLACE;
    };
  }, []);
  quickDestRef.current = handleQuickDestinationChange;
  const controller = useRef(null),
    locateId = useRef(0),
    locateWatchRef = useRef(null),
    locateTimerRef = useRef(null),
    reverseRequest = useRef(null),
    rerouteAbortRef = useRef(null),
    offRouteStreakRef = useRef(0),
    rerouteCooldownRef = useRef(0),
    lastSpokenStepRef = useRef(""),
    navSpeakerRef = useRef(null);
  function getNavSpeaker() {
    if (!navSpeakerRef.current) navSpeakerRef.current = createNavVoiceSpeaker();
    return navSpeakerRef.current;
  }
  function stopNavigation() {
    window.WayoraNative?.stopNavigationTracking?.();
    try {
      localStorage.removeItem("wayora_active_nav_snapshot_v1");
    } catch {
      /* ignore */
    }
    rerouteAbortRef.current?.abort();
    navSpeakerRef.current?.destroy();
    originalNavRouteRef.current = null;
    setNavActive(false);
    setSimActive(false);
    setSimPlaying(false);
    setNavRerouting(false);
    setNavFollow(true);
    offRouteStreakRef.current = 0;
  }
  useEffect(() => () => navSpeakerRef.current?.destroy(), []);
  function invalidate(cancelLocation = true) {
    stopNavigation();
    setSegment(null);
    openDiscovery(null);
    setInsightsTab(null);
    setRouteCameras([]);
    setCustomVias([]);
    setPickingVia(false);
    setMapPickMode(null);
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
  const [showTraffic, setShowTraffic] = useState(false);
  const prevActivityBeforeTrafficRef = useRef("typical");
  const toggleLiveTraffic = () => {
    setShowTraffic((prev) => {
      const next = !prev;
      if (next) {
        if (activityMode !== "off") prevActivityBeforeTrafficRef.current = activityMode;
        setActivityMode("off");
      } else {
        setActivityMode(prevActivityBeforeTrafficRef.current || "typical");
      }
      return next;
    });
  };
  const [trafficData, setTrafficData] = useState(null);
  const [trafficLoading, setTrafficLoading] = useState(false);
  const [trafficError, setTrafficError] = useState("");

  const activeTrafficRoute = routes.find((r) => r.id === selected) || routes[0] || null;
  const activeTrafficCoords = activeTrafficRoute?.line?.coordinates || null;
  const activeTrafficKey = `${activeTrafficRoute?.id || ""}|${Math.round(activeTrafficRoute?.distance || 0)}`;

  useEffect(() => {
    if (!activeTrafficCoords || activeTrafficCoords.length < 2) {
      if (!showTraffic) {
        setTrafficData(null);
        setTrafficError("");
      } else {
        setTrafficData(null);
        setTrafficError("Select a start and destination to view live road traffic.");
      }
      return;
    }
    const routeMode = activeTrafficRoute?.mode || mode;
    const isRoadTrafficMode = routeMode === "drive" || routeMode === "motorcycle";
    const googleKeyPresent = Boolean(import.meta.env?.VITE_GOOGLE_MAPS_API_KEY);
    const shouldFetchTraffic =
      googleKeyPresent &&
      !isGoogleQuotaBlocked() &&
      (showTraffic || (isRoadTrafficMode && (activeTrafficRoute?.distance || 0) >= 350));

    if (!shouldFetchTraffic) {
      if (!showTraffic) {
        setTrafficData(null);
        setTrafficError("");
      } else if (!googleKeyPresent) {
        setTrafficError("Google Maps API key is not configured.");
      } else if (isGoogleQuotaBlocked()) {
        setTrafficError("Google Routes daily quota (100/day) reached — try again later.");
      }
      return;
    }

    let alive = true;
    let timer = null;
    const ac = new AbortController();
    const travelMode = routeMode === "motorcycle" ? "TWO_WHEELER" : "DRIVE";
    const parsedDepMs = DateTime.fromISO(date, { zone }).toMillis();

    const pull = async () => {
      if (showTraffic) {
        setTrafficLoading(true);
        setTrafficError("");
      }
      try {
        const res = await fetchGoogleTrafficRoute({
          origin: from.coords,
          dest: to.coords,
          routeCoords: activeTrafficCoords,
          routeKey: activeTrafficKey,
          travelMode,
          departureMs: Number.isFinite(parsedDepMs) ? parsedDepMs : activeTrafficRoute?.start,
          signal: ac.signal,
        });
        if (!alive) return;
        setTrafficData(res);
        setRoutes((current) =>
          current.map((rt) => {
            const updated = applyGoogleTrafficToRoute(
              rt,
              res,
              rt.id === activeTrafficRoute?.id,
            );
            if (updated === rt || updated.time === rt.time) return updated;
            return analyseStreetAware(
              updated,
              {
                places: updated.places || [],
                failed: Boolean(updated.failed),
                unavailable: updated.unavailable || [],
                issues: updated.issues || [],
                coverage: updated.coverage || [],
              },
              updated.start || Date.now(),
            );
          }),
        );
      } catch (err) {
        if (!alive || ac.signal.aborted) return;
        if (showTraffic) {
          const msg = err?.message || "Traffic unavailable";
          const isQuota = /429|RESOURCE_EXHAUSTED|quota/i.test(msg);
          setTrafficError(
            isQuota
              ? "Google Routes daily quota (100/day) reached — try again later or enable billing."
              : msg,
          );
          if (isQuota && timer) {
            clearInterval(timer);
            timer = null;
          }
        }
      } finally {
        if (alive && showTraffic) setTrafficLoading(false);
      }
    };

    pull();
    if (showTraffic) {
      timer = setInterval(() => {
        if (typeof document === "undefined" || document.visibilityState === "visible") {
          pull();
        }
      }, 120000);
    }
    return () => {
      alive = false;
      ac.abort();
      if (timer) clearInterval(timer);
    };
  }, [
    showTraffic,
    from.coords,
    to.coords,
    mode,
    date,
    activeTrafficKey,
    activeTrafficCoords?.length,
  ]);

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
  function filterCommunitySignalsForRoute(routeObj, reportsList = []) {
    if (!routeObj?.line?.coordinates?.length || !Array.isArray(reportsList) || !reportsList.length) {
      return [];
    }
    const nearSignals = [];
    for (const rep of reportsList) {
      if (!Number.isFinite(rep?.longitude) || !Number.isFinite(rep?.latitude)) continue;
      try {
        const snap = nearest(routeObj.line, [rep.longitude, rep.latitude]).properties;
        if (snap?.dist <= 0.16) {
          nearSignals.push({ id: rep.id, category: rep.category || rep.tag || "other" });
        }
      } catch {
        /* ignore malformed report point */
      }
    }
    return nearSignals;
  }

  async function enrichTransportPlacesWithBmtc(places = [], targetRoute, passMs, widthM, signal) {
    const coords = targetRoute?.line?.coordinates;
    if (!Array.isArray(coords) || coords.length < 2) return places;
    const busCorridor = await findBusStopsAlongRoute(
      coords,
      passMs,
      Math.max(180, widthM),
      signal,
    ).catch(() => ({ stops: [] }));
    const bmtcStops = busCorridor?.stops || [];
    if (!bmtcStops.length) return places;

    const matchedStopIds = new Set();
    const enriched = places.map((p) => {
      if (p.group !== "transport" || !Array.isArray(p.coords)) return p;
      let nearestStop = null;
      let bestM = 110;
      for (const s of bmtcStops) {
        const d = haversineMetres(p.coords, s.coords);
        if (d < bestM) {
          bestM = d;
          nearestStop = s;
        }
      }
      if (!nearestStop) return p;
      matchedStopIds.add(nearestStop.stopId);
      if (p.transitSchedule || p.p?.opening_hours || p.googleData?.openNow !== undefined) return p;
      return {
        ...p,
        transitSchedule: {
          active: Boolean(nearestStop.activeAtPass),
          label: nearestStop.activeWindow || "BMTC GTFS timetable",
          source: "BMTC GTFS",
        },
      };
    });

    for (const s of bmtcStops) {
      if (matchedStopIds.has(s.stopId) || s.metres > widthM) continue;
      enriched.push({
        id: `bmtc-stop-${s.stopId}`,
        sourceId: `bmtc-stop-${s.stopId}`,
        sourceProvider: "BMTC GTFS",
        p: {
          name: s.name,
          formatted: `${s.routeNos.slice(0, 4).join(", ")} · BMTC Stop`,
          categories: ["public_transport.bus"],
        },
        coords: s.coords,
        group: "transport",
        displayGroup: "transport",
        metres: s.metres,
        progress: s.progress,
        transitSchedule: {
          active: Boolean(s.activeAtPass),
          label: s.activeWindow || "BMTC GTFS timetable",
          source: "BMTC GTFS",
        },
      });
    }
    return enriched;
  }

  function analyseStreetAware(routeObj, dataObj, startMs) {
    const mergedData = {
      ...dataObj,
      cameras: dataObj?.cameras !== undefined ? dataObj.cameras : routeObj.camerasSummary,
      communitySignals:
        dataObj?.communitySignals !== undefined
          ? dataObj.communitySignals
          : routeObj.communitySignalsUsed,
    };
    const nextSignals = mergedData.communitySignals;
    if (routeObj.streetDistance > 0 && Array.isArray(routeObj.streetSubRoutes) && routeObj.streetSubRoutes.length > 0) {
      const analysed = analyse(
        { ...routeObj, distance: routeObj.streetDistance, km: routeObj.streetDistance / 1000 },
        mergedData,
        startMs,
      );
      return {
        ...analysed,
        distance: routeObj.distance,
        km: routeObj.km,
        line: routeObj.line,
        time: routeObj.time,
        etaMeta: routeObj.etaMeta,
        rawTimeSec: routeObj.rawTimeSec,
        baselineTimeSec: routeObj.baselineTimeSec,
        streetSubRoutes: routeObj.streetSubRoutes,
        streetDistance: routeObj.streetDistance,
        metroExcludedKm: routeObj.metroExcludedKm,
        communitySignalsUsed: nextSignals,
      };
    }
    return {
      ...analyse(routeObj, mergedData, startMs),
      communitySignalsUsed: nextSignals,
    };
  }

  async function scoreSingleTarget(targetRoute, nextWidth, nextPages, startMs, signal, onQuickLocal) {
    const [catalogRows, localOvertureRows] = await Promise.all([
      fetchCatalogAlongRoute(targetRoute, nextWidth, signal).catch(() => []),
      fetchLocalOvertureAlongRoute(targetRoute, nextWidth, signal).catch(() => []),
    ]);
    const catalogPlaces = mergeCatalogPlaces(catalogRows, localOvertureRows);
    if (onQuickLocal && catalogPlaces.length > 0 && !signal.aborted) {
      onQuickLocal(catalogPlaces);
    }
    const [osmData, googleRaw] = await Promise.all([
      corridor(targetRoute, signal, nextWidth, nextPages),
      discoverGooglePlacesAlongRoute(targetRoute, nextWidth, signal).catch(() => []),
    ]);
    const basePlaces = mergeCatalogPlaces(osmData.places, catalogPlaces);
    const mergedWithGoogle = mergeGoogleIntoPlaces(
      basePlaces,
      googleRaw,
      targetRoute,
      nextWidth,
    ).filter((p) => p.metres <= nextWidth);
    const allMerged = await enrichTransportPlacesWithBmtc(
      mergedWithGoogle,
      targetRoute,
      startMs,
      nextWidth,
      signal,
    );
    return { osmData, allMerged };
  }

  async function scoreCandidate(r, nextWidth, nextPages, start, signal, onFastLocal) {
    const camPromise = loadCameraEvidence(r, signal).catch(() => null);
    const weatherPromise = evaluateRouteWeatherAndElevation(r, start, signal).catch(() => null);
    const communitySignals = filterCommunitySignalsForRoute(r, community.reports);

    // For Bus + Metro routes, evaluate street POIs, gaps, roads & turns ONLY along street legs
    if (Array.isArray(r.streetSubRoutes) && r.streetSubRoutes.length > 0 && r.streetDistance > 0) {
      const totalStreetDist = r.streetDistance;
      let accDist = 0;
      const legOffsets = r.streetSubRoutes.map((sub) => {
        const startM = accDist;
        accDist += sub.distance;
        return { sub, startM };
      });
      const quickBucket = [];
      const [legResults, camData, weatherEval] = await Promise.all([
        Promise.all(
          legOffsets.map(({ sub, startM }) =>
            scoreSingleTarget(sub, nextWidth, Math.min(nextPages, 3), start, signal, (localList) => {
              for (const p of localList) {
                quickBucket.push({
                  ...p,
                  progress: (startM + (p.progress || 0) * sub.distance) / totalStreetDist,
                });
              }
              if (onFastLocal && quickBucket.length > 0 && !signal.aborted) {
                onFastLocal({
                  ...analyseStreetAware(
                    r,
                    { places: quickBucket, failed: false, unavailable: [], issues: [], communitySignals },
                    start,
                  ),
                  scoringPending: true,
                });
              }
            }),
          ),
        ),
        camPromise,
        weatherPromise,
      ]);
      const environmentalHazards = matchHazardsToRoute({
        route: r,
        observations: activeHazards,
        weatherEval,
        mode: r.mode,
      });
      const acousticIntelligence = evaluateAcousticRouteSupport({
        route: r,
        observations: acousticObservations,
        startMs: start,
      });
      const roadAnomEval = matchRoadAnomaliesToRoute(r, roadAnomalies);
      const mergedPlaces = [];
      const seenIds = new Set();
      let failedAll = true;
      const unavailSet = new Set();
      for (let i = 0; i < legResults.length; i++) {
        const { osmData, allMerged } = legResults[i];
        const { sub, startM } = legOffsets[i];
        if (!osmData.failed) failedAll = false;
        (osmData.unavailable || []).forEach((u) => unavailSet.add(u));
        for (const p of allMerged) {
          if (seenIds.has(p.id)) continue;
          seenIds.add(p.id);
          mergedPlaces.push({
            ...p,
            progress: Math.max(0, Math.min(1, (startM + (p.progress || 0) * sub.distance) / totalStreetDist)),
          });
        }
      }
      return {
        ...analyseStreetAware(
          r,
          {
            places: mergedPlaces,
            failed: failedAll,
            unavailable: [...unavailSet],
            issues: [],
            coverage: legResults[0]?.osmData?.coverage || [],
            cameras: camData,
            communitySignals,
            environmentalHazards,
            acousticIntelligence,
            roadAnomalies: roadAnomEval,
          },
          start,
        ),
        environmentalHazards,
        acousticIntelligence,
        scoringPending: false,
      };
    }

    const [{ osmData, allMerged }, camData, weatherEval] = await Promise.all([
      scoreSingleTarget(
        r,
        nextWidth,
        nextPages,
        start,
        signal,
        (catalogPlaces) => {
          if (onFastLocal && catalogPlaces.length > 0 && !signal.aborted) {
            const quick = analyseStreetAware(
              r,
              { places: catalogPlaces, failed: false, unavailable: [], issues: [], communitySignals },
              start,
            );
            onFastLocal({ ...quick, scoringPending: true });
          }
        },
      ),
      camPromise,
      weatherPromise,
    ]);
    const environmentalHazards = matchHazardsToRoute({
      route: r,
      observations: activeHazards,
      weatherEval,
      mode: r.mode,
    });
    const acousticIntelligence = evaluateAcousticRouteSupport({
      route: r,
      observations: acousticObservations,
      startMs: start,
    });
    const roadAnomEval = matchRoadAnomaliesToRoute(r, roadAnomalies);
    // Keep very long routes (20-45 km) responsive while preserving every critical/help/open indicator
    let mergedPlaces = allMerged;
    if (allMerged.length > 3000) {
      const keep = [];
      const extra = [];
      for (const p of allMerged) {
        if (
          ["support", "hospital", "clinic", "transport", "fuel"].includes(p.group) ||
          p.googleData?.openNow === true ||
          p.p?.opening_hours ||
          p.transitSchedule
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
    return {
      ...analyseStreetAware(
        r,
        {
          ...osmData,
          places: mergedPlaces,
          cameras: camData,
          communitySignals,
          environmentalHazards,
          acousticIntelligence,
          roadAnomalies: roadAnomEval,
        },
        start,
      ),
      environmentalHazards,
      acousticIntelligence,
      scoringPending: false,
    };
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
          return analyseStreetAware(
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
      const raw = calibrateRouteBaselineTime(
        await customCandidate(
          from.coords,
          nextVias,
          to.coords,
          mode,
          c.signal,
        ),
        mode,
        start,
      );
      c.signal.throwIfAborted();
      const instantCustom = {
        ...analyse(raw, { places: [], failed: false, unavailable: [], issues: [] }, start),
        scoringPending: true,
      };
      setRoutes((current) => [...current.filter((x) => x.id !== "custom_path"), instantCustom]);
      select("custom_path");
      work(false);
      note("Custom road added — scoring nearby places…");

      const analysed = await scoreCandidate(raw, width, pages, start, c.signal, (quick) => {
        setRoutes((current) => current.map((x) => (x.id === quick.id ? quick : x)));
      });
      c.signal.throwIfAborted();
      setRoutes((current) => {
        const next = [...current.filter((x) => x.id !== "custom_path"), analysed];
        startBackgroundEnrichment([analysed]);
        return next;
      });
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
    overrideFrom = null,
    overrideTo = null,
    onPhase1Ready = null,
  ) {
    e?.preventDefault();
    setSegment(null);
    openDiscovery(null);
    setCustomVias([]);
    setPickingVia(false);
    setMapPickMode(null);
    controller.current?.abort();
    googleEnricher.current?.abort();
    const c = new AbortController();
    controller.current = c;
    work(true);
    pick("");
    setTransitFilter("all");
    setRoutes([]);
    note("Finding fastest & safest routes…");
    try {
      const start = DateTime.fromISO(date, { zone }).toMillis();
      if (!Number.isFinite(start))
        throw Error("Choose a valid departure time.");
      const a = overrideFrom || from,
        b = overrideTo || to;
      if (!a.coords || !b.coords) throw Error("Select both addresses first.");
      setDirectionsOpen(false);
      setDetailsPopupOpen(true);
      let streamedFirstId = null;
      const result = await candidates(a.coords, b.coords, nextMode, c.signal, (firstRaw) => {
        if (c.signal.aborted) return;
        const calibratedFirst = calibrateRouteBaselineTime(firstRaw, nextMode, start);
        const firstCard = {
          ...analyseStreetAware(calibratedFirst, { places: [], failed: false, unavailable: [], issues: [] }, start),
          scoringPending: true,
        };
        streamedFirstId = firstCard.id;
        setRoutes([firstCard]);
        select(firstCard.id);
        note("First route shown — checking alternate streets…");
      }, start);
      c.signal.throwIfAborted();

      const calibratedRoutes = result.routes.map((r) => calibrateRouteBaselineTime(r, nextMode, start));

      // Phase 1: Show all route polylines & ETAs immediately before POI scoring starts
      const out = calibratedRoutes.map((r) => ({
        ...analyseStreetAware(r, { places: [], failed: false, unavailable: [], issues: [] }, start),
        scoringPending: true,
      }));
      setRoutes(out);
      if (!streamedFirstId || !out.some((r) => r.id === streamedFirstId)) {
        if (out[0]) select(out[0].id);
      }
      onPhase1Ready?.(out);
      if (isMobile) {
        setMobileSheet("routes");
        setMobileSnap("peek");
      }
      work(false);
      // Let browser paint Phase 1 cards & map lines before firing corridor scoring
      await new Promise((res) => setTimeout(res, 16));
      c.signal.throwIfAborted();

      let completedCount = 0;
      note(`Routes ready — scoring safety & shops in background (0/${calibratedRoutes.length})…`);

      // Phase 2: Score all candidates concurrently with instant local Overture first-pass
      const scoredOut = [...out];
      await Promise.allSettled(
        calibratedRoutes.map(async (r, idx) => {
          const analysed = await scoreCandidate(
            r,
            nextWidth,
            nextPages,
            start,
            c.signal,
            (quick) => {
              if (c.signal.aborted || !scoredOut[idx]?.scoringPending) return;
              scoredOut[idx] = quick;
              setRoutes((curr) => curr.map((item) => (item.id === quick.id ? quick : item)));
            },
          );
          if (c.signal.aborted) return;
          scoredOut[idx] = analysed;
          setRoutes((curr) =>
            curr.map((item) => {
              if (item.id !== analysed.id) return item;
              if (item.etaMeta?.source?.startsWith("Google")) {
                const synced = analyseStreetAware(
                  { ...analysed, time: item.time, steps: item.steps, etaMeta: item.etaMeta },
                  {
                    places: analysed.places,
                    failed: analysed.failed,
                    unavailable: analysed.unavailable,
                    issues: analysed.issues,
                    coverage: analysed.coverage,
                    cameras: analysed.camerasSummary,
                    communitySignals: analysed.communitySignalsUsed,
                  },
                  analysed.start,
                );
                scoredOut[idx] = synced;
                return synced;
              }
              return calibrateRouteBaselineTime(analysed, nextMode, analysed.start);
            }),
          );
          completedCount += 1;
          if (completedCount < calibratedRoutes.length) {
            note(
              `Routes ready — scored ${completedCount}/${calibratedRoutes.length} corridors…`,
            );
          }
        }),
      );
      c.signal.throwIfAborted();

      note(
        (calibratedRoutes.length === 1
          ? "One distinct route returned."
          : "Compare " + calibratedRoutes.length + " distinct routes.") +
          (result.failed ? " Some routing requests failed." : ""),
      );

      startBackgroundEnrichment(scoredOut);
    } catch (e) {
      if (!c.signal.aborted) note(e.message || "Comparison failed. Try again.");
    } finally {
      if (!c.signal.aborted) work(false);
    }
  }
  function locate(explicitUserAction = false) {
    reverseRequest.current?.abort();
    if (locateWatchRef.current !== null && navigator.geolocation) {
      navigator.geolocation.clearWatch(locateWatchRef.current);
      locateWatchRef.current = null;
    }
    clearTimeout(locateTimerRef.current);
    const id = ++locateId.current;
    setGeo("Detecting your location…");
    const failed = (err) => {
      if (id !== locateId.current) return;
      if (err?.code === 1) {
        setGeo(
          "Location permission blocked in browser. Allow location access or enter your starting point.",
        );
      } else {
        setGeo(
          "We couldn't access your current location. Enter your starting point instead.",
        );
      }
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
      const acc = result.coords.accuracy || 60;
      if (bestFix && acc > bestFix.accuracy * 1.4 && acc > 30) return;
      bestFix = {
        coords,
        accuracy: acc,
        timestamp: result.timestamp,
      };
      if (!appliedInitial) {
        appliedInitial = true;
        if (explicitUserAction) {
          controller.current?.abort();
          setRoutes([]);
          work(false);
          pick("");
        }
        setRecenterSeq((n) => n + 1);
      }
      setPosition(bestFix);
      setFrom((curr) => ({
        label: explicitUserAction || !curr.coords ? "Your current location" : curr.label,
        coords: explicitUserAction || !curr.coords ? coords : curr.coords,
      }));
      setGeo(
        acc <= 25
          ? `GPS locked (±${Math.round(acc)} m)`
          : `Refining location (±${Math.round(acc)} m)…`,
      );
      if (acc <= 22) {
        finishBurst();
        setGeo("");
      }
      if (!reverseDone || acc <= 22) {
        reverseDone = true;
        try {
          reverseRequest.current?.abort();
          const request = new AbortController();
          reverseRequest.current = request;
          const label = await reverse(coords, request.signal);
          if (id === locateId.current && label) {
            setFrom((curr) =>
              explicitUserAction || !curr.coords || curr.label === "Your current location"
                ? { label, coords }
                : curr,
            );
          }
        } catch {
          /* Coordinate remains usable. */
        }
      }
    };

    // Immediate coarse/cached network position fix (works fast indoors & on desktops)
    navigator.geolocation.getCurrentPosition(
      applyFix,
      () => {},
      { enableHighAccuracy: false, maximumAge: 180000, timeout: 6000 },
    );

    locateWatchRef.current = navigator.geolocation.watchPosition(
      applyFix,
      (watchErr) => {
        if (bestFix) {
          finishBurst();
          setGeo("");
          return;
        }
        // Fallback to relaxed Wi-Fi/OS positioning if high-accuracy GPS unavailable
        navigator.geolocation.getCurrentPosition(
          (pos) => {
            applyFix(pos);
            finishBurst();
          },
          (fbErr) => {
            if (!bestFix) failed(fbErr || watchErr);
            finishBurst();
          },
          { enableHighAccuracy: false, maximumAge: 600000, timeout: 8000 },
        );
      },
      { enableHighAccuracy: true, maximumAge: 15000, timeout: 12000 },
    );
    locateTimerRef.current = setTimeout(() => {
      finishBurst();
      if (id === locateId.current && bestFix) setGeo("");
    }, 5500);
  }
  useEffect(() => {
    locate(false);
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
    ? { coords: simCoords, accuracy: 6, heading: null, speed: mode === "walk" ? 1.4 : mode === "motorcycle" ? 7.2 : mode === "bus" ? 5.5 : 9.2 }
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

  useEffect(() => {
    if (typeof document === "undefined") return undefined;
    document.body.classList.toggle("wayora-nav-fullscreen", Boolean(navActive && navFullscreen));
    return () => document.body.classList.remove("wayora-nav-fullscreen");
  }, [navActive, navFullscreen]);

  useEffect(() => {
    if (!navActive || !r?.line?.coordinates?.length) return;
    const routeSteps = normalizeNavSteps(r).map((step) => ({
      startKm: step.startKm,
      endKm: step.endKm,
      maneuver: step.maneuver,
      instruction: step.instruction,
    }));
    const title = `${from.label?.split(",")[0] || "Start"} → ${to.label?.split(",")[0] || "Destination"}`;
    const travelerName = user?.user_metadata?.full_name || user?.email?.split("@")[0] || "Wayora Commuter";
    const restorablePayload = {
      journeyId: safetySessionId || `wayora-${Date.now()}`,
      title,
      travelerName,
      destinationLabel: to.label || title,
      guardianShareGps: featurePrefs.guardianShareGps !== false,
      supabaseUrl: import.meta.env?.VITE_SUPABASE_URL || "",
      supabaseKey: import.meta.env?.VITE_SUPABASE_PUBLISHABLE_KEY || "",
      mode,
      from,
      to,
      totalKm: r.km || 0,
      totalSeconds: r.time || 0,
      coordinates: r.line.coordinates,
      steps: routeSteps,
      routeSnapshot: {
        id: r.id,
        distance: r.distance,
        time: r.time,
        km: r.km,
        score: r.score,
        band: r.band,
        components: r.components || null,
        line: r.line,
        steps: r.steps || routeSteps,
        roadSteps: r.roadSteps || routeSteps,
        activity: r.activity || 0,
        longest: r.longest || 0,
        road: r.road ?? null,
        turns: r.turns || 0,
        help: (r.help || []).slice(0, 20),
        places: [],
      },
      savedAt: Date.now(),
    };
    const serialized = JSON.stringify(restorablePayload);
    try {
      localStorage.setItem("wayora_active_nav_snapshot_v1", serialized);
    } catch {
      /* ignore quota */
    }
    window.WayoraNative?.startNavigationTracking?.(serialized);
  }, [navActive, r?.id, r?.line?.coordinates, mode, from.label, to.label, safetySessionId]);

  // Auto-restore ONLY if Android NavigationTrackingService is genuinely active, or web reload < 30m
  const restoreActiveNavFromSnapshot = () => {
    try {
      let parsed = null;
      const nativeSnapFn = window.WayoraNative?.getActiveNavigationSnapshot;
      if (typeof nativeSnapFn === "function") {
        const nativeSnap = JSON.parse(nativeSnapFn() || "{}");
        if (!nativeSnap.active) {
          localStorage.removeItem("wayora_active_nav_snapshot_v1");
          return false;
        }
        if (nativeSnap.routeJson) {
          parsed = JSON.parse(nativeSnap.routeJson);
        }
      } else {
        const raw = localStorage.getItem("wayora_active_nav_snapshot_v1");
        if (raw) {
          const candidate = JSON.parse(raw);
          const resumeParam =
            typeof window !== "undefined" &&
            new URLSearchParams(window.location.search).get("resume_nav") === "1";
          const freshWeb = candidate?.savedAt && Date.now() - candidate.savedAt < 30 * 60_000;
          if (resumeParam || freshWeb) parsed = candidate;
          else localStorage.removeItem("wayora_active_nav_snapshot_v1");
        }
      }
      if (!parsed?.routeSnapshot?.line?.coordinates?.length) return false;
      if (parsed.savedAt && Date.now() - parsed.savedAt > 6 * 3600_000) {
        localStorage.removeItem("wayora_active_nav_snapshot_v1");
        return false;
      }
      if (parsed.from?.coords) setFrom(parsed.from);
      if (parsed.to?.coords) setTo(parsed.to);
      if (["walk", "motorcycle", "drive", "bus"].includes(parsed.mode)) setMode(parsed.mode);
      const restored = parsed.routeSnapshot;
      setRoutes((prev) => (prev.some((x) => x.id === restored.id) ? prev : [restored, ...prev]));
      select(restored.id);
      setTimeout(() => {
        startNavigation(restored);
      }, 60);
      return true;
    } catch {
      return false;
    }
  };
  const navRestoredOnceRef = useRef(false);
  useEffect(() => {
    if (!navRestoredOnceRef.current) {
      navRestoredOnceRef.current = true;
      restoreActiveNavFromSnapshot();
    }
    const onResumeNav = () => {
      if (!navActive) restoreActiveNavFromSnapshot();
      else setNavFollow(true);
    };
    window.WAYORA_STOP_NAVIGATION_FROM_NATIVE = () => {
      stopNavigation();
    };
    window.addEventListener("wayora:resume-active-nav", onResumeNav);
    return () => {
      window.removeEventListener("wayora:resume-active-nav", onResumeNav);
      if (window.WAYORA_STOP_NAVIGATION_FROM_NATIVE) {
        delete window.WAYORA_STOP_NAVIGATION_FROM_NATIVE;
      }
    };
  }, [navActive]);

  useEffect(() => {
    const native = window.WayoraNative;
    if (!navActive || !navProgress || !native?.updateNavigationProgress) return;
    const next = navProgress.nextStep || navProgress.activeStep;
    native.updateNavigationProgress(JSON.stringify({
      remainingKm: Math.max(0, navProgress.remainingMetres / 1000),
      remainingSeconds: navProgress.remainingSec,
      instruction: navProgress.arrived ? "You have arrived at your destination" : next?.instruction || "Continue along the route",
      distanceToTurnMetres: navProgress.distanceToNextTurnM,
      arrived: navProgress.arrived,
      offRoute: navProgress.isOffRoute,
    }));
  }, [navActive, navProgress]);

  const guardianDriftTicksRef = useRef(0);
  const guardianLastAlertRef = useRef(0);
  const guardianSendingRef = useRef(false);
  const liveBroadcasterRef = useRef(null);
  const originalNavRouteRef = useRef(null);

  // Auto-toggle Two-Wheeler SensorManager during explicit 2W navigation when opted in
  useEffect(() => {
    if (navActive && mode === "motorcycle" && featurePrefs.enableRoadConditionSensors) {
      window.WayoraNative?.startRoadConditionSensing?.();
      return () => window.WayoraNative?.stopRoadConditionSensing?.();
    }
    window.WayoraNative?.stopRoadConditionSensing?.();
    return undefined;
  }, [navActive, mode, featurePrefs.enableRoadConditionSensors]);

  useEffect(() => {
    const onRoadCandidate = async (jsonStr) => {
      try {
        const c = typeof jsonStr === "string" ? JSON.parse(jsonStr) : jsonStr;
        const loc = activeNavSample?.coords || position?.coords;
        if (user?.id && Array.isArray(loc) && loc.length >= 2) {
          await submitRoadAnomalyCandidate({
            coords: loc,
            anomalyType: c.anomalyType,
            peakG: c.peakG,
            journeyToken: safetySessionId || user.id,
          }).catch(() => {});
          setHazardsRevision((n) => n + 1);
        }
      } catch {
        /* ignore */
      }
    };
    window.WAYORA_NATIVE_ROAD_ANOMALY = onRoadCandidate;
    return () => {
      if (window.WAYORA_NATIVE_ROAD_ANOMALY === onRoadCandidate) {
        delete window.WAYORA_NATIVE_ROAD_ANOMALY;
      }
    };
  }, [user?.id, activeNavSample?.coords, position?.coords, safetySessionId]);

  useEffect(() => {
    const onObs = async (jsonStr) => {
      try {
        const obs = typeof jsonStr === "string" ? JSON.parse(jsonStr) : jsonStr;
        setAcousticSensing((prev) => ({ ...prev, lastObservation: obs }));
        const c = activeNavSample?.coords || position?.coords;
        if (user?.id && Array.isArray(c) && c.length >= 2) {
          await submitAggregatedAcousticObservation({
            coords: c,
            soundCategory: obs.soundCategory,
            confidence: obs.confidence,
            soundLevelBand: obs.soundLevelBand,
            sourceType: obs.sourceType || "ondevice_dsp",
            sessionToken: safetySessionId || user.id,
          }).catch(() => {});
          setHazardsRevision((n) => n + 1);
        }
      } catch {
        /* ignore */
      }
    };
    const onState = (state, detail) => {
      setAcousticSensing((prev) => ({
        ...prev,
        running: state === "active" || state === "paused",
        paused: state === "paused",
        statusLabel: detail || state,
      }));
    };
    window.WAYORA_NATIVE_ACOUSTIC_OBSERVATION = onObs;
    window.WAYORA_NATIVE_ACOUSTIC_STATE = onState;
    return () => {
      if (window.WAYORA_NATIVE_ACOUSTIC_OBSERVATION === onObs) {
        delete window.WAYORA_NATIVE_ACOUSTIC_OBSERVATION;
      }
      if (window.WAYORA_NATIVE_ACOUSTIC_STATE === onState) {
        delete window.WAYORA_NATIVE_ACOUSTIC_STATE;
      }
    };
  }, [user?.id, activeNavSample?.coords, position?.coords, safetySessionId]);

  // Remote Demo Trigger Listener (unlisted /lab-remote -> Android/Web session)
  useEffect(() => {
    const onDemoTrigger = (ev) => {
      const action = ev?.detail?.action;
      if (!action) return;
      const anchor =
        activeNavSample?.coords ||
        position?.coords ||
        r?.geometry?.coordinates?.[Math.floor((r?.geometry?.coordinates?.length || 1) / 2)] ||
        from?.coords ||
        DEFAULT_BLR_CENTER;
      const [lon, lat] = anchor;
      const nowIso = new Date().toISOString();
      const expIso = new Date(Date.now() + 2 * 3600_000).toISOString();

      if (action === "hazard_waterlogging" || action === "hazard_pothole") {
        const isWater = action === "hazard_waterlogging";
        const marker = {
          id: `demo-hz-${Date.now()}`,
          hazard_type: isWater ? "waterlogging" : "pothole",
          latitude: lat + 0.0012,
          longitude: lon + 0.0011,
          affected_modes: isWater ? ["walk", "two_wheeler", "car"] : ["two_wheeler", "car"],
          severity: isWater ? "high" : "severe",
          description: isWater
            ? "[Demo Trigger] Deep waterlogging near underpass dip"
            : "[Demo Trigger] Severe cratered pothole on main carriageway",
          source: "demo_trigger",
          confidence_score: 0.9,
          verification_status: isWater ? "corroborated" : "verified",
          observed_at: nowIso,
          expires_at: expIso,
          report_count: 3,
        };
        setIntelLayers((prev) => ({ ...prev, hazards: true }));
        setActiveHazards((prev) => [marker, ...prev]);
        setSelectedIntelMarker({ kind: "hazard", raw: marker });
      } else if (action === "weather_storm_alert") {
        setIntelLayers((prev) => ({ ...prev, floodScreening: true }));
        setRoutes((curr) =>
          curr.map((item) => ({
            ...item,
            environmentalHazards: {
              ...(item.environmentalHazards || {}),
            worstWeather: {
              temperatureC: 21,
              feelsLikeC: 22,
              precipitationMm: 18.4,
              precipProbPct: 90,
              windKmh: 28,
              condition: "Heavy rainstorm [Demo]",
              passMs: Date.now(),
            },
              floodScreeningZones: [
                {
                  id: `demo-flood-${Date.now()}`,
                  latitude: lat,
                  longitude: lon,
                  elevationM: 878,
                  localDropM: 4.6,
                  riskBand: "moderate_screening",
                  note: "[Demo Trigger] Low-lying road dip screened during heavy rain",
                },
              ],
            },
          })),
        );
      } else if (action === "safetrack_offline_drop") {
        setNetworkOnline(false);
        recordIncidentEvent({
          journeyId: safetySessionId || "demo-journey",
          userId: user?.id || "",
          eventType: "network_loss",
          latitude: lat,
          longitude: lon,
          accuracyM: 18,
          summaryPublic: "[Demo Trigger] Connection lost — queued GPS fix locally",
          sensitivePayload: { demo: true, note: "Offline GPS fix preserved in Keystore vault" },
        }).then(() => setVaultQueueCount(getOfflineQueueCount()));
      } else if (action === "safetrack_offline_recover") {
        setNetworkOnline(true);
        recordIncidentEvent({
          journeyId: safetySessionId || "demo-journey",
          userId: user?.id || "",
          eventType: "network_recovery",
          latitude: lat,
          longitude: lon,
          accuracyM: 12,
          summaryPublic: "[Demo Trigger] Connection restored — synced offline SafeTrack queue",
        })
          .then(() => (user?.id ? flushOfflineSafeTrackQueue(user.id) : null))
          .finally(() => setVaultQueueCount(getOfflineQueueCount()));
      } else if (action === "vault_incident_marker") {
        recordIncidentEvent({
          journeyId: safetySessionId || "demo-journey",
          userId: user?.id || "",
          eventType: "user_incident_marker",
          latitude: lat,
          longitude: lon,
          accuracyM: 14,
          summaryPublic: "[Demo Trigger] User-marked incident sealed in Vault",
          sensitivePayload: { demo: true, label: "Manual SafeTrack incident marker" },
        }).then(() => setVaultQueueCount(getOfflineQueueCount()));
      } else if (action === "vehicle_open_scanner") {
        setVehicleVerifyOpen(true);
      } else if (action === "vehicle_confirm_demo_cab") {
        setVerifiedVehicle({
          journey_id: safetySessionId || "demo-journey",
          confirmed_registration: "KA-03-MW-4821",
          boarding_at: nowIso,
          boarding_lat: lat,
          boarding_lon: lon,
          confirmation_status: "confirmed",
          capture_status: "demo_trigger",
        });
      } else if (action === "vehicle_route_deviation") {
        setVehicleMonitorState({
          deviating: true,
          offRouteMetres: 340,
          durationSec: 52,
          progressingTowardDest: false,
          reason: "[Demo Trigger] Vehicle 340m off planned route & moving away from destination",
        });
      } else if (action === "acoustic_burst_crowd" || action === "acoustic_burst_loud") {
        const isLoud = action === "acoustic_burst_loud";
        setIntelLayers((prev) => ({ ...prev, acoustic: true }));
        setShowAcousticPanel(true);
        const obs = {
          id: `demo-ac-${Date.now()}`,
          segment_id: `demo_seg_${lon.toFixed(3)}_${lat.toFixed(3)}`,
          center_lat: lat,
          center_lon: lon,
          latitude: lat,
          longitude: lon,
          soundCategory: isLoud ? "unusually_loud" : "general_crowd_ambience",
          sound_category: isLoud ? "unusually_loud" : "general_crowd_ambience",
          confidence: isLoud ? 0.91 : 0.86,
          soundLevelBand: isLoud ? "very_loud" : "moderate",
          sound_level_band: isLoud ? "very_loud" : "moderate",
          observation_count: 4,
          time_window: acousticWindow,
          source_type: "demo_trigger",
          last_observed_at: nowIso,
          expires_at: expIso,
        };
        setAcousticObservations((prev) => [obs, ...prev]);
        setAcousticSensing((prev) => ({
          ...prev,
          statusLabel: `[Demo Trigger] ${isLoud ? "Unusually loud (91%)" : "Crowd ambience (86%)"}`,
          lastObservation: obs,
        }));
      } else if (action === "road_pothole_anomaly" || action === "road_speed_breaker") {
        const isPothole = action === "road_pothole_anomaly";
        setIntelLayers((prev) => ({ ...prev, roadAnomalies: true }));
        const anomaly = {
          id: `demo-road-${Date.now()}`,
          anomaly_type: isPothole ? "pothole" : "speed_breaker",
          latitude: lat - 0.0009,
          longitude: lon + 0.0008,
          confidence: isPothole ? 0.84 : 0.79,
          confidence_score: isPothole ? 0.84 : 0.79,
          corroboration_count: 3,
          observation_count: 3,
          affected_modes: ["two_wheeler", "car"],
          source: "demo_trigger",
          last_observed_at: nowIso,
          expires_at: expIso,
        };
        setRoadAnomalies((prev) => [anomaly, ...prev]);
        setSelectedIntelMarker({ kind: "road_anomaly", raw: anomaly });
      } else if (action === "coride_open_modal") {
        setCoRideOpen(true);
      } else if (action === "coride_arrival_event") {
        setCoRideOpen(true);
      } else if (action === "gemini_welfare_dark_offroute") {
        setWelfareAlert({
          id: `welfare-demo-${Date.now()}`,
          reason: "Off planned route in a low-activity / dark stretch (290 m off corridor)",
          detail:
            "Low surrounding shop lighting & 290 m route deviation detected. Confirm safety or WAYORA will alert your SafeTrack Guardian by email.",
          offRouteMetres: 290,
          darkStretch: true,
          autoCaptureOnTimeout: Boolean(featurePrefs.enableEmergencyVisibleCapture),
        });
      } else if (action === "gemini_weather_hazard_brief") {
        const summary = [
          activeHazards.length ? `${activeHazards.length} active hazard(s)` : null,
          roadAnomalies.length ? `${roadAnomalies.length} road anomaly marker(s)` : null,
          r?.environmentalHazards?.worstWeather
            ? `${r.environmentalHazards.worstWeather.condition} (${r.environmentalHazards.worstWeather.precipProbPct ?? 0}% rain)`
            : null,
        ]
          .filter(Boolean)
          .join(", ");
        const spoken = summary
          ? `Wayora advisory: detected ${summary}. Drive carefully or ask me to switch to the safest route.`
          : "Wayora advisory: no severe hazards right now, and your route monitors remain active.";
        speakSafetyCheckPrompt(spoken);
        window.dispatchEvent(
          new CustomEvent("wayora:gemini-warning-prompt", {
            detail: {
              autoConnect: false,
              prompt:
                "[SYSTEM SAFETY BRIEFING] Call get_environmental_and_trip_warnings right now and give the user a crisp 1-2 sentence spoken warning about any hazards, heavy rain, flood screening, 2W road anomalies, acoustic spikes, or route deviations.",
            },
          }),
        );
      } else if (action === "speed_breaker_ahead") {
        speakSafetyCheckPrompt("Caution: suspected speed breaker in about 100 metres ahead.");
        setRoadAnomalies((prev) => [
          {
            id: `demo-sb-${Date.now()}`,
            anomaly_type: "speed_breaker",
            latitude: lat + 0.0008,
            longitude: lon + 0.0002,
            confidence: 0.88,
            corroboration_count: 4,
            affected_modes: ["two_wheeler", "car"],
            source: "demo_trigger",
            last_observed_at: nowIso,
            expires_at: expIso,
          },
          ...prev,
        ]);
        window.dispatchEvent(
          new CustomEvent("wayora:gemini-warning-prompt", {
            detail: {
              autoConnect: false,
              prompt: "[ROUTE SAFETY AHEAD] Caution: suspected speed breaker in about 100 metres. Warn the driver naturally.",
            },
          }),
        );
      } else if (action === "sos_start_hd" || action === "sos_gps_only_battery" || action === "sos_stop_all") {
        if (action === "sos_stop_all") {
          setSosCaptureOpen(false);
          window.WayoraNative?.stopNativeDistressStream?.();
        } else if (action === "sos_gps_only_battery") {
          const next = saveFeatureSettings(
            {
              ...featurePrefs,
              guardianShareGps: true,
              guardianShareCamera: false,
              guardianShareMic: false,
              sosVideoQuality: "battery",
            },
            user?.id || "",
          );
          setFeaturePrefs(next);
          window.WayoraNative?.updateNativeDistressChannels?.(false, false, true, "battery");
        } else {
          const next = saveFeatureSettings(
            {
              ...featurePrefs,
              guardianShareGps: true,
              guardianShareCamera: true,
              guardianShareMic: true,
              sosVideoQuality: "hd_video",
            },
            user?.id || "",
          );
          setFeaturePrefs(next);
          setSosCaptureOpen(true);
          void dispatchGuardianSosEmail({
            alertType: "manual_sos",
            reason: "Remote Lab HD SOS Stream started",
            includeStreamLink: true,
          });
        }
      }
    };
    window.addEventListener(DEMO_TRIGGER_EVENT, onDemoTrigger);
    return () => window.removeEventListener(DEMO_TRIGGER_EVENT, onDemoTrigger);
  }, [user?.id, activeNavSample?.coords, position?.coords, r, from?.coords, safetySessionId, acousticWindow, featurePrefs.enableEmergencyVisibleCapture, activeHazards.length, roadAnomalies.length]);

  const exploreBackRef = useRef({});
  exploreBackRef.current = {
    welfareAlert,
    sosCaptureOpen,
    hazardReportOpen,
    vehicleVerifyOpen,
    coRideOpen,
    showAcousticPanel,
    showIntelPanel,
    selectedIntelMarker,
    mobileVoiceOpen,
    insightsTab,
    discovery,
    selectedMapPoi,
    place,
    communitySelected: community.selected,
    communityPicking: community.picking,
    pickingVia,
    mapPickMode,
    pickingHazardPin,
    segment,
    mobileSheet,
    mobileSnap,
    mobilePrevSheet,
    hasRoutes: routes.length > 0,
    atlasApi,
  };
  useEffect(() => {
    const onAndroidBack = (ev) => {
      if (ev.defaultPrevented) return;
      const s = exploreBackRef.current;
      if (s.welfareAlert) { setWelfareAlert(null); ev.preventDefault(); return; }
      if (s.hazardReportOpen) { setHazardReportOpen(false); ev.preventDefault(); return; }
      if (s.vehicleVerifyOpen) { setVehicleVerifyOpen(false); ev.preventDefault(); return; }
      if (s.coRideOpen) { setCoRideOpen(false); ev.preventDefault(); return; }
      if (s.showAcousticPanel) { setShowAcousticPanel(false); ev.preventDefault(); return; }
      if (s.showIntelPanel) { setShowIntelPanel(false); ev.preventDefault(); return; }
      if (s.selectedIntelMarker) { setSelectedIntelMarker(null); ev.preventDefault(); return; }
      if (s.sosCaptureOpen) { setSosCaptureOpen(false); ev.preventDefault(); return; }
      if (s.mobileVoiceOpen) {
        window.dispatchEvent(new Event("wayora:close-gemini"));
        ev.preventDefault();
        return;
      }
      if (s.insightsTab) { setInsightsTab(null); ev.preventDefault(); return; }
      if (s.discovery) { openDiscovery(null); ev.preventDefault(); return; }
      if (s.atlasApi?.closeOpenPopup?.()) { ev.preventDefault(); return; }
      if (s.atlasApi?.isWeatherOpen?.()) {
        s.atlasApi.closeWeather();
        ev.preventDefault();
        return;
      }
      if (s.selectedMapPoi || s.place) {
        setSelectedMapPoi(null);
        pick("");
        if (s.mobileSheet === "place") {
          setMobileSheet(
            s.mobilePrevSheet && s.mobilePrevSheet !== "place"
              ? s.mobilePrevSheet
              : s.hasRoutes
                ? "routes"
                : null,
          );
          setMobileSnap(s.mobilePrevSheet === "routes" || s.hasRoutes ? "peek" : "half");
        }
        ev.preventDefault();
        return;
      }
      if (s.communitySelected) {
        community.select(null);
        if (s.mobileSheet === "report") {
          setMobileSheet(
            s.mobilePrevSheet && s.mobilePrevSheet !== "report"
              ? s.mobilePrevSheet
              : s.hasRoutes
                ? "routes"
                : null,
          );
          setMobileSnap("peek");
        }
        ev.preventDefault();
        return;
      }
      if (s.pickingVia || s.mapPickMode || s.pickingHazardPin || s.communityPicking) {
        setPickingVia(false);
        setMapPickMode(null);
        setPickingHazardPin(false);
        community.pick(false);
        ev.preventDefault();
        return;
      }
      if (s.segment) { setSegment(null); ev.preventDefault(); return; }
      const navEv = new CustomEvent("wayora:close-nav-steps", { cancelable: true });
      window.dispatchEvent(navEv);
      if (navEv.defaultPrevented) {
        ev.preventDefault();
        return;
      }
      if (s.mobileSheet) {
        if (s.mobileSnap === "full") setMobileSnap("half");
        else if (s.mobileSnap === "half" && s.mobileSheet === "routes") setMobileSnap("peek");
        else setMobileSheet(null);
        ev.preventDefault();
      }
    };
    window.addEventListener("wayora:android-back", onAndroidBack);
    return () => window.removeEventListener("wayora:android-back", onAndroidBack);
  }, []);

  async function handleWelfareConfirmSafe(replySource = "tap") {
    const active = welfareAlert;
    setWelfareAlert(null);
    const coords = navGps?.coords || position?.coords || from?.coords || null;
    await recordIncidentEvent({
      userId: user?.id || "",
      journeyId: safetySessionId || "wayora-trip",
      eventType: "user_confirmed_safe",
      latitude: coords ? coords[1] : null,
      longitude: coords ? coords[0] : null,
      accuracyM: Math.round((navGps?.accuracy ?? position?.accuracy) || 20),
      summaryPublic: `Safety check confirmed OK via ${replySource}${active?.darkStretch ? " (dark off-route stretch)" : ""}`,
    });
    speakSafetyCheckPrompt("Glad you are safe. Continuing normal Wayora monitoring.");
  }

  async function dispatchGuardianSosEmail({
    alertType = "manual_sos",
    reason = "Emergency SOS Guardian alert activated",
    offRouteMetres = 0,
    includeStreamLink = true,
    force = false,
  } = {}) {
    const cfg = loadSafetyConfig(user?.id || "");
    const recipient = String(cfg?.guardianEmail || "").trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient)) {
      const msg = "No Guardian email saved — add one in Settings -> Profile & Guardian to send SOS emails.";
      setSosEmailStatus({ state: "missing_email", to: "", detail: msg, at: Date.now() });
      setGeo(msg);
      return { ok: false, reason: "missing_guardian_email" };
    }
    const now = Date.now();
    if (!force && now - lastSosMailSentRef.current < 90_000) {
      return { ok: true, skippedCooldown: true, recipientEmail: recipient };
    }
    lastSosMailSentRef.current = now;
    setSosEmailStatus({ state: "sending", to: recipient, detail: `Sending SOS email to ${recipient}…`, at: now });

    let coords = navGps?.coords || activeNavSample?.coords || position?.coords || from?.coords || null;
    if (!coords && typeof navigator !== "undefined" && navigator.geolocation) {
      coords = await new Promise((resolve) => {
        navigator.geolocation.getCurrentPosition(
          (p) => resolve(browserCoordinate(p.coords)),
          () => resolve(null),
          { enableHighAccuracy: false, maximumAge: 30000, timeout: 4000 },
        );
      });
    }

    const jId = safetySessionId || "wayora-trip";
    try {
      await sendBrevoDeviationAlert({
        alertType,
        distressStreamActive: Boolean(includeStreamLink),
        config: {
          ...cfg,
          customNote: reason || cfg.customNote,
        },
        userId: user?.id || "",
        travelerName:
          cfg.senderName ||
          user?.user_metadata?.full_name ||
          user?.email?.split("@")[0] ||
          "Wayora Commuter",
        destinationLabel: to.label || "Planned destination",
        plannedRouteLabel: verifiedVehicle?.confirmed_registration
          ? `Plate ${verifiedVehicle.confirmed_registration}`
          : "Active Wayora Route",
        coords,
        offRouteMetres: offRouteMetres ?? Math.round(navProgress?.distanceFromRouteM || 0),
        accuracyM: navGps?.accuracy ?? position?.accuracy ?? null,
        sessionId: jId,
      });
      const okMsg = `SOS alert email delivered to ${recipient} ✓`;
      setSosEmailStatus({ state: "sent", to: recipient, detail: okMsg, at: Date.now() });
      setGeo(okMsg);
      return { ok: true, recipientEmail: recipient };
    } catch (err) {
      lastSosMailSentRef.current = 0;
      const errMsg = `SOS email failed (${err?.message || "network error"}) — tap Send SOS Email to retry.`;
      setSosEmailStatus({ state: "error", to: recipient, detail: errMsg, at: Date.now() });
      setGeo(errMsg);
      return { ok: false, error: err?.message || "send_failed" };
    }
  }

  function openSosAndAlertGuardian(reason = "Traveler opened Live SOS Guardian Stream") {
    setSosCaptureOpen(true);
    void dispatchGuardianSosEmail({
      alertType: "manual_sos",
      reason,
      offRouteMetres: Math.round(navProgress?.distanceFromRouteM || 0),
      includeStreamLink: true,
    });
  }

  async function handleWelfareEscalateNow(alertObj, isTimeout = false) {
    setWelfareAlert(null);
    const coords = navGps?.coords || position?.coords || from?.coords || null;
    const jId = safetySessionId || "wayora-trip";
    const offMetres = alertObj?.offRouteMetres ?? Math.round(navProgress?.distanceFromRouteM || 0);
    await recordIncidentEvent({
      userId: user?.id || "",
      journeyId: jId,
      eventType: isTimeout ? "welfare_no_response_escalation" : "user_triggered_guardian_alert",
      latitude: coords ? coords[1] : null,
      longitude: coords ? coords[0] : null,
      accuracyM: Math.round((navGps?.accuracy ?? position?.accuracy) || 25),
      summaryPublic: isTimeout
        ? `No reply to spoken safety check (${offMetres}m off route) — Guardian alert initiated`
        : "Traveler requested immediate Guardian safety alert",
      sensitivePayload: {
        reason: alertObj?.reason || "",
        verifiedVehicle: verifiedVehicle?.confirmed_registration || null,
        timeoutEscalation: isTimeout,
      },
    });
    setVaultQueueCount(getOfflineQueueCount());

    const shouldCapture = Boolean(
      alertObj?.autoCaptureOnTimeout ??
        alertObj?.includeLiveCapture ??
        featurePrefs.enableEmergencyVisibleCapture,
    );
    if (shouldCapture) {
      setSosCaptureOpen(true);
    }
    const safetyCfg = loadSafetyConfig(user?.id || "") || {};
    const gEmail = String(safetyCfg.guardianEmail || "").trim();
    const hasValidGuardianEmail = Boolean(gEmail && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(gEmail));
    if (!hasValidGuardianEmail) {
      speakSafetyCheckPrompt(
        "No Guardian email is set yet. Tell me your Guardian's email or add it in Settings.",
      );
      return { ok: false, error: "guardian_email_missing" };
    }
    const mailRes = await dispatchGuardianSosEmail({
      alertType: isTimeout ? "welfare_timeout" : "manual_sos",
      reason: isTimeout
        ? `Unanswered WAYORA spoken welfare check after ${alertObj?.reason || "off-route in dark stretch"}.`
        : `Traveler pressed Alert Guardian during WAYORA safety check (${alertObj?.reason || ""}).`,
      offRouteMetres: offMetres,
      includeStreamLink: shouldCapture,
      force: true,
    });
    speakSafetyCheckPrompt(
      mailRes.ok
        ? "Guardian email warning sent and logged in your SafeTrack Vault."
        : "Safety escalation logged in your SafeTrack Vault.",
    );
    return mailRes;
  }

  // Automatic spoken welfare trigger during navigation when off-route in a dark/low-activity stretch or severe vehicle deviation
  useEffect(() => {
    if (!navActive || !featurePrefs.enableGeminiProactiveWelfare || welfareAlert) return;
    const now = Date.now();
    if (now - lastWelfareAutoAtRef.current < 180_000) return;

    const hourIst = Number(DateTime.now().setZone("Asia/Kolkata").toFormat("H"));
    const isNight = hourIst >= 20 || hourIst < 6;
    const isDarkRoute = (r?.longest || 0) >= 120 || isNight;
    const offRoute = Boolean(navProgress?.isOffRoute);
    const severeVehicleDev = Boolean(vehicleMonitorState?.alertGuardian);

    if ((offRoute && isDarkRoute) || severeVehicleDev) {
      lastWelfareAutoAtRef.current = now;
      const distM = Math.round(
        severeVehicleDev ? vehicleMonitorState.offRouteMetres || 0 : navProgress?.distanceFromRouteM || 0,
      );
      setWelfareAlert({
        id: `welfare-auto-${now}`,
        reason: severeVehicleDev
          ? `Unexpected vehicle deviation (${distM} m off planned corridor)`
          : `Off planned route (${distM} m) in a low-activity / dark corridor`,
        detail: "Confirm you are fine or WAYORA will automatically email your SafeTrack Guardian.",
        offRouteMetres: distM,
        darkStretch: isDarkRoute,
        autoCaptureOnTimeout: Boolean(featurePrefs.enableEmergencyVisibleCapture),
      });
    }
  }, [navActive, navProgress?.isOffRoute, navProgress?.distanceFromRouteM, vehicleMonitorState?.alertGuardian, vehicleMonitorState?.offRouteMetres, featurePrefs.enableGeminiProactiveWelfare, featurePrefs.enableEmergencyVisibleCapture, r?.longest, welfareAlert]);

  useEffect(() => {
    if ((!navActive && !sosCaptureOpen) || !safetySessionId) {
      liveBroadcasterRef.current?.stop();
      liveBroadcasterRef.current = null;
      return;
    }
    const broadcaster = createLiveTrackBroadcaster(safetySessionId);
    liveBroadcasterRef.current = broadcaster;
    if (sosCaptureOpen && !navActive && position?.coords) {
      broadcaster.push({
        travelerName:
          user?.user_metadata?.full_name || user?.email?.split("@")[0] || "Wayora Commuter",
        destinationLabel: to.label || "Live SOS Check-in",
        coords: position.coords,
        offRouteMetres: 0,
        thresholdMeters: 500,
        connectionState: networkOnline ? "online" : "offline",
        pendingQueueCount: vaultQueueCount,
        batteryPct: deviceBattery.level,
        isCharging: deviceBattery.charging,
        ownerEmail: String(user?.email || "").trim().toLowerCase(),
        driveFolderLink: getLinkedWayoraDriveFolder()?.webViewLink || "",
      });
    }
    const unsubGuardianCtrl = subscribeGuardianStreamCommands(safetySessionId, (cmd) => {
      const ownerEmail = String(user?.email || "").trim().toLowerCase();
      if (!ownerEmail || !cmd?.byEmail || cmd.byEmail !== ownerEmail) return;
      // Remote control may ONLY toggle video/mic to save battery — never live GPS location
      setFeaturePrefs((prev) => {
        const nextVideo =
          typeof cmd.shareVideo === "boolean" ? cmd.shareVideo : prev.sosShareVideo !== false;
        const nextAudio =
          typeof cmd.shareAudio === "boolean" ? cmd.shareAudio : prev.sosShareAudio !== false;
        const next = saveFeatureSettings(
          {
            ...prev,
            sosShareVideo: nextVideo,
            sosShareAudio: nextAudio,
            sosShareGps: true,
          },
          user?.id || "",
        );
        window.WayoraNative?.updateNativeDistressChannels?.(
          nextVideo,
          nextAudio,
          true,
          next.sosVideoQuality || "battery",
        );
        return next;
      });
    });
    return () => {
      unsubGuardianCtrl();
      broadcaster.stop();
      liveBroadcasterRef.current = null;
    };
  }, [navActive, sosCaptureOpen, r, user?.id, safetySessionId]);

  useEffect(() => {
    if (!user?.id || !navActive || !r || !navProgress || simActive) {
      guardianDriftTicksRef.current = 0;
      return;
    }
    const cfg = loadSafetyConfig(user.id);
    const liveCoords = activeNavSample?.coords || position?.coords;
    const origRoute = originalNavRouteRef.current || r;
    // Measure drift strictly from the original planned route, even if the map rerouted
    let originalDriftM = navProgress.offRouteMetres;
    if (origRoute?.line && Array.isArray(liveCoords) && liveCoords.length >= 2) {
      try {
        originalDriftM = Math.round(
          nearest(origRoute.line, {
            type: "Point",
            coordinates: liveCoords,
          }).properties.dist * 1000,
        );
      } catch {
        originalDriftM = navProgress.offRouteMetres;
      }
    }

    const nowPush = Date.now();
    const lastPush = liveBroadcasterRef.current?._lastPushAt || 0;
    if (cfg.enabled && cfg.includeLiveLocation && liveCoords && (nowPush - lastPush >= 2500 || originalDriftM >= (cfg.deviationMeters || 500))) {
      if (liveBroadcasterRef.current) liveBroadcasterRef.current._lastPushAt = nowPush;
      liveBroadcasterRef.current?.push({
        travelerName:
          user?.user_metadata?.full_name || user?.email?.split("@")[0] || "Wayora Commuter",
        destinationLabel: to.label || "Planned destination",
        coords: liveCoords,
        routeCoords: origRoute.line?.coordinates,
        offRouteMetres: originalDriftM,
        thresholdMeters: cfg.deviationMeters,
        speedMs: activeNavSample?.speed,
        accuracyM: activeNavSample?.accuracy,
        connectionState: networkOnline ? "online" : "offline",
        pendingQueueCount: vaultQueueCount,
        batteryPct: deviceBattery.level,
        isCharging: deviceBattery.charging,
        ownerEmail: String(user?.email || "").trim().toLowerCase(),
        driveFolderLink: getLinkedWayoraDriveFolder()?.webViewLink || "",
        vehicleInfo: verifiedVehicle
          ? {
              plate: verifiedVehicle.confirmed_registration,
              confirmed: verifiedVehicle.confirmation_status === "user_confirmed",
              boardedAt: verifiedVehicle.boarding_timestamp,
            }
          : null,
      });
    }

    // Extended Vehicle & Deviation Progress Monitoring (Phase 3)
    const nowTs = Date.now();
    if (originalDriftM >= (cfg.deviationMeters || 500)) {
      if (!deviationStartedAtRef.current) deviationStartedAtRef.current = nowTs;
    } else {
      deviationStartedAtRef.current = 0;
    }
    const devDurationSec = deviationStartedAtRef.current
      ? (nowTs - deviationStartedAtRef.current) / 1000
      : 0;
    const vMonitor = evaluateVehicleRouteMonitoring({
      currentCoords: liveCoords,
      previousCoords: prevCoordsRef.current,
      destinationCoords: to.coords,
      offRouteMetres: originalDriftM,
      deviationDurationSec: devDurationSec,
      thresholdMeters: cfg.deviationMeters || 500,
      activeHazards,
      prevDestDistM: prevDestDistRef.current,
    });
    setVehicleMonitorState(vMonitor);
    prevCoordsRef.current = liveCoords || prevCoordsRef.current;
    if (Number.isFinite(vMonitor.destDistM)) prevDestDistRef.current = vMonitor.destDistM;

    const verdict = shouldTriggerDeviationAlert(
      originalDriftM,
      cfg,
      guardianLastAlertRef.current,
    );
    if (!verdict.trigger) {
      if (verdict.reason === "within_route") guardianDriftTicksRef.current = 0;
      return;
    }
    guardianDriftTicksRef.current += 1;
    // Require 2 consecutive off-route ticks past threshold to avoid brief GPS bounce
    if (guardianDriftTicksRef.current < 2 || guardianSendingRef.current) return;

    guardianSendingRef.current = true;
    guardianLastAlertRef.current = Date.now();
    guardianDriftTicksRef.current = 0;
    const travelerName =
      user?.user_metadata?.full_name || user?.email?.split("@")[0] || "Wayora Commuter";
    sendBrevoDeviationAlert({
      alertType: vehicleMonitorState?.alertGuardian ? "vehicle_deviation" : "deviation",
      distressStreamActive: Boolean(sosCaptureOpen),
      config: cfg,
      userId: user.id,
      travelerName,
      destinationLabel: to.label || "Planned destination",
      plannedRouteLabel: origRoute.label || `Original Route (${mode})`,
      coords: liveCoords,
      offRouteMetres: originalDriftM,
      accuracyM: activeNavSample?.accuracy,
      sessionId: safetySessionId,
    })
      .then(() => {
        setGeo(
          `Guardian alerted ${cfg.guardianName || cfg.guardianEmail} (${originalDriftM} m from original route)`,
        );
      })
      .catch(() => {})
      .finally(() => {
        guardianSendingRef.current = false;
      });
  }, [
    navActive,
    simActive,
    r,
    navProgress,
    activeNavSample,
    position,
    to.label,
    routes,
    mode,
    user,
    safetySessionId,
  ]);

  async function resolveLiveGps({ forceRefresh = false } = {}) {
    const activeSample = !forceRefresh && (navGps?.coords ? navGps : position);
    if (activeSample?.coords) {
      let address = from?.coords ? from.label : null;
      if (!address) {
        address = await reverse(activeSample.coords).catch(() => null);
        if (address) {
          setFrom((curr) => ({ label: address, coords: curr.coords || activeSample.coords }));
        }
      }
      return {
        ok: true,
        coords: activeSample.coords,
        lat: Number(activeSample.coords[1].toFixed(6)),
        lng: Number(activeSample.coords[0].toFixed(6)),
        accuracyM: Math.round(activeSample.accuracy || 25),
        address: address || "Current GPS coordinates",
        source: navGps?.coords ? "active_navigation_gps" : "live_gps_state",
      };
    }

    if (!window.isSecureContext || !navigator.geolocation) {
      return {
        error: "unavailable",
        message: "Browser geolocation is not supported or page is not in a secure context.",
      };
    }

    return new Promise((resolve) => {
      navigator.geolocation.getCurrentPosition(
        async (pos) => {
          const coords = browserCoordinate(pos.coords);
          if (!coords) {
            resolve({ error: "position_unavailable", message: "Received invalid GPS coordinates." });
            return;
          }
          const fix = { coords, accuracy: pos.coords.accuracy || 25, timestamp: pos.timestamp };
          setPosition(fix);
          const label = await reverse(coords).catch(() => null);
          setFrom((curr) => ({
            label: label || (curr.coords ? curr.label : "Your current location"),
            coords,
          }));
          setGeo("");
          resolve({
            ok: true,
            coords,
            lat: Number(coords[1].toFixed(6)),
            lng: Number(coords[0].toFixed(6)),
            accuracyM: Math.round(fix.accuracy),
            address: label || "Current GPS coordinates",
            source: "browser_geolocation",
          });
        },
        (err) => {
          const code =
            err?.code === 1
              ? "permission_denied"
              : err?.code === 3
                ? "timeout"
                : "position_unavailable";
          resolve({
            error: code,
            message:
              code === "permission_denied"
                ? "Browser location permission was denied. Ask the user to allow Location access in the address bar."
                : err?.message || "Unable to acquire live GPS location right now.",
          });
        },
        { enableHighAccuracy: true, maximumAge: forceRefresh ? 0 : 15000, timeout: 8000 },
      );
    });
  }

  function getVoiceContext() {
    const activeCoords = navGps?.coords || position?.coords || null;
    return {
      gpsLocation: activeCoords
        ? {
            coords: activeCoords,
            lat: Number(activeCoords[1].toFixed(6)),
            lng: Number(activeCoords[0].toFixed(6)),
            accuracyM: Math.round((navGps?.accuracy ?? position?.accuracy) || 0),
            address: from.label || null,
          }
        : null,
      from: {
        label: from.label || (from.coords ? "Current GPS" : null),
        coords: from.coords || null,
      },
      to: {
        label: to.label || null,
        coords: to.coords || null,
      },
      travelMode: mode,
      departureIst: date,
      selectedRouteId: selected || null,
      communityReportsCount: community.reports?.length || 0,
      routeCamerasCount: routeCameras?.length || 0,
      acoustic: {
        timeWindow: acousticWindow,
        layerEnabled: Boolean(intelLayers.acoustic),
        observationsCount: acousticObservations.length,
        sensingRunning: Boolean(acousticSensing.running),
        lastObservation: acousticSensing.lastObservation || null,
        routeSummary: r?.acousticIntelligence?.summary || null,
      },
      battery: deviceBattery,
      driveSosFolder: getLinkedWayoraDriveFolder(),
      selectedRouteSummary: r
        ? {
            id: r.id,
            score: r.score,
            components: r.components || null,
            placesCount: r.places?.length || 0,
            openShops: r.activity,
            longestDarkGapM: r.longest ? Math.round(r.longest) : null,
            helpPointsCount: r.help?.length || 0,
          }
        : null,
      liveTrafficOverlay: showTraffic
        ? trafficData
          ? {
              provider: trafficData.provider,
              liveMin: trafficData.liveMin,
              delayMin: trafficData.delayMin,
              jamPct: trafficData.jamPct,
            }
          : { status: trafficLoading ? "loading" : trafficError || "active" }
        : "off",
      navigation: navActive
        ? {
            active: true,
            offRoute: Boolean(navProgress?.isOffRoute),
            nextInstruction:
              navProgress?.upcomingTurnStep?.instruction ||
              navProgress?.nextStep?.instruction ||
              navProgress?.activeStep?.instruction,
            distanceToNextTurnM: navProgress?.distanceToNextTurnM,
          }
        : { active: false },
      routes: routes.map((rt, idx) => ({
        letter: `Route ${String.fromCharCode(65 + idx)}`,
        id: rt.id,
        minutes: Math.ceil(rt.time / 60),
        km: Number((rt.distance / 1000).toFixed(2)),
        score: rt.score,
        components: rt.components || null,
        scoringPending: Boolean(rt.scoringPending),
        openShops: rt.activity,
        helpPoints: rt.help?.length || 0,
        majorRoadPct: rt.road !== null ? Math.round(rt.road * 100) : null,
        longestDarkGapM: rt.longest ? Math.round(rt.longest) : null,
        turns: rt.turns,
      })),
    };
  }

  async function resolveVoiceCenter() {
    let center = navGps?.coords || position?.coords || from.coords || null;
    let centerSource = navGps?.coords || position?.coords ? "live_gps" : from.coords ? "origin" : "";
    if (!center) {
      const gpsRes = await resolveLiveGps();
      if (gpsRes?.coords) {
        center = gpsRes.coords;
        centerSource = gpsRes.source;
      }
    }
    if (!center) {
      center = [77.5946, 12.9716];
      centerSource = "bengaluru_center_fallback";
    }
    const passMillis = liveNowSync
      ? Date.now()
      : DateTime.fromISO(date, { zone }).toMillis() || Date.now();
    return { center, centerSource, passMillis };
  }

  function compactBusStop(stop) {
    return {
      stopName: stop.stopName,
      distanceM: stop.distanceMetres,
      activeAtPass: stop.activeAtPass,
      activeWindow: stop.activeWindow,
      totalRoutes: stop.totalRoutes,
      upcoming: (stop.upcoming || []).slice(0, 4).map((u) => ({
        routeNo: u.routeNo,
        headsign: u.headsign,
        timeStr: u.timeStr,
        inMin: u.inMin,
      })),
      firstMorning: (stop.firstMorning || []).slice(0, 3).map((m) => ({
        routeNo: m.routeNo,
        headsign: m.headsign,
        timeStr: m.timeStr,
      })),
      topRoutes: (stop.routes || []).slice(0, 6).map((rt) => `${rt.routeNo} -> ${rt.headsign} (${rt.firstStr}-${rt.lastStr})`),
    };
  }

  async function handleVoiceToolCall(name, args = {}) {
    if (name === "get_live_location") {
      return resolveLiveGps({ forceRefresh: Boolean(args.forceRefresh) });
    }
    if (name === "get_trip_context") {
      return getVoiceContext();
    }
    if (name === "get_bus_schedule") {
      const { center, centerSource, passMillis } = await resolveVoiceCenter();
      const radiusM = Math.min(4000, Math.max(250, Number(args.radiusM) || 1500));
      const [nearbyStops, corridorSummary] = await Promise.all([
        findNearbyBusSchedules({
          coords: center,
          stopName: args.stopName || "",
          destinationQuery: args.destinationQuery || "",
          routeNo: args.routeNo || "",
          radiusM,
          passMillis,
          limit: 3,
        }).catch(() => []),
        r?.line?.coordinates
          ? findBusStopsAlongRoute(r.line.coordinates, passMillis, 220).catch(() => null)
          : Promise.resolve(null),
      ]);

      if (nearbyStops[0]?.coords) {
        const top = nearbyStops[0];
        const poiObj = {
          id: `bmtc:${top.stopId}`,
          coords: top.coords,
          group: "transport",
          displayGroup: "BMTC Bus Stop",
          distanceM: top.distanceMetres,
          metres: top.distanceMetres,
          status: top.activeAtPass ? "Listed open" : "Schedule available",
          schedule: top.activeWindow ? `BMTC service ${top.activeWindow}` : "BMTC GTFS timetable",
          p: {
            name: top.stopName,
            formatted: `BMTC Stop ${top.stopId} · ${top.totalRoutes} route(s)`,
            categories: ["public_transport.bus"],
          },
        };
        setSelectedMapPoi(poiObj);
        pick(poiObj.id);
      }

      return {
        scheduleType: "BMTC GTFS timetable (scheduled IST departures)",
        currentTimeIst: DateTime.fromMillis(passMillis, { zone }).toFormat("h:mm a"),
        centerSource,
        stopCount: nearbyStops.length,
        stops: nearbyStops.map(compactBusStop),
        routeCorridorBusSummary: corridorSummary
          ? {
              totalStopsOnRoute: corridorSummary.stops?.length || 0,
              activeStopsAtPassTime: corridorSummary.activeCount,
              totalUniqueRoutesServed: corridorSummary.totalRoutesServed,
            }
          : null,
      };
    }
    if (name === "get_map_safety_insights") {
      const { center, centerSource } = await resolveVoiceCenter();
      const [nearbyCameras, routeCctv, liveTrafficRes] = await Promise.all([
        findNearbyCameras(center, 600).catch(() => []),
        r && !routeCameras?.length
          ? loadCameraEvidence(r).catch(() => null)
          : Promise.resolve(null),
        r && !trafficData
          ? fetchGoogleTrafficRoute(r).catch(() => null)
          : Promise.resolve(null),
      ]);

      const routeCamsList = routeCameras?.length
        ? routeCameras
        : routeCctv?.mapped?.cameras || [];
      if (routeCctv?.mapped?.cameras?.length && !routeCameras?.length) {
        setRouteCameras(routeCctv.mapped.cameras);
      }
      const sections = r ? streetSections(r) : [];
      const quietDarkStretches = sections
        .filter((s) => s.level.includes("Quiet") || s.level.includes("Fewer"))
        .slice(0, 6)
        .map((s) => ({
          sectionIndex: s.index + 1,
          level: s.level,
          openShops: s.open,
          totalBusinesses: s.businesses,
        }));

      return {
        centerCoords: center,
        centerSource,
        nearbyCctvCountWithin600m: nearbyCameras.length,
        nearbyCctvSample: nearbyCameras.slice(0, 6),
        selectedRouteId: r?.id || null,
        score: r?.score ?? null,
        components: r?.components || null,
        openPlacesCount: r?.open?.length || 0,
        knownHoursCount: r?.known?.length || 0,
        totalPlacesCount: r?.places?.length || 0,
        longestDarkGapM: r?.longest ? Math.round(r.longest) : null,
        quietDarkStretches,
        routeCctvCamerasCount: routeCamsList.length,
        acousticObservationsCount: acousticObservations?.length || 0,
        communityReportsCount: community.reports?.length || 0,
        recentCommunityReports: (community.reports || []).slice(0, 8).map((rep) => ({
          kind: rep.kind || rep.type || "report",
          note: rep.note || rep.description || "",
          coords: rep.coords || null,
          createdAt: rep.created_at || null,
        })),
        liveTraffic: trafficData || liveTrafficRes || (showTraffic ? { status: "active" } : "unavailable"),
      };
    }
    if (name === "find_nearby_places") {
      const query = String(args.query || "").trim();
      if (!query) return { error: "Provide a search query like 'bus stand', 'metro', or 'pharmacy'." };

      const { center, centerSource, passMillis } = await resolveVoiceCenter();
      const { categories } = inferPlaceSearchCategories(query);
      const isBusQuery = categories?.includes("public_transport.bus") || /\b(bus|bmtc|transit)\b/i.test(query);
      const isMetroQuery = categories?.includes("public_transport.subway") || /\b(metro|subway|namma)\b/i.test(query);
      const radiusM = Math.min(6000, Math.max(250, Number(args.radiusM) || (isMetroQuery ? 5000 : 1800)));
      const dLat = radiusM / 111320;
      const dLng = radiusM / (111320 * Math.max(0.2, Math.cos((center[1] * Math.PI) / 180)));
      const bbox = {
        west: center[0] - dLng,
        south: center[1] - dLat,
        east: center[0] + dLng,
        north: center[1] + dLat,
      };

      const [ovItems, geoHits, catRes, bmtcStops, metroStations, metroSchedules] = await Promise.all([
        fetchLocalOvertureInBbox(bbox, AbortSignal.timeout(1800)).catch(() => []),
        geocodePlace(query, AbortSignal.timeout(2200), false, center).catch(() => []),
        categories
          ? request(
              "v2/places",
              {
                categories,
                filter: `circle:${center[0]},${center[1]},${radiusM}`,
                bias: `proximity:${center[0]},${center[1]}`,
                limit: 10,
              },
              AbortSignal.timeout(2500),
            ).catch(() => ({ features: [] }))
          : Promise.resolve({ features: [] }),
        isBusQuery
          ? findNearbyBusSchedules({
              coords: center,
              stopName: query,
              radiusM,
              passMillis,
              limit: 2,
            }).catch(() => [])
          : Promise.resolve([]),
        isMetroQuery ? loadMetroStations().catch(() => []) : Promise.resolve([]),
        isMetroQuery
          ? findNearbyMetroSchedules({
              coords: center,
              radiusM: Math.max(radiusM, 5000),
              passMillis,
              limit: 4,
            }).catch(() => [])
          : Promise.resolve([]),
      ]);

      const circleItems = (catRes?.features || [])
        .map((f) => {
          const coords = f?.geometry?.coordinates;
          const p = f?.properties;
          if (!p || !Array.isArray(coords) || coords.length < 2) return null;
          const catStr = (p.categories || []).join(",");
          const group = catStr.includes("hospital")
            ? "hospital"
            : catStr.includes("healthcare") || catStr.includes("pharmacy")
              ? "clinic"
              : catStr.includes("police")
                ? "support"
                : catStr.includes("public_transport")
                  ? "transport"
                  : catStr.includes("fuel") || catStr.includes("parking")
                    ? "fuel"
                    : "activity";
          return {
            id: p.place_id || `circle:${p.name || ""}|${coords.join(",")}`,
            p,
            coords,
            group,
            displayGroup: p.categories?.[0] || group,
            status: "Listed nearby",
          };
        })
        .filter(Boolean);
      const searchHits = (geoHits || []).map((g) => ({
        id: g.id || `geo:${g.label}`,
        label: g.label,
        coords: g.coords,
        group: categories?.includes("public_transport") ? "transport" : "activity",
        displayGroup: "Nearby match",
        status: "Listed nearby",
        p: { name: g.label, formatted: g.label, categories: [] },
      }));

      const metroHits = (metroStations || []).map((s) => ({
        id: `metro:${s.name}`,
        label: s.name,
        coords: s.coords,
        group: "transport",
        displayGroup: "Namma Metro",
        status: "Metro Station",
        p: {
          name: `${s.name} Metro Station`,
          formatted: s.formatted,
          categories: ["public_transport.subway", "public_transport"],
        },
      }));

      const combined = [...(r?.places || []), ...metroHits, ...(circleItems || []), ...(ovItems || []), ...searchHits];
      const ranked = rankNearbyPlaces({
        items: combined,
        centerCoords: center,
        query,
        radiusM,
        onlyOpen: Boolean(args.onlyOpen),
        distanceFn: haversineMetres,
        limit: 4,
      });

      if (!isBusQuery && ranked[0]?.item?.p?.place_id && !ranked[0].item.p.opening_hours) {
        const pid = ranked[0].item.p.place_id;
        if (typeof pid === "string" && !pid.includes(":")) {
          const extra = await detail(pid, AbortSignal.timeout(1500)).catch(() => null);
          if (extra?.opening_hours) {
            ranked[0].openingHours = extra.opening_hours;
            ranked[0].item.p = { ...ranked[0].item.p, ...extra };
          }
        }
      }

      if (ranked[0]?.item) {
        setSelectedMapPoi({ ...ranked[0].item, distanceM: ranked[0].distanceM });
        if (ranked[0].item.id) pick(ranked[0].item.id);
      }

      return {
        query,
        centerSource,
        count: ranked.length,
        places: ranked.map(({ item, name, distanceM, status, openingHours }) => ({
          name,
          distanceM,
          status,
          coords: item?.coords || null,
          ...(openingHours ? { openingHours } : {}),
        })),
        ...(isBusQuery && bmtcStops.length ? { bmtcBusSchedules: bmtcStops.map(compactBusStop) } : {}),
        ...(isMetroQuery && metroSchedules?.length
          ? {
              metroSchedules: metroSchedules.map((m) => ({
                stationName: m.stationName,
                distanceM: m.distanceM,
                lines: m.lines,
                todayDay: m.todayDay,
                todayFirst: m.todayFirst,
                todayLast: m.todayLast,
                activeNow: m.activeAtPass,
                dailyTimings: m.dailyTimings,
                frequency: m.frequency,
                terminiNote: m.lineDetails?.[0]?.terminiNote || "",
              })),
            }
          : {}),
      };
    }
    if (name === "update_trip_settings") {
      const nextMode = ["walk", "motorcycle", "drive", "bus"].includes(args.mode) ? args.mode : mode;
      if (nextMode !== mode) setMode(nextMode);
      let nextDate = date;
      if (args.departure === "now") {
        setLiveNowSync(true);
        nextDate = DateTime.now().setZone(zone).toFormat("yyyy-MM-dd'T'HH:mm");
        setDate(nextDate);
      } else if (typeof args.departure === "string" && args.departure.length >= 10) {
        setLiveNowSync(false);
        nextDate = args.departure;
        setDate(nextDate);
      }
      if (from?.coords && to?.coords) {
        void compare(null, nextMode, width, pages, from, to);
      }
      return { travelMode: nextMode, departureIst: nextDate, refreshedRoutes: Boolean(from?.coords && to?.coords) };
    }
    if (name === "toggle_live_traffic") {
      const enabled = Boolean(args.enabled);
      setShowTraffic(enabled);
      return { liveTrafficEnabled: enabled };
    }
    if (name === "select_route") {
      if (!routes.length) return { error: "No routes calculated yet." };
      const q = String(args.target || "").toLowerCase();
      let match = null;
      if (q.includes("fast")) {
        match = [...routes].sort((a, b) => a.time - b.time)[0];
      } else if (q.includes("safe") || q.includes("best") || q.includes("high")) {
        match = [...routes].sort((a, b) => (b.score ?? 0) - (a.score ?? 0))[0];
      } else {
        const letterMatch = q.match(/\b([a-d])\b/);
        if (letterMatch) {
          const idx = letterMatch[1].charCodeAt(0) - 97;
          match = routes[idx] || null;
        }
        if (!match) {
          match = routes.find((rt) => rt.id.toLowerCase().includes(q));
        }
      }
      if (!match) return { error: `Could not match route '${args.target}'.` };
      stopNavigation();
      setSegment(null);
      select(match.id);
      pick("");
      return {
        selected: match.id,
        minutes: Math.ceil(match.time / 60),
        km: Number((match.distance / 1000).toFixed(2)),
        score: match.score,
      };
    }
    if (name === "plan_route") {
      const targetMode = ["walk", "motorcycle", "drive", "bus"].includes(args.mode) ? args.mode : mode;
      if (targetMode !== mode) setMode(targetMode);
      if (navActive) {
        stopNavigation();
      }
      setSelectedMapPoi(null);
      community.select(null);
      const bias = navGps?.coords || position?.coords || from.coords || [77.5946, 12.9716];
      let nextFrom = from;
      if (args.fromQuery) {
        const hits = await geocodePlace(args.fromQuery, undefined, true, bias).catch(() => []);
        if (!hits.length) return { error: `Could not find origin '${args.fromQuery}'.` };
        nextFrom = hits[0];
        setFrom(nextFrom);
      }
      if (!nextFrom?.coords) {
        const gpsRes = await resolveLiveGps();
        if (gpsRes?.coords) {
          nextFrom = { label: gpsRes.address || "Current GPS", coords: gpsRes.coords };
          setFrom(nextFrom);
        }
      }
      if (!nextFrom?.coords) return { error: "Origin GPS/address is not set yet. Allow location permission or name a starting place." };
      const toHits = await geocodePlace(args.toQuery, undefined, true, nextFrom.coords).catch(
        () => [],
      );
      if (!toHits.length) return { error: `Could not find destination '${args.toQuery}'.` };
      const nextTo = toHits[0];
      setTo(nextTo);
      recordDestination(nextTo);
      let firstPhaseRoutes = [];
      await new Promise((resolvePhase1) => {
        void compare(null, targetMode, width, pages, nextFrom, nextTo, (readyRoutes) => {
          firstPhaseRoutes = readyRoutes || [];
          resolvePhase1();
        }).then(() => resolvePhase1());
      });
      const chosen = firstPhaseRoutes[0] || null;
      if (args.autoStartNav && chosen) {
        startNavigation(chosen);
        if (typeof document !== "undefined" && document.hidden) {
          window.WayoraNative?.bringAppToForeground?.("/explore");
        }
      }
      return {
        status: args.autoStartNav && chosen ? "navigating" : "routes_computed",
        exitedPreviousNav: Boolean(navActive),
        from: nextFrom.label,
        to: nextTo.label,
        mode: targetMode,
        minutes: chosen ? Math.ceil(chosen.time / 60) : null,
      };
    }
    if (name === "route_to_nearest_safe_place") {
      const safeMode = ["walk", "motorcycle", "drive", "bus"].includes(args.mode)
        ? args.mode
        : "walk";
      const prevWasNav = Boolean(navActive);
      if (prevWasNav) stopNavigation();
      setSelectedMapPoi(null);
      community.select(null);

      const searchRes = await handleVoiceToolCall("find_nearby_places", {
        query: args.query || "open shop",
        onlyOpen: args.onlyOpen !== false,
        radiusM: 2500,
      });
      const top = (searchRes?.places || []).find((p) => Array.isArray(p.coords) && p.coords.length >= 2) || searchRes?.places?.[0];
      if (!top) {
        return { error: `Could not locate a nearby '${args.query || "safe place"}'.` };
      }

      const { center } = await resolveVoiceCenter();
      const nextFrom = {
        label: from.label || "Current GPS",
        coords: center,
      };
      setFrom(nextFrom);

      let targetCoords = top.coords;
      if (!Array.isArray(targetCoords)) {
        const geo = await geocodePlace(top.name, undefined, true, center).catch(() => []);
        targetCoords = geo[0]?.coords || null;
      }
      if (!Array.isArray(targetCoords)) {
        return { error: `Found '${top.name}' but could not resolve its map coordinates.` };
      }
      const nextTo = { label: top.name, coords: targetCoords };
      if (safeMode !== mode) setMode(safeMode);
      setTo(nextTo);
      recordDestination(nextTo);

      let phase1Routes = [];
      await new Promise((resolvePhase1) => {
        void compare(null, safeMode, width, pages, nextFrom, nextTo, (readyRoutes) => {
          phase1Routes = readyRoutes || [];
          resolvePhase1();
        }).then(() => resolvePhase1());
      });
      const chosen = phase1Routes[0] || null;
      if (chosen) {
        startNavigation(chosen);
        if (typeof document !== "undefined" && document.hidden) {
          window.WayoraNative?.bringAppToForeground?.("/explore");
        }
      }
      return {
        status: chosen ? "navigating" : "route_failed",
        exitedPreviousNav: prevWasNav,
        destination: top.name,
        distanceM: top.distanceM,
        placeStatus: top.status,
        mode: safeMode,
        etaMinutes: chosen ? Math.ceil(chosen.time / 60) : null,
      };
    }
    if (name === "control_map_layers") {
      setIntelLayers((prev) => ({
        ...prev,
        ...(typeof args.hazards === "boolean" ? { hazards: args.hazards } : {}),
        ...(typeof args.floodScreening === "boolean" ? { floodScreening: args.floodScreening } : {}),
        ...(typeof args.radar === "boolean" ? { radar: args.radar } : {}),
        ...(typeof args.roadAnomalies === "boolean" ? { roadAnomalies: args.roadAnomalies } : {}),
        ...(typeof args.acoustic === "boolean" ? { acoustic: args.acoustic } : {}),
      }));
      if (["evening", "late_evening", "night", "early_morning"].includes(args.acousticTimeWindow)) {
        setAcousticWindow(args.acousticTimeWindow);
      }
      if (["all", "route", "none"].includes(args.poiScope)) {
        setPoiScope(args.poiScope);
      }
      if (args.mapAction === "fit_route" && r) atlasApi?.fitRoute?.();
      else if (args.mapAction === "center_on_gps") {
        const c = navGps?.coords || position?.coords;
        if (c) atlasApi?.flyTo?.(c, 15.5);
        else locate(true);
      } else if (args.mapAction === "center_on_start" && from?.coords) {
        atlasApi?.flyTo?.(from.coords, 15);
      } else if (args.mapAction === "open_intel_panel") setShowIntelPanel(true);
      else if (args.mapAction === "close_intel_panel") setShowIntelPanel(false);
      else if (args.mapAction === "open_acoustic_panel") setShowAcousticPanel(true);
      else if (args.mapAction === "close_acoustic_panel") setShowAcousticPanel(false);
      else if (args.mapAction === "open_cctv" && r) setInsightsTab("cameras");
      return { updated: true, mapAction: args.mapAction || "layers" };
    }
    if (name === "manage_safety_tools") {
      const act = String(args.action || "");
      if (act === "open_verify_vehicle") {
        setVehicleVerifyOpen(true);
        return { opened: "verify_vehicle" };
      }
      if (act === "open_coride") {
        setCoRideOpen(true);
        return { opened: "co_ride" };
      }
      if (act === "open_hazard_report") {
        setHazardReportOpen(true);
        return { opened: "hazard_report" };
      }
      if (act === "open_settings") {
        window.dispatchEvent(new CustomEvent("wayora:open-settings", { detail: { tab: "permissions" } }));
        return { opened: "settings" };
      }
      if (act === "mark_vault_incident") {
        const coords = navGps?.coords || position?.coords || from?.coords || null;
        await recordIncidentEvent({
          userId: user?.id || "",
          journeyId: safetySessionId || "wayora-trip",
          eventType: "user_incident_marker",
          latitude: coords ? coords[1] : null,
          longitude: coords ? coords[0] : null,
          accuracyM: 20,
          summaryPublic: args.note || "Voice-triggered incident checkpoint in Vault",
        });
        setVaultQueueCount(getOfflineQueueCount());
        return { savedToVault: true };
      }
      if (act === "toggle_2w_sensors") {
        const running = window.WayoraNative?.isRoadSensorRunning?.();
        if (running) window.WayoraNative?.stopRoadConditionSensing?.();
        else window.WayoraNative?.startRoadConditionSensing?.();
        return { toggled: "2w_sensors" };
      }
      if (act === "toggle_acoustic_sensing") {
        if (acousticSensing.running) window.WayoraNative?.stopAcousticSensing?.();
        else window.WayoraNative?.startAcousticSensing?.(Boolean(acousticSensing.batteryConscious));
        return { toggled: "acoustic_sensing" };
      }
      return { error: `Unknown tool action: ${act}` };
    }
    if (name === "find_places_along_route") {
      if (!r?.places?.length) {
        return handleVoiceToolCall("find_nearby_places", {
          query: args.query,
          onlyOpen: Boolean(args.onlyOpen),
        });
      }
      const q = String(args.query || "").toLowerCase();
      const onlyOpen = args.onlyOpen !== false;
      const hits = r.places
        .filter((p) => {
          const nameTxt = (p.p?.name || "").toLowerCase();
          const catTxt = (p.p?.categories || []).join(" ").toLowerCase();
          const grpTxt = `${p.group || ""} ${p.displayGroup || ""}`.toLowerCase();
          const matchesQuery =
            nameTxt.includes(q) ||
            catTxt.includes(q) ||
            grpTxt.includes(q) ||
            (q.includes("pharm") && (catTxt.includes("pharmacy") || grpTxt.includes("clinic")));
          if (!matchesQuery) return false;
          if (!onlyOpen) return true;
          return p.status === "Listed open" || p.status === "Listed open (Google)";
        })
        .slice(0, 6);
      if (hits[0]) {
        setSelectedMapPoi(hits[0]);
        pick(hits[0].id);
      }
      return {
        count: hits.length,
        places: hits.map((p) => ({
          name: p.p?.name || p.group,
          status: p.status,
          distanceFromRouteM: Math.round(p.metres),
          address: p.p?.formatted || "",
        })),
      };
    }
    if (name === "start_or_stop_navigation") {
      if (args.action === "stop") {
        stopNavigation();
        return { navActive: false };
      }
      if (!r) return { error: "Select a route first before starting navigation." };
      startNavigation(r);
      if (typeof document !== "undefined" && document.hidden) {
        window.WayoraNative?.bringAppToForeground?.("/explore");
      }
      return { navActive: true, routeId: r.id };
    }
    if (name === "open_navigation_screen") {
      const targetPath = args.path && String(args.path).startsWith("/") ? String(args.path) : "/explore";
      window.WayoraNative?.bringAppToForeground?.(targetPath);
      if (navActive) setNavFollow(true);
      else if (r) startNavigation(r);
      return { foregroundRequested: true, path: targetPath, navActive: Boolean(navActive || r) };
    }
    if (name === "configure_guardian_stream") {
      const streamActive = Boolean(window.WayoraNative?.isNativeDistressStreamActive?.());
      const next = saveFeatureSettings(
        {
          ...featurePrefs,
          ...(typeof args.shareGps === "boolean" ? { guardianShareGps: args.shareGps } : {}),
          ...(typeof args.shareCamera === "boolean" ? { guardianShareCamera: args.shareCamera } : {}),
          ...(typeof args.shareMic === "boolean" ? { guardianShareMic: args.shareMic } : {}),
          ...(args.videoQuality === "hd_video" || args.videoQuality === "battery"
            ? { sosVideoQuality: args.videoQuality }
            : {}),
        },
        user?.id || "",
      );
      setFeaturePrefs(next);
      if (args.stopAll) {
        setSosCaptureOpen(false);
        window.WayoraNative?.stopNativeDistressStream?.();
      } else if (streamActive) {
        window.WayoraNative?.updateNativeDistressChannels?.(
          next.guardianShareCamera !== false,
          next.guardianShareMic !== false,
          next.guardianShareGps !== false,
          next.sosVideoQuality || "battery",
        );
      }
      return {
        updated: true,
        settingsSaved: true,
        streamActive: streamActive && !args.stopAll,
        requiresActiveSos: !streamActive && !args.stopAll,
        shareGps: next.guardianShareGps !== false,
        shareCamera: next.guardianShareCamera !== false,
        shareMic: next.guardianShareMic !== false,
        videoQuality: next.sosVideoQuality || "battery",
        stoppedAll: Boolean(args.stopAll),
      };
    }
    if (name === "get_environmental_and_trip_warnings") {
      return {
        offRoute: Boolean(navProgress?.isOffRoute),
        offRouteMetres: Math.round(navProgress?.distanceFromRouteM || 0),
        longestDarkGapM: r?.longest ? Math.round(r.longest) : 0,
        activeWelfareAlert: welfareAlert ? { reason: welfareAlert.reason, detail: welfareAlert.detail } : null,
        worstWeather: r?.environmentalHazards?.worstWeather || null,
        floodScreeningZonesCount: r?.environmentalHazards?.floodScreeningZones?.length || 0,
        activeHazards: activeHazards.slice(0, 6).map((h) => ({
          type: h.hazard_type,
          severity: h.severity,
          status: h.verification_status,
          description: h.description,
        })),
        roadAnomaliesCount: roadAnomalies.length,
        recentAcoustic: acousticSensing?.lastObservation || null,
        acousticTimeWindow: acousticWindow,
        acousticObservationsCount: acousticObservations.length,
        routeAcousticSummary: r?.acousticIntelligence || null,
        deviceBattery,
        networkOnline,
        offlineVaultQueueCount: vaultQueueCount,
        verifiedVehicle: verifiedVehicle?.confirmed_registration || null,
        vehicleMonitor: vehicleMonitorState || null,
      };
    }
    if (name === "get_acoustic_intelligence") {
      const targetWindow = args.timeWindow || acousticWindow;
      if (args.timeWindow && args.timeWindow !== acousticWindow) {
        setAcousticWindow(args.timeWindow);
      }
      if (args.startSensing === true) {
        window.WayoraNative?.startAcousticSensing?.(Boolean(acousticSensing.batteryConscious));
      } else if (args.startSensing === false) {
        window.WayoraNative?.stopAcousticSensing?.();
      }
      let obsList = acousticObservations;
      let usedFallbackAllWindows = false;
      if (!obsList.length || (args.timeWindow && args.timeWindow !== acousticWindow)) {
        try {
          const fetched = await fetchAcousticObservations(targetWindow);
          if (Array.isArray(fetched?.rows) && fetched.rows.length) {
            obsList = fetched.rows;
          }
        } catch {
          /* use cached observations */
        }
      }
      if (!obsList.length) {
        try {
          const allFetched = await fetchAllActiveAcousticObservations();
          if (Array.isArray(allFetched?.rows) && allFetched.rows.length) {
            obsList = allFetched.rows;
            usedFallbackAllWindows = true;
          }
        } catch {
          /* ignore */
        }
      }
      let nativeStatus = null;
      try {
        if (window.WayoraNative?.getAcousticStatus) {
          nativeStatus = JSON.parse(window.WayoraNative.getAcousticStatus());
        }
      } catch {
        nativeStatus = null;
      }
      const { center, centerSource } = await resolveVoiceCenter();
      const catCounts = {};
      const bandCounts = {};
      const formattedObs = obsList
        .map((o) => {
          const coords = Array.isArray(o.coords)
            ? o.coords
            : Number.isFinite(Number(o.lng)) && Number.isFinite(Number(o.lat))
              ? [Number(o.lng), Number(o.lat)]
              : null;
          const distM =
            center && coords ? Math.round(haversineMetres(center, coords)) : null;
          const band = o.activity_band || "moderate";
          const catLabel = ACOUSTIC_CATEGORIES[o.sound_category] || o.sound_category || "mixed";
          catCounts[catLabel] = (catCounts[catLabel] || 0) + 1;
          bandCounts[band] = (bandCounts[band] || 0) + 1;
          return {
            segmentName: o.segment_name || o.street_name || o.segment_id || "Street segment",
            band,
            soundCategory: catLabel,
            confidence: o.confidence ?? null,
            sampleCount: o.sample_count ?? 1,
            timeWindow: o.time_window || targetWindow,
            avgDb: o.avg_db ?? o.mean_db ?? null,
            distanceM: distM,
            coords,
          };
        })
        .sort((a, b) => (a.distanceM ?? 999999) - (b.distanceM ?? 999999))
        .slice(0, 15);
      const dominantSoundCategory =
        Object.entries(catCounts).sort((a, b) => b[1] - a[1])[0]?.[0] || null;
      const dominantActivityBand =
        Object.entries(bandCounts).sort((a, b) => b[1] - a[1])[0]?.[0] || null;
      return {
        timeWindow: targetWindow,
        usedFallbackAllWindows,
        centerCoords: center,
        centerSource,
        layerEnabled: Boolean(intelLayers.acoustic),
        sensingState: {
          running: Boolean(acousticSensing.running),
          paused: Boolean(acousticSensing.paused),
          batteryConscious: Boolean(acousticSensing.batteryConscious),
          statusLabel: acousticSensing.statusLabel || "Idle",
          lastObservation: acousticSensing.lastObservation || null,
        },
        nativeClassifierStatus: nativeStatus,
        routeAcousticSummary: r?.acousticIntelligence || null,
        observationsCount: obsList.length,
        summary: {
          dominantSoundCategory,
          dominantActivityBand,
          categoryCounts: catCounts,
          activityBandCounts: bandCounts,
        },
        nearbyObservations: formattedObs,
      };
    }
    if (name === "get_community_map_reports") {
      const { center, centerSource } = await resolveVoiceCenter();
      const radiusM = Math.min(25000, Math.max(250, Number(args.radiusM) || 3500));
      const catFilter = String(args.category || "").trim().toLowerCase();
      const onlyAlongRoute = Boolean(args.onlyAlongRoute);
      const allReports = Array.isArray(community.reports) ? community.reports : [];
      const categoryCounts = {};
      const enriched = allReports
        .map((rep) => {
          const coords = Array.isArray(rep.coords)
            ? rep.coords
            : Number.isFinite(Number(rep.lng)) && Number.isFinite(Number(rep.lat))
              ? [Number(rep.lng), Number(rep.lat)]
              : null;
          const distM = center && coords ? Math.round(haversineMetres(center, coords)) : null;
          let distToRouteM = null;
          if (r?.line && coords) {
            try {
              distToRouteM = Math.round(
                nearest(r.line, { type: "Point", coordinates: coords }).properties.dist * 1000,
              );
            } catch {
              distToRouteM = null;
            }
          }
          const category = String(rep.category || rep.kind || rep.type || "general").toLowerCase();
          const note = String(rep.note || rep.description || rep.title || "").trim();
          return {
            id: rep.id || null,
            category,
            kind: rep.kind || rep.type || category,
            note,
            coords,
            distanceM: distM,
            alongActiveRoute: distToRouteM != null && distToRouteM <= 300,
            distToRouteM,
            upvotes: rep.upvotes ?? rep.confirmations ?? rep.votes ?? 0,
            verified: Boolean(rep.verified || rep.status === "verified"),
            createdAt: rep.created_at || rep.createdAt || null,
          };
        })
        .filter((rep) => {
          if (onlyAlongRoute && !rep.alongActiveRoute) return false;
          if (catFilter && !`${rep.category} ${rep.kind} ${rep.note}`.toLowerCase().includes(catFilter)) {
            return false;
          }
          if (!onlyAlongRoute && rep.distanceM != null && rep.distanceM > radiusM) return false;
          return true;
        })
        .sort((a, b) => (a.distanceM ?? 999999) - (b.distanceM ?? 999999));

      for (const rep of enriched) {
        categoryCounts[rep.category] = (categoryCounts[rep.category] || 0) + 1;
      }
      return {
        centerCoords: center,
        centerSource,
        radiusM,
        totalMapReportsCount: allReports.length,
        matchedCount: enriched.length,
        alongActiveRouteCount: enriched.filter((x) => x.alongActiveRoute).length,
        categoryCounts,
        reports: enriched.slice(0, 20),
      };
    }
    if (name === "get_sos_drive_recordings") {
      const linkedFolder = getLinkedWayoraDriveFolder();
      const connected = isGoogleDriveMarkedGranted();
      const token = getCachedGoogleProviderToken();
      if (!connected || !token) {
        return {
          connected: false,
          folder: linkedFolder,
          files: [],
          note: "Google Drive SOS folder is not currently connected or the Drive session expired. User can enable or reconnect it in Settings -> SafeTrack & SOS.",
        };
      }
      try {
        const folder = await getOrCreateWayoraDriveFolder(token, { shareWithLink: true });
        const files = await listWayoraDriveFolderFiles(token, folder.id);
        return {
          connected: true,
          folder,
          fileCount: files.length,
          files: files.map((f) => ({
            id: f.id,
            name: f.name,
            mimeType: f.mimeType,
            sizeBytes: Number(f.size) || 0,
            createdTime: f.createdTime || null,
            webViewLink: f.webViewLink || "",
          })),
        };
      } catch (err) {
        return {
          connected: true,
          folder: linkedFolder,
          files: [],
          error: err?.message || "Could not list WAYORA SOS Recordings folder.",
        };
      }
    }
    if (name === "get_app_state_and_settings") {
      const safetyCfg = loadSafetyConfig(user?.id || "");
      const gEmail = String(safetyCfg?.guardianEmail || "").trim();
      const validEmail = Boolean(gEmail && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(gEmail));
      const driveFolder = getLinkedWayoraDriveFolder?.(user?.id || "") || null;
      return {
        currentPath: typeof window !== "undefined" ? window.location.pathname : "/explore",
        signedIn: Boolean(user?.id),
        userName: user?.user_metadata?.full_name || user?.email?.split("@")[0] || null,
        theme: loadThemePreference(),
        guardianConfigured: validEmail,
        guardianEmail: validEmail ? gEmail : null,
        guardianName: String(safetyCfg?.guardianName || "").trim() || null,
        guardianPhone: String(safetyCfg?.guardianPhone || "").trim() || null,
        autoGuardianAlertEnabled: Boolean(safetyCfg?.autoAlert),
        googleDriveConnected: Boolean(driveFolder?.folderId),
        googleDriveFolderUrl: driveFolder?.webViewLink || null,
        originSet: Boolean(from?.coords),
        originLabel: from?.label || null,
        destinationSet: Boolean(to?.coords),
        destinationLabel: to?.label || null,
        travelMode: mode,
        routeCount: routes.length,
        liveTrafficEnabled: Boolean(liveTraffic),
        featureFlags: {
          enableGeminiProactiveWelfare: Boolean(featurePrefs.enableGeminiProactiveWelfare),
          enableEmergencyVisibleCapture: Boolean(featurePrefs.enableEmergencyVisibleCapture),
          enableAcousticSensing: Boolean(featurePrefs.enableAcousticSensing),
          enableTwoWheelerSensors: Boolean(featurePrefs.enableTwoWheelerSensors),
        },
        offlineVaultQueueCount: getOfflineQueueCount(),
        savedUserMemory: loadWavyUserMemory(user),
      };
    }
    if (name === "get_user_memory") {
      if (!user?.id) {
        return { ok: false, error: "not_signed_in", message: "User is not signed in. Invite them to sign in so Wavy can save and recall their preferences." };
      }
      return { ok: true, memory: loadWavyUserMemory(user) };
    }
    if (name === "save_user_memory") {
      const patch = {};
      if (args.nickname !== undefined) patch.nickname = args.nickname;
      if (args.homeLocation !== undefined) patch.homeLocation = args.homeLocation;
      if (args.workLocation !== undefined) patch.workLocation = args.workLocation;
      if (args.preferredTravelMode !== undefined) patch.preferredTravelMode = args.preferredTravelMode;
      if (args.routePreference !== undefined) patch.routePreference = args.routePreference;
      if (args.languagePreference !== undefined) patch.languagePreference = args.languagePreference;
      if (args.addFrequentPlace) patch.addFrequentPlace = { label: String(args.addFrequentPlace), kind: "saved" };
      if (args.addNote) patch.addNote = String(args.addNote);
      return saveWavyUserMemory(user, patch);
    }
    if (name === "configure_app_and_guardian") {
      const updates = [];
      if (args.guardianEmail !== undefined || args.guardianName !== undefined || args.guardianPhone !== undefined || args.enableAutoAlert !== undefined) {
        const currCfg = loadSafetyConfig(user?.id || "") || {};
        const nextEmail =
          args.guardianEmail !== undefined
            ? String(args.guardianEmail || "").trim()
            : String(currCfg.guardianEmail || "").trim();
        if (args.guardianEmail !== undefined && nextEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(nextEmail)) {
          return {
            ok: false,
            error: "invalid_guardian_email",
            message: `"${nextEmail}" does not look like a valid email address. Ask the user to repeat it.`,
          };
        }
        saveSafetyConfig(
          {
            ...currCfg,
            guardianEmail: nextEmail,
            guardianName:
              args.guardianName !== undefined
                ? String(args.guardianName || "").trim()
                : currCfg.guardianName || "",
            guardianPhone:
              args.guardianPhone !== undefined
                ? String(args.guardianPhone || "").trim()
                : currCfg.guardianPhone || "",
            ...(typeof args.enableAutoAlert === "boolean" ? { autoAlert: args.enableAutoAlert } : {}),
          },
          user?.id || "",
        );
        updates.push("guardian_config_saved");
      }
      if (args.theme === "light" || args.theme === "dark") {
        setThemePreference(args.theme);
        updates.push(`theme:${args.theme}`);
      }
      if (typeof args.toggleLiveTraffic === "boolean") {
        setLiveTraffic(args.toggleLiveTraffic);
        updates.push(`liveTraffic:${args.toggleLiveTraffic}`);
      }
      const featPatch = {};
      if (typeof args.enableGeminiProactiveWelfare === "boolean") {
        featPatch.enableGeminiProactiveWelfare = args.enableGeminiProactiveWelfare;
      }
      if (typeof args.enableEmergencyVisibleCapture === "boolean") {
        featPatch.enableEmergencyVisibleCapture = args.enableEmergencyVisibleCapture;
      }
      if (typeof args.enableAcousticSensing === "boolean") {
        featPatch.enableAcousticSensing = args.enableAcousticSensing;
      }
      if (typeof args.enableTwoWheelerSensors === "boolean") {
        featPatch.enableTwoWheelerSensors = args.enableTwoWheelerSensors;
      }
      if (Object.keys(featPatch).length > 0) {
        const nextPrefs = saveFeatureSettings({ ...featurePrefs, ...featPatch }, user?.id || "");
        setFeaturePrefs(nextPrefs);
        updates.push("feature_flags_updated");
      }
      if (args.openSettingsTab && typeof window !== "undefined") {
        window.dispatchEvent(
          new CustomEvent("wayora:open-settings", { detail: { tab: String(args.openSettingsTab) } }),
        );
        updates.push(`opened_settings:${args.openSettingsTab}`);
      }
      if (args.navigateTo && typeof window !== "undefined") {
        const allowed = ["/", "/explore", "/community", "/safety"];
        const target = String(args.navigateTo).trim();
        if (allowed.includes(target)) {
          window.location.href = target;
          updates.push(`navigating:${target}`);
        }
      }
      return { ok: true, applied: updates };
    }
    if (name === "respond_to_safety_warning") {
      const act = String(args.action || "");
      if (act === "user_safe") {
        await handleWelfareConfirmSafe("gemini_voice");
        return { resolved: true, status: "user_safe" };
      }
      if (act === "escalate_guardian") {
        const safetyCfg = loadSafetyConfig(user?.id || "") || {};
        const gEmail = String(safetyCfg.guardianEmail || "").trim();
        const hasValidGuardianEmail = Boolean(gEmail && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(gEmail));
        if (!hasValidGuardianEmail) {
          return {
            escalated: false,
            guardianNotified: false,
            error: "guardian_email_missing",
            message:
              "No Guardian email is configured yet. Do NOT tell the user an email was sent. Ask them for their Guardian's email address (and optional name), then save it with configure_app_and_guardian or open Settings > Guardian.",
          };
        }
        const wantCapture = Boolean(
          args.includeLiveCapture || featurePrefs.enableEmergencyVisibleCapture,
        );
        const mailRes = await handleWelfareEscalateNow(
          {
            ...(welfareAlert || {
              reason: args.note || "Traveler requested emergency Guardian alert via Gemini Live",
              offRouteMetres: Math.round(navProgress?.distanceFromRouteM || 0),
            }),
            includeLiveCapture: wantCapture,
          },
          false,
        );
        return {
          escalated: true,
          guardianNotified: Boolean(mailRes?.ok),
          guardianEmail: gEmail,
          liveCameraAndMicStarted: wantCapture,
          ...(mailRes?.ok ? {} : { error: mailRes?.error || "email_send_failed" }),
        };
      }
      if (act === "open_visible_sos_capture") {
        openSosAndAlertGuardian("Traveler triggered Live SOS Cam via Wavy");
        return { captureModalOpened: true };
      }
      if (act === "switch_safest_route") {
        const safest = [...routes].sort((a, b) => (b.score ?? -1) - (a.score ?? -1))[0];
        if (safest) {
          select(safest.id);
          return { switchedToRouteId: safest.id, score: safest.score };
        }
        return { error: "No computed routes available to switch." };
      }
      if (act === "open_vehicle_verify") {
        setVehicleVerifyOpen(true);
        return { opened: "vehicle_verify" };
      }
      if (act === "open_hazard_report") {
        setHazardReportOpen(true);
        return { opened: "hazard_report" };
      }
      return { error: `Unknown warning action: ${act}` };
    }
    return { error: `Unknown tool: ${name}` };
  }

  function startNavigation(targetRoute = r) {
    if (!targetRoute) return;
    originalNavRouteRef.current = {
      id: targetRoute.id,
      line: targetRoute.line,
      label: `Route ${String.fromCharCode(65 + Math.max(0, routes.findIndex((x) => x.id === targetRoute.id)))} (${mode})`,
    };
    if (targetRoute.id !== selected) select(targetRoute.id);
    setSegment(null);
    openDiscovery(null);
    setSelectedMapPoi(null);
    community.select(null);
    setShowIntelPanel(false);
    setShowAcousticPanel(false);
    setSelectedIntelMarker(null);
    setInsightsTab(null);
    pick("");
    setPickingVia(false);
    offRouteStreakRef.current = 0;
    lastSpokenStepRef.current = "";
    announcedHazardsRef.current.clear();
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
    if (navVoice) getNavSpeaker().warmUp();
    if (isMobile || (typeof window !== "undefined" && window.innerWidth <= 760)) {
      setMobileSheet(null);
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
      mode === "walk" ? 0.006 : mode === "bus" ? 0.016 : mode === "motorcycle" ? 0.021 : 0.024;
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

  // Keep Departure · IST automatically synced to current time when in Live "Now" mode
  useEffect(() => {
    if (!liveNowSync) return;
    const syncClock = () => {
      if (typeof document !== "undefined" && document.hidden) return;
      const nowStr = DateTime.now().setZone(zone).toFormat("yyyy-MM-dd'T'HH:mm");
      setDate((prev) => (prev === nowStr ? prev : nowStr));
    };
    syncClock();
    const t = setInterval(syncClock, 60000);
    return () => clearInterval(t);
  }, [liveNowSync]);

  // Refresh Open-Meteo route weather only when route changes or departure time moves by 10+ minutes
  const weatherTimeBucket = useMemo(() => {
    const ms = DateTime.fromISO(date, { zone }).toMillis();
    return Number.isFinite(ms) ? Math.floor(ms / 600000) : 0;
  }, [date]);
  useEffect(() => {
    if (!r?.line?.coordinates?.length) return;
    const targetStartMs = DateTime.fromISO(date, { zone }).toMillis();
    if (!Number.isFinite(targetStartMs)) return;
    const ac = new AbortController();
    const timer = setTimeout(() => {
      evaluateRouteWeatherAndElevation(r, targetStartMs, ac.signal)
        .then((wxEval) => {
          if (ac.signal.aborted || !wxEval?.worstWeather) return;
          setRoutes((curr) =>
            curr.map((item) =>
              item.id === r.id
                ? {
                    ...item,
                    environmentalHazards: {
                      ...(item.environmentalHazards || {}),
                      worstWeather: wxEval.worstWeather,
                      floodScreeningZones: wxEval.floodScreeningZones || item.environmentalHazards?.floodScreeningZones || [],
                    },
                  }
                : item,
            ),
          );
        })
        .catch(() => {});
    }, 350);
    return () => {
      clearTimeout(timer);
      ac.abort();
    };
  }, [r?.id, weatherTimeBucket]);

  async function handleMapPickEndpoint(target, coords) {
    if (!coords) return;
    if (target === "from") {
      invalidate();
      setFrom({ label: "Map-selected starting point", coords });
      if (!to.coords) {
        setMapPickMode("to");
      } else {
        setMapPickMode(null);
      }
    } else {
      invalidate(false);
      setTo({ label: "Map-selected destination", coords });
      setMapPickMode(null);
    }
    try {
      const label = await reverse(coords, new AbortController().signal);
      if (label) {
        if (target === "from") setFrom({ label, coords });
        else setTo({ label, coords });
      }
    } catch {
      // coordinate remains usable immediately
    }
  }

  // Automatic off-route rerouting cleanly using fastReroute (< 1s) first, then background scoring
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
      now - rerouteCooldownRef.current < 4000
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
        const raw = await fastReroute(
          navProgress.rawCoords,
          to.coords,
          mode,
          c.signal,
        );
        c.signal.throwIfAborted();
        const immediateRoute = {
          ...r,
          ...raw,
          id: r.id,
        };
        setRoutes((curr) =>
          curr.map((item) => (item.id === r.id ? immediateRoute : item)),
        );
        if (!c.signal.aborted) setNavRerouting(false);

        // Refresh places & score silently in background without stalling live directions
        const startMs = DateTime.fromISO(date, { zone }).toMillis();
        const scored = await scoreCandidate(
          { ...raw, id: r.id },
          width,
          pages,
          Number.isFinite(startMs) ? startMs : Date.now(),
          c.signal,
        ).catch(() => null);
        if (scored && !c.signal.aborted) {
          setRoutes((curr) =>
            curr.map((item) => (item.id === r.id ? scored : item)),
          );
        }
      } catch {
        // Keep current route cleanly on transient failure
      } finally {
        if (!c.signal.aborted) setNavRerouting(false);
      }
    })();
  }, [navActive, simActive, navProgress, r, to.coords, mode, width, pages, date, navRerouting]);

  // Voice maneuver announcements (~135 m advance notice + turn execution cue via Gemini Aoede voice)
  useEffect(() => {
    if (!navActive || !navVoice) {
      navSpeakerRef.current?.cancel();
      return;
    }
    if (!navProgress) return;
    const bannerStep = navProgress.arrived
      ? navProgress.nextStep || navProgress.activeStep
      : navProgress.turnApproaching ||
          (navProgress.nextStep &&
            navProgress.nextStep.index !== navProgress.activeStep?.index)
        ? navProgress.nextStep
        : navProgress.activeStep;
    if (!bannerStep) return;

    const speaker = getNavSpeaker();
    speaker.warmUp();

    let cueKey = "";
    let spoken = "";
    if (navProgress.arrived) {
      cueKey = "arrived";
      spoken = formatSpokenDirection({ arrived: true });
    } else if (navProgress.distanceToNextTurnM <= 30) {
      cueKey = `${bannerStep.index}:now`;
      spoken = formatSpokenDirection({ instruction: bannerStep.instruction, isNow: true });
    } else if (
      navProgress.distanceToNextTurnM <= 135 &&
      bannerStep.maneuver !== "straight"
    ) {
      cueKey = `${bannerStep.index}:approaching`;
      spoken = formatSpokenDirection({
        instruction: bannerStep.instruction,
        distanceM: navProgress.distanceToNextTurnM,
      });
    }
    if (!cueKey || lastSpokenStepRef.current === cueKey || !spoken) return;
    lastSpokenStepRef.current = cueKey;
    speaker.speak(spoken);
  }, [navActive, navVoice, navProgress]);

  // Proactive Wavy & spoken ahead alerts (25m-160m) for suspected speed breakers, potholes & flood/hazards on live route
  const announcedHazardsRef = useRef(new Set());
  useEffect(() => {
    if (!navActive || !featurePrefs.enableGeminiProactiveWelfare) return;
    const coords = activeNavSample?.coords || position?.coords;
    if (!Array.isArray(coords) || coords.length < 2) return;

    const candidates = [
      ...(roadAnomalies || []).map((a) => ({
        id: `road-${a.id}`,
        lat: a.latitude,
        lon: a.longitude,
        label:
          a.anomaly_type === "speed_breaker"
            ? "suspected speed breaker"
            : a.anomaly_type === "pothole"
              ? "reported pothole"
              : "rough road surface",
      })),
      ...(activeHazards || []).map((h) => ({
        id: `haz-${h.id}`,
        lat: h.latitude,
        lon: h.longitude,
        label: String(h.hazard_type || "road hazard").replace(/_/g, " "),
      })),
    ];

    for (const item of candidates) {
      if (!Number.isFinite(item.lat) || !Number.isFinite(item.lon)) continue;
      if (announcedHazardsRef.current.has(item.id)) continue;
      const dMetres = Math.round(haversineMetres(coords, [item.lon, item.lat]));
      if (dMetres >= 25 && dMetres <= 150) {
        announcedHazardsRef.current.add(item.id);
        const msg = `Caution: ${item.label} in about ${Math.max(30, Math.round(dMetres / 10) * 10)} metres.`;
        if (navVoice) getNavSpeaker().speak(msg);
        window.dispatchEvent(
          new CustomEvent("wayora:gemini-warning-prompt", {
            detail: {
              autoConnect: false,
              prompt: `[ROUTE SAFETY AHEAD] ${msg} Mention this briefly to the user if Wavy is active.`,
            },
          }),
        );
        break;
      }
    }
  }, [navActive, navVoice, activeNavSample?.coords, position?.coords, roadAnomalies, activeHazards, featurePrefs.enableGeminiProactiveWelfare]);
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

  useEffect(() => {
    document.body.classList.toggle("wayora-nav-active", navActive);
    return () => document.body.classList.remove("wayora-nav-active");
  }, [navActive]);

  // Mobile sheet coordination with map pins & map picking states
  const activePlaceObj = poi || (selectedMapPoi?.id === place ? selectedMapPoi : null);
  useEffect(() => {
    if (!isMobile) return;
    if (community.selected) {
      setMobilePrevSheet((curr) => (mobileSheet && mobileSheet !== "report" ? mobileSheet : curr));
      setMobileSheet("report");
      setMobileSnap("half");
    } else if (activePlaceObj) {
      setMobilePrevSheet((curr) => (mobileSheet && mobileSheet !== "place" ? mobileSheet : curr));
      setMobileSheet("place");
      setMobileSnap("half");
    } else if (mobileSheet === "place" || mobileSheet === "report") {
      setMobileSheet(mobilePrevSheet || (routes.length ? "routes" : null));
      setMobileSnap("peek");
    }
  }, [isMobile, Boolean(community.selected), activePlaceObj?.id]);

  useEffect(() => {
    if (!isMobile) return;
    if (pickingVia || mapPickMode || community.picking) {
      setMobileSheet(null);
    }
  }, [isMobile, pickingVia, mapPickMode, community.picking]);

  useEffect(() => {
    if (!isMobile || !community.draft) return;
    setMobileSheet("routes");
    setMobileSnap("half");
  }, [isMobile, community.draft]);

  const activeMobileModeIcon =
    mode === "motorcycle" ? Bike : mode === "drive" ? CarFront : mode === "bus" ? Bus : Footprints;
  const mobileBottomPadding = !isMobile
    ? 55
    : mobileSheet && mobileSnap === "full"
      ? 360
      : mobileSheet && mobileSnap === "half"
        ? 300
        : mobileSheet && mobileSnap === "peek"
          ? 210
          : 70;
  const isTransitView =
    routes.length > 0 &&
    (mode === "bus" || routes.some((x) => x.busMeta || x.isNoClosingFallback));
  const gvaBottomOffset = !isMobile
    ? undefined
    : navActive
      ? 114
      : r && mobileSheet === "routes" && mobileSnap === "peek"
        ? isTransitView
          ? 248
          : 204
        : 74;
  const gvaObscured = Boolean(
    isMobile && !navActive && mobileSheet && !(mobileSheet === "routes" && mobileSnap === "peek"),
  );
  const mobileSheetClearance = !isMobile
    ? undefined
    : navActive
      ? "116px"
      : mobileSheet === "routes" && mobileSnap === "peek"
        ? isTransitView
          ? "246px"
          : "204px"
        : mobileSheet
          ? "20px"
          : "14px";

  const plannerFormJsx = (
    <form onSubmit={compare} className="journey-planner-card">
      <div className="route-endpoints-box route-track-card">
        <div className="track-rail" aria-hidden="true">
          <span className="track-node origin" />
          <span className="track-stem" />
          <span className="track-node dest" />
        </div>
        <div className="track-fields">
          <div className="endpoint-row">
            <Search
              label="From"
              variant="track"
              value={from}
              bias={position?.coords || DEFAULT_BLR_CENTER}
              change={(v) => {
                invalidate();
                setFrom(v);
              }}
            />
          </div>
          <div className="track-divider" aria-hidden="true" />
          <div className="endpoint-row">
            <Search
              label="To"
              variant="track"
              value={to}
              bias={from.coords || position?.coords || DEFAULT_BLR_CENTER}
              popular={popularDestinations}
              onChoosePopular={recordDestination}
              change={(v) => {
                invalidate(false);
                setTo(v);
              }}
            />
          </div>
        </div>
        <button
          type="button"
          className="swap-endpoints-btn track-swap"
          onClick={swapEndpoints}
          aria-label="Swap starting point and destination"
          title="Swap origin & destination"
        >
          <ArrowUpDown size={14} />
        </button>
      </div>
      <div className="journey-quick-actions">
        <button
          type="button"
          className="journey-chip-btn"
          aria-label="Use my current location"
          onClick={() => locate(true)}
        >
          <LocateFixed size={12} /> Use my location
        </button>
        <button
          type="button"
          className="journey-chip-btn"
          aria-pressed={Boolean(mapPickMode)}
          onClick={() => {
            community.pick(false);
            setPickingVia(false);
            setMapPickMode((curr) => (curr ? null : "from"));
          }}
        >
          <MapPin size={12} /> {mapPickMode ? "Cancel map pick" : "Select on map"}
        </button>
        {position && from.coords === position.coords && (
          <button
            className="journey-chip-btn"
            type="button"
            onClick={() => {
              invalidate();
              setFrom({ label: "" });
              document
                .querySelector(".explore-floating-left input[role=combobox], .mobile-planner-wrap input[role=combobox]")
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
        <p role="status" className="planner-geo-status">
          {geo}{" "}
          {geo.startsWith("We") || geo.startsWith("Location permission") ? (
            <button type="button" className="locate" onClick={() => locate(true)}>
              Try again
            </button>
          ) : null}
        </p>
      )}
      <fieldset className="travel-modes">
        <legend>Travel mode</legend>
        {[
          ["motorcycle", "2 Wheeler", Bike],
          ["drive", "Car", CarFront],
          ["walk", "Walk", Footprints],
          ["bus", "Bus", Bus],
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
            <Icon aria-hidden="true" size={20} />
            {label}
          </button>
        ))}
      </fieldset>
      <small className="mode-hint-text">
        {mode === "walk"
          ? "Walk weighting prioritizes open shops, medical/help points & minimal dark gaps."
          : mode === "bus"
            ? "Bus mode matches nearby BMTC GTFS stops & upcoming IST departures along safe walking links."
            : "2 Wheeler / car weighting balances open businesses with main-road share & fewer turns."}
      </small>
      <DeparturePicker
        value={date}
        zone={zone}
        liveNow={liveNowSync}
        onResetNow={() => {
          invalidate(false);
          setLiveNowSync(true);
          setDate(DateTime.now().setZone(zone).toFormat("yyyy-MM-dd'T'HH:mm"));
        }}
        onChange={(nextDate) => {
          invalidate(false);
          setLiveNowSync(false);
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
  );

  const metroRoutes = routes
    .map((x, idx) => ({ x, idx }))
    .filter(({ x }) => x.busMeta?.isMetroCombo);
  const busOnlyRoutes = routes
    .map((x, idx) => ({ x, idx }))
    .filter(({ x }) => x.busMeta && !x.busMeta.isMetroCombo);
  const fallbackRoutes = routes
    .map((x, idx) => ({ x, idx }))
    .filter(({ x }) => x.isNoClosingFallback);
  const firstWarning =
    routes.find((x) => x.busMeta?.lateNightWarning)?.busMeta?.lateNightWarning || "";

  const renderRouteCard = (x, i) => {
    const m = metrics(x).values;
    const isFastest = x.time === Math.min(...routes.map((y) => y.time));
    const displayScore =
      x.score ?? x.estimatedScore ?? Math.round((x.raw / (x.maxPoints || 100)) * 100);
    const isTopActivity =
      routes.length > 1 &&
      displayScore ===
        Math.max(
          ...routes.map(
            (y) =>
              y.score ??
              y.estimatedScore ??
              Math.round((y.raw / (y.maxPoints || 100)) * 100),
          ),
        );
    const scoreBandAttr =
      displayScore >= 70 ? "high" : displayScore >= 50 ? "mid" : "low";
    const shortBand =
      displayScore >= 70 ? "High" : displayScore >= 50 ? "Moderate" : "Quiet";
    const scoreLabel =
      x.score === null
        ? `~${displayScore}/100`
        : `${x.score}/100 · ${shortBand}`;
    const altBusesText =
      !x.busMeta?.isMetroCombo && x.busMeta?.altRouteNos?.length > 1
        ? x.busMeta.altRouteNos.slice(0, 3).join(" / ")
        : null;
    return (
      <button
        className="route-card"
        aria-pressed={selected === x.id}
        key={x.id}
        onClick={() => {
          stopNavigation();
          setSegment(null);
          select(x.id);
          setDetailsPopupOpen(true);
          pick("");
        }}
      >
        <div className="route-card-top">
          <div className="route-card-head-left">
            <strong className="route-card-title">
              Route {String.fromCharCode(65 + i)} · {Math.ceil(x.time / 60)} min
            </strong>
            <span className="route-card-dist">{(x.distance / 1000).toFixed(2)} km</span>
          </div>
          <span className="route-score-pill" data-band={scoreBandAttr}>
            {x.scoringPending
              ? x.places.length > 0
                ? `~${displayScore}`
                : "Scoring…"
              : scoreLabel}
          </span>
        </div>
        {(isFastest || isTopActivity || x.busMeta || x.isNoClosingFallback || x.id === "custom_path" || x.etaMeta?.delayMin > 0) && (
          <div className="route-badges">
            {isFastest && <span className="route-badge fastest">Fastest</span>}
            {isTopActivity && (
              <span className="route-badge active">Best activity</span>
            )}
            {x.busMeta ? (
              <>
                <span className={`route-badge ${x.busMeta.isMetroCombo ? "metro" : "active"}`}>
                  {x.busMeta.isMetroCombo
                    ? "Metro + Bus"
                    : `BMTC ${altBusesText || x.busMeta.routeNos.join(" → ")}`}
                </span>
                {x.busMeta.isMetroCombo && x.busMeta.metroActiveNow === false && (
                  <span
                    className="route-badge"
                    style={{ background: "rgba(239, 68, 68, 0.2)", color: "#fca5a5", border: "1px solid rgba(239, 68, 68, 0.48)" }}
                  >
                    Metro closed
                  </span>
                )}
                {((x.busMeta.isMetroCombo &&
                  (x.busMeta.accessBusActiveNow === false || x.busMeta.egressBusActiveNow === false)) ||
                  (!x.busMeta.isMetroCombo && x.busMeta.activeNow === false)) && (
                  <span
                    className="route-badge"
                    style={{ background: "rgba(245, 158, 11, 0.2)", color: "#fcd34d", border: "1px solid rgba(245, 158, 11, 0.48)" }}
                  >
                    Bus closed
                  </span>
                )}
              </>
            ) : x.isNoClosingFallback ? (
              <span className="route-badge custom">{x.fallbackLabel}</span>
            ) : x.id === "custom_path" ? (
              <span className="route-badge custom">Preferred road</span>
            ) : null}
            {x.etaMeta?.delayMin > 0 && (
              <span className="route-badge">+{x.etaMeta.delayMin}m traffic</span>
            )}
          </div>
        )}
        {x.busMeta?.lateNightWarning && (
          <div className="route-warning-pill" role="alert">
            ⚠ {x.busMeta.lateNightWarning}
          </div>
        )}
        {x.busMeta && (
          <div className="route-leg-chips">
            {x.busMeta.isMetroCombo ? (
              <>
                <span className="leg-chip walk">
                  <i /> {x.busMeta.boardStop?.name}
                </span>
                <span className="leg-arrow">→</span>
                <span className="leg-chip metro">
                  <i /> {x.busMeta.metroSummary}
                </span>
                <span className="leg-arrow">→</span>
                <span className="leg-chip bus">
                  <i /> {x.busMeta.alightStop?.name}
                </span>
              </>
            ) : (
              <>
                <span className="leg-chip bus">
                  <i /> Board {x.busMeta.boardStop?.name}
                  {x.busMeta.departureIst ? ` · ${x.busMeta.departureIst}` : ""}
                </span>
                {x.busMeta.transferStop && (
                  <>
                    <span className="leg-arrow">→</span>
                    <span className="leg-chip xfer">{x.busMeta.transferStop.name}</span>
                  </>
                )}
                <span className="leg-arrow">→</span>
                <span className="leg-chip walk">
                  <i /> {x.busMeta.alightStop?.name}
                </span>
              </>
            )}
          </div>
        )}
        <div className="route-inline-metrics">
          <span><b>{m[0]}</b> open shops</span>
          <span aria-hidden="true">·</span>
          <span><b>{m[1]}</b> main rd</span>
          <span aria-hidden="true">·</span>
          <span><b>{m[3]}</b> max gap</span>
          {x.environmentalHazards?.worstWeather?.temperatureC != null && (
            <>
              <span aria-hidden="true">·</span>
              <span>{x.environmentalHazards.worstWeather.temperatureC}°C</span>
            </>
          )}
        </div>
        <div className="route-score-meter" aria-hidden="true">
          <span
            data-band={scoreBandAttr}
            style={{ width: `${Math.max(8, Math.min(100, displayScore || 0))}%` }}
          />
        </div>
      </button>
    );
  };

  const ActiveModeIcon = activeMobileModeIcon;
  const selectedRouteIdx = Math.max(0, routes.findIndex((x) => x.id === selected));
  // Google-Maps-style mobile loading: keep on-map elements OFF while browsing freely,
  // then automatically reveal route corridor places AFTER the route line & camera settle.
  useEffect(() => {
    if (!isCompactMobile || userPickedPoiScopeRef.current) return undefined;
    if (!r) {
      setPoiScopeState("none");
      return undefined;
    }
    const timer = window.setTimeout(() => {
      if (!userPickedPoiScopeRef.current) {
        setPoiScopeState("route");
      }
    }, 650);
    return () => window.clearTimeout(timer);
  }, [isCompactMobile, r]);
  const selectedRouteScore = r
    ? (r.score ?? r.estimatedScore ?? Math.round((r.raw / (r.maxPoints || 100)) * 100))
    : null;
  const filteredMobileRoutes =
    !isTransitView || transitFilter === "all"
      ? routes.map((x, idx) => ({ x, idx }))
      : transitFilter === "metro"
        ? metroRoutes
        : busOnlyRoutes;

  useEffect(() => {
    if (!isTransitView || !filteredMobileRoutes.length) return;
    if (!filteredMobileRoutes.some(({ x }) => x.id === selected)) {
      pick(filteredMobileRoutes[0].x.id);
    }
  }, [transitFilter, isTransitView]);

  const filteredHazards = useMemo(() => {
    const minSev = SEVERITY_RANK[hazardFilters.severity] || 0;
    return activeHazards.filter((h) => {
      if (hazardFilters.category !== "all" && h.hazard_type !== hazardFilters.category) return false;
      if (minSev && (SEVERITY_RANK[h.severity] || 1) < minSev) return false;
      if (hazardFilters.mode !== "all") {
        const modes = (h.affected_modes || []).map(normalizeTravelModeForHazard);
        if (!modes.includes(normalizeTravelModeForHazard(hazardFilters.mode))) return false;
      }
      return true;
    });
  }, [activeHazards, hazardFilters]);

  const activeFloodZones = r?.environmentalHazards?.floodScreeningZones || [];

  const intelligenceOverlay = useMemo(() => {
    return {
      hazardFeatures: intelLayers.hazards
        ? filteredHazards.map((h) => ({
            type: "Feature",
            geometry: { type: "Point", coordinates: [h.longitude, h.latitude] },
            properties: {
              kind: "hazard",
              id: h.id,
              color: HAZARD_TYPES[h.hazard_type]?.color || "#f59e0b",
            },
          }))
        : [],
      floodFeatures: intelLayers.floodScreening
        ? activeFloodZones.map((z) => ({
            type: "Feature",
            geometry: { type: "Point", coordinates: z.coords },
            properties: { kind: "flood_screen", id: z.id },
          }))
        : [],
      roadAnomalyFeatures: intelLayers.roadAnomalies
        ? roadAnomalies.map((a) => ({
            type: "Feature",
            geometry: { type: "Point", coordinates: [a.longitude, a.latitude] },
            properties: { kind: "road_anomaly", id: a.id },
          }))
        : [],
      acousticActive: Boolean(intelLayers.acoustic),
      acousticFeatures: intelLayers.acoustic
        ? acousticObservations
            .map((o) => {
              const band = classifyActivityVisualBand(o);
              const hasLine = Array.isArray(o.segment_coords) && o.segment_coords.length >= 2;
              const lon = Number(o.center_lon ?? o.longitude);
              const lat = Number(o.center_lat ?? o.latitude);
              if (!hasLine && (!Number.isFinite(lon) || !Number.isFinite(lat))) return null;
              return {
                type: "Feature",
                geometry: hasLine
                  ? { type: "LineString", coordinates: o.segment_coords }
                  : { type: "Point", coordinates: [lon, lat] },
                properties: {
                  kind: "acoustic",
                  id: o.id || o.segment_id,
                  color: ACOUSTIC_BAND_COLORS[band] || "#475569",
                },
              };
            })
            .filter(Boolean)
        : [],
      showRadar: Boolean(intelLayers.radar),
      radarTileUrl: radarFrame?.tileUrl || "",
      pickingHazard: pickingHazardPin,
      onPickHazard: (coords) => {
        setHazardDraftCoords(coords);
        setPickingHazardPin(false);
        setHazardReportOpen(true);
      },
      onSelectMarker: ({ kind, id }) => {
        if (kind === "hazard") {
          const found = activeHazards.find((x) => x.id === id);
          if (found) setSelectedIntelMarker({ kind: "hazard", raw: found });
        } else if (kind === "flood_screen") {
          const found = activeFloodZones.find((x) => x.id === id);
          if (found) setSelectedIntelMarker({ kind: "flood_screen", raw: found });
        } else if (kind === "road_anomaly") {
          const found = roadAnomalies.find((x) => x.id === id);
          if (found) setSelectedIntelMarker({ kind: "road_anomaly", raw: found });
        } else if (kind === "acoustic") {
          const found = acousticObservations.find((x) => (x.id || x.segment_id) === id);
          if (found) {
            const band = classifyActivityVisualBand(found);
            setSelectedIntelMarker({
              kind: "acoustic",
              raw: {
                activityBand: band,
                activityLevel: band === "insufficient" ? "Insufficient data" : `${band[0].toUpperCase()}${band.slice(1)} acoustic activity`,
                confidence: found.confidence,
                observationCount: found.observation_count || 1,
                dominantCategory: ACOUSTIC_CATEGORIES[found.sound_category] || found.sound_category,
                isCurrent: Date.now() - Date.parse(found.last_observed_at || 0) < 3 * 3600 * 1000,
                lastObservedAt: found.last_observed_at,
              },
            });
          }
        }
      },
    };
  }, [intelLayers, filteredHazards, activeFloodZones, radarFrame, pickingHazardPin, activeHazards, acousticObservations]);

  async function handleQuickDestinationChange(v) {
    invalidate(false);
    setTo(v);
    if (!v?.coords) return;
    setDirectionsOpen(false);
    setDetailsPopupOpen(true);
    let origin = from.coords
      ? from
      : position?.coords
        ? { label: from.label || "Your current location", coords: position.coords }
        : null;
    if (!origin) {
      note("Getting your live location…");
      setLocatingForRoute(true);
      let gps = null;
      try {
        gps = await resolveLiveGps({ forceRefresh: false });
      } finally {
        setLocatingForRoute(false);
      }
      if (gps?.ok && gps.coords) {
        origin = { label: gps.address || "Your current location", coords: gps.coords };
        setFrom(origin);
      } else {
        if (isMobile) {
          setMobileSheet("planner");
          setMobileSnap("full");
        } else {
          setDirectionsOpen(true);
        }
        setGeo(
          gps?.message ||
            "We couldn't access your current location. Enter your starting point instead.",
        );
        note("");
        setTimeout(() => {
          document
            .querySelector(
              isMobile
                ? ".mobile-planner-wrap input[role=combobox]"
                : ".explore-floating-left input[role=combobox]",
            )
            ?.focus();
        }, 50);
        return;
      }
    } else if (!from.coords) {
      setFrom(origin);
    }
    void compare(null, mode, width, pages, origin, v);
  }

  const ActiveModeIconSummary = activeMobileModeIcon;
  const activeModeShortLabel =
    mode === "motorcycle" ? "2W" : mode === "drive" ? "Car" : mode === "bus" ? "Bus" : "Walk";
  const compactOrigin = from.label ? from.label.split(",")[0] : "Current location";
  const compactDest = to.label ? to.label.split(",")[0] : "Destination";
  const compactDepLabel = liveNowSync ? "Now" : date.slice(11, 16) || "Custom";
  const isRoutesDrawerExpanded = routesMenuOpen || routesMenuPinned;

  const allRoutesListJsx = routes.length > 0 && (
    <div className="floating-routes-list" aria-label="Available route options">
      {!isTransitView ? (
        routes.map((x, i) => renderRouteCard(x, i))
      ) : (
        <>
          {firstWarning && (
            <div className="late-night-banner" role="alert">
              <strong>⚠ Late-night timing warning</strong>
              <p>{firstWarning}</p>
              <div className="late-night-actions">
                <button
                  type="button"
                  onClick={() => {
                    invalidate();
                    setMode("motorcycle");
                    compare(null, "motorcycle");
                  }}
                >
                  Switch to 2 Wheeler
                </button>
                <button
                  type="button"
                  onClick={() => {
                    invalidate();
                    setMode("drive");
                    compare(null, "drive");
                  }}
                >
                  Switch to Car / Cab
                </button>
              </div>
            </div>
          )}
          {(metroRoutes.length > 0 || busOnlyRoutes.length > 0) && (
            <div className="transit-section-tabs" role="tablist" aria-label="Transit option filter">
              <button
                type="button"
                role="tab"
                aria-selected={transitFilter === "all"}
                onClick={() => setTransitFilter("all")}
              >
                All ({routes.length})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={transitFilter === "metro"}
                onClick={() => setTransitFilter("metro")}
              >
                Metro + Bus ({metroRoutes.length})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={transitFilter === "bus"}
                onClick={() => setTransitFilter("bus")}
              >
                Bus only ({busOnlyRoutes.length})
              </button>
            </div>
          )}
          {metroRoutes.length > 0 && transitFilter !== "bus" && (
            <section className="transit-group" aria-label="Metro with bus routes">
              <div className="transit-section-head">
                <span>
                  <i className="dot metro" /> Metro with Bus
                </span>
                <small>{metroRoutes.length} {metroRoutes.length === 1 ? "option" : "options"} · high-freq hubs</small>
              </div>
              {metroRoutes.map(({ x, idx }) => renderRouteCard(x, idx))}
            </section>
          )}
          {busOnlyRoutes.length > 0 && transitFilter !== "metro" && (
            <section className="transit-group" aria-label="Bus only routes">
              <div className="transit-section-head">
                <span>
                  <i className="dot bus" /> Bus only
                </span>
                <small>{busOnlyRoutes.length} {busOnlyRoutes.length === 1 ? "option" : "options"} · BMTC direct/transfer</small>
              </div>
              {busOnlyRoutes.map(({ x, idx }) => renderRouteCard(x, idx))}
            </section>
          )}
          {fallbackRoutes.length > 0 && transitFilter === "all" && (
            <section className="transit-group" aria-label="Always open alternatives without closing timings">
              <div className="transit-section-head">
                <span>
                  <i className="dot open" /> No closing-time alternatives
                </span>
                <small>Open 24/7 road routes</small>
              </div>
              {fallbackRoutes.map(({ x, idx }) => renderRouteCard(x, idx))}
            </section>
          )}
        </>
      )}
    </div>
  );

  const routeDetailsBoxJsx = r && detailsPopupOpen && (
    <section className="floating-route-popup in-left-slot" aria-label="Selected route details">
      <div className="floating-popup-head">
        <div className="floating-popup-top-row">
          <div className="floating-popup-title">
            <span className="floating-popup-badge">
              Route {String.fromCharCode(65 + Math.max(0, selectedRouteIdx))}
            </span>
            <div>
              <strong>{Math.ceil(r.time / 60)} min</strong>
              <span>
                {(r.distance / 1000).toFixed(2)} km · {r.places.length} places
              </span>
            </div>
          </div>
          <button
            type="button"
            className="floating-icon-close"
            aria-label="Close route details"
            onClick={() => setDetailsPopupOpen(false)}
          >
            <X size={15} />
          </button>
        </div>
        <button
          type="button"
          className="start-nav-cta compact"
          onClick={() => (navActive ? stopNavigation() : startNavigation(r))}
        >
          <Navigation size={15} />
          {navActive ? "Stop live directions" : "Start live directions"}
        </button>
      </div>

      <div className="floating-popup-body">
        {r?.busMeta?.lateNightWarning && (
          <div
            role="alert"
            style={{
              margin: "0 0 10px",
              padding: "9px 11px",
              borderRadius: 10,
              fontSize: 12,
              lineHeight: 1.4,
              fontWeight: 600,
              background: "rgba(239, 68, 68, 0.16)",
              border: "1px solid rgba(239, 68, 68, 0.45)",
              color: "#fecaca",
            }}
          >
            ⚠ {r.busMeta.lateNightWarning}
          </div>
        )}
        <div className="insights-pill-strip" role="group" aria-label="Route analysis tools">
          <button
            type="button"
            className="insights-mini-btn"
            onClick={() => setInsightsTab("score")}
          >
            <ShieldCheck size={13} />
            <span>
              {r.score != null
                ? `Score ${r.score}`
                : r.estimatedScore != null
                  ? `Score ~${r.estimatedScore}`
                  : "Score"}
            </span>
          </button>
          <button
            type="button"
            className="insights-mini-btn"
            onClick={() => setInsightsTab("compare")}
          >
            <GitCompareArrows size={14} />
            <span>Compare ({routes.length})</span>
          </button>
          <button
            type="button"
            className="insights-mini-btn cctv"
            onClick={() => setInsightsTab("cctv")}
          >
            <Camera size={14} />
            <span>CCTV</span>
          </button>
          <button
            type="button"
            className="insights-mini-btn"
            onClick={() => openDiscovery({ routeId: r.id })}
          >
            <MapPin size={14} />
            <span>Places ↗</span>
          </button>
        </div>

        <div className="sidebar-inspector-tabs" role="tablist" aria-label="Route workspace sections">
          <button
            type="button"
            role="tab"
            aria-selected={sidebarTab === "summary"}
            onClick={() => setSidebarTab("summary")}
          >
            Route Summary
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={sidebarTab === "places"}
            onClick={() => setSidebarTab("places")}
          >
            Places ({r.places.length}) &amp; Community
          </button>
        </div>

        {sidebarTab === "summary" ? (
          <>
            <Overview
              r={r}
              reports={community.reports}
              sections={sections}
              comparison={routes.find((route) => route.id !== r.id)}
              onSegment={setSegment}
            />
            {pages < 6 && r.coverage?.some((g) => g.state === "limited") && (
              <p className="expand-discovery-row">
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
        ) : (
          <div className="sidebar-places-pane">
            <PlaceList
              r={r}
              choose={(id) => {
                community.select(null);
                pick(id);
              }}
            />
            <div className="sidebar-footer-tools">
              <label className="alt-toggle-pill">
                <input
                  type="checkbox"
                  checked={alternatives}
                  onChange={(e) => toggle(e.target.checked)}
                />
                <span>Show alternative routes (coral)</span>
              </label>
              <Community
                key={user?.id || "guest"}
                map={community}
                route={r}
                user={user}
                login={login}
              />
            </div>
          </div>
        )}
        <p className="fine">
          Activity estimates reflect open map schedules and do not guarantee personal safety.
        </p>
      </div>
    </section>
  );

  return (
    <main
      className={`explore-app ${isMobile ? "is-mobile" : ""}${navActive ? " is-nav-open" : ""}`}
      data-mobile-sheet={isMobile ? mobileSheet || "none" : undefined}
      data-mobile-snap={isMobile ? mobileSnap : undefined}
      style={
        mobileSheetClearance
          ? { "--mobile-sheet-clearance": mobileSheetClearance }
          : undefined
      }
    >
      {!isMobile && !navActive && (
        <aside
          className={`explore-floating-left ${routes.length > 0 ? "has-routes" : ""}`}
          aria-label="Route search and details"
        >
          {!directionsOpen && routes.length === 0 && !((busy || locatingForRoute) && to?.coords) ? (
            <div className="gmaps-search-pill">
              <SearchIcon size={17} className="gmaps-search-lead" aria-hidden="true" />
              <div className="gmaps-search-input-wrap">
                <Search
                  label="To"
                  hideLabel
                  placeholder="Search destination in Bengaluru…"
                  value={to}
                  bias={from.coords || position?.coords || DEFAULT_BLR_CENTER}
                  popular={popularDestinations}
                  onChoosePopular={recordDestination}
                  change={(v) => {
                    void handleQuickDestinationChange(v);
                  }}
                />
              </div>
              <button
                type="button"
                className="gmaps-bar-icon-btn directions"
                onClick={() => setDirectionsOpen(true)}
                aria-label="Open directions"
                title="Directions & travel options"
              >
                <CornerUpRight size={16} />
              </button>
              <button
                type="button"
                className="gmaps-bar-icon-btn guide"
                onClick={() => setStarterOpen(true)}
                aria-label="Open Wayora starter guide"
                title="App starter guide"
              >
                <HelpCircle size={16} />
              </button>
            </div>
          ) : !directionsOpen ? (
            <div className="floating-planner-summary">
              <button
                type="button"
                className="planner-summary-trigger"
                onClick={() => setDirectionsOpen(true)}
                title="Edit origin, destination, mode or departure time"
              >
                <span className="planner-summary-mode">
                  <ActiveModeIconSummary size={14} aria-hidden="true" />
                  <span>{activeModeShortLabel}</span>
                </span>
                <span className="planner-summary-route">
                  <strong>{compactDest}</strong>
                  <small>
                    {locatingForRoute
                      ? "Getting live location…"
                      : busy && routes.length === 0
                        ? "Finding routes…"
                        : `From ${compactOrigin} · ${compactDepLabel}`}
                  </small>
                </span>
              </button>
              <div className="planner-summary-actions">
                <button
                  type="button"
                  className="planner-summary-edit"
                  onClick={() => setDirectionsOpen(true)}
                >
                  Edit
                </button>
                <button
                  type="button"
                  className="floating-icon-close"
                  aria-label="Clear trip and return to search"
                  title="Clear search"
                  onClick={() => {
                    invalidate(false);
                    setTo({ label: "" });
                    setDetailsPopupOpen(false);
                    setRoutesMenuOpen(false);
                    setRoutesMenuPinned(false);
                    setDirectionsOpen(false);
                  }}
                >
                  <X size={14} />
                </button>
              </div>
            </div>
          ) : (
            <div className="floating-planner-card">
              <div className="floating-planner-head">
                <div className="floating-planner-brand">
                  <span className="kicker">Select your route</span>
                </div>
                <div className="floating-planner-head-actions">
                  <button
                    type="button"
                    className="journey-guide-btn"
                    onClick={() => setStarterOpen(true)}
                    title="Open 4-step Wayora starter guide"
                  >
                    <HelpCircle size={13} /> Guide
                  </button>
                  <button
                    type="button"
                    className="floating-icon-close"
                    aria-label={routes.length > 0 ? "Minimize options" : "Close directions"}
                    title={routes.length > 0 ? "Minimize options" : "Close"}
                    onClick={() => {
                      setDirectionsOpen(false);
                    }}
                  >
                    <X size={15} />
                  </button>
                </div>
              </div>
              {plannerFormJsx}
              {(!apiKey || message) && (
                <p role="status" className="planner-status-msg">
                  {apiKey
                    ? message
                    : "Geoapify key missing. Configure VITE_GEOAPIFY_API_KEY."}
                </p>
              )}
            </div>
          )}

          {!directionsOpen && (busy || locatingForRoute) && routes.length === 0 && (
            <div className="floating-routes-loading" role="status">
              <span className="routes-loading-dot" aria-hidden="true" />
              <div>
                <strong>
                  {locatingForRoute ? "Pinpointing your starting point…" : "Finding fastest & safest routes…"}
                </strong>
                <span>{message || "Calculating 2-wheeler & street activity options"}</span>
              </div>
            </div>
          )}

          {!directionsOpen && routeDetailsBoxJsx}

          {!directionsOpen && r && !detailsPopupOpen && (
            <button
              type="button"
              className="floating-reopen-details-btn"
              onClick={() => setDetailsPopupOpen(true)}
            >
              <span>
                <strong>Route {String.fromCharCode(65 + Math.max(0, selectedRouteIdx))}</strong> · {Math.ceil(r.time / 60)} min
              </span>
              <span className="reopen-cta">View details</span>
            </button>
          )}
        </aside>
      )}

      {isMobile && !navActive && routes.length > 0 && (
        <aside className="mobile-left-route-rail" aria-label="Choose route">
          {filteredMobileRoutes.map(({ x, idx: i }) => {
            const sc =
              x.score ?? x.estimatedScore ?? Math.round((x.raw / (x.maxPoints || 100)) * 100);
            const band = sc >= 70 ? "high" : sc >= 50 ? "mid" : "low";
            const isClosed = Boolean(
              x.busMeta?.lateNightWarning ||
                x.busMeta?.metroActiveNow === false ||
                x.busMeta?.activeNow === false,
            );
            return (
              <button
                key={x.id}
                type="button"
                className="mobile-rail-chip"
                aria-pressed={selected === x.id}
                data-band={band}
                title={`Route ${String.fromCharCode(65 + i)} · ${Math.ceil(x.time / 60)} min${isClosed ? " (closed)" : ""}`}
                onClick={() => {
                  stopNavigation();
                  setSegment(null);
                  select(x.id);
                  setMobileSheet("routes");
                  setMobileSnap("half");
                  pick("");
                }}
              >
                <span className="m-rail-letter">{String.fromCharCode(65 + i)}</span>
                <span className="m-rail-min">{Math.ceil(x.time / 60)}m</span>
                <span className="m-rail-score" data-band={band}>
                  {x.scoringPending && !x.places.length ? "…" : sc}
                </span>
                {isClosed && <span className="m-rail-closed" title="Service closed at this time">!</span>}
              </button>
            );
          })}
        </aside>
      )}

      {!isMobile && !navActive && routes.length > 0 && (
        <aside
          className={`routes-hover-drawer ${isRoutesDrawerExpanded ? "is-open" : ""}`}
          aria-label="All possible routes"
          onMouseEnter={() => {
            clearTimeout(routesHoverTimerRef.current);
            setRoutesMenuOpen(true);
          }}
          onMouseLeave={() => {
            clearTimeout(routesHoverTimerRef.current);
            routesHoverTimerRef.current = setTimeout(() => {
              setRoutesMenuOpen(false);
            }, 140);
          }}
          onFocusCapture={() => {
            clearTimeout(routesHoverTimerRef.current);
            setRoutesMenuOpen(true);
          }}
          onBlurCapture={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget)) {
              setRoutesMenuOpen(false);
            }
          }}
        >
          {!isRoutesDrawerExpanded ? (
            <div className="routes-rail-view">
              <button
                type="button"
                className="routes-rail-head"
                onClick={() => setRoutesMenuPinned((v) => !v)}
                title="Hover or click to expand all routes"
              >
                <GitCompareArrows size={13} aria-hidden="true" />
                <span>Routes</span>
                <b>{routes.length}</b>
              </button>
              <div className="routes-rail-chips">
                {routes.map((x, i) => {
                  const displayScore =
                    x.score ?? x.estimatedScore ?? Math.round((x.raw / (x.maxPoints || 100)) * 100);
                  const band =
                    displayScore >= 70 ? "high" : displayScore >= 50 ? "mid" : "low";
                  return (
                    <button
                      key={x.id}
                      type="button"
                      className="routes-rail-chip"
                      aria-pressed={selected === x.id}
                      data-band={band}
                      title={`Route ${String.fromCharCode(65 + i)} · ${Math.ceil(x.time / 60)} min`}
                      onClick={() => {
                        stopNavigation();
                        setSegment(null);
                        select(x.id);
                        setDetailsPopupOpen(true);
                        pick("");
                      }}
                    >
                      <span className="rail-chip-letter">{String.fromCharCode(65 + i)}</span>
                      <span className="rail-chip-min">{Math.ceil(x.time / 60)}m</span>
                      <span className="rail-chip-score" data-band={band}>
                        {x.scoringPending ? `~${displayScore}` : displayScore}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="routes-drawer-expanded">
              <div className="routes-drawer-head">
                <div>
                  <strong>All routes ({routes.length})</strong>
                  <span>Click any route to inspect</span>
                </div>
                <button
                  type="button"
                  className="routes-drawer-pin"
                  aria-pressed={routesMenuPinned}
                  title={routesMenuPinned ? "Unpin routes menu" : "Keep routes menu open"}
                  onClick={() => {
                    if (routesMenuPinned) {
                      setRoutesMenuPinned(false);
                      setRoutesMenuOpen(false);
                    } else {
                      setRoutesMenuPinned(true);
                    }
                  }}
                >
                  {routesMenuPinned ? <X size={13} /> : <ChevronRight size={14} />}
                </button>
              </div>
              {allRoutesListJsx}
            </div>
          )}
        </aside>
      )}

      {!isMobile && !navActive && !r && (
        <div className="floating-community-anchor">
          {communityStandaloneOpen && (
            <div className="floating-community-popover" role="dialog" aria-label="Community street reports">
              <div className="floating-planner-head">
                <span className="kicker">COMMUNITY REPORTS</span>
                <button
                  type="button"
                  className="floating-icon-close"
                  aria-label="Close community reports"
                  onClick={() => setCommunityStandaloneOpen(false)}
                >
                  <X size={14} />
                </button>
              </div>
              <Community
                key={user?.id || "guest"}
                map={community}
                route={null}
                user={user}
                login={login}
              />
            </div>
          )}
          <button
            type="button"
            className="floating-community-fab"
            onClick={() => setCommunityStandaloneOpen((v) => !v)}
            aria-expanded={communityStandaloneOpen}
          >
            <MessageSquarePlus size={15} />
            <span>Community reports</span>
          </button>
        </div>
      )}
      <div className="mapspace">
        {isMobile && !navActive && (
          <>
            {/* Google Maps-Style Destination Search Pill on Mobile */}
            <div className="mobile-search-overlay">
              {routes.length === 0 && !((busy || locatingForRoute) && to?.coords) ? (
                <div className="mobile-search-bar mobile-search-pill">
                  <span className="mobile-search-icon" aria-hidden="true">
                    <SearchIcon size={16} />
                  </span>
                  <div className="mobile-search-input-wrap">
                    <Search
                      label="To"
                      hideLabel
                      placeholder="Search destination in Bengaluru…"
                      value={to}
                      bias={from.coords || position?.coords || DEFAULT_BLR_CENTER}
                      popular={popularDestinations}
                      onChoosePopular={recordDestination}
                      change={(v) => {
                        void handleQuickDestinationChange(v);
                      }}
                    />
                  </div>
                  <button
                    type="button"
                    className="mobile-search-icon-btn"
                    onClick={() => {
                      setMobileSheet("planner");
                      setMobileSnap("full");
                    }}
                    aria-label="Open directions and travel options"
                    title="Directions & travel options"
                  >
                    <CornerUpRight size={15} />
                  </button>
                </div>
              ) : (
                <div className="mobile-search-bar mobile-search-summary-pill">
                  <button
                    type="button"
                    className="mobile-search-summary-trigger"
                    onClick={() => {
                      setMobileSheet("planner");
                      setMobileSnap("full");
                    }}
                    aria-label="Edit route origin, mode, and destination"
                  >
                    <span className="mobile-search-mode" aria-hidden="true">
                      <ActiveModeIcon size={15} />
                    </span>
                    <span className="mobile-search-copy">
                      <strong>{to.label ? to.label.split(",")[0] : "Destination"}</strong>
                      <small>
                        {locatingForRoute
                          ? "Getting live location…"
                          : busy && routes.length === 0
                            ? "Finding routes…"
                            : `From ${from.label ? from.label.split(",")[0] : "Current GPS"} · ${
                                mode === "motorcycle"
                                  ? "2W"
                                  : mode === "drive"
                                    ? "Car"
                                    : mode === "bus"
                                      ? "Bus"
                                      : "Walk"
                              }`}
                      </small>
                    </span>
                  </button>
                  <button
                    type="button"
                    className="mobile-search-clear-btn"
                    aria-label="Clear destination and return to search"
                    onClick={() => {
                      invalidate(false);
                      setTo({ label: "" });
                      setMobileSheet(null);
                    }}
                  >
                    <X size={14} />
                  </button>
                </div>
              )}

              {routes.length > 0 && mobileSheet !== "routes" && (
                <button
                  type="button"
                  className="mobile-routes-reopen-pill"
                  onClick={() => {
                    setMobileSheet("routes");
                    setMobileSnap("peek");
                  }}
                >
                  {routes.length} {routes.length === 1 ? "route" : "routes"} <ChevronRight size={14} />
                </button>
              )}
            </div>

            {/* Map top pills (Street Activity, Map layers & legend, Weather, SOS) render inside Atlas */}

            {/* Compact Floating Map Controls on Right (single recenter lives in Atlas) */}
            {r && (
              <div className="mobile-map-actions" role="group" aria-label="Route map controls">
                <button
                  type="button"
                  className="mobile-map-fab"
                  aria-label="Fit entire route in view"
                  title="Fit route"
                  onClick={() => atlasApi?.fitRoute()}
                >
                  <Maximize2 size={18} />
                </button>
                <button
                  type="button"
                  className={`mobile-map-fab ${pickingVia ? "active" : ""}`}
                  aria-pressed={pickingVia}
                  aria-label={pickingVia ? "Cancel road pick" : "Prefer road on map"}
                  title="Prefer road on map"
                  onClick={() => {
                    community.pick(false);
                    setMapPickMode(null);
                    setPickingVia((v) => !v);
                  }}
                >
                  <GitBranch size={18} />
                </button>
              </div>
            )}
          </>
        )}
        <Atlas
          community={community}
          sections={sections}
          user={user}
          login={login}
          position={position}
          recenterSeq={recenterSeq}
          onRecenter={() => locate(false)}
          onSos={() => openSosAndAlertGuardian("Traveler tapped SOS")}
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
          destination={to.coords}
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
            setMapPickMode(null);
            setPickingVia((v) => !v);
          }}
          mapPickMode={mapPickMode}
          onPickEndpoint={handleMapPickEndpoint}
          onChangeMapPickMode={(m) => {
            setPickingVia(false);
            community.pick(false);
            setMapPickMode(m);
          }}
          showTraffic={showTraffic}
          onToggleTraffic={toggleLiveTraffic}
          trafficData={trafficData}
          trafficLoading={trafficLoading}
          trafficError={trafficError}
          isMobile={isMobile}
          mobileBottomPadding={mobileBottomPadding}
          activityMode={activityMode}
          onChangeActivityMode={setActivityMode}
          poiScope={poiScope}
          onChangePoiScope={setPoiScope}
          onAtlasApi={setAtlasApi}
          intelligenceOverlay={intelligenceOverlay}
          showIntelPanel={showIntelPanel}
          onToggleIntelPanel={() => {
            setShowAcousticPanel(false);
            setShowIntelPanel((v) => !v);
          }}
          showAcousticPanel={showAcousticPanel}
          onToggleAcousticPanel={() => {
            setShowIntelPanel(false);
            setShowAcousticPanel((v) => !v);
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
          navFullscreen={navFullscreen}
          onToggleNavFullscreen={() => setNavFullscreen((v) => !v)}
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
              online={networkOnline}
              queueCount={vaultQueueCount}
              verifiedVehicle={verifiedVehicle}
              vehicleMonitor={vehicleMonitorState}
              onOpenVerifyVehicle={() => setVehicleVerifyOpen(true)}
              onOpenCoRide={() => setCoRideOpen(true)}
              onOpenSosCam={() => openSosAndAlertGuardian("Traveler opened Live SOS Cam from HUD")}
              onMarkIncident={async () => {
                const c = activeNavSample?.coords || position?.coords;
                await recordIncidentEvent({
                  userId: user?.id || "",
                  journeyId: safetySessionId || `nav-${Date.now()}`,
                  eventType: "user_incident",
                  latitude: Array.isArray(c) ? c[1] : null,
                  longitude: Array.isArray(c) ? c[0] : null,
                  accuracyM: activeNavSample?.accuracy || null,
                  summaryPublic: "Incident marker dropped during active navigation",
                  sensitiveDetails: {
                    routeLabel: r?.label || "Active Route",
                    vehiclePlate: verifiedVehicle?.confirmed_registration || null,
                  },
                });
                setVaultQueueCount(getOfflineQueueCount());
                setGeo("Encrypted incident marker saved to SafeTrack Vault.");
              }}
              onExit={stopNavigation}
            />
          }
        />
        <GeminiVoiceAssistant
          getContext={getVoiceContext}
          onToolCall={handleVoiceToolCall}
          navActive={navActive}
          gpsReady={Boolean(navGps?.coords || position?.coords)}
          onRequestGps={resolveLiveGps}
          isMobile={isMobile}
          bottomOffset={gvaBottomOffset}
          obscured={gvaObscured}
          onOpenChange={setMobileVoiceOpen}
          wakeEnabled={featurePrefs.enableWakeWordWayora !== false}
        />
        {!isMobile && community.selected && (
          <ReportInfo
            r={community.selected}
            close={() => community.select(null)}
          />
        )}
        {!isMobile && activePlaceObj && !community.selected && (
          <PlaceInfo
            findBusiness={r ? () => openDiscovery({ routeId: r.id, poi: activePlaceObj }) : undefined}
            p={activePlaceObj}
            destCoords={to.coords}
            close={() => {
              pick("");
              setSelectedMapPoi(null);
            }}
          />
        )}
      </div>

      {/* MOBILE BOTTOM SHEETS FOR /explore */}
      {isMobile && !navActive && (
        <>
          <MobileBottomSheet
            open={mobileSheet === "planner"}
            snap={mobileSnap}
            onSnapChange={setMobileSnap}
            onClose={() => setMobileSheet(routes.length ? "routes" : null)}
            onBack={routes.length ? () => { setMobileSheet("routes"); setMobileSnap("peek"); } : undefined}
            title="Plan your journey"
            subtitle="Bengaluru evening activity & route planner"
            ariaLabel="Route planner"
          >
            <div className="mobile-planner-wrap">
              {plannerFormJsx}
              {busy || message ? (
                <p role="status" className="mobile-status-note">
                  {apiKey ? message : "Geoapify key missing."}
                </p>
              ) : null}
            </div>
          </MobileBottomSheet>

          <MobileBottomSheet
            open={mobileSheet === "routes" && routes.length > 0}
            snap={mobileSnap}
            onSnapChange={setMobileSnap}
            onClose={() => {
              if (mobileSnap !== "peek") {
                setMobileSnap("peek");
              } else {
                setMobileSheet(null);
              }
            }}
            noBackdrop={mobileSnap === "peek"}
            title={
              r
                ? `Route ${String.fromCharCode(65 + selectedRouteIdx)} · ${Math.ceil(r.time / 60)} min (${km(r.distance)})`
                : "Routes"
            }
            subtitle={
              r
                ? `Arrives ${clock(r.start + r.time * 1000)} IST · ${
                    selectedRouteScore !== null ? `Score ${selectedRouteScore}/100` : "Scoring…"
                  }`
                : ""
            }
            headerExtra={
              r ? (
                <button
                  type="button"
                  className="mobile-start-pill"
                  onClick={() => startNavigation(r)}
                >
                  <Navigation size={14} /> Start
                </button>
              ) : null
            }
            peekContent={
              routes.length > 0 ? (
                <div className="mobile-routes-peek">
                  {isTransitView && (metroRoutes.length > 0 || busOnlyRoutes.length > 0) && (
                    <div className="mobile-transit-chips" role="tablist" aria-label="Transit filter">
                      <button
                        type="button"
                        role="tab"
                        aria-selected={transitFilter === "all"}
                        onClick={() => setTransitFilter("all")}
                      >
                        All ({routes.length})
                      </button>
                      <button
                        type="button"
                        role="tab"
                        aria-selected={transitFilter === "metro"}
                        onClick={() => setTransitFilter("metro")}
                      >
                        Metro+Bus ({metroRoutes.length})
                      </button>
                      <button
                        type="button"
                        role="tab"
                        aria-selected={transitFilter === "bus"}
                        onClick={() => setTransitFilter("bus")}
                      >
                        Bus ({busOnlyRoutes.length})
                      </button>
                    </div>
                  )}
                  <div className="mobile-alt-strip" role="region" aria-label="Route alternatives">
                    {filteredMobileRoutes.map(({ x, idx }) => {
                      const sc =
                        x.score ?? x.estimatedScore ?? Math.round((x.raw / (x.maxPoints || 100)) * 100);
                      const band = sc >= 70 ? "high" : sc >= 50 ? "mid" : "low";
                      const closedLabel = x.busMeta?.isMetroCombo
                        ? x.busMeta.metroActiveNow === false
                          ? " · Metro closed"
                          : x.busMeta.accessBusActiveNow === false || x.busMeta.egressBusActiveNow === false
                            ? " · Bus closed"
                            : ""
                        : x.busMeta?.activeNow === false
                          ? " · Bus closed"
                          : "";
                      const tag = x.busMeta?.isMetroCombo
                        ? `Metro+Bus${closedLabel}`
                        : x.busMeta
                          ? `BMTC ${x.busMeta.routeNos[0] || ""}${closedLabel}`
                          : x.id === "custom_path"
                            ? "Preferred"
                            : x.time === Math.min(...routes.map((y) => y.time))
                              ? "Fastest"
                              : `${x.open.length} open`;
                      return (
                        <button
                          key={x.id}
                          type="button"
                          className="mobile-alt-chip"
                          aria-pressed={selected === x.id}
                          onClick={() => {
                            stopNavigation();
                            setSegment(null);
                            select(x.id);
                            pick("");
                          }}
                        >
                          <div className="mobile-alt-chip-top">
                            <strong>
                              {String.fromCharCode(65 + idx)} · {Math.ceil(x.time / 60)}m
                            </strong>
                            <span data-band={band}>
                              {x.scoringPending && !x.places.length ? "…" : sc}
                            </span>
                          </div>
                          <small>
                            {(x.distance / 1000).toFixed(1)} km · {tag}
                          </small>
                        </button>
                      );
                    })}
                  </div>
                  <div className="mobile-peek-actions">
                    <button
                      type="button"
                      onClick={() => {
                        setMobileSheet("planner");
                        setMobileSnap("full");
                      }}
                    >
                      Edit route
                    </button>
                    {r && (
                      <button type="button" onClick={() => setInsightsTab("score")}>
                        Score &amp; CCTV
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() =>
                        setMobileSnap((s) => (s === "peek" ? "half" : s === "half" ? "full" : "peek"))
                      }
                    >
                      {mobileSnap === "peek" ? "More details ↑" : "Map view ↓"}
                    </button>
                  </div>
                </div>
              ) : null
            }
            ariaLabel="Route details and alternatives"
          >
            {message && <p role="status" className="mobile-status-note">{message}</p>}
            {firstWarning && (
              <div className="late-night-banner" role="alert">
                <strong>⚠ Late-night timing warning</strong>
                <p>{firstWarning}</p>
                <div className="late-night-actions">
                  <button
                    type="button"
                    onClick={() => {
                      invalidate();
                      setMode("motorcycle");
                      compare(null, "motorcycle");
                    }}
                  >
                    Switch to 2 Wheeler
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      invalidate();
                      setMode("drive");
                      compare(null, "drive");
                    }}
                  >
                    Switch to Car / Cab
                  </button>
                </div>
              </div>
            )}
            {r && renderRouteCard(r, selectedRouteIdx)}
            {r && (
              <>
                <div className="mobile-route-tools-row" style={{ display: "flex", gap: 6, flexWrap: "wrap", margin: "6px 0 8px" }}>
                  <button
                    type="button"
                    className={`journey-chip-btn ${pickingVia ? "active" : ""}`}
                    aria-pressed={pickingVia}
                    onClick={() => {
                      community.pick(false);
                      setMapPickMode(null);
                      setPickingVia((v) => !v);
                    }}
                    title="Click any street or junction on the map to route through it"
                  >
                    <GitBranch size={13} /> {pickingVia ? "Cancel road pick" : "Prefer route"}
                  </button>
                  {customVias.length > 0 && (
                    <button
                      type="button"
                      className="journey-chip-btn danger"
                      onClick={() => {
                        setCustomVias([]);
                        setPickingVia(false);
                        setRoutes((current) => {
                          const next = current.filter((x) => x.id !== "custom_path");
                          if (selected === "custom_path" && next[0]) select(next[0].id);
                          return next;
                        });
                      }}
                    >
                      Clear via ({customVias.length})
                    </button>
                  )}
                </div>
                <div className="sidebar-inspector-tabs" role="tablist" aria-label="Route workspace sections">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={sidebarTab === "summary"}
                    onClick={() => setSidebarTab("summary")}
                  >
                    Route Summary
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={sidebarTab === "places"}
                    onClick={() => setSidebarTab("places")}
                  >
                    Places ({r.places.length}) &amp; Community
                  </button>
                </div>
                {sidebarTab === "summary" ? (
                  <>
                    {r?.busMeta?.lateNightWarning && (
                      <div
                        role="alert"
                        style={{
                          margin: "0 0 10px",
                          padding: "9px 11px",
                          borderRadius: 10,
                          fontSize: 12,
                          lineHeight: 1.4,
                          fontWeight: 600,
                          background: "rgba(239, 68, 68, 0.16)",
                          border: "1px solid rgba(239, 68, 68, 0.45)",
                          color: "#fecaca",
                        }}
                      >
                        ⚠ {r.busMeta.lateNightWarning}
                      </div>
                    )}
                    <Overview
                    r={r}
                    reports={community.reports}
                    sections={sections}
                    comparison={routes.find((route) => route.id !== r.id)}
                    onSegment={(seg) => {
                      setSegment(seg);
                      setMobileSnap("peek");
                    }}
                  />
                  </>
                ) : (
                  <div className="sidebar-places-pane">
                    <PlaceList
                      r={r}
                      choose={(id) => {
                        community.select(null);
                        setMobilePrevSheet("routes");
                        pick(id);
                      }}
                    />
                    <div className="sidebar-footer-tools">
                      <label className="alt-toggle-pill">
                        <input
                          type="checkbox"
                          checked={alternatives}
                          onChange={(e) => toggle(e.target.checked)}
                        />
                        <span>Show alternative routes (coral)</span>
                      </label>
                      <Community
                        key={user?.id || "guest"}
                        map={community}
                        route={r}
                        user={user}
                        login={login}
                      />
                    </div>
                  </div>
                )}
              </>
            )}
            <p className="fine">
              Activity estimates reflect open map schedules and do not guarantee personal safety.
            </p>
          </MobileBottomSheet>

          <MobileBottomSheet
            open={mobileSheet === "layers"}
            snap={mobileSnap}
            onSnapChange={setMobileSnap}
            onClose={() => setMobileSheet(routes.length ? "routes" : null)}
            title="Map Layers & Legend"
            subtitle="Visibility, activity, actions & route key"
            ariaLabel="Map filters, activity, actions and legend"
          >
            <div className="mobile-layers-sheet">
              <div className="map-seg-tabs cols-4 mobile" role="tablist" aria-label="Layers sheet tabs">
                <button
                  type="button"
                  role="tab"
                  aria-selected={mobileLayersTab === "layers"}
                  onClick={() => setMobileLayersTab("layers")}
                >
                  Layers
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={mobileLayersTab === "activity"}
                  onClick={() => setMobileLayersTab("activity")}
                >
                  Activity
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={mobileLayersTab === "actions"}
                  onClick={() => setMobileLayersTab("actions")}
                >
                  Actions
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={mobileLayersTab === "legend"}
                  onClick={() => setMobileLayersTab("legend")}
                >
                  Legend
                </button>
              </div>

              {mobileLayersTab === "layers" && (
                <>
                  <div className="mobile-layer-section">
                    <div className="mobile-layer-cat-head">
                      <small className="kicker">Place visibility</small>
                      <small className="mobile-layer-count">{atlasApi?.legendPlaces?.length ?? 0} shown</small>
                    </div>
                    <div className="mobile-seg-row" role="group" aria-label="Map elements visibility">
                      {[
                        ["all", "All on map"],
                        ["route", `Route · ${width} m`],
                        ["none", "Hide all"],
                      ].map(([val, lbl]) => (
                        <button
                          key={val}
                          type="button"
                          aria-pressed={poiScope === val}
                          onClick={() => setPoiScope(val)}
                        >
                          {lbl}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="mobile-layer-section">
                    <div className="mobile-layer-cat-head">
                      <small className="kicker">Categories</small>
                      <div className="map-menu-bulk-actions">
                        <button
                          type="button"
                          className="map-menu-link-btn"
                          onClick={() => filter(placeGroups.map((g) => g[0]))}
                        >
                          All
                        </button>
                        <span aria-hidden="true">·</span>
                        <button
                          type="button"
                          className="map-menu-link-btn"
                          onClick={() => filter([])}
                        >
                          None
                        </button>
                      </div>
                    </div>
                    <div className="mobile-cat-grid">
                      {placeGroups.map(([id, label, color, icon]) => (
                        <label
                          key={id}
                          className={`mobile-cat-item ${filters.includes(id) ? "checked" : ""}`}
                        >
                          <input
                            type="checkbox"
                            checked={filters.includes(id)}
                            onChange={() =>
                              filter(
                                filters.includes(id)
                                  ? filters.filter((k) => k !== id)
                                  : [...filters, id],
                              )
                            }
                          />
                          <span
                            className="map-cat-swatch"
                            style={{ backgroundColor: color }}
                            aria-hidden="true"
                          />
                          <span className="map-cat-glyph" aria-hidden="true">{icon}</span>
                          <span className="cat-name">{label}</span>
                          <small>
                            {(atlasApi?.legendPlaces || []).filter((p) => p.displayGroup === id).length}
                          </small>
                        </label>
                      ))}
                    </div>
                    <label className={`mobile-cat-item full ${community.visible ? "checked" : ""}`}>
                      <input
                        type="checkbox"
                        checked={community.visible}
                        onChange={(e) => community.toggle(e.target.checked)}
                      />
                      <span className="cat-name">Community street reports</span>
                      <small>{community.reports.length}</small>
                    </label>
                  </div>
                </>
              )}

              {mobileLayersTab === "activity" && (
                <>
                  <div className="mobile-layer-section">
                    <small className="kicker">Street Activity Overlay</small>
                    <div className="mobile-seg-row" role="group" aria-label="Street activity mode">
                      {[
                        ["off", "Off"],
                        ["live", "Live Pulse"],
                        ["typical", "Typical"],
                      ].map(([val, lbl]) => (
                        <button
                          key={val}
                          type="button"
                          aria-pressed={activityMode === val}
                          onClick={() => setActivityMode(val)}
                        >
                          {lbl}
                        </button>
                      ))}
                    </div>
                    <p className="mobile-layer-note">
                      {activityMode === "typical"
                        ? "Google Maps + OSM activity evaluated at your passing time in IST."
                        : activityMode === "live"
                          ? "Community street pulse aggregates from the last 30 minutes."
                          : "Turn on Typical or Live Pulse to color route corridors by street vibrancy."}
                    </p>

                    <div className="street-scale-block">
                      <div className="street-scale-label">
                        <span>Typical Business Intensity</span>
                        <small>Quiet → High</small>
                      </div>
                      <div className="street-ramp-grid typical">
                        <div className="street-ramp-step">
                          <span className="street-ramp-bar quiet" />
                          <strong>Quiet</strong>
                          <small>Closed</small>
                        </div>
                        <div className="street-ramp-step">
                          <span className="street-ramp-bar low" />
                          <strong>Low</strong>
                          <small>Sparse</small>
                        </div>
                        <div className="street-ramp-step">
                          <span className="street-ramp-bar moderate" />
                          <strong>Moderate</strong>
                          <small>Steady</small>
                        </div>
                        <div className="street-ramp-step">
                          <span className="street-ramp-bar high" />
                          <strong>High</strong>
                          <small>Busy</small>
                        </div>
                      </div>
                    </div>

                    <div className="street-scale-block">
                      <div className="street-scale-label">
                        <span>Live Community Pulse</span>
                        <small>30m window</small>
                      </div>
                      <div className="street-ramp-grid live">
                        <div className="street-ramp-step">
                          <span className="street-ramp-bar few" />
                          <strong>Few</strong>
                          <small>Quiet stretch</small>
                        </div>
                        <div className="street-ramp-step">
                          <span className="street-ramp-bar some" />
                          <strong>Some</strong>
                          <small>Steady footfall</small>
                        </div>
                        <div className="street-ramp-step">
                          <span className="street-ramp-bar busy" />
                          <strong>Busy</strong>
                          <small>High crowd</small>
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="mobile-layer-section">
                    <small className="kicker">Live Intelligence Signals</small>
                    <div className="map-overlay-list">
                      <button
                        type="button"
                        className={`map-overlay-row ${showIntelPanel ? "active" : ""}`}
                        aria-pressed={showIntelPanel}
                        onClick={() => {
                          setMobileSheet(null);
                          setShowIntelPanel((v) => !v);
                        }}
                      >
                        <ShieldAlert size={15} aria-hidden="true" />
                        <div>
                          <strong>Hazard &amp; Flood Intel</strong>
                          <span>Hazards, flood screening &amp; anomalies</span>
                        </div>
                        <small>{showIntelPanel ? "Open" : "Off"}</small>
                      </button>

                      <button
                        type="button"
                        className={`map-overlay-row ${showAcousticPanel || intelLayers.acoustic ? "active" : ""}`}
                        aria-pressed={Boolean(showAcousticPanel || intelLayers.acoustic)}
                        onClick={() => {
                          setMobileSheet(null);
                          setShowAcousticPanel((v) => !v);
                        }}
                      >
                        <Volume2 size={15} aria-hidden="true" />
                        <div>
                          <strong>Acoustic Soundscape</strong>
                          <span>Traffic noise &amp; calm corridor profile</span>
                        </div>
                        <small>{intelLayers.acoustic ? "On" : showAcousticPanel ? "Open" : "Off"}</small>
                      </button>

                      <button
                        type="button"
                        className={`map-overlay-row ${atlasApi?.isWeatherOpen?.() ? "active" : ""}`}
                        aria-pressed={Boolean(atlasApi?.isWeatherOpen?.())}
                        onClick={() => {
                          setMobileSheet(null);
                          atlasApi?.toggleWeather?.();
                        }}
                      >
                        <CloudSun size={15} aria-hidden="true" />
                        <div>
                          <strong>Route Weather Forecast</strong>
                          <span>Rain risk, wind &amp; passing temperature</span>
                        </div>
                        <small>
                          {r?.environmentalHazards?.worstWeather?.temperatureC != null
                            ? `${r.environmentalHazards.worstWeather.temperatureC}°C`
                            : "View"}
                        </small>
                      </button>
                    </div>
                  </div>
                </>
              )}

              {mobileLayersTab === "actions" && (
                <div className="mobile-layer-section">
                  <small className="kicker">Map &amp; Route Actions</small>
                  <div className="map-actions-column">
                    <button
                      type="button"
                      className="map-action-row"
                      disabled={!atlasApi?.ready || !r}
                      onClick={() => {
                        atlasApi?.fitRoute?.();
                        setMobileSheet(null);
                      }}
                    >
                      <Maximize2 size={15} aria-hidden="true" />
                      <div>
                        <strong>Fit Route to Screen</strong>
                        <span>{!r ? "Plan a route first" : "Frame full corridor bounds"}</span>
                      </div>
                    </button>

                    <button
                      type="button"
                      className="map-action-row"
                      onClick={() => {
                        setMobileSheet(null);
                        if (position?.coords) atlasApi?.flyTo(position.coords, 15.5);
                        else locate(true);
                      }}
                    >
                      <LocateFixed size={15} aria-hidden="true" />
                      <div>
                        <strong>Center on My GPS</strong>
                        <span>Recenter camera on current device location</span>
                      </div>
                    </button>

                    <button
                      type="button"
                      className="map-action-row"
                      disabled={!atlasApi?.ready}
                      onClick={() => {
                        const ctr = atlasApi?.getCenter?.();
                        if (ctr) {
                          invalidate();
                          setFrom({ label: "Map-selected origin", coords: ctr });
                          setMobileSheet("planner");
                        }
                      }}
                    >
                      <MapPin size={15} aria-hidden="true" />
                      <div>
                        <strong>Use Map Centre as Start</strong>
                        <span>Anchor trip origin to viewport center</span>
                      </div>
                    </button>

                    <label className={`map-action-row toggle ${alternatives ? "active" : ""}`}>
                      <GitCompareArrows size={15} aria-hidden="true" />
                      <div>
                        <strong>Show Alternative Routes</strong>
                        <span>Compare secondary paths on the map</span>
                      </div>
                      <input
                        type="checkbox"
                        checked={alternatives}
                        onChange={(e) => toggle(e.target.checked)}
                      />
                    </label>

                    <button
                      type="button"
                      className="map-action-row"
                      onClick={() => {
                        setMobileSheet(null);
                        setStarterOpen(true);
                      }}
                    >
                      <HelpCircle size={15} aria-hidden="true" />
                      <div>
                        <strong>App Guide &amp; Safety Walkthrough</strong>
                        <span>Learn how Wayora scores &amp; protects trips</span>
                      </div>
                    </button>
                  </div>
                </div>
              )}

              {mobileLayersTab === "legend" && (
                <div className="mobile-layer-section map-legend-panel">
                  <div className="map-menu-section">
                    <span className="map-menu-heading">Routes &amp; Transit</span>
                    <div className="map-legend-grid">
                      <div className="map-legend-item">
                        <span className="legend-line" style={{ background: "#16a34a" }} />
                        <span>Selected / Bus route</span>
                      </div>
                      <div className="map-legend-item">
                        <span className="legend-line" style={{ background: "#e11d48" }} />
                        <span>Alternative route</span>
                      </div>
                      <div className="map-legend-item">
                        <span className="legend-line dotted" />
                        <span>Walk transfer leg</span>
                      </div>
                      <div className="map-legend-item">
                        <span className="legend-line" style={{ background: "#a855f7" }} />
                        <span>Namma Metro corridor</span>
                      </div>
                    </div>
                  </div>

                  <div className="map-menu-section compact-last">
                    <span className="map-menu-heading">Safety &amp; Hazard Signals</span>
                    <div className="map-legend-grid">
                      <div className="map-legend-item">
                        <span className="legend-dot" style={{ background: "#f59e0b" }} />
                        <span>Community report</span>
                      </div>
                      <div className="map-legend-item">
                        <span className="legend-dot" style={{ background: "#0284c7" }} />
                        <span>Flood zone screen</span>
                      </div>
                      <div className="map-legend-item">
                        <span className="legend-dot" style={{ background: "#fb923c" }} />
                        <span>Road anomaly</span>
                      </div>
                      <div className="map-legend-item">
                        <span className="legend-dot" style={{ background: "#38bdf8" }} />
                        <span>CCTV corridor node</span>
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </MobileBottomSheet>

          <MobileBottomSheet
            open={mobileSheet === "place" && Boolean(activePlaceObj)}
            snap={mobileSnap}
            onSnapChange={setMobileSnap}
            onBack={
              mobilePrevSheet && mobilePrevSheet !== "place"
                ? () => {
                    pick("");
                    setSelectedMapPoi(null);
                    setMobileSheet(mobilePrevSheet);
                    setMobileSnap(mobilePrevSheet === "routes" ? "half" : "peek");
                  }
                : undefined
            }
            onClose={() => {
              pick("");
              setSelectedMapPoi(null);
              setMobileSheet(routes.length ? "routes" : null);
              setMobileSnap("peek");
            }}
            title={activePlaceObj?.p?.name || activePlaceObj?.p?.address_line1 || "Place details"}
            subtitle={activePlaceObj?.status || "Nearby place"}
            ariaLabel="Business and place details"
          >
            {activePlaceObj && (
              <PlaceInfo
                findBusiness={
                  r ? () => openDiscovery({ routeId: r.id, poi: activePlaceObj }) : undefined
                }
                p={activePlaceObj}
                destCoords={to.coords}
                close={() => {
                  pick("");
                  setSelectedMapPoi(null);
                  setMobileSheet(routes.length ? "routes" : null);
                }}
              />
            )}
          </MobileBottomSheet>

          <MobileBottomSheet
            open={mobileSheet === "report" && Boolean(community.selected)}
            snap={mobileSnap}
            onSnapChange={setMobileSnap}
            onClose={() => {
              community.select(null);
              setMobileSheet(routes.length ? "routes" : null);
            }}
            title="Verified Community Observation"
            ariaLabel="Community observation"
          >
            {community.selected && (
              <ReportInfo
                r={community.selected}
                close={() => community.select(null)}
              />
            )}
          </MobileBottomSheet>
        </>
      )}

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
      {showIntelPanel && (
        <IntelligenceLayersBar
          layers={intelLayers}
          onToggleLayer={(key) => setIntelLayers((prev) => ({ ...prev, [key]: !prev[key] }))}
          hazardFilters={hazardFilters}
          onChangeHazardFilters={setHazardFilters}
          acousticWindow={acousticWindow}
          onChangeAcousticWindow={setAcousticWindow}
          counts={{
            hazards: filteredHazards.length,
            floodZones: activeFloodZones.length,
            roadAnomalies: roadAnomalies.length,
            acoustic: acousticObservations.length,
          }}
          loadingState={hazardsLoading}
          errorText={hazardsError}
          onOpenReportHazard={() => {
            setHazardDraftCoords(position?.coords || atlasApi?.getCenter?.() || from.coords || DEFAULT_BLR_CENTER);
            setShowIntelPanel(false);
            setHazardReportOpen(true);
          }}
          onClose={() => setShowIntelPanel(false)}
        />
      )}
      {selectedIntelMarker && (
        <IntelligenceMarkerDetail
          item={selectedIntelMarker}
          user={user}
          onCorroborated={() => setHazardsRevision((n) => n + 1)}
          onClose={() => setSelectedIntelMarker(null)}
        />
      )}
      <HazardReportModal
        open={hazardReportOpen}
        onClose={() => setHazardReportOpen(false)}
        coords={hazardDraftCoords}
        onStartPickOnMap={() => {
          setHazardReportOpen(false);
          setPickingHazardPin(true);
        }}
        user={user}
        onLogin={login}
        onSubmitted={() => setHazardsRevision((n) => n + 1)}
      />
      {pickingHazardPin && (
        <div className="intel-pick-banner" role="status">
          Tap anywhere on the map to pin the hazard location
          <button type="button" onClick={() => { setPickingHazardPin(false); setHazardReportOpen(true); }}>
            Cancel
          </button>
        </div>
      )}
      <VehicleVerifyModal
        open={vehicleVerifyOpen}
        onClose={() => setVehicleVerifyOpen(false)}
        journeyId={safetySessionId || `trip-${Date.now()}`}
        userId={user?.id || ""}
        displayName={user?.user_metadata?.full_name || user?.email?.split("@")[0] || "Wayora Commuter"}
        coords={activeNavSample?.coords || position?.coords || from.coords || null}
        onConfirmed={(saved) => {
          setVerifiedVehicle(saved);
          setVaultQueueCount(getOfflineQueueCount());
        }}
        onOpenCoRide={(plateText) => {
          if (plateText) {
            setVerifiedVehicle((prev) => ({ ...(prev || {}), confirmed_registration: plateText }));
          }
          setCoRideOpen(true);
        }}
      />
      <AcousticIntelligencePanel
        open={showAcousticPanel}
        onClose={() => setShowAcousticPanel(false)}
        layerEnabled={intelLayers.acoustic}
        onToggleLayer={() => setIntelLayers((prev) => ({ ...prev, acoustic: !prev.acoustic }))}
        timeWindow={acousticWindow}
        onChangeTimeWindow={setAcousticWindow}
        observations={acousticObservations}
        sensingState={acousticSensing}
        onStartSensing={() => {
          window.WayoraNative?.startAcousticSensing?.(Boolean(acousticSensing.batteryConscious));
          if (!window.WayoraNative?.startAcousticSensing) {
            setAcousticSensing((prev) => ({ ...prev, statusLabel: "Requires Android App Classifier" }));
          }
        }}
        onPauseSensing={() => {
          if (acousticSensing.paused) window.WayoraNative?.resumeAcousticSensing?.();
          else window.WayoraNative?.pauseAcousticSensing?.();
        }}
        onStopSensing={() => window.WayoraNative?.stopAcousticSensing?.()}
        onToggleBatteryMode={() =>
          setAcousticSensing((prev) => ({ ...prev, batteryConscious: !prev.batteryConscious }))
        }
      />
      <CoRideModal
        open={coRideOpen}
        onClose={() => setCoRideOpen(false)}
        user={user}
        onLogin={login}
        displayName={user?.user_metadata?.full_name || user?.email?.split("@")[0] || "Commuter"}
        destinationLabel={to.label || ""}
        vehiclePlate={verifiedVehicle?.confirmed_registration || ""}
      />
      <ProactiveWelfareCheck
        sessionId={safetySessionId || "wayora-trip"}
        welfareAlert={welfareAlert}
        onConfirmSafe={handleWelfareConfirmSafe}
        onEscalateNow={handleWelfareEscalateNow}
        captureOpen={sosCaptureOpen}
        onCloseCapture={() => setSosCaptureOpen(false)}
        sosEmailStatus={sosEmailStatus}
        onSendSosEmailNow={(forceSend = true) =>
          void dispatchGuardianSosEmail({
            alertType: "manual_sos",
            reason: "Traveler sent live SOS camera & location link",
            includeStreamLink: true,
            force: Boolean(forceSend),
          })
        }
        streamPrefs={featurePrefs}
        onChangeStreamPrefs={(updated) => {
          const saved = saveFeatureSettings(updated, user?.id || "");
          setFeaturePrefs(saved);
        }}
        onSavedCaptureMeta={(meta) => {
          const coords = navGps?.coords || position?.coords || from?.coords || null;
          void recordIncidentEvent({
            userId: user?.id || "",
            journeyId: safetySessionId || "wayora-trip",
            eventType: "visible_sos_media_sealed",
            latitude: coords ? coords[1] : null,
            longitude: coords ? coords[0] : null,
            accuracyM: 20,
            summaryPublic: `Visible SOS check-in clip sealed locally (${meta.durationSec}s)`,
            sensitivePayload: meta,
          }).then(() => setVaultQueueCount(getOfflineQueueCount()));
        }}
      />
      <AppStarterModal
        open={starterOpen}
        onClose={() => {
          try {
            localStorage.setItem(APP_STARTER_STORAGE_KEY, "1");
          } catch {
            /* ignore storage limits */
          }
          try {
            window.WayoraNative?.markOnboardingDone?.();
          } catch {
            /* ignore */
          }
          setStarterOpen(false);
        }}
        onSkipOrBrowse={() => {
          try {
            localStorage.setItem(APP_STARTER_STORAGE_KEY, "1");
          } catch {
            /* ignore storage limits */
          }
          try {
            window.WayoraNative?.markOnboardingDone?.();
          } catch {
            /* ignore */
          }
          setStarterOpen(false);
        }}
        onEnableLocation={() => {
          try {
            localStorage.setItem(APP_STARTER_STORAGE_KEY, "1");
          } catch {
            /* ignore storage limits */
          }
          try {
            window.WayoraNative?.markOnboardingDone?.();
          } catch {
            /* ignore */
          }
          setStarterOpen(false);
          locate(true);
        }}
      />
    </main>
  );
}
