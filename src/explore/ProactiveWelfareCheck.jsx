import React, { useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  Copy,
  Mic,
  Radio,
  Share2,
  ShieldAlert,
  Square,
  Trash2,
  Volume2,
  X,
} from "lucide-react";
import { buildLiveTrackUrl, startDistressWebRtcHost } from "./liveTracking";
import { createSmartCameraMonitor } from "./smartCameraSwitch";
import { speakNativeText } from "./nativeTts";
import {
  SosDriveRecorder,
  getCachedGoogleProviderToken,
  isGoogleDriveMarkedGranted,
  requestGoogleDrivePermission,
} from "./googleDriveSos";
import { supabase } from "../supabase";

function pcmBytesChunksToWavDataUrl(base64Chunks, sampleRate = 16000) {
  let totalLen = 0;
  const byteArrays = base64Chunks.map((b64) => {
    const bin = atob(b64);
    const arr = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
    totalLen += arr.length;
    return arr;
  });
  const wav = new Uint8Array(44 + totalLen);
  const dv = new DataView(wav.buffer);
  const writeStr = (off, s) => {
    for (let i = 0; i < s.length; i++) wav[off + i] = s.charCodeAt(i);
  };
  writeStr(0, "RIFF");
  dv.setUint32(4, 36 + totalLen, true);
  writeStr(8, "WAVE");
  writeStr(12, "fmt ");
  dv.setUint32(16, 16, true);
  dv.setUint16(20, 1, true);
  dv.setUint16(22, 1, true);
  dv.setUint32(24, sampleRate, true);
  dv.setUint32(28, sampleRate * 2, true);
  dv.setUint16(32, 2, true);
  dv.setUint16(34, 16, true);
  writeStr(36, "data");
  dv.setUint32(40, totalLen, true);
  let offset = 44;
  for (const arr of byteArrays) {
    wav.set(arr, offset);
    offset += arr.length;
  }
  let binStr = "";
  const chunk = 8192;
  for (let i = 0; i < wav.length; i += chunk) {
    binStr += String.fromCharCode(...wav.subarray(i, Math.min(wav.length, i + chunk)));
  }
  return `data:audio/wav;base64,${btoa(binStr)}`;
}

const COUNTDOWN_SECONDS = 25;

export function speakSafetyCheckPrompt(message) {
  if (typeof window === "undefined") return;
  const speakInBrowser = () => {
    try {
      if (!window.speechSynthesis || typeof SpeechSynthesisUtterance === "undefined") return;
      window.speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(message);
      u.rate = 0.98;
      u.pitch = 1.0;
      u.lang = "en-IN";
      window.speechSynthesis.speak(u);
    } catch { /* speech synthesis unavailable */ }
  };
  void speakNativeText(message, "en-IN", (event) => {
    if (event === "error") speakInBrowser();
  }).then((id) => {
    if (!id) speakInBrowser();
  });
}

