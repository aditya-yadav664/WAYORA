import { measure } from "./requests";
import React, { useRef, useEffect, useState } from "react";
import * as maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { mapStyle } from "./style";
import { groups } from "./config";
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
  community,
}) {
  const el = useRef(null),
    mapRef = useRef(null),
    latest = useRef(null);
  latest.current = { onPlace, choose, community };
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
          attributionControl: false,
        });
        mapRef.current = map;
        map.on("click", (event) => {
          const c = latest.current.community;
          if (c.picking) {
            c.mark([event.lngLat.wrap().lng, event.lngLat.lat]);
            c.pick(false);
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
          for (const id of ["other", "chosen", "places"])
            map.addSource(id, {
              type: "geojson",
              data: fc([]),
              ...(id === "places"
                ? { cluster: true, clusterRadius: 38, clusterMaxZoom: 14 }
                : {}),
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
                ...Object.entries(groups).flatMap(([k, g]) => [k, g.color]),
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
          map.on("click", "points", async (e) => {
            if (latest.current.community.picking) return;
            const f = e.features[0];
            if (f.properties.cluster) {
              const zoom = await map
                .getSource("places")
                .getClusterExpansionZoom(f.properties.cluster_id);
              map.easeTo({ center: f.geometry.coordinates, zoom });
            } else latest.current.onPlace(f.properties.id);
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
  const r = routes.find((x) => x.id === selected);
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
    if (!ready) return;
    const frame = requestAnimationFrame(() => {
      measure(
        "visible POIs",
        (r?.places || []).filter((p) => filters.includes(p.group)).length,
      );
      mapRef.current?.getSource("places")?.setData(
        fc(
          (r?.places || [])
            .filter((p) => filters.includes(p.group))
            .map((p) => ({
              type: "Feature",
              geometry: { type: "Point", coordinates: p.coords },
              properties: { group: p.group, id: p.id },
            })),
        ),
      );
    });
    return () => cancelAnimationFrame(frame);
  }, [r, filters, ready]);
  return (
    <div className="atlas">
      <div ref={el} className="canvas" />
      {community.picking && (
        <div className="pick-hint" role="status">
          Click the street condition on the map.
        </div>
      )}
      <div className="maptools">
        <button
          disabled={!ready || !origin}
          onClick={() => mapRef.current.flyTo({ center: origin, zoom: 15 })}
        >
          Center on start
        </button>
        <button disabled={!ready || !r} onClick={() => fit(mapRef.current, r)}>
          Fit route
        </button>
      </div>
      {error && (
        <div className="mapnotice" role="alert">
          {error} <button onClick={() => retry((n) => n + 1)}>Retry map</button>
        </div>
      )}
    </div>
  );
}
