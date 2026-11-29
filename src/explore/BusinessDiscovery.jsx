import { businessTypes } from "./businessMatch";
import { indiaCenter } from "./geometry";
import React, { useEffect, useMemo, useRef, useState } from "react";
import along from "@turf/along";
import {
  categories,
  loadPlaces,
  radiusMetres,
  widgetError,
} from "./googlePlaces";
const sections = [
  "Beginning",
  "First middle section",
  "Second middle section",
  "End",
];
const element = (name) => document.createElement("gmp-place-" + name);
export default function BusinessDiscovery({ route, poi, close }) {
  const dialog = useRef(null),
    results = useRef(null),
    details = useRef(null);
  const [section, setSection] = useState(0),
    [category, setCategory] = useState("Shops"),
    [retry, repeat] = useState(0),
    [status, note] = useState(""),
    [failed, fail] = useState(false),
    [selected, select] = useState(false);
  const center = useMemo(
    () =>
      poi
        ? poi.coords
        : along(route.line, (route.km * section) / 3).geometry.coordinates,
    [route.line, route.km, section, poi?.coords],
  );
  const name = poi?.p.name || poi?.p.address_line1 || "";
  useEffect(() => {
    const d = dialog.current;
    d.showModal();
    return () => d.close();
  }, []);
  useEffect(() => {
    const controller = new AbortController(),
      opts = { signal: controller.signal };
    const list = results.current,
      card = details.current;
    let timer, activeId, searchWidget;
    const message = (s, error = false) => {
      clearTimeout(timer);
      if (!controller.signal.aborted) {
        note(s);
        fail(error);
      }
    };
    const pending = (s) => {
      message(s);
      timer = setTimeout(
        () =>
          message(
            "Google did not return a response. Check the connection or retry.",
            true,
          ),
        25000,
      );
    };
    pending("Loading Google Maps information…");
    select(false);
    async function run() {
      try {
        const kit = await loadPlaces();
        if (controller.signal.aborted) return;
        if (!indiaCenter(center)) throw Error("Missing location");
        const position = { lat: center[1], lng: center[0] };
        searchWidget = new kit.PlaceSearchElement({ selectable: true });
        const query = new kit.PlaceNearbySearchRequestElement();
        query.locationRestriction = {
          center: position,
          radius: poi ? 280 : radiusMetres,
        };
        query.rankPreference = "DISTANCE";
        const included = poi ? businessTypes(poi.p) : categories[category];
        if (included.length) query.includedTypes = included;
        query.maxResultCount = 6;
        searchWidget.addEventListener(
          "gmp-error",
          (e) => message(widgetError(e), true),
          opts,
        );
        searchWidget.addEventListener(
          "gmp-load",
          () =>
            message(
              searchWidget.places?.length
                ? "Select a listing to see its published details."
                : "No matching places were found around this route section.",
            ),
          opts,
        );
        searchWidget.addEventListener(
          "gmp-select",
          (e) => {
            if (!e.place || activeId === e.place.id) return;
            activeId = e.place.id;
            pending("Loading listing details…");
            select(true);
            const widget = new kit.PlaceDetailsElement(),
              request = element("details-place-request");
            request.place = e.place;
            widget.addEventListener(
              "gmp-load",
              () => {
                if (card.contains(widget)) {
                  message("");
                  card.scrollIntoView({ block: "nearest" });
                }
              },
              opts,
            );
            widget.addEventListener(
              "gmp-error",
              (ev) => {
                if (card.contains(widget)) message(widgetError(ev), true);
              },
              opts,
            );
            widget.append(
              request,
              ...[
                "name",
                "address",
                "opening-hours",
                "popular-times",
                "website",
                "phone-number",
              ].map(element),
            );
            card.replaceChildren(widget);
          },
          opts,
        );
        searchWidget.append(query, element("standard-content"));
        list.replaceChildren(searchWidget);
      } catch (e) {
        message(
          e.message === "Google Places is not configured yet."
            ? e.message
            : widgetError(e),
          true,
        );
      }
    }
    run();
    return () => {
      controller.abort();
      clearTimeout(timer);
      list.replaceChildren();
      card.replaceChildren();
    };
  }, [category, center, name, !!poi, retry]);
  return (
    <dialog
      ref={dialog}
      className="discovery"
      aria-labelledby="discovery-title"
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
    >
      <button
        className="close"
        aria-label="Close Google discovery"
        onClick={close}
      >
        ×
      </button>
      <div className="kicker">Google Maps information</div>
      <h2 id="discovery-title">
        {poi ? "Find a matching business" : "Places around this route"}
      </h2>
      {poi ? (
        <p>
          Check the name and address before selecting a listing for{" "}
          <strong>{name || "this place"}</strong>.
        </p>
      ) : (
        <>
          <p>Browse places within {radiusMetres} metres of a route section.</p>
          <label>
            Route section
            <select
              aria-label="Route section"
              value={section}
              onChange={(e) => setSection(+e.target.value)}
            >
              {sections.map((s, i) => (
                <option value={i} key={s}>
                  {s}
                </option>
              ))}
            </select>
          </label>
          <label>
            Category
            <select
              aria-label="Category"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
            >
              {Object.keys(categories).map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </label>
        </>
      )}
      <p role="status">{status}</p>
      {failed && (
        <button className="secondary" onClick={() => repeat((n) => n + 1)}>
          Retry discovery
        </button>
      )}
      <div className="kit-columns">
        <div ref={results} />
        <div>
          {selected && (
            <p>
              Google shows current status and published hours here. Your
              estimated passing time is shown in the route panel. If no schedule
              appears, opening hours are unavailable for this listing.
            </p>
          )}
          <div ref={details} />
        </div>
      </div>
    </dialog>
  );
}
