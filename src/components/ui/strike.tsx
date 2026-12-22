"use client";
// A strike: the figure lightning leaves, grown around the words (lib/ui/trace.ts), lit by storm.tsx.
import { useCallback } from "react";
import { grow } from "@/lib/ui/trace";
import { Storm, type Box, type Ground } from "./storm";

/** How a figure is spread: most of the charge near where it strikes, less further off, none under the words. */
export function groundOf(width: number, height: number, root: readonly [number, number], boxes: readonly Box[], spread: number) {
  return (x: number, y: number): number => {
    let clear = Infinity;
    for (const [l, t, r, b] of boxes) {
      const d = Math.hypot(Math.max(l - x, 0, x - r), Math.max(t - y, 0, y - b));
      if (d <= 0) return 0;
      clear = Math.min(clear, d);
    }
    const edge = Math.min(x + 40, width - x + 40, height - y) / 50;
    return Math.max(1e-6, Math.min(1, clear / 70) * Math.min(1, Math.max(0, edge)) * Math.exp(-Math.hypot(x - root[0], y - root[1]) / spread));
  };
}

/** The place nearest to the one asked for where it can come down: nothing insulated in the way for the first stretch. */
export function clearing(width: number, want: number, boxes: readonly Box[]): number {
  const free = (x: number) => !boxes.some(([l, t, r]) => t < 90 && x > l - 12 && x < r + 12);
  for (let off = 0; off < width; off += 8) for (const x of [want - off, want + off]) if (x > 4 && x < width - 4 && free(x)) return x;
  return want;
}

export function Strike({ at = 0.82, density = 1, spread = 0.36, seed = 7, strikes, rest, className }: {
  /** Where along the top edge it comes down, 0 to 1. */
  at?: number;
  density?: number;
  /** How far it reaches, against the section's longer side. */
  spread?: number;
  seed?: number;
  strikes?: boolean;
  rest?: number;
  className?: string;
}) {
  const figure = useCallback(
    ({ width, height, boxes, where, turn }: Ground) => {
      const root = [clearing(width, width * (where ?? at), boxes), 1] as const;
      const far = Math.max(width, height) * spread;
      return grow({ width, height, root, charge: Math.min(7000, Math.round((Math.min(width * height, far * far * 5) / 150) * density)), holds: groundOf(width, height, root, boxes, far), reach: 130, step: 4, seed: seed + turn });
    },
    [at, density, spread, seed],
  );
  return <Storm figure={figure} strikes={strikes} rest={rest} className={className} />;
}
