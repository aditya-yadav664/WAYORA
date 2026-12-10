import {
  DEFAULT_LIVE_MODEL,
  discoverLiveModel,
  requestGeminiLiveToken,
  pcm16Base64ToFloat32,
} from "./geminiLive.js";

const VOICE_NAME = "Aoede";
const CACHE_LIMIT = 40;
const NAV_SYSTEM_PROMPT =
  "You are Wayora's GPS voice navigator. Speak ONLY the exact navigation cue provided by the user clearly, smoothly, and completely at a steady pace. Do not add greetings, commentary, or extra words.";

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

function concatFloat32(chunks) {
  const total = chunks.reduce((n, c) => n + c.length, 0);
  const out = new Float32Array(total);
  let off = 0;
  for (const c of chunks) {
    out.set(c, off);
    off += c.length;
  }
  return out;
}

/**
 * Persistent Gemini neural-voice navigator (`Aoede`) over a lightweight audio-only WebSocket.
 * Plays complete sentences smoothly without cutting off mid-phrase or flip-flopping voices.
 */
export function createNavVoiceSpeaker() {
  const phraseCache = new Map();
  let ctx = null;
  let nextPlayTime = 0;
  let ws = null;
  let connectPromise = null;
  let setupDone = false;
  let activeSources = new Set();
  let activeTurnText = "";
  let activeTurnChunks = [];
  let inFlight = false;
  let queuedText = "";
  let turnTimeout = null;
  let cancelled = false;

  function ensureCtx() {
    if (typeof window === "undefined") return null;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;
    if (!ctx) {
      ctx = new AudioCtx({ sampleRate: 24000 });
      nextPlayTime = ctx.currentTime;
    }
    if (ctx.state === "suspended") ctx.resume().catch(() => {});
    return ctx;
  }

  function schedulePcm(samples) {
    const audioCtx = ensureCtx();
    if (!audioCtx || !samples?.length || cancelled) return;
    const buf = audioCtx.createBuffer(1, samples.length, 24000);
    buf.getChannelData(0).set(samples);
    const src = audioCtx.createBufferSource();
    src.buffer = buf;
    src.connect(audioCtx.destination);
    const startAt = Math.max(audioCtx.currentTime + 0.025, nextPlayTime);
    nextPlayTime = startAt + buf.duration;
    activeSources.add(src);
    src.onended = () => {
      activeSources.delete(src);
      if (activeSources.size === 0 && !inFlight && !cancelled && queuedText) {
        const next = queuedText;
        queuedText = "";
        speak(next);
      }
    };
    src.start(startAt);
  }

  function flushNextIfIdle() {
    if (!inFlight && activeSources.size === 0 && !cancelled && queuedText) {
      const next = queuedText;
      queuedText = "";
      speak(next);
    }
  }

  function speakFallback(text) {
    if (typeof window === "undefined" || !window.speechSynthesis || cancelled) return;
    try {
      const utter = new SpeechSynthesisUtterance(text);
      const best = pickBestBrowserVoice(window.speechSynthesis.getVoices?.() || []);
      if (best) utter.voice = best;
      utter.rate = 0.98;
      utter.pitch = 1.02;
      inFlight = true;
      utter.onend = () => {
        inFlight = false;
        flushNextIfIdle();
      };
      utter.onerror = () => {
        inFlight = false;
        flushNextIfIdle();
      };
      window.speechSynthesis.speak(utter);
    } catch {
      inFlight = false;
    }
  }

  function ensureConnection() {
    if (ws && ws.readyState === WebSocket.OPEN && setupDone) return Promise.resolve(true);
    if (connectPromise) return connectPromise;

    connectPromise = (async () => {
      try {
        const key = await requestGeminiLiveToken();
        if (!key) return false;
        const model = await discoverLiveModel(key).catch(() => DEFAULT_LIVE_MODEL);
        const isEphemeral = key.startsWith("auth_tokens/");
        const url = isEphemeral
          ? `wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1alpha.GenerativeService.BidiGenerateContentConstrained?access_token=${encodeURIComponent(key)}`
          : `wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent?key=${encodeURIComponent(key)}`;

        return await new Promise((resolve) => {
          const sock = new WebSocket(url);
          ws = sock;
          setupDone = false;
          let settled = false;
          const finishConn = (ok) => {
            if (!settled) {
              settled = true;
              resolve(ok);
            }
          };

          sock.onopen = () => {
            sock.send(
              JSON.stringify({
                setup: {
                  model: model.startsWith("models/") ? model : `models/${model}`,
                  generationConfig: {
                    responseModalities: ["AUDIO"],
                    thinkingConfig: { thinkingBudget: 0 },
                    speechConfig: {
                      voiceConfig: { prebuiltVoiceConfig: { voiceName: VOICE_NAME } },
                    },
                  },
                  systemInstruction: { parts: [{ text: NAV_SYSTEM_PROMPT }] },
                },
              }),
            );
          };

          sock.onmessage = async (ev) => {
            try {
              const txt = ev.data instanceof Blob ? await ev.data.text() : ev.data;
              const msg = JSON.parse(txt);
              if (msg.setupComplete && !setupDone) {
                setupDone = true;
                finishConn(true);
                return;
              }
              const sc = msg.serverContent;
              if (!sc) return;
              const parts = sc.modelTurn?.parts || [];
              for (const part of parts) {
                if (part.inlineData?.mimeType?.startsWith("audio/pcm") && part.inlineData?.data) {
                  const samples = pcm16Base64ToFloat32(part.inlineData.data);
                  activeTurnChunks.push(samples);
                  schedulePcm(samples);
                }
              }
              if (sc.turnComplete) {
                clearTimeout(turnTimeout);
                inFlight = false;
                if (activeTurnText && activeTurnChunks.length) {
                  const combined = concatFloat32(activeTurnChunks);
                  if (phraseCache.size >= CACHE_LIMIT) {
                    phraseCache.delete(phraseCache.keys().next().value);
                  }
                  phraseCache.set(activeTurnText, combined);
                }
                activeTurnText = "";
                activeTurnChunks = [];
                flushNextIfIdle();
              }
            } catch {
              /* ignore malformed keepalive */
            }
          };

          sock.onerror = () => {
            clearTimeout(turnTimeout);
            inFlight = false;
            setupDone = false;
            finishConn(false);
          };

          sock.onclose = () => {
            clearTimeout(turnTimeout);
            inFlight = false;
            setupDone = false;
            if (ws === sock) ws = null;
            finishConn(false);
          };
        });
      } finally {
        connectPromise = null;
      }
    })();

    return connectPromise;
  }

  function warmUp() {
    cancelled = false;
    ensureCtx();
    ensureConnection().catch(() => {});
  }

  async function speak(text) {
    const clean = String(text || "").trim();
    if (!clean) return;
    cancelled = false;
    ensureCtx();

    // Never chop off an actively playing sentence mid-word; queue latest cue instead
    const browserSpeaking =
      typeof window !== "undefined" && Boolean(window.speechSynthesis?.speaking);
    if (inFlight || activeSources.size > 0 || browserSpeaking) {
      if (clean !== activeTurnText) {
        queuedText = clean;
      }
      return;
    }

    if (phraseCache.has(clean)) {
      activeTurnText = clean;
      schedulePcm(phraseCache.get(clean));
      activeTurnText = "";
      return;
    }

    const ok = await ensureConnection();
    if (cancelled) return;

    if (!ok || !ws || ws.readyState !== WebSocket.OPEN || !setupDone) {
      speakFallback(clean);
      return;
    }

    inFlight = true;
    activeTurnText = clean;
    activeTurnChunks = [];
    clearTimeout(turnTimeout);
    turnTimeout = setTimeout(() => {
      inFlight = false;
      activeTurnText = "";
      activeTurnChunks = [];
      flushNextIfIdle();
    }, 9000);

    ws.send(
      JSON.stringify({
        clientContent: {
          turns: [{ role: "user", parts: [{ text: clean }] }],
          turnComplete: true,
        },
      }),
    );
  }

  function cancel() {
    cancelled = true;
    queuedText = "";
    inFlight = false;
    activeTurnText = "";
    activeTurnChunks = [];
    clearTimeout(turnTimeout);
    for (const src of activeSources) {
      try {
        src.stop();
      } catch {
        /* ignore */
      }
    }
    activeSources.clear();
    if (ctx) nextPlayTime = ctx.currentTime;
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
    if (ws && ws.readyState <= WebSocket.OPEN) {
      try {
        ws.close(1000, "Nav stopped");
      } catch {
        /* ignore */
      }
    }
    ws = null;
    setupDone = false;
  }

  return { speak, warmUp, cancel, destroy };
}