export function ProactiveWelfareCheck({
  sessionId = "",
  welfareAlert, // null | { id, reason, detail, offRouteMetres, darkStretch, autoCaptureOnTimeout }
  onConfirmSafe,
  onEscalateNow,
  captureOpen,
  onCloseCapture,
  onSavedCaptureMeta,
  sosEmailStatus = null, // { state: 'sending'|'sent'|'error'|'missing_email', to, detail }
  onSendSosEmailNow,
  streamPrefs = {
    guardianShareGps: true,
    guardianShareCamera: true,
    guardianShareMic: true,
    sosVideoQuality: "battery",
  },
  onChangeStreamPrefs,
}) {
  const [secondsLeft, setSecondsLeft] = useState(COUNTDOWN_SECONDS);
  const escalatedRef = useRef(false);

  // Countdown + spoken check-in + optional SpeechRecognition reply
  useEffect(() => {
    if (!welfareAlert) return undefined;
    escalatedRef.current = false;
    setSecondsLeft(COUNTDOWN_SECONDS);

    const spokenLine =
      welfareAlert.spokenPrompt ||
      `Wayora safety check. ${welfareAlert.reason}. Tap or say I am okay within ${COUNTDOWN_SECONDS} seconds, or I will notify your SafeTrack Guardian.`;
    speakSafetyCheckPrompt(spokenLine);

    window.dispatchEvent(
      new CustomEvent("wayora:gemini-warning-prompt", {
        detail: {
          autoConnect: false,
          prompt: `[SYSTEM SAFETY EVENT] ${welfareAlert.reason}. ${welfareAlert.detail || ""} Ask the user in 1-2 short calm spoken sentences if everything is fine and tell them to reply "I am okay" or "send help". Wait for their answer and call respond_to_safety_warning.`,
        },
      }),
    );

    const timer = setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          clearInterval(timer);
          if (!escalatedRef.current) {
            escalatedRef.current = true;
            onEscalateNow?.(welfareAlert, true);
          }
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    // Optional hands-free spoken confirmation if SpeechRecognition exists
    let rec = null;
    try {
      const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
      if (SR && !window.WayoraNative) {
        rec = new SR();
        rec.continuous = true;
        rec.interimResults = true;
        rec.lang = "en-IN";
        rec.onresult = (ev) => {
          const transcript = Array.from(ev.results || [])
            .map((r) => r[0]?.transcript || "")
            .join(" ")
            .toLowerCase();
          if (/\b(i am okay|i'm okay|im okay|all good|i am fine|i'm fine|safe)\b/.test(transcript)) {
            escalatedRef.current = true;
            onConfirmSafe?.("voice_reply");
          } else if (/\b(help|emergency|danger|sos|unsafe)\b/.test(transcript)) {
            escalatedRef.current = true;
            onEscalateNow?.(welfareAlert, false);
          }
        };
        rec.start();
      }
    } catch {
      rec = null;
    }

    return () => {
      clearInterval(timer);
      if (rec) {
        try {
          rec.stop();
        } catch {
          /* ignore */
        }
      }
    };
  }, [welfareAlert?.id]);

  // Visible (non-covert) SOS Camera + Audio Emergency Recorder
  const videoRef = useRef(null);
  const recorderRef = useRef(null);
  const streamRef = useRef(null);
  const stopWebRtcRef = useRef(null);
  const nativeMicStreamIdRef = useRef(null);
  const smartCamFacingRef = useRef("environment");
  const smartCamMonitorRef = useRef(null);
  const chunksRef = useRef([]);
  const [recordingSec, setRecordingSec] = useState(0);
  const [captureError, setCaptureError] = useState("");
  const [captureNotice, setCaptureNotice] = useState("");
  const driveRecorderRef = useRef(null);
  const [driveRecording, setDriveRecording] = useState(false);
  const [driveBusy, setDriveBusy] = useState(false);
  const [driveResult, setDriveResult] = useState(null);
  const [driveError, setDriveError] = useState("");

  async function toggleUserDriveRecording() {
    setDriveError("");
    if (driveRecording && driveRecorderRef.current) {
      setDriveBusy(true);
      try {
        const token = getCachedGoogleProviderToken();
        const res = await driveRecorderRef.current.stopAndUpload({
          accessToken: token,
          sessionId: sessionId || "sos",
          role: "traveler",
        });
        setDriveRecording(false);
        if (res?.ok) {
          setDriveResult(res);
        } else if (res?.needsAuth) {
          setDriveError("Google Drive session expired. Reconnect Drive to upload.");
        }
      } catch (err) {
        setDriveRecording(false);
        setDriveError(err?.message || "Google Drive upload failed.");
      } finally {
        setDriveBusy(false);
      }
      return;
    }

    if (!isGoogleDriveMarkedGranted()) {
      onChangeStreamPrefs?.({ ...streamPrefs, enableGoogleDriveSosRecording: true });
      try {
        await requestGoogleDrivePermission(
          supabase,
          `${window.location.pathname}${window.location.search}`,
        );
      } catch (err) {
        setDriveError(err?.message || "Could not start Google Drive authorization.");
      }
      return;
    }

    try {
      const rec = new SosDriveRecorder();
      rec.start({
        getVideoElement: () => videoRef.current,
        getRelayFrameUrl: () => null,
        getMediaStream: () => streamRef.current,
        getLocationSnapshot: () => {
          try {
            const raw = localStorage.getItem("wayora_last_live_coords_v1");
            return raw ? JSON.parse(raw) : null;
          } catch {
            return null;
          }
        },
        sessionId: sessionId || "sos",
        role: "traveler",
      });
      driveRecorderRef.current = rec;
      setDriveResult(null);
      setDriveRecording(true);
    } catch (err) {
      setDriveError(err?.message || "Could not start Google Drive SOS recording.");
    }
  }
  const [captureRetrySeq, setCaptureRetrySeq] = useState(0);
  const [copiedGuardianUrl, setCopiedGuardianUrl] = useState(false);
  const [captureStatus, setCaptureStatus] = useState("idle"); // idle | recording | saved
  const [guardianViewers, setGuardianViewers] = useState(0);
  const [transportMode, setTransportMode] = useState("standby");

  const [nativeBgStreaming, setNativeBgStreaming] = useState(() =>
    Boolean(typeof window !== "undefined" && window.WayoraNative?.isNativeDistressStreamActive?.()),
  );

  useEffect(() => {
    if (!captureOpen) return undefined;
    let active = true;
    let secTimer = null;
    setCaptureError("");
    setCaptureNotice("");
    setRecordingSec(0);
    setCaptureStatus("recording");
    setTransportMode("standby");
    chunksRef.current = [];

    const sbUrl = import.meta.env?.VITE_SUPABASE_URL || "";
    const sbKey = import.meta.env?.VITE_SUPABASE_PUBLISHABLE_KEY || "";
    const shareCam = streamPrefs?.guardianShareCamera !== false;
    const shareMic = streamPrefs?.guardianShareMic !== false;
    const shareGps = streamPrefs?.guardianShareGps !== false;
    const quality = streamPrefs?.sosVideoQuality === "hd_video" ? "hd_video" : "battery";

    if (window.WayoraNative?.startNativeDistressStream && sessionId && sbUrl && sbKey) {
      try {
        window.WayoraNative.startNativeDistressStream(
          sessionId,
          sbUrl,
          sbKey,
          shareCam,
          shareMic,
          shareGps,
          quality,
        );
        setNativeBgStreaming(true);
        setTransportMode("relay");
        setCaptureNotice(
          `Background Guardian Stream (${quality === "hd_video" ? "HD Smooth Video" : "Battery Saver"}) — works minimized or screen off.`,
        );
        secTimer = setInterval(() => {
          setRecordingSec((s) => s + 1);
        }, 1000);
        return () => {
          active = false;
          if (secTimer) clearInterval(secTimer);
        };
      } catch {
        /* fall through to WebView getUserMedia if native call throws */
      }
    }

    (async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setCaptureError("Camera/microphone capture is unavailable in this webview.");
        setCaptureStatus("idle");
        return;
      }
      // Suspend Gemini mic & pause native background listeners so Android AudioRecord is free
      window.dispatchEvent(new CustomEvent("wayora:pause-gemini-mic", { detail: { paused: true } }));
      window.WayoraNative?.prepareWebMediaCapture?.(true);
      await new Promise((resolve) => setTimeout(resolve, 380));
      if (!active) {
        window.WayoraNative?.prepareWebMediaCapture?.(false);
        return;
      }

      const rawAudio = { echoCancellation: false, noiseSuppression: false, autoGainControl: false };
      const videoConstraint =
        quality === "hd_video"
          ? { facingMode: "environment", width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 24 } }
          : { facingMode: "environment", width: { ideal: 320 }, height: { ideal: 240 } };
      const candidates = [
        ...(shareCam && shareMic
          ? [
              { constraints: { video: videoConstraint, audio: true }, mode: "av" },
              { constraints: { video: videoConstraint, audio: rawAudio }, mode: "av" },
              { constraints: { video: true, audio: true }, mode: "av" },
            ]
          : []),
        ...(shareCam
          ? [
              { constraints: { video: videoConstraint, audio: false }, mode: "video_only" },
              { constraints: { video: true, audio: false }, mode: "video_only" },
            ]
          : []),
        ...(shareMic
          ? [
              { constraints: { audio: true }, mode: "audio_only" },
              { constraints: { audio: rawAudio }, mode: "audio_only" },
            ]
          : []),
      ];
      let stream = null;
      let acquiredMode = "";
      let lastErr = null;
      for (const item of candidates) {
        if (!active) break;
        try {
          stream = await navigator.mediaDevices.getUserMedia(item.constraints);
          acquiredMode = item.mode;
          break;
        } catch (err) {
          lastErr = err;
        }
      }
      if (!stream) {
        window.WayoraNative?.prepareWebMediaCapture?.(false);
        window.dispatchEvent(new CustomEvent("wayora:pause-gemini-mic", { detail: { paused: false } }));
        if (active) {
          setCaptureError(lastErr?.message || "Camera/Mic permission required in Settings -> Permissions.");
          setCaptureStatus("idle");
        }
        return;
      }
      if (!active) {
        stream.getTracks().forEach((t) => t.stop());
        window.WayoraNative?.prepareWebMediaCapture?.(false);
        return;
      }
      streamRef.current = stream;
      window.WayoraNative?.setDistressForegroundMode?.(true);
      if (sessionId) {
        stopWebRtcRef.current = startDistressWebRtcHost(
          sessionId,
          stream,
          setGuardianViewers,
          setTransportMode,
        );
      }

      if (acquiredMode === "video_only" && window.WayoraNative?.startMicrophone) {
        // Fallback: WebView blocked audio HAL, so capture audio cleanly via native Android AudioRecord!
        const micId = Math.floor(Math.random() * 0x7fffffff) + 1;
        nativeMicStreamIdRef.current = micId;
        const pcmBucket = [];
        window.WAYORA_NATIVE_AUDIO_FRAME = (id, b64Data) => {
          if (id !== nativeMicStreamIdRef.current || !active) return;
          pcmBucket.push(b64Data);
          if (pcmBucket.length >= 26) {
            const batch = pcmBucket.splice(0, pcmBucket.length);
            try {
              const wavUrl = pcmBytesChunksToWavDataUrl(batch, 16000);
              stopWebRtcRef.current?.sendAudio?.(wavUrl);
            } catch {
              /* ignore transient encoding failure */
            }
          }
        };
        window.WAYORA_NATIVE_AUDIO_ERROR = () => {
          if (active) setCaptureNotice("Live video active · device audio busy.");
        };
        try {
          window.WayoraNative.startMicrophone(micId);
          setCaptureNotice("Live Camera + Native Android Mic active.");
        } catch {
          setCaptureNotice("Live camera video streaming cleanly (device mic unavailable).");
        }
      } else if (acquiredMode === "video_only") {
        setCaptureNotice("Audio source busy on this device — streaming live camera video cleanly.");
      } else if (acquiredMode === "audio_only") {
        setCaptureNotice("Camera unavailable — streaming live audio cleanly.");
      }
      if (videoRef.current && stream.getVideoTracks().length > 0) {
        videoRef.current.srcObject = stream;
        videoRef.current.play().catch(() => {});
        smartCamMonitorRef.current?.stop();
        smartCamMonitorRef.current = createSmartCameraMonitor({
          getVideoEl: () => videoRef.current,
          getCurrentFacing: () => smartCamFacingRef.current,
          getVideoQuality: () => videoQuality,
          onSwitchStream: (nextFacing, newVideoStream, info) => {
            if (!active) {
              newVideoStream.getTracks().forEach((t) => t.stop());
              return;
            }
            const newTrack = newVideoStream.getVideoTracks()[0];
            const oldStream = streamRef.current;
            if (!newTrack || !oldStream) {
              newVideoStream.getTracks().forEach((t) => t.stop());
              return;
            }
            const oldVideoTracks = oldStream.getVideoTracks();
            oldStream.addTrack(newTrack);
            oldVideoTracks.forEach((t) => {
              try {
                oldStream.removeTrack(t);
                t.stop();
              } catch {
                /* ignore */
              }
            });
            smartCamFacingRef.current = nextFacing;
            if (videoRef.current) {
              videoRef.current.srcObject = oldStream;
              videoRef.current.play().catch(() => {});
            }
            setCaptureNotice(
              `Auto-switched to clearer ${nextFacing === "user" ? "front" : "rear"} camera (clarity ${info.fromScore} → ${info.toScore}).`,
            );
          },
        });
        smartCamMonitorRef.current.start();
      }
      if (typeof MediaRecorder !== "undefined") {
        try {
          const mr = new MediaRecorder(stream);
          recorderRef.current = mr;
          mr.ondataavailable = (e) => {
            if (e.data?.size) chunksRef.current.push(e.data);
          };
          mr.start(1000);
        } catch {
          /* preview + indicator still visible even if MediaRecorder codec unsupported */
        }
      }
      secTimer = setInterval(() => {
        setRecordingSec((s) => s + 1);
      }, 1000);
    })();

    return () => {
      active = false;
      if (secTimer) clearInterval(secTimer);
      stopMediaTracks();
    };
  }, [captureOpen, sessionId, captureRetrySeq]);

  function stopMediaTracks() {
    smartCamMonitorRef.current?.stop();
    smartCamMonitorRef.current = null;
    if (nativeMicStreamIdRef.current !== null) {
      const mid = nativeMicStreamIdRef.current;
      nativeMicStreamIdRef.current = null;
      if (window.WAYORA_NATIVE_AUDIO_FRAME) window.WAYORA_NATIVE_AUDIO_FRAME = null;
      if (window.WAYORA_NATIVE_AUDIO_ERROR) window.WAYORA_NATIVE_AUDIO_ERROR = null;
      try {
        window.WayoraNative?.stopMicrophone?.(mid);
      } catch {
        /* ignore */
      }
    }
    window.WayoraNative?.setDistressForegroundMode?.(false);
    window.WayoraNative?.prepareWebMediaCapture?.(false);
    window.dispatchEvent(new CustomEvent("wayora:pause-gemini-mic", { detail: { paused: false } }));
    try {
      stopWebRtcRef.current?.();
    } catch {
      /* ignore */
    }
    stopWebRtcRef.current = null;
    setGuardianViewers(0);
    try {
      if (recorderRef.current && recorderRef.current.state !== "inactive") {
        recorderRef.current.stop();
      }
    } catch {
      /* ignore */
    }
    recorderRef.current = null;
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
  }

  function stopAndSaveCapture() {
    const bytes = chunksRef.current.reduce((sum, c) => sum + (c.size || 0), 0);
    stopMediaTracks();
    setCaptureStatus("saved");
    onSavedCaptureMeta?.({
      durationSec: recordingSec,
      sizeBytes: bytes,
      hasVideo: Boolean(videoRef.current?.srcObject),
    });
  }

  function minimizeCaptureModal() {
    onCloseCapture?.();
  }

  function discardCapture() {
    chunksRef.current = [];
    if (window.WayoraNative?.stopNativeDistressStream) {
      try {
        window.WayoraNative.stopNativeDistressStream();
      } catch {
        /* ignore */
      }
    }
    setNativeBgStreaming(false);
    stopMediaTracks();
    onCloseCapture?.();
  }

  if (!welfareAlert && !captureOpen && !nativeBgStreaming) return null;

  return (
    <>
      {welfareAlert && (
        <div style={bannerStyles.wrap} role="alertdialog" aria-live="assertive" aria-label="Wayora safety check">
          <div style={bannerStyles.head}>
            <div style={bannerStyles.titleRow}>
              <ShieldAlert size={18} color="#fbbf24" />
              <div>
                <strong style={{ fontSize: 13.5, display: "block" }}>WAYORA Safety Check · Are you okay?</strong>
                <small style={{ fontSize: 11.5, color: "#fde68a" }}>{welfareAlert.reason}</small>
              </div>
            </div>
            <span style={bannerStyles.timerPill}>{secondsLeft}s</span>
          </div>
          {welfareAlert.detail && (
            <p style={{ margin: 0, fontSize: 12, color: "#dbe7e1", lineHeight: 1.4 }}>
              {welfareAlert.detail}
            </p>
          )}
          <div style={bannerStyles.barTrack}>
            <div
              style={{
                ...bannerStyles.barFill,
                width: `${Math.max(0, Math.min(100, (secondsLeft / COUNTDOWN_SECONDS) * 100))}%`,
              }}
            />
          </div>
          <div style={bannerStyles.actions}>
            <button
              type="button"
              style={bannerStyles.safeBtn}
              onClick={() => {
                escalatedRef.current = true;
                onConfirmSafe?.("tap");
              }}
            >
              <CheckCircle2 size={14} /> I'm okay
            </button>
            <button
              type="button"
              style={bannerStyles.helpBtn}
              onClick={() => {
                escalatedRef.current = true;
                onEscalateNow?.(welfareAlert, false);
              }}
            >
              <AlertTriangle size={14} /> Alert Guardian Now
            </button>
            <button
              type="button"
              style={bannerStyles.speakBtn}
              aria-label="Replay spoken prompt"
              onClick={() =>
                speakSafetyCheckPrompt(
                  `Wayora safety check. ${welfareAlert.reason}. Tap I am okay or request Guardian alert.`,
                )
              }
            >
              <Volume2 size={14} />
            </button>
          </div>
        </div>
      )}

      {captureOpen && (
        <div style={bannerStyles.captureOverlay} role="dialog" aria-label="Visible SOS Emergency Capture">
          <div style={bannerStyles.captureCard}>
            <div style={bannerStyles.head}>
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <span style={bannerStyles.liveDot} />
                <strong style={{ fontSize: 13.5 }}>
                  VISIBLE SOS CHECK-IN &amp; LIVE GUARDIAN STREAM ({recordingSec}s)
                </strong>
              </div>
              <button
                type="button"
                onClick={nativeBgStreaming ? minimizeCaptureModal : discardCapture}
                style={bannerStyles.closeIcon}
                aria-label={nativeBgStreaming ? "Minimize (keep streaming)" : "Close capture"}
              >
                <X size={15} />
              </button>
            </div>
            <p style={{ margin: 0, fontSize: 11.5, color: "#cbd5e1" }}>
              Streams live camera &amp; mic directly to your Guardian link (with private AES-encrypted backup on this phone).{" "}
              <strong style={{ color: guardianViewers > 0 ? "#c5f36a" : "#94a3b8" }}>
                <Radio size={11} style={{ verticalAlign: "middle", marginRight: 3 }} />
                {guardianViewers > 0
                  ? `${guardianViewers} Guardian viewer(s) · ${transportMode === "webrtc" ? "HD WebRTC P2P" : "Cellular Live Relay"}`
                  : "Ready — share your Guardian link below to watch live"}
              </strong>
            </p>
            {sessionId && (
              <div style={{ display: "flex", gap: 5, flexWrap: "wrap" }}>
                {[
                  ["guardianShareGps", "GPS"],
                  ["guardianShareCamera", "Camera"],
                  ["guardianShareMic", "Mic"],
                ].map(([k, lbl]) => {
                  const on = streamPrefs?.[k] !== false;
                  return (
                    <button
                      key={k}
                      type="button"
                      role="switch"
                      className={`journey-chip-btn sos-channel-toggle ${on ? "is-on" : "is-off"}`}
                      aria-checked={on}
                      aria-label={`${lbl} sharing`}
                      title={`${on ? "Tap to stop" : "Tap to resume"} ${lbl.toLowerCase()} sharing`}
                      onClick={() => {
                        const updated = { ...streamPrefs, [k]: !on };
                        onChangeStreamPrefs?.(updated);
                        const nextCam = updated.guardianShareCamera !== false;
                        const nextMic = updated.guardianShareMic !== false;
                        const nextGps = updated.guardianShareGps !== false;
                        if (streamRef.current) {
                          streamRef.current.getVideoTracks().forEach((t) => { t.enabled = nextCam; });
                          streamRef.current.getAudioTracks().forEach((t) => { t.enabled = nextMic; });
                        }
                        if (!nextCam && !nextMic && !nextGps) {
                          window.WayoraNative?.stopNativeDistressStream?.();
                          stopMediaTracks();
                          onCloseCapture?.();
                          return;
                        }
                        window.WayoraNative?.updateNativeDistressChannels?.(
                          nextCam,
                          nextMic,
                          nextGps,
                          updated.sosVideoQuality || "battery",
                        );
                      }}
                    >
                      <span>{lbl}</span>
                      <span className="sos-channel-switch" aria-hidden="true">
                        <span />
                      </span>
                      <span className="sos-channel-state">{on ? "ON" : "OFF"}</span>
                    </button>
                  );
                })}
                <button
                  type="button"
                  className="journey-chip-btn"
                  aria-pressed={streamPrefs?.sosVideoQuality === "hd_video"}
                  style={{ fontSize: 11, padding: "4px 9px" }}
                  onClick={() => {
                    const nextQ = streamPrefs?.sosVideoQuality === "hd_video" ? "battery" : "hd_video";
                    const updated = { ...streamPrefs, sosVideoQuality: nextQ };
                    onChangeStreamPrefs?.(updated);
                    window.WayoraNative?.updateNativeDistressChannels?.(
                      updated.guardianShareCamera !== false,
                      updated.guardianShareMic !== false,
                      updated.guardianShareGps !== false,
                      nextQ,
                    );
                  }}
                >
                  {streamPrefs?.sosVideoQuality === "hd_video" ? "Quality: HD Video" : "Quality: Battery Saver"}
                </button>
              </div>
            )}
            {sessionId && (
              <small className="sos-channel-hint">
                Tap GPS, Camera, or Mic to pause/resume that channel. Turning all three off ends live sharing.
              </small>
            )}
            {sessionId && (
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                <button
                  type="button"
                  className="journey-chip-btn"
                  style={{ flex: 1, justifyContent: "center" }}
                  onClick={() => {
                    const url = buildLiveTrackUrl({ sessionId });
                    navigator.clipboard?.writeText(url).catch(() => {});
                    setCopiedGuardianUrl(true);
                    setTimeout(() => setCopiedGuardianUrl(false), 2000);
                  }}
                >
                  <Copy size={12} /> {copiedGuardianUrl ? "Guardian Link Copied ✓" : "Copy Guardian Live Link"}
                </button>
                {onSendSosEmailNow && (
                  <button
                    type="button"
                    className="journey-chip-btn"
                    onClick={() => onSendSosEmailNow(true)}
                    disabled={sosEmailStatus?.state === "sending"}
                  >
                    {sosEmailStatus?.state === "sending"
                      ? "Sending SOS Email…"
                      : sosEmailStatus?.state === "sent"
                        ? "Resend SOS Email ✓"
                        : "Send SOS Email"}
                  </button>
                )}
                  <button
                    type="button"
                    className={`journey-chip-btn ${driveRecording ? "is-on" : ""}`}
                    disabled={driveBusy}
                    onClick={toggleUserDriveRecording}
                    title="Record live video, mic & GPS stream directly to your Google Drive"
                  >
                    {driveBusy
                      ? "Uploading to Drive…"
                      : driveRecording
                        ? "Stop & Save to Drive"
                        : "Record to Drive"}
                  </button>
                {typeof navigator !== "undefined" && navigator.share && (
                  <button
                    type="button"
                    className="journey-chip-btn"
                    onClick={() => {
                      const url = buildLiveTrackUrl({ sessionId });
                      navigator.share({ title: "WAYORA Live Safety Stream", url }).catch(() => {});
                    }}
                  >
                    <Share2 size={12} /> Share
                  </button>
                )}
              </div>
            )}
            {driveError && (
              <p style={{ margin: 0, fontSize: 11, color: "#fca5a5" }}>{driveError}</p>
            )}
            {driveResult?.ok && (
              <p style={{ margin: 0, fontSize: 11, color: "#c5f36a" }}>
                Saved to Google Drive ({driveResult.durationSec}s · {driveResult.pointsCount} GPS pts){" "}
                {driveResult.videoLink && (
                  <a
                    href={driveResult.videoLink}
                    target="_blank"
                    rel="noopener noreferrer"
                    style={{ color: "#e9ff9c", textDecoration: "underline", marginLeft: 4 }}
                  >
                    Open in Drive
                  </a>
                )}
              </p>
            )}
            {sosEmailStatus?.detail && (
              <div
                role="status"
                style={{
                  fontSize: 11.5,
                  borderRadius: 10,
                  padding: "7px 10px",
                  color:
                    sosEmailStatus.state === "sent"
                      ? "#d9f99d"
                      : sosEmailStatus.state === "error" || sosEmailStatus.state === "missing_email"
                        ? "#fecaca"
                        : "#cbd5e1",
                  background:
                    sosEmailStatus.state === "sent"
                      ? "rgba(132, 204, 22, 0.14)"
                      : sosEmailStatus.state === "error" || sosEmailStatus.state === "missing_email"
                        ? "rgba(239, 68, 68, 0.15)"
                        : "rgba(255, 255, 255, 0.06)",
                  border:
                    sosEmailStatus.state === "sent"
                      ? "1px solid rgba(197, 243, 106, 0.4)"
                      : sosEmailStatus.state === "error" || sosEmailStatus.state === "missing_email"
                        ? "1px solid rgba(248, 113, 113, 0.45)"
                        : "1px solid rgba(255, 255, 255, 0.12)",
                }}
              >
                {sosEmailStatus.detail}
              </div>
            )}
            {captureNotice && !captureError && (
              <div style={{ fontSize: 11.5, color: "#fde68a", background: "rgba(251,191,36,0.12)", border: "1px solid rgba(251,191,36,0.3)", borderRadius: 10, padding: "6px 9px" }}>
                {captureNotice}
              </div>
            )}
            {captureError ? (
              <div style={bannerStyles.errBox}>
                <div>{captureError}</div>
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 8 }}>
                  {window.WayoraNative?.requestAllSafetyPermissions && (
                    <button
                      type="button"
                      style={{ ...bannerStyles.safeBtn, flex: 1 }}
                      onClick={() => window.WayoraNative.requestAllSafetyPermissions()}
                    >
                      Allow Camera &amp; Mic
                    </button>
                  )}
                  <button
                    type="button"
                    style={{ ...bannerStyles.safeBtn, flex: 1, background: "rgba(197,243,106,0.18)" }}
                    onClick={() => setCaptureRetrySeq((n) => n + 1)}
                  >
                    Retry Stream
                  </button>
                </div>
              </div>
            ) : nativeBgStreaming ? (
              <div style={{ ...bannerStyles.savedBox, borderColor: "rgba(239,68,68,0.45)", background: "rgba(185,28,28,0.16)", color: "#fecaca" }}>
                <Camera size={15} color="#ef4444" />
                <span>Native Camera &amp; Mic SOS Stream active — keeps running if you close this popup, minimize app, or lock screen.</span>
              </div>
            ) : captureStatus === "saved" ? (
              <div style={bannerStyles.savedBox}>
                <CheckCircle2 size={15} color="#c5f36a" /> Evidence clip metadata sealed in Encrypted Vault.
              </div>
            ) : (
              <div style={bannerStyles.videoBox}>
                <video ref={videoRef} muted playsInline style={bannerStyles.video} />
                <div style={bannerStyles.videoTag}>
                  <Camera size={12} /> <Mic size={12} /> Visible Capture Active
                </div>
              </div>
            )}
            <div style={bannerStyles.actions}>
              {nativeBgStreaming && (
                <button type="button" style={bannerStyles.safeBtn} onClick={minimizeCaptureModal}>
                  Keep Streaming in Background
                </button>
              )}
              {captureStatus === "recording" && !nativeBgStreaming && (
                <button type="button" style={bannerStyles.safeBtn} onClick={stopAndSaveCapture}>
                  <Square size={13} /> Stop &amp; Keep in Vault
                </button>
              )}
              <button type="button" style={bannerStyles.helpBtn} onClick={discardCapture}>
                <Trash2 size={13} /> {nativeBgStreaming ? "Stop SOS Stream" : captureStatus === "saved" ? "Close" : "Discard & Stop"}
              </button>
            </div>
          </div>
        </div>
      )}
      {!captureOpen && nativeBgStreaming && (
        <div
          className="sos-live-pill"
          style={{
            position: "fixed",
            top: 66,
            right: 12,
            zIndex: 1320,
            display: "inline-flex",
            alignItems: "center",
            gap: 8,
            padding: "7px 11px",
            borderRadius: 999,
            background: "rgba(127, 29, 29, 0.94)",
            border: "1px solid rgba(248, 113, 113, 0.7)",
            color: "#fee2e2",
            fontSize: 11.5,
            fontWeight: 700,
            boxShadow: "0 10px 28px rgba(0, 0, 0, 0.45)",
          }}
        >
          <span style={bannerStyles.liveDot} />
          <span>SOS Live ({recordingSec}s)</span>
          <button
            type="button"
            onClick={discardCapture}
            style={{
              border: 0,
              borderRadius: 999,
              padding: "3px 8px",
              background: "#ef4444",
              color: "#fff",
              fontSize: 11,
              fontWeight: 800,
              cursor: "pointer",
            }}
          >
            Stop
          </button>
        </div>
      )}
    </>
  );
}

