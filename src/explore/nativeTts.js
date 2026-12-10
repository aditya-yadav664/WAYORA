const pendingSpeech = new Map();
let utteranceSequence = 1;

if (typeof window !== "undefined" && !window.WAYORA_NATIVE_TTS_EVENT) {
  window.WAYORA_NATIVE_TTS_EVENT = (id, event) => {
    const key = String(id);
    const handler = pendingSpeech.get(key);
    if (handler) handler(String(event));
    if (event === "done" || event === "error" || event === "stopped") pendingSpeech.delete(key);
  };
}

/** Uses Android's TextToSpeech engine; returns empty string when not in the native app. */
export async function speakNativeText(text, languageTag = "en-IN", onEvent = () => {}) {
  if (typeof window === "undefined") return "";
  const bridge = window.WayoraNative;
  if (!bridge?.speakWavy || !bridge?.isWavyTtsReady) return "";
  for (let attempt = 0; attempt < 20; attempt++) {
    try {
      if (bridge.isWavyTtsReady()) break;
    } catch {
      return "";
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  try {
    if (!bridge.isWavyTtsReady()) return "";
    const id = `wayora-tts-${Date.now()}-${utteranceSequence++}`;
    pendingSpeech.set(id, (event) => onEvent(event, id));
    if (!bridge.speakWavy(String(text || ""), String(languageTag || "en-IN"), id)) {
      pendingSpeech.delete(id);
      return "";
    }
    return id;
  } catch {
    return "";
  }
}

export function stopNativeText(id = "") {
  if (id) pendingSpeech.delete(String(id));
  try { window.WayoraNative?.stopWavySpeech?.(); } catch { /* ignore */ }
}
