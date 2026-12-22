// The mark a strike leaves: a Lichtenberg figure, grown the way a discharge spreads. Charge is spread
// over the ground; the channel grows toward the nearest of it, a step at a time, and what it reaches is
// spent (space colonisation). Every channel is as thick as the charge that ran through it, so the trunk
// is heavy and the tips are hairlines. Pure and seeded: the same ground and seed give the same figure.

export interface Trace {
  /** Each point's place, in the ground's units. The first is where it struck. */
  x: Float32Array;
  y: Float32Array;
  /** The point each one grew from (-1 for the first). A point always comes after its parent. */
  parent: Int32Array;
  /** How much runs through it: the number of tips beyond it. */
  flow: Float32Array;
  /** How far along the growth it came, 0 to 1. */
  at: Float32Array;
  length: number;
}

export interface Ground {
  width: number;
  height: number;
  /** Where it strikes. */
  root: readonly [number, number];
  /** How much charge there is to reach: more gives a denser figure. */
  charge: number;
  /** A place's share of the charge, 0 to 1: 0 is an insulator, and the figure grows around it. */
  holds?: (x: number, y: number) => number;
  /** How far charge is felt: near only gives fronds that wander, far gives a straight fan. */
  reach?: number;
  /** The length of one step. */
  step?: number;
  seed?: number;
}

/** Numbers that look random and are the same for the same seed (mulberry32). */
export function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function grow({ width, height, root, charge, holds = () => 1, reach = Infinity, step = 5, seed = 1 }: Ground): Trace {
  const random = seeded(seed);
  const cx: number[] = [];
  const cy: number[] = [];
  for (let tries = 0; cx.length < charge && tries < charge * 30; tries++) {
    const px = random() * width;
    const py = random() * height;
    if (random() < holds(px, py)) {
      cx.push(px);
      cy.push(py);
    }
  }
  const x = [root[0]];
  const y = [root[1]];
  const parent = [-1];
  // The nearest point to each piece of charge, kept as the figure grows (only new points can be nearer).
  const near = new Int32Array(cx.length);
  const far = Float64Array.from(cx, (px, i) => (px - root[0]) ** 2 + (cy[i]! - root[1]) ** 2);
  let left = Int32Array.from(cx, (_, i) => i);
  const spent = (step * 1.6) ** 2;
  let from = 0;
  for (let round = 0; left.length && round < 900; round++) {
    const pull = new Map<number, [number, number]>();
    for (const i of left) {
      const n = near[i]!;
      const d = Math.sqrt(far[i]!) || 1;
      if (d > reach) continue;
      const p = pull.get(n) ?? [0, 0];
      // Nearer charge pulls harder, so side branches leave at a sharp angle instead of a smooth curve.
      const w = 1 / d;
      p[0] += ((cx[i]! - x[n]!) / d) * w;
      p[1] += ((cy[i]! - y[n]!) / d) * w;
      pull.set(n, p);
    }
    from = x.length;
    for (const [n, [dx, dy]] of pull) {
      const turn = (random() - 0.5) * 0.95;
      const l = Math.hypot(dx, dy);
      if (l < 1e-9) continue;
      const ux = dx / l;
      const uy = dy / l;
      const nx = x[n]! + (ux * Math.cos(turn) - uy * Math.sin(turn)) * step;
      const ny = y[n]! + (ux * Math.sin(turn) + uy * Math.cos(turn)) * step;
      if (holds(nx, ny) <= 0) continue; // an insulator is never crossed
      x.push(nx);
      y.push(ny);
      parent.push(n);
    }
    if (from === x.length) break;
    const rest: number[] = [];
    for (const i of left) {
      for (let n = from; n < x.length; n++) {
        const d = (cx[i]! - x[n]!) ** 2 + (cy[i]! - y[n]!) ** 2;
        if (d < far[i]!) {
          far[i] = d;
          near[i] = n;
        }
      }
      if (far[i]! > spent) rest.push(i);
    }
    left = Int32Array.from(rest);
  }
  const flow = new Float32Array(x.length);
  const kids = new Uint8Array(x.length);
  for (let i = x.length - 1; i > 0; i--) {
    if (!kids[i]) flow[i] = 1;
    kids[parent[i]!] = 1;
    flow[parent[i]!]! += flow[i]!;
  }
  // How far each point is along its own way from the strike: what a front running down every channel at once passes first.
  const at = new Float32Array(x.length);
  let most = 1;
  for (let i = 1; i < x.length; i++) most = Math.max(most, (at[i] = at[parent[i]!]! + 1));
  for (let i = 1; i < x.length; i++) at[i]! /= most;
  return { x: Float32Array.from(x), y: Float32Array.from(y), parent: Int32Array.from(parent), flow, at, length: x.length };
}

export type Point = readonly [number, number];

/** The way a discharge takes between two points: straight only on average, broken at every scale. */
export function broken(from: Point, to: Point, random: () => number, { step = 5, wild = 0.16 }: { step?: number; wild?: number } = {}): Point[] {
  let way: Point[] = [from, to];
  for (let gap = Math.hypot(to[0] - from[0], to[1] - from[1]); gap > step; gap /= 2) {
    way = way.flatMap((p, i) => {
      const q = way[i + 1];
      if (!q) return [p];
      const off = (random() - 0.5) * 2 * wild;
      return [p, [(p[0] + q[0]) / 2 - (q[1] - p[1]) * off, (p[1] + q[1]) / 2 + (q[0] - p[0]) * off] as const];
    });
  }
  return way;
}
