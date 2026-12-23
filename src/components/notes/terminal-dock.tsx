"use client";
// The note's terminal, under its cells: a dock along the bottom of the page that the note scrolls above.
// Each tab is a shell of its own; the first is the Assistant's too. What it knows: lib/run/terminal.ts. The Android app's is ui/Terminal.kt.
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { commandShown } from "@/lib/ai/github";
import { machineHere } from "@/lib/machine-client";
import { cells, type ScreenLine, type TextStyle } from "@/lib/run/screen";
import { asksSecret, type Block, edited, going, HELD, isHandBack, keyBytes, placeName, retyped, signInOf, tabName, type Terminal, Terminals, unfinished } from "@/lib/run/terminal";
import { cn } from "@/lib/ui/format";
import { MOST, useDrawer } from "@/lib/ui/use-drawer";
import { useKeyboardInset } from "@/lib/ui/use-keyboard-inset";
import { drawn, legible, signs } from "@/lib/run/legible";
import { usePan } from "@/lib/ui/use-pan";
import { userMessage } from "@/lib/ui/user-message";
import { Unreached } from "@/lib/ai/machine";
import { Arc, IconChevron, IconPlus, IconX, Notice } from "../ui";

/** The bar to pull, the tabs, and the space under the text. */
const BARS = 20 + 44 + 8;
/** Lines of one command shown until all are asked for. */
const SHOWN = 400;
const BAR = "min-h-11 shrink-0 rounded-md px-2 text-[13px] text-muted outline-none transition-colors hover:text-fg focus-visible:ring-2 focus-visible:ring-fg/40";

/** The keys a phone's keyboard doesn't have, all in view, the arrows as they lie on a real one; and the rarer ones, with the marks it hides. */
const KEYS = ["esc", "ctrl", "alt", "shift", "home", "↑", "end", "pgup", "tab", "^C", "/", "more", "←", "↓", "→", "pgdn"] as const;
const MORE = ["|", "-", "~", "_", "$", "&", ">", "<", "*", "'", '"', "`", "\\", "=", ":", ";", "{", "}", "[", "]", "del", "ins", "F1", "F2", "F3", "F4", "F5", "F6", "F7", "F8", "F9", "F10", "F11", "F12"] as const;
/** The height of the two rows of keys. */
const KEYS_TALL = 81;
type Key = { key: string; ctrlKey?: boolean; altKey?: boolean; shiftKey?: boolean };
const NAMED: Record<string, Key> = { esc: { key: "Escape" }, tab: { key: "Tab" }, "^C": { key: "c", ctrlKey: true }, "↑": { key: "ArrowUp" }, "↓": { key: "ArrowDown" }, "←": { key: "ArrowLeft" }, "→": { key: "ArrowRight" }, home: { key: "Home" }, end: { key: "End" }, pgup: { key: "PageUp" }, pgdn: { key: "PageDown" }, del: { key: "Delete" }, ins: { key: "Insert" }, ...Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`F${i + 1}`, { key: `F${i + 1}` }])) };
const SPOKEN: Record<string, string> = { "↑": "Up", "↓": "Down", "←": "Left", "→": "Right", "^C": "Control C", esc: "Escape", pgup: "Page up", pgdn: "Page down", del: "Delete", ins: "Insert", more: "More keys" };
/** Held down, these go on. */
const REPEATS = new Set(["↑", "↓", "←", "→", "pgup", "pgdn", "del"]);
/** A key held for the next one (tapped), or for all until it is tapped again (tapped twice). */
type Held = { ctrl?: "next" | "all"; alt?: "next" | "all"; shift?: "next" | "all" };

