import React, { useEffect, useState } from "react";
import { Activity, Clock, MapPin, Radio, Users, X } from "lucide-react";
import { supabase } from "../supabase";
import { activePulse } from "./streetActivity";
export const pulseLabels = [
  "",
  "Low reported activity",
  "Moderate reported activity",
  "High reported activity",
];
export function usePulse(enabled, sections) {
  const [data, set] = useState({ rows: [], state: "idle" });
  const keys = [...new Set(sections.map((s) => s.key))].sort().join(",");
  useEffect(() => {
    if (!enabled || !keys) return;
    if (!supabase) {
      set({ rows: [], state: "unavailable" });
      return;
    }
    const c = new AbortController();
    const ids = keys.split(","),
      eligible = new Set(ids);
    let running = false,
      again = false;
    async function read() {
      if (c.signal.aborted) return;
      if (running) {
        again = true;
        return;
      }
      running = true;
      try {
        const batches = [];
        for (let i = 0; i < ids.length; i += 80)
          batches.push(ids.slice(i, i + 80));
        const rows = [];
        for (const batch of batches) {
          const result = await supabase
            .from("street_pulse")
            .select("segment,activity,updated_at,expires_at")
            .in("segment", batch)
            .gt("expires_at", new Date().toISOString())
            .abortSignal(
              AbortSignal.any([c.signal, AbortSignal.timeout(8000)]),
            );
          if (result.error) throw result.error;
          rows.push(...result.data);
        }
        if (!c.signal.aborted) set({ rows: activePulse(rows), state: "ready" });
      } catch {
        if (!c.signal.aborted) set({ rows: [], state: "unavailable" });
      } finally {
        running = false;
        if (again) {
          again = false;
          void read();
        }
      }
    }
    set({ rows: [], state: "loading" });
    void read();
    const channel = supabase
      .channel("pulse-" + crypto.randomUUID())
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "street_pulse" },
        (event) => {
          const key = event.new?.segment || event.old?.segment;
          if (eligible.has(key)) void read();
        },
      )
      .subscribe((state) => {
        if (state === "SUBSCRIBED") void read();
      });
    const reconnect = () => void read();
    window.addEventListener("online", reconnect);
    return () => {
      c.abort();
      window.removeEventListener("online", reconnect);
      void supabase.removeChannel(channel);
    };
  }, [enabled, keys]);
  useEffect(() => {
    const expiry = Math.min(
      ...data.rows.map((row) => Date.parse(row.expires_at)),
    );
    if (!Number.isFinite(expiry)) return;
    const timer = setTimeout(
      () => set((d) => ({ ...d, rows: activePulse(d.rows) })),
      Math.max(1, expiry - Date.now()),
    );
    return () => clearTimeout(timer);
  }, [data.rows]);
  return data;
}

const TYPICAL_STOPS = [
  { key: "quiet", label: "Quiet", sub: "No open shops" },
  { key: "low", label: "Low", sub: "Sparse places" },
  { key: "moderate", label: "Moderate", sub: "Steady activity" },
  { key: "high", label: "High", sub: "Busy stretch" },
];

const LIVE_STOPS = [
  { key: "few", label: "Few", value: "1", desc: "Quiet / few people" },
  { key: "some", label: "Some", value: "2", desc: "Moderate footfall" },
  { key: "busy", label: "Busy", value: "3", desc: "Crowded / active" },
];

