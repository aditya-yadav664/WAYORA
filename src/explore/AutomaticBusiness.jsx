import React, { useEffect, useRef, useState } from "react";
import { resolveGooglePlaceForOsmPoi } from "./businessMatch";
import { loadPlaces } from "./googlePlaces";
export function AutomaticBusiness({ poi, manual }) {
  const host = useRef(null),
    initial = useRef(poi),
    [status, set] = useState("Searching for a matching business…"),
    [found, match] = useState(false);
  useEffect(() => {
    const controller = new AbortController(),
      node = host.current;
    (async () => {
      try {
        const id = await resolveGooglePlaceForOsmPoi(initial.current);
        if (controller.signal.aborted) return;
        if (!id) {
          set("We couldn’t confidently identify this business automatically.");
          return;
        }
        const kit = await loadPlaces();
        if (controller.signal.aborted) return;
        const widget = new kit.PlaceDetailsElement(),
          request = document.createElement("gmp-place-details-place-request");
        request.place = id;
        widget.addEventListener(
          "gmp-load",
          () => {
            match(true);
            set("Google listing · opening hours when available");
          },
          { signal: controller.signal },
        );
        widget.addEventListener(
          "gmp-error",
          () => set("Google details are unavailable."),
          { signal: controller.signal },
        );
        widget.append(
          request,
          ...[
            "name",
            "type",
            "address",
            "opening-hours",
            "website",
            "phone-number",
          ].map((x) => document.createElement("gmp-place-" + x)),
        );
        node.replaceChildren(widget);
      } catch {
        if (!controller.signal.aborted)
          set("Google business matching is unavailable.");
      }
    })();
    return () => {
      controller.abort();
      node.replaceChildren();
    };
  }, []);
  return (
    <section>
      <small>Google Maps information</small>
      <p role="status">{status}</p>
      <div ref={host} />
      <button className="secondary business-link" onClick={manual}>
        {found
          ? "Not the right business? Choose another listing"
          : "Find on Google Maps"}
      </button>
    </section>
  );
}