export function TerminalDock({ under, noteId, working, given, onTaken, onClose }: { /** What it opens under: it, and the cells above it, stay in view. */ under: React.RefObject<HTMLElement | null>; noteId: string; /** The Assistant is at work: its commands show as they come. */ working: boolean; /** A command from a cell, to run as soon as the terminal is there. */ given: string | null; onTaken: () => void; onClose: () => void }) {
  const machine = useMemo(() => machineHere(noteId), [noteId]);
  const tabs = useMemo(() => new Terminals(machine), [machine]);
  useSyncExternalStore(tabs.subscribe, () => tabs.version, () => 0);
  const t = tabs.on;
  /** The tab asked to close while something runs in it. */
  const [leaving, setLeaving] = useState<Terminal | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const field = useRef<HTMLTextAreaElement>(null);

  const look = useCallback(() => tabs.look().then(() => setProblem(null), (e: unknown) => {
    if ((e as Error)?.name === "AbortError") return;
    // A program that goes on says so itself, and is found again.
    if (e instanceof Unreached) setProblem(tabs.all.some((o) => o.blocks.some(going)) ? null : e.message);
    else setProblem(userMessage(e));
  }).finally(() => setReady(true)), [tabs]);
  useEffect(() => {
    void look();
    const back = () => void (document.visibilityState === "visible" && look());
    document.addEventListener("visibilitychange", back);
    window.addEventListener("online", back);
    return () => {
      document.removeEventListener("visibilitychange", back);
      window.removeEventListener("online", back);
      tabs.leave();
    };
  }, [tabs, look]);
  useEffect(() => {
    if (!working) return;
    const every = setInterval(() => void look(), 3_000);
    return () => {
      clearInterval(every);
      void look();
    };
  }, [working, look]);
  useEffect(() => {
    if (!given || !ready) return;
    onTaken();
    if (tabs.on.live) tabs.open();
    tabs.on.run(given);
  }, [given, ready, onTaken, tabs]);

  const { live } = t;
  const whole = !!live?.screen.whole;
  const inset = useKeyboardInset();
  const [mine, setMine] = useState(false);
  const touch = useTouch();
  const screen = useRef({ width: 0, height: 0 });
  /** The height of the window without a keyboard, as far as it has been seen. */
  const [without, setWithout] = useState(0);
  const size = useDrawer({ key: "pervestiga-terminal-height", first: 0.45, least: 0.2, onClose, whole: whole && touch, room: () => Math.max(window.innerHeight, screen.current.height) });
  useOnKeyboard(touch);
  const lifted = mine ? inset : 0;

  // The page keeps room for it, so all of the note can scroll above it.
  const dock = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const root = document.documentElement;
    const el = dock.current;
    if (!el) return;
    const say = () => root.style.setProperty("--dock", `${Math.round(el.getBoundingClientRect().height)}px`);
    const seen = new ResizeObserver(say);
    seen.observe(el);
    say();
    root.classList.add("terminal-open");
    const from = under.current?.getBoundingClientRect();
    const top = el.getBoundingClientRect().top;
    if (from && from.top < window.innerHeight && from.bottom > top - 8) window.scrollBy({ top: from.bottom - top + 8 });
    return () => {
      seen.disconnect();
      root.classList.remove("terminal-open");
      root.style.removeProperty("--dock");
    };
  }, [under]);

  // Programs draw again from nothing whenever they are told of another size, which shows. So on a phone the
  // terminal keeps the size it has at full height: the keyboard, or a drawer at half height, only covers a part
  // of it. Elsewhere it is as tall as the drawer is made.
  const log = useRef<HTMLDivElement>(null);
  const letter = useRef<HTMLSpanElement>(null);
  const least = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const [el, around] = [log.current, dock.current];
    if (!el || !around) return;
    const measure = () => {
      const one = letter.current?.getBoundingClientRect();
      if (!one?.width || !el.clientWidth) return;
      const pad = parseFloat(getComputedStyle(el).paddingLeft) * 2;
      const width = window.innerWidth;
      const height = least.current?.offsetHeight ?? 0;
      screen.current = { width, height: screen.current.width === width ? Math.max(screen.current.height, height) : height };
      setWithout(screen.current.height);
      const room = touch ? screen.current.height * MOST - BARS - KEYS_TALL : around.clientHeight - BARS;
      tabs.resize(clamp(Math.floor((el.clientWidth - pad) / (one.width / 20)), 20, 400), clamp(Math.floor(room / one.height), 5, 200), onLight(el));
    };
    const seen = new ResizeObserver(measure);
    seen.observe(el);
    seen.observe(around);
    measure();
    void document.fonts?.ready.then(measure);
    return () => seen.disconnect();
  }, [tabs, touch]);

  // It stays at its end (a whole-screen program: where it is typed in), unless the user went up to read.
  const up = useRef(false);
  const put = useRef(0);
  /** The program whose place in the view is set. */
  const seat = useRef<Block | null>(null);
  const follow = useCallback(() => {
    const el = log.current;
    if (!el || up.current) return;
    if (whole && live) {
      // Moved only when what is typed in, or the little under it, is out of view: programs hide the cursor and
      // show it again as they draw, and lines under it come and go.
      const rows = el.querySelector("pre")?.children;
      const { caret, last } = live.screen.places;
      const first = seat.current !== live;
      if (!rows?.length || (caret < 0 && !first)) return;
      seat.current = live;
      const top = el.getBoundingClientRect().top - el.scrollTop;
      const [from, to] = [rows[Math.max(0, caret)]!, rows[caret < 0 ? last : Math.min(last, caret + 4)]!].map((r) => r.getBoundingClientRect()) as [DOMRect, DOMRect];
      if (to.bottom - top > el.scrollTop + el.clientHeight || first) el.scrollTop = to.bottom - top - el.clientHeight + 4;
      if (caret >= 0 && from.top - top < el.scrollTop) el.scrollTop = from.top - top;
    } else el.scrollTop = el.scrollHeight;
    put.current = el.scrollTop;
  }, [whole, live]);
  usePan(log, whole, () => (letter.current?.getBoundingClientRect().height ?? 20), (lines, x, y, wheel) => {
    const at = cellAt(log.current, x, y);
    // A notch of a mouse's wheel is one turn to a program that hears the mouse: it decides how far that goes.
    t.wheel(wheel && live?.screen.mouse ? Math.sign(lines) : lines, at?.row, at?.column);
  }, (x, y) => tap(x, y));
  /** A tap or click on what is shown: the program hears of it, and typing goes there. */
  const tap = (x: number, y: number) => {
    const at = whole && cellAt(log.current, x, y);
    if (at) t.click(at.row, at.column);
    field.current?.focus({ preventScroll: true });
  };
  useLayoutEffect(follow);
  useEffect(() => {
    const el = log.current;
    if (!el) return;
    const seen = new ResizeObserver(follow);
    seen.observe(el);
    return () => seen.disconnect();
  }, [follow]);

  // At full height the note is behind it: a swipe in the terminal doesn't move the note, or the browser's bars.
  const covers = touch && size.tall;
  useEffect(() => {
    if (!covers) return;
    document.documentElement.classList.add("terminal-tall");
    return () => document.documentElement.classList.remove("terminal-tall");
  }, [covers]);

  const show = (then: () => void) => {
    then();
    up.current = false;
    setLeaving(null);
    field.current?.focus({ preventScroll: true });
  };
  const close = (o: Terminal) => show(() => void tabs.close(o).catch((e: unknown) => setProblem(userMessage(e))));

  /** Puts words of the program's in the line being typed. */
  const filled = useRef<(words: string) => void>(() => {});
  const pick = useCallback((words: string) => filled.current(words), []);

  const blocks = whole ? [live!] : t.blocks;
  return (
    <section
      ref={dock}
      aria-label="Terminal"
      onFocus={() => setMine(true)}
      onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && setMine(false)}
      style={{ bottom: lifted, height: `min(max(${size.height * 100}dvh, ${Math.round(size.height * without)}px), calc(100dvh - ${lifted}px - 0.5rem))` }}
      data-drawer
      className={cn("terminal-dock fixed inset-x-0 z-[35] flex flex-col border-t border-line bg-shell font-mono text-[13px] leading-[1.5] [font-variant-ligatures:none] lg:left-64", size.moving && "transition-[height] duration-200 ease-out motion-reduce:transition-none")}
    >
      {/* Under it, down to the keyboard: while that opens and closes the note never shows through. */}
      {lifted > 0 && <span aria-hidden className="pointer-events-none absolute inset-x-0 top-full h-40 bg-shell" />}
      <span ref={least} aria-hidden className="pointer-events-none invisible absolute h-svh w-px" />
      <span ref={letter} data-letter aria-hidden className="pointer-events-none invisible absolute whitespace-pre">MMMMMMMMMMMMMMMMMMMM</span>
      {/* Drag it up or down; a tap goes to full height and back. */}
      <button
        type="button"
        aria-label="Terminal height: drag, tap for full height, or use the up and down arrows"
        title="Drag, or click for full height"
        {...size.drag}
        onClick={size.tap}
        onKeyDown={size.onKeyDown}
        className="group -mb-1 flex h-6 w-full shrink-0 cursor-row-resize touch-none items-center justify-center outline-none"
      >
        <span aria-hidden className="h-1 w-10 bg-muted transition-colors group-hover:bg-fg group-focus-visible:bg-fg" />
      </button>
      <header {...size.drag} className="flex min-h-11 shrink-0 touch-none select-none items-center gap-1 pl-4 pr-1 font-sans sm:pl-5">
        <div className="flex min-w-0 flex-1 items-center">
          <div role="tablist" aria-label="Terminals" className="-ml-2 flex min-w-0 touch-pan-x overflow-x-auto [scrollbar-width:none]">
            {tabs.all.map((o) => (
              <Tab key={o.tab} t={o} on={o === t} many={tabs.all.length > 1} onShow={() => show(() => tabs.show(o))} onClose={() => (o.blocks.some(going) ? setLeaving(o) : close(o))} />
            ))}
          </div>
          <button type="button" className={cn(BAR, "grid min-w-11 place-items-center")} aria-label="New terminal" title="New terminal" onClick={() => show(() => tabs.open())}>
            <IconPlus className="size-4" />
          </button>
        </div>
        {live && <button type="button" className={cn(BAR, "hover:text-fail")} onClick={() => void t.stop(live)}>Stop</button>}
        <button type="button" className={cn(BAR, "grid min-w-11 place-items-center")} aria-label={size.tall ? "Make the terminal shorter" : "Make the terminal taller"} onClick={size.toggle}>
          <IconChevron className={cn("size-4 transition-transform", size.tall ? "rotate-90" : "-rotate-90")} />
        </button>
        <button type="button" className={cn(BAR, "grid min-w-11 place-items-center")} aria-label="Close the terminal" onClick={onClose}>
          <IconX className="size-4" />
        </button>
      </header>
      {leaving && tabs.all.includes(leaving) && (
        <p role="alert" className="flex shrink-0 items-center gap-2 border-b border-line px-4 font-sans text-[13px] text-muted sm:px-5">
          <span className="min-w-0 flex-1">Still running.</span>
          <button type="button" className={BAR} onClick={() => setLeaving(null)}>Keep</button>
          <button type="button" className={cn(BAR, "text-fail!")} onClick={() => close(leaving)}>Stop and close</button>
        </p>
      )}
      <div
        ref={log}
        data-log
        onScroll={({ currentTarget: el }) => void (up.current = whole ? Math.abs(el.scrollTop - put.current) > 2 : el.scrollHeight - el.scrollTop - el.clientHeight > 40)}
        onClick={(e) => {
          if ((e.target as HTMLElement).closest("a,button") || window.getSelection()?.toString()) return;
          tap(e.clientX, e.clientY);
        }}
        className={cn("min-h-0 flex-1 cursor-text overflow-y-auto overflow-x-hidden px-4 [overscroll-behavior:contain] [scrollbar-gutter:stable] sm:px-5", whole ? "touch-pinch-zoom" : "pb-2")}
      >
        {!whole && ready && !blocks.length && !problem && <p className="py-1 font-sans text-muted">A Linux computer for this note. What you install stays, and the Assistant uses the same one. For more room, drag or tap the bar at the top.</p>}
        {!whole && !ready && <Arc className="my-1 size-4" />}
        {blocks.map((b) =>
          whole ? <Lines key={`${t.tab} ${b.key}`} lines={b.screen.show(true)} whole /> : <Ran key={`${t.tab} ${b.key}`} t={t} block={b} live={b === live} state={`${b.at} ${b.job} ${b.problem} ${b.done?.exit} ${b.done?.why} ${b.screen.columns} ${b === live}`} onAgain={() => (t.run(b.command), void (up.current = false))} onPick={pick} />,
        )}
        {problem && <Notice className="my-2 font-sans" onDismiss={() => setProblem(null)}>{problem}</Notice>}
      </div>
      <Typing t={t} live={live} whole={whole} field={field} filled={filled} onSend={() => void (up.current = false)} onExit={() => (tabs.all.length > 1 ? close(t) : onClose())} />
    </section>
  );
}