const bannerStyles = {
  wrap: {
    position: "fixed",
    top: 72,
    left: "50%",
    transform: "translateX(-50%)",
    zIndex: 1350,
    width: "min(430px, calc(100vw - 20px))",
    padding: "13px 14px",
    borderRadius: 16,
    background: "linear-gradient(155deg, rgba(32, 18, 12, 0.96), rgba(14, 18, 22, 0.96))",
    border: "1px solid rgba(251, 191, 36, 0.58)",
    backdropFilter: "blur(14px)",
    color: "#f8fafc",
    boxShadow: "0 20px 50px rgba(0, 0, 0, 0.65)",
    display: "grid",
    gap: 9,
  },
  head: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
  },
  titleRow: {
    display: "flex",
    alignItems: "center",
    gap: 9,
  },
  timerPill: {
    padding: "3px 9px",
    borderRadius: 999,
    background: "rgba(239, 68, 68, 0.22)",
    border: "1px solid rgba(248, 113, 113, 0.55)",
    color: "#fecaca",
    fontSize: 12,
    fontWeight: 800,
  },
  barTrack: {
    width: "100%",
    height: 4,
    borderRadius: 999,
    background: "rgba(255,255,255,0.12)",
    overflow: "hidden",
  },
  barFill: {
    height: "100%",
    background: "linear-gradient(90deg, #ef4444, #fbbf24)",
    transition: "width 0.35s linear",
  },
  actions: {
    display: "flex",
    flexWrap: "wrap",
    gap: 8,
  },
  safeBtn: {
    flex: 1,
    minHeight: 38,
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    padding: "8px 12px",
    borderRadius: 10,
    border: "1px solid #c5f36a",
    background: "#c5f36a",
    color: "#0f190a",
    fontWeight: 800,
    fontSize: 12.5,
    cursor: "pointer",
  },
  helpBtn: {
    flex: 1,
    minHeight: 38,
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    padding: "8px 12px",
    borderRadius: 10,
    border: "1px solid rgba(248, 113, 113, 0.55)",
    background: "rgba(185, 28, 28, 0.3)",
    color: "#fee2e2",
    fontWeight: 700,
    fontSize: 12,
    cursor: "pointer",
  },
  speakBtn: {
    width: 38,
    height: 38,
    borderRadius: 10,
    border: "1px solid rgba(255,255,255,0.18)",
    background: "rgba(255,255,255,0.08)",
    color: "#f8fafc",
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    cursor: "pointer",
  },
  captureOverlay: {
    position: "fixed",
    inset: 0,
    zIndex: 1450,
    background: "rgba(4, 9, 12, 0.72)",
    backdropFilter: "blur(8px)",
    display: "grid",
    placeItems: "center",
    padding: 12,
  },
  captureCard: {
    width: "min(400px, 100%)",
    maxHeight: "90vh",
    overflowY: "auto",
    padding: 14,
    borderRadius: 16,
    background: "rgba(14, 22, 26, 0.96)",
    border: "1px solid rgba(248, 113, 113, 0.55)",
    color: "#f8fafc",
    display: "grid",
    gap: 10,
  },
  liveDot: {
    width: 10,
    height: 10,
    borderRadius: "50%",
    background: "#ef4444",
    boxShadow: "0 0 10px #ef4444",
    flexShrink: 0,
  },
  closeIcon: {
    width: 30,
    height: 30,
    borderRadius: "50%",
    border: "1px solid rgba(255,255,255,0.18)",
    background: "rgba(255,255,255,0.06)",
    color: "#f8fafc",
    display: "grid",
    placeItems: "center",
    cursor: "pointer",
  },
  videoBox: {
    position: "relative",
    borderRadius: 12,
    overflow: "hidden",
    background: "#060c0e",
    minHeight: 150,
  },
  video: {
    width: "100%",
    maxHeight: 220,
    objectFit: "cover",
    display: "block",
  },
  videoTag: {
    position: "absolute",
    top: 8,
    left: 8,
    padding: "4px 8px",
    borderRadius: 999,
    background: "rgba(185, 28, 28, 0.85)",
    color: "#fff",
    fontSize: 10.5,
    fontWeight: 700,
    display: "inline-flex",
    alignItems: "center",
    gap: 5,
  },
  errBox: {
    padding: 10,
    borderRadius: 10,
    background: "rgba(248,113,113,0.15)",
    border: "1px solid rgba(248,113,113,0.35)",
    fontSize: 12,
    color: "#fecaca",
  },
  savedBox: {
    padding: 10,
    borderRadius: 10,
    background: "rgba(197,243,106,0.12)",
    border: "1px solid rgba(197,243,106,0.35)",
    fontSize: 12,
    display: "flex",
    alignItems: "center",
    gap: 8,
  },
};
