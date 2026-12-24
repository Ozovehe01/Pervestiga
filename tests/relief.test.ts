// The front page's picture (lib/ui/relief.ts, public/relief.bin): what it shows is what the network answers.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { BRAND } from "@/lib/ui/brand";
import { answer, colour, EDGE, facets, readRun } from "@/lib/ui/relief";

const file = readFileSync(new URL("../public/relief.bin", import.meta.url));
const run = readRun(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer);
const last = run.at(-1)!;
const box = { left: -3.4, top: -1.3, right: 1.4, bottom: 1.3 };

/** The facet a point is in, if any: every one is convex. */
function under(f: ReturnType<typeof facets>, x: number, y: number): number[] {
  const hit: number[] = [];
  for (let i = 0; i < f.count; i++) {
    let left = 0;
    let right = 0;
    for (let a = f.start[i]!, b = f.start[i + 1]! - 2; a < f.start[i + 1]!; b = a, a += 2) {
      const cross = (f.xy[a]! - f.xy[b]!) * (y - f.xy[b + 1]!) - (f.xy[a + 1]! - f.xy[b + 1]!) * (x - f.xy[b]!);
      if (cross > 0) left++;
      else if (cross < 0) right++;
    }
    if (left === 0 || right === 0) hit.push(i);
  }
  return hit;
}

describe("the front page's picture", () => {
  it("is a real run: from guessing to sure, in small steps", () => {
    expect(run.length).toBeGreaterThan(20);
    expect(run[0]!.step).toBe(0);
    expect(last.step).toBe(3000);
    expect(run.every((s, i) => i === 0 || s.step > run[i - 1]!.step)).toBe(true);
    expect(run[0]!.right).toBeLessThan(0.6);
    expect(last.right).toBeGreaterThan(0.99);
    expect(file.length).toBeLessThan(60_000);
  });

  it("draws each slope the answer has, once, and nothing where it is flat", () => {
    const f = facets(last.net, box);
    let sloped = 0;
    const wrong: number[][] = [];
    for (let k = 0; k < 600; k++) {
      // Points spread evenly, the same each time.
      const x = box.left + ((k * 0.754877666) % 1) * (box.right - box.left);
      const y = box.top + ((k * 0.569840291) % 1) * (box.bottom - box.top);
      const h = 1e-5;
      const gx = (answer(last.net, x + h, y) - answer(last.net, x - h, y)) / (2 * h);
      const gy = (answer(last.net, x, y + h) - answer(last.net, x, y - h)) / (2 * h);
      const hit = under(f, x, y);
      const sure = Math.abs(answer(last.net, x, y)) > 8;
      if (sure) {
        expect(hit, `${x} ${y}`).toHaveLength(0);
        continue;
      }
      if (hit.length !== 1) continue; // on a seam between two
      // A facet's slope is told for a height of 1 where the network is sure (an answer of 8).
      const off = Math.hypot(f.gx[hit[0]!]! * 8 - gx, f.gy[hit[0]!]! * 8 - gy) / Math.hypot(gx, gy);
      if (off < 0.01) sloped++;
      else wrong.push([x, y]);
    }
    expect(wrong).toEqual([]);
    expect(sloped).toBeGreaterThan(80);
  });

  it("is exactly the page where it is flat", () => {
    expect(colour("iron", 0, 0)).toBe(BRAND.iron);
    expect(colour("frost", 0, 0)).toBe(BRAND.frost);
  });

  it("runs out level at the left, at the height the title stands on", () => {
    for (const x of [-6, -5, -4, -3, -2]) {
      const [above, below] = [answer(last.net, x, EDGE - 0.03), answer(last.net, x, EDGE + 0.03)];
      expect(above * below, `at ${x}`).toBeLessThan(0);
    }
  });
});
