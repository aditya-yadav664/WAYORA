/**
 * Lightweight JS bridge to Wayora's native Android C++ MapLibre underlay
 * (Vulkan on modern GPUs with automatic OpenGL ES 3 fallback on older devices).
 */

const UI_RECT_SELECTORS = [
  // Top-level floating containers ONLY (~6-12 rects total = 15x faster than matching every button)
  "header",
  "nav",
  ".wl-header-actions",
  ".wl-header-logo",
  ".top-profile-wrap",
  ".top-profile-pill",
  ".top-profile-popover",
  ".nav__actions",
  ".atlas-topbar",
  ".mobile-bottom-nav",
  ".mobile-search-bar",
  ".mobile-routes-reopen-pill",
  ".mobile-left-route-rail",
  ".mobile-top-pills",
  ".mobile-map-actions",
  ".native-zoom-compass-ctrl",
  ".map-recenter-btn",
  ".map-prefer-route-btn",
  ".mbs-sheet",
  ".mbs-backdrop",
  ".gva-fab",
  ".gva-panel",
  ".street-controls",
  ".map-filters-menu",
  ".intel-layers-popover",
  ".intel-detail-card",
  ".map-weather-popover",
  ".top-profile-popover",
  ".profile-editor-backdrop",
  ".ws-settings-sheet",
  ".nav-top-wrap",
  ".nav-recenter-btn",
  ".nav-bottom-bar",
  ".nav-bottom-wrap",
  ".nav-steps-sheet",
  ".wayora-popup",
  ".place-info",
  ".suggest",
  "[role='dialog']",
].join(",");

export function isNativeMapSupported() {
  if (typeof window === "undefined") return false;
  try {
    return Boolean(window.WayoraNative?.isNativeMapSupported?.());
  } catch {
    return false;
  }
}

export function setNativeMapEnabled(enabled) {
  const on = Boolean(enabled);
  try {
    document.documentElement.classList.toggle("wayora-native-map-active", on);
  } catch {
    /* ignore */
  }
  try {
    window.WayoraNative?.setNativeMapEnabled?.(on);
  } catch {
    /* ignore */
  }
}

export function pushNativeMapStyle(styleObj) {
  if (!styleObj || !isNativeMapSupported()) return;
  try {
    window.WayoraNative?.setNativeMapStyleJson?.(JSON.stringify(styleObj));
  } catch {
    /* ignore */
  }
}

export function pushNativeMapCamera({ lng, lat, zoom = 14, bearing = 0, pitch = 0, animate = false }) {
  if (!isNativeMapSupported() || !Number.isFinite(lng) || !Number.isFinite(lat)) return;
  try {
    window.WayoraNative?.setNativeMapCamera?.(lng, lat, zoom, bearing, pitch, Boolean(animate));
  } catch {
    /* ignore */
  }
}

export function setNativeMapTiltEnabled(allowTilt) {
  if (!isNativeMapSupported()) return;
  try {
    window.WayoraNative?.setNativeMapTiltEnabled?.(Boolean(allowTilt));
  } catch {
    /* ignore */
  }
}

export function fitNativeMapBounds(west, south, east, north, pad = {}) {
  if (!isNativeMapSupported()) return;
  try {
    window.WayoraNative?.fitNativeMapBounds?.(
      west,
      south,
      east,
      north,
      Math.round(pad.left ?? 36),
      Math.round(pad.top ?? 120),
      Math.round(pad.right ?? 36),
      Math.round(pad.bottom ?? 220),
    );
  } catch {
    /* ignore */
  }
}

export function pushNativeMapData(layerName, featureCollection) {
  if (!isNativeMapSupported()) return;
  try {
    window.WayoraNative?.setNativeMapData?.(layerName, JSON.stringify(featureCollection));
  } catch {
    /* ignore */
  }
}

/**
 * Collects screen-space bounding rects of all visible interactive WebView chrome
 * so WayoraActivity.dispatchTouchEvent routes empty-map touches synchronously
 * straight to native C++ MapLibre (0ms lag, 60-120Hz pinch/pan/fling).
 */
export function startNativeMapUiRectSync() {
  if (!isNativeMapSupported() || typeof window === "undefined") return () => {};
  let timer = null;
  let lastJson = "";

  const pushRects = () => {
    timer = null;
    try {
      const els = document.querySelectorAll(UI_RECT_SELECTORS);
      const rects = [];
      for (const el of els) {
        const r = el.getBoundingClientRect();
        if (r.width <= 2 || r.height <= 2) continue;
        // Skip off-screen elements
        if (r.bottom < 0 || r.right < 0 || r.top > window.innerHeight || r.left > window.innerWidth) continue;
        rects.push({
          l: Math.round(r.left),
          t: Math.round(r.top),
          r: Math.round(r.right),
          b: Math.round(r.bottom),
        });
      }
      const json = JSON.stringify(rects);
      if (json !== lastJson) {
        lastJson = json;
        window.WayoraNative?.setNativeMapUiRects?.(json);
      }
    } catch {
      /* ignore */
    }
  };

  const schedule = () => {
    if (timer) return;
    timer = window.setTimeout(pushRects, 180);
  };

  pushRects();
  const obs = new MutationObserver(schedule);
  obs.observe(document.body, {
    childList: true,
    subtree: true,
  });
  window.addEventListener("resize", schedule, { passive: true });
  window.addEventListener("click", schedule, { passive: true, capture: true });
  const heartbeat = window.setInterval(() => {
    if (document.hidden) return;
    pushRects();
  }, 2500);

  return () => {
    if (timer) window.clearTimeout(timer);
    window.clearInterval(heartbeat);
    obs.disconnect();
    window.removeEventListener("resize", schedule);
    window.removeEventListener("click", schedule, { capture: true });
    try {
      window.WayoraNative?.setNativeMapUiRects?.("[]");
    } catch {
      /* ignore */
    }
  };
}
