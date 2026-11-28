import React, { useState, useEffect } from "react";
import { search } from "./api";
export default function Search({ label, value, change, bias }) {
  const [items, set] = useState([]),
    [msg, note] = useState(""),
    [focus, focused] = useState(false);
  useEffect(() => {
    set([]);
    note("");
    if (value.coords || value.label.trim().length < 3 || !focus) return;
    const c = new AbortController(),
      t = setTimeout(async () => {
        try {
          const result = await search(value.label, c.signal, false, bias);
          if (!c.signal.aborted) {
            set(result);
            note(
              result.length
                ? ""
                : "No matches. Try a nearby street or landmark.",
            );
          }
        } catch {
          if (!c.signal.aborted) note("Address lookup failed. Try again.");
        }
      }, 350);
    return () => {
      clearTimeout(t);
      c.abort();
    };
  }, [value, bias, focus]);
  return (
    <div
      className="place-input"
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) focused(false);
      }}
    >
      <label>
        {label}
        <input
          required
          value={value.label}
          onFocus={() => focused(true)}
          autoComplete="off"
          placeholder="Street, landmark or address"
          onChange={(e) => change({ label: e.target.value })}
        />
      </label>
      {focus && (
        <>
          <div className="matches">
            {items.map((item) => (
              <button
                type="button"
                key={item.coords.join(",")}
                onClick={() => {
                  change(item);
                  focused(false);
                }}
              >
                {item.label}
              </button>
            ))}
          </div>
          <small role="status">{msg}</small>
        </>
      )}
    </div>
  );
}
