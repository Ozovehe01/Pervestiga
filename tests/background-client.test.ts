// A background run's clock and timing line (src/lib/run/server-result.ts), as every app shows them.
import { describe, expect, it } from "vitest";
import { elapsedText, pollDelay, timingNote } from "@/lib/run/server-result";

describe("elapsedText / pollDelay", () => {
  it("formats like a stopwatch and asks less often as a run goes on", () => {
    expect(elapsedText(0)).toBe("0:00");
    expect(elapsedText(252_000)).toBe("4:12");
    expect(elapsedText(3_725_000)).toBe("1:02:05");
    expect([pollDelay(10_000), pollDelay(5 * 60_000), pollDelay(30 * 60_000)]).toEqual([2_000, 5_000, 10_000]);
  });
  it("the finished run says how the time was spent, when there was a real wait", () => {
    expect(timingNote(458_000, 21_000)).toBe("[Pervestiga] Startup 7:17 · runtime 21 s.\n");
    expect(timingNote(40_000, 12_000)).toBe("[Pervestiga] Startup 28 s · runtime 12 s.\n");
    expect(timingNote(14_000, 12_000)).toBe(""); // no wait worth a line
  });
});
