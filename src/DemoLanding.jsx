import React, { useState } from "react";
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Bike,
  Car,
  Cctv,
  ChevronDown,
  Clock3,
  Compass,
  Construction,
  Footprints,
  GitBranch,
  Layers,
  MapPin,
  MessageCircle,
  Navigation,
  Route,
  ShieldCheck,
  Store,
  Users,
} from "lucide-react";
import "./demo-landing.css";

const ROUTES = {
  a: {
    id: "a",
    label: "Route A · Fastest Exit",
    tag: "Shorter ETA · Quiet stretch",
    eta: { walk: 21, bike: 9, drive: 8 },
    km: "1.7 km",
    score: { walk: "42–55", bike: "54–66", drive: "54–66" },
    confidence: "Partial",
    openPlaces: { walk: "14 open / 62 known", bike: "14 open / 62 known", drive: "14 open / 62 known" },
    maxGap: "540 m quiet gap",
    cameras: "2 cameras · 1 of 4 sections",
    activity: "Moderate -> Quiet after 9 PM",
    path: "M96 294 L152 252 L212 252 L248 206 L310 206 L346 164 L414 164 L468 102 L506 72",
    segments: [
      { d: "M96 294 L152 252 L212 252", color: "#c5f36a" },
      { d: "M212 252 L248 206 L310 206", color: "#f59e0b" },
      { d: "M310 206 L346 164 L414 164 L468 102 L506 72", color: "#38bdf8" },
    ],
    via: null,
    badgePos: { x: 256, y: 178 },
  },
  b: {
    id: "b",
    label: "Route B · Active Main Corridor",
    tag: "Recommended · More open shops",
    eta: { walk: 24, bike: 10, drive: 9 },
    km: "1.9 km",
    score: { walk: "76–84", bike: "80–88", drive: "80–88" },
    confidence: "Known",
    openPlaces: { walk: "46 open / 58 known", bike: "46 open / 58 known", drive: "46 open / 58 known" },
    maxGap: "165 m max gap",
    cameras: "9 cameras · 4 of 4 sections",
    activity: "High Activity along 100 Ft Rd",
    path: "M96 294 L118 228 L178 164 L258 134 L348 118 L428 118 L506 72",
    segments: [
      { d: "M96 294 L118 228 L178 164", color: "#84cc16" },
      { d: "M178 164 L258 134 L348 118", color: "#c5f36a" },
      { d: "M348 118 L428 118 L506 72", color: "#84cc16" },
    ],
    via: null,
    badgePos: { x: 235, y: 98 },
  },
  custom: {
    id: "custom",
    label: "Custom · Prefer Road (V1)",
    tag: "Picked on map · Scored live",
    eta: { walk: 25, bike: 11, drive: 10 },
    km: "2.0 km",
    score: { walk: "79–87", bike: "77–85", drive: "77–85" },
    confidence: "Known",
    openPlaces: { walk: "51 open / 60 known", bike: "51 open / 60 known", drive: "51 open / 60 known" },
    maxGap: "140 m max gap",
    cameras: "8 cameras · 3 of 4 sections",
    activity: "Very Active · Commercial market",
    path: "M96 294 L172 294 L276 280 L388 236 L448 170 L506 72",
    segments: [
      { d: "M96 294 L172 294 L276 280", color: "#c5f36a" },
      { d: "M276 280 L388 236", color: "#84cc16" },
      { d: "M388 236 L448 170 L506 72", color: "#c5f36a" },
    ],
    via: { x: 388, y: 236 },
    badgePos: { x: 318, y: 244 },
  },
};

const MODES = [
  { id: "walk", label: "Walking", Icon: Footprints },
  { id: "bike", label: "2-Wheeler", Icon: Bike },
  { id: "drive", label: "Car", Icon: Car },
];

const SHOPS = [
  { x: 132, y: 210, open: true, title: "Pharmacy · Open till 11 PM" },
  { x: 186, y: 158, open: true, title: "Supermarket · Open 24h" },
  { x: 254, y: 132, open: true, title: "Cafe · Closes 11:30 PM" },
  { x: 342, y: 116, open: true, title: "Clinic & ATM · Open" },
  { x: 422, y: 114, open: true, title: "Metro exit · Open" },
  { x: 274, y: 278, open: true, title: "Bakery · Open till 10:30 PM" },
  { x: 382, y: 232, open: true, title: "Medical store · Open" },
  { x: 266, y: 210, open: false, title: "Office block · Closed at passing time" },
];

