import { useEffect, useState } from "react";

const WAVY_STATE_EVENT = "wayora:wavy-state";

let currentGlobalState = "idle";
let resetTimer = null;

/**
 * Broadcasts Wavy's mascot animation state across all mounted Wavy orbs
 * (persistent mobile center Ask Wavy orb, Explorer pill, Community bar, modals).
 * Supported states:
 * idle | searching | connecting | safe | approved | listening | hearing |
 * thinking | speaking | alert | navigating | acoustic | muted | ready |
 * routing | analyzing | comparing | weather | transit | community | hazard
 */
export function inferWavyStateFromTool(toolName = "") {
  const n = String(toolName || "").toLowerCase();
  if (!n) return "thinking";
  if (n.includes("weather") || n.includes("rain") || n.includes("flood") || n.includes("temp")) return "weather";
  if (n.includes("bus") || n.includes("metro") || n.includes("transit") || n.includes("bmtc")) return "transit";
  if (n.includes("hazard") || n.includes("sos") || n.includes("alert") || n.includes("guardian")) return "hazard";
  if (n.includes("community") || n.includes("report") || n.includes("post") || n.includes("pulse")) return "community";
  if (n.includes("compare") || n.includes("select_route") || n.includes("switch")) return "comparing";
  if (n.includes("score") || n.includes("cctv") || n.includes("shop") || n.includes("analyz") || n.includes("light")) return "analyzing";
  if (n.includes("route") || n.includes("nav") || n.includes("direct") || n.includes("path") || n.includes("destination")) return "routing";
  return "thinking";
}

export function emitWavyState(state = "idle", durationMs = 0) {
  if (typeof window === "undefined") return;
  const next = String(state || "idle");
  currentGlobalState = next;
  if (resetTimer) {
    clearTimeout(resetTimer);
    resetTimer = null;
  }
  window.dispatchEvent(new CustomEvent(WAVY_STATE_EVENT, { detail: { state: next } }));
  if (durationMs > 0 && next !== "idle") {
    resetTimer = setTimeout(() => {
      currentGlobalState = "idle";
      window.dispatchEvent(new CustomEvent(WAVY_STATE_EVENT, { detail: { state: "idle" } }));
      resetTimer = null;
    }, durationMs);
  }
}

export function useGlobalWavyState() {
  const [state, setState] = useState(currentGlobalState);

  useEffect(() => {
    const onState = (ev) => {
      const next = String(ev?.detail?.state || "idle");
      setState(next);
    };
    window.addEventListener(WAVY_STATE_EVENT, onState);
    return () => window.removeEventListener(WAVY_STATE_EVENT, onState);
  }, []);

  return state;
}

export function openAskWavy(options = {}) {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent("wayora:open-gemini", { detail: options }));
}

export function openAppSettings(tab = "all") {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent("wayora:open-settings", { detail: { tab } }));
}
