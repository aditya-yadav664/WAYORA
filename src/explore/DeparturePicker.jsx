import React, { useMemo, useState } from "react";
import { DateTime } from "luxon";
import { Calendar, ChevronDown, ChevronLeft, ChevronRight, Clock3 } from "lucide-react";

const MINUTE_OPTIONS = ["00", "15", "30", "45"];

/**
 * Interactive dark-glass Departure Date & Time selector replacing the basic native
 * browser `<input type="datetime-local" />` while emitting exact ISO IST strings.
 */
export function DeparturePicker({
  value,
  zone = "Asia/Kolkata",
  liveNow = false,
  onResetNow,
  onChange,
}) {
  const [expanded, setExpanded] = useState(false);

  const dt = useMemo(() => {
    const parsed = DateTime.fromISO(value, { zone });
    return parsed.isValid ? parsed : DateTime.now().setZone(zone);
  }, [value, zone]);

  const now = DateTime.now().setZone(zone);
  const isToday = dt.hasSame(now, "day");
  const isTomorrow = dt.hasSame(now.plus({ days: 1 }), "day");

  const dayLabel = isToday
    ? `Today, ${dt.toFormat("ccc d LLL")}`
    : isTomorrow
      ? `Tomorrow, ${dt.toFormat("ccc d LLL")}`
      : dt.toFormat("ccc, d LLL yyyy");

  const emit = (nextDt) => {
    onChange(nextDt.setZone(zone).toFormat("yyyy-MM-dd'T'HH:mm"));
  };

  const hour12 = dt.hour % 12 || 12;
  const isPm = dt.hour >= 12;
  const minuteStr = String(dt.minute).padStart(2, "0");

  const setHour12 = (nextH12) => {
    const h24 = isPm ? (nextH12 === 12 ? 12 : nextH12 + 12) : nextH12 === 12 ? 0 : nextH12;
    emit(dt.set({ hour: h24 }));
  };

  const toggleAmPm = (wantPm) => {
    if (wantPm === isPm) return;
    emit(dt.set({ hour: wantPm ? (dt.hour + 12) % 24 : (dt.hour + 12) % 24 }));
  };

  return (
    <div className="dp-root">
      <div className="dp-head-row">
        <span className="dp-label">Departure · IST</span>
        {liveNow && <span className="dp-live-pill">Live</span>}
      </div>

      <div className={`dp-card ${expanded ? "open" : ""}`}>
        <button
          type="button"
          className={`dp-trigger ${expanded ? "open" : ""}`}
          aria-expanded={expanded}
          onClick={() => setExpanded((v) => !v)}
        >
          <span className="dp-trigger-left">
            <Calendar size={14} className="dp-icon" />
            <strong>{dayLabel}</strong>
          </span>
          <span className="dp-trigger-right">
            <Clock3 size={14} className="dp-icon" />
            <strong>{dt.toFormat("h:mm a")}</strong>
            <ChevronDown size={14} className={`dp-caret ${expanded ? "flipped" : ""}`} />
          </span>
        </button>

        <div className="departure-chips" aria-label="Quick departure time">
          <button
            type="button"
            aria-pressed={liveNow}
            onClick={() =>
              onResetNow
                ? onResetNow()
                : emit(DateTime.now().setZone(zone))
            }
          >
            Now
          </button>
          <button
            type="button"
            aria-pressed={dt.hour === 21 && dt.minute === 30}
            onClick={() => emit(dt.set({ hour: 21, minute: 30 }))}
          >
            9:30 PM
          </button>
          <button
            type="button"
            aria-pressed={dt.hour === 23 && dt.minute === 0}
            onClick={() => emit(dt.set({ hour: 23, minute: 0 }))}
          >
            11:00 PM
          </button>
          <button type="button" onClick={() => emit(dt.plus({ hours: 1 }))}>
            +1 hr
          </button>
        </div>
      </div>

      {expanded && (
        <div className="dp-popover" role="group" aria-label="Customize departure date and time">
          {/* Date switcher */}
          <div className="dp-day-row">
            <button
              type="button"
              className={`dp-pill ${isToday ? "active" : ""}`}
              onClick={() =>
                emit(now.set({ hour: dt.hour, minute: dt.minute }))
              }
            >
              Today
            </button>
            <button
              type="button"
              className={`dp-pill ${isTomorrow ? "active" : ""}`}
              onClick={() =>
                emit(now.plus({ days: 1 }).set({ hour: dt.hour, minute: dt.minute }))
              }
            >
              Tomorrow
            </button>
            <div className="dp-date-steppers">
              <button
                type="button"
                aria-label="Previous day"
                onClick={() => emit(dt.minus({ days: 1 }))}
              >
                <ChevronLeft size={14} />
              </button>
              <span>{dt.toFormat("d MMM")}</span>
              <button
                type="button"
                aria-label="Next day"
                onClick={() => emit(dt.plus({ days: 1 }))}
              >
                <ChevronRight size={14} />
              </button>
            </div>
          </div>

          {/* Interactive Hour + Minute + AM/PM controls */}
          <div className="dp-time-builder">
            <div className="dp-stepper">
              <small>Hour</small>
              <div>
                <button
                  type="button"
                  aria-label="Decrease hour"
                  onClick={() => setHour12(hour12 === 1 ? 12 : hour12 - 1)}
                >
                  −
                </button>
                <strong>{String(hour12).padStart(2, "0")}</strong>
                <button
                  type="button"
                  aria-label="Increase hour"
                  onClick={() => setHour12(hour12 === 12 ? 1 : hour12 + 1)}
                >
                  +
                </button>
              </div>
            </div>

            <div className="dp-minutes">
              <small>Min ({minuteStr})</small>
              <div className="dp-min-pills">
                {MINUTE_OPTIONS.map((m) => (
                  <button
                    key={m}
                    type="button"
                    className={minuteStr === m ? "active" : ""}
                    onClick={() => emit(dt.set({ minute: Number(m) }))}
                  >
                    :{m}
                  </button>
                ))}
              </div>
            </div>

            <div className="dp-ampm">
              <small>Period</small>
              <div>
                <button
                  type="button"
                  className={!isPm ? "active" : ""}
                  onClick={() => toggleAmPm(false)}
                >
                  AM
                </button>
                <button
                  type="button"
                  className={isPm ? "active" : ""}
                  onClick={() => toggleAmPm(true)}
                >
                  PM
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
