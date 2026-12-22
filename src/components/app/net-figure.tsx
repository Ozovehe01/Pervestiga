"use client";
// The landing's figure, drawn from the recorded network (lib/tour/spirals.json), not from a picture: its
// answer at each point of a grid, between two recorded steps, and the border where it can't decide.
import { useEffect, useRef } from "react";

export interface Recorded {
  /** Answers are given on a grid of this many points each way. */
  grid: number;
  /** The steps they were recorded at. */
  snaps: number[];
  points: [number, number, number][];
  /** `seen`: the score on new points every 15 steps. `fields`: the answers, one hex digit each, 0 to f. */
  attempts: { sizes: number[]; lr: number; accuracy: number; said: string; loss: number[]; seen: number[]; fields: string[] }[];
}

const REACH = 1.12; // the plane shown, from -REACH to REACH
const SIDE = 330; // drawn this fine, and scaled to its place

export function NetFigure({ data, which, at }: { data: Recorded | null; which: number; at: number }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const last = useRef({ data, which, at });
  last.current = { data, which, at };
  useEffect(() => {
    draw(canvas.current!, last.current);
  }, [data, which, at]);
  useEffect(() => {
    const again = () => draw(canvas.current!, last.current);
    const theme = new MutationObserver(again);
    theme.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    const sized = new ResizeObserver(again);
    sized.observe(canvas.current!);
    return () => (theme.disconnect(), sized.disconnect());
  }, []);
  return <canvas ref={canvas} role="img" aria-label="Two spirals of points, and the border the network draws between them" className="aspect-square w-full max-w-[640px]" />;
}

type Rgb = [number, number, number];
const rgb = (hex: string): Rgb => {
  const n = parseInt(hex.trim().slice(1), 16);
  return [n >> 16, (n >> 8) & 255, n & 255];
};

function draw(c: HTMLCanvasElement, { data, which, at }: { data: Recorded | null; which: number; at: number }) {
  const g = c.getContext("2d");
  const wide = c.clientWidth;
  if (!g || !data || !wide) return;
  const scale = Math.min(2, devicePixelRatio || 1);
  if (c.width !== Math.round(wide * scale)) c.width = c.height = Math.round(wide * scale);
  const css = getComputedStyle(c);
  const [bg, one, fg] = ["--bg", "--line", "--fg"].map((n) => rgb(css.getPropertyValue(n))) as [Rgb, Rgb, Rgb];
  const { fields } = data.attempts[which]!;
  const p = Math.min(1, Math.max(0, at)) * (fields.length - 1);
  const a = Math.min(fields.length - 1, Math.floor(p));
  const b = Math.min(fields.length - 1, a + 1);
  const n = data.grid;
  const field = new Float32Array(n * n);
  for (let i = 0; i < n * n; i++) field[i] = (parseInt(fields[a]![i]!, 16) * (1 - (p - a)) + parseInt(fields[b]![i]!, 16) * (p - a)) / 15;

  const small = new OffscreenCanvas(SIDE, SIDE);
  const s = small.getContext("2d")!;
  const img = s.createImageData(SIDE, SIDE);
  const value = (x: number, y: number) => {
    const i = Math.min(n - 2, Math.floor(x)), j = Math.min(n - 2, Math.floor(y));
    const u = x - i, v = y - j;
    const k = j * n + i;
    return (field[k]! * (1 - u) + field[k + 1]! * u) * (1 - v) + (field[k + n]! * (1 - u) + field[k + n + 1]! * u) * v;
  };
  const per = (n - 1) / (SIDE - 1);
  for (let y = 0; y < SIDE; y++) {
    for (let x = 0; x < SIDE; x++) {
      const gx = x * per, gy = (SIDE - 1 - y) * per;
      const v = value(gx, gy);
      // How far the border is, in pixels: the answer's distance from a half over how fast it changes there.
      const dx = value(Math.min(n - 1, gx + 0.35), gy) - value(Math.max(0, gx - 0.35), gy);
      const dy = value(gx, Math.min(n - 1, gy + 0.35)) - value(gx, Math.max(0, gy - 0.35));
      const slope = Math.hypot(dx, dy) / 0.7;
      const off = Math.abs(v - 0.5) / Math.max(slope, 0.012) / per;
      const edge = Math.min(1, slope * 14) * Math.max(0, 1 - off / 1.7);
      const near = Math.min(1, slope * 14) * Math.exp(-off / 7) * 0.22;
      const side = Math.min(1, Math.max(0, (v - 0.5) * 3 + 0.5));
      const lit = Math.min(1, edge + near);
      const o = (y * SIDE + x) * 4;
      for (let ch = 0; ch < 3; ch++) img.data[o + ch] = (bg[ch]! * (1 - side) + one[ch]! * side) * (1 - lit) + fg[ch]! * lit;
      // Past the points there is nothing to say: it gives out.
      const out = Math.hypot(x / (SIDE - 1) - 0.5, y / (SIDE - 1) - 0.5) * 2;
      img.data[o + 3] = 255 * Math.min(1, Math.max(0, (1 - out) / 0.09));
    }
  }
  s.putImageData(img, 0, 0);
  const size = c.width;
  g.imageSmoothingQuality = "high";
  g.clearRect(0, 0, size, size);
  g.drawImage(small, 0, 0, size, size);
  g.strokeStyle = g.fillStyle = css.getPropertyValue("--muted");
  g.lineWidth = 1.3 * scale;
  const r = Math.max(2.1, wide / 220) * scale;
  for (const [x, y, side] of data.points) {
    g.beginPath();
    g.arc(((x + REACH) / (2 * REACH)) * size, ((REACH - y) / (2 * REACH)) * size, side ? r : r * 0.95, 0, 7);
    if (side) g.fill();
    else g.stroke();
  }
}
