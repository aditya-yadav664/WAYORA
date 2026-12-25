import { useEffect, useState } from "react";

export const THEME_STORAGE_KEY = "wayora_theme_v1";
export const THEME_CHANGE_EVENT = "wayora-theme-changed";

export function normalizeTheme(value) {
  return value === "dark" ? "dark" : "light";
}

export function loadThemePreference() {
  if (typeof window === "undefined") return "light";
  try {
    return normalizeTheme(window.localStorage.getItem(THEME_STORAGE_KEY));
  } catch {
    return "light";
  }
}

export function applyThemeToDocument(theme) {
  if (typeof document === "undefined") return;
  const resolved = normalizeTheme(theme);
  const root = document.documentElement;
  root.dataset.theme = resolved;
  root.classList.toggle("dark", resolved === "dark");
  root.classList.toggle("light", resolved === "light");
  root.style.colorScheme = resolved;
  const metaThemeColor = document.querySelector('meta[name="theme-color"]');
  if (metaThemeColor) {
    metaThemeColor.setAttribute("content", resolved === "dark" ? "#0b1011" : "#f4f7f5");
  }
  try {
    window.WayoraNative?.setNativeMapSurfaceLight?.(resolved === "light");
  } catch {
    /* ignore */
  }
}

export function setThemePreference(nextTheme) {
  const resolved = normalizeTheme(nextTheme);
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, resolved);
    } catch {
      /* ignore storage errors */
    }
    applyThemeToDocument(resolved);
    window.dispatchEvent(
      new CustomEvent(THEME_CHANGE_EVENT, { detail: { theme: resolved } }),
    );
  }
  return resolved;
}

export function useWayoraTheme() {
  const [theme, setTheme] = useState(() => loadThemePreference());

  useEffect(() => {
    applyThemeToDocument(theme);
  }, [theme]);

  useEffect(() => {
    const sync = (event) => {
      const next =
        event?.detail?.theme != null
          ? normalizeTheme(event.detail.theme)
          : loadThemePreference();
      setTheme((cur) => (cur === next ? cur : next));
    };
    window.addEventListener(THEME_CHANGE_EVENT, sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener(THEME_CHANGE_EVENT, sync);
      window.removeEventListener("storage", sync);
    };
  }, []);

  const updateTheme = (next) => {
    const resolved = setThemePreference(next);
    setTheme(resolved);
  };

  return [theme, updateTheme];
}
