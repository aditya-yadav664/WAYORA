import React, { useEffect, useState } from "react";
import { supabase } from "../supabase";
import { placeGroups } from "./discovery";
export function PlaceSuggestion({ user, login, map, active, start, finish }) {
  const [status, set] = useState(""),
    [busy, work] = useState(false),
    [confirmed, confirm] = useState(false);
  useEffect(() => confirm(false), [map.draft]);
  async function submit(e) {
    e.preventDefault();
    if (!confirmed || !map.draft || !supabase || busy) return;
    const f = new FormData(e.currentTarget);
    work(true);
    try {
      const { error } = await supabase
        .from("place_suggestions")
        .insert({
          name: f.get("name").trim(),
          category: f.get("category"),
          longitude: map.draft[0],
          latitude: map.draft[1],
          notes: f.get("notes").trim(),
        });
      if (error) throw error;
      finish();
      set("Suggestion submitted for review.");
    } catch {
      set("Suggestions are unavailable right now. Try again later.");
    } finally {
      work(false);
    }
  }
  return (
    <section>
      <button
        type="button"
        className="secondary"
        onClick={() => {
          if (!user) {
            login();
            return;
          }
          set("");
          start();
        }}
      >
        Suggest a missing establishment
      </button>
      {active && (
        <form onSubmit={submit}>
          <label>
            Place name
            <input name="name" minLength={2} maxLength={120} required />
          </label>
          <label>
            Category
            <select name="category">
              {placeGroups.map(([id, label]) => (
                <option key={id} value={id}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label>
            Additional information
            <input name="notes" maxLength={400} />
          </label>
          {map.draft && (
            <label>
              <input
                type="checkbox"
                checked={confirmed}
                onChange={(e) => confirm(e.target.checked)}
              />
              Confirm the selected map point
            </label>
          )}
          <button
            type="button"
            onClick={() => {
              confirm(false);
              map.pick(true);
            }}
          >
            Choose point on map
          </button>
          <button
            className="primary"
            disabled={!confirmed || busy || map.picking}
          >
            Submit suggestion
          </button>
          <button type="button" onClick={finish}>
            Cancel
          </button>
        </form>
      )}
      <p role="status">{status}</p>
    </section>
  );
}