/** One terminal's name in the bar: what runs in it, or the folder it is in. */
function Tab({ t, on, many, onShow, onClose }: { t: Terminal; on: boolean; many: boolean; onShow: () => void; onClose: () => void }) {
  const at = useRef<HTMLDivElement>(null);
  useEffect(() => void (on && at.current?.scrollIntoView({ block: "nearest", inline: "nearest" })), [on, t.live]);
  const name = tabName(t);
  return (
    <div ref={at} className={cn("relative flex shrink-0 items-center", on && many && "after:absolute after:inset-x-2 after:bottom-1.5 after:h-px after:bg-fg")}>
      <button type="button" role="tab" aria-selected={on} title={t.live ? t.live.command : placeName(t.cwd) || "~"} onClick={onShow} className={cn(BAR, "flex min-w-11 max-w-40 items-center justify-center gap-2", on && "text-fg!")}>
        {t.live && <Arc className="size-3.5 text-run" />}
        <span role={t.live ? "status" : undefined} className={cn("truncate", (many || t.live || name !== "~") && "font-mono")}>{many || t.live || name !== "~" ? name : "Terminal"}</span>
      </button>
      {on && many && (
        <button type="button" aria-label={`Close ${name}`} onClick={onClose} className="grid min-h-11 min-w-9 place-items-center text-muted outline-none hover:text-fg focus-visible:text-fg">
          <IconX className="size-3.5" />
        </button>
      )}
    </div>
  );
}

