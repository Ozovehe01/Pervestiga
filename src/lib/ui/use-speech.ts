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
  /** [on]: the microphone is really on (the browser said so); until then it is only starting. */
  | { state: "listening"; seconds: number; heard: string; on: boolean }
  | { state: "denied"; message: string };

const MIC_DENIED = "Pervestiga can’t use the microphone. Allow it for this site in your browser’s settings, then try again.";
const NO_SPEECH = "Nothing was heard. Tap the microphone and try again.";
const NEEDS_CONNECTION = "Speech to text needs a connection in this browser. Type your request instead.";
const NOT_STARTED = "The microphone didn’t start. Allow it if your browser asks, or use the microphone on your keyboard.";
const NO_WORDS = "This browser isn’t turning speech into text. Try Chrome, or use the microphone on your keyboard.";
const CANT_LISTEN = "Speech to text didn’t work just now. Try again, or type your request.";

/* The parts of the Web Speech API used here (not in TypeScript's DOM types). */
type Alternative = { transcript: string };
type Result = { isFinal: boolean; 0: Alternative };
type ResultEvent = { resultIndex: number; results: ArrayLike<Result> };
type Recognition = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onaudiostart: (() => void) | null;
  onsoundstart: (() => void) | null;
  onsoundend: (() => void) | null;
  onspeechstart: (() => void) | null;
  onspeechend: (() => void) | null;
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

/** Whether the page can have the sound beside the recognizer: Chrome and Edge on a computer with no touch screen (some phones say they have a mouse, or ask for the desktop site). */
export const sharesMic = (n: { userAgent: string; maxTouchPoints: number }) => /Chrome\//.test(n.userAgent) && !/Android|Mobile/.test(n.userAgent) && n.maxTouchPoints === 0;

/**
 * Follows the microphone's level while listening, where the page can have it. A phone gives the
 * microphone to one of them only, and Safari stops the recognizer, so there the pattern moves while
 * the browser says it hears something, and with the words as they arrive.
 */
