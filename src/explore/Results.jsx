import { AutomaticBusiness } from "./AutomaticBusiness";
import { groups } from "./config";
import React, { useEffect, useState } from "react";
import { clock } from "./analysis";
import { lookupBusSchedule } from "./busSchedule";
import { lookupMetroSchedule } from "./metroSearch";
import { fetchGoogleTransitDepartures } from "./googleTraffic";
import { lookupSingleGooglePlace } from "./googlePlaces";
import "./google-badge.css";

export function Results({ r }) {
  const value = (n) => (r.failed ? "Unavailable" : n),
    km = (n) => (n / 1000).toFixed(2) + " km",
    maxPts = r.maxPoints || 100;
  return (
    <details open key={r.id}>
      <summary>A closer look at this route</summary>
      <p>
        Arrival {clock(r.start + r.time * 1000)} IST · {Math.ceil(r.time / 60)}{" "}
        min · {km(r.distance)}
        {r.etaMeta?.source ? ` · ${r.etaMeta.source}` : ""}
        {r.etaMeta?.delayMin > 0 ? ` (+${r.etaMeta.delayMin} min traffic)` : ""}
      </p>
      <p>
        {r.score === null
          ? `Partial activity estimate · ${Math.round((r.raw / maxPts) * 100)}–${Math.ceil(((r.raw + maxPts - r.possible) / maxPts) * 100)}/100 across missing criteria`
          : `Night Activity Score · ${r.score}/100`}{" "}
        · {r.raw.toFixed(1)} points from {r.possible} assessable points of {maxPts}
        {r.communityAdjustment
          ? ` (${r.communityAdjustment > 0 ? "+" : ""}${r.communityAdjustment} community pulse)`
          : ""}.
      </p>
      <p>
        Coverage: {r.known.length} of {r.places.length} returned places have
        evaluable hours. {r.issues.join(" ")}
      </p>
      <dl>
        {Object.entries({
          "Listed open": value(r.open.length),
          "Listed closed": value(r.known.length - r.open.length),
          "Hours unknown": value(r.places.length - r.known.length),
          "Open medical locations": value(
            r.open.filter((p) => ["clinic", "hospital"].includes(p.group))
              .length,
          ),
          "Listed fuel stations": value(
            r.places.filter((p) => p.group === "fuel").length,
          ),
          "Open transport": value(r.effectiveTransportCount ?? r.transport),
          "Open help points": value(r.help.length),
          "Mapped CCTV coverage":
            r.camerasSummary?.mapped
              ? `${r.camerasSummary.mapped.index}/100 (${r.camerasSummary.mapped.count} cams)`
              : "Loading",
          "Longest gap between listed-open places": r.known.length
            ? km(r.longest)
            : "Unknown",
          "Longest gap between listed-open help points": r.help.length
            ? km(r.helpGap)
            : r.failed
              ? "Unavailable"
              : km(r.distance) + " without a confirmed-open help point",
          "Major-road coverage":
            r.road === null ? "Unknown" : Math.round(r.road * 100) + "%",
          "Meaningful turns": r.turns ?? "Unknown",
        }).map(([k, v]) => (
          <React.Fragment key={k}>
            <dt>{k}</dt>
            <dd>{v}</dd>
          </React.Fragment>
        ))}
      </dl>
      <details>
        <summary>How the score is calculated</summary>
        <p>
          Weighted {maxPts}-point corridor score combining four open shops/food outlets,
          one help point (medical, police, or backup fuel station), and two active
          public transport stops (Metro/BMTC schedule + OSM hours) per km, plus
          main-road share, CCTV surveillance coverage (mapped + monitored hubs),
          lowest open-shop gap, turn count, and verified nearby community reports.
        </p>
        {r.components.map((c) => (
          <p key={c.name}>
            {c.name} ·{" "}
            {c.value === null
              ? "Insufficient data"
              : c.value.toFixed(1) + " / " + c.max}
          </p>
        ))}
      </details>
    </details>
  );
}

