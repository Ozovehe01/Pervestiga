"use client";
// Dictation with the browser's own speech recognition (the Web Speech API; Chrome, Edge, Safari,
// Chrome on Android): no account, no credits, nothing to connect. Tap to start; the words appear as
// they are heard; tap Done (or it stops by itself at VOICE_LIMITS.maxSeconds, or when the browser
// stops listening) and they are handed over, to be read before they are sent. The microphone is on
// only while listening.
// Chrome sends the audio to Google's speech service to do this, Safari to Apple's.
import { useEffect, useRef, useState } from "react";
import { VOICE_LIMITS } from "@/config/app";

type Listening =
  | { state: "idle" }
  | { state: "listening"; seconds: number; heard: string }
  | { state: "denied"; message: string };

const MIC_DENIED = "Pervestiga can’t use the microphone. Allow it for this site in your browser’s settings, then try again.";
const NO_SPEECH = "Nothing was heard. Tap the microphone and try again.";
const NEEDS_CONNECTION = "Speech to text needs a connection in this browser. Type your request instead.";
const CANT_LISTEN = "Speech to text didn’t work just now. Try again, or type your request.";

/* The parts of the Web Speech API used here (not in TypeScript's DOM types). */
type Alternative = { transcript: string };
type Result = { isFinal: boolean; 0: Alternative };
type ResultEvent = { resultIndex: number; results: ArrayLike<Result> };
type Recognition = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((e: ResultEvent) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
};
type RecognitionCtor = new () => Recognition;

function recognitionCtor(): RecognitionCtor | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

/** Whether this browser has speech recognition (Firefox and some in-app browsers don't: they type). */
export const canListen = () => recognitionCtor() !== null;

/**
 * Joins what was heard so far: the settled words, then the ones still being heard. Chrome on
 * Android hands back each growing guess as a result of its own ("wait", "wait can", "wait can you"…),
 * so a result that carries on the one before replaces it instead of repeating it.
 */
export function joinHeard(results: ArrayLike<Result>): string {
  const parts: string[] = [];
  for (let i = 0; i < results.length; i++) {
    const t = results[i]![0].transcript.replace(/\s+/g, " ").trim();
    if (!t) continue;
    const last = parts.at(-1);
    if (last !== undefined && t.toLowerCase().startsWith(last.toLowerCase())) parts[parts.length - 1] = t;
    else if (last !== undefined && last.toLowerCase().startsWith(t.toLowerCase())) continue;
    else parts.push(t);
  }
  return parts.join(" ");
}

/** How loud a moment of sound is, 0 to 1, as the voice pattern draws it. */
export function loudness(samples: ArrayLike<number>): number {
  let sum = 0;
  for (let i = 0; i < samples.length; i++) sum += samples[i]! ** 2;
  return samples.length ? Math.min(1, Math.sqrt(sum / samples.length) * 6) : 0;
}

/**
 * Follows the microphone's level while listening, where the page can have the sound beside the
 * recognizer: Chrome and Edge on a computer. A phone gives the microphone to one of them only, and
 * Safari stops the recognizer, so there the pattern moves with the words as they arrive.
 */
function followLevel(level: { current: number }): () => void {
  let on = true;
  let stop = () => {};
  const shared = window.matchMedia?.("(pointer: fine)").matches && /Chrome\//.test(navigator.userAgent) && !!navigator.mediaDevices?.getUserMedia && typeof AudioContext !== "undefined";
  const fade = setInterval(() => (level.current *= 0.8), 70);
  if (shared)
    navigator.mediaDevices.getUserMedia({ audio: true }).then((stream) => {
      if (!on) return stream.getTracks().forEach((t) => t.stop());
      const audio = new AudioContext();
      const meter = audio.createAnalyser();
      meter.fftSize = 512;
      audio.createMediaStreamSource(stream).connect(meter);
      const samples = new Float32Array(meter.fftSize);
      const read = setInterval(() => {
        meter.getFloatTimeDomainData(samples);
        level.current = Math.max(level.current, loudness(samples));
      }, 35);
      stop = () => {
        clearInterval(read);
        stream.getTracks().forEach((t) => t.stop());
        void audio.close();
      };
    }, () => {}); // not given: the words move it
  return () => {
    on = false;
    clearInterval(fade);
    stop();
    level.current = 0;
  };
}

export function useSpeech(onText: (text: string) => void) {
  const [state, setState] = useState<Listening>({ state: "idle" });
  const rec = useRef<Recognition | null>(null);
  const heard = useRef("");
  const outcome = useRef<"deliver" | "cancel">("deliver");
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);
  /** The sound now, 0 to 1 (the voice pattern reads it). */
  const level = useRef(0);
  const unfollow = useRef<() => void>(() => {});
  const deliver = useRef(onText);
  deliver.current = onText;

  function stopTimer() {
    if (timer.current) clearInterval(timer.current);
    timer.current = null;
    unfollow.current();
    unfollow.current = () => {};
  }
  useEffect(() => () => (stopTimer(), rec.current?.abort()), []);

  function start() {
    if (rec.current) return;
    const Ctor = recognitionCtor();
    if (!Ctor) return setState({ state: "denied", message: CANT_LISTEN });
    const r = new Ctor();
    r.lang = navigator.language || "en-US";
    r.continuous = true;
    r.interimResults = true;
    heard.current = "";
    outcome.current = "deliver";
    let problem: string | null = null;
    r.onresult = (e) => {
      const now = joinHeard(e.results);
      if (now !== heard.current) level.current = Math.max(level.current, Math.min(1, 0.45 + Math.abs(now.length - heard.current.length) / 20));
      heard.current = now;
      setState((s) => (s.state === "listening" ? { ...s, heard: heard.current } : s));
    };
    r.onerror = (e) => {
      if (e.error === "not-allowed" || e.error === "service-not-allowed" || e.error === "audio-capture") problem = MIC_DENIED;
      else if (e.error === "network") problem = NEEDS_CONNECTION;
      else if (e.error === "no-speech") problem = NO_SPEECH;
      else if (e.error !== "aborted") problem = CANT_LISTEN;
    };
    r.onend = () => {
      stopTimer();
      rec.current = null;
      const text = heard.current;
      if (outcome.current === "cancel") return setState({ state: "idle" });
      if (text) {
        setState({ state: "idle" });
        deliver.current(text);
      } else setState(problem ? { state: "denied", message: problem } : { state: "denied", message: NO_SPEECH });
    };
    rec.current = r;
    try {
      r.start();
    } catch {
      rec.current = null;
      return setState({ state: "denied", message: CANT_LISTEN });
    }
    unfollow.current = followLevel(level);
    const began = Date.now();
    setState({ state: "listening", seconds: 0, heard: "" });
    timer.current = setInterval(() => {
      const seconds = Math.floor((Date.now() - began) / 1000);
      if (seconds >= VOICE_LIMITS.maxSeconds) return finish();
      setState((s) => (s.state === "listening" ? { ...s, seconds } : s));
    }, 250);
  }

  /** Stops listening; what was heard is handed over. */
  function finish() {
    stopTimer();
    rec.current?.stop();
  }

  /** Stops listening and throws the words away. */
  function cancel() {
    outcome.current = "cancel";
    stopTimer();
    rec.current?.abort();
  }

  return { state, level, start, finish, cancel, clear: () => setState({ state: "idle" }) };
}
