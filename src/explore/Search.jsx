import React, { useEffect, useId, useRef, useState } from "react";
import { MapPin, X } from "lucide-react";
import { search } from "./api";
export default function Search({ label, value, change, bias }) {
  const id = useId(),
    input = useRef(null),
    [open, toggle] = useState(false),
    [items, set] = useState([]),
    [active, index] = useState(-1),
    [status, note] = useState("");
  useEffect(() => {
    set([]);
    index(-1);
    note("");
    if (!open || value.coords || value.label.trim().length < 3) return;
    const c = new AbortController(),
      timer = setTimeout(async () => {
        note("Searching…");
        try {
          const data = await search(value.label, c.signal, false, bias);
          if (!c.signal.aborted) {
            set(data);
            note(
              data.length ? "" : "No addresses found. Try another landmark.",
            );
          }
        } catch {
          if (!c.signal.aborted)
            note("Search unavailable. Edit the address to retry.");
        }
      }, 300);
    return () => {
      clearTimeout(timer);
      c.abort();
    };
  }, [open, value, bias]);
  function choose(item) {
    change(item);
    toggle(false);
  }
  return (
    <div
      className="place-input"
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) toggle(false);
      }}
    >
      <label htmlFor={id}>
        {label}
        {value.coords && <small> · Selected</small>}
      </label>
      <div className="addressbox">
        <input
          id={id}
          ref={input}
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={open && !!items.length}
          aria-controls={id + "-list"}
          aria-activedescendant={
            open && items[active] ? id + active : undefined
          }
          value={value.label}
          placeholder="Street, landmark or address"
          autoComplete="off"
          onFocus={() => toggle(true)}
          onChange={(e) => {
            toggle(true);
            change({ label: e.target.value });
          }}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.preventDefault();
              toggle(false);
            } else if (["ArrowDown", "ArrowUp"].includes(e.key)) {
              e.preventDefault();
              toggle(true);
              index((n) =>
                items.length
                  ? n < 0
                    ? e.key === "ArrowDown"
                      ? 0
                      : items.length - 1
                    : (n + (e.key === "ArrowDown" ? 1 : -1) + items.length) %
                      items.length
                  : -1,
              );
            } else if (e.key === "Enter" && open && !value.coords) {
              e.preventDefault();
              if (items[active]) choose(items[active]);
            }
          }}
        />
        {value.label && (
          <button
            type="button"
            aria-label={"Clear " + label}
            onClick={() => {
              change({ label: "" });
              input.current.focus();
              toggle(true);
            }}
          >
            <X size={15} />
          </button>
        )}
      </div>
      {open && !value.coords && (
        <div className="suggest">
          <div
            role="listbox"
            id={id + "-list"}
            aria-label={label + " suggestions"}
          >
            {items.map((x, i) => (
              <button
                type="button"
                role="option"
                aria-selected={active === i}
                id={id + i}
                tabIndex={-1}
                key={x.feature.properties.place_id || i}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => choose(x)}
              >
                <MapPin size={15} />
                <span>
                  <strong>
                    {x.feature.properties.address_line1 || x.label}
                  </strong>
                  <small>
                    {x.feature.properties.address_line2} ·{" "}
                    {x.feature.properties.result_type}
                  </small>
                </span>
              </button>
            ))}
          </div>
          <small role="status">
            {status ||
              (value.label.length < 3 ? "Type at least three characters." : "")}
          </small>
        </div>
      )}
    </div>
  );
}