/** One command: what was typed, how it went, and what it printed. */
const Ran = memo(function Ran({ t, block: b, live, onAgain, onPick }: { t: Terminal; block: Block; live: boolean; /** Changes with the block, which is changed in place. */ state: string; onAgain: () => void; onPick: (words: string) => void }) {
  const [all, setAll] = useState(false);
  const [copied, setCopied] = useState(false);
  const on = going(b);
  const lines = b.screen.show(live);
  const failed = !on && (b.done ? b.done.exit !== 0 && b.done.why !== RESTARTED : !!b.problem);
  const shown = all ? lines : lines.slice(-SHOWN);
  const copy = () => void navigator.clipboard.writeText(b.screen.text()).then(() => (setCopied(true), setTimeout(() => setCopied(false), 1_500)), () => {});
  return (
    <article className="group/ran pt-1.5" data-live={on || undefined}>
      <div className="flex items-start gap-2">
        <span aria-hidden className={cn("select-none", on ? "text-run" : failed ? "text-fail" : b.done?.why === RESTARTED ? "text-faint" : "text-ok")}>❯</span>
        <pre className="min-w-0 flex-1 whitespace-pre-wrap break-words text-fg [overflow-wrap:anywhere]">{commandShown(b.command)}</pre>
        <span className="flex shrink-0 items-center gap-3 font-sans text-xs leading-[19.5px] text-faint">
          {!on && (
            <span className="hidden gap-3 group-focus-within/ran:flex group-hover/ran:flex">
              {lines.length > 0 && <button type="button" onClick={copy} className="outline-none hover:text-fg focus-visible:text-fg">{copied ? "Copied" : "Copy"}</button>}
              <button type="button" onClick={onAgain} className="outline-none hover:text-fg focus-visible:text-fg">Run again</button>
            </span>
          )}
          {on && !live && b.job && (
            <>
              {b.open && <button type="button" onClick={() => t.returnTo(b)} className="text-fg underline underline-offset-4">Open</button>}
              <button type="button" onClick={() => void t.stop(b)} className="text-fg underline underline-offset-4">Stop</button>
            </>
          )}
          {on ? <Arc className="size-3.5 text-run" /> : <span className={cn(failed && "text-fail")}>{ending(b)}</span>}
        </span>
      </div>
      {b.cut && <p className="font-sans text-xs text-faint">The start of this isn’t kept.</p>}
      {lines.length > shown.length && <button type="button" onClick={() => setAll(true)} className="min-h-9 font-sans text-xs text-muted underline underline-offset-4">Show {lines.length - shown.length} earlier lines</button>}
      <Lines lines={shown} onPick={live ? onPick : undefined} />
      {b.done?.why === RESTARTED && <p className="font-sans text-muted">The cloud computer restarted, so this ended. Your files are kept.</p>}
      {b.problem && <p className="font-sans text-fail">{b.problem}</p>}
    </article>
  );
});

/** Why something ended that was on a machine that is no more. */
const RESTARTED = "restarted";
/** How it ended, in a word: nothing for a quick one that worked. */
function ending(b: Block): string {
  const d = b.done;
  if (!d) return b.problem ? "" : "Not run";
  const time = d.seconds < 1 ? "" : d.seconds < 60 ? `${d.seconds.toFixed(1)} s` : `${Math.floor(d.seconds / 60)} min ${Math.round(d.seconds % 60)} s`;
  const how = d.why === RESTARTED ? "ended" : d.why === "stopped" || d.exit === 130 ? "stopped" : d.why === "limit" ? "out of time" : d.why === "output" ? "too much output" : d.exit ? `exit ${d.exit}` : d.why;
  return [how, time].filter(Boolean).join(" · ");
}

/**
 * While the terminal is there, a phone's keyboard makes the page shorter instead of covering its end: what is at
 * the end then lies on the keyboard by the browser's own doing. Measured from here (useKeyboardInset, still used
 * where a browser doesn't know of this), its address bar coming back left a gap as tall as that bar.
 */
function useOnKeyboard(touch: boolean) {
  useEffect(() => {
    const meta = touch && document.querySelector<HTMLMetaElement>('meta[name="viewport"]');
    if (!meta || meta.content.includes("interactive-widget")) return;
    const was = meta.content;
    meta.content = `${was}, interactive-widget=resizes-content`;
    return () => void (meta.content = was);
  }, [touch]);
}

/** The cell of a whole-screen program that is at a point of the page. */
function cellAt(log: HTMLElement | null, x: number, y: number): { row: number; column: number } | null {
  const rows = log?.querySelector("pre")?.children;
  const box = rows?.[0]?.getBoundingClientRect();
  const letter = log?.parentElement?.querySelector("[data-letter]")?.getBoundingClientRect();
  if (!rows || !box?.height || !letter?.width) return null;
  return { row: clamp(Math.floor((y - box.top) / box.height), 0, rows.length - 1), column: Math.max(0, Math.floor((x - box.left) / (letter.width / 20))) };
}
/** Whether it is drawn on a light ground. */
function onLight(el: Element): boolean {
  const [r = 0, g = 0, b = 0] = getComputedStyle(el.closest("[data-drawer]") ?? el).backgroundColor.match(/[\d.]+/g)?.map(Number) ?? [];
  return r + g + b > 382;
}

const firstWord = (command: string) => commandShown(command).trim().split("\n")[0]!.slice(0, 60);
const clamp = (v: number, least: number, most: number) => Math.max(least, Math.min(most, v));

/** A ground fills its cells, so the lines of a coloured part have no gaps between them. */
const FILLED = "inline-block h-[1.5em] align-top";
/**
 * `whole`: a program drew them to the terminal's own width, so none is broken again. `onPick`: words the program
 * underlined are there to be used (a command to give it), so a tap puts them in the line being typed.
 */
function Lines({ lines, whole, onPick }: { lines: ScreenLine[]; whole?: boolean; onPick?: (words: string) => void }) {
  if (!lines.length) return null;
  return (
    <pre className={cn("text-fg/85", whole ? "whitespace-pre" : "whitespace-pre-wrap [overflow-wrap:anywhere]")}>
      {lines.map((l, i) => (
        <div key={i} className="min-h-[1.5em]">
          {l.map((r, k) => (
            r.style.link ? (
              <a key={k} href={r.style.link} target="_blank" rel="noreferrer noopener" style={dress(r.style, r.text)} className={cn("underline underline-offset-2", whole && r.style.bg !== undefined && FILLED)}>{whole ? <Cells text={r.text} /> : signs(r.text)}</a>
            ) : onPick && r.style.underline && r.text.trim() ? (
              <button key={k} type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => onPick(r.text.trim())} style={dress(r.style, r.text)} className="inline text-left [font:inherit] [white-space:inherit]">{signs(r.text)}</button>
            ) : (
              <span key={k} style={dress(r.style, r.text)} className={whole && (r.style.bg !== undefined || r.style.inverse) ? FILLED : undefined}>{whole ? <Cells text={r.text} /> : signs(r.text)}</span>
            )
          ))}
        </div>
      ))}
    </pre>
  );
}

