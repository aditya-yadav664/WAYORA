import React, { useMemo, useState } from "react";
import along from "@turf/along";
import nearest from "@turf/nearest-point-on-line";
import { clock } from "./analysis";
import { placeGroups } from "./discovery";
export const km = (n) => (n / 1000).toFixed(2) + " km";
const factors = [
  [
    "Everyday places",
    "♨",
    "Listed-open everyday establishments per kilometre.",
  ],
  [
    "Main-road coverage",
    "═",
    "Share of distance on configured major road classes.",
  ],
  [
    "Support facilities",
    "✚",
    "Listed-open medical or public support facilities per kilometre.",
  ],
  [
    "Longest gap",
    "↔",
    "Longest distance between listed-open places, including the endpoints.",
  ],
  ["Meaningful turns", "↱", "Recorded turn instructions per kilometre."],
  ["Open transport", "▰", "Listed-open transport locations per kilometre."],
];
export function metrics(r) {
  const distance = r.distance,
    open = r.open || [],
    positions = [
      { progress: 0, p: { name: "Start" } },
      ...open.slice().sort((a, b) => a.progress - b.progress),
      { progress: 1, p: { name: "Destination" } },
    ];
  const gap = positions.slice(1).reduce(
    (best, p, i) =>
      p.progress - positions[i].progress > best.size
        ? {
            size: p.progress - positions[i].progress,
            from: positions[i],
            to: p,
          }
        : best,
    { size: 0 },
  );
  const unavailable = (keys) =>
    r.failed || r.unavailable?.some((k) => keys.includes(k));
  const observed = (keys) => r.known.some((p) => keys.includes(p.group));
  return {
    gap,
    values: [
      unavailable(["activity"]) || !observed(["activity"])
        ? "Unknown"
        : r.activity,
      r.road === null ? "Unknown" : Math.round(r.road * 100) + "%",
      unavailable(["clinic", "hospital", "support"]) ||
      !observed(["clinic", "hospital", "support"])
        ? "Unknown"
        : r.help.length,
      r.known.length ? km(r.longest) : "Unknown",
      r.turns ?? "Unknown",
      unavailable(["transport"]) || !observed(["transport"])
        ? "Unknown"
        : r.transport,
    ],
    distance,
  };
}
export function Overview({ r, onSegment, reports, comparison }) {
  const { gap, values } = metrics(r),
    missing = r.places.filter((p) => !p.schedule).length,
    closed = r.known.length - r.open.length;
  const comparesRoads =
    comparison?.road != null && r.road != null && r.road > comparison.road;
  const score = r.score,
    radial = score ?? 0;
  const summaries = [
    `${r.activity} retrieved everyday places listed open · ${closed} places listed closed overall · ${missing} missing schedules.`,
    r.road === null
      ? "Route road classes are unavailable."
      : `${km(r.road * r.distance)} of ${km(r.distance)} classified as major roads.`,
    ["hospital", "clinic", "support"]
      .map(
        (k) =>
          `${r.help.filter((p) => p.group === k).length} ${k === "clinic" ? "clinics or pharmacies" : k === "support" ? "public support locations" : "hospitals"}`,
      )
      .join(" · "),
    gap.from && r.known.length
      ? `${km(gap.from.progress * r.distance)} to ${km(gap.to.progress * r.distance)} · ${gap.from.p.name || "Listed place"} to ${gap.to.p.name || "Listed place"}`
      : "Hours coverage is insufficient.",
    r.turns === null
      ? "Turn instructions are unavailable."
      : `${(r.turns / (r.distance / 1000)).toFixed(1)} meaningful turns per km.`,
    `${r.transport} retrieved transport facilities listed open at estimated passing time.`,
  ];
  return (
    <section className="route-overview">
      <div className="kicker">Your route overview</div>
      <div className="overview-head">
        <div>
          <h3>
            {Math.ceil(r.time / 60)} min <span>· {km(r.distance)}</span>
          </h3>
          <p>Arrival {clock(r.start + r.time * 1000)} IST</p>
          <p>
            {r.places.length} places · {r.known.length} evaluable schedules
          </p>
        </div>
        <div
          className="gauge"
          aria-label={
            score === null
              ? "Activity score incomplete"
              : `Activity estimate ${score} out of 100`
          }
        >
          <svg viewBox="0 0 42 42" aria-hidden="true">
            <circle cx="21" cy="21" r="17" />
            <circle
              cx="21"
              cy="21"
              r="17"
              pathLength="100"
              strokeDasharray={radial + " 100"}
            />
          </svg>
          <b>
            {score ?? "—"}
            <small>{score === null ? "Partial" : "/100"}</small>
          </b>
        </div>
      </div>
      <small>
        Route Activity Estimate. An estimate based on available street-level
        activity indicators. It is not a personal-safety rating or a guarantee.
      </small>
      <div className="metric-grid">
        {factors.map(([name, icon], i) => (
          <div key={name}>
            <span aria-hidden="true">{icon}</span>
            <strong>{values[i]}</strong>
            <small>{name}</small>
          </div>
        ))}
      </div>
      <div className="kicker">In plain words</div>
      <p>
        {r.failed
          ? "Place discovery failed for this route."
          : r.places.length
            ? `${r.open.length} retrieved places are listed open at the estimated passing time. ${missing} have no published schedule.`
            : "The source returned no places for this corridor."}{" "}
        {r.issues.length ? "Some categories are incomplete." : ""}{" "}
        {comparesRoads
          ? "This option has more major-road coverage than the next listed alternative."
          : ""}
      </p>
      <div className="kicker">Route activity profile</div>
      <div className="profile-strip">
        {Array.from({ length: 5 }, (_, i) => {
          const start = i / 5,
            end = (i + 1) / 5,
            places = r.places.filter(
              (p) => Math.min(4, Math.floor(p.progress * 5)) === i,
            ),
            open = places.filter((p) => p.status === "Listed open").length;
          return (
            <button
              key={i}
              onClick={() =>
                onSegment({
                  start,
                  end,
                  places,
                  open,
                  reports: reports.filter((report) => {
                    const snap = nearest(r.line, [
                      report.longitude,
                      report.latitude,
                    ]).properties;
                    return (
                      snap.dist <= 0.12 &&
                      Math.min(4, Math.floor((snap.location / r.km) * 5)) === i
                    );
                  }),
                  coords: along(r.line, (r.km * (start + end)) / 2).geometry
                    .coordinates,
                })
              }
            >
              <strong>{r.failed ? "—" : open}</strong>
              <span aria-hidden="true">
                ✚{" "}
                {
                  places.filter((p) =>
                    ["clinic", "hospital", "support"].includes(p.group),
                  ).length
                }
              </span>
              <small>
                {i * 20}–{(i + 1) * 20}%
              </small>
            </button>
          );
        })}
      </div>
      <small>Start → Destination · listed-open places by route section</small>
      <details>
        <summary>Explore the data · Why this score?</summary>
        <p>
          {r.raw.toFixed(1)} points across {r.possible} assessable points of 90.{" "}
          {closed} listed closed · {missing} missing schedules ·{" "}
          {r.places.length - r.known.length - missing} schedules could not be
          evaluated.
        </p>
        {factors.map(([name, icon, description], i) => {
          const c = r.components[i];
          return (
            <details key={name}>
              <summary>
                <span title={description}>
                  {icon} {name} ⓘ
                </span>{" "}
                · {values[i]}
              </summary>
              <p>
                {description} {summaries[i]}
              </p>
              {c.value === null ? (
                <p>Not enough information to calculate.</p>
              ) : (
                <>
                  <progress value={c.value} max={c.max} />
                  <p>
                    {c.value.toFixed(1)} / {c.max} points
                  </p>
                </>
              )}
              <small>OpenStreetMap / Geoapify</small>
            </details>
          );
        })}
        {r.coverage
          ?.filter((x) => x.state !== "complete")
          .map((x) => (
            <p key={x.key}>
              {x.label} ·{" "}
              {x.state === "limited"
                ? "Page budget reached"
                : "Request incomplete"}
            </p>
          ))}
      </details>
    </section>
  );
}
export function PlaceList({ r, choose }) {
  const [sort, set] = useState("progress");
  const places = useMemo(
    () =>
      r.places
        .slice()
        .sort((a, b) =>
          sort === "name"
            ? (a.p.name || "").localeCompare(b.p.name || "")
            : a[sort] - b[sort],
        ),
    [r.places, sort],
  );
  return (
    <details>
      <summary>Places along this route ({places.length})</summary>
      <label>
        Sort places{" "}
        <select value={sort} onChange={(e) => set(e.target.value)}>
          <option value="progress">Route progress</option>
          <option value="metres">Distance</option>
          <option value="name">Name</option>
        </select>
      </label>
      {placeGroups.map(([key, label]) => {
        const items = places.filter((p) => p.displayGroup === key);
        return (
          items.length > 0 && (
            <details key={key}>
              <summary>
                {label} · {items.length}
              </summary>
              {items.map((p) => (
                <button
                  key={p.id}
                  className="poi-entry"
                  onClick={() => choose(p.id)}
                >
                  {p.p.name || label} · {Math.round(p.metres)} m · {p.status}
                </button>
              ))}
            </details>
          )
        );
      })}
    </details>
  );
}
