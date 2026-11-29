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
import React, { useRef, useEffect, useState } from "react";
import * as maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { mapStyle } from "./style";

import workerURL from "maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url";
maplibregl.setWorkerUrl(workerURL);
const fc = (features) => ({ type: "FeatureCollection", features });
function fit(map, r) {
  if (!map || !r) return;
  const b = new maplibregl.LngLatBounds();
  for (const p of r.line.coordinates) b.extend(p);
  map.fitBounds(b, { padding: 55, maxZoom: 16, duration: 350 });
}
export default function Atlas({
  routes,
  selected,
  choose,
  filters,
  onPlace,
  origin,
  alternatives,
  sections,
  user,
  login,
  filter,
  position,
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
}) {
  const el = useRef(null),
    mapRef = useRef(null),
    latest = useRef(null);
  const [activityMode, setActivityMode] = useState("typical"),
    [activitySection, selectActivity] = useState(null);
  const [poiScope, setPoiScope] = useState("route");
  const [mapPlaces, setMapPlaces] = useState([]);
  const pulse = usePulse(activityMode === "live", sections);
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
  };
  const popup = useRef(null),
    livePopup = useRef(null);
  const [ready, setReady] = useState(false),
    [error, fail] = useState(""),
    [attempt, retry] = useState(0);
  useEffect(() => {
    const abort = new AbortController();
    let map, resize;
    const started = performance.now();
    setReady(false);
    fail("");
    (async () => {
      try {
        const style = await mapStyle(abort.signal);
        if (abort.signal.aborted) return;
        map = new maplibregl.Map({
          container: el.current,
          style,
          center: [77.595, 12.974],
          zoom: 13,
          maxBounds: [
            [67.5, 6.0],
            [98.0, 37.5],
          ],
          attributionControl: false,
        });
        mapRef.current = map;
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
          }
        });
        map.addControl(new maplibregl.NavigationControl());
        map.addControl(new maplibregl.FullscreenControl());
        map.addControl(
          new maplibregl.AttributionControl({
            compact: false,
            customAttribution:
              '<a href="https://www.geoapify.com/">Geoapify</a> · <a href="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors</a>',
          }),
        );
        resize = new ResizeObserver(() => map.resize());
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
            "chosen",
            "places",
            "footprints",
            "segment",
            "accuracy",
            "route-cameras",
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
              "circle-radius": ["case", ["has", "point_count"], 11, 5],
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
          for (const [id, source, color, width, opacity] of [
            ["alternate", "other", "#ed938a", 5, 0.8],
            ["casing", "chosen", "#20352a", 11, 0.95],
            ["active", "chosen", "#c5f36a", 5, 1],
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
            id: "points",
            type: "circle",
            source: "places",
            paint: {
              "circle-radius": ["case", ["has", "point_count"], 13, 6],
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
              minzoom: 15,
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
            minzoom: 14,
            filter: ["!", ["has", "point_count"]],
            layout: {
              "text-field": ["get", "icon"],
              "text-size": 10,
              "text-allow-overlap": true,
            },
            paint: { "text-color": "#111a1a" },
          });
          map.on("click", async (e) => {
            if (
              latest.current.community.picking ||
              latest.current.pickingVia ||
              e.originalEvent.target.closest?.(".maplibregl-popup")
            )
              return;
            const f = map.queryRenderedFeatures(e.point, {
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
            button.textContent = "View full details";
            button.className = "secondary";
            button.onclick = () => {
              if (isRoutePoi) latest.current.onPlace(p.id);
              popup.current?.remove();
            };
            content.append(
              title,
              info,
              hours,
              kitHost,
              ...(isRoutePoi ? [button] : []),
            );
            popup.current = new maplibregl.Popup({ maxWidth: "300px" })
              .setLngLat(p.coords)
              .setDOMContent(content)
              .addTo(map);
            if (!g && p.p?.name) {
              const gAbort = new AbortController();
              popup.current.on("close", () => gAbort.abort());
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
                    return;
                  }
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
              "circle-radius": 8,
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
            const f = map.queryRenderedFeatures(event.point, {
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
                  "line-width": 7,
                  "line-opacity": 0.92,
                  "line-offset": 7,
                },
              },
              "points",
            );
          }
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
  }, [attempt]);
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
  useEffect(() => {
    selectActivity(null);
    popup.current?.remove();
  }, [activityMode, selected]);
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map) return;
    const rows = new Map(pulse.rows.map((r) => [r.segment, r]));
    const typicalColors = {
      "Incomplete information": "#697988",
      "Quiet stretch (no open shops)": "#ef4444",
      "Fewer listed business activity indicators": "#f59e0b",
      "Moderate listed business activity": "#38bdf8",
      "More listed business activity": "#39e75f",
    };
    for (const [mode, id] of [
      ["live", "live-pulse"],
      ["typical", "typical-activity"],
    ]) {
      map.getSource(id)?.setData(
        fc(
          activityMode !== mode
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
  }, [activityMode, sections, pulse.rows, ready]);
  const r = routes.find((x) => x.id === selected);
  latest.current.route = r;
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
    const el = document.createElement("button");
    el.className = "you-here";
    el.textContent = "● You are here";
    el.onclick = () => m.easeTo({ center: position.coords, zoom: 16 });
    const marker = new maplibregl.Marker({ element: el })
      .setLngLat(position.coords)
      .addTo(m);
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
    if (!r) m.easeTo({ center: position.coords });
    return () => {
      marker.remove();
      m.getSource("accuracy")?.setData(fc([]));
    };
  }, [ready, position]);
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
    for (const [id, list] of [
      ["chosen", r ? [r] : []],
      ["other", alternatives ? routes.filter((x) => x !== r) : []],
    ])
      m.getSource(id)?.setData(
        fc(
          list.map((x) => ({
            type: "Feature",
            geometry: x.line,
            properties: { id: x.id },
          })),
        ),
      );
  }, [ready, r, routes, alternatives]);
  useEffect(() => {
    if (!ready || !r || !mapRef.current) return;
    const m = mapRef.current;
    fit(m, r);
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
    const frame = requestAnimationFrame(() => {
      const strictRoutePlaces =
        poiScope === "none"
          ? []
          : (r?.places || []).filter(
              (p) => filters.includes(p.displayGroup) && p.metres <= corridorWidth,
            );
      measure("visible POIs", strictRoutePlaces.length);
      const footprints = strictRoutePlaces
        .filter((p) => ["Polygon", "MultiPolygon"].includes(p.geometry?.type))
        .map((p) => ({
          type: "Feature",
          properties: {
            id: p.id,
            color: placeGroups.find((g) => g[0] === p.displayGroup)?.[2],
          },
          geometry: p.geometry,
        }));
      mapRef.current?.getSource("footprints")?.setData(fc(footprints));
      mapRef.current?.getSource("places")?.setData(
        fc(
          strictRoutePlaces.map((p) => ({
            type: "Feature",
            geometry: { type: "Point", coordinates: p.coords },
            properties: {
              group: p.displayGroup,
              id: p.id,
              icon: placeGroups.find((g) => g[0] === p.displayGroup)?.[3],
            },
          })),
        ),
      );
    });
    return () => cancelAnimationFrame(frame);
  }, [r, filters, ready, poiScope, corridorWidth]);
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
      if (m.getZoom() < 12.5) {
        setMapPlaces([]);
        return;
      }
      abort.abort();
      abort = new AbortController();
      const b = m.getBounds();
      // Only fetch/display within the user's current visible view (clamped to ~5.5 km span)
      const c = m.getCenter();
      const west = Math.max(b.getWest(), c.lng - 0.025);
      const east = Math.min(b.getEast(), c.lng + 0.025);
      const south = Math.max(b.getSouth(), c.lat - 0.025);
      const north = Math.min(b.getNorth(), c.lat + 0.025);
      try {
        const bounds = { west, south, east, north };
        const list = await viewportPlaces(bounds, abort.signal);
        if (abort.signal.aborted) return;
        // Replace with current viewport only — erasing off-screen places left behind
        setMapPlaces(list);

        // Also populate sparse areas in view with Google Places
        const sparseGoogle = await discoverGooglePlacesForSparseQuadrants(
          bounds,
          list,
          abort.signal,
        ).catch(() => []);
        if (!abort.signal.aborted && sparseGoogle.length) {
          setMapPlaces((prev) => {
            const byId = new Map(prev.map((item) => [item.id, item]));
            for (const item of sparseGoogle) byId.set(item.id, item);
            return [...byId.values()];
          });
        }
      } catch {
        // silent on abort or transient network error
      }
    }
    loadViewport();
    const onMove = () => {
      clearTimeout(timer);
      timer = setTimeout(loadViewport, 400);
    };
    m.on("moveend", onMove);
    return () => {
      clearTimeout(timer);
      abort.abort();
      m.off("moveend", onMove);
    };
  }, [ready, showViewportLayer]);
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
              icon: placeGroups.find((g) => g[0] === p.displayGroup)?.[3],
            },
          })),
      ),
    );
  }, [mapPlaces, filters, r, ready, showViewportLayer]);

  const legendPlaces =
    poiScope === "none"
      ? []
      : poiScope === "all" && r
        ? [
            ...r.places.filter((p) => p.metres <= corridorWidth),
            ...mapPlaces.filter((m) => !r.places.some((rp) => rp.id === m.id)),
          ]
        : r
          ? r.places.filter((p) => p.metres <= corridorWidth)
          : mapPlaces;
  return (
    <div className="atlas">
      <div
        ref={el}
        className="canvas"
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === "Escape") popup.current?.remove();
        }}
      />
      {community.picking && (
        <div className="pick-hint" role="status">
          Click the street condition on the map.
        </div>
      )}
      {pickingVia && (
        <div className="pick-hint" role="status">
          Click any preferred street or junction on the map to route through it.
        </div>
      )}
      <details className="map-filters">
        <summary>Map layers & legend</summary>
        <div>
          <button onClick={() => filter(placeGroups.map((g) => g[0]))}>
            All places · {legendPlaces.length}
          </button>
          {placeGroups.map(([id, label, color, icon]) => (
            <label key={id}>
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
              <span style={{ color }}>{icon}</span> {label} ·{" "}
              {legendPlaces.filter((p) => p.displayGroup === id).length}
            </label>
          ))}
          <label>
            <input
              type="checkbox"
              checked={community.visible}
              onChange={(e) => community.toggle(e.target.checked)}
            />{" "}
            Community reports · {community.reports.length}
          </label>
          <small>Selected route · lime</small>
        </div>
      </details>
      <div
        className="poi-scope-bar"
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
      <StreetActivity
        mode={activityMode}
        setMode={setActivityMode}
        section={activitySection}
        pulse={pulse}
        hasRoute={!!r}
        user={user}
        login={login}
      />
      <div className="maptools">
        <button
          disabled={!ready}
          onClick={() => changeOrigin(mapRef.current.getCenter().toArray())}
        >
          Use map centre as start
        </button>
        <button
          disabled={!ready || !origin}
          onClick={() => mapRef.current.flyTo({ center: origin, zoom: 15 })}
        >
          Center on start
        </button>
        <button disabled={!ready || !r} onClick={() => fit(mapRef.current, r)}>
          Fit route
        </button>
        {onOpenCctv && (
          <button disabled={!ready || !r} onClick={onOpenCctv}>
            CCTV spots
          </button>
        )}
        {onTogglePickVia && (
          <button
            disabled={!ready || !r}
            aria-pressed={pickingVia}
            onClick={onTogglePickVia}
          >
            {pickingVia ? "Cancel road pick" : "Prefer road"}
          </button>
        )}
        {customVias.length > 0 && onClearVias && (
          <button disabled={!ready} onClick={onClearVias}>
            Clear via ({customVias.length})
          </button>
        )}
      </div>
      {error && (
        <div className="mapnotice" role="alert">
          {error} <button onClick={() => retry((n) => n + 1)}>Retry map</button>
        </div>
      )}
    </div>
  );
}
