import { supabase } from "../supabase";

const STORAGE_PREFIX = "wayora_wavy_memory_v1_";

const DEFAULT_MEMORY = {
  nickname: "",
  homeLocation: null, // { label, coords? }
  workLocation: null, // { label, coords? }
  frequentPlaces: [], // [{ label, kind?, coords? }]
  preferredTravelMode: "",
  routePreference: "",
  languagePreference: "",
  notes: [], // short helpful strings (max 12)
  updatedAt: null,
};

function getKey(userId) {
  return `${STORAGE_PREFIX}${String(userId || "").trim()}`;
}

function normalizeMemory(raw) {
  const m = raw && typeof raw === "object" ? raw : {};
  return {
    nickname: String(m.nickname || "").trim().slice(0, 60),
    homeLocation:
      m.homeLocation && typeof m.homeLocation === "object" && m.homeLocation.label
        ? {
            label: String(m.homeLocation.label).trim().slice(0, 120),
            ...(Array.isArray(m.homeLocation.coords) && m.homeLocation.coords.length >= 2
              ? { coords: [Number(m.homeLocation.coords[0]), Number(m.homeLocation.coords[1])] }
              : {}),
          }
        : null,
    workLocation:
      m.workLocation && typeof m.workLocation === "object" && m.workLocation.label
        ? {
            label: String(m.workLocation.label).trim().slice(0, 120),
            ...(Array.isArray(m.workLocation.coords) && m.workLocation.coords.length >= 2
              ? { coords: [Number(m.workLocation.coords[0]), Number(m.workLocation.coords[1])] }
              : {}),
          }
        : null,
    frequentPlaces: Array.isArray(m.frequentPlaces)
      ? m.frequentPlaces
          .filter((p) => p && typeof p === "object" && p.label)
          .slice(0, 8)
          .map((p) => ({
            label: String(p.label).trim().slice(0, 100),
            kind: String(p.kind || "saved").trim().slice(0, 40),
            ...(Array.isArray(p.coords) && p.coords.length >= 2
              ? { coords: [Number(p.coords[0]), Number(p.coords[1])] }
              : {}),
          }))
      : [],
    preferredTravelMode: String(m.preferredTravelMode || "").trim().slice(0, 30),
    routePreference: String(m.routePreference || "").trim().slice(0, 60),
    languagePreference: String(m.languagePreference || "").trim().slice(0, 40),
    notes: Array.isArray(m.notes)
      ? [...new Set(m.notes.map((n) => String(n || "").trim().slice(0, 140)).filter(Boolean))].slice(-12)
      : [],
    updatedAt: m.updatedAt || null,
  };
}

/**
 * Loads Wavy's saved memory for a signed-in user.
 * Returns null if the user is not signed in.
 */
export function loadWavyUserMemory(user) {
  const userId = String(user?.id || "").trim();
  if (!userId) return null;
  let local = null;
  if (typeof window !== "undefined") {
    try {
      const raw = window.localStorage.getItem(getKey(userId));
      if (raw) local = JSON.parse(raw);
    } catch {
      /* ignore storage errors */
    }
  }
  const remote = user?.user_metadata?.wayora_wavy_memory || null;
  if (local && remote) {
    const lTs = Date.parse(local.updatedAt || "") || 0;
    const rTs = Date.parse(remote.updatedAt || "") || 0;
    return normalizeMemory(rTs > lTs ? remote : local);
  }
  return normalizeMemory(remote || local || DEFAULT_MEMORY);
}

/**
 * Merges and saves Wavy user memory for a signed-in user to both localStorage
 * and Supabase auth user_metadata so it persists across devices with no DB migration.
 */
export async function saveWavyUserMemory(user, patch = {}) {
  const userId = String(user?.id || "").trim();
  if (!userId) {
    return { ok: false, error: "not_signed_in", message: "Sign in to let Wavy remember your details." };
  }
  const prev = loadWavyUserMemory(user) || { ...DEFAULT_MEMORY };
  const mergedNotes = Array.isArray(patch.notes)
    ? patch.notes
    : patch.addNote
      ? [...(prev.notes || []), String(patch.addNote).trim()]
      : prev.notes || [];
  let mergedFrequent = prev.frequentPlaces || [];
  if (patch.addFrequentPlace && typeof patch.addFrequentPlace === "object" && patch.addFrequentPlace.label) {
    const label = String(patch.addFrequentPlace.label).trim();
    mergedFrequent = [
      { ...patch.addFrequentPlace, label },
      ...mergedFrequent.filter((p) => p.label.toLowerCase() !== label.toLowerCase()),
    ].slice(0, 8);
  } else if (Array.isArray(patch.frequentPlaces)) {
    mergedFrequent = patch.frequentPlaces;
  }

  const next = normalizeMemory({
    ...prev,
    ...(patch.nickname !== undefined ? { nickname: patch.nickname } : {}),
    ...(patch.homeLocation !== undefined
      ? { homeLocation: typeof patch.homeLocation === "string" ? { label: patch.homeLocation } : patch.homeLocation }
      : {}),
    ...(patch.workLocation !== undefined
      ? { workLocation: typeof patch.workLocation === "string" ? { label: patch.workLocation } : patch.workLocation }
      : {}),
    frequentPlaces: mergedFrequent,
    ...(patch.preferredTravelMode !== undefined ? { preferredTravelMode: patch.preferredTravelMode } : {}),
    ...(patch.routePreference !== undefined ? { routePreference: patch.routePreference } : {}),
    ...(patch.languagePreference !== undefined ? { languagePreference: patch.languagePreference } : {}),
    notes: mergedNotes,
    updatedAt: new Date().toISOString(),
  });

  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(getKey(userId), JSON.stringify(next));
    } catch {
      /* ignore storage errors */
    }
  }

  let syncedCloud = false;
  if (supabase?.auth?.updateUser) {
    try {
      const { error } = await supabase.auth.updateUser({
        data: { wayora_wavy_memory: next },
      });
      syncedCloud = !error;
    } catch {
      syncedCloud = false;
    }
  }
  return { ok: true, memory: next, syncedCloud };
}

export async function clearWavyUserMemory(user) {
  const userId = String(user?.id || "").trim();
  if (!userId) return { ok: false, error: "not_signed_in" };
  if (typeof window !== "undefined") {
    try {
      window.localStorage.removeItem(getKey(userId));
    } catch {
      /* ignore storage errors */
    }
  }
  if (supabase?.auth?.updateUser) {
    try {
      await supabase.auth.updateUser({ data: { wayora_wavy_memory: null } });
    } catch {
      /* ignore */
    }
  }
  return { ok: true };
}