function GoogleBadge({ googleData }) {
  if (!googleData) return null;
  const { openNow, rating, userRatingCount, weekdayDescriptions, businessStatus } = googleData;
  const statusColor =
    businessStatus === "CLOSED_PERMANENTLY" || businessStatus === "CLOSED_TEMPORARILY"
      ? "#f4a1a2"
      : openNow === true
        ? "#c5f36a"
        : openNow === false
          ? "#ffcb91"
          : "#aaa";
  return (
    <div className="google-badge">
      <small style={{ color: statusColor }}>
        {businessStatus === "CLOSED_PERMANENTLY"
          ? "⚠ Permanently closed (Google)"
          : businessStatus === "CLOSED_TEMPORARILY"
            ? "⚠ Temporarily closed (Google)"
            : openNow === true
              ? "✓ Open now (Google)"
              : openNow === false
                ? "✗ Closed now (Google)"
                : ""}
      </small>
      {rating != null && (
        <small>
          {" "}· ⭐ {rating.toFixed(1)}{userRatingCount ? ` (${userRatingCount.toLocaleString()} reviews)` : ""}
        </small>
      )}
      {weekdayDescriptions?.length > 0 && (
        <details>
          <summary><small>Opening hours (Google)</small></summary>
          <ul style={{ margin: "0.25rem 0", paddingLeft: "1.2rem", fontSize: "0.78rem" }}>
            {weekdayDescriptions.map((d, i) => <li key={i}>{d}</li>)}
          </ul>
        </details>
      )}
    </div>
  );
}

