import { supabase } from "../supabase.js";
import { WAYORA_TOOL_DECLARATIONS } from "./geminiLive.js";
import { speakNativeText, stopNativeText } from "./nativeTts.js";

const SPEECH_LANGS = [
  [/\p{Script=Devanagari}/u, "hi-IN"],
  [/\p{Script=Kannada}/u, "kn-IN"],
  [/\p{Script=Tamil}/u, "ta-IN"],
  [/\p{Script=Telugu}/u, "te-IN"],
  [/\p{Script=Bengali}/u, "bn-IN"],
  [/\p{Script=Gujarati}/u, "gu-IN"],
  [/\p{Script=Gurmukhi}/u, "pa-IN"],
  [/\p{Script=Malayalam}/u, "ml-IN"],
];

function languageFor(text) {
  for (const [pattern, lang] of SPEECH_LANGS) if (pattern.test(text)) return lang;
  const locale = String(typeof navigator !== "undefined" ? navigator.language : "en-IN");
  return locale;
}

function quotaMessage(message = "") {
  if (/429|quota|rate.?limit|resource_exhausted/i.test(message)) {
    return "Gemini 3.5 Flash Lite is at its current rate limit. Please wait for the limit to reset and try again.";
  }
  return message || "Wavy could not get a response. Please try again.";
}

/** Turn-based Wavy voice and text session backed by Gemini 3.5 Flash Lite. */
export class GeminiFlashLiteSession {
  constructor({ getContext, onToolCall, onState, onTranscript, onMicLevel, onError }) {
    this.getContext = getContext;
    this.onToolCall = onToolCall;
    this.onState = onState;
    this.onTranscript = onTranscript;
    this.onMicLevel = onMicLevel;
    this.onError = onError;
    this.recognition = null;
    this.active = false;
    this.muted = false;
    this.speaking = false;
    this.closed = false;
    this.busy = false;
    this.history = [];
    this.restartTimer = null;
    this.speechGeneration = 0;
    this.nativeTtsId = "";
  }

  async connect({ enableMic = true } = {}) {
    this.closed = false;
    this.active = true;
    this.muted = !enableMic;
    if (enableMic) this.startRecognition();
    else this.onState?.("ready");
  }

