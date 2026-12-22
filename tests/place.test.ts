import { describe, expect, it } from "vitest";
import { PLACE_GPUS, PLACE_MINUTES, placeLabel, readPlace, writePlace } from "@/lib/run/place";
import { GPUS, parseDirectives } from "@/lib/run/server-languages";
import { planLines } from "@/lib/server/run-plan";
import { PLACE_CASES as C } from "./fixtures/place";

describe("where a cell runs", () => {
  it.each(C.read)("reads it from the cell: $code", ({ language, code, want }) => expect(readPlace(language, code)).toEqual(want));
  it.each(C.write)("writes it at the top: $want", ({ language, code, place, want }) => {
    expect(writePlace(language, code, place)).toBe(want);
    expect(writePlace(language, want, place)).toBe(want);
  });
  it.each(C.labels)("says it: $want", ({ place, want }) => expect(placeLabel(place)).toBe(want));
  it("writes only what the server understands", () => {
    for (const g of PLACE_GPUS) for (const minutes of PLACE_MINUTES) {
      expect(GPUS).toContain(g.id);
      expect(parseDirectives("python", writePlace("python", "x", { kind: "gpu", gpu: g.id, minutes }))).toMatchObject({ gpu: g.id, timeoutSec: minutes * 60 });
    }
  });
  it("says what a run gets and what it costs, before it runs", () => {
    expect(planLines({ gpu: "T4", timeoutSec: 3 * 3600 }, ["trains a model"], { perDay: 20, used: 18 })).toEqual({
      machine: "T4 GPU, 16 GB", why: "Chosen from your code: trains a model.", time: "Stops after 3 h if it isn’t done.", cost: "Counts as 3 of your 20 GPU runs a day. You have 2 left now, so it can’t start yet.", ok: false,
    });
    expect(planLines({ gpu: null, timeoutSec: 5400 }, [], { perDay: 20, used: 20 })).toEqual({
      machine: "4 processor cores, 8 GB of memory", why: "", time: "Stops after 1 h 30 min if it isn’t done.", cost: "Free. It uses none of your GPU runs.", ok: true,
    });
    expect(planLines({ gpu: "H100", timeoutSec: 600 }, [], null).cost).toBe("Counts as 1 of your GPU runs a day.");
  });
});
