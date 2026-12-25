import { StreetActivity, usePulse, pulseLabels } from "./StreetActivityControl";

import { placeGroups } from "./discovery";
import { viewportPlaces } from "./api";
import {
  discoverGooglePlacesForSparseQuadrants,
  formatDayHours,
  lookupSingleGooglePlace,
  mountPopupGoogleHours,
} from "./googlePlaces";
import { measure } from "./requests";
import { lookupBusSchedule } from "./busSchedule";
import { lookupMetroSchedule } from "./metroSearch";
import { fetchGoogleTransitDepartures } from "./googleTraffic";
import { fetchOpenMeteoSegmentWeather } from "./environmentalHazards";
import { mergeCatalogPlaces } from "./supabaseCatalog";
import { WavyDropMascot } from "../components/WavyDropMascot";
import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Camera,
  CloudRain,
  CloudSun,
  Crosshair,
  Layers,
  LocateFixed,
  MapPin,
  Maximize2,
  Minimize2,
  Navigation,
  Route,
  ShieldAlert,
  Volume2,
  Wind,
  X,
} from "lucide-react";
import * as maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { mapStyle } from "./style";
import { loadFeatureSettings, resolveMapGraphicsPrefs, saveFeatureSettings } from "./featureSettings";
import {
  fitNativeMapBounds,
  isNativeMapSupported,
  pushNativeMapCamera,
  pushNativeMapData,
  pushNativeMapStyle,
  setNativeMapEnabled,
  setNativeMapTiltEnabled,
  startNativeMapUiRectSync,
} from "./nativeMapBridge";

const LAST_MAP_VIEW_KEY = "wayora_last_map_view_v1";
const PLACE_ICON_BY_GROUP = Object.fromEntries(placeGroups.map((g) => [g[0], g[3]]));
const PLACE_COLOR_BY_GROUP = Object.fromEntries(placeGroups.map((g) => [g[0], g[2]]));
function readLastMapView() {
  if (typeof localStorage === "undefined") return { center: [77.595, 12.974], zoom: 13 };
  try {
    const raw = JSON.parse(localStorage.getItem(LAST_MAP_VIEW_KEY) || "null");
    if (
      raw &&
      Array.isArray(raw.center) &&
      raw.center.length === 2 &&
      Number.isFinite(raw.center[0]) &&
      Number.isFinite(raw.center[1]) &&
      raw.center[0] >= 67.5 && raw.center[0] <= 98.0 &&
      raw.center[1] >= 6.0 && raw.center[1] <= 37.5
    ) {
      return {
        center: raw.center,
        zoom: Number.isFinite(raw.zoom) ? Math.max(10, Math.min(18, raw.zoom)) : 14,
      };
    }
  } catch {
    /* ignore */
  }
  return { center: [77.595, 12.974], zoom: 13 };
}
import { useWayoraTheme } from "../theme";

