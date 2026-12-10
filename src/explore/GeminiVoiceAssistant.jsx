import React, { startTransition, useEffect, useRef, useState } from "react";
import {
  ChevronDown,
  ChevronUp,
  KeyRound,
  LocateFixed,
  Mic,
  MicOff,
  PhoneOff,
  Send,
  VolumeX,
  X,
} from "lucide-react";

function WavyBotIcon({ size = 20, state = "idle" }) {
  const active = state === "listening" || state === "speaking" || state === "thinking";
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 28 28"
      fill="none"
      className={`wavy-robo-svg ${active ? `is-${state}` : ""}`}
      aria-hidden="true"
    >
      <line x1="14" y1="2.5" x2="14" y2="6" stroke="#c5f36a" strokeWidth="2" strokeLinecap="round" />
      <circle cx="14" cy="2.2" r="1.8" fill={state === "speaking" ? "#38bdf8" : "#c5f36a"} />
      <rect x="4" y="6.2" width="20" height="16.5" rx="6.5" fill="#132629" stroke="#c5f36a" strokeWidth="1.8" />
      <rect x="7" y="9.5" width="14" height="8.5" rx="3.5" fill="#091316" />
      <circle className="wavy-eye" cx="11.2" cy="13.8" r="1.6" fill="#c5f36a" />
      <circle className="wavy-eye" cx="16.8" cy="13.8" r="1.6" fill="#c5f36a" />
      <path
        d={state === "speaking" ? "M10.5 19.6 Q14 21.8 17.5 19.6" : "M11.5 19.8 Q14 21 16.5 19.8"}
        stroke="#7dd3fc"
        strokeWidth="1.6"
        strokeLinecap="round"
        fill="none"
      />
    </svg>
  );
}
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
  const [expanded, setExpanded] = useState(false);
  const [kbOpen, setKbOpen] = useState(false);

  useEffect(() => {
    onOpenChange?.(open);
    if (!open) {
      setExpanded(false);
      setKbOpen(false);
    }
  }, [open, onOpenChange]);

  useEffect(() => {
    if (!isMobile || typeof document === "undefined") return undefined;
    document.body.classList.toggle("wayora-kb-open", Boolean(open && kbOpen));
    return () => document.body.classList.remove("wayora-kb-open");
  }, [isMobile, open, kbOpen]);

  useEffect(() => {
    if (!isMobile || typeof window === "undefined" || !window.visualViewport) return undefined;
    const baseH = window.innerHeight;
    const onResize = () => {
      const vvH = window.visualViewport?.height || window.innerHeight;
      setKbOpen(baseH - vvH > 120);
    };
    window.visualViewport.addEventListener("resize", onResize);
    return () => window.visualViewport.removeEventListener("resize", onResize);
  }, [isMobile]);

  const touchStartYRef = useRef(null);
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
  }, [messages, open, kbOpen, expanded]);

  useEffect(() => () => sessionRef.current?.stop(), []);

  function appendTranscript({ role, text, streaming, final }) {
    const update = () => {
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
    };
    // Defer user transcription state updates so Wavy's audio playback renders and speaks FIRST.
    if (role === "user" && streaming) {
      startTransition(update);
    } else {
      update();
    }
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
    window.WayoraNative?.prepareWebMediaCapture?.(true);
    window.WayoraNative?.pauseWakeWordService?.();
    await new Promise((r) => setTimeout(r, 240));

    try {
      if (!gpsReady && onRequestGps) {
        Promise.resolve(onRequestGps()).catch(() => {});
      }
      await sess.connect({ enableMic: true });
      return true;
    } catch (err) {
      setError(err?.message || "Could not connect to Gemini Multimodal Live.");
      setState("idle");
      window.WayoraNative?.prepareWebMediaCapture?.(false);
      window.WayoraNative?.resumeWakeWordService?.();
      return false;
    }
  }

  useEffect(() => {
    const openAssistant = () => {
      setOpen(true);
      if (state === "idle") void startLiveSession();
    };
    const onWarningPrompt = (ev) => {
      const promptText = String(ev?.detail?.prompt || "").trim();
      if (!promptText) return;
      if (sessionRef.current && state !== "idle") {
        setOpen(true);
        sessionRef.current.sendText(promptText);
      } else if (ev?.detail?.autoConnect) {
        setOpen(true);
        void startLiveSession().then((ok) => {
          if (ok) setTimeout(() => sessionRef.current?.sendText(promptText), 550);
        });
      }
    };
    const onWakeTriggered = (ev) => {
      try {
        sessionStorage.removeItem("wayora_pending_wake_cmd");
        sessionStorage.removeItem("wayora_pending_wake_at");
      } catch {
        /* ignore */
      }
      const command = String(ev?.detail?.command || "").trim();
      const followUp = command
        ? command
        : "The user just said 'Hey Wavyy' to wake you. Immediately reply aloud in 2-3 friendly words like 'Hey! Wayora listening.' and be ready for their next question.";
      window.WayoraNative?.pauseWakeWordService?.();
      setOpen(true);
      if (sessionRef.current && state !== "idle") {
        setMuted(false);
        sessionRef.current.setMuted(false);
        sessionRef.current.sendText(followUp);
      } else {
        void startLiveSession().then((ok) => {
          if (ok) {
            setTimeout(() => sessionRef.current?.sendText(followUp), 120);
          }
        });
      }
    };
    const onPauseMicForSos = (ev) => {
      if (!sessionRef.current) return;
      if (ev?.detail?.paused) {
        setMuted(true);
        sessionRef.current.suspendMicHardware();
      } else {
        setMuted(false);
        void sessionRef.current.resumeMicHardware();
      }
    };
    window.addEventListener("wayora:open-gemini", openAssistant);
    window.addEventListener("wayora:gemini-warning-prompt", onWarningPrompt);
    window.addEventListener("wayora:wake-word-triggered", onWakeTriggered);
    window.addEventListener("wayora:pause-gemini-mic", onPauseMicForSos);
    const closeAssistant = () => setOpen(false);
    window.addEventListener("wayora:close-gemini", closeAssistant);

    try {
      const pendingCmd = sessionStorage.getItem("wayora_pending_wake_cmd");
      const pendingAt = Number(sessionStorage.getItem("wayora_pending_wake_at") || 0);
      if (pendingCmd !== null && (!pendingAt || Date.now() - pendingAt < 25000)) {
        sessionStorage.removeItem("wayora_pending_wake_cmd");
        sessionStorage.removeItem("wayora_pending_wake_at");
        onWakeTriggered({ detail: { command: pendingCmd } });
      }
    } catch {
      /* ignore */
    }

    return () => {
      window.removeEventListener("wayora:open-gemini", openAssistant);
      window.removeEventListener("wayora:gemini-warning-prompt", onWarningPrompt);
      window.removeEventListener("wayora:wake-word-triggered", onWakeTriggered);
      window.removeEventListener("wayora:pause-gemini-mic", onPauseMicForSos);
      window.removeEventListener("wayora:close-gemini", closeAssistant);
    };
  }, [hasKey, state]);

  function handleSaveKey(e) {
    e.preventDefault();
    const cleaned = apiKeyDraft.trim();
    if (!cleaned) return;
    setStoredGeminiKey(cleaned);
    try { window.WayoraNative?.setWakeGeminiKey?.(cleaned); } catch {}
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
    window.WayoraNative?.prepareWebMediaCapture?.(false);
    window.WayoraNative?.resumeWakeWordService?.();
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
      ? "Waking Wavy…"
      : state === "hearing"
        ? "Hearing you…"
        : state === "listening"
          ? "Wavy listening…"
          : state === "speaking"
            ? "Wavy speaking…"
            : state === "thinking"
              ? "Thinking…"
              : state === "muted"
                ? "Mic muted · Wavy"
                : state === "ready"
                  ? "Wavy ready"
                  : "Wavy";

  return (
    <div
      className={`gva-root ${navActive ? "in-nav" : ""} ${isMobile ? "is-mobile" : ""} ${open ? "is-open" : ""} ${expanded ? "is-expanded" : ""} ${kbOpen ? "is-kb-open" : ""} ${obscured && !open ? "is-obscured" : ""}`}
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
          title="Talk to Wavy — WAYORA's hands-free robot co-pilot"
        >
          <WavyBotIcon size={20} state={state} />
          <span>{isLive ? statusLabel : "Ask Wavy"}</span>
        </button>
      ) : (
        <section className="gva-panel" aria-label="Wavy Voice Assistant">
          {isMobile && (
            <div
              className="gva-swipe-handle"
              onTouchStart={(e) => {
                touchStartYRef.current = e.touches?.[0]?.clientY ?? null;
              }}
              onTouchEnd={(e) => {
                const startY = touchStartYRef.current;
                touchStartYRef.current = null;
                const endY = e.changedTouches?.[0]?.clientY;
                if (startY == null || endY == null) return;
                const delta = endY - startY;
                if (delta < -28) setExpanded(true);
                else if (delta > 36) {
                  if (expanded) setExpanded(false);
                  else setOpen(false);
                }
              }}
              onClick={() => setExpanded((v) => !v)}
              title={expanded ? "Swipe down to collapse" : "Swipe up for full chat"}
            >
              <span />
            </div>
          )}
          <div className="gva-head">
            <div className="gva-title">
              <WavyBotIcon size={24} state={state} />
              <div>
                <strong>Wavy</strong>
                <small>{statusLabel} · {gpsReady ? "GPS ready" : "GPS standby"}</small>
              </div>
            </div>
            <div className="gva-head-btns">
              {isMobile && (
                <button
                  type="button"
                  onClick={() => setExpanded((v) => !v)}
                  aria-label={expanded ? "Collapse chat height" : "Expand chat full screen"}
                  title={expanded ? "Compact view" : "Expand full chat"}
                >
                  {expanded ? <ChevronDown size={14} /> : <ChevronUp size={14} />}
                </button>
              )}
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
                    Hi, I&apos;m Wavy! Ask me in English, Hindi, or any language — routes, open shops,
                    hazards ahead, Guardian controls, or live traffic.
                  </div>
                ) : (
                  messages.map((m) => (
                    <div key={m.id} className={`gva-msg gva-msg-${m.role}`}>
                      {m.role !== "tool" && (
                        <small>{m.role === "user" ? "You" : "Wavy"}</small>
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
                            ? "Mic paused while Wavy speaks"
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
                  onFocus={() => setKbOpen(true)}
                  onBlur={() => setTimeout(() => setKbOpen(false), 180)}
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
