"use client";
// The conductor: one line that runs through what happened. Everything inside marked `data-knot` is
// joined to it, and how its branch ends says how that went: "ok" is reached at full strength, "failed"
// breaks off short in the failure colour, "stale" carries nothing any more, "none" is a hairline, and
// down to one that is "running" the charge keeps coming. The line is as heavy as what hangs from it.
// Pointing at a row (or moving to it with the keyboard) sends the charge down to it; when one ends, it
// is struck once. `data-id` and `data-from` make a tree of it: a knot then hangs from another.
// It is drawn from where things really are, so it needs no layout of its own beyond room at the left.
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { cn } from "@/lib/ui/format";
import { broken, seeded, type Point } from "@/lib/ui/trace";

export type KnotState = "ok" | "failed" | "running" | "stale" | "none";

interface Knot {
  el: HTMLElement;
  state: KnotState;
  x: number;
  y: number;
  from: number;
  /** How many knots the way to it carries, itself included. */
  carries: number;
}
interface Drawn {
  height: number;
  knots: { state: KnotState; run: string; branch: string; loose: string; carries: number; way: string }[];
}

const line = (p: readonly Point[]) => `M${p.map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join("L")}`;
const tail = (p: readonly Point[]) => p.slice(1).map(([x, y]) => `L${x.toFixed(1)} ${y.toFixed(1)}`).join("");
/** A path's own randomness, from where in the list it is: the line keeps its shape as the page is used. */
const own = (i: number, part: number) => seeded(i * 7919 + part * 104729 + 13);

function draw(root: HTMLElement, trunk: number): { drawn: Drawn; els: HTMLElement[] } {
  const box = root.getBoundingClientRect();
  const els = [...root.querySelectorAll<HTMLElement>("[data-knot]")].filter((el) => el.offsetParent !== null && el.closest("[data-conductor]") === root); // one inside another keeps its own
  const at = new Map<string, number>();
  const knots = els.map((el, i): Knot => {
    const r = el.getBoundingClientRect();
    const first = parseFloat(getComputedStyle(el).lineHeight) || 24;
    if (el.dataset.id) at.set(el.dataset.id, i);
    return { el, state: (el.dataset.knot || "none") as KnotState, x: r.left - box.left - 9, y: r.top - box.top + parseFloat(getComputedStyle(el).paddingTop) + Math.min(r.height, first) / 2, from: at.get(el.dataset.from ?? "") ?? -1, carries: 1 };
  });
  for (let i = knots.length - 1; i >= 0; i--) if (knots[i]!.from >= 0) knots[knots[i]!.from]!.carries += knots[i]!.carries;
  // What still hangs from each point of the line, going down it.
  const left = new Map<number, number>();
  for (const k of knots) left.set(k.from, (left.get(k.from) ?? 0) + k.carries);
  const end = new Map<number, { p: Point; way: string }>();
  // Each knot's own end, and the way down to it, for those that hang from it.
  const ends: Point[] = [];
  const drawnWay: string[] = [];
  const drawn = knots.map((k, i) => {
    const top: Point = k.from < 0 ? [trunk, 0] : ends[k.from]!; // from where it got to
    const last = end.get(k.from) ?? { p: top, way: k.from < 0 ? line([top]) : drawnWay[k.from]! };
    // Down the line to just above it, then across to it.
    const reach = Math.min(16, Math.max(6, k.y - last.p[1] - 4));
    const leave: Point = [k.from < 0 ? trunk : top[0], Math.max(last.p[1] + 1, k.y - reach)];
    const down = broken(last.p, leave, own(i, 1), { step: 17, wild: Math.min(0.17, 9 / Math.max(20, leave[1] - last.p[1])) });
    const across = broken(leave, [k.x, k.y], own(i, 2), { step: 8, wild: 0.24 });
    const way = last.way + tail(down);
    end.set(k.from, { p: leave, way });
    const carries = left.get(k.from)!;
    left.set(k.from, carries - k.carries);
    // One that failed gives out part of the way, and what was left of it scatters.
    const stops = k.state === "failed" ? Math.max(2, Math.round(across.length * 0.62)) : across.length;
    const [ex, ey] = across[stops - 1]!;
    const loose = k.state === "failed" ? `M${ex.toFixed(1)} ${ey.toFixed(1)}l4 -3.4M${ex.toFixed(1)} ${ey.toFixed(1)}l2.2 4.6` : "";
    drawnWay[i] = way + tail(across.slice(0, stops));
    ends[i] = across[stops - 1]!;
    return { state: k.state, run: line(down), branch: line(across.slice(0, stops)), loose, carries, way: way + tail(across.slice(0, stops)) };
  });
  return { drawn: { height: box.height, knots: drawn }, els };
}