  startRecognition() {
    if (this.closed || !this.active || this.muted || this.speaking || this.busy) return;
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) {
      this.onState?.("ready");
      this.onError?.("Voice recognition is unavailable in this browser. You can still type to Wavy.");
      return;
    }
    if (this.recognition) return;
    try {
      const recognition = new SpeechRecognition();
      this.recognition = recognition;
      recognition.continuous = true;
      recognition.interimResults = true;
      recognition.maxAlternatives = 1;
      recognition.lang = String(navigator?.language || "en-IN");
      recognition.onstart = () => {
        this.onState?.("listening");
      };
      recognition.onspeechstart = () => this.onMicLevel?.(0.65);
      recognition.onspeechend = () => this.onMicLevel?.(0);
      recognition.onresult = (event) => {
        let finalText = "";
        for (let i = event.resultIndex; i < event.results.length; i++) {
          const result = event.results[i];
          if (result.isFinal) finalText += `${result[0]?.transcript || ""} `;
        }
        if (finalText.trim()) {
          this.stopRecognition();
          void this.sendText(finalText.trim());
        }
      };
      recognition.onerror = (event) => {
        this.recognition = null;
        this.onMicLevel?.(0);
        if (event?.error === "not-allowed" || event?.error === "service-not-allowed") {
          this.onError?.("Microphone access is off. Allow it in Android app permissions, then try again.");
          this.onState?.("ready");
        } else if (event?.error === "no-speech" || event?.error === "aborted" || event?.error === "audio-capture") {
          if (!this.closed && this.active && !this.muted && !this.speaking && !this.busy) {
            clearTimeout(this.restartTimer);
            this.restartTimer = setTimeout(() => this.startRecognition(), 220);
          }
        } else {
          this.onError?.(`Voice recognition error: ${event.error || "unknown error"}. You can type to Wavy.`);
        }
      };
      recognition.onend = () => {
        if (this.recognition === recognition) this.recognition = null;
        this.onMicLevel?.(0);
        if (!this.closed && this.active && !this.muted && !this.speaking && !this.busy) {
          clearTimeout(this.restartTimer);
          this.restartTimer = setTimeout(() => this.startRecognition(), 180);
        }
      };
      recognition.start();
    } catch (error) {
      this.recognition = null;
      this.onState?.("ready");
      this.onError?.(error?.message || "Could not start voice recognition. You can type to Wavy.");
    }
  }

  stopRecognition() {
    clearTimeout(this.restartTimer);
    const recognition = this.recognition;
    this.recognition = null;
    if (recognition) {
      recognition.onend = null;
      recognition.onerror = null;
      recognition.onresult = null;
      try { recognition.abort(); } catch { /* already stopped */ }
    }
    this.onMicLevel?.(0);
  }

  async sendText(text) {
    const clean = String(text || "").trim();
    if (!clean || this.closed || this.busy) return;
    this.busy = true;
    this.stopRecognition();
    this.onTranscript?.({ role: "user", text: clean, final: true });
    this.onState?.("thinking");
    this.history.push({ role: "user", parts: [{ text: clean }] });
    try {
      let contents = this.history.slice(-16);
      let responseText = "";
      for (let round = 0; round < 4; round++) {
        const { data, error } = await supabase.functions.invoke("gemini-wavy-turn", {
          body: {
            contents,
            context: this.getContext?.() || null,
            tools: WAYORA_TOOL_DECLARATIONS,
          },
        });
        if (error) {
          let detail = data?.error || error.message;
          try {
            if (!data?.error && error.context?.json) {
              const body = await error.context.json();
              detail = body?.error || detail;
            }
          } catch { /* response body may already be consumed */ }
          throw Error(quotaMessage(detail));
        }
        if (data?.error) throw Error(quotaMessage(data.error));
        const modelContent = data?.candidate?.content;
        const parts = modelContent?.parts || [];
        if (!modelContent || !parts.length) throw Error("Gemini 3.5 Flash Lite returned an empty reply.");
        contents = [...contents, modelContent];
        const calls = parts.filter((part) => part.functionCall?.name).map((part) => part.functionCall);
        if (!calls.length) {
          responseText = parts.map((part) => part.text || "").join(" ").trim();
          break;
        }
        const functionResponses = [];
        for (const call of calls) {
          let output;
          try {
            output = await this.onToolCall?.(call.name, call.args || {});
            this.onTranscript?.({ role: "tool", text: `Ran ${call.name}`, final: true });
          } catch (error) {
            output = { error: error?.message || "Tool execution failed" };
          }
          functionResponses.push({ functionResponse: { name: call.name, response: { output: output ?? {} } } });
        }
        contents = [...contents, { role: "user", parts: functionResponses }];
      }
      if (!responseText) throw Error("Wavy could not complete that request. Please try once more.");
      this.history = contents;
      this.onTranscript?.({ role: "model", text: responseText, final: true });
      this.busy = false;
      this.speak(responseText, languageFor(responseText));
    } catch (error) {
      this.busy = false;
      this.onError?.(quotaMessage(error?.message));
      this.onState?.(this.muted ? "muted" : "ready");
      if (!this.muted) this.startRecognition();
    }
  }

  async speak(text, lang) {
    if (this.closed) return;
    this.stopRecognition();
    this.lastSpeechText = text;
    this.lastSpeechLanguage = lang;
    const generation = ++this.speechGeneration;
    const bridge = window.WayoraNative;
    if (bridge?.speakWavy && bridge?.isWavyTtsReady) {
      const id = await speakNativeText(text, lang, (event, eventId) => this.handleNativeTtsEvent(eventId, event));
      if (!this.closed && generation === this.speechGeneration && id) {
        this.nativeTtsId = id;
        return;
      }
      if (id) {
        stopNativeText(id);
      }
    }
    this.speakWithBrowser(text, lang, generation);
  }

  speakWithBrowser(text, lang, generation = ++this.speechGeneration) {
    if (this.closed || !window.speechSynthesis || typeof SpeechSynthesisUtterance === "undefined") {
      this.onError?.("The phone's speech engine is unavailable. Enable Android text-to-speech in system settings.");
      this.onState?.("ready");
      this.startRecognition();
      return;
    }
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = lang;
    const voices = window.speechSynthesis.getVoices?.() || [];
    utterance.voice = voices.find((voice) => voice.lang?.toLowerCase() === lang.toLowerCase())
      || voices.find((voice) => voice.lang?.toLowerCase().startsWith(lang.slice(0, 2).toLowerCase()))
      || null;
    utterance.rate = 1;
    utterance.onstart = () => {
      this.speaking = true;
      this.onState?.("speaking");
    };
    const finished = () => {
      if (generation !== this.speechGeneration) return;
      this.speaking = false;
      this.onState?.(this.muted ? "muted" : "listening");
      this.startRecognition();
    };
    utterance.onend = finished;
    utterance.onerror = finished;
    window.speechSynthesis.speak(utterance);
  }

  handleNativeTtsEvent(id, event) {
    if (id !== this.nativeTtsId || this.closed) return;
    if (event === "start") {
      this.speaking = true;
      this.onState?.("speaking");
      return;
    }
    this.nativeTtsId = "";
    this.speaking = false;
    if (event === "error") {
      this.speakWithBrowser(this.lastSpeechText, this.lastSpeechLanguage || "en-IN", this.speechGeneration);
      return;
    }
    if (event !== "stopped") {
      this.onState?.(this.muted ? "muted" : "listening");
      this.startRecognition();
    }
  }

  setMuted(muted) {
    this.muted = Boolean(muted);
    if (this.muted) this.stopRecognition();
    else this.startRecognition();
    this.onState?.(this.muted ? "muted" : this.speaking ? "speaking" : "listening");
  }

  suspendMicHardware() { this.stopRecognition(); }
  async resumeMicHardware() { if (!this.muted) this.startRecognition(); }
  commitAudioTurn() { /* SpeechRecognition sends complete phrases automatically. */ }

  interruptPlayback() {
    if (!this.speaking) return;
    this.speechGeneration++;
    this.speaking = false;
    if (this.nativeTtsId) {
      stopNativeText(this.nativeTtsId);
      this.nativeTtsId = "";
    }
    try { window.speechSynthesis?.cancel(); } catch { /* ignore */ }
    this.onState?.(this.muted ? "muted" : "listening");
    this.startRecognition();
  }

  stop() {
    this.closed = true;
    this.active = false;
    this.busy = false;
    this.speaking = false;
    this.speechGeneration++;
    this.stopRecognition();
    if (this.nativeTtsId) {
      stopNativeText(this.nativeTtsId);
      this.nativeTtsId = "";
    }
    try { window.speechSynthesis?.cancel(); } catch { /* ignore */ }
    this.onState?.("idle");
  }
}