const CAMERAS = [
  { x: 176, y: 168 },
  { x: 260, y: 138 },
  { x: 350, y: 122 },
  { x: 432, y: 118 },
  { x: 280, y: 278 },
  { x: 392, y: 230 },
];

const FORMULA_BY_MODE = {
  walk: [
    ["Open places along the route", 25, "Shops, eateries & daily services open at passing time"],
    ["Open help points nearby", 25, "Pharmacies, clinics, hospitals, fuel & police stations"],
    ["Fewer gaps between open places", 25, "Avoids long silent stretches without open storefronts"],
    ["Transport locations listed open", 10, "Active metro stations, bus stops & transit hubs"],
    ["Fewer turns", 5, "Simpler navigation with fewer isolated side-street turns"],
    ["Distance on main roads", 0, "Zero penalty for safe pedestrian commercial streets"],
  ],
  ride: [
    ["Open places along the route", 25, "Businesses & food stops active when you pass them"],
    ["Distance on main roads", 15, "Higher share on primary, secondary & arterial roads"],
    ["Open help points nearby", 15, "Medical, fuel, ATM & public support points within range"],
    ["Fewer gaps between open places", 15, "Keeps unlit or quiet commercial gaps as short as possible"],
    ["Fewer turns", 10, "Smoother main-corridor flow with fewer back-lane turns"],
    ["Transport locations listed open", 10, "Active transit interchanges along the corridor"],
  ],
};

