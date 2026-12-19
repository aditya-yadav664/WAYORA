import React, { useEffect, useState } from "react";
import { Activity } from "lucide-react";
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
  return (
    <section ref={rootRef} className="street-activity" data-open={panel}>
      <button
        type="button"
        className="street-toggle"
        aria-expanded={panel}
        onClick={() => setPanel((v) => !v)}
      >
        <Activity size={15} />
        <span>Street Activity</span>
        <small>
          {mode === "off"
            ? "Off"
            : mode === "live"
              ? "Live Pulse"
              : "Typical Activity"}
        </small>
      </button>
      {panel && (
        <div className="street-controls">
          <div role="group" aria-label="Street activity mode">
            {[
              ["off", "Off"],
              ["live", "Live Pulse"],
              ["typical", "Typical Activity"],
            ].map(([key, label]) => (
              <button
                key={key}
                aria-pressed={mode === key}
                onClick={() => setMode(key)}
              >
                {label}
              </button>
            ))}
          </div>
          {mode !== "off" &&
            (!hasRoute ? (
              <p>Plan a route to see its street activity.</p>
            ) : mode === "typical" ? (
              <>
                <strong>Typical Nearby Business Activity</strong>
                <p>
                  Google Maps + OpenStreetMap · evaluated at your estimated
                  passing time in IST.
                </p>
                <p style={{ display: "flex", gap: "8px", flexWrap: "wrap", fontSize: "12px" }}>
                  <span style={{ color: "#39e75f" }}>● High</span>
                  <span style={{ color: "#38bdf8" }}>● Moderate</span>
                  <span style={{ color: "#f59e0b" }}>● Low</span>
                  <span style={{ color: "#ef4444" }}>● Quiet</span>
                </p>
              </>
            ) : (
              <>
                <strong>Community Street Pulse</strong>
                <p>
                  {pulse.state === "unavailable"
                    ? "Community aggregates are unavailable."
                    : pulse.state === "loading"
                      ? "Loading recent reports…"
                      : last
                        ? "Last update " + new Date(last).toLocaleTimeString()
                        : "Not enough recent reports"}
                </p>
                <p>
                  Teal to cyan shows low, moderate and high reported activity.
                  Freshness window up to 30 minutes. Reports are voluntary and
                  published as aggregates.
                </p>
                <button
                  className="secondary"
                  onClick={() => {
                    if (!user) {
                      login();
                      return;
                    }
                    agree(true);
                  }}
                >
                  Share activity on this street
                </button>
                {consent && (
                  <>
                    <p>
                      {section
                        ? "Section selected near " +
                          Math.round(section.start * 100) +
                          "% of the route."
                        : ""}
                    </p>
                    <p>
                      Select a route section on the map. Sharing sends its
                      approximate section and your activity choice. Your GPS
                      position stays on this device for this action.
                    </p>
                    <label>
                      What did you observe?
                      <select
                        value={value}
                        onChange={(e) => setValue(e.target.value)}
                      >
                        <option value="1">Few people around</option>
                        <option value="2">Some activity</option>
                        <option value="3">Lots of activity</option>
                      </select>
                    </label>
                    <button
                      disabled={!section || busy}
                      className="primary"
                      onClick={submit}
                    >
                      Confirm and share
                    </button>
                    <button onClick={() => agree(false)}>Cancel</button>
                  </>
                )}
                <p role="status">{message}</p>
              </>
            ))}
        </div>
      )}
    </section>
  );
}
