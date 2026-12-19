import React, { useMemo, useState } from "react";
import nearest from "@turf/nearest-point-on-line";
import { ChevronDown, ChevronRight, Search as SearchIcon, X } from "lucide-react";
import { clock } from "./analysis";
import { placeGroups } from "./discovery";

export const km = (n) => (n / 1000).toFixed(2) + " km";

const factors = [
  [
    "Everyday places",
    "Shops",
    "Listed-open everyday establishments per kilometre.",
  ],
  [
    "Main-road coverage",
    "Roads",
    "Share of distance on configured major road classes.",
  ],
  [
    "Support facilities",
    "Help",
    "Listed-open medical or public support facilities per kilometre.",
  ],
  [
    "Longest gap",
    "Gaps",
    "Longest distance between everyday places, including endpoints.",
  ],
  [
    "Meaningful turns",
    "Turns",
    "Recorded turn instructions per kilometre.",
  ],
  [
    "Open transport",
    "Transit",
    "Active Metro stations, BMTC stops & open transport locations per km.",
  ],
  [
    "CCTV & hubs",
    "CCTV",
    "Mapped surveillance cameras & monitored ATMs, Metro, police, and fuel hubs.",
  ],
];

const MIX_BUCKETS = [
  {
    id: "shops",
    label: "Shops & Retail",
    groups: ["large", "retail"],
    colorDark: "#a3e635",
    colorLight: "#65a30d",
  },
  {
    id: "food",
    label: "Food & Cafes",
    groups: ["food"],
    colorDark: "#fbbf24",
    colorLight: "#d97706",
  },
  {
    id: "medical",
    label: "Clinics & Hospitals",
    groups: ["clinic", "hospital"],
    colorDark: "#38bdf8",
    colorLight: "#0284c7",
  },
  {
    id: "support",
    label: "Public Support",
    groups: ["support"],
    colorDark: "#fb7185",
    colorLight: "#e11d48",
  },
  {
    id: "transport",
    label: "Transit Stops",
    groups: ["transport"],
    colorDark: "#facc15",
    colorLight: "#ca8a04",
  },
  {
    id: "fuel",
    label: "Fuel & Parking",
    groups: ["fuel"],
    colorDark: "#fb923c",
    colorLight: "#ea580c",
  },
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

function SafetyRadarSvg({ components }) {
  const active = components
    .map((c, idx) => ({
      c,
      short: factors[idx]?.[1] || c.name?.split(" ")[0] || `F${idx + 1}`,
    }))
    .filter(({ c }) => c.max > 0);

  if (active.length < 3) return null;

  const cx = 64;
  const cy = 62;
  const rMax = 37;
  const n = active.length;
  const angleAt = (i) => -Math.PI / 2 + (i * 2 * Math.PI) / n;
  const pt = (radius, i) => [
    cx + radius * Math.cos(angleAt(i)),
    cy + radius * Math.sin(angleAt(i)),
  ];

  const ringPoints = (scale) =>
    active
      .map((_, i) => pt(rMax * scale, i).map((v) => v.toFixed(1)).join(","))
      .join(" ");

  const dataPoints = active.map(({ c }, i) => {
    const ratio = c.value === null ? 0.14 : Math.max(0.14, Math.min(1, c.value / c.max));
    const [x, y] = pt(rMax * ratio, i);
    return { x, y, measured: c.value !== null, ratio };
  });

  return (
    <svg
      className="safety-radar-svg"
      viewBox="0 0 128 124"
      role="img"
      aria-label="Safety factor footprint radar"
    >
      <polygon className="radar-ring outer" points={ringPoints(1)} />
      <polygon className="radar-ring inner" points={ringPoints(0.55)} />
      {active.map((_, i) => {
        const [x, y] = pt(rMax, i);
        return (
          <line
            key={i}
            className="radar-axis"
            x1={cx}
            y1={cy}
            x2={x.toFixed(1)}
            y2={y.toFixed(1)}
          />
        );
      })}
      <polygon
        className="radar-poly"
        points={dataPoints
          .map((d) => `${d.x.toFixed(1)},${d.y.toFixed(1)}`)
          .join(" ")}
      />
      {dataPoints.map((d, i) => (
        <circle
          key={i}
          className={d.measured ? "radar-dot measured" : "radar-dot pending"}
          cx={d.x.toFixed(1)}
          cy={d.y.toFixed(1)}
          r={d.measured ? 2.8 : 2}
        />
      ))}
      {active.map(({ short }, i) => {
        const ang = angleAt(i);
        const [lx, ly] = pt(rMax + 11.5, i);
        const anchor =
          Math.abs(Math.cos(ang)) < 0.2
            ? "middle"
            : Math.cos(ang) > 0
              ? "start"
              : "end";
        return (
          <text
            key={short}
            className="radar-label"
            x={lx.toFixed(1)}
            y={(ly + 3).toFixed(1)}
            textAnchor={anchor}
          >
            {short}
          </text>
        );
      })}
    </svg>
  );
}

export function Overview({ r, onSegment, reports, comparison, sections }) {
  const [selectedStretchIdx, setSelectedStretchIdx] = useState(null);
  const [openFactorIdx, setOpenFactorIdx] = useState(null);

  const { gap, values } = metrics(r);
  const totalPlaces = r.places.length;
  const knownCount = r.known.length;
  const missing = totalPlaces - knownCount;
  const closed = knownCount - r.open.length;
  const schedulePct = totalPlaces > 0 ? Math.round((knownCount / totalPlaces) * 100) : 0;

  const comparesRoads =
    comparison?.road != null && r.road != null && r.road > comparison.road;

  const score = r.score;
  const displayScore = score ?? r.estimatedScore ?? null;
  const radial = displayScore ?? 0;
  const scoreBandKey =
    displayScore === null
      ? "pending"
      : displayScore >= 70
        ? "high"
        : displayScore >= 50
          ? "mid"
          : "low";

  const mappedCounts = useMemo(() => {
    let activity = 0;
    let help = 0;
    let transport = 0;
    let fuel = 0;
    for (const p of r.places) {
      if (p.group === "activity") activity += 1;
      else if (["clinic", "hospital", "support"].includes(p.group)) help += 1;
      else if (p.group === "transport") transport += 1;
      else if (p.group === "fuel") fuel += 1;
    }
    return { activity, help, transport, fuel };
  }, [r.places]);

  // Estimate physical gap across all mapped shops when opening hours haven't resolved yet
  const mappedGapMetres = useMemo(() => {
    if (r.longest !== null) return null;
    const pts = r.places
      .filter((p) => p.group === "activity" && Number.isFinite(p.progress))
      .map((p) => p.progress)
      .sort((a, b) => a - b);
    if (!pts.length || !r.distance) return null;
    const seq = [0, ...pts, 1];
    let best = 0;
    for (let i = 1; i < seq.length; i += 1) {
      const span = seq[i] - seq[i - 1];
      if (span > best) best = span;
    }
    return best * r.distance;
  }, [r.longest, r.places, r.distance]);

  const placeMix = useMemo(() => {
    if (!r.places.length) return [];
    return MIX_BUCKETS.map((bucket) => {
      const count = r.places.filter((p) =>
        bucket.groups.includes(p.displayGroup),
      ).length;
      return {
        ...bucket,
        count,
        pct: Math.round((count / r.places.length) * 100),
      };
    }).filter((b) => b.count > 0);
  }, [r.places]);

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

  const summaries = [
    `${r.activity} everyday places open · ${mappedCounts.activity} mapped · ${closed} closed overall.`,
    r.road === null
      ? "Route road classes are unavailable."
      : `${km(r.road * r.distance)} of ${km(r.distance)} classified as major roads.`,
    ["hospital", "clinic", "support"]
      .map(
        (k) =>
          `${r.help.filter((p) => p.group === k).length} open (${r.places.filter((p) => p.group === k).length} mapped) ${k === "clinic" ? "clinics/pharmacies" : k === "support" ? "public support" : "hospitals"}`,
      )
      .join(" · "),
    gap.from && r.longest !== null
      ? `${km(gap.from.progress * r.distance)} to ${km(gap.to.progress * r.distance)} · ${gap.from.p.name || "Listed place"} to ${gap.to.p.name || "Listed place"}`
      : mappedGapMetres !== null
        ? `Estimated ${km(mappedGapMetres)} max gap between all mapped everyday places.`
        : "Hours coverage is insufficient.",
    r.turns === null
      ? "Turn instructions are unavailable."
      : `${(r.turns / Math.max(0.1, r.distance / 1000)).toFixed(1)} meaningful turns per km.`,
    `${r.effectiveTransportCount ?? r.transport} active Metro stations, BMTC stops, or open transport points (${mappedCounts.transport} mapped).`,
    r.camerasSummary?.mapped
      ? `${r.camerasSummary.mapped.count} mapped cameras across ${r.camerasSummary.mapped.occupied}/${r.camerasSummary.mapped.sections} sections (hub index ${r.camerasSummary.combined?.index ?? r.camerasSummary.mapped.index}/100).`
      : "Camera surveillance data pending for this corridor.",
  ];

  const activeComponents = (r.components || [])
    .map((c, idx) => ({ c, idx }))
    .filter(({ c }) => c.max > 0);
  const measuredCount = activeComponents.filter(
    ({ c }) => c.value !== null,
  ).length;

  const hasHelpObserved = r.known.some((p) =>
    ["clinic", "hospital", "support"].includes(p.group),
  );

  const pendingStatusText = (idx) => {
    if (idx === 0) return `${mappedCounts.activity} mapped`;
    if (idx === 2) return `${mappedCounts.help} mapped`;
    if (idx === 3) {
      return mappedGapMetres !== null ? `~${km(mappedGapMetres)}` : "Checking";
    }
    if (idx === 5) return `${mappedCounts.transport} stops`;
    if (idx === 6) return "Pending";
    return "Checking";
  };

  const triggerStretchSelect = (b) => {
    setSelectedStretchIdx(b.idx);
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
    });
  };

  const stretchNames = ["Start", "Early", "Midway", "Late", "Finish"];
  const stretchShort = ["Start", "Early", "Mid", "Late", "End"];

  return (
    <section className="route-overview route-overview-v2">
      {/* 1. Verdict Hero + Score Gauge */}
      <div className="overview-verdict-row">
        <div className="overview-verdict-main">
          <div className="verdict-title-line">
            <span className="verdict-dot" data-band={scoreBandKey} aria-hidden="true" />
            <h3 className="verdict-heading">
              {r.scoreBand || "Corridor overview"}
            </h3>
          </div>
          <p className="verdict-subline">
            Arrives {clock(r.start + r.time * 1000)} IST
            {r.etaMeta?.delayMin > 0 ? ` · +${r.etaMeta.delayMin}m traffic` : ""}
            {r.metroExcludedKm > 0 ? ` · Excl. ${r.metroExcludedKm} km Metro` : ""}
          </p>
          <div className="verdict-coverage-wrap">
            <div className="verdict-coverage-meta">
              <span>
                {knownCount}/{totalPlaces} open hrs verified
              </span>
              <strong>
                {r.raw.toFixed(1)}/{r.possible || 0} pts
              </strong>
            </div>
            <div className="verdict-coverage-track" aria-hidden="true">
              <div
                className="verdict-coverage-fill"
                style={{ width: `${schedulePct}%` }}
              />
            </div>
          </div>
        </div>

        <div
          className="gauge"
          data-band={scoreBandKey}
          aria-label={
            score === null
              ? "Estimated corridor activity score"
              : `Activity score ${score} out of 100`
          }
        >
          <svg viewBox="0 0 42 42" aria-hidden="true">
            <circle className="gauge-track" cx="21" cy="21" r="17" />
            <circle
              className="gauge-arc"
              cx="21"
              cy="21"
              r="17"
              pathLength="100"
              strokeDasharray={`${radial} 100`}
            />
          </svg>
          <b>
            {score !== null ? score : displayScore !== null ? `~${displayScore}` : "—"}
            <small>
              {score === null
                ? r.scoreCoveragePct
                  ? `${r.scoreCoveragePct}% data`
                  : "Est."
                : "/100"}
            </small>
          </b>
        </div>
      </div>

      {/* 2. KPI Telemetry Strip */}
      <div className="overview-kpi-strip" role="group" aria-label="Key route metrics">
        <div className="kpi-cell">
          <span className="kpi-label">Main roads</span>
          <strong className="kpi-val">
            {r.road !== null ? `${Math.round(r.road * 100)}%` : "—"}
          </strong>
          <small className="kpi-sub">
            {r.road !== null ? km(r.road * r.distance) : "Road class"}
          </small>
        </div>
        <div className="kpi-cell">
          <span className="kpi-label">Max gap</span>
          <strong className="kpi-val">
            {r.longest !== null
              ? km(r.longest)
              : mappedGapMetres !== null
                ? `~${km(mappedGapMetres)}`
                : "—"}
          </strong>
          <small className="kpi-sub">
            {r.longest !== null ? "open gap" : "mapped gap"}
          </small>
        </div>
        <div className="kpi-cell">
          <span className="kpi-label">Help &amp; med</span>
          <strong className="kpi-val">
            {hasHelpObserved ? r.help.length : mappedCounts.help}
          </strong>
          <small className="kpi-sub">
            {hasHelpObserved ? "open now" : "mapped pts"}
          </small>
        </div>
        <div className="kpi-cell">
          <span className="kpi-label">Turns</span>
          <strong className="kpi-val">{r.turns ?? "—"}</strong>
          <small className="kpi-sub">
            {r.turns != null
              ? `${(r.turns / Math.max(0.1, r.distance / 1000)).toFixed(1)} / km`
              : "route turns"}
          </small>
        </div>
      </div>

      {r.intelligenceSummary?.explanations?.length > 0 && (
        <div
          className="intel-route-reasons compact"
          aria-label="Environmental & intelligence route effects"
        >
          <strong>
            Route intelligence (
            {r.intelligenceSummary.delta >= 0
              ? `+${r.intelligenceSummary.delta}`
              : r.intelligenceSummary.delta}{" "}
            pts)
          </strong>
          <ul>
            {r.intelligenceSummary.explanations.map((line, idx) => (
              <li key={idx}>{line}</li>
            ))}
          </ul>
        </div>
      )}

      {/* 3. Visual #1: Interactive SVG Corridor Activity Skyline */}
      {stretchBuckets.length > 0 && (
        <div className="overview-visual-block">
          <div className="visual-block-head">
            <span className="visual-block-title">Corridor activity &amp; help</span>
            <div className="skyline-legend" aria-hidden="true">
              <span>
                <i className="leg-swatch mapped" />
                Mapped
              </span>
              <span>
                <i className="leg-swatch open" />
                Open
              </span>
              <span>
                <i className="leg-swatch help" />
                Help
              </span>
            </div>
          </div>

          <svg
            className="corridor-skyline-svg"
            viewBox="0 0 320 92"
            role="img"
            aria-label="Activity and help distribution across five stretches of the route"
          >
            {/* Reference gridlines */}
            <line className="skyline-grid" x1="8" y1="22" x2="312" y2="22" />
            <line className="skyline-grid" x1="8" y1="48" x2="312" y2="48" />
            <line className="skyline-axis" x1="8" y1="74" x2="312" y2="74" />

            {(() => {
              const maxMapped = Math.max(
                1,
                ...stretchBuckets.map((x) => Math.max(x.places.length, x.open)),
              );
              const colW = 304 / stretchBuckets.length;
              return stretchBuckets.map((b, i) => {
                const x0 = 8 + i * colW;
                const cx = x0 + colW / 2;
                const barW = Math.min(28, colW * 0.46);
                const mappedH = Math.max(
                  b.places.length > 0 ? 6 : 2,
                  Math.round((b.places.length / maxMapped) * 48),
                );
                const openH =
                  b.open > 0
                    ? Math.max(5, Math.round((b.open / maxMapped) * 48))
                    : 0;
                const isSelected = selectedStretchIdx === b.idx;
                const topCount = b.open > 0 ? b.open : b.places.length;
                const barTopY = 74 - mappedH;
                return (
                  <g
                    key={b.idx}
                    className={`skyline-col ${isSelected ? "selected" : ""}`}
                    onClick={() => triggerStretchSelect(b)}
                  >
                    <rect
                      className="skyline-col-hit"
                      x={x0 + 2}
                      y={6}
                      width={colW - 4}
                      height={82}
                      rx={6}
                    />
                    <rect
                      className="skyline-bar-mapped"
                      x={cx - barW / 2}
                      y={74 - mappedH}
                      width={barW}
                      height={mappedH}
                      rx={4}
                    />
                    {openH > 0 && (
                      <rect
                        className="skyline-bar-open"
                        x={cx - barW / 2}
                        y={74 - openH}
                        width={barW}
                        height={openH}
                        rx={4}
                      />
                    )}
                    {b.help > 0 && (
                      <g className="skyline-help-tag">
                        <circle
                          className="skyline-help-dot"
                          cx={cx + barW / 2 + 5}
                          cy={Math.max(14, barTopY + 4)}
                          r={3.2}
                        />
                        <text
                          className="skyline-help-num"
                          x={cx + barW / 2 + 10}
                          y={Math.max(17, barTopY + 7)}
                        >
                          {b.help}
                        </text>
                      </g>
                    )}
                    <text
                      className="skyline-top-num"
                      x={cx}
                      y={Math.max(13, barTopY - 4)}
                      textAnchor="middle"
                    >
                      {topCount}
                    </text>
                    <text
                      className="skyline-x-label"
                      x={cx}
                      y={86}
                      textAnchor="middle"
                    >
                      {stretchShort[b.idx] || `P${b.idx + 1}`}
                    </text>
                  </g>
                );
              });
            })()}
          </svg>

          <div className="skyline-stretch-tabs" role="group" aria-label="Highlight route stretch on map">
            {stretchBuckets.map((b) => {
              const isSelected = selectedStretchIdx === b.idx;
              return (
                <button
                  key={b.idx}
                  type="button"
                  className={`skyline-stretch-btn ${isSelected ? "active" : ""}`}
                  title={`Highlight ${stretchNames[b.idx]} (${Math.round(b.start * 100)}–${Math.round(b.end * 100)}%) on map`}
                  onClick={() => triggerStretchSelect(b)}
                >
                  <strong>{stretchShort[b.idx]}</strong>
                  <span>
                    {r.failed
                      ? "—"
                      : b.open > 0
                        ? `${b.open} open`
                        : `${b.places.length} pts`}
                  </span>
                  <small>{b.help} help</small>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* 4. Visual #2: Place Composition Proportional Breakdown */}
      {placeMix.length > 0 && (
        <div className="overview-visual-block">
          <div className="visual-block-head">
            <span className="visual-block-title">Corridor place mix</span>
            <span className="visual-block-meta">{totalPlaces} mapped</span>
          </div>
          <div
            className="place-mix-bar"
            role="img"
            aria-label={placeMix.map((m) => `${m.label}: ${m.count}`).join(", ")}
          >
            {placeMix.map((m) => (
              <div
                key={m.id}
                className={`place-mix-seg mix-${m.id}`}
                style={{ width: `${Math.max(3, (m.count / totalPlaces) * 100)}%` }}
                title={`${m.label}: ${m.count} (${m.pct}%)`}
              />
            ))}
          </div>
          <div className="place-mix-legend">
            {placeMix.map((m) => (
              <div className="place-mix-item" key={m.id}>
                <i className={`mix-dot mix-${m.id}`} aria-hidden="true" />
                <span className="mix-name">{m.label}</span>
                <strong className="mix-count">{m.count}</strong>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 5. Visual #3: Safety Footprint Radar + Full-Label Factor Matrix */}
      {activeComponents.length > 0 && (
        <div className="overview-visual-block">
          <div className="visual-block-head">
            <span className="visual-block-title">Safety factor footprint</span>
            <span className="visual-block-meta">
              {measuredCount}/{activeComponents.length} measured
            </span>
          </div>

          <div className="safety-radar-wrap">
            <SafetyRadarSvg components={r.components} />
            <div className="safety-radar-insights">
              <div className="radar-pts-row">
                <strong>{r.raw.toFixed(1)}</strong>
                <span>/ {r.possible || 0} active pts</span>
              </div>
              <ul className="radar-takeaways">
                {r.road !== null && (
                  <li>{Math.round(r.road * 100)}% distance on major roads</li>
                )}
                <li>
                  {mappedCounts.help} clinics, hospitals &amp; support mapped
                </li>
                <li>
                  {knownCount > 0
                    ? `${r.open.length} open · ${closed} closed · ${missing} pending hrs`
                    : `${totalPlaces} mapped places · live hours syncing`}
                </li>
                {comparesRoads && (
                  <li className="highlight-takeaway">
                    Higher major-road share than alternative
                  </li>
                )}
              </ul>
            </div>
          </div>

          <div className="factor-matrix" role="list" aria-label="Detailed scoring factors">
            {activeComponents.map(({ c, idx }) => {
              const [label, , description] = factors[idx] || [c.name, "", ""];
              const measured = c.value !== null;
              const pct = measured ? Math.round((c.value / c.max) * 100) : 0;
              const isOpen = openFactorIdx === idx;
              const barTone = !measured
                ? "pending"
                : pct >= 70
                  ? "high"
                  : pct >= 45
                    ? "mid"
                    : "low";
              return (
                <div className="factor-matrix-item" key={c.name || idx} role="listitem">
                  <button
                    type="button"
                    className="factor-matrix-row"
                    aria-expanded={isOpen}
                    onClick={() =>
                      setOpenFactorIdx((cur) => (cur === idx ? null : idx))
                    }
                  >
                    <span className="factor-matrix-name">
                      {isOpen ? (
                        <ChevronDown size={13} aria-hidden="true" />
                      ) : (
                        <ChevronRight size={13} aria-hidden="true" />
                      )}
                      {label}
                    </span>
                    <span className={`factor-matrix-track ${barTone}`} aria-hidden="true">
                      <span
                        className={`factor-matrix-fill ${barTone}`}
                        style={{ width: measured ? `${Math.max(5, pct)}%` : "100%" }}
                      />
                    </span>
                    <span className={`factor-matrix-val ${barTone}`}>
                      {measured
                        ? `${c.value.toFixed(1)}/${c.max}`
                        : pendingStatusText(idx)}
                    </span>
                  </button>
                  {isOpen && (
                    <div className="factor-matrix-detail">
                      <p>
                        {description} {summaries[idx]}
                      </p>
                      <small>
                        Observed value: <strong>{values[idx]}</strong>
                        {measured
                          ? ` · Contributes ${c.value.toFixed(1)} of ${c.max} pts`
                          : " · Awaiting open-hours verification to score"}
                      </small>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {r.coverage?.some((x) => x.state !== "complete") && (
        <div className="overview-coverage-notes">
          {r.coverage
            .filter((x) => x.state !== "complete")
            .map((x) => (
              <p key={x.key}>
                {x.label} ·{" "}
                {x.state === "limited"
                  ? "Page budget reached"
                  : "Request incomplete"}
              </p>
            ))}
        </div>
      )}
    </section>
  );
}

export function PlaceList({ r, choose }) {
  const [sort, setSort] = useState("progress");
  const [category, setCategory] = useState("all");
  const [openOnly, setOpenOnly] = useState(false);
  const [query, setQuery] = useState("");
  const [limit, setLimit] = useState(24);

  const categoryCounts = useMemo(() => {
    const counts = {};
    for (const p of r.places) {
      const k = p.displayGroup || "other";
      counts[k] = (counts[k] || 0) + 1;
    }
    return placeGroups
      .map(([key, label, color]) => ({
        key,
        label,
        color,
        count: counts[key] || 0,
      }))
      .filter((g) => g.count > 0);
  }, [r.places]);

  const groupMeta = useMemo(
    () =>
      Object.fromEntries(
        placeGroups.map(([key, label, color]) => [key, { label, color }]),
      ),
    [],
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return r.places
      .filter((p) => {
        if (category !== "all" && p.displayGroup !== category) return false;
        if (openOnly && !/open/i.test(p.status || "")) return false;
        if (q) {
          const name = (p.p?.name || "").toLowerCase();
          const grp = (groupMeta[p.displayGroup]?.label || "").toLowerCase();
          if (!name.includes(q) && !grp.includes(q)) return false;
        }
        return true;
      })
      .slice()
      .sort((a, b) => {
        if (sort === "name") {
          return (a.p?.name || "").localeCompare(b.p?.name || "");
        }
        if (sort === "open") {
          const aOpen = /open/i.test(a.status || "") ? 0 : 1;
          const bOpen = /open/i.test(b.status || "") ? 0 : 1;
          if (aOpen !== bOpen) return aOpen - bOpen;
        }
        return a[sort === "metres" ? "metres" : "progress"] -
          b[sort === "metres" ? "metres" : "progress"];
      });
  }, [r.places, category, openOnly, query, sort, groupMeta]);

  const visible = filtered.slice(0, limit);
  const openTotal = r.open?.length || 0;

  return (
    <section className="places-dir-card" aria-label="Places along this route">
      <div className="places-dir-head">
        <div>
          <h4>Places along corridor</h4>
          <small>
            {r.places.length} mapped
            {openTotal > 0 ? ` · ${openTotal} verified open` : ""}
          </small>
        </div>
        {openTotal > 0 && (
          <button
            type="button"
            className={`places-open-filter ${openOnly ? "active" : ""}`}
            aria-pressed={openOnly}
            onClick={() => {
              setOpenOnly((v) => !v);
              setLimit(24);
            }}
          >
            Open only ({openTotal})
          </button>
        )}
      </div>

      <div className="places-dir-controls">
        <div className="places-search-box">
          <SearchIcon size={13} className="places-search-ic" aria-hidden="true" />
          <input
            type="search"
            value={query}
            placeholder={`Search ${r.places.length} places…`}
            aria-label="Filter places along route"
            onChange={(e) => {
              setQuery(e.target.value);
              setLimit(24);
            }}
          />
          {query && (
            <button
              type="button"
              aria-label="Clear place filter"
              onClick={() => setQuery("")}
            >
              <X size={12} />
            </button>
          )}
        </div>

        <div className="places-sort-seg" role="group" aria-label="Sort places">
          {[
            ["progress", "Along route"],
            ["metres", "Nearest"],
            ["name", "A–Z"],
          ].map(([k, lbl]) => (
            <button
              key={k}
              type="button"
              aria-pressed={sort === k}
              onClick={() => setSort(k)}
            >
              {lbl}
            </button>
          ))}
        </div>
      </div>

      {categoryCounts.length > 0 && (
        <div className="places-cat-chips" role="group" aria-label="Filter by place type">
          <button
            type="button"
            className={`places-cat-chip ${category === "all" ? "active" : ""}`}
            onClick={() => {
              setCategory("all");
              setLimit(24);
            }}
          >
            All <span>{r.places.length}</span>
          </button>
          {categoryCounts.map((g) => (
            <button
              key={g.key}
              type="button"
              className={`places-cat-chip ${category === g.key ? "active" : ""}`}
              onClick={() => {
                setCategory((cur) => (cur === g.key ? "all" : g.key));
                setLimit(24);
              }}
            >
              <i
                className="places-cat-dot"
                style={{ background: g.color }}
                aria-hidden="true"
              />
              {g.label} <span>{g.count}</span>
            </button>
          ))}
        </div>
      )}

      {filtered.length === 0 ? (
        <p className="places-empty-msg">
          No matching places for this filter.
        </p>
      ) : (
        <div className="places-dir-list" role="list">
          {visible.map((p) => {
            const meta = groupMeta[p.displayGroup] || {
              label: "Place",
              color: "#94a3b8",
            };
            const isOpen = /open/i.test(p.status || "");
            const isClosed = /closed/i.test(p.status || "");
            const statusTone = isOpen ? "open" : isClosed ? "closed" : "pending";
            const statusText = isOpen
              ? "Open"
              : isClosed
                ? "Closed"
                : "Hrs n/a";
            return (
              <button
                key={p.id}
                type="button"
                role="listitem"
                className="places-dir-item"
                onClick={() => choose(p.id)}
              >
                <span
                  className="places-item-dot"
                  style={{ background: meta.color }}
                  aria-hidden="true"
                />
                <span className="places-item-main">
                  <strong>{p.p?.name || meta.label}</strong>
                  <small>
                    {meta.label} · {Math.round(p.metres)} m off route ·{" "}
                    {Math.round((p.progress || 0) * 100)}% in
                  </small>
                </span>
                <span className={`places-item-status ${statusTone}`}>
                  {statusText}
                </span>
                <ChevronRight size={13} className="places-item-chev" aria-hidden="true" />
              </button>
            );
          })}
          {filtered.length > visible.length && (
            <button
              type="button"
              className="places-show-more-btn"
              onClick={() => setLimit((n) => n + 40)}
            >
              Show {Math.min(40, filtered.length - visible.length)} more ({filtered.length - visible.length} remaining)
            </button>
          )}
        </div>
      )}
    </section>
  );
}
