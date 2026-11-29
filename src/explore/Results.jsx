import { AutomaticBusiness } from "./AutomaticBusiness";
import { groups } from "./config";
import React from "react";
import { clock } from "./analysis";
import "./google-badge.css";

export function Results({ r }) {
  const value = (n) => (r.failed ? "Unavailable" : n),
    km = (n) => (n / 1000).toFixed(2) + " km";
  return (
    <details open key={r.id}>
      <summary>A closer look at this route</summary>
      <p>
        Arrival {clock(r.start + r.time * 1000)} IST · {Math.ceil(r.time / 60)}{" "}
        min · {km(r.distance)}
      </p>
      <p>
        {r.score === null
          ? `Partial activity estimate · ${Math.round((r.raw / 90) * 100)}–${Math.ceil(((r.raw + 90 - r.possible) / 90) * 100)}/100 across missing criteria`
          : `Night Activity Score · ${r.score}/100`}{" "}
        · {r.raw.toFixed(1)} points from {r.possible} assessable points of 90.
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
          "Open transport": value(r.transport),
          "Open help points": value(r.help.length),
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
          Prototype thresholds reward four open shops or food outlets, one open
          help point and two open transport locations per kilometre. Main-road
          points follow distance share. Gap and turn points decrease linearly to
          zero at 1 km and six turns/km. A complete score is raw points ÷ 90 ×
          100.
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

export function PlaceInfo({ p, close, findBusiness }) {
  return (
    <section className="place-info" aria-label="Place details">
      <button onClick={close} aria-label="Close place details">
        ×
      </button>
      <h3>{p.p.name || p.p.address_line1 || "Unnamed place"}</h3>
      <p>
        {groups[p.group].label} · {Math.round(p.metres)} m from route
      </p>
      <p>{p.p.formatted}</p>
      <p>Estimated pass {clock(p.pass)} IST</p>
      <strong>
        {p.status} at estimated passing time
      </strong>
      {p.osmStatus && p.osmStatus !== p.status && (
        <small style={{ display: "block", color: "#aaa" }}>
          OSM hours: {p.osmStatus}
        </small>
      )}
      <p>{p.schedule || "Opening hours not listed"}</p>
      <GoogleBadge googleData={p.googleData} />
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
