// Voice: the browser's own speech recognition (lib/ui/use-speech.ts), no account or credits.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { canListen, joinHeard, listen, sharesMic, SPEECH_WAITS } from "@/lib/ui/use-speech";

const result = (transcript: string, isFinal = true) => ({ isFinal, 0: { transcript } });

describe("speech to text in the browser", () => {
  it("joins what was heard so far, settled words then the ones still being heard", () => {
    expect(joinHeard([result("plot the loss"), result(" for every  seed", false)])).toBe("plot the loss for every seed");
    expect(joinHeard([])).toBe("");
  });
  it("Chrome on Android's growing guesses are said once (the reported \"waitwait canwait can you…\")", () => {
    const growing = ["wait", "wait can", "wait can you", "wait can you hear", "wait can you hear me", "wait can you hear me so explain us parents"].map((t) => result(t, false));
    expect(joinHeard(growing)).toBe("wait can you hear me so explain us parents");
    expect(joinHeard([result("plot the loss"), result("plot the"), result("and save it")])).toBe("plot the loss and save it");
  });
  it("is off where the browser has no speech recognition (no microphone button)", () => {
    expect(canListen()).toBe(false); // the test environment has none
  });
});

describe("listening always ends, with the words or with why there are none", () => {
  type R = Record<string, unknown> & { onaudiostart: () => void; onspeechstart: () => void; onend: () => void; onerror: (e: unknown) => void; onresult: (e: unknown) => void };
  let r: R;
  let ends: [string, string | null][];
  const go = (over: Record<string, unknown> = {}, asking?: () => boolean) => {
    ends = [];
    class Fake {
      constructor() {
        r = this as unknown as R;
      }
      start() {}
      stop() {}
      abort() {}
    }
    Object.assign(Fake.prototype, over);
    return listen(Fake as never, "en", { end: (t, p) => ends.push([t, p]) }, asking);
  };
  const say = (t: string) => r.onresult({ resultIndex: 0, results: [{ isFinal: false, 0: { transcript: t } }] });
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it("a recognizer that never starts is given up on; one the user has yet to allow gets longer, not for ever", () => {
    go();
    vi.advanceTimersByTime(SPEECH_WAITS.start + 1);
    expect(ends).toHaveLength(1);
    go({}, () => true);
    vi.advanceTimersByTime(SPEECH_WAITS.asking - 1);
    expect(ends).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(ends).toEqual([["", expect.stringContaining("didn’t start")]]);
  });
  it("sound but never a word: this browser doesn't do it", () => {
    go();
    r.onaudiostart();
    r.onspeechstart();
    vi.advanceTimersByTime(SPEECH_WAITS.words);
    expect(ends).toEqual([["", expect.stringContaining("isn’t turning speech into text")]]);
  });
  it("once words come it listens on; Done hands them over even when the recognizer doesn't end", () => {
    const l = go();
    r.onaudiostart();
    say("plot the loss");
    vi.advanceTimersByTime(60_000);
    expect(ends).toEqual([]);
    l.finish();
    say("plot the loss for every seed");
    vi.advanceTimersByTime(SPEECH_WAITS.end);
    r.onend();
    expect(ends).toEqual([["plot the loss for every seed", null]]);
  });
  it("refused, cancelled, or thrown at the start", () => {
    go();
    r.onerror({ error: "not-allowed" });
    r.onend();
    expect(ends).toEqual([["", expect.stringContaining("can’t use the microphone")]]);
    go().cancel();
    r.onend();
    vi.advanceTimersByTime(60_000);
    expect(ends).toEqual([]);
    go({ start: () => { throw new Error("busy"); } });
    expect(ends).toHaveLength(1);
  });
  it("the sound is followed only on a computer without a touch screen", () => {
    const pc = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36";
    expect(sharesMic({ userAgent: pc, maxTouchPoints: 0 })).toBe(true);
    expect(sharesMic({ userAgent: pc, maxTouchPoints: 5 })).toBe(false); // a phone asking for the desktop site
    expect(sharesMic({ userAgent: pc.replace("X11; Linux x86_64", "Linux; Android 10; K"), maxTouchPoints: 0 })).toBe(false);
  });
});
