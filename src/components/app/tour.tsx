"use client";
// The landing's tour: one experiment, from the question to what is kept, down one line (ui/conductor.tsx)
// and through the app's own parts. No pictures of the app: this is the app. The experiment is real
// (scripts/tour): four attempts at one file, their scores as it printed them, and the network's own
// answer over the plane at twelve points of its training, played back. Each part plays once when it is
// reached; without scripts, or with reduced motion, everything is simply there, finished.
import { useEffect, useRef, useState } from "react";
import { formatLogged } from "@/lib/run/logged";
import { cn } from "@/lib/ui/format";
import { PlanList, UserMessage } from "../notes/assistant-parts";
import { AttemptRow } from "../notes/attempt-tree";
import { RefereeReview } from "../notes/referee-card";
import { TerminalBlock } from "../notes/terminal";
import { Segmented } from "../ui";
import { Conductor, type KnotState } from "../ui/conductor";
import { NetFigure, type Recorded } from "./net-figure";

const TRIES = [
  { id: "1", from: null, title: "No hidden layer", said: "The simplest thing first: one straight line", score: 0.644, ok: false },
  { id: "2", from: "1", title: "One hidden layer of 8", said: "Added a layer", score: 0.741, ok: false },
  { id: "3", from: "2", title: "Three layers of 32", said: "Made it deeper. It stopped learning", score: 0.509, ok: false },
  { id: "4", from: "3", title: "Learning rate 0.01", said: "Same network, smaller steps", score: 0.997, ok: true },
] as const;

const PLAN = ["Write down what I expect", "Try the simplest model", "Change one thing at a time", "Test on points it never saw", "Write up what worked"];

/** Counts up once `el` is reached: null before that is known, 0 while it waits, then 1 to `most`, one every `ms`. */
function usePlay(most: number, ms: number): [React.RefObject<HTMLDivElement | null>, number] {
  const el = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState(most);
  useEffect(() => {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches || !el.current) return;
    // Already on screen (the page was opened part way down): leave it as it is.
    if (el.current.getBoundingClientRect().top < innerHeight * 0.6) return;
    setAt(0);
    let timer: ReturnType<typeof setInterval>;
    const seen = new IntersectionObserver(([e]) => {
      if (!e?.isIntersecting) return;
      seen.disconnect();
      setAt(1);
      timer = setInterval(() => setAt((n) => (n + 1 >= most ? (clearInterval(timer), most) : n + 1)), ms);
    }, { rootMargin: "0px 0px -30% 0px" });
    seen.observe(el.current);
    return () => (seen.disconnect(), clearInterval(timer));
  }, [most, ms]);
  return [el, at];
}

const state = (at: number, most: number): KnotState => (at === 0 ? "none" : at < most ? "running" : "ok");

function Part({ knot, title, text, children, wide }: { knot: KnotState; title: string; text: string; children?: React.ReactNode; wide?: boolean }) {
  return (
    <section data-row className={cn("grid gap-x-16 gap-y-9 py-14 lg:py-24", !wide && "lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]")}>
      <div className="lg:max-w-[34rem]">
        <h3 data-knot={knot} className="mighty text-[38px] leading-[0.98] lg:text-[64px]">{title}</h3>
        <p className="mt-5 max-w-[30rem] text-[16px] leading-relaxed text-muted lg:text-[17px]">{text}</p>
      </div>
      {children && <div className="min-w-0 self-end">{children}</div>}
    </section>
  );
}

export function Tour({ code }: { /** The part of the file that is shown, drawn on the server. */ code: React.ReactNode }) {
  const [ask, asked] = usePlay(PLAN.length + 1, 520);
  const [shell, typed] = usePlay(4, 620);
  const [tree, tried] = usePlay(TRIES.length + 1, 620);
  const [mark, marked] = usePlay(2, 900);
  return (
    <Conductor className="pl-9 lg:pl-20" trunk={10}>
      <Part knot={state(asked, PLAN.length + 1)} title="Ask it in your own words." text="Say what you want to find out. The Assistant plans it, writes the code, runs it and fixes what breaks. You see every step, and one Undo takes all of it back.">
        <div ref={ask} className="space-y-6">
          <UserMessage voice={false} text="Two spirals of points, wound around each other. Can a small network learn to tell them apart?" />
          <PlanList plan={{ steps: PLAN, done: Math.max(0, asked - 1) }} working={asked > 0 && asked <= PLAN.length} />
        </div>
      </Part>

      <Part knot={state(typed, 4)} title="It has a computer of its own." text="A Linux machine opens when the work needs one. It installs what is missing, runs the files and reads the errors. The terminal is yours too: type in it whenever you like.">
        <div ref={shell} className="min-h-44 space-y-4">
          {typed >= 1 && <TerminalBlock command="pip install numpy" output={typed >= 2 ? "Successfully installed numpy-2.5.5" : ""} live={typed === 1} />}
          {typed >= 3 && <TerminalBlock command="python train.py" output={typed >= 4 ? "right on 64.4% of 1,000 new points" : ""} live={typed === 3} />}
        </div>
      </Part>

      <Part knot={state(tried, TRIES.length + 1)} title="Wrong turns stay on the record." text="Each attempt changes one thing and is scored against the one before it. The ones that failed stay where they broke off, so nobody walks into them twice.">
        <div ref={tree}>
          <Conductor className="pl-9" trunk={9}>
            <ul>
              {TRIES.map((t, i) => {
                const before = i ? TRIES[i - 1]!.score : null;
                return (
                  <div key={t.id} className={cn("transition-opacity duration-500", tried <= i && "opacity-0")}>
                    <AttemptRow id={t.id} from={t.from} depth={i} title={t.title} said={t.said} outcome={tried <= i ? null : t.ok ? "success" : "failed"} score={t.score} by={before === null ? null : t.score - before} up />
                  </div>
                );
              })}
            </ul>
          </Conductor>
        </div>
      </Part>

      <Learning code={code} />

      <Part knot={state(marked, 2)} title="Then the Referee reads it." text="A second AI that did none of the work. It looks up the standard for this kind of result, checks yours against it, and sends it back when it falls short.">
        <div ref={mark} className={cn("transition-opacity duration-700", marked < 2 && "opacity-0")}>
          <RefereeReview
            view={{
              kind: "grade",
              score: 86,
              state: "accepted",
              parts: [],
              text: "Tested on points it never trained on, one change at a time, and the failures are reported. It is one random start, though. Run it from five before you rely on 99.7%.",
            }}
          />
        </div>
      </Part>
    </Conductor>
  );
}

