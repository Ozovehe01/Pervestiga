// The live training view: what a running server cell reports (pv_job.py's status file, checked by the
// server), the progress read from a progress bar, and which curve shows first.
import { describe, expect, it } from "vitest";
import { toLiveStatus } from "@/lib/server/background-runs";
import { firstSeries, progressOf } from "@/lib/run/live";

describe("toLiveStatus: the sandbox's series and GPU use", () => {
  it("keeps well-formed series and GPU use", () => {
    const s = toLiveStatus({ phase: "running", elapsedSec: 5, line: "", series: { loss: [[0, 2.3], [1, 2.1]] }, gpu: { util: 87, memUsedMiB: 9000, memTotalMiB: 15360 } });
    expect(s).toEqual({ phase: "running", elapsedSec: 5, line: "", series: { loss: [[0, 2.3], [1, 2.1]] }, gpu: { util: 87, memUsedMiB: 9000, memTotalMiB: 15360 } });
  });
  it("drops what isn't: bad points, non-lists, extra series, too many points, a broken GPU", () => {
    const many = Object.fromEntries(Array.from({ length: 9 }, (_, i) => [`m${i}`, [[0, i]]]));
    const s = toLiveStatus({ phase: "running", elapsedSec: 1, line: "", series: { ...many, m0: [[0, "x"], [1, null], [2, 1]], m1: "no" }, gpu: { util: "high" } })!;
    expect(Object.keys(s.series!)).toEqual(["m0", "m2", "m3", "m4", "m5"]);
    expect(s.series!.m0).toEqual([[2, 1]]);
    expect(s.gpu).toBeUndefined();
    const long = toLiveStatus({ phase: "running", elapsedSec: 1, line: "", series: { loss: Array.from({ length: 500 }, (_, i) => [i, i]) } })!;
    expect(long.series!.loss!).toHaveLength(200);
    expect(long.series!.loss!.at(-1)).toEqual([499, 499]);
  });
  it("a status without them is as before", () => {
    expect(toLiveStatus({ phase: "saving", elapsedSec: 2, line: "x", series: {} })).toEqual({ phase: "saving", elapsedSec: 2, line: "x" });
  });
});

describe("progressOf", () => {
  it("reads a tqdm bar: done, total and time left", () => {
    expect(progressOf(" 45%|████▌     | 450/1000 [01:00<01:13,  7.50it/s]")).toEqual({ done: 450, total: 1000, left: "01:13" });
    expect(progressOf("{'loss': 2.1} 12/300 [00:04<?, ?it/s]")).toEqual({ done: 12, total: 300, left: null });
  });
  it("nothing else is progress", () => {
    expect(progressOf("epoch 3: loss 0.41")).toBeNull();
    expect(progressOf("ratio 3/4 of the data")).toBeNull();
    expect(progressOf("5/0 [00:01<00:00]")).toBeNull();
  });
});

describe("firstSeries", () => {
  it("a loss first, else the first logged", () => {
    expect(firstSeries(["learning_rate", "eval_loss", "loss"])).toBe("loss");
    expect(firstSeries(["learning_rate", "eval_loss"])).toBe("eval_loss");
    expect(firstSeries(["accuracy"])).toBe("accuracy");
    expect(firstSeries([])).toBeNull();
  });
});
