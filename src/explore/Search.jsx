import React, { useEffect, useId, useRef, useState } from "react";
import { CheckCircle2, MapPin, X } from "lucide-react";
import { resolveSearchItem, search } from "./api";

function formatDistTag(m) {
  if (!Number.isFinite(m)) return "";
  return m < 1000 ? `${Math.round(m)} m` : `${(m / 1000).toFixed(1)} km`;
}

export default function Search({
  label,
  value,
  change,
  bias,
  popular = [],
  onChoosePopular,
  hideLabel = false,
  variant = "standard",
  placeholder = "Street, landmark or address",
}) {
  const id = useId(),
    rootRef = useRef(null),
    input = useRef(null),
    [open, toggle] = useState(false),
    [items, set] = useState([]),
    [active, index] = useState(-1),
    [status, note] = useState("");
  useEffect(() => {
    if (!open) return undefined;
    const closeOutside = (e) => {
      if (rootRef.current && !rootRef.current.contains(e.target)) {
        toggle(false);
        input.current?.blur?.();
      }
    };
    const closeOnMapInteract = () => {
      toggle(false);
      input.current?.blur?.();
    };
    document.addEventListener("pointerdown", closeOutside, true);
    document.addEventListener("mousedown", closeOutside, true);
    window.addEventListener("wayora:map-interact", closeOnMapInteract);
    return () => {
      document.removeEventListener("pointerdown", closeOutside, true);
      document.removeEventListener("mousedown", closeOutside, true);
      window.removeEventListener("wayora:map-interact", closeOnMapInteract);
    };
  }, [open]);
  const biasLng = Array.isArray(bias) ? bias[0] : undefined;
  const biasLat = Array.isArray(bias) ? bias[1] : undefined;
  const hasCoords = Boolean(value.coords);
  useEffect(() => {
    set([]);
    index(-1);
    note("");
    if (!open || hasCoords || value.label.trim().length < 2) return;
    const c = new AbortController(),
      timer = setTimeout(async () => {
        note("Searching…");
        try {
          const data = await search(value.label, c.signal, false, bias);
          if (!c.signal.aborted) {
            set(data);
            note(
              data.length ? "" : "No places found. Try a street, college, or area name.",
            );
          }
        } catch {
          if (!c.signal.aborted)
            note("Search unavailable. Edit the address to retry.");
        }
      }, 240);
    return () => {
      clearTimeout(timer);
      c.abort();
    };
  }, [open, value.label, hasCoords, biasLng, biasLat]);
  const q = value.label.trim().toLowerCase();
  const showPopular = open && !value.coords && value.label.trim().length < 2 && popular.length > 0;
  const popularMatches = showPopular
    ? popular.filter((p) => !q || p.label.toLowerCase().includes(q)).slice(0, 6)
    : [];
  const displayedItems = showPopular ? popularMatches : items;

  async function choose(item) {
    if (!item) return;
    let resolved = item;
    if (!Array.isArray(item.coords) && item.placeId) {
      note("Pinning location…");
      resolved = (await resolveSearchItem(item)) || item;
    }
    if (onChoosePopular) onChoosePopular(resolved);
    change(resolved);
    note("");
    toggle(false);
  }
  return (
    <div
      ref={rootRef}
      className={`place-input ${variant === "track" ? "track-variant" : ""}`}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) toggle(false);
      }}
    >
      <label
        htmlFor={id}
        className={hideLabel ? "sr-only" : variant === "track" ? "track-field-label" : undefined}
      >
        <span>{label}</span>
        {value.coords && (
          <small className="selected-pin-badge">
            {variant === "track" ? (
              <>
                <CheckCircle2 size={11} aria-hidden="true" /> Pinned
              </>
            ) : (
              " · Selected"
            )}
          </small>
        )}
      </label>
      <div className="addressbox">
        <input
          id={id}
          ref={input}
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={open && !!displayedItems.length}
          aria-controls={id + "-list"}
          aria-activedescendant={
            open && displayedItems[active] ? id + active : undefined
          }
          value={value.label}
          placeholder={placeholder}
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
                displayedItems.length
                  ? n < 0
                    ? e.key === "ArrowDown"
                      ? 0
                      : displayedItems.length - 1
                    : (n + (e.key === "ArrowDown" ? 1 : -1) + displayedItems.length) %
                      displayedItems.length
                  : -1,
              );
            } else if (e.key === "Enter" && open && !value.coords) {
              e.preventDefault();
              if (displayedItems[active] || displayedItems[0]) {
                void choose(displayedItems[active] || displayedItems[0]);
              } else if (value.label.trim().length >= 2) {
                note("Finding destination…");
                void search(value.label.trim(), undefined, false, bias)
                  .then((found) => {
                    if (found?.length) {
                      void choose(found[0]);
                    } else {
                      note("No places found. Try a street, college, or area name.");
                    }
                  })
                  .catch(() => {
                    note("Search unavailable. Edit the address to retry.");
                  });
              }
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
          {showPopular && popularMatches.length > 0 && (
            <small className="suggest-heading">Most searched destinations</small>
          )}
          <div
            role="listbox"
            id={id + "-list"}
            aria-label={label + " suggestions"}
          >
            {displayedItems.map((x, i) => (
              <button
                type="button"
                role="option"
                aria-selected={active === i}
                id={id + i}
                tabIndex={-1}
                key={x.feature?.properties?.place_id || x.label || i}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => choose(x)}
              >
                <MapPin size={15} />
                <span>
                  <strong>
                    {x.feature?.properties?.address_line1 || x.label.split(",")[0]}
                  </strong>
                  <small>
                    {x.feature
                      ? `${x.feature.properties.address_line2 || ""}${formatDistTag(x.distanceM) ? ` · ${formatDistTag(x.distanceM)}` : ""}${x.source ? ` · ${x.source}` : x.feature.properties.result_type ? ` · ${x.feature.properties.result_type}` : ""}`
                      : x.searches > 1
                        ? `Searched ${x.searches}× · Quick pick`
                        : x.tag || "Popular Bengaluru hub"}
                  </small>
                </span>
              </button>
            ))}
          </div>
          <small role="status">
            {status ||
              (!showPopular && value.label.trim().length < 2
                ? "Type at least two characters."
                : "")}
          </small>
        </div>
      )}
    </div>
  );
}
