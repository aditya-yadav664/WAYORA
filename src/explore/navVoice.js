import { speakNativeText, stopNativeText } from "./nativeTts.js";

const ROAD_ABBR = [
  [/\bRd\.?(?=\s|,|$)/gi, "Road"],
  [/\bSt\.?(?=\s|,|$)/gi, "Street"],
  [/\bAve\.?(?=\s|,|$)/gi, "Avenue"],
  [/\bBlvd\.?(?=\s|,|$)/gi, "Boulevard"],
  [/\bLn\.?(?=\s|,|$)/gi, "Lane"],
  [/\bPkwy\.?(?=\s|,|$)/gi, "Parkway"],
  [/\bFt\.?(?=\s|,|$)/gi, "Feet"],
  [/\b(\d+)\s*m\b/gi, "$1 metres"],
  [/\b(\d+(?:\.\d+)?)\s*km\b/gi, "$1 kilometres"],
];

/** Normalizes terse routing instructions into natural spoken English cues. */
export function formatSpokenDirection({
  instruction = "",
  distanceM = 0,
  arrived = false,
  isNow = false,
} = {}) {
  if (arrived) return "You have arrived at your destination.";
  let clean = String(instruction || "").trim();
  if (!clean) return "";
  for (const [re, rep] of ROAD_ABBR) {
    clean = clean.replace(re, rep);
  }
  if (isNow || distanceM <= 30) {
    return clean;
  }
  const rounded = distanceM >= 100 ? Math.round(distanceM / 10) * 10 : Math.round(distanceM / 5) * 5;
  const body = clean.charAt(0).toLowerCase() + clean.slice(1);
  return `In ${Math.max(10, rounded)} metres, ${body}`;
}

/** Selects the clearest available neural/natural browser voice as offline fallback. */
export function pickBestBrowserVoice(voices = []) {
  if (!Array.isArray(voices) || !voices.length) return null;
  const english = voices.filter((v) => /^en([-_]|$)/i.test(v?.lang || ""));
  const pool = english.length ? english : voices;
  const score = (v) => {
    const n = `${v?.name || ""} ${v?.lang || ""}`;
    let s = 0;
    if (/natural|neural|online/i.test(n)) s += 50;
    if (/google\s+(uk|us)\s+english|aria|sonia|neerja|jenny|samantha|karen/i.test(n)) s += 40;
    if (/female|aoede/i.test(n)) s += 10;
    if (/en[-_]in/i.test(v?.lang || "")) s += 12;
    else if (/en[-_](gb|us)/i.test(v?.lang || "")) s += 8;
    if (!v?.localService) s += 6;
    return s;
  };
  return [...pool].sort((a, b) => score(b) - score(a))[0] || null;
}

/** Speaks navigation cues with the phone/browser voice engine without Gemini requests. */
export function createNavVoiceSpeaker() {
  let queuedText = "";
  let cancelled = false;
  let speaking = false;
  let nativeId = "";

  function warmUp() {
    cancelled = false;
    if (typeof window !== "undefined") window.speechSynthesis?.getVoices?.();
  }

  async function speak(text) {
    const clean = String(text || "").trim();
    if (!clean) return;
    cancelled = false;
    if (speaking || window.speechSynthesis?.speaking || window.speechSynthesis?.pending) {
      queuedText = clean;
      return;
    }
    speaking = true;
    const nativeUtteranceId = await speakNativeText(clean, "en-IN", (event, id) => {
      if (event === "start" || id !== nativeId) return;
      nativeId = "";
      speaking = false;
      if (event === "error") {
        speakBrowser(clean);
        return;
      }
      playQueued();
    });
    if (cancelled) {
      if (nativeUtteranceId) stopNativeText(nativeUtteranceId);
      speaking = false;
      return;
    }
    if (nativeUtteranceId) {
      nativeId = nativeUtteranceId;
      return;
    }
    speakBrowser(clean);
  }

  function playQueued() {
    if (cancelled || speaking || !queuedText) return;
    const next = queuedText;
    queuedText = "";
    void speak(next);
  }

  function speakBrowser(clean) {
    if (typeof window === "undefined" || !window.speechSynthesis || typeof SpeechSynthesisUtterance === "undefined") {
      speaking = false;
      return;
    }
    try {
      const utterance = new SpeechSynthesisUtterance(clean);
      const best = pickBestBrowserVoice(window.speechSynthesis.getVoices?.() || []);
      if (best) utterance.voice = best;
      utterance.rate = 0.98;
      utterance.pitch = 1.02;
      const done = () => {
        speaking = false;
        playQueued();
      };
      utterance.onend = done;
      utterance.onerror = done;
      window.speechSynthesis.speak(utterance);
    } catch {
      speaking = false;
    }
  }

  function cancel() {
    cancelled = true;
    queuedText = "";
    speaking = false;
    if (nativeId) {
      stopNativeText(nativeId);
      nativeId = "";
    }
    if (typeof window !== "undefined" && window.speechSynthesis) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        /* ignore */
      }
    }
  }

  function destroy() {
    cancel();
  }

  return { speak, warmUp, cancel, destroy };
}