/** Signs the terminal's own font may not have, each with what joins to it. */
const OTHERS = /([^\u0000-\u024f\u2010\u2013\u2014\u2018-\u201a\u201c-\u201e\u2020-\u2022\u2026\u2030\u2032\u2033\u2039\u203a\u2190-\u2193\u2500-\u259f][\u0300-\u036f\u200d\ufe00-\ufe0f]*)/u;
/** A program lays its screen out in cells: a sign from another font keeps to its own, so nothing after it moves. */
function Cells({ text }: { text: string }) {
  if (!OTHERS.test(text)) return text;
  return text.split(OTHERS).map((s, i) => (i % 2 ? <span key={i} className="inline-block h-[1.5em] overflow-visible text-center align-top" style={{ width: `${cells(s.codePointAt(0)!)}ch` }}>{signs(s)}</span> : s));
}

/** A terminal colour: the sixteen are the app's own (globals.css), the rest as every terminal has them. */
function colour(c: number): string {
  if (c >= 0x1000000) return `#${(c - 0x1000000).toString(16).padStart(6, "0")}`;
  if (c < 16) return `var(--t${c})`;
  if (c >= 232) return `rgb(${Array(3).fill(8 + (c - 232) * 10).join(" ")})`;
  const at = (v: number) => (v ? 55 + v * 40 : 0);
  return `rgb(${at(Math.floor((c - 16) / 36))} ${at(Math.floor((c - 16) / 6) % 6)} ${at((c - 16) % 6)})`;
}
/** A colour as a number, the theme's own looked up. */
function known(c: string): number | null {
  const v = c.startsWith("var(") ? getComputedStyle(document.documentElement).getPropertyValue(c.slice(4, -1)).trim() : c;
  if (/^#[\da-f]{6}$/i.test(v)) return parseInt(v.slice(1), 16);
  const [r, g, b] = v.match(/^rgb\((\d+) (\d+) (\d+)\)$/)?.slice(1).map(Number) ?? [];
  return b === undefined ? null : (r! << 16) | (g! << 8) | b;
}
/** Each pair of colours met so far in this theme, and what the text is written in. */
const pairs = new Map<string, string>();
function readable(ink: string, ground: string): string {
  const at = `${document.documentElement.className} ${ink} ${ground}`;
  let c = pairs.get(at);
  if (c === undefined) {
    const [a, b] = [known(ink), known(ground)];
    const to = a === null || b === null ? a : legible(a, b);
    c = to === a ? ink : `#${to!.toString(16).padStart(6, "0")}`;
    if (pairs.size > 4_000) pairs.clear();
    pairs.set(at, c);
  }
  return c;
}
function dress(s: TextStyle, text: string): React.CSSProperties | undefined {
  const { fg, bg, inverse } = s;
  // Bold in the eight plain colours is the bright one, as terminals have always shown it.
  const front = fg === undefined ? undefined : colour(s.bold && fg < 8 ? fg + 8 : fg);
  // A program that paints its ground black means the terminal's own.
  const back = bg ? colour(bg) : undefined;
  const css: React.CSSProperties = {};
  if (inverse) {
    css.color = back ?? "var(--shell)";
    css.background = front ?? "var(--fg)";
  } else {
    if (front) css.color = front;
    if (back) css.background = back;
  }
  if ((front || back) && !drawn(text)) css.color = readable(String(css.color ?? "var(--fg)"), String(css.background ?? "var(--shell)"));
  if (s.bold) css.fontWeight = 600;
  if (s.dim) css.opacity = 0.65;
  if (s.italic) css.fontStyle = "italic";
  if (s.underline || s.strike) css.textDecoration = [s.underline && "underline", s.strike && "line-through"].filter(Boolean).join(" ");
  return Object.keys(css).length ? css : undefined;
}

/** Where it is typed: a new command, a line to the program that is on, or each key as pressed when it has the whole screen. */
function Typing({ t, live, whole, field, filled, onSend, onExit }: { t: Terminal; live: Block | null; whole: boolean; field: React.RefObject<HTMLTextAreaElement | null>; /** How words from the screen get into the line. */ filled: React.RefObject<(words: string) => void>; onSend: () => void; onExit: () => void }) {
  // What is typed stays with its tab.
  const [lines, setLines] = useState<Record<number, string>>({});
  const line = lines[t.tab] ?? "";
  const setLine = (v: string) => setLines((all) => ({ ...all, [t.tab]: v }));
  // What the keyboard has given a whole-screen program since the last key that ended a word for good. The field
  // is left alone in between: writing to it would make a phone's keyboard forget the word it is on.
  const held = useRef(HELD);
  const hold = useCallback((v: string) => {
    held.current = v;
    if (field.current && field.current.value !== v) field.current.value = v;
  }, [field]);
  const [mods, setMods] = useState<Held>({});
  const [more, setMore] = useState(false);
  const lastMod = useRef({ k: "", at: 0 });
  /** What Ctrl W, U and K took out, for Ctrl Y. */
  const cutOut = useRef("");
  /** The key with what is held on the row of keys. */
  const withHeld = (k: Key): Key => ({ key: k.key, ctrlKey: k.ctrlKey || !!mods.ctrl, altKey: k.altKey || !!mods.alt, shiftKey: k.shiftKey || !!mods.shift });
  const letGo = () => {
    lastMod.current.at = 0;
    setMods((m) => (Object.values(m).includes("next") ? Object.fromEntries(Object.entries(m).filter(([, v]) => v === "all")) : m));
  };
  const [options, setOptions] = useState<string[]>([]);
  // Going back through what was given before: the place in it, and what had been typed.
  const [past, setPast] = useState<{ at: number; typed: string } | null>(null);
  const [before, setBefore] = useState(t);
  if (before !== t) {
    setBefore(t);
    setOptions([]);
    setPast(null);
  }
  const touch = useTouch();
  const secret = asksSecret(live);
  const app = !!live?.screen.appKeys;

  // A program that opened or ended while this had the keyboard keeps it.
  const had = useRef(false);
  useLayoutEffect(() => {
    const el = field.current;
    if (!touch || had.current) el?.focus({ preventScroll: true });
    had.current = true;
  }, [field, touch, whole]);
  useLayoutEffect(() => {
    if (whole) hold(HELD);
  }, [whole, t, hold]);
  useLayoutEffect(() => {
    const el = field.current;
    if (!el || whole) return;
    el.style.height = "0";
    el.style.height = `${el.scrollHeight}px`;
  }, [line, field, whole]);

  const ghost = !live && line && !line.includes("\n") && !past ? (t.history().find((h) => h.startsWith(line) && h !== line && !h.includes("\n"))?.slice(line.length) ?? "") : "";
  const change = (v: string) => {
    setLine(v);
    setOptions([]);
    setPast(null);
  };
  const toEnd = () => requestAnimationFrame(() => field.current?.setSelectionRange(9e6, 9e6));

  useEffect(() => {
    filled.current = (words) => {
      change(line && !/\s$/.test(line) ? `${line} ${words}` : line + words);
      field.current?.focus({ preventScroll: true });
      toEnd();
    };
  });

  const signIn = signInOf(live);
  // A page a program asks for opens by itself while the browser still counts it as the user's doing (they
  // pressed Enter a moment ago). Later, or where pop-ups are blocked, its row stays to be tapped.
  const asker = live ?? t.blocks.at(-1);
  const wanted = asker?.screen.asked ?? null;
  useEffect(() => {
    if (!wanted || !asker || !navigator.userActivation?.isActive) return;
    const page = window.open(wanted, "_blank");
    if (!page) return;
    page.opener = null;
    t.opened(asker);
  }, [wanted, asker, t]);
  // Text it copied goes on the clipboard; where the browser wants a tap for that, there is one to give it.
  const given = asker?.screen.copied ?? null;
  const give = useCallback(() => {
    if (given && asker) navigator.clipboard?.writeText(given).then(() => t.copied(asker), () => {});
  }, [given, asker, t]);
  useEffect(give, [give]);
  /** The address the browser ended on, to the program that waits for it. */
  const [passing, setPassing] = useState(false);
  const [refused, setRefused] = useState<{ page?: string; why: string } | null>(null);
  function passOn(address: string) {
    setPassing(true);
    setRefused(null);
    void t.handBack(address).then((why) => {
      setPassing(false);
      setRefused(why ? { page: signIn?.page, why } : null);
    });
  }

  function submit() {
    if (isHandBack(line)) return passOn(line), change("");
    if (live) {
      // Several lines go as one, to a program that can tell.
      if (line.includes("\n")) t.paste(line);
      t.type(line.includes("\n") ? "\r" : `${line}\r`);
      change("");
      return onSend();
    }
    const command = line.trim();
    if (!command) return;
    if (unfinished(line)) return change(`${line}\n`);
    change("");
    onSend();
    if (command === "clear") return t.clear();
    if (command === "exit") return onExit();
    t.run(command);
  }
  /** An earlier command that goes on from what is typed (or, `within`, has it anywhere). */
  function earlier(step: 1 | -1, within = false) {
    const typed = past?.typed ?? line;
    const all = t.history().filter((h) => (within ? h.includes(typed) : h.startsWith(typed)));
    const at = (past?.at ?? -1) + step;
    if (at >= all.length) return;
    setLine(at < 0 ? typed : all[at]!);
    setPast(at < 0 ? null : { at, typed });
    toEnd();
  }
  async function complete() {
    const was = line;
    if (!was.trim()) return;
    const r = await t.complete(was).catch(() => null);
    if (!r || field.current?.value !== was) return;
    setLine(r.line);
    setOptions(r.options);
    toEnd();
  }

  /** A key that means something; false: it is only text. `at`: where the cursor is, when the field has moved on already. */
  function key(k: Parameters<typeof keyBytes>[0], at?: number): boolean {
    const name = k.ctrlKey ? k.key.toLowerCase() : "";
    if (live) {
      const own = !whole && line && !k.ctrlKey && !k.altKey && ["ArrowLeft", "ArrowRight", "Home", "End", "Backspace", "Delete"].includes(k.key);
      if (own || (!whole && name === "v")) return false;
      // Shift and Enter: another line in what is being written here.
      if (!whole && k.key === "Enter") return k.shiftKey ? false : (submit(), true);
      if (!whole && k.shiftKey && page(k.key)) return true;
      const bytes = keyBytes(k, app);
      if (bytes === null) return false;
      // What was typed so far goes first, so the program can complete it, or go back in it.
      t.type((whole ? "" : line) + bytes);
      if (whole) hold(HELD);
      if (line) change("");
      onSend();
      return true;
    }
    if (k.key === "Enter" && !k.shiftKey) return submit(), true;
    if (k.key === "Tab" && !k.shiftKey) return void complete(), true;
    if (name === "c") return change(""), true;
    if (name === "l") return t.clear(), true;
    if (name === "r") return earlier(1, true), true;
    if (name === "p") return earlier(1), true;
    if (name === "n") return earlier(-1), true;
    const el = field.current;
    const [from, to] = at === undefined ? [el?.selectionStart ?? 0, el?.selectionEnd ?? 0] : [at, at];
    if (name === "d" && !line) return onExit(), true;
    if (name === "j" || name === "m") return submit(), true;
    if (page(k.key)) return true;
    if (k.key === "ArrowUp" && !line.slice(0, from).includes("\n")) return earlier(1), true;
    if (k.key === "ArrowDown" && !line.slice(to).includes("\n")) return earlier(-1), true;
    if ((k.key === "ArrowRight" || k.key === "End" || name === "e") && ghost && to === line.length) return change(line + ghost), toEnd(), true;
    if (k.key === "Escape") return setOptions([]), true;
    // The plain ones are the browser's own to do, and Ctrl V, X and Z are.
    return !!(k.ctrlKey || k.altKey) && edit(k, at);
  }
  /** Moves in the line, or changes it, as bash does. */
  function edit(k: Key, at?: number): boolean {
    const el = field.current;
    const next = edited(line, at ?? el?.selectionStart ?? line.length, at ?? el?.selectionEnd ?? line.length, k, cutOut.current);
    if (!next) return false;
    if (next.cut) cutOut.current = next.cut;
    if (next.line !== line) change(next.line);
    requestAnimationFrame(() => field.current?.setSelectionRange(next.at, next.at));
    return true;
  }
  /** A page up or down in what is written here. */
  function page(name: string): boolean {
    if (name !== "PageUp" && name !== "PageDown") return false;
    const el = field.current?.closest("[data-drawer]")?.querySelector("[data-log]");
    el?.scrollBy({ top: (name === "PageUp" ? -0.9 : 0.9) * el.clientHeight });
    return true;
  }

  /** From the row of keys: the same as pressed, or put in where the cursor is. */
  function press(k: string) {
    if (k === "more") return setMore((m) => !m);
    if (k === "ctrl" || k === "alt" || k === "shift") {
      const twice = lastMod.current.k === k && performance.now() - lastMod.current.at < 400;
      lastMod.current = { k, at: performance.now() };
      return setMods((m) => ({ ...m, [k]: twice ? "all" : m[k] ? undefined : "next" }));
    }
    const named = NAMED[k];
    letGo();
    if (named) return void (key(withHeld(named)) || edit(withHeld(named)));
    const held = withHeld({ key: k });
    if ((held.ctrlKey || held.altKey) && key(held)) return;
    if (whole) return hold(HELD), t.type(k);
    const el = field.current;
    const at = el?.selectionStart ?? line.length;
    change(line.slice(0, at) + k + line.slice(el?.selectionEnd ?? at));
    requestAnimationFrame(() => el?.setSelectionRange(at + 1, at + 1));
  }

  // Out of sight but wide and on one line: where its words wrap, the browser loses the caret in the middle of one.
  const area = (
    <textarea
      ref={field}
      value={whole ? undefined : line}
      rows={1}
      onChange={(e) => {
        const v = e.target.value;
        if (whole) {
          onSend();
          const { back, text } = retyped(held.current, v);
          if (isHandBack(text)) return hold(HELD), passOn(text);
          const one = !back && text.length === 1 ? withHeld({ key: text === "\r" ? "Enter" : text }) : null;
          const code = one && (keyBytes(one, app) ?? (one.shiftKey ? text.toUpperCase() : null));
          t.type(code ?? back + text);
          hold(code || !v || text.includes("\r") ? HELD : v);
          return letGo();
        }
        if (v.length === line.length + 1 && Object.values(mods).some(Boolean)) {
          const at = e.target.selectionStart - 1;
          const k = withHeld({ key: v[at]! });
          letGo();
          if (k.ctrlKey || k.altKey) return void (key(k, at) || requestAnimationFrame(() => field.current?.setSelectionRange(at, at)));
          change(v.slice(0, at) + v[at]!.toUpperCase() + v.slice(at + 1));
          return requestAnimationFrame(() => field.current?.setSelectionRange(at + 1, at + 1));
        }
        change(v);
      }}
      onKeyDown={(e) => {
        if (e.nativeEvent.isComposing || e.metaKey || e.key === "Unidentified") return;
        if (e.ctrlKey && !e.altKey && e.key.toLowerCase() === "c" && window.getSelection()?.toString()) return; // copying
        if (e.ctrlKey && e.shiftKey) return;
        const k = withHeld(e);
        // A letter with one held on the row of keys comes with the change, as a phone's keyboard gives it.
        if (e.key.length === 1 && !e.ctrlKey && !e.altKey) return;
        if (key(k)) e.preventDefault();
        if (!["Control", "Shift", "Alt", "Meta"].includes(e.key)) letGo();
      }}
      onPaste={(e) => {
        if (!live) return;
        e.preventDefault();
        const text = line + e.clipboardData.getData("text");
        if (isHandBack(text)) passOn(text);
        else t.paste(text);
        if (whole) hold(HELD);
        change("");
      }}
      aria-label={live ? `Type to ${firstWord(live.command)}` : "Command"}
      autoCapitalize="none"
      autoComplete="off"
      autoCorrect="off"
      spellCheck={false}
      enterKeyHint="send"
      className={cn("block resize-none bg-transparent text-fg caret-run outline-none text-[13px] leading-[1.5] max-sm:text-base max-sm:leading-[1.5]", whole ? "w-[200vw] shrink-0 whitespace-pre" : "relative w-full max-h-40 overflow-y-auto p-0", secret && "[-webkit-text-security:disc]")}
    />
  );
  return (
    <div className="relative shrink-0 pb-[env(safe-area-inset-bottom)]">
      {live?.away && (
        <p role="status" className="flex items-center gap-2 border-t border-line px-4 py-2 font-sans text-[13px] text-muted sm:px-5">
          <Arc className="size-3.5" /> No connection. The program is still running. Reconnecting…
        </p>
      )}
      {asker && (signIn?.page ?? wanted) && (
        <p className="flex items-center gap-3 border-t border-line px-4 font-sans text-[13px] text-muted sm:px-5">
          <span className="min-w-0 flex-1 truncate">{signIn ? "Sign in at" : "It asks you to open"} <span className="text-fg">{(signIn?.page ?? wanted!).split("/")[2]}</span></span>
          <a href={signIn?.page ?? wanted!} target="_blank" rel="noreferrer noopener" onClick={() => t.opened(asker)} className="grid min-h-11 place-items-center px-2 font-medium text-fg underline underline-offset-4 outline-none focus-visible:ring-2 focus-visible:ring-fg/40">Open page</a>
        </p>
      )}
      {given && (
        <p className="flex items-center gap-3 border-t border-line px-4 font-sans text-[13px] text-muted sm:px-5">
          <span className="min-w-0 flex-1 truncate">To copy: <span className="font-mono text-fg">{given.trim().split("\n")[0]}</span></span>
          <button type="button" onClick={give} className="min-h-11 px-2 font-medium text-fg underline underline-offset-4 outline-none focus-visible:ring-2 focus-visible:ring-fg/40">Copy</button>
        </p>
      )}
      {live && signIn && <Return key={signIn.page} port={signIn.port} busy={passing} refused={refused?.page === signIn.page ? refused.why : null} onAddress={passOn} onLeave={() => t.leaveSignIn()} />}
      {!signIn && refused && <p role="alert" className="border-t border-line px-4 py-2 font-sans text-[13px] text-fail sm:px-5">{refused.why}</p>}
      {options.length > 0 && (
        <ul aria-label="It could be" className="flex max-h-24 flex-wrap gap-x-5 overflow-y-auto border-t border-line px-4 py-1.5 text-muted sm:px-5">
          {options.map((o) => (
            <li key={o}>
              <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => (change(line.replace(/(?:\\.|[^\s;|&()<>])*$/, "") + o + (o.endsWith("/") ? "" : " ")), field.current?.focus(), toEnd())} className="hover:text-fg max-sm:min-h-9">
                {o.replace(/\/$/, "").split("/").at(-1)! + (o.endsWith("/") ? "/" : "")}
              </button>
            </li>
          ))}
        </ul>
      )}
      {/* The field is the same one throughout, so a phone's keyboard stays up as programs open and end. */}
      <div className={cn("flex items-start gap-2", whole ? "fixed left-0 top-0 size-px overflow-hidden opacity-0" : "border-t border-line px-4 py-2.5 sm:px-5", live && "border-run/50")} onClick={() => field.current?.focus()}>
          <span className="flex max-w-[45%] shrink-0 select-none gap-2 max-sm:leading-6">
            {!live && placeName(t.cwd) && placeName(t.cwd) !== "~" && <span className="truncate text-muted" title={t.cwd}>{placeName(t.cwd)}</span>}
            <span aria-hidden className={live ? "text-run" : "text-fg"}>{live ? "›" : "❯"}</span>
          </span>
          <div className="relative min-w-0 flex-1">
            {ghost && (
              <div aria-hidden className="pointer-events-none absolute inset-0 truncate whitespace-pre text-faint max-sm:text-base max-sm:leading-[1.5]">
                <span className="invisible">{line}</span>
                {ghost}
              </div>
            )}
            {area}
          </div>
        </div>
      {touch && (
        <div role="toolbar" aria-label="Terminal keys" onMouseDown={(e) => e.preventDefault()} className="select-none border-t border-line [-webkit-touch-callout:none]">
          {more && (
            <div className="flex overflow-x-auto border-b border-line text-[15px] [scrollbar-width:none]">
              {MORE.map((k) => <KeyCap key={k} k={k} onPress={press} className="min-w-11 px-2.5" />)}
            </div>
          )}
          <div className="grid grid-cols-8 text-[13px]">
            {KEYS.map((k) => (
              <KeyCap key={k} k={k} onPress={press} on={k === "more" ? more : k === "ctrl" || k === "alt" || k === "shift" ? !!mods[k] : undefined} stays={(k === "ctrl" || k === "alt" || k === "shift") && mods[k] === "all"} />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
/** One key of the row. Held down, an arrow goes on; `stays`: held for more than the next key. */
function KeyCap({ k, on, stays, onPress, className }: { k: string; on?: boolean; stays?: boolean; onPress: (k: string) => void; className?: string }) {
  const latest = useRef(onPress);
  useEffect(() => void (latest.current = onPress));
  const going = useRef<{ timer?: ReturnType<typeof setTimeout>; went: boolean }>({ went: false });
  const end = () => clearTimeout(going.current.timer);
  useEffect(() => end, []);
  const again = () => {
    going.current.went = true;
    latest.current(k);
    going.current.timer = setTimeout(again, 70);
  };
  return (
    <button
      type="button"
      aria-label={SPOKEN[k] ?? k}
      aria-pressed={on}
      onPointerDown={() => {
        going.current.went = false;
        if (REPEATS.has(k)) going.current.timer = setTimeout(again, 420);
      }}
      onPointerUp={end}
      onPointerCancel={end}
      onPointerLeave={end}
      onContextMenu={(e) => e.preventDefault()}
      onClick={() => going.current.went || onPress(k)}
      className={cn("h-10 shrink-0 text-muted outline-none active:bg-tint active:text-fg focus-visible:bg-tint", /^[↑↓←→]$/.test(k) && "text-[17px]", on && "bg-fg! text-bg!", stays && "underline underline-offset-4", className)}
    >
      {k === "more" ? "•••" : k}
    </button>
  );
}
/** The end of a sign-in: the browser is sent to an address only the machine can open, so it is pasted here. */
function Return({ port, busy, refused, onAddress, onLeave }: { port: number; busy: boolean; refused: string | null; onAddress: (address: string) => void; onLeave: () => void }) {
  const [text, setText] = useState("");
  const [wrong, setWrong] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const give = (v: string) => {
    const ok = isHandBack(v);
    setText(ok ? "" : v);
    setWrong(!ok && !!v.trim());
    if (ok) onAddress(v);
  };
  const paste = () => navigator.clipboard?.readText ? navigator.clipboard.readText().then(give, () => input.current?.focus()) : input.current?.focus();
  const problem = wrong ? `Copy the whole address. It starts with http://127.0.0.1:${port} or http://localhost:${port}.` : refused;
  return (
    <form
      className="border-t border-line px-4 pt-2 font-sans text-[13px] text-muted sm:px-5"
      onSubmit={(e) => {
        e.preventDefault();
        give(text);
      }}
    >
      <div className="flex items-start gap-2">
        <label htmlFor="sign-in-address" className="min-w-0 flex-1 text-fg">After signing in, the last page won’t load. Copy its address and paste it here to finish.</label>
        <button type="button" aria-label="Put this away" onClick={onLeave} className="-mr-2 -mt-2 grid size-11 shrink-0 place-items-center text-muted outline-none hover:text-fg focus-visible:text-fg"><IconX className="size-3.5" /></button>
      </div>
      <div className="flex items-center gap-3">
        <input
          id="sign-in-address"
          ref={input}
          value={text}
          onChange={(e) => (isHandBack(e.target.value) ? give(e.target.value) : (setText(e.target.value), setWrong(false)))}
          placeholder={`http://127.0.0.1:${port}/…`}
          disabled={busy}
          type="url"
          inputMode="url"
          autoCapitalize="none"
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          enterKeyHint="go"
          className="min-h-11 min-w-0 flex-1 bg-transparent font-mono text-[13px] text-fg outline-none placeholder:text-faint max-sm:text-base"
        />
        {busy ? <Arc className="mx-2 size-4 text-run" /> : <button type="button" onClick={() => void paste()} className="min-h-11 px-2 font-medium text-fg underline underline-offset-4 outline-none focus-visible:ring-2 focus-visible:ring-fg/40">Paste</button>}
      </div>
      {problem && <p role="alert" className="pb-2 text-fail">{problem}</p>}
    </form>
  );
}


function useTouch() {
  return useSyncExternalStore(
    (f) => {
      const q = window.matchMedia("(pointer: coarse)");
      q.addEventListener("change", f);
      return () => q.removeEventListener("change", f);
    },
    () => window.matchMedia("(pointer: coarse)").matches,
    () => false,
  );
}