const TONE: Record<KnotState, string> = { ok: "text-fg", failed: "text-fail", running: "text-run", stale: "text-faint", none: "text-faint" };

export function Conductor({ children, className, trunk = 8 }: { children: React.ReactNode; className?: string; /** Where the line runs, from the left edge. */ trunk?: number }) {
  const root = useRef<HTMLDivElement>(null);
  const els = useRef<HTMLElement[]>([]);
  const were = useRef(new Map<HTMLElement, KnotState>());
  const frame = useRef(0);
  const [drawn, setDrawn] = useState<Drawn | null>(null);
  const [hot, setHot] = useState<number | null>(null);
  const [struck, setStruck] = useState<{ at: number; n: number } | null>(null);
  const [last, setLast] = useState<number | null>(null); // what the charge is dying away from

  const look = useCallback(() => {
    cancelAnimationFrame(frame.current);
    frame.current = requestAnimationFrame(() => {
      if (!root.current) return;
      const now = draw(root.current, trunk);
      els.current = now.els;
      now.els.forEach((el, i) => {
        const state = now.drawn.knots[i]!.state;
        if (were.current.get(el) === "running" && (state === "ok" || state === "failed")) setStruck((s) => ({ at: i, n: (s?.n ?? 0) + 1 }));
        were.current.set(el, state);
      });
      setDrawn((d) => (JSON.stringify(d) === JSON.stringify(now.drawn) ? d : now.drawn));
    });
  }, [trunk]);
  useLayoutEffect(look); // every time what is inside is drawn again
  useEffect(() => {
    const el = root.current!;
    const sized = new ResizeObserver(look);
    sized.observe(el);
    const told = new MutationObserver(look);
    told.observe(el, { subtree: true, attributes: true, attributeFilter: ["data-knot"] });
    void document.fonts.ready.then(look);
    return () => (sized.disconnect(), told.disconnect(), cancelAnimationFrame(frame.current));
  }, [look]);

  const point = (target: EventTarget | null) => {
    const row = (target as Element | null)?.closest?.("[data-row]");
    const i = row ? els.current.findIndex((el) => row === el || row.contains(el)) : -1;
    const next = i < 0 ? null : i;
    if (next === hot) return;
    if (hot !== null) setLast(hot);
    setHot(next);
  };

  return (
    <div ref={root} data-conductor className={cn("relative", className)} onPointerOver={(e) => e.pointerType === "mouse" && point(e.target)} onPointerDown={(e) => point(e.target)} onPointerLeave={() => point(null)} onFocus={(e) => e.target.matches(":focus-visible") && point(e.target)} onBlur={() => point(null)}>
      {drawn && drawn.knots.length > 0 && (
        <svg aria-hidden className="pointer-events-none absolute left-0 top-0 overflow-visible" width="1" height={drawn.height} fill="none" stroke="currentColor" strokeLinejoin="miter" strokeMiterlimit="8">
          {drawn.knots.map((k, i) => (
            <path key={i} d={k.run} className="text-muted" strokeWidth={0.8 + Math.min(1.1, Math.sqrt(k.carries) * 0.3)} />
          ))}
          {last !== null && last !== hot && drawn.knots[last] && <path key={`away-${last}`} d={drawn.knots[last].way} className="conductor-away text-fg" strokeWidth="2.2" />}
          {hot !== null && drawn.knots[hot] && <path key={`hot-${hot}`} d={drawn.knots[hot].way} pathLength={1} className="conductor-hot text-fg" strokeWidth="2.2" />}
          {drawn.knots.map((k, i) => (
            <g key={i} className={TONE[k.state]}>
              <path d={k.branch} strokeWidth={k.state === "none" || k.state === "stale" ? 1 : 1.9} strokeDasharray={k.state === "stale" ? "4 4" : undefined} />
              {k.loose && <path d={k.loose} strokeWidth="1.1" />}
              {k.state === "running" && <path d={k.way} pathLength={1} className="conductor-live" strokeWidth="2.6" />}
            </g>
          ))}
          {struck && drawn.knots[struck.at] && <path key={`struck-${struck.n}`} d={drawn.knots[struck.at]!.way} className={cn("conductor-struck", TONE[drawn.knots[struck.at]!.state])} strokeWidth="3" />}
        </svg>
      )}
      {children}
    </div>
  );
}