import workerURL from "maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url";
maplibregl.setWorkerUrl(workerURL);
// On phones/Android WebView, capping MapLibre to 1 worker prevents multiple background
// threads from fighting the UI thread & GPU compositor on weak little-cores.
if (
  typeof window !== "undefined" &&
  typeof maplibregl.setWorkerCount === "function" &&
  (Boolean(window.WayoraNative) || window.innerWidth < 768)
) {
  try {
    maplibregl.setWorkerCount(1);
  } catch {
    /* ignore */
  }
}
const fc = (features) => ({ type: "FeatureCollection", features });
function fit(map, r, isMobile = false, bottomPadding = 180) {
  if (!map || !r) return;
  const b = new maplibregl.LngLatBounds();
  for (const p of r.line.coordinates) b.extend(p);
  map.fitBounds(b, {
    padding: isMobile
      ? { top: 148, right: 30, bottom: Math.max(70, bottomPadding), left: 30 }
      : { top: 112, right: 68, bottom: 72, left: 410 },
    maxZoom: 16,
    duration: 350,
  });
}
export default function Atlas({
  routes,
  selected,
  choose,
  filters,
  onPlace,
  origin,
  destination = null,
  alternatives,
  sections,
  user,
  login,
  filter,
  position,
  recenterSeq = 0,
  onRecenter,
  changeOrigin,
  segment,
  closeSegment,
  community,
  corridorWidth = 300,
  routeCameras = [],
  showCameras = false,
  onOpenCctv,
  customVias = [],
  pickingVia = false,
  onTogglePickVia,
  onPickVia,
  onClearVias,
  mapPickMode = null,
  onPickEndpoint,
  onChangeMapPickMode,
  navActive = false,
  navFullscreen = false,
  onToggleNavFullscreen,
  navProgress = null,
  followCamera = true,
  onBreakFollow,
  navChildren = null,
  showTraffic = false,
  onToggleTraffic,
  trafficData = null,
  trafficLoading = false,
  trafficError = "",
  isMobile = false,
  mobileBottomPadding = 180,
  activityMode: controlledActivityMode,
  onChangeActivityMode,
  poiScope: controlledPoiScope,
  onChangePoiScope,
  onAtlasApi,
  intelligenceOverlay = null,
  showIntelPanel = false,
  onToggleIntelPanel,
  showAcousticPanel = false,
  onToggleAcousticPanel,
  onSos,
}) {
  const el = useRef(null),
    mapRef = useRef(null),
    latest = useRef(null),
    lastRecenterSeqRef = useRef(-1),
    hasAutoCenteredNativeRef = useRef(false),
    lastFittedNativeRouteRef = useRef(""),
    lastNavCamRef = useRef({ lng: 0, lat: 0, bearing: 0, ts: 0 }),
    prevFollowCamRef = useRef(followCamera),
    destRef = useRef(destination);
  destRef.current = destination;
  const [internalActivityMode, setInternalActivityMode] = useState("typical"),
    [activitySection, selectActivity] = useState(null);
  const [internalPoiScope, setInternalPoiScope] = useState(() =>
    typeof window !== "undefined" &&
    (Boolean(window.WayoraNative) || window.innerWidth < 768)
      ? "none"
      : "route",
  );
  const activityMode = controlledActivityMode ?? internalActivityMode;
  const setActivityMode = onChangeActivityMode ?? setInternalActivityMode;
  const poiScope = controlledPoiScope ?? internalPoiScope;
  const setPoiScope = onChangePoiScope ?? setInternalPoiScope;
  const [mapPlaces, setMapPlaces] = useState([]);
  const [nativeBearing, setNativeBearing] = useState(0);
  const [layersOpen, setLayersOpen] = useState(false);
  const [layersTab, setLayersTab] = useState("layers");
  const layersRef = useRef(null);
  const [weatherCardOpen, setWeatherCardOpen] = useState(false);
  const [mapWeather, setMapWeather] = useState(null);
  const [weatherLoading, setWeatherLoading] = useState(false);
  const [weatherError, setWeatherError] = useState("");
  const pulse = usePulse(activityMode === "live", sections);

  useEffect(() => {
    if (!layersOpen) return;
    const onDocDown = (e) => {
      if (layersRef.current && !layersRef.current.contains(e.target)) {
        setLayersOpen(false);
      }
    };
    const onKey = (e) => {
      if (e.key === "Escape") setLayersOpen(false);
    };
    document.addEventListener("pointerdown", onDocDown);
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDocDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [layersOpen]);
  latest.current = {
    onPlace,
    choose,
    community,
    activityMode,
    sections,
    pulse,
    mapPlaces,
    pickingVia,
    onPickVia,
    mapPickMode,
    onPickEndpoint,
    navActive,
    onBreakFollow,
    isMobile,
    mobileBottomPadding,
    intelligenceOverlay,
    routeCameras,
    onOpenCctv,
    routes,
    selected,
  };
  const popup = useRef(null),
    livePopup = useRef(null),
    lastHydratedRouteRef = useRef(null);
  const [theme] = useWayoraTheme();
  const isLightTheme = theme === "light";
  const [mapGfx, setMapGfx] = useState(() => resolveMapGraphicsPrefs(loadFeatureSettings()));
  const [ready, setReady] = useState(false),
    [error, fail] = useState(""),
    [attempt, retry] = useState(0),
    [veilVisible, setVeilVisible] = useState(() => Boolean(isMobile)),
    [veilFading, setVeilFading] = useState(false),
    [viewBox, setViewBox] = useState(null);

  useEffect(() => {
    if (!isMobile || !veilVisible) return undefined;
    const safetyTimer = window.setTimeout(() => {
      setVeilFading(true);
      window.setTimeout(() => setVeilVisible(false), 320);
    }, 4200);
    return () => window.clearTimeout(safetyTimer);
  }, [isMobile, veilVisible]);

  useEffect(() => {
    if (!isMobile || !veilVisible || !ready) return undefined;
    const holdTimer = window.setTimeout(() => {
      setVeilFading(true);
      window.setTimeout(() => setVeilVisible(false), 320);
    }, 450);
    return () => window.clearTimeout(holdTimer);
  }, [isMobile, veilVisible, ready]);
  useEffect(() => {
    const syncGraphics = () => {
      const gfx = resolveMapGraphicsPrefs(loadFeatureSettings());
      setMapGfx(gfx);
      document.documentElement.classList.toggle("wayora-glass-on", gfx.enableMobileGlassBlur);
      const map = mapRef.current;
      if (!map) return;
      try {
        map.setMaxPitch(gfx.enableMapTilt ? 60 : 0);
        if (gfx.enableMapTilt) {
          map.touchPitch?.enable?.();
          map.dragRotate?.enable?.();
        } else {
          map.touchPitch?.disable?.();
          map.dragRotate?.disable?.();
        }
        if (!gfx.enableMapTilt && map.getPitch() > 0) {
          map.easeTo({ pitch: 0, duration: 250 });
        }
        if (map.getLayer("wayora-building-3d")) {
          map.setLayoutProperty(
            "wayora-building-3d",
            "visibility",
            gfx.enable3dBuildings ? "visible" : "none",
          );
        } else if (gfx.enable3dBuildings) {
          const bldgLayer = map.getStyle()?.layers?.find((l) => l.id === "building" || (l.type === "fill" && /building/i.test(l.id)));
          const firstLabel = map.getStyle()?.layers?.find((l) => l.type === "symbol" && l.layout?.["text-field"] && /highway_name|place_|poi/i.test(l.id));
          if (bldgLayer?.source && bldgLayer?.["source-layer"]) {
            map.addLayer(
              {
                id: "wayora-building-3d",
                type: "fill-extrusion",
                source: bldgLayer.source,
                "source-layer": bldgLayer["source-layer"],
                minzoom: 14.5,
                paint: {
                  "fill-extrusion-color": theme === "light" ? "#d7e2dd" : "#25292e",
                  "fill-extrusion-height": ["interpolate", ["linear"], ["zoom"], 14.5, 0, 15.2, ["coalesce", ["get", "render_height"], 7]],
                  "fill-extrusion-base": ["coalesce", ["get", "render_min_height"], 0],
                  "fill-extrusion-opacity": theme === "light" ? 0.62 : 0.68,
                },
              },
              firstLabel?.id,
            );
          }
        }
      } catch {
        /* ignore while style loads */
      }
    };
    syncGraphics();
    window.addEventListener("wayora-feature-settings-changed", syncGraphics);
    return () => window.removeEventListener("wayora-feature-settings-changed", syncGraphics);
  }, [ready, theme]);

  useEffect(() => {
    if (!isNativeMapSupported()) return undefined;
    const abort = new AbortController();
    const initialView = readLastMapView();
    const gfx = resolveMapGraphicsPrefs(loadFeatureSettings());

    setNativeMapEnabled(true);
    setNativeMapTiltEnabled(Boolean(gfx.enableMapTilt));
    pushNativeMapCamera({
      lng: initialView.center[0],
      lat: initialView.center[1],
      zoom: initialView.zoom,
      animate: false,
    });

    const stopRectSync = startNativeMapUiRectSync();

    mapStyle(abort.signal, theme, { enable3dBuildings: gfx.enable3dBuildings })
      .then((style) => {
        if (!abort.signal.aborted) {
          pushNativeMapStyle(style);
        }
      })
      .catch(() => {});

    window.WAYORA_NATIVE_MAP_READY = () => {
      setReady(true);
      fail("");
      setViewBox((prev) => {
        if (prev) return prev;
        const saved = readLastMapView();
        const center =
          (Array.isArray(latest.current?.origin) && latest.current.origin.length === 2
            ? latest.current.origin
            : null) ||
          saved?.center ||
          DEFAULT_BLR_CENTER;
        const zoom = saved?.zoom ?? 14.5;
        return {
          zoom,
          west: center[0] - 0.025,
          east: center[0] + 0.025,
          south: center[1] - 0.025,
          north: center[1] + 0.025,
        };
      });
    };
    window.WAYORA_NATIVE_MAP_GESTURE = () => {
      try {
        window.dispatchEvent(new Event("wayora:map-interact"));
        const ae = document.activeElement;
        if (ae && ae.closest?.(".place-input")) ae.blur?.();
      } catch {
        /* ignore */
      }
      if (latest.current.navActive) {
        latest.current.onBreakFollow?.();
      }
    };
    window.WAYORA_NATIVE_MAP_CAMERA_IDLE = (rawJson) => {
      try {
        const p = typeof rawJson === "string" ? JSON.parse(rawJson) : rawJson;
        if (!p || !Number.isFinite(p.lng) || !Number.isFinite(p.lat)) return;
        localStorage.setItem(
          LAST_MAP_VIEW_KEY,
          JSON.stringify({
            center: [Number(p.lng.toFixed(5)), Number(p.lat.toFixed(5))],
            zoom: Number((p.zoom ?? 14).toFixed(2)),
          }),
        );
        setViewBox({
          zoom: p.zoom ?? 14,
          west: p.lng - 0.025,
          east: p.lng + 0.025,
          south: p.lat - 0.025,
          north: p.lat + 0.025,
        });
        if (Number.isFinite(p.bearing)) {
          setNativeBearing(p.bearing);
        }
      } catch {
        /* ignore */
      }
    };
    window.WAYORA_NATIVE_MAP_CLICK = (rawJson) => {
      try {
        window.dispatchEvent(new Event("wayora:map-interact"));
        const ae = document.activeElement;
        if (ae && ae.closest?.(".place-input")) ae.blur?.();
      } catch {
        /* ignore */
      }
      try {
        const p = typeof rawJson === "string" ? JSON.parse(rawJson) : rawJson;
        if (!p || !Number.isFinite(p.lng) || !Number.isFinite(p.lat)) return;
        if (latest.current.pickingVia) {
          latest.current.onPickVia?.([p.lng, p.lat]);
          return;
        }
        if (latest.current.mapPickMode) {
          latest.current.onPickEndpoint?.(latest.current.mapPickMode, [p.lng, p.lat]);
          return;
        }
        if (latest.current.community?.picking) {
          latest.current.community.mark([p.lng, p.lat]);
          latest.current.community.pick(false);
          return;
        }
        if (p.cameraId) {
          const cam = (latest.current.routeCameras || []).find((c) => String(c.id) === String(p.cameraId));
          if (cam) latest.current.onOpenCctv?.(cam);
          return;
        }
        if (p.communityId) {
          const rep = (latest.current.community?.reports || []).find((x) => String(x.id) === String(p.communityId));
          if (rep) {
            latest.current.community?.openReport?.(rep);
            latest.current.community?.select?.(rep);
          }
          return;
        }
        if (p.pinId) {
          const curRoute = (latest.current.routes || []).find((x) => x.id === latest.current.selected);
          const place =
            (curRoute?.places || []).find((x) => String(x.id) === String(p.pinId)) ||
            (latest.current.mapPlaces || []).find((x) => String(x.id) === String(p.pinId));
          if (place) {
            latest.current.onPlace?.(place.id, place);
          } else {
            latest.current.onPlace?.(String(p.pinId), null);
          }
        }
      } catch {
        /* ignore */
      }
    };

    const syncNativePrefs = () => {
      const next = resolveMapGraphicsPrefs(loadFeatureSettings());
      setNativeMapTiltEnabled(Boolean(next.enableMapTilt));
      mapStyle(abort.signal, theme, { enable3dBuildings: next.enable3dBuildings })
        .then((style) => {
          if (!abort.signal.aborted) pushNativeMapStyle(style);
        })
        .catch(() => {});
    };
    window.addEventListener("wayora-feature-settings-changed", syncNativePrefs);

    return () => {
      abort.abort();
      stopRectSync();
      window.removeEventListener("wayora-feature-settings-changed", syncNativePrefs);
      delete window.WAYORA_NATIVE_MAP_READY;
      delete window.WAYORA_NATIVE_MAP_CAMERA_IDLE;
      delete window.WAYORA_NATIVE_MAP_CLICK;
      setNativeMapEnabled(false);
    };
  }, [theme]);

  useEffect(() => {
    if (!isNativeMapSupported()) return;
    if (navActive && navProgress?.snappedCoords?.length === 2) {
      // Hide static dot during turn-by-turn nav; show directional arrow puck instead
      pushNativeMapData("wayora-user-loc", { type: "FeatureCollection", features: [] });
      const bearing = Number.isFinite(navProgress?.bearing) ? navProgress.bearing : 0;
      pushNativeMapData("wayora-nav-arrow", {
        type: "FeatureCollection",
        features: [{
          type: "Feature",
          geometry: { type: "Point", coordinates: navProgress.snappedCoords },
          properties: { bearing },
        }],
      });
      if (followCamera) {
        const isPip = typeof document !== "undefined" && document.documentElement.classList.contains("wayora-pip-mode");
        const justReenabled = !prevFollowCamRef.current;
        const now = Date.now();
        const prev = lastNavCamRef.current;
        const dLng = Math.abs(navProgress.snappedCoords[0] - prev.lng);
        const dLat = Math.abs(navProgress.snappedCoords[1] - prev.lat);
        const dBrg = Math.abs(bearing - prev.bearing);
        // Bypass throttle immediately when Recenter re-enables follow mode
        if (justReenabled || dLng > 0.00004 || dLat > 0.00004 || dBrg > 6 || now - prev.ts >= 1200) {
          lastNavCamRef.current = { lng: navProgress.snappedCoords[0], lat: navProgress.snappedCoords[1], bearing, ts: now };
          pushNativeMapCamera({
            lng: navProgress.snappedCoords[0],
            lat: navProgress.snappedCoords[1],
            zoom: isPip ? 17.6 : 19.0,
            bearing,
            pitch: !isPip && mapGfx.enableMapTilt ? 32 : 0,
            animate: !isPip,
          });
        }
      }
      prevFollowCamRef.current = followCamera;
      return;
    }
    pushNativeMapData("wayora-nav-arrow", { type: "FeatureCollection", features: [] });
    const userFeatures = position?.coords?.length === 2
      ? [{ type: "Feature", geometry: { type: "Point", coordinates: position.coords }, properties: {} }]
      : [];
    pushNativeMapData("wayora-user-loc", { type: "FeatureCollection", features: userFeatures });
    if (!hasAutoCenteredNativeRef.current && position?.coords?.length === 2) {
      hasAutoCenteredNativeRef.current = true;
      pushNativeMapCamera({
        lng: position.coords[0],
        lat: position.coords[1],
        zoom: 15.2,
        animate: true,
      });
    }
  }, [position?.coords, navActive, navProgress?.snappedCoords, navProgress?.bearing, followCamera, mapGfx.enableMapTilt]);

  useEffect(() => {
    if (isNativeMapSupported()) return undefined;
    const abort = new AbortController();
    let map, resize;
    const started = performance.now();
    setReady(false);
    fail("");
    (async () => {
      try {
        const gfx = resolveMapGraphicsPrefs(loadFeatureSettings());
        const initialView = readLastMapView();
        const style = await mapStyle(abort.signal, theme, { enable3dBuildings: gfx.enable3dBuildings });
        if (abort.signal.aborted) return;
        const isNativeWebView = Boolean(typeof window !== "undefined" && window.WayoraNative);
        map = new maplibregl.Map({
          container: el.current,
          style,
          center: initialView.center,
          zoom: initialView.zoom,
          pixelRatio: isMobile
            ? isNativeWebView
              ? 1
              : Math.min(window.devicePixelRatio || 1, 1.25)
            : Math.min(window.devicePixelRatio || 1, 2),
          antialias: !isMobile,
          fadeDuration: isMobile ? 0 : 120,
          maxTileCacheSize: isMobile ? 36 : 96,
          maxPitch: gfx.enableMapTilt ? 60 : 0,
          touchPitch: gfx.enableMapTilt,
          dragRotate: gfx.enableMapTilt,
          pitchWithRotate: gfx.enableMapTilt,
          dragPan: isMobile
            ? { linearity: 0.2, maxSpeed: 2400, deceleration: 1850 }
            : true,
          renderWorldCopies: false,
          refreshExpiredTiles: false,
          collectResourceTiming: false,
          preserveDrawingBuffer: false,
          maxBounds: [
            [67.5, 6.0],
            [98.0, 37.5],
          ],
          attributionControl: false,
        });
        mapRef.current = map;
        const breakFollow = (ev) => {
          if (latest.current.navActive && ev?.originalEvent) {
            latest.current.onBreakFollow?.();
          }
        };
        map.on("dragstart", breakFollow);
        map.on("wheel", breakFollow);
        map.on("touchstart", breakFollow);
        let saveViewTimer = null;
        map.on("moveend", () => {
          if (saveViewTimer) clearTimeout(saveViewTimer);
          saveViewTimer = setTimeout(() => {
            try {
              const c = map.getCenter();
              localStorage.setItem(
                LAST_MAP_VIEW_KEY,
                JSON.stringify({ center: [Number(c.lng.toFixed(5)), Number(c.lat.toFixed(5))], zoom: Number(map.getZoom().toFixed(2)) }),
              );
            } catch {
              /* ignore */
            }
          }, 500);
        });
        map.on("click", (event) => {
          const c = latest.current.community;
          if (c.picking) {
            c.mark([event.lngLat.wrap().lng, event.lngLat.lat]);
            c.pick(false);
            return;
          }
          if (latest.current.pickingVia) {
            latest.current.onPickVia?.([
              event.lngLat.wrap().lng,
              event.lngLat.lat,
            ]);
            return;
          }
          if (latest.current.mapPickMode) {
            latest.current.onPickEndpoint?.(
              latest.current.mapPickMode,
              [event.lngLat.wrap().lng, event.lngLat.lat],
            );
            return;
          }
          if (latest.current.intelligenceOverlay?.pickingHazard) {
            latest.current.intelligenceOverlay.onPickHazard?.([
              event.lngLat.wrap().lng,
              event.lngLat.lat,
            ]);
          }
        });
        map.addControl(new maplibregl.NavigationControl());
        map.addControl(new maplibregl.FullscreenControl());
        const compactAttribution = window.matchMedia("(max-width: 767px)").matches;
        map.addControl(new maplibregl.AttributionControl({ compact: compactAttribution }));
        if (compactAttribution) {
          // MapLibre initially expands its compact credits. Collapse them once
          // the map is ready, leaving the built-in credits button available.
          map.once("idle", () => {
            const control = el.current?.querySelector(
              ".maplibregl-ctrl-attrib.maplibregl-compact-show",
            );
            control?.querySelector(".maplibregl-ctrl-attrib-button")?.click();
          });
        }
        let resizeTimer = null;
        let resizeRaf = 0;
        resize = new ResizeObserver(() => {
          if (resizeTimer) clearTimeout(resizeTimer);
          resizeTimer = setTimeout(() => {
            if (resizeRaf) cancelAnimationFrame(resizeRaf);
            resizeRaf = requestAnimationFrame(() => {
              if (!abort.signal.aborted) map.resize();
            });
          }, 120);
        });
        resize.observe(el.current);
        map.on("error", (e) => {
          if (
            !abort.signal.aborted &&
            !map.isStyleLoaded() &&
            /fetch|load|network/i.test(e.error?.message || "")
          )
            fail(
              "Some map data could not load. Check your connection and retry.",
            );
        });
        map.on("load", () => {
          for (const id of [
            "map-places",
            "other",
            "nav-completed",
            "nav-deviation",
            "chosen",
            "transit-metro",
            "transit-walk",
            "transit-stops",
            "places",
            "footprints",
            "segment",
            "accuracy",
            "route-cameras",
            "gtraffic",
          ])
            map.addSource(id, {
              type: "geojson",
              data: fc([]),
              ...(id === "places" || id === "map-places"
                ? { cluster: true, clusterRadius: 20, clusterMaxZoom: 12 }
                : {}),
            });
          map.addLayer({
            id: "map-points",
            type: "circle",
            source: "map-places",
            paint: {
              "circle-radius": [
                "case",
                ["has", "point_count"],
                isMobile ? 13 : 11,
                isMobile ? 7 : 5,
              ],
              "circle-color": [
                "match",
                ["get", "group"],
                ...placeGroups.flatMap(([key, , color]) => [key, color]),
                "#769591",
              ],
              "circle-opacity": 0.82,
              "circle-stroke-width": 1.5,
              "circle-stroke-color": "#182326",
            },
          });
          map.addLayer({
            id: "map-counts",
            type: "symbol",
            source: "map-places",
            filter: ["has", "point_count"],
            layout: {
              "text-field": ["get", "point_count_abbreviated"],
              "text-size": 11,
            },
            paint: { "text-color": "#101719" },
          });
          map.addLayer({
            id: "map-place-icons",
            type: "symbol",
            source: "map-places",
            minzoom: 12.5,
            filter: ["!", ["has", "point_count"]],
            layout: {
              "text-field": ["get", "icon"],
              "text-size": 10,
              "text-allow-overlap": true,
            },
            paint: { "text-color": "#111a1a" },
          });
          map.addLayer({
            id: "map-place-labels",
            type: "symbol",
            source: "map-places",
            minzoom: 14.2,
            filter: ["all", ["!", ["has", "point_count"]], ["has", "name"]],
            layout: {
              "text-field": ["get", "name"],
              "text-size": 11,
              "text-anchor": "left",
              "text-offset": [0.9, 0],
              "text-max-width": 10,
              "text-optional": true,
            },
            paint: {
              "text-color": "#e2efe9",
              "text-halo-color": "#0b151c",
              "text-halo-width": 1.6,
            },
          });
          for (const [id, source, color, width, opacity] of [
            ["alternate", "other", isLightTheme ? "#e11d48" : "#ed938a", 4.5, isLightTheme ? 0.72 : 0.8],
            ["nav-completed-line", "nav-completed", isLightTheme ? "#94a3b8" : "#64748b", 6, 0.55],
            ["casing", "chosen", isLightTheme ? "#ffffff" : "#20352a", 11, 0.96],
            ["active", "chosen", isLightTheme ? "#16a34a" : "#c5f36a", 5.5, 1],
          ])
            map.addLayer({
              id,
              type: "line",
              source,
              layout: { "line-cap": "round", "line-join": "round" },
              paint: {
                "line-color": color,
                "line-width": width,
                "line-opacity": opacity,
              },
            });
          map.addLayer({
            id: "nav-deviation-line",
            type: "line",
            source: "nav-deviation",
            layout: { "line-cap": "round", "line-join": "round" },
            paint: {
              "line-color": "#f59e0b",
              "line-width": 4,
              "line-dasharray": [1.5, 2],
              "line-opacity": 0.9,
            },
          });
          map.addLayer({
            id: "transit-metro-casing",
            type: "line",
            source: "transit-metro",
            layout: { "line-cap": "round", "line-join": "round" },
            paint: {
              "line-color": "#091114",
              "line-width": 11.5,
              "line-opacity": 0.94,
            },
          });
          map.addLayer({
            id: "transit-metro-line",
            type: "line",
            source: "transit-metro",
            layout: { "line-cap": "round", "line-join": "round" },
            paint: {
              "line-color": ["coalesce", ["get", "color"], "#c084fc"],
              "line-width": 6.5,
              "line-opacity": 1,
            },
          });
          map.addLayer({
            id: "transit-walk-casing",
            type: "line",
            source: "transit-walk",
            layout: { "line-cap": "round", "line-join": "round" },
            paint: {
              "line-color": "#081216",
              "line-width": 7,
              "line-opacity": 0.72,
            },
          });
          map.addLayer({
            id: "transit-walk-line",
            type: "line",
            source: "transit-walk",
            layout: { "line-cap": "round", "line-join": "round" },
            paint: {
              "line-color": "#7dd3fc",
              "line-width": 4.2,
              "line-dasharray": [0.22, 1.75],
              "line-opacity": 0.98,
            },
          });
          map.addLayer({
            id: "transit-stop-dots",
            type: "circle",
            source: "transit-stops",
            paint: {
              "circle-radius": 6.5,
              "circle-color": ["coalesce", ["get", "color"], "#c5f36a"],
              "circle-stroke-width": 2.2,
              "circle-stroke-color": "#0a1417",
            },
          });
          map.addLayer({
            id: "transit-stop-labels",
            type: "symbol",
            source: "transit-stops",
            minzoom: 11,
            layout: {
              "text-field": ["get", "label"],
              "text-size": 11,
              "text-offset": [0, 1.35],
              "text-anchor": "top",
              "text-optional": true,
            },
            paint: {
              "text-color": "#f1f9ee",
              "text-halo-color": "#0c1618",
              "text-halo-width": 1.8,
            },
          });
          map.addLayer({
            id: "gtraffic-casing",
            type: "line",
            source: "gtraffic",
            layout: { "line-cap": "round", "line-join": "round" },
            paint: { "line-color": "#091012", "line-width": 11, "line-opacity": 0.85 },
          });
          map.addLayer({
            id: "gtraffic-segments",
            type: "line",
            source: "gtraffic",
            layout: { "line-cap": "round", "line-join": "round" },
            paint: {
              "line-color": ["get", "color"],
              "line-width": 6,
              "line-opacity": 0.95,
            },
          });
          map.addLayer({
            id: "points",
            type: "circle",
            source: "places",
            paint: {
              "circle-radius": [
                "case",
                ["has", "point_count"],
                isMobile ? 16 : 13,
                isMobile ? 8 : 6,
              ],
              "circle-color": [
                "match",
                ["get", "group"],
                ...placeGroups.flatMap(([key, , color]) => [key, color]),
                "#769591",
              ],
              "circle-stroke-width": 2,
              "circle-stroke-color": "#182326",
            },
          });
          map.addLayer({
            id: "counts",
            type: "symbol",
            source: "places",
            filter: ["has", "point_count"],
            layout: {
              "text-field": ["get", "point_count_abbreviated"],
              "text-size": 12,
            },
            paint: { "text-color": "#101719" },
          });
          map.addLayer(
            {
              id: "footprints-fill",
              source: "footprints",
              type: "fill",
              minzoom: 13.5,
              paint: {
                "fill-color": ["get", "color"],
                "fill-opacity": 0.24,
                "fill-outline-color": ["get", "color"],
              },
            },
            "points",
          );
          map.addLayer({
            id: "accuracy",
            source: "accuracy",
            type: "fill",
            paint: { "fill-color": "#66e0f1", "fill-opacity": 0.14 },
          });
          map.addLayer(
            {
              id: "segment-line",
              source: "segment",
              type: "line",
              paint: { "line-color": "#65e3df", "line-width": 8 },
            },
            "points",
          );
          map.addLayer({
            id: "place-icons",
            source: "places",
            type: "symbol",
            minzoom: 12.5,
            filter: ["!", ["has", "point_count"]],
            layout: {
              "text-field": ["get", "icon"],
              "text-size": 10,
              "text-allow-overlap": true,
            },
            paint: { "text-color": "#111a1a" },
          });
          map.addLayer({
            id: "place-labels",
            source: "places",
            type: "symbol",
            minzoom: 14.2,
            filter: ["all", ["!", ["has", "point_count"]], ["has", "name"]],
            layout: {
              "text-field": ["get", "name"],
              "text-size": 11,
              "text-anchor": "left",
              "text-offset": [0.9, 0],
              "text-max-width": 10,
              "text-optional": true,
            },
            paint: {
              "text-color": "#f1f9ee",
              "text-halo-color": "#0b151c",
              "text-halo-width": 1.7,
            },
          });
          map.on("click", async (e) => {
            if (
              latest.current.community.picking ||
              latest.current.pickingVia ||
              latest.current.mapPickMode ||
              e.originalEvent.target.closest?.(".maplibregl-popup")
            )
              return;
            const hitPad = latest.current.isMobile ? 16 : 0;
            const queryTarget = hitPad
              ? [
                  [e.point.x - hitPad, e.point.y - hitPad],
                  [e.point.x + hitPad, e.point.y + hitPad],
                ]
              : e.point;
            const f = map.queryRenderedFeatures(queryTarget, {
              layers: ["points", "footprints-fill", "map-points"],
            })[0];
            if (!f) return;
            if (f.properties.cluster) {
              const sourceId = f.layer.source;
              const zoom = await map
                .getSource(sourceId)
                .getClusterExpansionZoom(f.properties.cluster_id);
              map.easeTo({ center: f.geometry.coordinates, zoom });
              return;
            }
            const routeMatch = latest.current.route?.places.find(
              (x) => x.id === f.properties.id,
            );
            const p =
              routeMatch ||
              latest.current.mapPlaces.find((x) => x.id === f.properties.id);
            if (!p) return;
            const isRoutePoi = Boolean(routeMatch);
            popup.current?.remove();
            const content = document.createElement("div");
            content.className = "wayora-popup";
            const title = document.createElement("strong"),
              info = document.createElement("p"),
              hours = document.createElement("p"),
              button = document.createElement("button");
            const group = placeGroups.find((g) => g[0] === p.displayGroup);
            const g = p.googleData;
            title.textContent =
              (group?.[3] || "") + " " + (p.p.name || group?.[1] || "Place");
            const sourceLabel =
              p.sourceProvider === "Google Maps"
                ? "Google Maps"
                : g
                  ? "OpenStreetMap + Google Maps"
                  : "OpenStreetMap / Geoapify";
            const ratingText =
              g?.rating != null
                ? ` · ⭐ ${g.rating.toFixed(1)}${g.userRatingCount ? ` (${g.userRatingCount})` : ""}`
                : "";
            info.textContent = isRoutePoi
              ? (group?.[1] || "Place") +
                " · " +
                Math.round(p.metres) +
                " m from route · " +
                Math.round(p.progress * 100) +
                "% along route · " +
                sourceLabel +
                ratingText
              : (group?.[1] || "Place") +
                " · " +
                (p.p.formatted || p.p.address_line1 || "Bengaluru / India") +
                " · " +
                sourceLabel;
            const dayHours = g ? formatDayHours(g, p.pass) : "";
            const gHours = dayHours || g?.weekdayDescriptions?.join(" | ");
            hours.textContent = isRoutePoi
              ? p.status !== "Opening hours not listed"
                ? p.status +
                  " at passing time" +
                  (gHours ? " · " + gHours : p.schedule ? " · " + p.schedule : "")
                : gHours || "Checking Google Maps hours…"
              : gHours ||
                p.p.opening_hours ||
                p.p.datasource?.raw?.opening_hours ||
                (p.p?.name ? "Checking Google Maps hours…" : "Opening hours not listed");
            const kitHost = document.createElement("div");
            kitHost.className = "popup-google-hours";
            const footerRow = document.createElement("div");
            footerRow.className = "popup-footer-row";
            button.textContent = "More details →";
            button.className = "secondary";
            button.style.width = "100%";
            button.style.marginTop = "6px";
            button.style.padding = "5px 10px";
            button.style.fontSize = "12px";
            button.onclick = () => {
              latest.current.onPlace(p.id, p);
              popup.current?.remove();
            };
            footerRow.append(button);
            content.append(title, info, hours, kitHost, footerRow);
            popup.current = new maplibregl.Popup({ maxWidth: "236px", closeButton: true })
              .setLngLat(p.coords)
              .setDOMContent(content)
              .addTo(map);

            const gAbort = new AbortController();
            popup.current.on("close", () => gAbort.abort());

            const isTransitPoi =
              p.group === "transport" ||
              p.displayGroup === "transport" ||
              /metro|subway|bus/i.test(p.p?.name || "") ||
              (p.p?.categories || []).some((c) => /public_transport/i.test(c));

            if (isTransitPoi && Array.isArray(p.coords)) {
              Promise.all([
                lookupMetroSchedule(p.coords, p.p?.name || "", p.pass),
                lookupBusSchedule(p.coords, p.p?.name || "", p.pass, gAbort.signal),
              ]).then(([metro, bmtc]) => {
                if (gAbort.signal.aborted) return;
                if (metro) {
                  hours.textContent = `${metro.activeAtPass ? "Open" : "Closed"} (${metro.todayDay}) · ${metro.lineSummary} · First ${metro.todayFirst} · Last ${metro.todayLast}`;
                  const det = document.createElement("details");
                  det.style.marginTop = "6px";
                  const sum = document.createElement("summary");
                  sum.textContent = "Expand daily Metro timings";
                  sum.style.cursor = "pointer";
                  sum.style.color = "#c5f36a";
                  const body = document.createElement("div");
                  body.style.fontSize = "11.5px";
                  body.style.marginTop = "4px";
                  body.style.lineHeight = "1.45";
                  const rows = [
                    `Mon: ${metro.dailyTimings.monday}`,
                    `Tue–Sat: ${metro.dailyTimings.tueSat}`,
                    `Sun: ${metro.dailyTimings.sunday}`,
                    metro.frequency,
                    metro.lineDetails?.[0]?.terminiNote,
                    metro.interchangeNote,
                  ].filter(Boolean);
                  body.textContent = rows.join(" · ");
                  det.append(sum, body);
                  kitHost.replaceChildren(det);
                  return;
                }
                if (bmtc) {
                  const nextOne = bmtc.upcoming?.[0];
                  hours.textContent = `BMTC ${bmtc.activeWindow || "schedule"} · ${bmtc.totalRoutes} routes${
                    nextOne ? ` · Next ${nextOne.routeNo} at ${nextOne.timeStr}` : ""
                  }`;
                  const det = document.createElement("details");
                  det.style.marginTop = "6px";
                  const sum = document.createElement("summary");
                  sum.textContent = `Expand BMTC timetable & Live Google (${bmtc.routes.length})`;
                  sum.style.cursor = "pointer";
                  sum.style.color = "#c5f36a";
                  const body = document.createElement("div");
                  body.style.fontSize = "11.5px";
                  body.style.marginTop = "6px";
                  body.style.lineHeight = "1.45";

                  const list = document.createElement("div");
                  list.style.maxHeight = "115px";
                  list.style.overflowY = "auto";
                  list.style.marginBottom = "6px";
                  bmtc.routes.slice(0, 10).forEach((rt) => {
                    const row = document.createElement("div");
                    row.style.padding = "2px 0";
                    row.style.borderBottom = "1px solid rgba(255,255,255,0.08)";
                    row.textContent = `${rt.routeNo} → ${rt.headsign} (${rt.firstStr}–${rt.lastStr})`;
                    list.append(row);
                  });

                  const ctrlRow = document.createElement("div");
                  ctrlRow.style.display = "flex";
                  ctrlRow.style.flexWrap = "wrap";
                  ctrlRow.style.gap = "6px";
                  ctrlRow.style.alignItems = "center";

                  const liveBtn = document.createElement("button");
                  liveBtn.type = "button";
                  liveBtn.textContent = "Load Live Google Transit";
                  liveBtn.style.fontSize = "11px";
                  liveBtn.style.padding = "4px 8px";
                  liveBtn.style.borderRadius = "6px";
                  liveBtn.style.border = "1px solid rgba(197,243,106,0.45)";
                  liveBtn.style.background = "rgba(197,243,106,0.12)";
                  liveBtn.style.color = "#e8f8b8";
                  liveBtn.style.cursor = "pointer";

                  const gLink = document.createElement("a");
                  gLink.href = `https://www.google.com/maps/search/?api=1&query=${p.coords[1]},${p.coords[0]}`;
                  gLink.target = "_blank";
                  gLink.rel = "noopener noreferrer";
                  gLink.textContent = "Google Maps ↗";
                  gLink.style.fontSize = "11px";
                  gLink.style.color = "#93c5fd";

                  const liveOut = document.createElement("div");
                  liveOut.style.marginTop = "5px";
                  liveOut.style.fontSize = "11px";
                  liveOut.style.color = "#ffcb91";

                  liveBtn.onclick = async (ev) => {
                    ev.stopPropagation();
                    if (liveBtn.disabled) return;
                    liveBtn.disabled = true;
                    liveBtn.textContent = "Loading…";
                    liveOut.textContent = "";
                    try {
                      const target =
                        Array.isArray(destRef.current) && destRef.current.length >= 2
                          ? destRef.current
                          : [77.5728, 12.9757];
                      const gRoutes = await fetchGoogleTransitDepartures({
                        origin: p.coords,
                        dest: target,
                        signal: gAbort.signal,
                      });
                      liveBtn.textContent = "Reload Google Transit";
                      liveBtn.disabled = false;
                      if (!gRoutes.length) {
                        liveOut.style.color = "#9bb";
                        liveOut.textContent = "No live Google bus routes right now.";
                        return;
                      }
                      liveOut.style.color = "#cfe";
                      liveOut.textContent = gRoutes
                        .slice(0, 3)
                        .map((gr) => {
                          const leg = gr.transitLegs[0];
                          return `Google ${gr.routeNos.join("→")}: ${gr.durationMin}m${
                            leg?.departureTimeIst ? ` (${leg.departureTimeIst})` : ""
                          }`;
                        })
                        .join(" · ");
                    } catch (err) {
                      liveBtn.textContent = "Load Live Google Transit";
                      liveBtn.disabled = false;
                      liveOut.style.color = "#ffcb91";
                      liveOut.textContent =
                        err?.message || "Google Transit unavailable.";
                    }
                  };

                  ctrlRow.append(liveBtn, gLink);
                  body.append(list, ctrlRow, liveOut);
                  det.append(sum, body);
                  kitHost.replaceChildren(det);
                }
              });
            } else if (!g && p.p?.name) {
              lookupSingleGooglePlace(p, gAbort.signal).then(async (found) => {
                if (gAbort.signal.aborted) return;
                if (found) {
                  const statusTxt =
                    found.openNow === true
                      ? "Open now (Google)"
                      : found.openNow === false
                        ? "Closed now (Google)"
                        : "";
                  const rTxt =
                    found.rating != null
                      ? `⭐ ${found.rating.toFixed(1)}${found.userRatingCount ? ` (${found.userRatingCount})` : ""}`
                      : "";
                  const hTxt =
                    formatDayHours(found, p.pass) ||
                    found.weekdayDescriptions?.join(" | ") ||
                    "";
                  const parts = [statusTxt, rTxt, hTxt].filter(Boolean);
                  if (parts.length) {
                    hours.textContent = parts.join(" · ");
                  }
                  const gMapsUrl =
                    found.googleMapsUri ||
                    `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
                      `${p.p.name || ""} ${p.coords[1]},${p.coords[0]}`,
                    )}${found.googlePlaceId ? `&query_place_id=${encodeURIComponent(found.googlePlaceId)}` : ""}`;
                  const mapLink = document.createElement("a");
                  mapLink.href = gMapsUrl;
                  mapLink.target = "_blank";
                  mapLink.rel = "noopener noreferrer";
                  mapLink.textContent = "Open in Google Maps ↗";
                  mapLink.style.cssText =
                    "display:inline-block;margin-top:4px;font-size:11.5px;color:#93c5fd;font-weight:600;";
                  kitHost.replaceChildren(mapLink);
                  if (parts.length) return;
                }
                // Fallback to Google Places UI Kit opening-hours widget right inside the popup
                const mounted = await mountPopupGoogleHours(
                  kitHost,
                  p,
                  gAbort.signal,
                );
                if (!gAbort.signal.aborted) {
                  hours.textContent = mounted
                    ? "Google Maps schedule:"
                    : p.schedule || "Opening hours not listed";
                  if (!mounted) {
                    const fallbackMapsUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
                      `${p.p.name || ""} ${p.coords[1]},${p.coords[0]}`,
                    )}`;
                    const mapLink = document.createElement("a");
                    mapLink.href = fallbackMapsUrl;
                    mapLink.target = "_blank";
                    mapLink.rel = "noopener noreferrer";
                    mapLink.textContent = "Open in Google Maps ↗";
                    mapLink.style.cssText =
                      "display:inline-block;margin-top:4px;font-size:11.5px;color:#93c5fd;font-weight:600;";
                    kitHost.replaceChildren(mapLink);
                  }
                }
              });
            }
            map.setPaintProperty("points", "circle-stroke-width", [
              "case",
              ["==", ["get", "id"], p.id],
              4,
              2,
            ]);
            popup.current.on("close", () => {
              if (map.getLayer("points"))
                map.setPaintProperty("points", "circle-stroke-width", 2);
            });
          });
          map.on("click", "alternate", (e) => {
            if (latest.current.community.picking) return;
            if (
              !map.queryRenderedFeatures(e.point, {
                layers: ["points", "active"],
              }).length
            )
              latest.current.choose(e.features[0].properties.id);
          });
          map.addSource("community", { type: "geojson", data: fc([]) });
          map.addLayer({
            id: "community",
            type: "circle",
            source: "community",
            paint: {
              "circle-radius": isMobile ? 10 : 8,
              "circle-color": [
                "match",
                ["get", "category"],
                "lighting",
                "#ffe28c",
                "road",
                "#f68c79",
                "footpath",
                "#bc9bf0",
                "construction",
                "#f7ad69",
                "signal",
                "#70dce3",
                "sidewalk",
                "#a2bdef",
                "#aedb9e",
              ],
              "circle-stroke-width": 2,
              "circle-stroke-color": "#eef7ee",
            },
          });
          map.on("click", (event) => {
            const c = latest.current.community;
            if (c.picking) return;
            const hitPad = latest.current.isMobile ? 14 : 0;
            const target = hitPad
              ? [
                  [event.point.x - hitPad, event.point.y - hitPad],
                  [event.point.x + hitPad, event.point.y + hitPad],
                ]
              : event.point;
            const f = map.queryRenderedFeatures(target, {
              layers: ["community"],
            })[0];
            if (f) c.select(c.reports.find((r) => r.id === f.properties.id));
          });
          measure("map initialization ms", performance.now() - started);
          for (const id of ["live-pulse", "typical-activity"]) {
            map.addSource(id, { type: "geojson", data: fc([]) });
            map.addLayer(
              {
                id,
                source: id,
                type: "line",
                layout: { "line-cap": "round", "line-join": "round" },
                paint: {
                  "line-color": ["get", "color"],
                  "line-width": 4,
                  "line-opacity": 0.6,
                  "line-offset": 8,
                },
              },
              "points",
            );
          }
          // WAYORA Unified Intelligence Layers (Environmental Hazards, Flood Screening, Road Anomalies, Acoustic Segments)
          map.addSource("intel-acoustic-segments", { type: "geojson", data: fc([]) });
          map.addLayer(
            {
              id: "intel-acoustic-lines",
              type: "line",
              source: "intel-acoustic-segments",
              filter: ["==", ["geometry-type"], "LineString"],
              layout: { "line-cap": "round", "line-join": "round" },
              paint: {
                "line-color": ["coalesce", ["get", "color"], "#475569"],
                "line-width": 4.5,
                "line-opacity": 0.78,
                "line-offset": -7,
              },
            },
            "points",
          );
          map.addLayer(
            {
              id: "intel-acoustic-zones",
              type: "circle",
              source: "intel-acoustic-segments",
              filter: ["==", ["geometry-type"], "Point"],
              paint: {
                "circle-radius": 24,
                "circle-color": ["coalesce", ["get", "color"], "#475569"],
                "circle-opacity": 0.2,
                "circle-stroke-width": 1.6,
                "circle-stroke-color": ["coalesce", ["get", "color"], "#475569"],
                "circle-stroke-opacity": 0.65,
              },
            },
            "points",
          );
          map.addSource("intel-flood-zones", { type: "geojson", data: fc([]) });
          map.addLayer({
            id: "intel-flood-points",
            type: "circle",
            source: "intel-flood-zones",
            paint: {
              "circle-radius": 13,
              "circle-color": "rgba(56, 189, 248, 0.22)",
              "circle-stroke-width": 2,
              "circle-stroke-color": "#38bdf8",
            },
          });
          map.addSource("intel-road-anomalies", {
            type: "geojson",
            data: fc([]),
            cluster: true,
            clusterRadius: 24,
            clusterMaxZoom: 14,
          });
          map.addLayer({
            id: "intel-road-anomaly-clusters",
            type: "circle",
            source: "intel-road-anomalies",
            filter: ["has", "point_count"],
            paint: {
              "circle-radius": 12,
              "circle-color": "#fb923c",
              "circle-stroke-width": 2,
              "circle-stroke-color": "#0b1417",
            },
          });
          map.addLayer({
            id: "intel-road-anomaly-points",
            type: "circle",
            source: "intel-road-anomalies",
            filter: ["!", ["has", "point_count"]],
            paint: {
              "circle-radius": 7.5,
              "circle-color": "#fb923c",
              "circle-stroke-width": 2,
              "circle-stroke-color": "#fff7ed",
            },
          });
          map.addSource("intel-hazards", {
            type: "geojson",
            data: fc([]),
            cluster: true,
            clusterRadius: 28,
            clusterMaxZoom: 14,
          });
          map.addLayer({
            id: "intel-hazards-clusters",
            type: "circle",
            source: "intel-hazards",
            filter: ["has", "point_count"],
            paint: {
              "circle-radius": 14,
              "circle-color": "#f59e0b",
              "circle-stroke-width": 2,
              "circle-stroke-color": "#0b1417",
            },
          });
          map.addLayer({
            id: "intel-hazards-cluster-count",
            type: "symbol",
            source: "intel-hazards",
            filter: ["has", "point_count"],
            layout: {
              "text-field": ["get", "point_count_abbreviated"],
              "text-size": 11,
            },
            paint: { "text-color": "#111827" },
          });
          map.addLayer({
            id: "intel-hazards-points",
            type: "circle",
            source: "intel-hazards",
            filter: ["!", ["has", "point_count"]],
            paint: {
              "circle-radius": 9,
              "circle-color": ["coalesce", ["get", "color"], "#f59e0b"],
              "circle-stroke-width": 2.2,
              "circle-stroke-color": "#ffffff",
            },
          });
          map.on("click", "intel-hazards-clusters", (ev) => {
            const f = ev.features?.[0];
            if (!f) return;
            map.getSource("intel-hazards")?.getClusterExpansionZoom(f.properties.cluster_id, (err, zoom) => {
              if (!err) map.easeTo({ center: f.geometry.coordinates, zoom });
            });
          });
          map.on("click", (ev) => {
            const intel = latest.current.intelligenceOverlay;
            if (!intel?.onSelectMarker || latest.current.community.picking) return;
            const hit = map.queryRenderedFeatures(ev.point, {
              layers: [
                "intel-hazards-points",
                "intel-flood-points",
                "intel-road-anomaly-points",
                "intel-acoustic-lines",
                "intel-acoustic-zones",
              ],
            })[0];
            if (!hit) return;
            intel.onSelectMarker({
              kind: hit.properties.kind,
              id: hit.properties.id,
              lngLat: ev.lngLat,
            });
          });
          map.on("click", (event) => {
            const context = latest.current;
            if (context.activityMode === "off" || context.community.picking)
              return;
            if (
              map.queryRenderedFeatures(event.point, {
                layers: ["points", "community", "footprints-fill"],
              }).length
            )
              return;
            const feature = map.queryRenderedFeatures(event.point, {
              layers: [
                context.activityMode === "live"
                  ? "live-pulse"
                  : "typical-activity",
              ],
            })[0];
            if (!feature) return;
            const section = context.sections[Number(feature.properties.index)];
            if (!section) return;
            selectActivity(section);
            const content = document.createElement("div");
            content.className = "wayora-popup";
            const heading = document.createElement("strong"),
              summary = document.createElement("p"),
              source = document.createElement("p");
            if (context.activityMode === "live") {
              const row = context.pulse.rows.find(
                (r) =>
                  r.segment === section.key &&
                  Date.parse(r.expires_at) > Date.now(),
              );
              heading.textContent = "Community Street Pulse";
              summary.textContent = row
                ? pulseLabels[row.activity] +
                  " · Updated " +
                  new Date(row.updated_at).toLocaleTimeString()
                : "Not enough recent reports";
              source.textContent =
                "Approximate route section · voluntary aggregates from the last 30 minutes.";
            } else {
              heading.textContent = section.level;
              const ratingNote =
                section.avgRating != null
                  ? ` · ⭐ ${section.avgRating.toFixed(1)} avg (${section.totalReviews || 0} reviews)`
                  : "";
              summary.textContent =
                section.businesses +
                " businesses · " +
                section.open +
                " open · " +
                section.closed +
                " closed · " +
                section.unknown +
                " unknown" +
                ratingNote;
              source.textContent =
                section.food +
                " food · " +
                section.retail +
                " retail · " +
                section.transport +
                " transport · " +
                Math.round(section.length) +
                " m · " +
                Math.round(section.coverage * 100) +
                "% hours coverage (OSM + Google Maps).";
            }
            content.append(heading, summary, source);
            popup.current?.remove();
            popup.current = new maplibregl.Popup({ maxWidth: "280px" })
              .setLngLat(event.lngLat)
              .setDOMContent(content)
              .addTo(map);
            if (context.activityMode === "live")
              livePopup.current = popup.current;
          });
          map.addLayer({
            id: "route-cameras-halo",
            type: "circle",
            source: "route-cameras",
            paint: {
              "circle-radius": 11,
              "circle-color": "rgba(34, 211, 238, 0.25)",
            },
          });
          map.addLayer({
            id: "route-cameras-dot",
            type: "circle",
            source: "route-cameras",
            paint: {
              "circle-radius": 5.5,
              "circle-color": "#22d3ee",
              "circle-stroke-width": 2,
              "circle-stroke-color": "#09101a",
            },
          });
          setReady(true);
          fail("");
          const syncView = () => {
            const b = map.getBounds();
            const padLng = Math.max(0.002, (b.getEast() - b.getWest()) * 0.15);
            const padLat = Math.max(0.002, (b.getNorth() - b.getSouth()) * 0.15);
            const next = {
              zoom: map.getZoom(),
              west: b.getWest() - padLng,
              east: b.getEast() + padLng,
              south: b.getSouth() - padLat,
              north: b.getNorth() + padLat,
            };
            setViewBox((prev) => {
              if (
                prev &&
                Math.abs(prev.zoom - next.zoom) < 0.25 &&
                Math.abs(prev.west - next.west) < 0.0008 &&
                Math.abs(prev.east - next.east) < 0.0008 &&
                Math.abs(prev.south - next.south) < 0.0008 &&
                Math.abs(prev.north - next.north) < 0.0008
              ) {
                return prev;
              }
              return next;
            });
          };
          syncView();
          let viewTimer;
          map.on("moveend", () => {
            clearTimeout(viewTimer);
            viewTimer = setTimeout(syncView, isMobile ? 420 : 180);
          });
        });
      } catch (e) {
        if (!abort.signal.aborted) {
          console.warn("WAYORA map initialization:", e.name);
          fail(e.message);
        }
      }
    })();
    return () => {
      abort.abort();
      resize?.disconnect();
      map?.remove();
      mapRef.current = null;
    };
  }, [attempt, theme]);
  useEffect(() => {
    if (ready)
      mapRef.current?.getSource("community")?.setData(
        fc(
          (community.visible ? community.reports : []).map((r) => ({
            type: "Feature",
            properties: { id: r.id, category: r.category },
            geometry: {
              type: "Point",
              coordinates: [r.longitude, r.latitude],
            },
          })),
        ),
      );
  }, [ready, community.visible, community.reports]);
  useEffect(() => {
    const m = mapRef.current;
    if (!ready || !community.draft || !m) return;
    const marker = new maplibregl.Marker({ color: "#ffae70" })
      .setLngLat(community.draft)
      .addTo(m);
    m.easeTo({ center: community.draft });
    return () => marker.remove();
  }, [ready, community.draft]);
  const isSignedIn = Boolean(user?.id);
  const r = routes.find((x) => x.id === selected);
  useEffect(() => {
    if (!isNativeMapSupported()) return;
    const altFeatures = (routes || [])
      .filter((x) => x && x.id !== r?.id && x.line?.coordinates?.length >= 2)
      .map((x) => ({
        type: "Feature",
        geometry: { type: "LineString", coordinates: x.line.coordinates },
        properties: { color: "#64748b" },
      }));
    pushNativeMapData("wayora-alt-routes", { type: "FeatureCollection", features: altFeatures });

    const routeFeatures = r?.line?.coordinates?.length >= 2
      ? [{
          type: "Feature",
          geometry: { type: "LineString", coordinates: r.line.coordinates },
          properties: { color: r.score >= 70 ? "#a3e635" : r.score >= 45 ? "#facc15" : "#fb7185" },
        }]
      : [];
    pushNativeMapData("wayora-active-route", { type: "FeatureCollection", features: routeFeatures });

    const transitFeatures = (r?.transitSegments || [])
      .filter((s) => s?.coordinates?.length >= 2 && s.kind !== "walk")
      .map((s) => ({
        type: "Feature",
        geometry: { type: "LineString", coordinates: s.coordinates },
        properties: { color: s.color || (s.kind === "metro" ? "#c084fc" : "#f59e0b") },
      }));
    pushNativeMapData("wayora-transit-lines", { type: "FeatureCollection", features: transitFeatures });

    const walkFeatures = (r?.transitSegments || [])
      .filter((s) => s?.coordinates?.length >= 2 && s.kind === "walk")
      .map((s) => ({
        type: "Feature",
        geometry: { type: "LineString", coordinates: s.coordinates },
        properties: { color: "#38bdf8" },
      }));
    pushNativeMapData("wayora-walk-lines", { type: "FeatureCollection", features: walkFeatures });

    const endpoints = [];
    if (origin?.length === 2) {
      endpoints.push({ type: "Feature", geometry: { type: "Point", coordinates: origin }, properties: { color: "#22c55e" } });
    }
    if (r?.line?.coordinates?.length >= 2) {
      const last = r.line.coordinates[r.line.coordinates.length - 1];
      endpoints.push({ type: "Feature", geometry: { type: "Point", coordinates: last }, properties: { color: "#ef4444" } });
    }
    pushNativeMapData("wayora-endpoints", { type: "FeatureCollection", features: endpoints });

    if (r?.line?.coordinates?.length >= 2) {
      const routeFitKey = `${r.id || ""}|${r.line.coordinates.length}`;
      if (lastFittedNativeRouteRef.current !== routeFitKey) {
        lastFittedNativeRouteRef.current = routeFitKey;
        let w = 180, s = 90, e = -180, n = -90;
        for (const [lng, lat] of r.line.coordinates) {
          if (lng < w) w = lng;
          if (lng > e) e = lng;
          if (lat < s) s = lat;
          if (lat > n) n = lat;
        }
        fitNativeMapBounds(w, s, e, n, { left: 42, top: 135, right: 42, bottom: 230 });
      }
    } else {
      lastFittedNativeRouteRef.current = "";
    }
  }, [r, routes, origin]);

  useEffect(() => {
    if (!isNativeMapSupported()) return;
    let sourcePlaces = [];
    if (poiScope === "all") {
      const routePlaces = (r?.places || []).filter((p) => p.metres <= corridorWidth);
      const seenIds = new Set(routePlaces.map((p) => p.id));
      sourcePlaces = [
        ...routePlaces,
        ...mapPlaces.filter((m) => !seenIds.has(m.id)),
      ];
    } else if (poiScope === "route") {
      sourcePlaces = r?.places?.length
        ? r.places.filter((p) => p.metres <= corridorWidth)
        : mapPlaces;
    }
    const pinFeatures = sourcePlaces
      .filter((p) => filters.includes(p.displayGroup))
      .slice(0, 600)
      .map((p) => ({
        type: "Feature",
        geometry: { type: "Point", coordinates: p.coords },
        properties: {
          id: String(p.id ?? ""),
          name: p.p?.name || "",
          icon: `poi-${p.displayGroup || "retail"}`,
          color: PLACE_COLOR_BY_GROUP[p.displayGroup] || "#a3e635",
        },
      }));
    pushNativeMapData("wayora-pins", { type: "FeatureCollection", features: pinFeatures });
  }, [r, filters, poiScope, corridorWidth, mapPlaces]);

  useEffect(() => {
    if (!isNativeMapSupported()) return;
    const suppressForTransit = Boolean(r?.transitSegments?.length);
    if (suppressForTransit || activityMode === "off" || !sections?.length) {
      pushNativeMapData("wayora-route-segments", { type: "FeatureCollection", features: [] });
      return;
    }
    const typicalColors = {
      "Incomplete information": "#697988",
      "Quiet stretch (no open shops)": "#ef4444",
      "Fewer listed business activity indicators": "#f59e0b",
      "Moderate listed business activity": "#38bdf8",
      "More listed business activity": "#39e75f",
    };
    const rows = new Map((pulse?.rows || []).map((row) => [row.segment, row]));
    const segFeatures = sections
      .filter((s) => s?.geometry?.coordinates?.length >= 2)
      .map((section) => {
        const row = rows.get(section.key);
        const color =
          activityMode === "typical"
            ? typicalColors[section.level] || "#f59e0b"
            : row
              ? ["", "#f59e0b", "#38bdf8", "#39e75f"][row.activity] || typicalColors[section.level] || "#f59e0b"
              : typicalColors[section.level] || "#f59e0b";
        return {
          type: "Feature",
          geometry: section.geometry,
          properties: { index: section.index, color },
        };
      });
    pushNativeMapData("wayora-route-segments", { type: "FeatureCollection", features: segFeatures });
  }, [activityMode, sections, pulse?.rows, r?.transitSegments?.length]);

  useEffect(() => {
    if (!isNativeMapSupported()) return;
    const rawTraffic = showTraffic && Array.isArray(trafficData?.features) ? trafficData.features : [];
    const trafficFeatures = rawTraffic
      .filter((f) => f?.geometry?.coordinates?.length >= 2)
      .map((f) => {
        const pr = f.properties || {};
        const color =
          pr.color ||
          (pr.severity === "severe" || pr.level === "severe"
            ? "#ef4444"
            : pr.severity === "heavy" || pr.level === "heavy"
              ? "#f97316"
              : pr.severity === "moderate" || pr.level === "moderate"
                ? "#eab308"
                : "#22c55e");
        return { type: "Feature", geometry: f.geometry, properties: { color } };
      });
    pushNativeMapData("wayora-traffic", { type: "FeatureCollection", features: trafficFeatures });
  }, [showTraffic, trafficData]);

  useEffect(() => {
    if (!isNativeMapSupported()) return;
    const commFeatures = (community?.visible ? community.reports || [] : [])
      .map((x) => {
        const lng = Number.isFinite(x?.longitude) ? x.longitude : Number.isFinite(x?.lng) ? x.lng : x?.coords?.[0];
        const lat = Number.isFinite(x?.latitude) ? x.latitude : Number.isFinite(x?.lat) ? x.lat : x?.coords?.[1];
        if (!Number.isFinite(lng) || !Number.isFinite(lat)) return null;
        const isHazard = /hazard|danger|dark|unsafe/i.test(String(x.category || ""));
        return {
          type: "Feature",
          geometry: { type: "Point", coordinates: [lng, lat] },
          properties: {
            id: String(x.id ?? ""),
            icon: isHazard ? "icon-community-hazard" : "icon-community",
            color: isHazard ? "#ef4444" : "#fb923c",
          },
        };
      })
      .filter(Boolean);
    pushNativeMapData("wayora-community", { type: "FeatureCollection", features: commFeatures });
  }, [community?.visible, community?.reports]);

  useEffect(() => {
    if (!isNativeMapSupported()) return;
    const camFeatures = (showCameras ? routeCameras || [] : [])
      .filter((c) => Array.isArray(c?.coords) && c.coords.length === 2)
      .map((c) => ({
        type: "Feature",
        geometry: { type: "Point", coordinates: c.coords },
        properties: { id: String(c.id ?? ""), label: c.label || "" },
      }));
    pushNativeMapData("wayora-cameras", { type: "FeatureCollection", features: camFeatures });
  }, [showCameras, routeCameras]);

  useEffect(() => {
    if (!isNativeMapSupported()) return;
    const viaFeatures = (customVias || [])
      .filter((pt) => Array.isArray(pt) && pt.length === 2)
      .map((pt, idx) => ({
        type: "Feature",
        geometry: { type: "Point", coordinates: pt },
        properties: { idx },
      }));
    pushNativeMapData("wayora-vias", { type: "FeatureCollection", features: viaFeatures });
  }, [customVias]);

  useEffect(() => {
    if (!isNativeMapSupported()) return;
    const hazards = [];
    const env = r?.environmentalHazards;
    if (Array.isArray(env?.points)) {
      for (const h of env.points) {
        if (Number.isFinite(h?.lng) && Number.isFinite(h?.lat)) {
          hazards.push({
            type: "Feature",
            geometry: { type: "Point", coordinates: [h.lng, h.lat] },
            properties: {
              color: /flood|high|severe/i.test(String(h.level || h.kind || "")) ? "#38bdf8" : "#f59e0b",
              radius: 11.0,
            },
          });
        }
      }
    }
    if (Array.isArray(intelligenceOverlay?.anomalies)) {
      for (const a of intelligenceOverlay.anomalies) {
        if (Number.isFinite(a?.lng) && Number.isFinite(a?.lat)) {
          hazards.push({
            type: "Feature",
            geometry: { type: "Point", coordinates: [a.lng, a.lat] },
            properties: { color: "#f97316", radius: 8.5 },
          });
        }
      }
    }
    pushNativeMapData("wayora-hazards", { type: "FeatureCollection", features: hazards });
  }, [r?.environmentalHazards, intelligenceOverlay]);
  const routeWeather = isSignedIn ? r?.environmentalHazards?.worstWeather || null : null;
  const visibleWeather = isSignedIn ? routeWeather || mapWeather : null;
  useEffect(() => {
    if (!isSignedIn) {
      setMapWeather(null);
      return;
    }
    if (!ready || routeWeather || mapWeather) return;
    const getWeatherCoords = () => {
      const c = mapRef.current?.getCenter?.();
      if (c && Number.isFinite(c.lng) && Number.isFinite(c.lat)) return c;
      if (position?.coords?.length === 2) return { lng: position.coords[0], lat: position.coords[1] };
      if (origin?.length === 2) return { lng: origin[0], lat: origin[1] };
      const lv = readLastMapView();
      return lv?.center?.length === 2 ? { lng: lv.center[0], lat: lv.center[1] } : null;
    };
    const center = getWeatherCoords();
    if (!center) return;
    let alive = true;
    const passMs = Date.now();
    fetchOpenMeteoSegmentWeather(center.lng, center.lat, passMs)
      .then((forecast) => {
        if (alive && forecast) setMapWeather({ ...forecast, passMs });
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [ready, isSignedIn, routeWeather, mapWeather, position?.coords, origin]);
  const toggleWeatherCard = async () => {
    setLayersOpen(false);
    if (weatherCardOpen) {
      setWeatherCardOpen(false);
      return;
    }
    setWeatherCardOpen(true);
    setWeatherError("");
    if (!isSignedIn) return;
    if (routeWeather) return;
    const c = mapRef.current?.getCenter?.();
    const lv = readLastMapView();
    const center =
      c && Number.isFinite(c.lng) && Number.isFinite(c.lat)
        ? c
        : position?.coords?.length === 2
          ? { lng: position.coords[0], lat: position.coords[1] }
          : origin?.length === 2
            ? { lng: origin[0], lat: origin[1] }
            : lv?.center?.length === 2
              ? { lng: lv.center[0], lat: lv.center[1] }
              : null;
    if (!center) {
      setWeatherError("Map location is not ready yet.");
      return;
    }
    setWeatherLoading(true);
    try {
      const passMs = Date.now();
      const forecast = await fetchOpenMeteoSegmentWeather(center.lng, center.lat, passMs);
      if (!forecast) throw new Error("No forecast is available for this location.");
      setMapWeather({ ...forecast, passMs });
    } catch (err) {
      setWeatherError(err?.message || "Weather could not be loaded. Check your connection and try again.");
    } finally {
      setWeatherLoading(false);
    }
  };
  latest.current.route = r;
  useEffect(() => {
    selectActivity(null);
    popup.current?.remove();
  }, [activityMode, selected]);
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map) return;
    const rows = new Map(pulse.rows.map((row) => [row.segment, row]));
    const typicalColors = {
      "Incomplete information": "#697988",
      "Quiet stretch (no open shops)": "#ef4444",
      "Fewer listed business activity indicators": "#f59e0b",
      "Moderate listed business activity": "#38bdf8",
      "More listed business activity": "#39e75f",
    };
    const suppressForTransit = Boolean(r?.transitSegments?.length);
    for (const [mode, id] of [
      ["live", "live-pulse"],
      ["typical", "typical-activity"],
    ]) {
      map.getSource(id)?.setData(
        fc(
          activityMode !== mode || suppressForTransit
            ? []
            : sections.map((section) => {
                const row = rows.get(section.key);
                const color =
                  mode === "typical"
                    ? typicalColors[section.level] || "#f59e0b"
                    : row
                      ? ["", "#f59e0b", "#38bdf8", "#39e75f"][row.activity]
                      : typicalColors[section.level] || "#f59e0b";
                return {
                  type: "Feature",
                  geometry: section.geometry,
                  properties: { index: section.index, color },
                };
              }),
        ),
      );
    }
  }, [activityMode, sections, pulse.rows, ready, r?.transitSegments?.length]);
  useEffect(() => {
    livePopup.current?.remove();
    livePopup.current = null;
  }, [pulse.rows]);
  useEffect(() => {
    popup.current?.remove();
  }, [selected, filters]);
  useEffect(() => {
    const m = mapRef.current;
    if (!ready || !m || !position) return;
    let marker = null;
    if (!navActive) {
      const el = document.createElement("button");
      el.className = "you-here";
      el.textContent = "● You are here";
      el.onclick = () => m.easeTo({ center: position.coords, zoom: 16 });
      marker = new maplibregl.Marker({ element: el })
        .setLngLat(position.coords)
        .addTo(m);
    }
    const [x, y] = position.coords,
      radius = Math.min(position.accuracy, 2000) / 111195;
    if (radius > 0) {
      const ring = Array.from({ length: 33 }, (_, i) => {
        const angle = (i * Math.PI) / 16;
        return [
          x + (Math.cos(angle) * radius) / Math.cos((y * Math.PI) / 180),
          y + Math.sin(angle) * radius,
        ];
      });
      ring[32] = ring[0];
      m.getSource("accuracy").setData(
        fc([
          {
            type: "Feature",
            properties: {},
            geometry: { type: "Polygon", coordinates: [ring] },
          },
        ]),
      );
    }
    const shouldRecenter = lastRecenterSeqRef.current !== recenterSeq;
    if (shouldRecenter) {
      lastRecenterSeqRef.current = recenterSeq;
      m.easeTo({
        center: position.coords,
        zoom: Math.max(m.getZoom(), 15),
        duration: 500,
      });
    } else if (!r && !navActive) {
      m.easeTo({ center: position.coords });
    }
    return () => {
      marker?.remove();
      m.getSource("accuracy")?.setData(fc([]));
    };
  }, [ready, position, recenterSeq, navActive]);
  useEffect(() => {
    const m = mapRef.current;
    if (!ready || !m) return;
    if (!segment || !r) {
      m.getSource("segment").setData(fc([]));
      return;
    }
    const coords = segment.geometry.coordinates;
    m.getSource("segment").setData(
      fc([
        {
          type: "Feature",
          properties: {},
          geometry: { type: "LineString", coordinates: coords },
        },
      ]),
    );
    const content = document.createElement("div");
    content.className = "wayora-popup";
    const title = document.createElement("strong"),
      info = document.createElement("p"),
      list = document.createElement("p");
    title.textContent = "Route segment snapshot";
    info.textContent =
      ((segment.start * r.distance) / 1000).toFixed(2) +
      "–" +
      ((segment.end * r.distance) / 1000).toFixed(2) +
      " km · " +
      segment.open +
      " listed open · " +
      segment.places.length +
      " places · " +
      segment.reports.length +
      " verified observations";
    list.textContent = [
      ...segment.places.slice(0, 6).map((p) => p.p.name || "Unnamed place"),
      ...segment.reports.slice(0, 3).map((p) => p.description),
    ].join(" · ");
    content.append(title, info, list);
    m.easeTo({ center: segment.coords, zoom: Math.max(m.getZoom(), 14) });
    popup.current?.remove();
    const widget = new maplibregl.Popup({ maxWidth: "280px" })
      .setLngLat(segment.coords)
      .setDOMContent(content)
      .addTo(m);
    popup.current = widget;
    widget.on("close", closeSegment);
    return () => {
      widget.off("close", closeSegment);
      widget.remove();
    };
  }, [ready, segment, r?.line]);
  useEffect(() => {
    if (!ready || !mapRef.current) return;
    const m = mapRef.current;
    const activeGeom =
      navActive && navProgress?.remainingLine ? navProgress.remainingLine : r?.line;
    const hasAnyTransitSegs = Array.isArray(r?.transitSegments) && r.transitSegments.length > 0;
    const hasTransitSegs = !navActive && hasAnyTransitSegs;
    const chosenFeatures = hasTransitSegs
      ? r.transitSegments
          .filter((s) => s.kind === "bus" && s.coordinates?.length >= 2)
          .map((s, idx) => ({
            type: "Feature",
            geometry: { type: "LineString", coordinates: s.coordinates },
            properties: { id: `${r.id}-bus-${idx}` },
          }))
      : r && activeGeom
        ? [{ type: "Feature", geometry: activeGeom, properties: { id: r.id } }]
        : [];
    m.getSource("chosen")?.setData(fc(chosenFeatures));
    m.getSource("transit-walk")?.setData(
      fc(
        hasTransitSegs
          ? r.transitSegments
              .filter((s) => s.kind === "walk" && s.coordinates?.length >= 2)
              .map((s, idx) => ({
                type: "Feature",
                geometry: { type: "LineString", coordinates: s.coordinates },
                properties: { id: `${r.id}-walk-${idx}` },
              }))
          : [],
      ),
    );
    const transitStopFeatures = [];
    if (hasTransitSegs && r?.busMeta) {
      const bm = r.busMeta;
      if (bm.boardStop?.coords) {
        transitStopFeatures.push({
          type: "Feature",
          geometry: { type: "Point", coordinates: bm.boardStop.coords },
          properties: { label: `Board: ${bm.boardStop.name}`, color: "#c5f36a" },
        });
      }
      if (bm.transferStop?.coords) {
        transitStopFeatures.push({
          type: "Feature",
          geometry: { type: "Point", coordinates: bm.transferStop.coords },
          properties: { label: `Change (${bm.transferStop.routeNo2}): ${bm.transferStop.name}`, color: "#fbbf24" },
        });
      }
      if (bm.metroStationA?.coords) {
        transitStopFeatures.push({
          type: "Feature",
          geometry: { type: "Point", coordinates: bm.metroStationA.coords },
          properties: { label: `Metro: ${bm.metroStationA.name}`, color: "#c084fc" },
        });
      }
      if (bm.metroStationB?.coords) {
        transitStopFeatures.push({
          type: "Feature",
          geometry: { type: "Point", coordinates: bm.metroStationB.coords },
          properties: { label: `Metro Exit: ${bm.metroStationB.name}`, color: "#c084fc" },
        });
      }
      if (bm.alightStop?.coords) {
        transitStopFeatures.push({
          type: "Feature",
          geometry: { type: "Point", coordinates: bm.alightStop.coords },
          properties: { label: `Alight: ${bm.alightStop.name}`, color: "#38bdf8" },
        });
      }
    }
    m.getSource("transit-stops")?.setData(fc(transitStopFeatures));
    m.getSource("transit-metro")?.setData(
      fc(
        hasAnyTransitSegs
          ? r.transitSegments
              .filter((s) => s.kind === "metro" && s.coordinates?.length >= 2)
              .map((s, idx) => ({
                type: "Feature",
                geometry: { type: "LineString", coordinates: s.coordinates },
                properties: { id: `${r.id}-metro-${idx}`, color: s.color || "#c084fc" },
              }))
          : [],
      ),
    );
    m.getSource("nav-completed")?.setData(
      fc(
        navActive && navProgress?.completedLine
          ? [{ type: "Feature", geometry: navProgress.completedLine, properties: {} }]
          : [],
      ),
    );
    m.getSource("nav-deviation")?.setData(
      fc(
        navActive &&
          navProgress?.isOffRoute &&
          navProgress?.rawCoords &&
          navProgress?.snappedCoords
          ? [
              {
                type: "Feature",
                geometry: {
                  type: "LineString",
                  coordinates: [navProgress.rawCoords, navProgress.snappedCoords],
                },
                properties: {},
              },
            ]
          : [],
      ),
    );
    m.getSource("other")?.setData(
      fc(
        alternatives && !navActive
          ? routes
              .filter((x) => x !== r)
              .map((x) => ({
                type: "Feature",
                geometry: x.line,
                properties: { id: x.id },
              }))
          : [],
      ),
    );
  }, [ready, r, routes, alternatives, navActive, navProgress]);
  const navPuckRef = useRef(null);
  const wasNavigating = useRef(false);
  useEffect(() => {
    const m = mapRef.current;
    if (!ready || !m) return;
    if (!navActive) {
      navPuckRef.current?.marker?.remove();
      navPuckRef.current = null;
      if (wasNavigating.current) {
        wasNavigating.current = false;
        m.easeTo({ bearing: 0, pitch: 0, duration: 380 });
        if (r) fit(m, r, isMobile, mobileBottomPadding);
      }
      return;
    }
    wasNavigating.current = true;
    const coords =
      navProgress?.puckCoords ||
      (navProgress?.isOffRoute
        ? navProgress?.rawCoords
        : navProgress?.snappedCoords || navProgress?.rawCoords) ||
      r?.line?.coordinates?.[0] ||
      position?.coords;
    if (!coords) return;
    if (!navPuckRef.current) {
      const wrap = document.createElement("div");
      wrap.className = "nav-puck";
      const cone = document.createElement("div");
      cone.className = "nav-puck-cone";
      const arrow = document.createElement("div");
      arrow.className = "nav-puck-arrow";
      cone.append(arrow);
      wrap.append(cone);
      const marker = new maplibregl.Marker({ element: wrap })
        .setLngLat(coords)
        .addTo(m);
      navPuckRef.current = { marker, wrap, cone };
    } else {
      navPuckRef.current.marker.setLngLat(coords);
    }
    navPuckRef.current.wrap.classList.toggle(
      "offroute",
      Boolean(navProgress?.isOffRoute),
    );
    const relBearing = (navProgress?.bearing || 0) - m.getBearing();
    navPuckRef.current.cone.style.transform = `rotate(${Math.round(relBearing)}deg)`;
    if (followCamera) {
      const inPip =
        typeof document !== "undefined" &&
        document.documentElement.classList.contains("wayora-pip-mode");
      m.easeTo({
        center: coords,
        bearing: navProgress?.bearing || 0,
        pitch: inPip ? 48 : 46,
        zoom: inPip ? 17.4 : Math.max(m.getZoom(), 16.8),
        padding: inPip ? { top: 8, right: 8, bottom: 56, left: 8 } : undefined,
        duration: 420,
        easing: (t) => t,
      });
    }
  }, [ready, navActive, navProgress, followCamera, r]);
  useEffect(() => {
    const onPipChanged = (ev) => {
      const m = mapRef.current;
      if (!m || !ready) return;
      m.resize();
      if (ev?.detail?.active && navActive) {
        const coords =
          navProgress?.puckCoords ||
          navProgress?.snappedCoords ||
          navProgress?.rawCoords ||
          position?.coords;
        if (coords) {
          m.easeTo({
            center: coords,
            bearing: navProgress?.bearing || 0,
            pitch: 48,
            zoom: 17.4,
            padding: { top: 8, right: 8, bottom: 56, left: 8 },
            duration: 200,
          });
        }
      } else if (!ev?.detail?.active && navActive) {
        m.easeTo({ padding: { top: 0, right: 0, bottom: 0, left: 0 }, duration: 180 });
      }
    };
    window.addEventListener("wayora:pip-changed", onPipChanged);
    return () => window.removeEventListener("wayora:pip-changed", onPipChanged);
  }, [ready, navActive, navProgress, position]);
  useEffect(() => {
    if (!ready || !r || !mapRef.current) return;
    const m = mapRef.current;
    if (!navActive) fit(m, r, isMobile, mobileBottomPadding);
    const coords = r.line.coordinates;
    const markers = [coords[0], coords.at(-1)].map((p, i) => {
      const element = document.createElement("b");
      element.className = "endpoint";
      element.textContent = i ? "B" : "A";
      return new maplibregl.Marker({ element }).setLngLat(p).addTo(m);
    });
    return () => markers.forEach((x) => x.remove());
  }, [ready, r?.line]);
  useEffect(() => {
    const m = mapRef.current;
    if (!ready || !m || !customVias.length) return;
    const markers = customVias.map((pt, idx) => {
      const el = document.createElement("b");
      el.className = "endpoint";
      el.style.background = "#38bdf8";
      el.style.color = "#08101a";
      el.textContent = `V${idx + 1}`;
      return new maplibregl.Marker({ element: el }).setLngLat(pt).addTo(m);
    });
    return () => markers.forEach((x) => x.remove());
  }, [ready, customVias]);
  useEffect(() => {
    if (!ready) return;
    let cancelled = false;
    const timers = [];
    let idleId = null;
    const frame = requestAnimationFrame(() => {
      if (cancelled) return;
      const strictRoutePlaces =
        poiScope === "none"
          ? []
          : (r?.places || []).filter(
              (p) => filters.includes(p.displayGroup) && p.metres <= corridorWidth,
            );
      measure("visible POIs", strictRoutePlaces.length);

      // Progressive Google-Maps-style zoom detailing:
      // Mobile:
      // - zoom < 14.5: essentials only (support, hospital, transport, clinic, fuel, large), max 80, 0 polygons
      // - zoom 14.5 - 15.4: add landmarks & food, max 180, 0 polygons
      // - zoom >= 15.5: full street-level POIs (max 360) + up to 40 footprints
      // Desktop: full viewport density preserved.
      let mapVisiblePlaces = strictRoutePlaces;
      if (viewBox) {
        if (isMobile) {
          const pad = viewBox.zoom >= 15.5 ? 0.004 : 0.006;
          const pRank = { support: 0, hospital: 1, clinic: 2, transport: 3, fuel: 4, large: 5, landmark: 6, food: 7, retail: 8 };
          const allowedGroups =
            viewBox.zoom < 14.5
              ? new Set(["support", "hospital", "transport", "clinic", "fuel", "large"])
              : viewBox.zoom < 15.5
                ? new Set(["support", "hospital", "transport", "clinic", "fuel", "large", "landmark", "food"])
                : null;
          mapVisiblePlaces = strictRoutePlaces
            .filter(
              (p) =>
                (!allowedGroups || allowedGroups.has(p.displayGroup)) &&
                p.coords[0] >= viewBox.west - pad &&
                p.coords[0] <= viewBox.east + pad &&
                p.coords[1] >= viewBox.south - pad &&
                p.coords[1] <= viewBox.north + pad,
            )
            .sort((a, b) => (pRank[a.displayGroup] ?? 9) - (pRank[b.displayGroup] ?? 9));
          const maxVisible = viewBox.zoom < 14.5 ? 80 : viewBox.zoom < 15.5 ? 180 : 360;
          if (mapVisiblePlaces.length > maxVisible) {
            mapVisiblePlaces = mapVisiblePlaces.slice(0, maxVisible);
          }
        } else if (viewBox.zoom >= 13.8) {
          const pad = 0.008;
          const pRank = { support: 0, hospital: 1, clinic: 2, large: 3, landmark: 4, transport: 5, fuel: 6, food: 7, retail: 8 };
          mapVisiblePlaces = strictRoutePlaces
            .filter(
              (p) =>
                p.coords[0] >= viewBox.west - pad &&
                p.coords[0] <= viewBox.east + pad &&
                p.coords[1] >= viewBox.south - pad &&
                p.coords[1] <= viewBox.north + pad,
            )
            .sort((a, b) => (pRank[a.displayGroup] ?? 9) - (pRank[b.displayGroup] ?? 9));
          if (mapVisiblePlaces.length > 1600) {
            mapVisiblePlaces = mapVisiblePlaces.slice(0, 1600);
          }
        } else if (strictRoutePlaces.length > 260) {
          const priority = [];
          const regular = [];
          for (const p of strictRoutePlaces) {
            if (["support", "hospital", "transport", "clinic", "fuel"].includes(p.group)) {
              priority.push(p);
            } else {
              regular.push(p);
            }
          }
          const slots = Math.max(60, 220 - Math.min(140, priority.length));
          const pSubset =
            priority.length > 140
              ? priority.filter((_, i) => i % Math.ceil(priority.length / 140) === 0)
              : priority;
          const rStep = Math.max(1, Math.ceil(regular.length / slots));
          mapVisiblePlaces = [
            ...pSubset,
            ...regular.filter((_, i) => i % rStep === 0).slice(0, slots),
          ];
        }
      }

      const toPlaceFeature = (p) => ({
        type: "Feature",
        geometry: { type: "Point", coordinates: p.coords },
        properties: {
          group: p.displayGroup,
          id: p.id,
          name: p.p?.name || "",
          icon: PLACE_ICON_BY_GROUP[p.displayGroup],
        },
      });
      const footprintMinZoom = isMobile ? 15.5 : 14.5;
      const maxFootprints = isMobile ? 40 : 180;
      const footprints =
        viewBox && viewBox.zoom < footprintMinZoom
          ? []
          : mapVisiblePlaces
              .filter((p) => ["Polygon", "MultiPolygon"].includes(p.geometry?.type))
              .slice(0, maxFootprints)
              .map((p) => ({
                type: "Feature",
                properties: {
                  id: p.id,
                  color: PLACE_COLOR_BY_GROUP[p.displayGroup],
                },
                geometry: p.geometry,
              }));

      // Only do the 2-stage clear/hydrate when the active route itself changes.
      // During normal panning, update smoothly in place with zero disappearing pins!
      const routeChanged = lastHydratedRouteRef.current !== r;
      lastHydratedRouteRef.current = r;
      const isHeavyBatch = routeChanged && (mapVisiblePlaces.length > 80 || footprints.length > 40);

      if (!isHeavyBatch) {
        mapRef.current?.getSource("footprints")?.setData(fc(footprints));
        mapRef.current?.getSource("places")?.setData(fc(mapVisiblePlaces.map(toPlaceFeature)));
        return;
      }

      const priorityPlaces = mapVisiblePlaces
        .filter((p) => ["support", "hospital", "transport", "clinic", "fuel"].includes(p.group))
        .slice(0, 60);

      // Stage 1: Clear old clutter and show essential safety/transit stops after the route draws
      mapRef.current?.getSource("footprints")?.setData(fc([]));
      mapRef.current?.getSource("places")?.setData(fc(priorityPlaces.map(toPlaceFeature)));

      // Stage 2: Slowly hydrate full corridor places & footprints during idle time
      const t2 = window.setTimeout(() => {
        if (cancelled) return;
        const hydrate = () => {
          if (cancelled) return;
          mapRef.current?.getSource("places")?.setData(fc(mapVisiblePlaces.map(toPlaceFeature)));
          mapRef.current?.getSource("footprints")?.setData(fc(footprints));
        };
        if (typeof window.requestIdleCallback === "function") {
          idleId = window.requestIdleCallback(hydrate, { timeout: 600 });
        } else {
          hydrate();
        }
      }, 280);
      timers.push(t2);
    });
    return () => {
      cancelled = true;
      cancelAnimationFrame(frame);
      timers.forEach((id) => window.clearTimeout(id));
      if (idleId !== null && typeof window.cancelIdleCallback === "function") {
        window.cancelIdleCallback(idleId);
      }
    };
  }, [r, filters, ready, poiScope, corridorWidth, viewBox]);
  useEffect(() => {
    if (!ready) return;
    mapRef.current?.getSource("route-cameras")?.setData(
      fc(
        showCameras
          ? routeCameras.map((c) => ({
              type: "Feature",
              geometry: { type: "Point", coordinates: c.coords },
              properties: { id: c.id, label: c.label },
            }))
          : [],
      ),
    );
  }, [ready, showCameras, routeCameras]);
  const hasRoute = Boolean(r);
  const showViewportLayer = poiScope === "all" || (poiScope === "route" && !hasRoute);

  useEffect(() => {
    const m = mapRef.current;
    if (!ready || !m) return;
    if (!showViewportLayer) return;
    let timer;
    let abort = new AbortController();
    async function loadViewport() {
      const z = m.getZoom();
      if (z < 10.5) {
        setMapPlaces((prev) =>
          prev.filter((p) => ["support", "hospital", "clinic", "transport", "landmark"].includes(p.displayGroup)).slice(0, 200),
        );
        return;
      }
      abort.abort();
      abort = new AbortController();
      const b = m.getBounds();
      // Tighter ~1.6 km radius around screen center when zoomed in so 100% of visible POIs fit without truncation
      const c = m.getCenter();
      const span = z < 12.2 ? 0.028 : z >= 14.0 ? 0.015 : 0.020;
      const west = Math.max(b.getWest(), c.lng - span);
      const east = Math.min(b.getEast(), c.lng + span);
      const south = Math.max(b.getSouth(), c.lat - span);
      const north = Math.min(b.getNorth(), c.lat + span);
      try {
        const bounds = { west, south, east, north };
        // Only query Overpass when zoomed in on street view to save CPU & API quota
        const list = await viewportPlaces(bounds, abort.signal, {
          skipOverpass: isMobile ? z < 14.5 : z < 13.5,
        });
        if (abort.signal.aborted) return;
        const pRank = { support: 0, hospital: 1, clinic: 2, large: 3, landmark: 4, transport: 5, fuel: 6, food: 7, retail: 8 };
        const maxViewportCap = isMobile ? 280 : 2200;
        const scoped =
          z < 12.2
            ? list
                .filter((p) =>
                  ["support", "hospital", "clinic", "transport", "fuel", "large", "landmark"].includes(p.displayGroup),
                )
                .sort((a, b) => (pRank[a.displayGroup] ?? 9) - (pRank[b.displayGroup] ?? 9))
                .slice(0, isMobile ? 120 : 320)
            : list
                .filter(
                  (p) =>
                    p.coords[0] >= west &&
                    p.coords[0] <= east &&
                    p.coords[1] >= south &&
                    p.coords[1] <= north,
                )
                .sort((a, b) => (pRank[a.displayGroup] ?? 9) - (pRank[b.displayGroup] ?? 9))
                .slice(0, maxViewportCap);
        if (scoped.length > 0 || z >= 12.2) {
          setMapPlaces((prev) => {
            const preserved = prev.filter(
              (item) =>
                item.coords?.[0] >= west - 0.005 &&
                item.coords?.[0] <= east + 0.005 &&
                item.coords?.[1] >= south - 0.005 &&
                item.coords?.[1] <= north + 0.005 &&
                (z >= 12.2 ||
                  ["support", "hospital", "clinic", "transport", "fuel", "large", "landmark"].includes(
                    item.displayGroup,
                  )),
            );
            return mergeCatalogPlaces(scoped, preserved).slice(0, maxViewportCap);
          });
        }

        // Also populate sparse areas in view with Google Places (street zoom only on mobile)
        if (!isMobile || z >= 15.0) {
          const sparseGoogle = await discoverGooglePlacesForSparseQuadrants(
            bounds,
            list,
            abort.signal,
          ).catch(() => []);
          if (!abort.signal.aborted && sparseGoogle.length) {
            setMapPlaces((prev) => mergeCatalogPlaces(prev, sparseGoogle).slice(0, maxViewportCap));
          }
        }
      } catch {
        // silent on abort or transient network error
      }
    }
    loadViewport();
    const onMove = () => {
      clearTimeout(timer);
      timer = setTimeout(loadViewport, isMobile ? 650 : 400);
    };
    m.on("moveend", onMove);
    return () => {
      clearTimeout(timer);
      abort.abort();
      m.off("moveend", onMove);
    };
  }, [ready, showViewportLayer]);

  useEffect(() => {
    if (!isNativeMapSupported() || mapRef.current || !showViewportLayer) return undefined;
    const saved = readLastMapView();
    const fallbackCenter =
      (Array.isArray(origin) && origin.length === 2 ? origin : null) ||
      saved?.center ||
      DEFAULT_BLR_CENTER;
    const effectiveBox = viewBox || {
      zoom: saved?.zoom ?? 14.5,
      west: fallbackCenter[0] - 0.025,
      east: fallbackCenter[0] + 0.025,
      south: fallbackCenter[1] - 0.025,
      north: fallbackCenter[1] + 0.025,
    };
    let abort = new AbortController();
    const timer = window.setTimeout(async () => {
      const z = effectiveBox.zoom ?? 14.5;
      if (z < 10.5) {
        setMapPlaces((prev) =>
          prev.filter((p) => ["support", "hospital", "clinic", "transport", "landmark"].includes(p.displayGroup)).slice(0, 200),
        );
        return;
      }
      const cLng = (effectiveBox.west + effectiveBox.east) / 2;
      const cLat = (effectiveBox.south + effectiveBox.north) / 2;
      const span = z < 12.2 ? 0.028 : z >= 14.0 ? 0.016 : 0.022;
      const west = Math.max(effectiveBox.west, cLng - span);
      const east = Math.min(effectiveBox.east, cLng + span);
      const south = Math.max(effectiveBox.south, cLat - span);
      const north = Math.min(effectiveBox.north, cLat + span);
      try {
        const list = await viewportPlaces({ west, south, east, north }, abort.signal, {
          skipOverpass: z < 13.5,
        });
        if (abort.signal.aborted) return;
        const pRank = { support: 0, hospital: 1, clinic: 2, large: 3, landmark: 4, transport: 5, fuel: 6, food: 7, retail: 8 };
        const maxViewportCap = 280;
        const scoped = (
          z < 12.2
            ? list.filter((p) =>
                ["support", "hospital", "clinic", "transport", "fuel", "large", "landmark"].includes(p.displayGroup),
              )
            : list.filter(
                (p) =>
                  p.coords[0] >= west &&
                  p.coords[0] <= east &&
                  p.coords[1] >= south &&
                  p.coords[1] <= north,
              )
        )
          .sort((a, b) => (pRank[a.displayGroup] ?? 9) - (pRank[b.displayGroup] ?? 9))
          .slice(0, z < 12.2 ? 120 : maxViewportCap);
        if (scoped.length > 0 || z >= 12.2) {
          setMapPlaces((prev) => {
            const preserved = prev.filter(
              (item) =>
                item.coords?.[0] >= west - 0.005 &&
                item.coords?.[0] <= east + 0.005 &&
                item.coords?.[1] >= south - 0.005 &&
                item.coords?.[1] <= north + 0.005,
            );
            return mergeCatalogPlaces(scoped, preserved).slice(0, maxViewportCap);
          });
        }
      } catch {
        // silent on abort or transient network error
      }
    }, 120);
    return () => {
      window.clearTimeout(timer);
      abort.abort();
    };
  }, [ready, showViewportLayer, viewBox, origin?.[0], origin?.[1]]);
  useEffect(() => {
    if (!ready) return;
    if (!showViewportLayer) {
      mapRef.current?.getSource("map-places")?.setData(fc([]));
      return;
    }
    const routeIds = new Set((r?.places || []).map((p) => p.id));
    mapRef.current?.getSource("map-places")?.setData(
      fc(
        mapPlaces
          .filter((p) => !routeIds.has(p.id) && filters.includes(p.displayGroup))
          .map((p) => ({
            type: "Feature",
            geometry: { type: "Point", coordinates: p.coords },
            properties: {
              group: p.displayGroup,
              id: p.id,
              name: p.p?.name || "",
              icon: placeGroups.find((g) => g[0] === p.displayGroup)?.[3],
            },
          })),
      ),
    );
  }, [mapPlaces, filters, r, ready, showViewportLayer]);

  useEffect(() => {
    if (!ready || !mapRef.current) return;
    const m = mapRef.current;
    m.getSource("gtraffic")?.setData(
      fc(showTraffic && trafficData?.features ? trafficData.features : []),
    );
  }, [ready, showTraffic, trafficData]);

  useEffect(() => {
    if (!ready || !mapRef.current) return;
    const m = mapRef.current;
    const intel = intelligenceOverlay;
    m.getSource("intel-hazards")?.setData(fc(intel?.hazardFeatures || []));
    m.getSource("intel-flood-zones")?.setData(fc(intel?.floodFeatures || []));
    m.getSource("intel-road-anomalies")?.setData(fc(intel?.roadAnomalyFeatures || []));
    m.getSource("intel-acoustic-segments")?.setData(fc(intel?.acousticFeatures || []));

    // Optional RainViewer past-radar raster overlay
    try {
      const existingLayer = m.getLayer("intel-radar-layer");
      const existingSource = m.getSource("intel-radar-source");
      if (intel?.showRadar && intel?.radarTileUrl) {
        if (existingLayer) m.removeLayer("intel-radar-layer");
        if (existingSource) m.removeSource("intel-radar-source");
        m.addSource("intel-radar-source", {
          type: "raster",
          tiles: [intel.radarTileUrl],
          tileSize: 256,
          minzoom: 2,
          maxzoom: 7,
        });
        m.addLayer(
          {
            id: "intel-radar-layer",
            type: "raster",
            source: "intel-radar-source",
            paint: { "raster-opacity": 0.45 },
          },
          "alternate",
        );
      } else {
        if (existingLayer) m.removeLayer("intel-radar-layer");
        if (existingSource) m.removeSource("intel-radar-source");
      }
    } catch {
      /* ignore transient radar layer swap */
    }
  }, [ready, intelligenceOverlay]);

  const legendPlaces = useMemo(
    () =>
      poiScope === "none"
        ? []
        : poiScope === "all" && r
          ? [
              ...r.places.filter((p) => p.metres <= corridorWidth),
              ...mapPlaces.filter((m) => !r.places.some((rp) => rp.id === m.id)),
            ]
          : r
            ? r.places.filter((p) => p.metres <= corridorWidth)
            : mapPlaces,
    [poiScope, r, corridorWidth, mapPlaces],
  );

  useEffect(() => {
    if (!ready || !mapRef.current) return;
    mapRef.current.resize();
  }, [ready, isMobile, mobileBottomPadding, navActive]);

  useEffect(() => {
    if (!onAtlasApi) return;
    onAtlasApi({
      ready,
      fitRoute: () => {
        if (isNativeMapSupported() && r?.line?.coordinates?.length >= 2) {
          let w = 180, s = 90, e = -180, n = -90;
          for (const [lng, lat] of r.line.coordinates) {
            if (lng < w) w = lng;
            if (lng > e) e = lng;
            if (lat < s) s = lat;
            if (lat > n) n = lat;
          }
          fitNativeMapBounds(w, s, e, n, { left: 42, top: 135, right: 42, bottom: 230 });
          return;
        }
        fit(mapRef.current, r, isMobile, mobileBottomPadding);
      },
      flyTo: (coords, zoom = 15) => {
        if (isNativeMapSupported() && Array.isArray(coords) && coords.length === 2) {
          pushNativeMapCamera({ lng: coords[0], lat: coords[1], zoom, animate: true });
          return;
        }
        mapRef.current?.flyTo({ center: coords, zoom });
      },
      getCenter: () => {
        const c = mapRef.current?.getCenter?.();
        if (c) return c.toArray();
        if (position?.coords?.length === 2) return position.coords;
        if (origin?.length === 2) return origin;
        return readLastMapView()?.center || null;
      },
      hasOpenPopup: () => Boolean(popup.current?.isOpen?.()),
      closeOpenPopup: () => {
        if (popup.current?.isOpen?.()) {
          popup.current.remove();
          return true;
        }
        return false;
      },
      isWeatherOpen: () => Boolean(weatherCardOpen),
      closeWeather: () => setWeatherCardOpen(false),
      toggleWeather: () => setWeatherCardOpen((v) => !v),
      legendPlaces,
      pulse,
      activitySection,
    });
  }, [
    onAtlasApi,
    ready,
    r,
    isMobile,
    mobileBottomPadding,
    weatherCardOpen,
    legendPlaces,
    pulse,
    activitySection,
  ]);

  return (
    <div className={`atlas ${isMobile ? "mobile" : ""}`}>
      <div
        ref={el}
        className="canvas"
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === "Escape") popup.current?.remove();
        }}
      />
      {community.picking && !navActive && (
        <div className="pick-hint" role="status">
          Tap the street condition on the map.
        </div>
      )}
      {pickingVia && !navActive && (
        <div className="pick-hint" role="status">
          Tap any preferred street or junction on the map to route through it.
        </div>
      )}
      {mapPickMode && !navActive && (
        <div className="pick-hint interactive" role="status">
          <span>
            Tap map to set{" "}
            <strong>{mapPickMode === "from" ? "Starting point (A)" : "Destination (B)"}</strong>
          </span>
          <span className="pick-hint-btns">
            <button
              type="button"
              aria-pressed={mapPickMode === "from"}
              onClick={() => onChangeMapPickMode?.("from")}
            >
              Start (A)
            </button>
            <button
              type="button"
              aria-pressed={mapPickMode === "to"}
              onClick={() => onChangeMapPickMode?.("to")}
            >
              Dest (B)
            </button>
            <button type="button" onClick={() => onChangeMapPickMode?.(null)}>
              Done
            </button>
          </span>
        </div>
      )}
      {(!navActive || !navFullscreen) && (
        <div className="atlas-topbar">
          <div className="atlas-topbar-group right">
            <StreetActivity
              mode={activityMode}
              setMode={setActivityMode}
              section={activitySection}
              pulse={pulse}
              hasRoute={!!r}
              user={user}
              login={login}
            />

            <div ref={layersRef} className="map-filters" data-open={layersOpen}>
              <button
                type="button"
                className="map-filters-trigger"
                aria-expanded={layersOpen}
                onClick={() => {
                  setWeatherCardOpen(false);
                  setLayersOpen((v) => !v);
                }}
              >
                <Layers size={14} aria-hidden="true" />
                <span>Layers &amp; Legend</span>
                {(filters.length < placeGroups.length ||
                  showIntelPanel ||
                  showTraffic ||
                  intelligenceOverlay?.acousticActive) && (
                  <small className="map-filters-badge">
                    {filters.length}/{placeGroups.length}
                  </small>
                )}
              </button>

              {layersOpen && (
                <div
                  className="map-filters-menu"
                  role="dialog"
                  aria-label="Map layers, tools and legend"
                >
                  <div className="map-popover-head">
                    <div>
                      <strong>Map Layers &amp; Legend</strong>
                      <small>Places, activity, actions &amp; route key</small>
                    </div>
                    <button
                      type="button"
                      className="map-popover-close"
                      aria-label="Close map layers menu"
                      onClick={() => setLayersOpen(false)}
                    >
                      <X size={14} />
                    </button>
                  </div>

                  <div className="map-seg-tabs cols-4" role="tablist" aria-label="Layers menu sections">
                    <button
                      type="button"
                      role="tab"
                      aria-selected={layersTab === "layers"}
                      onClick={() => setLayersTab("layers")}
                    >
                      Layers
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={layersTab === "activity"}
                      onClick={() => setLayersTab("activity")}
                    >
                      Activity
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={layersTab === "actions"}
                      onClick={() => setLayersTab("actions")}
                    >
                      Actions
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={layersTab === "legend"}
                      onClick={() => setLayersTab("legend")}
                    >
                      Legend
                    </button>
                  </div>

                  {layersTab === "layers" && (
                    <div className="map-menu-tab-body">
                      <div className="map-menu-section">
                        <div className="map-menu-row-head">
                          <span className="map-menu-heading">3D Map &amp; Graphics</span>
                          <small className="map-menu-count">{mapGfx.enable3dBuildings ? "3D on" : "2D fast"}</small>
                        </div>
                        <div className="poi-scope-bar compact" role="group" aria-label="3D map controls">
                          <button
                            type="button"
                            aria-pressed={mapGfx.enable3dBuildings}
                            onClick={() => {
                              const curr = loadFeatureSettings();
                              saveFeatureSettings({ ...curr, enable3dBuildings: !mapGfx.enable3dBuildings });
                            }}
                          >
                            {mapGfx.enable3dBuildings ? "3D Buildings: On" : "3D Buildings: Off"}
                          </button>
                          <button
                            type="button"
                            aria-pressed={mapGfx.enableMapTilt}
                            onClick={() => {
                              const curr = loadFeatureSettings();
                              saveFeatureSettings({ ...curr, enableMapTilt: !mapGfx.enableMapTilt });
                            }}
                          >
                            {mapGfx.enableMapTilt ? "3D Tilt: On" : "3D Tilt: Off"}
                          </button>
                        </div>
                      </div>
                      <div className="map-menu-section">
                        <div className="map-menu-row-head">
                          <span className="map-menu-heading">Place visibility</span>
                          <small className="map-menu-count">{legendPlaces.length} visible</small>
                        </div>
                        <div
                          className="poi-scope-bar compact"
                          role="group"
                          aria-label="Map elements visibility"
                        >
                          {[
                            ["all", "All on map"],
                            ["route", `Route · ${corridorWidth} m`],
                            ["none", "Hide all"],
                          ].map(([value, label]) => (
                            <button
                              key={value}
                              type="button"
                              aria-pressed={poiScope === value}
                              onClick={() => setPoiScope(value)}
                            >
                              {label}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="map-menu-section">
                        <div className="map-menu-row-head">
                          <span className="map-menu-heading">Place categories</span>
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
                        <div className="map-menu-cat-grid">
                          {placeGroups.map(([id, label, color, icon]) => {
                            const count = legendPlaces.filter((p) => p.displayGroup === id).length;
                            const checked = filters.includes(id);
                            return (
                              <label
                                key={id}
                                className={`map-cat-row ${checked ? "checked" : ""}`}
                              >
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={() =>
                                    filter(
                                      checked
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
                                <small>{count}</small>
                              </label>
                            );
                          })}
                        </div>
                      </div>

                      <div className="map-menu-section compact-last">
                        <label className={`map-cat-row community-full ${community.visible ? "checked" : ""}`}>
                          <input
                            type="checkbox"
                            checked={community.visible}
                            onChange={(e) => community.toggle(e.target.checked)}
                          />
                          <ShieldAlert size={13} aria-hidden="true" className="map-community-ico" />
                          <span className="cat-name">Community street reports</span>
                          <small>{community.reports.length}</small>
                        </label>
                      </div>
                    </div>
                  )}

                  {layersTab === "activity" && (
                    <div className="map-menu-tab-body">
                      <div className="map-menu-section">
                        <span className="map-menu-heading">Street Activity Shading</span>
                        <div
                          className="poi-scope-bar compact"
                          role="group"
                          aria-label="Street activity overlay mode"
                        >
                          {[
                            ["off", "Off"],
                            ["live", "Live Pulse"],
                            ["typical", "Typical"],
                          ].map(([value, label]) => (
                            <button
                              key={value}
                              type="button"
                              aria-pressed={activityMode === value}
                              onClick={() => setActivityMode(value)}
                            >
                              {label}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="map-menu-section compact-last">
                        <span className="map-menu-heading">Live Intelligence Signals</span>
                        <div className="map-overlay-list">
                          {onToggleIntelPanel && (
                            <button
                              type="button"
                              className={`map-overlay-row ${showIntelPanel ? "active" : ""}`}
                              aria-pressed={showIntelPanel}
                              onClick={onToggleIntelPanel}
                            >
                              <ShieldAlert size={14} aria-hidden="true" />
                              <div>
                                <strong>Hazard &amp; Flood Intel</strong>
                                <span>Hazards, flood screening &amp; anomalies</span>
                              </div>
                              <small>{showIntelPanel ? "Open" : "Off"}</small>
                            </button>
                          )}
                          {onToggleAcousticPanel && (
                            <button
                              type="button"
                              className={`map-overlay-row ${showAcousticPanel || intelligenceOverlay?.acousticActive ? "active" : ""}`}
                              aria-pressed={Boolean(showAcousticPanel || intelligenceOverlay?.acousticActive)}
                              onClick={onToggleAcousticPanel}
                            >
                              <Volume2 size={14} aria-hidden="true" />
                              <div>
                                <strong>Acoustic Soundscape</strong>
                                <span>Traffic noise &amp; calm corridor profile</span>
                              </div>
                              <small>{intelligenceOverlay?.acousticActive ? "Active" : showAcousticPanel ? "Open" : "Off"}</small>
                            </button>
                          )}
                          {onToggleTraffic && (
                            <button
                              type="button"
                              className={`map-overlay-row ${showTraffic ? "active" : ""} ${trafficError ? "warn" : ""}`}
                              aria-pressed={showTraffic}
                              disabled={!r}
                              onClick={onToggleTraffic}
                            >
                              <Navigation size={14} aria-hidden="true" />
                              <div>
                                <strong>Live Route Traffic</strong>
                                <span>{!r ? "Plan a route first" : "Real-time congestion coloring"}</span>
                              </div>
                              <small>
                                {trafficLoading
                                  ? "Loading…"
                                  : showTraffic && trafficError
                                    ? /100\/day|quota/i.test(trafficError)
                                      ? "Quota"
                                      : "N/A"
                                    : showTraffic && trafficData
                                      ? `+${trafficData.delayMin}m`
                                      : showTraffic
                                        ? "On"
                                        : "Off"}
                              </small>
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  )}

                  {layersTab === "actions" && (
                    <div className="map-menu-tab-body">
                      <div className="map-menu-section compact-last">
                        <span className="map-menu-heading">Map &amp; Route Actions</span>
                        <div className="map-actions-column">
                          <button
                            type="button"
                            className="map-action-row"
                            disabled={!ready || !r}
                            onClick={() => {
                              fit(mapRef.current, r);
                              setLayersOpen(false);
                            }}
                          >
                            <Maximize2 size={14} aria-hidden="true" />
                            <div>
                              <strong>Fit Route to Map</strong>
                              <span>{!r ? "Plan a route first" : "Frame full corridor bounds"}</span>
                            </div>
                          </button>

                          <button
                            type="button"
                            className="map-action-row"
                            disabled={!ready || !origin}
                            onClick={() => {
                              mapRef.current.flyTo({ center: origin, zoom: 15 });
                              setLayersOpen(false);
                            }}
                          >
                            <Crosshair size={14} aria-hidden="true" />
                            <div>
                              <strong>Center on Start</strong>
                              <span>{!origin ? "No origin set yet" : "Recenter camera at origin"}</span>
                            </div>
                          </button>

                          <button
                            type="button"
                            className="map-action-row"
                            disabled={!ready}
                            onClick={() => {
                              changeOrigin(mapRef.current.getCenter().toArray());
                              setLayersOpen(false);
                            }}
                          >
                            <MapPin size={14} aria-hidden="true" />
                            <div>
                              <strong>Use Map Centre as Start</strong>
                              <span>Anchor trip origin to current crosshair</span>
                            </div>
                          </button>

                          {onTogglePickVia && (
                            <button
                              type="button"
                              className={`map-action-row ${pickingVia ? "active" : ""}`}
                              disabled={!ready || !r}
                              aria-pressed={pickingVia}
                              onClick={() => {
                                onTogglePickVia();
                                setLayersOpen(false);
                              }}
                            >
                              <Route size={14} aria-hidden="true" />
                              <div>
                                <strong>{pickingVia ? "Cancel Road Pick" : "Prefer Road Waypoint"}</strong>
                                <span>{!r ? "Plan a route first" : "Pin a street or junction to route via"}</span>
                              </div>
                              {pickingVia && <small>Picking</small>}
                            </button>
                          )}

                          {onOpenCctv && (
                            <button
                              type="button"
                              className="map-action-row"
                              disabled={!ready || !r}
                              onClick={() => {
                                onOpenCctv();
                                setLayersOpen(false);
                              }}
                            >
                              <Camera size={14} aria-hidden="true" />
                              <div>
                                <strong>Inspect CCTV Spots</strong>
                                <span>{!r ? "Plan a route first" : "View corridor camera coverage"}</span>
                              </div>
                            </button>
                          )}

                          {customVias.length > 0 && onClearVias && (
                            <button
                              type="button"
                              className="map-action-row"
                              disabled={!ready}
                              onClick={onClearVias}
                            >
                              <X size={14} aria-hidden="true" />
                              <div>
                                <strong>Clear Preferred Vias</strong>
                                <span>Remove custom via stops</span>
                              </div>
                              <small>{customVias.length}</small>
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  )}

                  {layersTab === "legend" && (
                    <div className="map-menu-tab-body map-legend-panel">
                      <div className="map-menu-section">
                        <span className="map-menu-heading">Routes &amp; Transit</span>
                        <div className="map-legend-grid">
                          <div className="map-legend-item">
                            <span
                              className="legend-line"
                              style={{ background: isLightTheme ? "#16a34a" : "#c5f36a" }}
                            />
                            <span>Selected / Bus route</span>
                          </div>
                          <div className="map-legend-item">
                            <span
                              className="legend-line"
                              style={{ background: isLightTheme ? "#e11d48" : "#ed938a" }}
                            />
                            <span>Alternative route</span>
                          </div>
                          <div className="map-legend-item">
                            <span className="legend-line dotted" />
                            <span>Walk transfer leg</span>
                          </div>
                          <div className="map-legend-item">
                            <span
                              className="legend-line"
                              style={{ background: "#a855f7" }}
                            />
                            <span>Namma Metro corridor</span>
                          </div>
                        </div>
                      </div>

                      <div className="map-menu-section">
                        <span className="map-menu-heading">Street Activity Shading</span>
                        <div className="map-legend-ramps">
                          <div>
                            <small>Typical business hours (IST)</small>
                            <div className="legend-gradient-bar typical" />
                            <div className="legend-gradient-labels">
                              <span>Quiet</span>
                              <span>Low</span>
                              <span>Moderate</span>
                              <span>High</span>
                            </div>
                          </div>
                          <div>
                            <small>Live street pulse (30m)</small>
                            <div className="legend-gradient-bar live" />
                            <div className="legend-gradient-labels">
                              <span>Few people</span>
                              <span>Some</span>
                              <span>Busy</span>
                            </div>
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
              )}
            </div>

            <button
              type="button"
              className={`map-traffic-btn ${weatherCardOpen ? "active" : ""}`}
              aria-pressed={weatherCardOpen}
              disabled={!ready || weatherLoading}
              onClick={toggleWeatherCard}
              title={routeWeather ? "Open route weather forecast" : "Load weather near the map centre"}
            >
              {visibleWeather?.precipProbPct >= 40 ? (
                <CloudRain size={13} />
              ) : (
                <CloudSun size={13} />
              )}
              {weatherLoading
                ? "Weather…"
                : visibleWeather?.temperatureC != null
                  ? `${visibleWeather.temperatureC}°C`
                  : "Weather"}
            </button>

            {onSos && (
              <button
                type="button"
                className="map-sos-btn"
                onClick={onSos}
                title="Trigger SOS & live Guardian feed"
              >
                SOS
              </button>
            )}
          </div>
        </div>
      )}
      {!navActive && (
        <button
          type="button"
          className="map-recenter-btn"
          title="Recenter map to your location"
          aria-label="Recenter map to your location"
          onClick={() => {
            if (position?.coords) {
              if (isNativeMapSupported()) {
                pushNativeMapCamera({
                  lng: position.coords[0],
                  lat: position.coords[1],
                  zoom: 15.8,
                  animate: true,
                });
              } else if (mapRef.current) {
                mapRef.current.easeTo({
                  center: position.coords,
                  zoom: Math.max(mapRef.current.getZoom(), 15.5),
                  duration: 450,
                });
              }
            }
            onRecenter?.();
          }}
        >
          <LocateFixed size={16} aria-hidden="true" />
        </button>
      )}
      {isNativeMapSupported() && !navFullscreen && (
        <div
          className="native-zoom-compass-ctrl"
          role="group"
          aria-label="Map zoom and compass controls"
        >
          <button
            type="button"
            aria-label="Zoom in"
            title="Zoom in"
            onClick={() => window.WayoraNative?.zoomNativeMapBy?.(1)}
          >
            <span aria-hidden="true">+</span>
          </button>
          <button
            type="button"
            aria-label="Zoom out"
            title="Zoom out"
            onClick={() => window.WayoraNative?.zoomNativeMapBy?.(-1)}
          >
            <span aria-hidden="true">−</span>
          </button>
          <button
            type="button"
            aria-label="Reset bearing to north"
            title="Reset north"
            onClick={() => {
              window.WayoraNative?.resetNativeMapNorth?.();
              setNativeBearing(0);
            }}
          >
            <svg
              width="20"
              height="20"
              viewBox="0 0 24 24"
              aria-hidden="true"
              style={{
                transform: `rotate(${-nativeBearing}deg)`,
                transition: "transform 180ms ease-out",
              }}
            >
              <polygon points="12,3 15.8,12 8.2,12" fill="currentColor" opacity="0.92" />
              <polygon points="12,21 15.8,12 8.2,12" fill="currentColor" opacity="0.30" />
            </svg>
          </button>
        </div>
      )}
      {navActive && onToggleNavFullscreen && (
        <button
          type="button"
          className="map-recenter-btn"
          style={{ top: "calc(max(var(--safe-top, 0px), env(safe-area-inset-top, 0px)) + 152px)" }}
          title={navFullscreen ? "Show controls & menu" : "Enter fullscreen navigation"}
          aria-label={navFullscreen ? "Exit fullscreen navigation" : "Enter fullscreen navigation"}
          onClick={() => onToggleNavFullscreen()}
        >
          {navFullscreen ? <Minimize2 size={16} aria-hidden="true" /> : <Maximize2 size={16} aria-hidden="true" />}
        </button>
      )}
      {!navActive && !isMobile && r && onTogglePickVia && (
        <button
          type="button"
          className={`map-recenter-btn map-prefer-route-btn ${pickingVia ? "active" : ""}`}
          aria-pressed={pickingVia}
          title={pickingVia ? "Cancel road pick" : "Prefer route — click any road on map"}
          aria-label={pickingVia ? "Cancel road pick" : "Prefer route"}
          onClick={() => onTogglePickVia()}
        >
          <Route size={16} aria-hidden="true" />
        </button>
      )}
      {navActive && navChildren}
      {weatherCardOpen && (
        <div className="map-weather-popover" role="dialog" aria-label="Weather forecast">
          <div className="intel-layers-head">
            <div>
              <strong>{routeWeather ? "Route Weather Forecast" : "Weather Near Map Centre"}</strong>
              <small>
                {routeWeather ? "Passing " : "Forecast "}
                {visibleWeather?.passMs || visibleWeather?.timeIso
                  ? new Date(visibleWeather.passMs || visibleWeather.timeIso).toLocaleTimeString([], {
                  hour: "numeric",
                  minute: "2-digit",
                  })
                  : "Current hour"}{" "}
                IST · {visibleWeather?.source || "WeatherAPI.com"}
              </small>
            </div>
            <button
              type="button"
              className="intel-icon-btn"
              aria-label="Close weather card"
              onClick={() => setWeatherCardOpen(false)}
            >
              <X size={14} />
            </button>
          </div>
          {!isSignedIn && (
            <div className="intel-empty-state">
              Sign in to view live hyperlocal weather &amp; rain forecasts.
            </div>
          )}
          {isSignedIn && weatherLoading && <div className="intel-empty-state">Loading local weather forecast…</div>}
          {isSignedIn && weatherError && <div className="intel-empty-state" role="alert">{weatherError}</div>}
          {isSignedIn && visibleWeather && <div className="intel-detail-grid">
            <div>
              <small>Condition</small>
              <strong>{visibleWeather.condition}</strong>
            </div>
            <div>
              <small>Temperature</small>
              <strong>
                {visibleWeather.temperatureC != null
                  ? `${visibleWeather.temperatureC}°C`
                  : "—"}
                {visibleWeather.feelsLikeC != null
                  ? ` (Feels ${visibleWeather.feelsLikeC}°C)`
                  : ""}
              </strong>
            </div>
            <div>
              <small>Rain Chance</small>
              <strong>
                {visibleWeather.precipProbPct == null
                  ? "Unavailable"
                  : visibleWeather.precipProbPct === 0 &&
                      visibleWeather.precipitationMm === 0
                    ? `0% now${visibleWeather.next3hProbPct > 0 ? ` · ${visibleWeather.next3hProbPct}% next 3h` : visibleWeather.dailyMaxProbPct > 0 ? ` · ${visibleWeather.dailyMaxProbPct}% today` : " (Dry)"}`
                    : `${visibleWeather.precipProbPct}% (${Number(visibleWeather.precipitationMm || 0).toFixed(1)} mm/h)`}
              </strong>
            </div>
            <div>
              <small>Wind Speed</small>
              <strong>
                <Wind size={11} style={{ verticalAlign: "middle", marginRight: 4 }} />
                {visibleWeather.windKmh != null
                  ? `${visibleWeather.windKmh} km/h`
                  : "—"}
              </strong>
            </div>
          </div>}
        </div>
      )}
      {veilVisible && isMobile && !error && (
        <div
          className="wavy-route-loader"
          role="status"
          aria-label="Opening map"
          style={{
            position: "absolute",
            inset: 0,
            zIndex: 45,
            opacity: veilFading ? 0 : 1,
            transition: "opacity 320ms cubic-bezier(0.22, 1, 0.36, 1)",
            pointerEvents: veilFading ? "none" : "auto",
          }}
        >
          <div className="wavy-route-loader-ring" aria-hidden="true" />
          <div className="wavy-route-loader-mascot">
            <WavyDropMascot size={74} state="routing" fullBody withHalo />
          </div>
        </div>
      )}
      {error && (
        <div className="mapnotice" role="alert">
          {error} <button onClick={() => retry((n) => n + 1)}>Retry map</button>
        </div>
      )}
    </div>
  );
}
