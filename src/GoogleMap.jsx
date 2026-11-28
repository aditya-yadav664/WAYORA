import React, { useRef, useState } from "react";
export function GoogleMap() {
  const canvas = useRef(null);
  const [state, setState] = useState("idle");
  function load() {
    const key = import.meta.env.VITE_GOOGLE_MAPS_API_KEY;
    if (!key) {
      setState("error");
      return;
    }
    setState("loading");
    window.gm_authFailure = () => setState("error");
    window.initWayoraMap = async () => {
      try {
        const { Map } = await window.google.maps.importLibrary("maps");
        new Map(canvas.current, {
          center: { lat: 12.975, lng: 77.6 },
          zoom: 14,
          gestureHandling: "cooperative",
          streetViewControl: false,
        });
        setState("ready");
      } catch {
        setState("error");
      }
    };
    const script = document.createElement("script");
    script.async = true;
    script.onerror = () => setState("error");
    script.src =
      "https://maps.googleapis.com/maps/api/js?" +
      new URLSearchParams({
        key,
        callback: "initWayoraMap",
        loading: "async",
        v: "quarterly",
      });
    document.head.append(script);
  }
  return (
    <section className="real-map" aria-label="Google Maps">
      <h3>Explore real streets</h3>
      <p>
        Browse Bengaluru and beyond on Google Maps. Community reports and
        lighting details above are illustrative.
      </p>
      {state === "idle" && (
        <button className="secondary" onClick={load}>
          Load Google Maps
        </button>
      )}
      <div
        className="google-canvas"
        ref={canvas}
        hidden={state === "idle" || state === "error"}
      />
      <p role="status">
        {state === "loading"
          ? "Loading Google Maps…"
          : state === "error"
            ? "The embedded map is unavailable."
            : ""}
      </p>
      {state === "error" && (
        <a
          className="secondary"
          href="https://www.google.com/maps/@12.975,77.6,14z"
        >
          Open in Google Maps
        </a>
      )}
    </section>
  );
}
