"use client";
// The front page's picture (lib/ui/relief.ts): a network's training run, drawn as metal behind the page's
// first screen. It plays once when the page opens and then keeps still; the slider goes back through it.
import { createContext, useCallback, useContext, useEffect, useId, useMemo, useRef, useState } from "react";
import { between, colour, EDGE, facets, readRun, type Metal, type Step } from "@/lib/ui/relief";
import { cn } from "@/lib/ui/format";

const RUN = "/relief.bin";
/** How long the run plays, in ms. */
const PLAY = 3600;

type Run = { steps: Step[] | null; at: number; show: (at: number) => void };
const RunContext = createContext<Run>({ steps: null, at: 0, show: () => {} });

/** The first screen: whatever is in it, over the metal. Where the coil goes is the place of its <ReliefPlace>. */
export function ReliefStage({ children, className }: { children: React.ReactNode; className?: string }) {
  const stage = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [steps, setSteps] = useState<Step[] | null>(null);
  const [at, setAt] = useState(0);
  const go = useRef<(at: number) => void>(() => {});

  useEffect(() => {
    const box = stage.current!;
    const sheet = canvas.current!;
    const pen = sheet.getContext("2d");
    if (!pen) return;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let run: Step[] = [];
    let shown = 0;
    let frame = 0;
    let gone = false;

    const paint = () => {
      const place = box.querySelector<HTMLElement>("[data-relief]")?.getBoundingClientRect();
      if (!run.length || !place) return;
      const all = box.getBoundingClientRect();
      const dense = Math.min(2, window.devicePixelRatio || 1);
      const w = Math.round(all.width * dense);
      const h = Math.round(all.height * dense);
      if (sheet.width !== w || sheet.height !== h) Object.assign(sheet, { width: w, height: h });
      const r = place.height;
      const x = place.left - all.left;
      const y = place.top - all.top - EDGE * r;
      const metal: Metal = document.documentElement.classList.contains("light") ? "frost" : "iron";
      const k = Math.min(run.length - 1, Math.floor(shown));
      const net = between(run[k]!.net, run[Math.min(run.length - 1, k + 1)]!.net, shown - k);
      const f = facets(net, { left: -x / r - 0.02, top: -y / r - 0.02, right: (all.width - x) / r + 0.02, bottom: (all.height - y) / r + 0.02 });
      pen.setTransform(dense, 0, 0, dense, 0, 0);
      pen.clearRect(0, 0, all.width, all.height);
      pen.lineWidth = 0.6; // a hair of each piece's own colour closes the seams between them
      pen.lineJoin = "round";
      for (let i = 0; i < f.count; i++) {
        pen.beginPath();
        for (let c = f.start[i]!; c < f.start[i + 1]!; c += 2) pen.lineTo(x + r * f.xy[c]!, y + r * f.xy[c + 1]!);
        pen.closePath();
        pen.fillStyle = pen.strokeStyle = colour(metal, f.gx[i]!, f.gy[i]!);
        pen.fill();
        pen.stroke();
      }
    };

    const put = (next: number) => {
      shown = next;
      paint();
      setAt(Math.round(next));
    };

    const play = () => {
      const from = performance.now();
      const last = run.length - 1;
      const step = (now: number) => {
        const u = Math.min(1, Math.max(0, now - from) / PLAY);
        put(last * (1 - (1 - u) ** 1.5));
        if (u < 1) frame = requestAnimationFrame(step);
      };
      frame = requestAnimationFrame(step);
    };

    go.current = (to) => {
      cancelAnimationFrame(frame);
      if (still) return put(to);
      let before = performance.now();
      const step = (now: number) => {
        const left = to - shown;
        if (Math.abs(left) < 0.02) return put(to);
        put(shown + left * (1 - Math.exp(-(now - before) / 70)));
        before = now;
        frame = requestAnimationFrame(step);
      };
      frame = requestAnimationFrame(step);
    };

    void fetch(RUN)
      .then((res) => (res.ok ? res.arrayBuffer() : Promise.reject(new Error(String(res.status)))))
      .then((data) => {
        if (gone) return;
        run = readRun(data);
        setSteps(run);
        if (still) put(run.length - 1);
        else play();
      })
      .catch((e: unknown) => console.warn("[pervestiga] the front page's picture didn't load", e));

    // The picture follows the page's size and its theme.
    const size = new ResizeObserver(paint);
    size.observe(box);
    const theme = new MutationObserver(paint);
    theme.observe(document.documentElement, { attributeFilter: ["class"] });
    return () => {
      gone = true;
      cancelAnimationFrame(frame);
      size.disconnect();
      theme.disconnect();
    };
  }, []);

  const show = useCallback((to: number) => go.current(to), []);
  const run = useMemo(() => ({ steps, at, show }), [steps, at, show]);
  return (
    <RunContext value={run}>
      <link rel="preload" href={RUN} as="fetch" crossOrigin="anonymous" />
      <div ref={stage} className={cn("relative isolate overflow-x-clip", className)}>
        <canvas ref={canvas} aria-hidden className="pointer-events-none absolute inset-0 -z-10 size-full [mask-image:linear-gradient(#000_82%,transparent)]" />
        {children}
      </div>
    </RunContext>
  );
}

/** Marks where the coil goes: its middle, the height its edge runs out at, and (as this mark's own height) its radius. */
export function ReliefPlace({ className }: { className?: string }) {
  return <i data-relief aria-hidden className={cn("absolute w-0", className)} />;
}

/** What the picture is, and the slider through its run. */
export function ReliefRun({ className }: { className?: string }) {
  const { steps, at, show } = useContext(RunContext);
  const [to, setTo] = useState<number | null>(null);
  const id = useId();
  const last = steps ? steps.length - 1 : 1;
  const now = steps?.[at];
  const step = (now?.step ?? 0).toLocaleString("en");
  const right = `${((now?.right ?? 0) * 100).toFixed(1)}%`;
  return (
    <div className={className}>
      <p id={id} className="text-[13px] leading-relaxed text-muted">
        A neural network learning to tell two spirals apart. The metal is flat where it is sure, and slopes where it isn’t.
      </p>
      <input
        type="range"
        min={0}
        max={last}
        value={to ?? (steps ? at : 0)}
        disabled={!steps}
        onChange={(e) => {
          setTo(Number(e.target.value));
          show(Number(e.target.value));
        }}
        aria-label="Training step"
        aria-describedby={id}
        aria-valuetext={`Step ${step}, ${right} right`}
        className="slide mt-1 w-full"
        style={{ "--at": `${((to ?? at) / last) * 100}%` } as React.CSSProperties}
      />
      <p className="flex justify-between gap-4 text-[13px] tabular-nums text-muted">
        <span>
          Step <span className="text-fg">{step}</span>
        </span>
        <span>
          <span className="text-fg">{right}</span> right on points it never saw
        </span>
      </p>
    </div>
  );
}
