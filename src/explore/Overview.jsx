import React, { useMemo, useState } from "react";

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
    "Longest distance between listed-open everyday places, including the endpoints.",
  ],
  ["Meaningful turns", "↱", "Recorded turn instructions per kilometre."],
  ["Open transport", "▰", "Active Metro stations, BMTC stops & open transport locations per km."],
  ["CCTV & hubs", "◉", "Mapped surveillance cameras & monitored ATMs, Metro, police, and fuel hubs."],
];
export function metrics(r) {
  const distance = r.distance,
    open = r.everydayOpen || [],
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
      r.longest !== null ? km(r.longest) : "Unknown",
      r.turns ?? "Unknown",
      unavailable(["transport"]) || (!observed(["transport"]) && !r.busMeta)
        ? "Unknown"
        : r.effectiveTransportCount ?? r.transport,
      r.camerasSummary?.mapped
        ? `${r.camerasSummary.mapped.index}/100`
        : "Unknown",
    ],
    distance,
  };
}
export function Overview({ r, onSegment, reports, comparison, sections }) {
  const { gap, values } = metrics(r),
    missing = r.places.filter((p) => !p.schedule).length,
    closed = r.known.length - r.open.length;
  const comparesRoads =
    comparison?.road != null && r.road != null && r.road > comparison.road;
  const score = r.score,
    displayScore = score ?? r.estimatedScore ?? null,
    radial = displayScore ?? 0,
    gaugeColor =
      displayScore === null
        ? "#64748b"
        : displayScore >= 70
          ? "#c5f36a"
          : displayScore >= 50
            ? "#f59e0b"
            : "#ef4444";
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
    gap.from && r.longest !== null
      ? `${km(gap.from.progress * r.distance)} to ${km(gap.to.progress * r.distance)} · ${gap.from.p.name || "Listed place"} to ${gap.to.p.name || "Listed place"}`
      : "Hours coverage is insufficient.",
    r.turns === null
      ? "Turn instructions are unavailable."
      : `${(r.turns / (r.distance / 1000)).toFixed(1)} meaningful turns per km.`,
    `${r.effectiveTransportCount ?? r.transport} active Metro stations, BMTC stops, or listed-open transport points at passing time.`,
    r.camerasSummary?.mapped
      ? `${r.camerasSummary.mapped.count} mapped cameras across ${r.camerasSummary.mapped.occupied}/${r.camerasSummary.mapped.sections} sections (combined hub index ${r.camerasSummary.combined?.index ?? r.camerasSummary.mapped.index}/100).`
      : "Camera surveillance data pending for this corridor.",
  ];
  // Group fine-grained sections into 5 clean 20%-stretch buckets (zero horizontal scroll)
  const stretchBuckets = useMemo(() => {
    if (!sections?.length) return [];
    const buckets = Array.from({ length: 5 }, (_, idx) => ({
      idx,
      start: idx * 0.2,
      end: (idx + 1) * 0.2,
      open: 0,
      help: 0,
      places: [],
      coords: [],
      firstSection: null,
    }));
    for (const s of sections) {
      const bIdx = Math.min(4, Math.floor(((s.start + s.end) / 2) * 5));
      const b = buckets[bIdx];
      if (!b.firstSection) b.firstSection = s;
      b.open += s.open || 0;
      b.help += (s.places || []).filter((p) =>
        ["clinic", "hospital", "support"].includes(p.group),
      ).length;
      b.places.push(...(s.places || []));
      if (s.coords?.length) b.coords.push(...s.coords);
    }
    return buckets.filter((b) => b.firstSection);
  }, [sections]);

  return (
    <section className="route-overview">
      <div className="kicker">Chosen route summary</div>
      <div className="overview-head">
        <div>
          <h3>
            {Math.ceil(r.time / 60)} min <span>· {km(r.distance)}</span>
          </h3>
          <p>
            Arrives {clock(r.start + r.time * 1000)} IST · {r.known.length}/{r.places.length} schedules
            {r.etaMeta?.delayMin > 0 ? ` · +${r.etaMeta.delayMin}m traffic` : ""}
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
              style={{ stroke: gaugeColor }}
            />
          </svg>
          <b>
            {score !== null ? score : displayScore !== null ? `~${displayScore}` : "—"}
            <small>
              {score === null
                ? r.scoreCoveragePct
                  ? `${r.scoreCoveragePct}% data`
                  : "Partial"
                : "/100"}
            </small>
          </b>
        </div>
      </div>
      {r.scoreBand && (
        <div className="overview-tier-pill" data-band={displayScore >= 70 ? "high" : displayScore >= 50 ? "mid" : "low"}>
          {r.scoreBand} · {r.raw.toFixed(1)} / {r.possible || 0} pts ({r.maxPoints || 100} max)
          {r.metroExcludedKm > 0 ? ` · Excl. ${r.metroExcludedKm} km Metro rail` : ""}
        </div>
      )}
      {r.intelligenceSummary?.explanations?.length > 0 && (
        <div className="intel-route-reasons" aria-label="Environmental & intelligence route effects">
          <strong>
            Route Intelligence ({r.intelligenceSummary.delta >= 0 ? `+${r.intelligenceSummary.delta}` : r.intelligenceSummary.delta} pts):
          </strong>
          <ul>
            {r.intelligenceSummary.explanations.map((line, idx) => (
              <li key={idx}>{line}</li>
            ))}
          </ul>
        </div>
      )}
      {Array.isArray(r.components) && r.components.some((c) => c.max > 0) && (
        <div className="factor-bars" aria-label="Score factor breakdown">
          {r.components
            .filter((c) => c.max > 0)
            .map((c, idx) => {
              const shortLabel =
                factors[r.components.indexOf(c)]?.[0] || c.name;
              const pct = c.value === null ? 0 : Math.round((c.value / c.max) * 100);
              return (
                <div className="factor-bar-row" key={c.name || idx}>
                  <span title={c.name}>{shortLabel}</span>
                  <div className="factor-bar-track">
                    <div
                      className="factor-bar-fill"
                      style={{
                        width: `${pct}%`,
                        background: c.value === null ? "#475569" : pct >= 70 ? "#c5f36a" : pct >= 45 ? "#38bdf8" : "#f59e0b",
                      }}
                    />
                  </div>
                  <small>
                    {c.value === null ? "N/A" : `${c.value.toFixed(1)}/${c.max}`}
                  </small>
                </div>
              );
            })}
        </div>
      )}
      {stretchBuckets.length > 0 && (
        <>
          <div className="kicker" style={{ marginTop: 10 }}>
            Open shops &amp; help across trip
          </div>
          <div className="stretch-list-clean profile-strip">
            {(() => {
              const stretchNames = ["Start", "Early", "Midway", "Late", "Finish"];
              const maxOpen = Math.max(1, ...stretchBuckets.map((x) => x.open));
              return stretchBuckets.map((b) => {
                const fillPct = Math.max(8, Math.round((b.open / maxOpen) * 100));
                const tone = b.open >= 8 ? "#c5f36a" : b.open >= 3 ? "#38bdf8" : "#f59e0b";
                return (
                  <button
                    key={b.idx}
                    type="button"
                    className="stretch-clean-row"
                    title="Click to highlight this stretch on the map"
                    onClick={() =>
                      onSegment({
                        start: b.start,
                        end: b.end,
                        places: b.places,
                        open: b.open,
                        reports: reports.filter((report) => {
                          const snap = nearest(r.line, [
                            report.longitude,
                            report.latitude,
                          ]).properties;
                          return (
                            snap.dist <= 0.12 &&
                            snap.location / r.km >= b.start &&
                            snap.location / r.km <= b.end
                          );
                        }),
                        coords: b.coords.length >= 2 ? b.coords : b.firstSection.coords,
                        geometry: b.firstSection.geometry,
                      })
                    }
                  >
                    <span className="stretch-label">
                      <strong>{stretchNames[b.idx] || `Part ${b.idx + 1}`}</strong>
                      <small>
                        {Math.round(b.start * 100)}–{Math.round(b.end * 100)}%
                      </small>
                    </span>
                    <span className="stretch-bar-bg">
                      <span
                        className="stretch-bar-fill"
                        style={{ width: `${fillPct}%`, background: tone }}
                      />
                    </span>
                    <small className="stretch-counts">
                      {r.failed ? "—" : `${b.open} open · ${b.help} help`}
                    </small>
                  </button>
                );
              });
            })()}
          </div>
        </>
      )}
      <details className="overview-details-accordion">
        <summary>Data breakdown &amp; factor notes</summary>
        <p>
          {r.raw.toFixed(1)} / {r.possible} pts assessed · {closed} closed · {missing} missing hours.
          {comparesRoads ? " Higher major-road share than next option." : ""}
        </p>
        {factors.map(([name, icon, description], i) => {
          const c = r.components[i];
          return (
            <details key={name}>
              <summary>
                <span title={description}>
                  {icon} {name}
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
