import React, { useEffect, useRef, useState } from "react";
import { loadPlaces } from "./googlePlaces";
import { indiaCenter, representativePoint } from "./geometry";
import {
  businessTypes,
  matching,
  named,
  resolveGoogleBusinessMatch,
} from "./businessMatch";
import { measure } from "./requests";
const element = (t) => document.createElement("gmp-place-" + t);
function searchWidget(kit, host, query, signal, choose) {
  signal.throwIfAborted();
  const widget = new kit.PlaceSearchElement({ selectable: Boolean(choose) });
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => finish(reject, Error("timeout")), 18000);
    function finish(fn, arg) {
      clearTimeout(timer);
      signal.removeEventListener("abort", cancel);
      fn(arg);
    }
    function cancel() {
      finish(reject, signal.reason);
    }
    signal.addEventListener("abort", cancel, { once: true });
    widget.addEventListener("gmp-select", (e) => choose?.(e.place), { signal });
    widget.addEventListener(
      "gmp-error",
      () => finish(reject, Error("Google unavailable")),
      { once: true, signal },
    );
    widget.addEventListener(
      "gmp-load",
      () => finish(resolve, widget.places || []),
      { once: true, signal },
    );
    widget.append(query, element("standard-content"));
    host.replaceChildren(widget);
  });
}
export function AutomaticBusiness({ poi, manual }) {
  const nearby = useRef(null),
    proof = useRef(null),
    details = useRef(null),
    initial = useRef(poi);
  const [status, set] = useState("Finding this business nearby…"),
    [choices, show] = useState(true);
  useEffect(() => {
    const c = new AbortController(),
      signal = c.signal,
      p = initial.current,
      center = indiaCenter(representativePoint(p.geometry) || p.coords),
      types = businessTypes(p.p);
    const hosts = [nearby.current, proof.current, details.current];
    let chosen = null,
      kit,
      timer;
    const start = performance.now();
    function display(place, automatic) {
      if (signal.aborted || !place || chosen === place.id) return;
      chosen = place.id;
      show(false);
      set(
        automatic
          ? "Local business matched · loading details…"
          : "Loading selected listing…",
      );
      const widget = new kit.PlaceDetailsElement(),
        request = element("details-place-request");
      request.place = place.id || place;
      const finish = (msg) => {
        if (hosts[2].contains(widget)) {
          clearTimeout(timer);
          set(msg);
        }
      };
      clearTimeout(timer);
      timer = setTimeout(
        () => finish("Google details took too long to load."),
        18000,
      );
      widget.addEventListener(
        "gmp-error",
        () => finish("Google details are unavailable."),
        { signal },
      );
      widget.addEventListener(
        "gmp-load",
        () =>
          finish(
            automatic ? "Local business matched" : "Selected Google listing",
          ),
        { signal },
      );
      widget.append(
        request,
        ...[
          "name",
          "type",
          "address",
          "opening-hours",
          "popular-times",
          "website",
          "phone-number",
        ].map(element),
      );
      hosts[2].replaceChildren(widget);
    }
    async function run() {
      if (!center || !types.length || !named(p.p)) {
        set(
          "A reliable location, name and business category are needed to match this place.",
        );
        return;
      }
      try {
        kit = await loadPlaces();
        signal.throwIfAborted();
        for (const radius of matching.radii) {
          const q = new kit.PlaceNearbySearchRequestElement();
          Object.assign(q, {
            locationRestriction: { center, radius },
            includedTypes: types,
            rankPreference: "DISTANCE",
            maxResultCount: matching.limit,
          });
          const places = await searchWidget(kit, hosts[0], q, signal, (v) =>
            display(v, false),
          );
          signal.throwIfAborted();
          if (chosen) return;
          let corroboration = [];
          if (places.length && places.some((v) => !v.displayName)) {
            const text = new kit.PlaceTextSearchRequestElement();
            const dy = radius / 111195,
              dx = dy / Math.cos((center.lat * Math.PI) / 180);
            Object.assign(text, {
              textQuery: p.p.name,
              locationRestriction: {
                south: center.lat - dy,
                north: center.lat + dy,
                west: center.lng - dx,
                east: center.lng + dx,
              },
              maxResultCount: matching.limit,
            });
            corroboration = await searchWidget(kit, hosts[1], text, signal);
            signal.throwIfAborted();
            if (chosen) return;
          }
          hosts[1].replaceChildren();
          const result = resolveGoogleBusinessMatch(
            p.p,
            places,
            center,
            radius,
            corroboration,
          );
          if (result.state === "matched") {
            display(result.place, true);
            return;
          }
          if (result.state === "ambiguous") {
            set(
              "Nearby listings need confirmation. Choose the correct branch.",
            );
            show(true);
            return;
          }
          set(
            radius === matching.radii[0]
              ? "Checking nearby branches…"
              : "No matching business found within 280 metres.",
          );
          if (radius === matching.radii.at(-1)) show(true);
        }
      } catch {
        if (!signal.aborted && !chosen)
          set(
            "Google nearby discovery is unavailable. You can retry through the listing selector.",
          );
      } finally {
        measure("business match ms", performance.now() - start);
      }
    }
    run();
    return () => {
      c.abort();
      clearTimeout(timer);
      hosts.forEach((h) => h.replaceChildren());
    };
  }, []);
  return (
    <section className="local-business">
      <small>Google Maps information</small>
      <p role="status">{status}</p>
      <div hidden={!choices} ref={proof} />
      <div hidden={!choices} ref={nearby} />
      <div ref={details} />
      <button className="secondary business-link" onClick={manual}>
        Choose another Google listing
      </button>
    </section>
  );
}