function TransitScheduleCard({ p, destCoords = null }) {
  const [metro, setMetro] = useState(null);
  const [bmtc, setBmtc] = useState(null);
  const [liveState, setLiveState] = useState({
    loading: false,
    error: "",
    routes: null,
  });

  const isTransit =
    p?.group === "transport" ||
    p?.displayGroup === "Namma Metro" ||
    /metro|subway|bus/i.test(p?.p?.name || "") ||
    (p?.p?.categories || []).some((c) => /public_transport/i.test(c));

  useEffect(() => {
    setLiveState({ loading: false, error: "", routes: null });
    if (!isTransit || !Array.isArray(p?.coords)) {
      setMetro(null);
      setBmtc(null);
      return;
    }
    const c = new AbortController();
    Promise.all([
      lookupMetroSchedule(p.coords, p.p?.name || "", p.pass),
      lookupBusSchedule(p.coords, p.p?.name || "", p.pass, c.signal),
    ]).then(([mRes, bRes]) => {
      if (c.signal.aborted) return;
      setMetro(mRes);
      setBmtc(mRes ? null : bRes);
    });
    return () => c.abort();
  }, [isTransit, p?.id, p?.coords?.[0], p?.coords?.[1], p?.pass]);

  async function loadLiveGoogleTransit() {
    if (!Array.isArray(p?.coords) || liveState.loading) return;
    setLiveState({ loading: true, error: "", routes: null });
    const target =
      Array.isArray(destCoords) && destCoords.length >= 2
        ? destCoords
        : [77.5728, 12.9757]; // Majestic (KBS) hub fallback
    try {
      const routes = await fetchGoogleTransitDepartures({
        origin: p.coords,
        dest: target,
      });
      setLiveState({ loading: false, error: "", routes });
    } catch (err) {
      setLiveState({
        loading: false,
        error: err?.message || "Could not load Live Google Transit.",
        routes: null,
      });
    }
  }

  if (!metro && !bmtc) return null;

  if (metro) {
    return (
      <div className="google-badge" aria-label="Namma Metro daily timings">
        <small style={{ color: metro.activeAtPass ? "#c5f36a" : "#ffcb91" }}>
          {metro.activeAtPass ? "✓ Namma Metro Operating" : "✗ Closed past last train"} · {metro.lineSummary}
        </small>
        <div style={{ fontSize: "0.82rem", marginTop: 4 }}>
          <strong>{metro.todayDay}:</strong> First {metro.todayFirst} · Last {metro.todayLast}
        </div>
        <small style={{ display: "block", color: "#9bb" }}>{metro.frequency}</small>
        <details>
          <summary><small>Expand daily Metro timings &amp; terminal last trains</small></summary>
          <ul>
            <li>Monday: {metro.dailyTimings.monday}</li>
            <li>Tue – Sat: {metro.dailyTimings.tueSat}</li>
            <li>Sunday: {metro.dailyTimings.sunday}</li>
            {metro.lineDetails.map((ld) => (
              <li key={ld.line}>
                {ld.line} ({ld.corridor}) — {ld.terminiNote}
              </li>
            ))}
            {metro.interchangeNote && <li>{metro.interchangeNote}</li>}
          </ul>
        </details>
      </div>
    );
  }

  return (
    <div className="google-badge" aria-label="BMTC bus schedule">
      <small style={{ color: bmtc.activeAtPass ? "#c5f36a" : "#ffcb91" }}>
        {bmtc.activeAtPass ? "✓ BMTC Service Active" : "✗ Outside BMTC Window"} · {bmtc.totalRoutes} routes
      </small>
      {bmtc.activeWindow && (
        <div style={{ fontSize: "0.82rem", marginTop: 4 }}>
          <strong>Daily service:</strong> {bmtc.activeWindow}
        </div>
      )}
      {bmtc.upcoming?.length > 0 && (
        <small style={{ display: "block", color: "#cfe" }}>
          Next: {bmtc.upcoming.slice(0, 3).map((u) => `${u.routeNo} (${u.timeStr})`).join(" · ")}
        </small>
      )}
      <details>
        <summary><small>Expand BMTC timetable &amp; live Google option ({bmtc.routes.length})</small></summary>
        <ul style={{ maxHeight: 150, overflowY: "auto", marginTop: 6, paddingLeft: 16 }}>
          {bmtc.routes.map((rt) => (
            <li key={`${rt.routeNo}|${rt.headsign}`}>
              <strong>{rt.routeNo}</strong> → {rt.headsign} ({rt.firstStr} – {rt.lastStr})
            </li>
          ))}
        </ul>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center", marginTop: 8 }}>
          <button
            type="button"
            className="secondary"
            disabled={liveState.loading}
            onClick={loadLiveGoogleTransit}
            style={{ fontSize: "0.78rem", padding: "5px 10px" }}
          >
            {liveState.loading ? "Loading Google Transit…" : "Load Live Google Transit"}
          </button>
          {Array.isArray(p?.coords) && (
            <a
              href={`https://www.google.com/maps/search/?api=1&query=${p.coords[1]},${p.coords[0]}`}
              target="_blank"
              rel="noopener noreferrer"
              style={{ fontSize: "0.78rem", color: "#93c5fd" }}
            >
              Open stop in Google Maps ↗
            </a>
          )}
        </div>
        {liveState.error && (
          <small style={{ display: "block", marginTop: 6, color: "#ffcb91" }}>
            {liveState.error}
          </small>
        )}
        {Array.isArray(liveState.routes) && (
          <div style={{ marginTop: 6 }}>
            {liveState.routes.length === 0 ? (
              <small style={{ color: "#9bb" }}>
                No live Google bus routes returned right now.
              </small>
            ) : (
              <ul style={{ paddingLeft: 16, margin: "4px 0 0" }}>
                {liveState.routes.slice(0, 3).map((gr) => {
                  const firstBus = gr.transitLegs[0];
                  return (
                    <li key={gr.id}>
                      <strong>Google: {gr.routeNos.join(" → ")}</strong> · {gr.durationMin} min
                      {firstBus?.departureTimeIst ? ` · Departs ${firstBus.departureTimeIst}` : ""}
                      {firstBus?.headsign ? ` → ${firstBus.headsign}` : ""}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        )}
      </details>
    </div>
  );
}

export function PlaceInfo({ p, close, findBusiness, destCoords = null }) {
  const [liveGoogle, setLiveGoogle] = useState(null);
  useEffect(() => {
    setLiveGoogle(null);
    if (!p?.p || p.googleData || !p.p.name || !p.coords) return undefined;
    const ac = new AbortController();
    lookupSingleGooglePlace(p, ac.signal)
      .then((found) => {
        if (!ac.signal.aborted && found) setLiveGoogle(found);
      })
      .catch(() => {});
    return () => ac.abort();
  }, [p?.id]);

  if (!p?.p) return null;
  const gData = p.googleData || liveGoogle;
  const groupLabel = groups[p.group]?.label || p.displayGroup || p.group || "Nearby place";
  const distLabel = Number.isFinite(p.distanceM)
    ? `${Math.round(p.distanceM)} m away`
    : Number.isFinite(p.metres)
      ? `${Math.round(p.metres)} m from route`
      : "Nearby";
  const hasPass = Number.isFinite(p.pass);
  const googleHoursLine =
    gData?.weekdayDescriptions?.length
      ? gData.weekdayDescriptions[new Date().getDay() === 0 ? 6 : new Date().getDay() - 1] ||
        gData.weekdayDescriptions[0]
      : "";
  const resolvedSchedule =
    p.schedule ||
    googleHoursLine ||
    (gData?.openNow === true
      ? "Open now (Google Maps)"
      : gData?.openNow === false
        ? "Closed now (Google Maps)"
        : "Opening hours not listed");
  const mapsUrl =
    gData?.googleMapsUri ||
    (Array.isArray(p.coords) && p.coords.length >= 2
      ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
          `${p.p.name ? p.p.name + " " : ""}${Number(p.coords[1]).toFixed(6)},${Number(p.coords[0]).toFixed(6)}`,
        )}${gData?.googlePlaceId ? `&query_place_id=${encodeURIComponent(gData.googlePlaceId)}` : ""}`
      : "");
  return (
    <section className="place-info" aria-label="Place details">
      <button onClick={close} aria-label="Close place details">
        ×
      </button>
      <h3>{p.p.name || p.p.address_line1 || "Unnamed place"}</h3>
      <p>
        {groupLabel} · {distLabel}
      </p>
      <p>{gData?.formattedAddress || p.p.formatted}</p>
      {hasPass && <p>Estimated pass {clock(p.pass)} IST</p>}
      <strong>
        {p.status || (gData?.openNow === true ? "Open now" : gData?.openNow === false ? "Closed now" : "Known on map")}
        {hasPass ? " at estimated passing time" : ""}
      </strong>
      {p.osmStatus && p.osmStatus !== p.status && (
        <small style={{ display: "block", color: "#aaa" }}>
          OSM hours: {p.osmStatus}
        </small>
      )}
      <p>{resolvedSchedule}</p>
      {mapsUrl && (
        <p style={{ margin: "4px 0 8px" }}>
          <a
            href={mapsUrl}
            target="_blank"
            rel="noopener noreferrer"
            style={{ color: "#93c5fd", fontWeight: 600, fontSize: "0.84rem" }}
          >
            Open in Google Maps ↗
          </a>
        </p>
      )}
      <TransitScheduleCard p={p} destCoords={destCoords} />
      <GoogleBadge googleData={gData} />
      <small>
        OpenStreetMap / Geoapify{" "}
        {p.p.datasource?.raw?.timestamp
          ? "· Source update " + p.p.datasource.raw.timestamp
          : "· Source update time unavailable"}
      </small>
      <AutomaticBusiness key={p.id} poi={p} manual={findBusiness} />
    </section>
  );
}