function followLevel(level: { current: number }): () => void {
  let on = true;
  let stop = () => {};
  const shared = sharesMic(navigator) && !!navigator.mediaDevices?.getUserMedia && typeof AudioContext !== "undefined";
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

/** How long each part of listening may take before it is given up on, in ms. Some browsers offer speech recognition that never answers. */
export const SPEECH_WAITS = { start: 5_000, asking: 15_000, words: 12_000, end: 3_000 };

type Heard = { on?: () => void; sound?: (hearing: boolean) => void; words?: (text: string) => void; end: (text: string, problem: string | null) => void };

/**
 * One time of listening, which always ends: with the words, or with why there are none. A recognizer
 * that doesn't start, hears no words, or doesn't end when it is told to is given up on (SPEECH_WAITS).
 * [asking] says whether the user has yet to allow the microphone: that is given longer, not for ever, since some browsers never ask.
 */
export function listen(Ctor: RecognitionCtor, lang: string, tell: Heard, asking: () => boolean = () => false): { finish: () => void; cancel: () => void } {
  const r = new Ctor();
  r.lang = lang;
  r.continuous = true;
  r.interimResults = true;
  let heard = "";
  let problem: string | null = null;
  let on = false;
  let sound = false;
  let over = false;
  let wait: ReturnType<typeof setTimeout> | undefined;
  const settle = (why: string | null) => {
    if (over) return;
    over = true;
    clearTimeout(wait);
    tell.end(heard, heard ? null : why);
  };
  const giveUp = (why: () => string | null, ms: number) => {
    clearTimeout(wait);
    wait = setTimeout(() => {
      settle(why());
      r.abort();
    }, ms);
  };
  const started = () => {
    if (on || over) return;
    on = true;
    tell.on?.();
    giveUp(() => (sound ? NO_WORDS : NO_SPEECH), SPEECH_WAITS.words);
  };
  const hearing = (h: boolean) => {
    if (over) return;
    started();
    sound ||= h;
    tell.sound?.(h);
  };
  // Not onstart: some browsers say they started without having the microphone.
  r.onaudiostart = started;
  r.onsoundstart = r.onspeechstart = () => hearing(true);
  r.onsoundend = r.onspeechend = () => hearing(false);
  r.onresult = (e) => {
    if (over) return;
    started();
    heard = joinHeard(e.results);
    if (heard) clearTimeout(wait);
    tell.words?.(heard);
  };
  r.onerror = (e) => {
    if (e.error === "not-allowed" || e.error === "service-not-allowed" || e.error === "audio-capture") problem = MIC_DENIED;
    else if (e.error === "network") problem = NEEDS_CONNECTION;
    else if (e.error === "no-speech") problem = NO_SPEECH;
    else if (e.error !== "aborted") problem = CANT_LISTEN;
  };
  r.onend = () => settle(problem ?? (on ? (sound ? NO_WORDS : NO_SPEECH) : NOT_STARTED));
  clearTimeout(wait);
  wait = setTimeout(() => giveUp(() => NOT_STARTED, asking() ? SPEECH_WAITS.asking - SPEECH_WAITS.start : 0), SPEECH_WAITS.start);
  try {
    r.start();
  } catch {
    settle(CANT_LISTEN);
  }
  return {
    /** Stops listening; what was heard is handed over. */
    finish: () => {
      if (over) return;
      r.stop();
      giveUp(() => problem ?? (on ? NO_SPEECH : NOT_STARTED), SPEECH_WAITS.end);
    },
    /** Stops listening and throws the words away. */
    cancel: () => {
      over = true;
      clearTimeout(wait);
      r.abort();
    },
  };
}

export function useSpeech(onText: (text: string) => void) {
  const [state, setState] = useState<Listening>({ state: "idle" });
  const now = useRef<ReturnType<typeof listen> | null>(null);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);
  /** The sound now, 0 to 1 (the voice pattern reads it). */
  const level = useRef(0);
  const hearing = useRef(false);
  const unfollow = useRef<() => void>(() => {});
  const deliver = useRef(onText);
  deliver.current = onText;

  function quiet() {
    if (timer.current) clearInterval(timer.current);
    timer.current = null;
    hearing.current = false;
    unfollow.current();
    unfollow.current = () => {};
  }
  useEffect(() => () => (quiet(), now.current?.cancel()), []);

  function start() {
    if (now.current) return;
    const Ctor = recognitionCtor();
    if (!Ctor) return setState({ state: "denied", message: CANT_LISTEN });
    let ask = false;
    void navigator.permissions?.query({ name: "microphone" as PermissionName }).then((p) => {
      ask = p.state === "prompt";
      p.onchange = () => (ask = p.state === "prompt");
    }, () => {});
    let began = 0;
    let length = 0;
    let ended = false;
    setState({ state: "listening", seconds: 0, heard: "", on: false });
    const l = listen(Ctor, navigator.language || "en-US", {
      on: () => {
        began = Date.now();
        // Only once the recognizer has the microphone, so this can't take it first.
        unfollow.current = followLevel(level);
        setState((s) => (s.state === "listening" ? { ...s, on: true } : s));
      },
      sound: (h) => (hearing.current = h),
      words: (text) => {
        if (text.length !== length) level.current = Math.max(level.current, Math.min(1, 0.45 + Math.abs(text.length - length) / 20));
        length = text.length;
        setState((s) => (s.state === "listening" ? { ...s, heard: text } : s));
      },
      end: (text, problem) => {
        ended = true;
        quiet();
        now.current = null;
        setState(text || !problem ? { state: "idle" } : { state: "denied", message: problem });
        if (text) deliver.current(text);
      },
    }, () => ask);
    if (ended) return;
    now.current = l;
    timer.current = setInterval(() => {
      if (hearing.current) level.current = Math.max(level.current, 0.3);
      if (!began) return;
      const seconds = Math.floor((Date.now() - began) / 1000);
      if (seconds >= VOICE_LIMITS.maxSeconds) return finish();
      setState((s) => (s.state === "listening" && s.seconds !== seconds ? { ...s, seconds } : s));
    }, 100);
  }

  /** Stops listening; what was heard is handed over. */
  const finish = () => now.current?.finish();

  /** Stops listening and throws the words away. */
  function cancel() {
    now.current?.cancel();
    now.current = null;
    quiet();
    setState({ state: "idle" });
  }

  return { state, level, start, finish, cancel, clear: () => setState({ state: "idle" }) };
}