function DemoRoutePreview() {
  const [routeId, setRouteId] = useState("b");
  const [mode, setMode] = useState("walk");
  const active = ROUTES[routeId];

  return (
    <div className="dl-preview">
      <div className="dl-preview-head">
        <span>
          <Layers size={16} /> Evening Corridor Comparison
        </span>
        <div className="dl-mode-pills" role="group" aria-label="Travel mode">
          {MODES.map(({ id, label, Icon }) => (
            <button
              key={id}
              type="button"
              aria-pressed={mode === id}
              onClick={() => setMode(id)}
            >
              <Icon size={13} /> {label}
            </button>
          ))}
        </div>
      </div>

      <div className="dl-map-box">
        <svg
          className="dl-svg-map"
          viewBox="0 0 600 355"
          role="img"
          aria-label={`Sample comparison map showing ${active.label}`}
        >
          <defs>
            <pattern
              id="dl-grid"
              patternUnits="userSpaceOnUse"
              width="76"
              height="58"
              patternTransform="rotate(-8) skewX(-10)"
            >
              <rect width="76" height="58" fill="#0f181b" />
              <rect x="4" y="4" width="28" height="21" rx="2" fill="#172326" stroke="#26373b" />
              <rect x="37" y="4" width="35" height="21" rx="2" fill="#172326" stroke="#26373b" />
              <rect x="4" y="30" width="20" height="23" rx="2" fill="#172326" stroke="#26373b" />
              <rect x="29" y="30" width="43" height="23" rx="2" fill="#172326" stroke="#26373b" />
            </pattern>
          </defs>
          <rect width="600" height="355" fill="url(#dl-grid)" />

          {/* Background street grid */}
          {[
            "M-10 300 L590 250",
            "M15 245 L580 100",
            "M80 15 L155 340",
            "M280 5 L235 350",
            "M440 15 L405 340",
          ].map((d) => (
            <path key={d} d={d} stroke="#28383c" strokeWidth="6" fill="none" />
          ))}

          {/* Inactive route outlines (clickable) */}
          {Object.values(ROUTES)
            .filter((r) => r.id !== routeId)
            .map((r) => (
              <path
                key={r.id}
                d={r.path}
                fill="none"
                stroke="#64748b"
                strokeOpacity="0.45"
                strokeWidth="3.5"
                strokeDasharray="6 5"
                style={{ cursor: "pointer" }}
                onClick={() => setRouteId(r.id)}
              />
            ))}

          {/* Active route colored by street activity */}
          {active.segments.map((seg, idx) => (
            <path
              key={idx}
              d={seg.d}
              fill="none"
              stroke={seg.color}
              strokeWidth="6.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          ))}
          <path
            d={active.path}
            fill="none"
            stroke="#f7ffe0"
            strokeWidth="2"
            strokeDasharray="5 26"
            className="dl-flow"
          />

          {/* Open / closed shop pins along corridors */}
          {SHOPS.map((s, i) => (
            <g key={i} transform={`translate(${s.x} ${s.y})`}>
              <circle
                r="5.5"
                fill={s.open ? "#c5f36a" : "#64748b"}
                stroke="#0b1011"
                strokeWidth="1.5"
              />
            </g>
          ))}

          {/* CCTV surveillance nodes */}
          {CAMERAS.map((c, i) => (
            <g key={i} transform={`translate(${c.x} ${c.y})`}>
              <circle r="9" fill="#38bdf8" fillOpacity="0.18" />
              <circle r="4" fill="#38bdf8" stroke="#0b1011" strokeWidth="1.4" />
            </g>
          ))}

          {/* Start & Destination markers */}
          <g transform="translate(96 294)">
            <circle r="16" fill="#60d6ca" fillOpacity="0.18" />
            <circle r="8" fill="#101a1a" stroke="#60d6ca" strokeWidth="3" />
            <text x="-10" y="-15" fill="#d1fae5" fontSize="10" fontFamily="Consolas, monospace">
              START
            </text>
          </g>
          <g transform="translate(506 72)">
            <circle r="16" fill="#c5f36a" fillOpacity="0.2" />
            <circle r="8" fill="#101a1a" stroke="#c5f36a" strokeWidth="3" />
            <text x="-38" y="-14" fill="#ecfccb" fontSize="10" fontFamily="Consolas, monospace">
              DEST
            </text>
          </g>

          {/* Custom via V1 badge if custom path selected */}
          {active.via && (
            <g transform={`translate(${active.via.x} ${active.via.y})`}>
              <circle r="11" fill="#38bdf8" stroke="#0b1011" strokeWidth="2.5" />
              <text
                x="-6"
                y="3.5"
                fill="#0b1011"
                fontSize="9"
                fontWeight="800"
                fontFamily="Consolas, monospace"
              >
                V1
              </text>
            </g>
          )}

          {/* Floating score pill */}
          <g transform={`translate(${active.badgePos.x} ${active.badgePos.y})`}>
            <rect width="134" height="24" rx="6" fill="#c5f36a" />
            <text
              x="9"
              y="16"
              fill="#14200f"
              fontSize="11.5"
              fontWeight="800"
              fontFamily="Inter, Segoe UI, sans-serif"
            >
              {active.score[mode]}/100 · {active.eta[mode]} min
            </text>
          </g>
        </svg>

        <div className="dl-map-legend">
          <span>
            <i style={{ background: "#c5f36a" }} /> Open shop at passing time
          </span>
          <span>
            <i style={{ background: "#38bdf8" }} /> CCTV spot
          </span>
          <span>
            <i style={{ background: "#f59e0b" }} /> Quiet gap
          </span>
        </div>
        <span className="dl-north">
          <Compass size={14} /> N
        </span>
      </div>

      <div className="dl-preview-foot">
        <div className="dl-route-tabs" role="tablist" aria-label="Choose preview route">
          {Object.values(ROUTES).map((r) => (
            <button
              key={r.id}
              type="button"
              aria-pressed={routeId === r.id}
              onClick={() => setRouteId(r.id)}
            >
              <strong>{r.id === "custom" ? "Custom (V1)" : `Route ${r.id.toUpperCase()}`}</strong>
              <small>{r.eta[mode]} min · {r.km}</small>
            </button>
          ))}
        </div>

        <div className="dl-metrics-grid" aria-live="polite">
          <div>
            <small>Activity score ({active.confidence})</small>
            <strong>{active.score[mode]} / 100</strong>
          </div>
          <div>
            <small>At passing time (IST)</small>
            <strong>{active.openPlaces[mode]}</strong>
          </div>
          <div>
            <small>Max quiet gap</small>
            <strong>{active.maxGap}</strong>
          </div>
          <div>
            <small>CCTV coverage (60m)</small>
            <strong>{active.cameras}</strong>
          </div>
        </div>
      </div>
    </div>
  );
}

export function DemoLanding({ user, onOpenDialog, onCommunityGoogleSignIn }) {
  const [formulaMode, setFormulaMode] = useState("walk");
  const formulaRows = FORMULA_BY_MODE[formulaMode];

  return (
    <main id="top" className="demo-page">
      {/* HERO */}
      <section className="dl-hero">
        <div className="wrap dl-hero-grid">
          <div className="dl-copy">
            <div className="eyebrow">
              <i /> PASSING-TIME ROUTE INTELLIGENCE
            </div>
            <h1>
              Know which streets stay
              <br />
              <em>active & safe.</em>
            </h1>
            <p className="dl-lead">
              Most maps optimize for distance alone. WAYORA compares multiple exits
              and parallel corridors side-by-side—checking which shops, clinics,
              and transit stops are open at the exact minute you pass them, mapping
              CCTV coverage, and letting you click your own preferred road.
            </p>
            <div className="cta">
              <a className="primary" href="/explore">
                Compare routes now <ArrowRight />
              </a>
              <a className="secondary" href="#formula">
                How scoring works <ChevronDown />
              </a>
            </div>
            <div className="dl-trust-chips">
              <span>
                <Clock3 size={14} /> Checked at IST passing time
              </span>
              <span>
                <Cctv size={14} /> 2,557 mapped Bengaluru CCTVs
              </span>
              <span>
                <Store size={14} /> 52,936+ local shops & help points
              </span>
            </div>
          </div>

          <DemoRoutePreview />
        </div>
      </section>

      {/* CORE PILLARS */}
      <section id="discover" className="wrap dl-section">
        <div className="kicker">Core Idea</div>
        <h2>More than ETA: see what is open when you get there.</h2>
        <p className="dl-sub">
          A road that feels busy at 5 PM can be completely shut at 10:30 PM. WAYORA
          evaluates corridor activity around your chosen departure time instead of
          showing static map labels.
        </p>

        <div className="dl-cards">
          <article className="dl-card">
            <div className="dl-card-icon lime">
              <Clock3 size={24} />
            </div>
            <h3>Passing-Time Open Hours</h3>
            <p>
              Combines OpenStreetMap, Geoapify, Bengaluru Overture Maps tiles, and
              live Google Maps matching to show whether each shop, pharmacy, ATM, or
              station is open when you pass it—directly on marker click.
            </p>
          </article>

          <article className="dl-card">
            <div className="dl-card-icon teal">
              <GitBranch size={24} />
            </div>
            <h3>Multiple Exits & Prefer Road</h3>
            <p>
              Never get trapped in one default path. Compare start-exit alternatives
              and parallel corridors, or click <strong>Prefer road</strong> right on
              any street you trust to route through it and score it live.
            </p>
          </article>

          <article className="dl-card">
            <div className="dl-card-icon sky">
              <Cctv size={24} />
            </div>
            <h3>CCTV & Street Activity Context</h3>
            <p>
              Toggle mapped surveillance camera spots (weighted by density and spread
              across 500 m segments), inspect the 4-tier Street Activity overlay, and
              filter elements strictly within your 150–500 m corridor.
            </p>
          </article>
        </div>

        <div className="dl-usecase-panel">
          <div className="dl-usecase-copy">
            <small className="dl-usecase-tag">SOLO & LATE-EVENING TRAVEL</small>
            <h3>Built for late-evening commutes & solo travel.</h3>
            <p>
              Especially when women, shift workers, students, or solo commuters head
              home after hours, shortest ETA is rarely the best decision. WAYORA
              surfaces street-level context before stepping out—without making
              false safety promises.
            </p>
          </div>
          <div className="dl-usecase-grid">
            <div className="dl-usecase-item">
              <Route size={18} />
              <div>
                <strong>Avoid isolated shortcuts</strong>
                <p>Compare start-exit options and dark gaps between open storefronts before committing to a turn.</p>
              </div>
            </div>
            <div className="dl-usecase-item">
              <Store size={18} />
              <div>
                <strong>Spot open help points</strong>
                <p>See pharmacies, clinics, hospitals, fuel stations, and police support open at the minute you pass.</p>
              </div>
            </div>
            <div className="dl-usecase-item">
              <Navigation size={18} />
              <div>
                <strong>Pick familiar main roads</strong>
                <p>Use Prefer road to steer routes onto busier commercial streets instead of unfamiliar back-lanes.</p>
              </div>
            </div>
            <div className="dl-usecase-item">
              <Cctv size={18} />
              <div>
                <strong>See mapped CCTV spread</strong>
                <p>Inspect surveillance spots within 60 m and section coverage across each 500 m stretch.</p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* MODE-ADAPTIVE SCORING FORMULA */}
      <section id="formula" className="dl-band">
        <div className="wrap dl-section dl-formula-grid">
          <div>
            <div className="kicker">Mode-Adaptive Scoring</div>
            <h2>Walking needs different evidence than driving.</h2>
            <p className="dl-sub">
              WAYORA automatically shifts its 90-point formula weights depending on
              your travel mode. Switch modes to see how each signal is weighed—plus
              CCTV context shown openly in Route Insights.
            </p>

            <div className="dl-formula-tabs" role="tablist" aria-label="Formula travel mode">
              <button
                type="button"
                aria-pressed={formulaMode === "walk"}
                onClick={() => setFormulaMode("walk")}
              >
                <Footprints size={16} /> Walking weights
              </button>
              <button
                type="button"
                aria-pressed={formulaMode === "ride"}
                onClick={() => setFormulaMode("ride")}
              >
                <Bike size={16} /> Two-wheeler / Car weights
              </button>
            </div>

            <div className="dl-cctv-callout">
              <Cctv size={18} />
              <div>
                <strong>Camera coverage context (Route Insights)</strong>
                <p>
                  Evaluated within 60 m of your route: 60% camera count density +
                  40% spread across 500 m segments—displayed transparently alongside
                  the score.
                </p>
              </div>
            </div>
          </div>

          <div className="dl-formula-card">
            <div className="dl-formula-card-head">
              <span>90-Point Raw Score Criteria</span>
              <small>{formulaMode === "walk" ? "WALKING" : "2-WHEELER / CAR"}</small>
            </div>
            {formulaRows.map(([name, pts, note]) => (
              <div className="dl-formula-row" key={name}>
                <div className="dl-formula-row-top">
                  <span>{name}</span>
                  <strong>{pts} pts</strong>
                </div>
                <div className="dl-bar-track">
                  <div
                    className="dl-bar-fill"
                    style={{ width: `${(pts / 25) * 100}%` }}
                  />
                </div>
                <small>{note}</small>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* HOW IT WORKS */}
      <section id="how" className="wrap dl-section">
        <div className="kicker">How it works</div>
        <h2>From start to destination in three practical checks.</h2>
        <div className="steps">
          <div>
            <small>
              01 <Navigation size={18} />
            </small>
            <h3>Set route, mode & departure time</h3>
            <p>
              Pick Walking, Two-wheeler, or Car, set your 150–500 m inspection
              band, and pick the exact IST departure time.
            </p>
          </div>
          <div>
            <small>
              02 <Route size={18} />
            </small>
            <h3>Compare corridors or pick a road</h3>
            <p>
              Review up to 4 logical exit and corridor alternatives, or drop a
              custom via point on a road you already feel comfortable taking.
            </p>
          </div>
          <div>
            <small>
              03 <Activity size={18} />
            </small>
            <h3>Inspect insights before leaving</h3>
            <p>
              Click any shop on the map for immediate opening hours, check quiet gaps
              between open stores, and open Route Insights for CCTV spread & breakdown.
            </p>
          </div>
        </div>
      </section>

      {/* HONESTY + COMMUNITY REPORTS */}
      <section id="community" className="dl-band">
        <div className="wrap dl-section split">
          <div className="dl-principles-col">
            <div className="kicker">Honest Evidence</div>
            <h2>
              Clear about what is known.
              <br />
              <em>Honest about gaps.</em>
            </h2>
            <p className="dl-sub" style={{ marginTop: 14 }}>
              When business hours are missing, WAYORA keeps those places on the map
              and displays a <strong>Partial</strong> confidence score range instead
              of guessing whether a street is open or safe.
            </p>
            <div className="dl-principles-list">
              <div className="principle">
                <h3>
                  <ShieldCheck size={17} /> Known vs Unknown separation
                </h3>
                <p>
                  Every route shows exact counts like <code>194 / 1898 known hours</code> so
                  you know how much of the score rests on verified schedules.
                </p>
              </div>
              <div className="principle">
                <h3>
                  <Users size={17} /> Verified street reports on the map
                </h3>
                <p>
                  Community observations stay separated from unverified rumors, giving
                  context on footpath closures, road work, or crossings.
                </p>
              </div>
            </div>
          </div>

          <div className="reports">
            <small>GROUND OBSERVATION CATEGORIES</small>
            {[
              [Footprints, "Blocked footpath", "Forces pedestrians onto busy carriageways"],
              [Construction, "Temporary construction or obstruction", "Narrows active shoulder space"],
              [AlertTriangle, "Crossing signal or junction hazard", "High-friction pedestrian intersections"],
              [MessageCircle, "Road & street-level observation", "Verified community context when moderated"],
            ].map(([Icon, title, sub]) => (
              <div key={title}>
                <Icon />
                <span>
                  {title}
                  <small>{sub}</small>
                </span>
              </div>
            ))}
          </div>
        </div>

        <div className="wrap comm-showcase">
          <div className="comm-showcase-copy">
            <small className="kicker">BENGALURU COMMUTER CIRCLE</small>
            <h2>Enter the Wayora Community Hub</h2>
            <p>
              See real-time ~120 m fuzzed human intensity across Bengaluru streets, read
              permanent street-safety reports from verified commuters, and share
              safe-arrival or companion check-ins.
            </p>
            <div className="cta" style={{ marginBottom: 10 }}>
              {user ? (
                <a className="primary" href="/community">
                  Enter Community Hub <ArrowRight />
                </a>
              ) : (
                <button
                  type="button"
                  className="primary"
                  onClick={() =>
                    onCommunityGoogleSignIn
                      ? onCommunityGoogleSignIn()
                      : onOpenDialog("Join the community")
                  }
                >
                  Sign in with Google &amp; Enter <ArrowRight />
                </button>
              )}
              <a className="secondary" href="/community">
                Preview Community Hub
              </a>
            </div>
            <small className="comm-showcase-note">
              <ShieldCheck size={14} /> 1-click Google Sign-In · Permanent street reports (no
              expiry) · ~120 m fuzzed privacy
            </small>
          </div>
          <div className="comm-showcase-cards">
            <div className="comm-mini-card">
              <Activity size={17} />
              <strong>Live Human Intensity</strong>
              <span>Opt-in ~120 m street footfall heatmap</span>
            </div>
            <div className="comm-mini-card">
              <MessageCircle size={17} />
              <strong>Permanent Street Feed</strong>
              <span>Reports stay saved — zero disappearance timer</span>
            </div>
            <div className="comm-mini-card">
              <Users size={17} />
              <strong>Companion &amp; Escort Pings</strong>
              <span>Coordinate nearby Metro / BMTC walks</span>
            </div>
            <div className="comm-mini-card">
              <MapPin size={17} />
              <strong>Direct Route Handoff</strong>
              <span>Jump from any community tip to Safe Explorer</span>
            </div>
          </div>
        </div>
      </section>

      {/* FINAL CTA */}
      <section className="last">
        <div className="wrap">
          <h2>Plan your next evening trip with street-level clarity.</h2>
          <p>
            Compare real routes, live business hours, preferred roads, and CCTV
            coverage in the interactive WAYORA Explorer.
          </p>
          <div className="cta" style={{ justifyContent: "center" }}>
            <a className="primary" href="/explore">
              Open Route Explorer <ArrowRight />
            </a>
          </div>
        </div>
      </section>

      <footer className="wrap">
        <a className="brand" href="/#top" aria-label="Wayora home">
          <svg width="36" height="36" viewBox="0 0 36 36" aria-hidden="true">
            <path
              fill="#c5f36a"
              d="M2 6h7l3 15 5-10h6L12 32H7zm19 18L30 5h6L22 32h-6z"
            />
          </svg>
          WAYORA
        </a>
        <p>Know more than the way.</p>
        <div className="footnav">
          <a href="#discover">Core idea</a>
          <a href="#formula">Scoring</a>
          <a href="#how">How it works</a>
          <a href="#community">Honest evidence</a>
          <button type="button" onClick={() => onOpenDialog("Privacy")}>
            Privacy
          </button>
          <button type="button" onClick={() => onOpenDialog("Contact")}>
            Contact
          </button>
        </div>
        <small>
          WAYORA surfaces open business hours, road structure, mapped camera
          positions, and community observations to support route awareness. It does
          not guarantee personal safety; hours and local conditions can change.
        </small>
      </footer>
    </main>
  );
}
