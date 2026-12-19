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
  onOpenChange,
  wakeEnabled = true,
}) {
  const [open, setOpen] = useState(() => {
    if (typeof sessionStorage === "undefined") return false;
    try {
      return sessionStorage.getItem("wayora_wavy_open") === "1";
    } catch {
      return false;
    }
  });
  const [expanded, setExpanded] = useState(false);
  const [kbOpen, setKbOpen] = useState(false);

  useEffect(() => {
    try {
      if (open) sessionStorage.setItem("wayora_wavy_open", "1");
      else sessionStorage.removeItem("wayora_wavy_open");
    } catch {
      /* ignore */
    }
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
  const [muted, setMuted] = useState(false);
  const [micLevel, setMicLevel] = useState(0);
  const [textDraft, setTextDraft] = useState("");
  const [messages, setMessages] = useState([]);

  const sessionRef = useRef(null);
  const latestRef = useRef({ getContext, onToolCall });
  const feedEndRef = useRef(null);
  const fallbackInFlightRef = useRef(false);
  const lastUserPromptRef = useRef("");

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
        if (wakeEnabled && !window.WayoraNative?.isWakeWordServiceRunning?.()) {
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

  async function startLiveSession() {
    setError("");
    setOpen(true);
    setState("connecting");
    const permissionPromise = window.WayoraNative?.requestMicrophonePermission
      ? requestNativeMicrophonePermission()
      : Promise.resolve(true);
    const microphoneGranted = await permissionPromise;

    if (!microphoneGranted) {
      setError("Microphone access is off. Allow it in Android app permissions, then try again.");
      setState("idle");
      return false;
    }

    sessionRef.current?.stop();
    setMuted(false);
    window.WayoraNative?.prepareWebMediaCapture?.(true);
    window.WayoraNative?.pauseWakeWordService?.();
    await new Promise((r) => setTimeout(r, 240));

    if (!gpsReady && onRequestGps) {
      Promise.resolve(onRequestGps()).catch(() => {});
    }

    const commonCallbacks = {
      getContext: () => latestRef.current.getContext?.(),
      onToolCall: (name, args) => latestRef.current.onToolCall?.(name, args),
      onState: (nextState) => {
        if (nextState === "idle" && !fallbackInFlightRef.current) {
          sessionRef.current = null;
        }
        setState(nextState);
      },
      onTranscript: appendTranscript,
      onMicLevel: (lvl) => setMicLevel((prev) => prev * 0.45 + lvl * 0.55),
      onError: (msg) => setError(msg),
    };

    const switchToFallbackSession = async (pendingText = "") => {
      if (fallbackInFlightRef.current) return false;
      fallbackInFlightRef.current = true;
      try {
        sessionRef.current?.stop();
        const fallbackSess = new GeminiFlashLiteSession(commonCallbacks);
        sessionRef.current = fallbackSess;
        setError("");
        await fallbackSess.connect({ enableMic: true });
        if (pendingText) {
          await fallbackSess.sendText(pendingText);
        }
        return true;
      } catch (err) {
        setError(err?.message || "Could not start Wavy voice recognition.");
        setState("idle");
        return false;
      } finally {
        fallbackInFlightRef.current = false;
      }
    };

    try {
      const envKey =
        (typeof __WAYORA_GEMINI_KEY__ !== "undefined" ? __WAYORA_GEMINI_KEY__ : "")
        || import.meta.env?.VITE_GEMINI_API_KEY
        || "";
      const token = await requestGeminiLiveToken();
      const credentials = [envKey, token].filter((v, idx, arr) => Boolean(v) && arr.indexOf(v) === idx);
      for (const cred of credentials) {
        const liveSess = new GeminiLiveSession({
          apiKey: cred,
          ...commonCallbacks,
          onUnexpectedClose: () => {
            // Seamlessly fall back to Flash Lite turn session on Live WebSocket internal/1011 drops
            const retryText =
              state === "thinking" && lastUserPromptRef.current ? lastUserPromptRef.current : "";
            lastUserPromptRef.current = "";
            void switchToFallbackSession(retryText);
          },
        });
        sessionRef.current = liveSess;
        try {
          await liveSess.connect({ enableMic: true });
          return true;
        } catch {
          liveSess.stop();
          sessionRef.current = null;
        }
      }
      return await switchToFallbackSession();
    } catch (err) {
      setError(err?.message || "Could not start Wavy voice recognition.");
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
  }, [state]);

  // Passive in-map "Hey Wavy" / "Hey Wayora" listener when panel is idle (browser or when native wake isn't running)
  useEffect(() => {
    if (!wakeEnabled || state !== "idle") return undefined;
    if (window.WayoraNative?.isWakeWordServiceRunning?.()) return undefined;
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
          if (!cancelled) restartId = setTimeout(startWake, 450);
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

  function isSessionAlive(sess) {
    if (!sess || sess.closed) return false;
    if (typeof WebSocket !== "undefined" && "ws" in sess) {
      return Boolean(sess.ws && sess.ws.readyState === WebSocket.OPEN && sess.setupDone);
    }
    return Boolean(sess.active);
  }

  async function sendQuickPrompt(txt) {
    if (!txt) return;
    lastUserPromptRef.current = txt;
    setError("");
    const current = sessionRef.current;
    if (!isSessionAlive(current)) {
      const ok = await startLiveSession();
      if (ok && sessionRef.current) {
        const sent = await sessionRef.current.sendText(txt);
        if (sent === false) {
          sessionRef.current?.stop();
          sessionRef.current = null;
        }
      }
      return;
    }
    const sent = await current.sendText(txt);
    if (sent === false) {
      const ok = await startLiveSession();
      if (ok && sessionRef.current) {
        await sessionRef.current.sendText(txt);
      }
    }
  }

  function sendPrompt(e) {
    e.preventDefault();
    const txt = textDraft.trim();
    if (!txt) return;
    sendQuickPrompt(txt);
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
            if (!isLive) startLiveSession();
          }}
          title="Talk to Wavy — WAYORA's hands-free street companion"
        >
          <span className="gva-fab-mascot" aria-hidden="true">
            <WavyDropMascot size={24} state={state} withHalo />
          </span>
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
              <div className="gva-head-mascot" aria-hidden="true">
                <WavyDropMascot size={30} state={state} withHalo />
              </div>
              <div>
                <strong>Wavy · Street AI</strong>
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
              <button type="button" onClick={() => setOpen(false)} aria-label="Minimize voice drawer">
                <X size={15} />
              </button>
            </div>
          </div>

          <>
              <div className="gva-feed">
                {messages.length === 0 ? (
                  <div className="gva-empty-wrap">
                    <div className="gva-empty">
                      <div className="gva-empty-mascot">
                        <WavyDropMascot
                          size={58}
                          state={state}
                          fullBody
                          withHalo
                          interactive
                          onTap={() => {
                            if (!isLive) startLiveSession();
                          }}
                        />
                      </div>
                      <div>
                        <strong>Hi, I&apos;m Wavy!</strong>
                        <p>
                          Tap me or ask in English, Hindi, or any language — safe corridors, open shops,
                          hazards ahead, Guardian SOS, or live traffic.
                        </p>
                      </div>
                    </div>
                    <div className="gva-quick-chips" aria-label="Quick Wavy prompts">
                      {[
                        ["Safest lit route", "Which route ahead has the best lighting and open shops right now?"],
                        ["Open medical", "Take me to the nearest open medical store or clinic."],
                        ["Hazards ahead", "Are there any waterlogging, potholes, or road hazards along my route?"],
                        ["Guardian SOS", "Start Guardian SOS live check and alert status."],
                      ].map(([label, promptText]) => (
                        <button
                          key={label}
                          type="button"
                          className="gva-quick-chip"
                          onClick={() => sendQuickPrompt(promptText)}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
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
        </section>
      )}
    </div>
  );
}
