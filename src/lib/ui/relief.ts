// The picture on the front page: what a small neural network knows, struck in metal.
//
// The network tells two spirals of points apart (scripts/relief/train.py; the example note runs the same
// experiment). Its answer over the plane is the height: high where it is sure of one spiral, low where it is
// sure of the other, and sloped only along the edge between them. The units are ReLUs, so the answer is made
// of flat pieces, and each piece is worked out exactly (no pixels, no curves, nothing drawn by hand).
// One light falls on it. Where the metal is flat it is the page itself.
// Pure numbers: used by the page (components/app/relief.tsx) and by scripts/relief/still.mjs.

/** One kept training step: how far, how many of the 1,000 unseen points it gets right, and its weights. */
export type Step = { step: number; right: number; net: Net };
/** Three layers of ReLU units, each unit's incoming weights and then its bias; `last` reads them out. */
export type Net = { width: number; layers: Float64Array[]; last: Float64Array };
/** Flat pieces of the slope: corners in `xy` from `start[i]` to `start[i + 1]`, and each piece's slope. */
export type Facets = { count: number; start: number[]; xy: number[]; gx: number[]; gy: number[] };
export type Box = { left: number; top: number; right: number; bottom: number };
export type Metal = "iron" | "frost";

/** The answer at which the network counts as sure: from there on the metal is flat. */
const SURE = 8;
/** How high the relief stands, for a coil of radius 1. */
const HEIGHT = 0.03;
/** How far above the coil's middle the edge runs out to the left, for a coil of radius 1 (measured by a test). */
export const EDGE = -0.08;

/** Reads the run written by scripts/relief/train.py. */
export function readRun(data: ArrayBuffer): Step[] {
  const v = new DataView(data);
  const count = v.getUint16(0, true);
  const width = v.getUint16(2, true);
  let at = 4;
  return Array.from({ length: count }, () => {
    const step = v.getUint16(at, true);
    const right = v.getUint16(at + 2, true) / 1000;
    at += 4;
    const layers = [2, width, width].map((inputs) => {
      const w = Float64Array.from({ length: width * (inputs + 1) }, (_, i) => v.getInt8(at + i) / 127);
      at += w.length;
      return w;
    });
    const last = Float64Array.from({ length: width + 1 }, (_, i) => v.getFloat32(at + 4 * i, true));
    at += 4 * last.length;
    return { step, right, net: { width, layers, last } };
  });
}

/** A network between two kept steps. */
export function between(a: Net, b: Net, t: number): Net {
  if (t <= 0) return a;
  if (t >= 1) return b;
  const mix = (p: Float64Array, q: Float64Array) => p.map((x, i) => x + (q[i]! - x) * t);
  return { width: a.width, layers: a.layers.map((l, i) => mix(l, b.layers[i]!)), last: mix(a.last, b.last) };
}

/** The network's answer at one point. */
export function answer(net: Net, x: number, y: number): number {
  let from = [x, y];
  for (const layer of net.layers) {
    const row = from.length + 1;
    from = Array.from({ length: net.width }, (_, u) => Math.max(0, from.reduce((s, h, i) => s + h * layer[u * row + i]!, layer[u * row + row - 1]!)));
  }
  return from.reduce((s, h, i) => s + h * net.last[i]!, net.last[net.width]!);
}

type Corners = number[];

/** Cuts a convex shape along ax + by + c = 0 into its low and high side (null: nothing there). */
function cut(shape: Corners, a: number, b: number, c: number): [low: Corners | null, high: Corners | null] {
  const n = shape.length;
  let low = false;
  let high = false;
  for (let i = 0; i < n; i += 2) {
    const d = a * shape[i]! + b * shape[i + 1]! + c;
    if (d < -1e-9) low = true;
    else if (d > 1e-9) high = true;
  }
  if (!low) return [null, shape];
  if (!high) return [shape, null];
  const under: Corners = [];
  const over: Corners = [];
  let x = shape[n - 2]!;
  let y = shape[n - 1]!;
  let d = a * x + b * y + c;
  for (let i = 0; i < n; i += 2) {
    const X = shape[i]!;
    const Y = shape[i + 1]!;
    const D = a * X + b * Y + c;
    if ((d < 0 && D > 0) || (d > 0 && D < 0)) {
      const t = d / (d - D);
      const px = x + t * (X - x);
      const py = y + t * (Y - y);
      under.push(px, py);
      over.push(px, py);
    }
    if (D <= 0) under.push(X, Y);
    if (D >= 0) over.push(X, Y);
    x = X;
    y = Y;
    d = D;
  }
  return [under, over];
}