/** The training itself: where the network draws the border between the two, from its first step to its last. */
function Learning({ code }: { code: React.ReactNode }) {
  const holder = useRef<HTMLDivElement>(null);
  const [data, setData] = useState<Recorded | null>(null);
  const [which, setWhich] = useState(3);
  const [at, setAt] = useState(1); // how far through the training, 0 to 1
  const [knot, setKnot] = useState<KnotState>("ok");
  const frame = useRef(0);

  useEffect(() => {
    const el = holder.current!;
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    let shown = false;
    let gone = false;
    let loaded = false;
    const play = () => {
      if (still || !shown || !loaded) return;
      setKnot("running");
      const from = performance.now();
      const tick = (now: number) => {
        const t = Math.min(1, (now - from) / 6500);
        setAt(t);
        if (t < 1) frame.current = requestAnimationFrame(tick);
        else setKnot("ok");
      };
      frame.current = requestAnimationFrame(tick);
    };
    if (!still) {
      setAt(0);
      setKnot("none");
    }
    // The recording is fetched when the page is near it.
    const near = new IntersectionObserver(([e]) => {
      if (!e?.isIntersecting) return;
      near.disconnect();
      void import("@/lib/tour/spirals.json").then((m) => !gone && (setData(m.default as unknown as Recorded), (loaded = true), play()));
    }, { rootMargin: "800px" });
    const seen = new IntersectionObserver(([e]) => {
      if (!e?.isIntersecting) return;
      seen.disconnect();
      shown = true;
      play();
    }, { rootMargin: "0px 0px -35% 0px" });
    near.observe(el);
    seen.observe(el);
    return () => ((gone = true), near.disconnect(), seen.disconnect(), cancelAnimationFrame(frame.current));
  }, []);

  const hold = () => (cancelAnimationFrame(frame.current), setKnot("ok"));
  const run = data?.attempts[which];
  const i = run ? Math.min(run.seen.length - 1, Math.round((which === 3 ? step(data, at) : 1200) / 15)) : 0;
  return (
    <Part wide knot={knot} title="Watch it work it out." text="Python runs right in your browser. Bigger jobs go to a server, with a GPU when they need one, and keep going after you close the tab. Numbers and figures are drawn while it runs, and the exact code is kept with them.">
      <div ref={holder} className="mt-4 grid gap-x-16 gap-y-10 lg:grid-cols-[minmax(0,6fr)_minmax(0,5fr)]">
        <div className="min-w-0">
          <NetFigure data={data} which={which} at={which === 3 ? at : 1} />
          <label className={cn("mt-4 block", which !== 3 && "invisible")}>
            <span className="sr-only">Step of the training</span>
            <input type="range" min={0} max={1} step={0.001} value={at} onPointerDown={hold} onKeyDown={hold} onChange={(e) => setAt(Number(e.target.value))} className="charge-range w-full" style={{ ["--at" as string]: `${at * 100}%` }} />
          </label>
          <p className="mt-2 max-w-[34rem] text-[13px] leading-relaxed text-faint">Dots and rings are the two spirals. The bright line is where the network puts the border between them. Drag to go back through its training.</p>
        </div>
        <div className="flex min-w-0 flex-col justify-between gap-8">
          <div>
            <p className="font-mono text-xs text-muted">
              {which === 3 ? `step ${data ? Math.round(step(data, at)) : 1200} of 1200` : "after 1200 steps"}
            </p>
            <p className="mighty mt-2 text-[72px] leading-none tabular-nums lg:text-[112px]">{run ? formatLogged(run.seen[i]!) : "0.997"}</p>
            <p className="mt-2 text-sm text-muted">right, on 1,000 points it never trained on</p>
            <Segmented label="Attempt" className="mt-6" options={TRIES.map((t, n) => ({ value: n, label: `Attempt ${n + 1}`, name: t.title }))} value={which} onChange={(n) => (hold(), setAt(1), setWhich(n))} />
          </div>
          <div className="min-w-0">{code}</div>
        </div>
      </div>
    </Part>
  );
}

/** The step of the training at `at`: the recorded points are close together early on, when most happens. */
function step(data: Recorded, at: number): number {
  const p = at * (data.snaps.length - 1);
  const i = Math.min(data.snaps.length - 2, Math.floor(p));
  return data.snaps[i]! + (data.snaps[i + 1]! - data.snaps[i]!) * (p - i);
}
