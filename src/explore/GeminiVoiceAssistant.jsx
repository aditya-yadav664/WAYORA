import React, { startTransition, useEffect, useRef, useState } from "react";
import {
  ChevronDown,
  ChevronUp,
  LocateFixed,
  Mic,
  MicOff,
  PhoneOff,
  Send,
  VolumeX,
  X,
} from "lucide-react";
import { WavyDropMascot } from "../components/WavyDropMascot";
import { emitWavyState, inferWavyStateFromTool } from "../lib/wavyStateBus";
import {
  GeminiLiveSession,
  prefetchGeminiLiveToken,
  requestGeminiLiveToken,
} from "./geminiLive";
import { GeminiFlashLiteSession } from "./geminiFlashLite";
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
  hideFab = false,
  subtitleTag = "Street AI",
  starterPrompts = null,
  onOpenChange,
  wakeEnabled = false,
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
  const [toolAnimState, setToolAnimState] = useState(null);
  const toolAnimTimerRef = useRef(null);

  useEffect(() => {
    const effective = toolAnimState || (state === "connecting" ? "searching" : state);
    emitWavyState(effective);
  }, [state, toolAnimState]);

  useEffect(() => () => {
    if (toolAnimTimerRef.current) clearTimeout(toolAnimTimerRef.current);
  }, []);
  const [error, setError] = useState("");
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

  useEffect(() => {
    void prefetchGeminiLiveToken();
    const localGeminiKey =
      (typeof __WAYORA_GEMINI_KEY__ !== "undefined" ? __WAYORA_GEMINI_KEY__ : "")
      || import.meta.env?.VITE_GEMINI_API_KEY
      || "";
    if (localGeminiKey && window.WayoraNative?.setWakeWordGeminiKey) {
      try {
        window.WayoraNative.setWakeWordGeminiKey(localGeminiKey);
        if (wakeEnabled && !window.WayoraNative?.isWakeWordRunning?.()) {
          const st = JSON.parse(window.WayoraNative?.getWakeWordStatus?.() || "{}");
          if (st?.permissionGranted) {
            window.WayoraNative?.startWakeWordService?.();
          }
        }
      } catch {
        /* ignore */
      }
    }
    return () => sessionRef.current?.stop();
  }, []);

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

  async function startLiveSession({ enableMic = true } = {}) {
    setError("");
    setOpen(true);
    setState("connecting");
    let micAllowed = enableMic;
    if (enableMic && window.WayoraNative?.requestMicrophonePermission) {
      micAllowed = await requestNativeMicrophonePermission();
      if (!micAllowed) {
        setError("Microphone access is off — you can still type any message below.");
      }
    }

    sessionRef.current?.stop();
    setMuted(!micAllowed);
    if (micAllowed) {
      window.WayoraNative?.prepareWebMediaCapture?.(true);
      window.WayoraNative?.pauseWakeWordService?.();
      await new Promise((r) => setTimeout(r, 80));
    }

    if (!gpsReady && onRequestGps) {
      Promise.resolve(onRequestGps()).catch(() => {});
    }

    const commonCallbacks = {
      getContext: () => latestRef.current.getContext?.(),
      onToolCall: (name, args) => {
        const inferred = inferWavyStateFromTool(name);
        setToolAnimState(inferred);
        if (toolAnimTimerRef.current) clearTimeout(toolAnimTimerRef.current);
        toolAnimTimerRef.current = setTimeout(() => {
          setToolAnimState(null);
          toolAnimTimerRef.current = null;
        }, 2800);
        return latestRef.current.onToolCall?.(name, args);
      },
      onState: (nextState) => setState(nextState),
      onTranscript: appendTranscript,
      onMicLevel: (lvl) => setMicLevel((prev) => prev * 0.45 + lvl * 0.55),
      onError: (msg) => {
        const text = String(msg || "");
        if (/permission|denied|not-allowed|microphone/i.test(text) && !micAllowed) {
          return;
        }
        if (/permission denied|not-allowed/i.test(text)) {
          setMuted(true);
          setError("Microphone access is off — you can still type any message below.");
          return;
        }
        setError(text);
      },
    };

    try {
      const envKey =
        (typeof __WAYORA_GEMINI_KEY__ !== "undefined" ? __WAYORA_GEMINI_KEY__ : "")
        || import.meta.env?.VITE_GEMINI_API_KEY
        || "";
      const token = await requestGeminiLiveToken();
      const credentials = [envKey, token].filter((v, idx, arr) => Boolean(v) && arr.indexOf(v) === idx);
      for (const cred of credentials) {
        const liveSess = new GeminiLiveSession({ apiKey: cred, ...commonCallbacks });
        sessionRef.current = liveSess;
        try {
          await liveSess.connect({ enableMic: micAllowed });
          return true;
        } catch {
          liveSess.stop();
        }
      }
      const fallbackSess = new GeminiFlashLiteSession(commonCallbacks);
      sessionRef.current = fallbackSess;
      await fallbackSess.connect({ enableMic: micAllowed });
      return true;
    } catch (err) {
      setError(err?.message || "Could not start Wavy right now.");
      setState("idle");
      if (micAllowed) {
        window.WayoraNative?.prepareWebMediaCapture?.(false);
        window.WayoraNative?.resumeWakeWordService?.();
      }
      return false;
    }
  }

  useEffect(() => {
    const openAssistant = (ev) => {
      const customPrompt = String(ev?.detail?.prompt || "").trim();
      const autoSend = Boolean(ev?.detail?.autoSend);
      setOpen(true);
      if (customPrompt && !autoSend) {
        setTextDraft(customPrompt);
      }
      if (state === "idle") {
        void startLiveSession().then((ok) => {
          if (ok && customPrompt && autoSend) {
            setTimeout(() => sessionRef.current?.sendText(customPrompt), 420);
          }
        });
      } else if (customPrompt && autoSend && sessionRef.current) {
        sessionRef.current.sendText(customPrompt);
      }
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
      const routeRequest = /\b(direction|directions|navigate|navigation|route|take me|go to|drive me|walk me|start guiding|show me the way)\b/i.test(command);
      const followUp = command
        ? routeRequest
          ? `The user said this after waking you from the phone home screen: "${command}". This is a live route request. Immediately use plan_route for the destination in that request, use the user's current GPS when no origin is stated, and set autoStartNav:true for a clear request to take/go/navigate/start guidance. Then use open_navigation_screen for /explore so the app shows the map and directions. Ask one short follow-up only if the destination cannot be identified. Reply in the same language the user spoke.`
          : command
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
            sessionRef.current?.sendText(followUp);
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
  }, [state]);

  // Passive in-map "Hey Wavy" / "Hey Wayora" listener when panel is idle (browser or when native wake isn't running)
  useEffect(() => {
    if (!wakeEnabled || state !== "idle") return undefined;
    if (window.WayoraNative?.startWakeWordService || window.WayoraNative?.isWakeWordRunning?.()) return undefined;
    const SR = typeof window !== "undefined" && (window.SpeechRecognition || window.webkitSpeechRecognition);
    if (!SR) return undefined;

    let cancelled = false;
    let rec = null;
    let restartId = null;

    const startWake = () => {
      if (cancelled) return;
      try {
        rec = new SR();
        rec.continuous = true;
        rec.interimResults = true;
        rec.lang = String(navigator?.language || "en-IN");
        rec.onresult = (ev) => {
          for (let i = ev.resultIndex; i < ev.results.length; i++) {
            const txt = String(ev.results[i]?.[0]?.transcript || "").trim();
            const m = txt.match(/\b(?:hey\s*)?(wavy+|wayora+|wavyora)\b([\s\S]*)/i);
            if (m) {
              cancelled = true;
              try { rec.abort(); } catch { /* ignore */ }
              const cmd = String(m[2] || "").replace(/^[,.\s]+/, "").trim();
              window.dispatchEvent(new CustomEvent("wayora:wake-word-triggered", { detail: { transcript: txt, command: cmd } }));
              return;
            }
          }
        };
        rec.onerror = (ev) => {
          if (ev?.error === "not-allowed" || ev?.error === "service-not-allowed") cancelled = true;
        };
        rec.onend = () => {
          rec = null;
          if (!cancelled) restartId = setTimeout(startWake, 1800);
        };
        rec.start();
      } catch {
        /* ignore if mic unavailable until user taps Wavy */
      }
    };
    const initTimer = setTimeout(startWake, 700);
    return () => {
      cancelled = true;
      clearTimeout(initTimer);
      clearTimeout(restartId);
      if (rec) {
        rec.onend = null;
        try { rec.abort(); } catch { /* ignore */ }
      }
    };
  }, [wakeEnabled, state]);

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

  function sendQuickPrompt(promptText) {
    const clean = String(promptText || "").trim();
    if (!clean) return;
    setError("");
    if (sessionRef.current?.sendText?.(clean)) {
      setState("thinking");
      return;
    }
    // Keep UI active in "thinking" so it never flips back to "Start Live Voice" while connecting
    setState("thinking");
    const flushWhenReady = (attemptsLeft = 30) => {
      if (sessionRef.current?.sendText?.(clean)) return;
      if (attemptsLeft <= 0) {
        setError("Wavy is taking longer to connect — please try sending again.");
        setState("idle");
        return;
      }
      window.setTimeout(() => flushWhenReady(attemptsLeft - 1), 220);
    };
    startLiveSession({ enableMic: false }).then((ok) => {
      if (ok) {
        flushWhenReady();
      } else {
        setState("idle");
      }
    });
  }

  function sendPrompt(e) {
    e.preventDefault();
    const txt = textDraft.trim();
    if (!txt) return;
    sendQuickPrompt(txt);
    setTextDraft("");
  }

  const isLive = state !== "idle";
  const mascotState = toolAnimState || (state === "connecting" ? "searching" : state === "ready" ? "safe" : state);
  const statusLabel =
    toolAnimState === "routing"
      ? "Mapping route…"
      : toolAnimState === "analyzing"
        ? "Scanning safety…"
        : toolAnimState === "comparing"
          ? "Comparing A / B…"
          : toolAnimState === "weather"
            ? "Checking weather…"
            : toolAnimState === "transit"
              ? "Checking transit…"
              : toolAnimState === "community"
                ? "Checking reports…"
                : toolAnimState === "hazard"
                  ? "Checking alerts…"
                  : state === "connecting"
                    ? "Waking Wavy…"
                    : state === "hearing"
                      ? "Hearing you…"
                      : state === "listening"
                        ? "Listening"
                        : state === "speaking"
                          ? "Speaking"
                          : state === "thinking"
                            ? "Thinking…"
                            : state === "muted"
                              ? "Mic muted"
                              : state === "ready"
                                ? "Wavy ready"
                                : "Ask Wavy";

  const stageCaption =
    toolAnimState === "routing"
      ? "Tracing safest paths and comparing street corridors…"
      : toolAnimState === "analyzing"
        ? "Reviewing CCTV, lighting & open shops along your route…"
        : toolAnimState === "comparing"
          ? "Weighing travel time, crowd density & route safety…"
          : toolAnimState === "weather"
            ? "Checking rain, temperature & low-lying waterlogging…"
            : toolAnimState === "transit"
              ? "Looking up live Namma Metro & BMTC connections…"
              : toolAnimState === "community"
                ? "Scanning recent local street & safety reports…"
                : toolAnimState === "hazard"
                  ? "Checking active roadblocks & hazard warnings…"
                  : state === "connecting"
                    ? "Scanning nearby streets & activating live voice…"
                    : state === "listening" || state === "hearing"
                      ? "Speak naturally in English, Hindi, or any language"
                      : state === "thinking"
                        ? "Checking live crowd pulses, lighting & corridors…"
                        : state === "speaking"
                          ? "Answering live — tap Interrupt anytime"
                          : state === "ready"
                            ? "Connected! Ask about routes, shops, or safety"
                            : "Tap below or say anything about streets, shops & safety";

  if (!open && hideFab) return null;

  return (
    <div
      className={`gva-root state-${mascotState} ${navActive ? "in-nav" : ""} ${isMobile ? "is-mobile" : ""} ${open ? "is-open" : ""} ${expanded ? "is-expanded" : ""} ${kbOpen ? "is-kb-open" : ""} ${obscured && !open ? "is-obscured" : ""}`}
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
            if (!isLive) startLiveSession();
          }}
          title="Talk to Wavy — WAYORA's hands-free street companion"
        >
          <span className="gva-fab-mascot" aria-hidden="true">
            <WavyDropMascot size={24} state={mascotState} withHalo />
          </span>
          <span>{isLive ? statusLabel : "Ask Wavy"}</span>
        </button>
      ) : (
        <section className={`gva-panel state-${mascotState}`} aria-label="Wavy Voice Assistant">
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
              <div className="gva-head-mascot" aria-hidden="true">
                <WavyDropMascot size={28} state={mascotState} withHalo />
              </div>
              <div>
                <strong>Wavy · {subtitleTag}</strong>
                <small>
                  <span className={`gva-dot ${state}`} /> {statusLabel} · {gpsReady ? "GPS active" : "GPS standby"}
                </small>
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
                  className={gpsReady ? "is-gps-ok" : ""}
                  title={gpsReady ? "Refresh live GPS" : "Grant / lock live GPS"}
                  onClick={() => Promise.resolve(onRequestGps({ forceRefresh: true })).catch(() => {})}
                  aria-label="Lock live GPS"
                >
                  <LocateFixed size={14} />
                </button>
              )}
              <button type="button" onClick={() => setOpen(false)} aria-label="Minimize voice drawer">
                <X size={15} />
              </button>
            </div>
          </div>

          <div className="gva-feed">
            {messages.length === 0 ? (
              <div className="gva-empty-wrap">
                <div className={`gva-hero-stage is-${mascotState}`}>
                  <div className="gva-stage-orbit" aria-hidden="true" />
                  <div className="gva-stage-floor" aria-hidden="true" />
                  <div className="gva-hero-mascot" aria-hidden="true">
                    <WavyDropMascot
                      size={136}
                      state={mascotState}
                      fullBody
                      withHalo
                    />
                  </div>
                  <div className="gva-stage-meta">
                    <span className={`gva-stage-pill is-${mascotState}`}>
                      <i /> {statusLabel}
                    </span>
                    <p>{stageCaption}</p>
                  </div>
                  {(isLive && !muted) && (
                    <div className="gva-stage-bars" aria-hidden="true">
                      {[0.25, 0.55, 0.85, 1, 0.72, 0.95, 0.6, 0.35].map((scale, i) => {
                        const lvl = state === "speaking" ? 0.65 : Math.max(0.22, micLevel);
                        return (
                          <span
                            key={i}
                            className="gva-stage-bar"
                            style={{
                              height: `${Math.round(8 + scale * lvl * 22)}px`,
                              animationDelay: `${i * 0.08}s`,
                            }}
                          />
                        );
                      })}
                    </div>
                  )}
                </div>

                {Array.isArray(starterPrompts) && starterPrompts.length > 0 && (
                  <div className="gva-starter-chips">
                    {starterPrompts.map((chip) => (
                      <button
                        key={chip.label}
                        type="button"
                        className="gva-starter-chip"
                        onClick={() => sendQuickPrompt(chip.prompt)}
                      >
                        {chip.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <>
                <div className={`gva-mini-stage is-${mascotState}`}>
                  <WavyDropMascot size={64} state={mascotState} fullBody withHalo />
                  <div className="gva-mini-stage-copy">
                    <strong>{statusLabel}</strong>
                    <span>{stageCaption}</span>
                  </div>
                </div>
                {messages.map((m) => (
                  <div key={m.id} className={`gva-msg gva-msg-${m.role}`}>
                    {m.role !== "tool" && (
                      <small>{m.role === "user" ? "You" : "Wavy"}</small>
                    )}
                    <span>{m.text}</span>
                  </div>
                ))}
              </>
            )}
            <div ref={feedEndRef} />
          </div>

          {error && <div className="gva-err">{error}</div>}

          <div className="gva-controls">
            {!isLive ? (
              <button
                type="button"
                className="gva-start-btn"
                onClick={() => startLiveSession()}
              >
                <Mic size={15} /> Start Live Voice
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
                    {muted ? "Unmute" : state === "speaking" ? "Paused" : "Mic on"}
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
              placeholder="Ask Wavy anything…"
            />
            <button type="submit" disabled={!textDraft.trim()} aria-label="Send message">
              <Send size={14} />
            </button>
          </form>
        </section>
      )}
    </div>
  );
}
