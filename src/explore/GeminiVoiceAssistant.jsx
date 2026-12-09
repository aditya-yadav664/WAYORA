import React, { useEffect, useRef, useState } from "react";
import {
  KeyRound,
  LocateFixed,
  Mic,
  MicOff,
  PhoneOff,
  Send,
  Sparkles,
  VolumeX,
  X,
} from "lucide-react";
import { supabase } from "../supabase";
import {
  GeminiLiveSession,
  getStoredGeminiKey,
  setStoredGeminiKey,
} from "./geminiLive";
import "./gemini-voice.css";

let nativePermissionRequestId = 1;
const pendingNativePermissions = new Map();
if (typeof window !== "undefined" && !window.WAYORA_NATIVE_PERMISSION) {
  window.WAYORA_NATIVE_PERMISSION = (id, granted) => {
    const resolve = pendingNativePermissions.get(id);
    if (!resolve) return;
    pendingNativePermissions.delete(id);
    resolve(Boolean(granted));
  };
}

function requestNativeMicrophonePermission() {
  const bridge = typeof window !== "undefined" ? window.WayoraNative : null;
  if (!bridge?.requestMicrophonePermission) return Promise.resolve(true);
  const id = nativePermissionRequestId++;
  return new Promise((resolve) => {
    const timeout = setTimeout(() => {
      pendingNativePermissions.delete(id);
      resolve(false);
    }, 65000);
    pendingNativePermissions.set(id, (granted) => {
      clearTimeout(timeout);
      resolve(granted);
    });
    try {
      bridge.requestMicrophonePermission(id);
    } catch {
      clearTimeout(timeout);
      pendingNativePermissions.delete(id);
      resolve(false);
    }
  });
}

