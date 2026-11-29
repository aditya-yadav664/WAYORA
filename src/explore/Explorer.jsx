import { Bike, CarFront, Footprints } from "lucide-react";
import { Community, ReportInfo, useReports } from "./Community";
import BusinessDiscovery from "./BusinessDiscovery";
import React, { useEffect, useRef, useState } from "react";
import { DateTime } from "luxon";
import Search from "./Search";
import Atlas from "./Atlas";
import { apiKey, candidates, corridor, detail } from "./api";
import { analyse, zone } from "./analysis";
import { groups } from "./config";
import { PlaceInfo, Results } from "./Results";
import "./explore.css";
export default function Explorer({ user, login }) {
  const community = useReports();
  useEffect(() => {
    community.mark(null);
    community.pick(false);
  }, [user?.id]);
  const [from, setFrom] = useState({ label: "" }),
    [to, setTo] = useState({ label: "" }),
    [mode, setMode] = useState("walk"),
    [date, setDate] = useState(() =>
      DateTime.now().setZone(zone).toFormat("yyyy-MM-dd'T'HH:mm"),
    );
  const [routes, setRoutes] = useState([]),
    [selected, select] = useState(""),
    [place, pick] = useState(""),
    [filters, filter] = useState(Object.keys(groups)),
    [alternatives, toggle] = useState(true),
    [message, note] = useState(""),
    [busy, work] = useState(false),
    [drawer, expand] = useState(true);
  const [discovery, openDiscovery] = useState(null);
  const controller = useRef(null),
    locateId = useRef(0);
  function invalidate() {
    openDiscovery(null);
    controller.current?.abort();
    locateId.current++;
    work(false);
    setRoutes([]);
    pick("");
    note("");
  }
  useEffect(
    () => () => {
      controller.current?.abort();
      locateId.current++;
    },
    [],
  );
  async function compare(e, nextMode = mode) {
    e?.preventDefault();
    openDiscovery(null);
    controller.current?.abort();
    const c = new AbortController();
    controller.current = c;
    work(true);
    pick("");
    setRoutes([]);
    note("Finding distinct routes…");
    try {
      const start = DateTime.fromISO(date, { zone }).toMillis();
      if (!Number.isFinite(start))
        throw Error("Choose a valid departure time.");
      const a = from,
        b = to;
      if (!a.coords || !b.coords) throw Error("Select both addresses first.");
      const result = await candidates(a.coords, b.coords, nextMode, c.signal),
        out = [];
      for (const [i, r] of result.routes.entries()) {
        note(
          "Checking places along route " +
            (i + 1) +
            " of " +
            result.routes.length +
            "…",
        );
        const analysed = analyse(r, await corridor(r, c.signal), start);
        out.push(analysed);
        c.signal.throwIfAborted();
        setRoutes((current) => [...current, analysed]);
        if (i === 0) select(out[0].id);
      }
      c.signal.throwIfAborted();

      note(
        (out.length === 1
          ? "One distinct route returned."
          : "Compare " + out.length + " distinct routes.") +
          (result.failed ? " Some routing requests failed." : ""),
      );
    } catch (e) {
      if (!c.signal.aborted) note(e.message || "Comparison failed. Try again.");
    } finally {
      if (!c.signal.aborted) work(false);
    }
  }
  function locate() {
    invalidate();
    const id = locateId.current;
    if (!navigator.geolocation) {
      note("Location unavailable. Type a starting address.");
      return;
    }
    note("Locating your starting point…");
    navigator.geolocation.getCurrentPosition(
      (p) => {
        if (id === locateId.current) {
          setFrom({
            label: "Current location",
            coords: [p.coords.longitude, p.coords.latitude],
          });
          note("");
        }
      },
      () => {
        if (id === locateId.current)
          note("Location unavailable. Type a starting address.");
      },
      { timeout: 10000 },
    );
  }
  const r = routes.find((x) => x.id === selected),
    poi = r?.places.find((p) => p.id === place);
  useEffect(() => {
    if (!poi || poi.schedule || poi.detailsChecked || poi.detailFailed) return;
    const c = new AbortController();
    async function enrich() {
      let extra,
        failed = false;
      try {
        extra = await detail(poi.id, c.signal);
      } catch {
        failed = true;
      }
      if (c.signal.aborted) return;
      setRoutes((current) =>
        current.map((route) => {
          if (route.id !== selected) return route;
          const places = route.places.map((p) =>
            p.id === poi.id
              ? {
                  ...p,
                  p: { ...p.p, ...extra },
                  detailsChecked: true,
                  detailFailed: failed,
                }
              : p,
          );
          return analyse(route, { ...route, places }, route.start);
        }),
      );
    }
    enrich();
    return () => c.abort();
  }, [poi, selected]);
  return (
    <main className="explore-app">
      <button
        className="drawer-toggle"
        aria-expanded={drawer}
        onClick={() => expand(!drawer)}
      >
        {drawer ? "Hide journey panel" : "Plan & compare routes"}
      </button>
      <aside className={drawer ? "journey" : "journey collapsed"}>
        <div className="kicker">WAYORA / EXPLORE</div>
        <h1>Plan your journey.</h1>
        <p>Compare street activity along routes in India.</p>
        <form onSubmit={compare}>
          <Search
            label="From"
            value={from}
            change={(v) => {
              invalidate();
              setFrom(v);
            }}
          />
          <button type="button" className="locate" onClick={locate}>
            Use current location
          </button>
          <Search
            label="To"
            value={to}
            bias={from.coords}
            change={(v) => {
              invalidate();
              setTo(v);
            }}
          />
          <fieldset className="travel-modes">
            <legend>Travel mode</legend>
            {[
              ["bicycle", "Cycle", Bike],
              ["drive", "Car", CarFront],
              ["walk", "Walk", Footprints],
            ].map(([value, label, Icon]) => (
              <button
                key={value}
                type="button"
                aria-pressed={mode === value}
                onClick={() => {
                  if (mode === value) return;
                  invalidate();
                  setMode(value);
                  if (from.coords && to.coords) compare(null, value);
                }}
              >
                <Icon aria-hidden="true" size={23} />
                {label}
              </button>
            ))}
          </fieldset>
          <label>
            Departure · India Standard Time
            <input
              type="datetime-local"
              required
              value={date}
              onChange={(e) => {
                invalidate();
                setDate(e.target.value);
              }}
            />
          </label>
          <button
            className="primary"
            disabled={busy || !apiKey || !from.coords || !to.coords}
          >
            {busy ? "Comparing…" : "Compare routes"}
          </button>
        </form>
        <p role="status">
          {apiKey
            ? message
            : "Geoapify key missing. Configure VITE_GEOAPIFY_API_KEY."}
        </p>
        {routes.map((x, i) => (
          <button
            className="route-card"
            aria-pressed={selected === x.id}
            key={x.id}
            onClick={() => {
              select(x.id);
              pick("");
            }}
          >
            <strong>
              Route {String.fromCharCode(65 + i)} · {Math.ceil(x.time / 60)} min
            </strong>
            <span>
              {(x.distance / 1000).toFixed(2)} km · {x.id.replace("_", " ")}
              {x.time === Math.min(...routes.map((y) => y.time))
                ? " · Fastest"
                : ""}
            </span>
            <span>
              {x.score === null
                ? `Partial · ${Math.round((x.raw / 90) * 100)}–${Math.ceil(((x.raw + 90 - x.possible) / 90) * 100)}/100`
                : x.score + "/100 activity"}{" "}
              · {x.known.length}/{x.places.length} known hours
            </span>
          </button>
        ))}
        {r && (
          <>
            <details>
              <summary>Nearby places</summary>
              <p>
                Google Maps information near selected sections of your journey.
              </p>
              <button
                className="secondary"
                onClick={() => openDiscovery({ routeId: r.id })}
              >
                Explore places around route
              </button>
            </details>
            <Results r={r} />
          </>
        )}
        <details>
          <summary>Map layers & legend</summary>
          <label>
            <input
              type="checkbox"
              checked={alternatives}
              onChange={(e) => toggle(e.target.checked)}
            />
            Alternative routes · coral
          </label>
          <p>Selected route · lime</p>
          {Object.entries(groups).map(([key, g]) => (
            <label key={key}>
              <input
                type="checkbox"
                checked={filters.includes(key)}
                onChange={() =>
                  filter(
                    filters.includes(key)
                      ? filters.filter((v) => v !== key)
                      : [...filters, key],
                  )
                }
              />
              <i style={{ background: g.color }} />
              {g.label}
            </label>
          ))}
        </details>
        {r && (
          <details>
            <summary>Places along this route ({r.places.length})</summary>
            {r.places.map((p) => (
              <button
                className="poi-entry"
                key={p.id}
                onClick={() => {
                  community.select(null);
                  pick(p.id);
                }}
              >
                {p.p.name || groups[p.group].label} · {p.status}
              </button>
            ))}
          </details>
        )}
        <Community
          key={user?.id || "guest"}
          map={community}
          route={r}
          user={user}
          login={login}
        />
        <p className="fine">
          Fewer listed indicators can reflect missing data. The estimate does
          not measure personal safety.
        </p>
      </aside>
      <div className="mapspace">
        <Atlas
          community={community}
          routes={routes}
          selected={selected}
          choose={(id) => {
            select(id);
            pick("");
          }}
          onPlace={(id) => {
            community.select(null);
            pick(id);
          }}
          origin={from.coords}
          filters={filters}
          alternatives={alternatives}
        />
        {community.selected && (
          <ReportInfo
            r={community.selected}
            close={() => community.select(null)}
          />
        )}
        {poi && !community.selected && (
          <PlaceInfo
            findBusiness={() => openDiscovery({ routeId: r.id, poi })}
            p={poi}
            close={() => pick("")}
          />
        )}
      </div>
      {r && discovery?.routeId === r.id && (
        <BusinessDiscovery
          route={r}
          poi={discovery.poi}
          close={() => openDiscovery(null)}
        />
      )}
    </main>
  );
}