export function StreetActivity({
  mode,
  setMode,
  section,
  pulse,
  hasRoute,
  user,
  login,
}) {
  const [panel, setPanel] = useState(false);
  const [consent, agree] = useState(false),
    [value, setValue] = useState("2"),
    [message, setMessage] = useState(""),
    [busy, work] = useState(false);
  const rootRef = React.useRef(null);
  useEffect(() => {
    agree(false);
    setMessage("");
  }, [mode, user?.id]);
  useEffect(() => {
    if (!panel) return;
    const onDocDown = (e) => {
      if (rootRef.current && !rootRef.current.contains(e.target)) setPanel(false);
    };
    const onKey = (e) => {
      if (e.key === "Escape") setPanel(false);
    };
    document.addEventListener("pointerdown", onDocDown);
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDocDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [panel]);
  const last =
    mode === "live"
      ? pulse.rows.reduce((t, r) => Math.max(t, Date.parse(r.updated_at)), 0)
      : 0;
  async function submit() {
    if (!section || !consent || !supabase || busy) return;
    work(true);
    try {
      const [cell_x, cell_y, direction] = section.cell;
      const { error } = await supabase.rpc("share_street_pulse", {
        cell_x,
        cell_y,
        direction,
        observed: Number(value),
      });
      if (error) throw error;
      agree(false);
      setMessage("Observation shared. It appears only in eligible aggregates.");
    } catch (e) {
      setMessage(
        /already shared|limit reached/i.test(e?.message)
          ? e.message
          : "Could not share the observation. Try again later.",
      );
    } finally {
      work(false);
    }
  }

  const shortMode =
    mode === "off" ? "Off" : mode === "live" ? "Live Pulse" : "Typical";

  return (
    <section ref={rootRef} className="street-activity" data-open={panel} data-mode={mode}>
      <button
        type="button"
        className="street-toggle"
        aria-expanded={panel}
        onClick={() => setPanel((v) => !v)}
      >
        <Activity size={14} aria-hidden="true" />
        <span>Street Activity</span>
        <small className="street-toggle-state">{shortMode}</small>
      </button>

      {panel && (
        <div
          className="street-controls"
          role="dialog"
          aria-label="Street activity overlay settings"
        >
          <div className="map-popover-head">
            <div>
              <strong>Street Activity</strong>
              <small>Corridor crowd &amp; business intensity overlay</small>
            </div>
            <button
              type="button"
              className="map-popover-close"
              aria-label="Close street activity panel"
              onClick={() => setPanel(false)}
            >
              <X size={14} />
            </button>
          </div>

          <div
            className="map-seg-tabs"
            role="group"
            aria-label="Street activity mode"
          >
            {[
              ["off", "Off"],
              ["live", "Live Pulse"],
              ["typical", "Typical"],
            ].map(([key, label]) => (
              <button
                key={key}
                type="button"
                aria-pressed={mode === key}
                onClick={() => setMode(key)}
              >
                {label}
              </button>
            ))}
          </div>

          {mode === "off" && (
            <div className="street-panel-body">
              <p className="street-panel-desc">
                Shade planned routes by expected shop openings or recent
                community footfall reports.
              </p>
              <div className="street-quick-picks">
                <button type="button" onClick={() => setMode("typical")}>
                  <Clock size={13} aria-hidden="true" />
                  <div>
                    <strong>Typical Activity</strong>
                    <span>Opening hours at passing time</span>
                  </div>
                </button>
                <button type="button" onClick={() => setMode("live")}>
                  <Radio size={13} aria-hidden="true" />
                  <div>
                    <strong>Live Street Pulse</strong>
                    <span>Recent 30m community footfall</span>
                  </div>
                </button>
              </div>
            </div>
          )}

          {mode === "typical" && (
            <div className="street-panel-body">
              {!hasRoute ? (
                <div className="street-empty-notice">
                  <MapPin size={14} aria-hidden="true" />
                  <span>
                    Plan a route to shade each stretch by nearby opening hours in
                    IST.
                  </span>
                </div>
              ) : (
                <p className="street-panel-desc">
                  Google Maps + OpenStreetMap · evaluated at your estimated
                  passing time in IST.
                </p>
              )}

              <div className="street-scale-block">
                <div className="street-scale-label">
                  <span>Activity Intensity Scale</span>
                  <small>Quiet → Busy</small>
                </div>
                <div className="street-ramp-grid typical">
                  {TYPICAL_STOPS.map((stop) => (
                    <div key={stop.key} className="street-ramp-step">
                      <span className={`street-ramp-bar ${stop.key}`} />
                      <strong>{stop.label}</strong>
                      <small>{stop.sub}</small>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {mode === "live" && (
            <div className="street-panel-body">
              {!hasRoute ? (
                <div className="street-empty-notice">
                  <Users size={14} aria-hidden="true" />
                  <span>
                    Plan a route to view live 30-minute street pulse or share an
                    observation.
                  </span>
                </div>
              ) : (
                <>
                  <div className="street-meta-strip">
                    <div>
                      <small>Window</small>
                      <strong>30m rolling aggregate</strong>
                    </div>
                    <div>
                      <small>Status</small>
                      <strong>
                        {pulse.state === "unavailable"
                          ? "Unavailable"
                          : pulse.state === "loading"
                            ? "Updating…"
                            : last
                              ? new Date(last).toLocaleTimeString([], {
                                  hour: "numeric",
                                  minute: "2-digit",
                                })
                              : "Quiet / awaiting"}
                      </strong>
                    </div>
                  </div>

                  <div className="street-scale-block">
                    <div className="street-scale-label">
                      <span>Community Pulse Scale</span>
                      <small>Voluntary &amp; anonymous</small>
                    </div>
                    <div className="street-ramp-grid live">
                      {LIVE_STOPS.map((stop) => (
                        <div key={stop.key} className="street-ramp-step">
                          <span className={`street-ramp-bar ${stop.key}`} />
                          <strong>{stop.label}</strong>
                          <small>{stop.desc}</small>
                        </div>
                      ))}
                    </div>
                  </div>

                  {!consent ? (
                    <button
                      type="button"
                      className="street-share-cta"
                      onClick={() => {
                        if (!user) {
                          login();
                          return;
                        }
                        agree(true);
                      }}
                    >
                      <Users size={14} aria-hidden="true" />
                      <span>Share activity on this street</span>
                    </button>
                  ) : (
                    <div className="street-contribute-box">
                      <div className="street-contribute-head">
                        <strong>Share Street Observation</strong>
                        <span>
                          {section
                            ? `Near ${Math.round(section.start * 100)}% of route`
                            : "Tap any route stretch on map"}
                        </span>
                      </div>

                      <div
                        className="street-level-picker"
                        role="radiogroup"
                        aria-label="What did you observe?"
                      >
                        {LIVE_STOPS.map((opt) => (
                          <button
                            key={opt.value}
                            type="button"
                            role="radio"
                            aria-checked={value === opt.value}
                            className={value === opt.value ? "selected" : ""}
                            onClick={() => setValue(opt.value)}
                          >
                            <strong>{opt.label}</strong>
                            <span>{opt.desc}</span>
                          </button>
                        ))}
                      </div>

                      <p className="street-privacy-note">
                        Shares only the approximate corridor section. Your GPS
                        coordinates remain on device.
                      </p>

                      <div className="street-contribute-actions">
                        <button
                          type="button"
                          className="primary"
                          disabled={!section || busy}
                          onClick={submit}
                        >
                          {busy ? "Sharing…" : "Confirm & Share"}
                        </button>
                        <button
                          type="button"
                          className="ghost"
                          onClick={() => agree(false)}
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  )}

                  {message && (
                    <p role="status" className="street-status-msg">
                      {message}
                    </p>
                  )}
                </>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
}