/** Every flat piece of the slope inside `box`. A layer at a time, each unit's crease cuts the pieces it crosses. */
export function facets(net: Net, box: Box): Facets {
  const out: Facets = { count: 0, start: [0], xy: [], gx: [], gy: [] };
  const { width, layers, last } = net;

  const emit = (shape: Corners, gx: number, gy: number, c: number) => {
    const [, high] = cut(shape, gx, gy, c + SURE);
    const slope = high && cut(high, gx, gy, c - SURE)[0];
    if (!slope || slope.length < 6) return;
    for (const v of slope) out.xy.push(v);
    out.gx.push(gx / SURE);
    out.gy.push(gy / SURE);
    out.start.push(out.xy.length);
    out.count++;
  };

  /** `from`: what the layer below says across this shape, as a·x + b·y + c for each unit; `on`: the units that say anything. */
  const visit = (shape: Corners, depth: number, from: Float64Array, on: number[]) => {
    if (depth === layers.length) {
      let gx = 0;
      let gy = 0;
      let c = last[width]!;
      for (const i of on) {
        const w = last[i]!;
        gx += w * from[3 * i]!;
        gy += w * from[3 * i + 1]!;
        c += w * from[3 * i + 2]!;
      }
      return emit(shape, gx, gy, c);
    }
    const layer = layers[depth]!;
    const row = layer.length / width;
    const says = new Float64Array(3 * width);
    for (let u = 0; u < width; u++) {
      let gx = 0;
      let gy = 0;
      let c = layer[u * row + row - 1]!;
      for (const i of on) {
        const w = layer[u * row + i]!;
        gx += w * from[3 * i]!;
        gy += w * from[3 * i + 1]!;
        c += w * from[3 * i + 2]!;
      }
      says[3 * u] = gx;
      says[3 * u + 1] = gy;
      says[3 * u + 2] = c;
    }
    let pieces: { shape: Corners; on: number[] }[] = [{ shape, on: [] }];
    for (let u = 0; u < width; u++) {
      const next: typeof pieces = [];
      for (const p of pieces) {
        const [low, high] = cut(p.shape, says[3 * u]!, says[3 * u + 1]!, says[3 * u + 2]!);
        if (low && high) next.push({ shape: low, on: p.on.slice() });
        if (high) {
          p.on.push(u);
          next.push({ shape: high, on: p.on });
        } else if (low) next.push(p);
      }
      pieces = next;
    }
    for (const p of pieces) visit(p.shape, depth + 1, says, p.on);
  };

  const { left, top, right, bottom } = box;
  visit([left, top, right, top, right, bottom, left, bottom], 0, Float64Array.of(1, 0, 0, 0, 1, 0), [0, 1]);
  return out;
}

type Rgb = readonly [number, number, number];
const linear = (hex: string): Rgb => [1, 3, 5].map((i) => (parseInt(hex.slice(i, i + 2), 16) / 255) ** 2.2) as unknown as Rgb;

/** A light: its half-way direction to the eye, how tight it shines, how strong it is. */
type Light = { x: number; y: number; z: number; tight: number; strong: number };
const light = (x: number, y: number, z: number, tight: number, strong: number): Light => {
  const l = Math.hypot(x, y, z);
  const h = Math.hypot(x / l, y / l, z / l + 1);
  return { x: x / l / h, y: y / l / h, z: (z / l + 1) / h, tight, strong };
};
/** From above on the left, with a little back from the right and from below. */
const LIGHTS = [light(-0.62, -0.66, 0.42, 28, 1), light(0.8, 0.55, 0.45, 40, 0.24), light(-0.55, 0.8, 0.45, 30, 0.13)];

/** How much light a slope sends to the eye: none where the metal is flat, 1 at most. */
export function shine(gx: number, gy: number): number {
  const x = -gx * HEIGHT;
  const y = -gy * HEIGHT;
  const n = Math.hypot(x, y, 1);
  let sum = 0;
  for (const l of LIGHTS) {
    const flat = l.z ** l.tight;
    sum += l.strong * Math.max(0, (Math.max(0, (x * l.x + y * l.y + l.z) / n) ** l.tight - flat) / (1 - flat));
  }
  return Math.min(1, sum);
}

const IRON = linear("#0b0d0f");
const STEEL = linear("#d3dce1");
const FROST = linear("#eef2f4");
/** The same metal set into a pale page: iron where it turns from the light, nearly the page where it faces it. */
const PALE = ([[0, "#2c353b"], [0.05, "#5a676f"], [0.16, "#8b98a0"], [0.4, "#b7c2c8"], [0.75, "#d8dfe3"], [1, "#fbfcfd"]] as const).map(([at, hex]) => ({ at, rgb: linear(hex) }));

/** A piece's colour, `#rrggbb`, from its slope. A slope of nothing is exactly the page's own colour. */
export function colour(metal: Metal, gx: number, gy: number): string {
  const steep = Math.hypot(gx, gy) * HEIGHT;
  const v = shine(gx, gy);
  let rgb: Rgb;
  if (metal === "iron") {
    const shade = 1 - Math.min(1, steep * 1.6) * 0.45;
    rgb = [0, 1, 2].map((i) => IRON[i]! * shade + v * 0.82 * STEEL[i]!) as unknown as Rgb;
  } else {
    let k = 1;
    while (k < PALE.length - 1 && v > PALE[k]!.at) k++;
    const a = PALE[k - 1]!;
    const b = PALE[k]!;
    const t = Math.min(1, Math.max(0, (v - a.at) / (b.at - a.at)));
    const m = Math.min(1, steep / 0.16);
    rgb = [0, 1, 2].map((i) => FROST[i]! * (1 - m) + (a.rgb[i]! + (b.rgb[i]! - a.rgb[i]!) * t) * m) as unknown as Rgb;
  }
  return "#" + rgb.map((c) => Math.round(Math.min(1, Math.max(0, c)) ** (1 / 2.2) * 255).toString(16).padStart(2, "0")).join("");
}
