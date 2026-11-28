import React, { useId, useState } from "react";
import {
  Layers,
  Navigation,
  Clock3,
  Lightbulb,
  MessageCircle,
  Compass,
} from "lucide-react";
const routes = [
  "M124 278 L160 251 198 251 228 214 289 214 330 164 386 164 423 119 453 119 484 84",
  "M124 278 L172 291 241 291 276 257 345 257 388 207 437 207 477 160 505 128 484 84",
];
function Pin({ x, y, end }) {
  return (
    <g transform={`translate(${x} ${y})`}>
      <circle r="17" fill={end ? "#c5f36a" : "#60d6ca"} opacity=".14" />
      <circle
        r="8"
        fill="#101a1a"
        stroke={end ? "#c5f36a" : "#60d6ca"}
        strokeWidth="3"
      />
      <circle r="3" fill="#fff" />
    </g>
  );
}
export function StreetMap({ selected = 0 }) {
  const id = useId().replace(/:/g, "");
  return (
    <svg
      className="streets"
      viewBox="0 0 600 355"
      role="img"
      aria-label={
        "Illustrative river district map, Route " +
        (selected ? "B" : "A") +
        " highlighted"
      }
    >
      <defs>
        <pattern
          id={id}
          patternUnits="userSpaceOnUse"
          width="83"
          height="61"
          patternTransform="rotate(-12) skewX(-13)"
        >
          <rect width="83" height="61" fill="#101b1e" />
          {[
            [3, 3, 30, 23],
            [37, 3, 41, 23],
            [3, 30, 18, 25],
            [25, 30, 53, 25],
          ].map(([x, y, w, h]) => (
            <rect
              key={x + "," + y}
              x={x}
              y={y}
              width={w}
              height={h}
              rx="2"
              fill="#1c292b"
              stroke="#304043"
            />
          ))}
        </pattern>
      </defs>
      <rect width="600" height="355" fill={"url(#" + id + ")"} />
      <path
        d="M-20 25 Q125 44 204 91 T379 104 Q451 98 492 25 T670 -27"
        fill="none"
        stroke="#314747"
        strokeWidth="45"
      />
      <path
        d="M-20 25 Q125 44 204 91 T379 104 Q451 98 492 25 T670 -27"
        fill="none"
        stroke="#133238"
        strokeWidth="39"
      />
      {[
        "M-10 326 L203 150 384 118 610 14",
        "M60 -14 L147 123 217 185 399 377",
        "M-10 186 L123 179 225 159 380 257 610 277",
        "M345 -5 L313 85 326 190 263 360",
      ].map((d) => (
        <g key={d}>
          <path d={d} stroke="#465254" strokeWidth="8" fill="none" />
          <path d={d} stroke="#202b2e" strokeWidth="5" fill="none" />
        </g>
      ))}
      <g className="maptext">
        <text x="55" y="137">
          WEST BANK
        </text>
        <text x="338" y="61">
          NORTH QUAY
        </text>
        <text x="357" y="307">
          EAST WARD
        </text>
        <text x="180" y="84" transform="rotate(16 180 84)">
          Alder River
        </text>
      </g>
      {[1 - selected, selected].map((i) => (
        <g key={i} className={i === selected ? "activepath" : "altpath"}>
          <path
            d={routes[i]}
            fill="none"
            strokeWidth={i === selected ? 5 : 3}
            strokeLinejoin="round"
          />
          {i === selected && (
            <path d={routes[i]} className="flow" fill="none" strokeWidth="2" />
          )}
        </g>
      ))}
      <Pin x={124} y={278} />
      <Pin x={484} y={84} end />
      <g transform="translate(321 128)">
        <rect width="78" height="24" rx="5" fill="#c5f36a" />
        <text x="10" y="16" fill="#192115" fontSize="12" fontWeight="700">
          {selected ? "B · 23 min" : "A · 18 min"}
        </text>
      </g>
    </svg>
  );
}
export function MapPanel({ large = false }) {
  const [route, set] = useState(0);
  return (
    <div className={"mapPanel " + (large ? "wide" : "")}>
      <div className="mapHead">
        <span>
          <Layers size={16} /> Route explorer
        </span>
        <small>ILLUSTRATIVE PREVIEW · SAMPLE DATA</small>
      </div>
      <div className="mapBody">
        <StreetMap selected={route} />
        <span className="north">
          <Compass size={16} /> N
        </span>
      </div>
      <div className="mapFoot">
        <div className="tabs" aria-label="Choose sample route">
          {["A", "B"].map((x, i) => (
            <button key={x} aria-pressed={i === route} onClick={() => set(i)}>
              Route {x}
            </button>
          ))}
        </div>
        <div className="details" aria-live="polite">
          <span>
            <Clock3 />
            {route ? 23 : 18} min
          </span>
          <span>
            <Lightbulb />
            {route ? "Limited lighting info" : "Lighting info available"}
          </span>
          <span>
            <MessageCircle />
            {route ? 0 : 2} reports
          </span>
        </div>
        <div className="legend">
          <i /> Selected route <i /> Alternative route
        </div>
      </div>
    </div>
  );
}