export function GeminiVoiceAssistant({
  getContext,
  onToolCall,
  navActive = false,
  gpsReady = false,
  onRequestGps,
  isMobile = false,
  bottomOffset,
  obscured = false,
  onOpenChange,
}) {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    onOpenChange?.(open);
  }, [open, onOpenChange]);
  const [state, setState] = useState("idle"); // idle | connecting | listening | muted | thinking | speaking | ready
  const [error, setError] = useState("");
  const [apiKeyDraft, setApiKeyDraft] = useState("");
  const [hasKey, setHasKey] = useState(() => Boolean(getStoredGeminiKey()));
  const [muted, setMuted] = useState(false);
  const [micLevel, setMicLevel] = useState(0);
  const [textDraft, setTextDraft] = useState("");
  const [messages, setMessages] = useState([]);

  const sessionRef = useRef(null);
  const latestRef = useRef({ getContext, onToolCall });
  const feedEndRef = useRef(null);

  latestRef.current = { getContext, onToolCall };

  useEffect(() => {
    feedEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, open]);

  useEffect(() => () => sessionRef.current?.stop(), []);

  function appendTranscript({ role, text, streaming, final }) {
    setMessages((curr) => {
      if (role === "tool") {
        return [...curr.slice(-24), { id: Date.now() + Math.random(), role, text }];
      }
      if (!text && final) {
        const last = curr[curr.length - 1];
        if (last && last.role === role && !last.sealed) {
          return [...curr.slice(0, -1), { ...last, sealed: true }];
        }
        return curr;
      }
      const last = curr[curr.length - 1];
      if (streaming && last && last.role === role && !last.sealed) {
        return [
          ...curr.slice(0, -1),
          { ...last, text: `${last.text}${last.text && !text.startsWith(" ") ? "" : ""}${text}` },
        ];
      }
      if (final && last && last.role === role && !last.sealed) {
        return [...curr.slice(0, -1), { ...last, text: text || last.text, sealed: true }];
      }
      const sealedCurr = last && !last.sealed ? [...curr.slice(0, -1), { ...last, sealed: true }] : curr;
      return [
        ...sealedCurr.slice(-24),
        { id: Date.now() + Math.random(), role, text: text || "", sealed: Boolean(final) },
      ];
    });
  }

  async function resolveLiveCredential() {
    const localKey = getStoredGeminiKey();
    if (localKey) return localKey;
    if (supabase) {
      try {
        const { data, error: fnErr } = await supabase.functions.invoke("gemini-live-token");
        if (!fnErr && data?.token) return data.token;
      } catch {
        /* ignore if edge function is not deployed yet */
      }
    }
    return "";
  }

  async function startLiveSession(explicitKey) {
    setError("");
    const credential = (explicitKey || (await resolveLiveCredential())).trim();
    if (!credential) {
      setOpen(true);
      setHasKey(false);
      return;
    }

    setOpen(true);
    if (window.WayoraNative?.requestMicrophonePermission) {
      const microphoneGranted = await requestNativeMicrophonePermission();
      if (!microphoneGranted) {
        setError("Microphone access is off. Allow it in Android app permissions, then try again.");
        setState("idle");
        return;
      }
    }

    sessionRef.current?.stop();
    const sess = new GeminiLiveSession({
      apiKey: credential,
      getContext: () => latestRef.current.getContext?.(),
      onToolCall: (name, args) => latestRef.current.onToolCall?.(name, args),
      onState: (nextState) => setState(nextState),
      onTranscript: appendTranscript,
      onMicLevel: (lvl) => setMicLevel((prev) => prev * 0.45 + lvl * 0.55),
      onError: (msg) => setError(msg),
    });
    sessionRef.current = sess;
    setMuted(false);

    try {
      if (!gpsReady && onRequestGps) {
        Promise.resolve(onRequestGps()).catch(() => {});
      }
      await sess.connect({ enableMic: true });
    } catch (err) {
      setError(err?.message || "Could not connect to Gemini Multimodal Live.");
      setState("idle");
    }
  }

  useEffect(() => {
    const openAssistant = () => {
      setOpen(true);
      if (state === "idle" && hasKey) void startLiveSession();
    };
    window.addEventListener("wayora:open-gemini", openAssistant);
    return () => window.removeEventListener("wayora:open-gemini", openAssistant);
  }, [hasKey, state]);

  function handleSaveKey(e) {
    e.preventDefault();
    const cleaned = apiKeyDraft.trim();
    if (!cleaned) return;
    setStoredGeminiKey(cleaned);
    setHasKey(true);
    setApiKeyDraft("");
    startLiveSession(cleaned);
  }

  function stopSession() {
    sessionRef.current?.stop();
    sessionRef.current = null;
    setState("idle");
    setMuted(false);
    setMicLevel(0);
  }

  function toggleMute() {
    if (!sessionRef.current) return;
    const next = !muted;
    setMuted(next);
    sessionRef.current.setMuted(next);
  }

  function sendPrompt(e) {
    e.preventDefault();
    const txt = textDraft.trim();
    if (!txt) return;
    if (!sessionRef.current) {
      startLiveSession().then(() => {
        setTimeout(() => sessionRef.current?.sendText(txt), 350);
      });
    } else {
      sessionRef.current.sendText(txt);
    }
    setTextDraft("");
  }

  const isLive = state !== "idle";
  const statusLabel =
    state === "connecting"
      ? "Connecting Gemini Live…"
      : state === "hearing"
        ? "Hearing you…"
        : state === "listening"
          ? "Listening hands-free…"
          : state === "speaking"
            ? "Speaking live…"
            : state === "thinking"
              ? "Thinking…"
              : state === "muted"
                ? "Mic muted · live"
                : state === "ready"
                  ? "Live text ready"
                  : "Gemini Live Voice";

  return (
    <div
      className={`gva-root ${navActive ? "in-nav" : ""} ${isMobile ? "is-mobile" : ""} ${open ? "is-open" : ""} ${obscured && !open ? "is-obscured" : ""}`}
      style={
        isMobile && !open && typeof bottomOffset === "number"
          ? { bottom: `${bottomOffset}px` }
          : undefined
      }
    >
      {!open ? (
        <button
          type="button"
          className={`gva-fab ${isLive ? "live" : ""}`}
          onClick={() => {
            setOpen(true);
            if (!isLive && hasKey) startLiveSession();
          }}
          title="Hands-free Gemini Multimodal Live Voice Assistant"
        >
          <Sparkles size={15} />
          <span>{isLive ? statusLabel : "Gemini Live"}</span>
        </button>
      ) : (
        <section className="gva-panel" aria-label="Gemini Live Voice Assistant">
          <div className="gva-head">
            <div className="gva-title">
              <span className={`gva-dot ${state}`} />
              <div>
                <strong>Gemini Live Voice</strong>
                <small>{statusLabel} · {gpsReady ? "GPS ready" : "GPS standby"}</small>
              </div>
            </div>
            <div className="gva-head-btns">
              {onRequestGps && (
                <button
                  type="button"
                  title={gpsReady ? "Refresh live GPS" : "Grant / lock live GPS"}
                  onClick={() => Promise.resolve(onRequestGps({ forceRefresh: true })).catch(() => {})}
                  aria-label="Lock live GPS"
                >
                  <LocateFixed size={14} />
                </button>
              )}
              {hasKey && !import.meta.env?.VITE_GEMINI_API_KEY && (
                <button
                  type="button"
                  title="Change Gemini API key"
                  onClick={() => {
                    stopSession();
                    setStoredGeminiKey("");
                    setHasKey(false);
                  }}
                >
                  <KeyRound size={14} />
                </button>
              )}
              <button type="button" onClick={() => setOpen(false)} aria-label="Minimize voice drawer">
                <X size={15} />
              </button>
            </div>
          </div>

          {!hasKey && !isLive ? (
            <form className="gva-key-card" onSubmit={handleSaveKey}>
              <p>
                Connect a real <strong>Gemini API Key</strong> from{" "}
                <a
                  href="https://aistudio.google.com/apikey"
                  target="_blank"
                  rel="noreferrer"
                >
                  Google AI Studio
                </a>{" "}
                to talk hands-free with Gemini Multimodal Live (answers any question, Search
                grounding, and live Wayora map/route control).
              </p>
              <div className="gva-key-row">
                <input
                  type="password"
                  value={apiKeyDraft}
                  onChange={(e) => setApiKeyDraft(e.target.value)}
                  placeholder="Paste AIza... Gemini API key"
                />
                <button type="submit" className="primary compact" disabled={!apiKeyDraft.trim()}>
                  Connect
                </button>
              </div>
              <small>
                Or add <code>VITE_GEMINI_API_KEY</code> to <code>.env.local</code>.
              </small>
            </form>
          ) : (
            <>
              <div className="gva-feed">
                {messages.length === 0 ? (
                  <div className="gva-empty">
                    Ask anything hands-free — general questions, Bengaluru spots, route comparisons,
                    open shops, live traffic, or voice map commands. You can interrupt mid-reply.
                  </div>
                ) : (
                  messages.map((m) => (
                    <div key={m.id} className={`gva-msg gva-msg-${m.role}`}>
                      {m.role !== "tool" && (
                        <small>{m.role === "user" ? "You" : "Gemini"}</small>
                      )}
                      <span>{m.text}</span>
                    </div>
                  ))
                )}
                <div ref={feedEndRef} />
              </div>

              {error && <div className="gva-err">{error}</div>}

              <div className="gva-controls">
                {!isLive ? (
                  <button
                    type="button"
                    className="primary gva-start-btn"
                    onClick={() => startLiveSession()}
                  >
                    <Mic size={15} /> Start Hands-Free Voice
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      className={`gva-ctrl-btn ${muted ? "muted" : "active"}`}
                      onClick={toggleMute}
                      disabled={state === "speaking"}
                      title={
                        muted
                          ? "Unmute mic"
                          : state === "speaking"
                            ? "Mic paused while Gemini speaks"
                            : "Mute mic"
                      }
                    >
                      {muted || state === "speaking" ? <MicOff size={15} /> : <Mic size={15} />}
                      <span>
                        {muted ? "Unmute" : state === "speaking" ? "Mic paused" : "Mic on"}
                      </span>
                      {!muted && state !== "speaking" && (
                        <span className="gva-meter" aria-hidden="true">
                          {[0.12, 0.28, 0.52, 0.78].map((thr, idx) => (
                            <i
                              key={idx}
                              className={micLevel >= thr ? "on" : ""}
                              style={{ height: `${5 + idx * 3}px` }}
                            />
                          ))}
                        </span>
                      )}
                    </button>
                    {!muted && state !== "speaking" && (
                      <button
                        type="button"
                        className="gva-ctrl-btn"
                        onClick={() => sessionRef.current?.commitAudioTurn()}
                        title="Finish voice turn and answer now"
                      >
                        <Send size={14} />
                        <span>Done</span>
                      </button>
                    )}
                    {state === "speaking" && (
                      <button
                        type="button"
                        className="gva-ctrl-btn"
                        onClick={() => sessionRef.current?.interruptPlayback()}
                        title="Stop speaking"
                      >
                        <VolumeX size={15} />
                        <span>Interrupt</span>
                      </button>
                    )}
                    <button
                      type="button"
                      className="gva-ctrl-btn end"
                      onClick={stopSession}
                      title="End voice session"
                    >
                      <PhoneOff size={15} />
                      <span>End</span>
                    </button>
                  </>
                )}
              </div>

              <form className="gva-text-row" onSubmit={sendPrompt}>
                <input
                  type="text"
                  value={textDraft}
                  onChange={(e) => setTextDraft(e.target.value)}
                  placeholder="Or type any question…"
                />
                <button type="submit" disabled={!textDraft.trim()} aria-label="Send message">
                  <Send size={14} />
                </button>
              </form>
            </>
          )}
        </section>
      )}
    </div>
  );
}
