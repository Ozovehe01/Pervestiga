"use client";
// Lightning, lit for real (lib/ui/storm), behind what is around it. For the front door only (the landing,
// signing in): in the app the storm is how things work (conductor.tsx), never a picture of itself. In the same section,
// titles marked `data-stands` are cut from solid and stand in the light, and everything marked
// `data-insulator` is to be left clear, line by line. The leader comes down once, the discharge runs
// back through it, one flash, and then it rests and draws nothing more. A press on the bare ground
// strikes there. With reduced motion it is simply there; without a graphics card that can do it, the
// page is its words.
import { useEffect, useRef } from "react";
import { cn } from "@/lib/ui/format";
import { storm, type Look } from "@/lib/ui/storm/engine";
import type { Trace } from "@/lib/ui/trace";

/** The leader comes down, the return stroke runs back up it, and it settles. */
const GROW_MS = 1100;
const FLASH_MS = 90;
const REST_MS = 1900;
const REST = 0.95;

/** What a figure is drawn on. */
export interface Ground {
  width: number;
  height: number;
  /** Where the canvas is on the page, for finding things in `section`. */
  box: DOMRect;
  section: Element;
  /** What is to be left clear. */
  boxes: readonly Box[];
  /** Where along the top it was asked to strike, 0 to 1, or null when nobody asked. */
  where: number | null;
  /** How many times it has struck again. */
  turn: number;
}

export type Box = readonly [number, number, number, number];

/** A CSS hex colour, 0 to 1. */
function rgb(hex: string): [number, number, number] {
  const n = parseInt(hex.trim().slice(1), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

/** Where each line of an element's text is, and each drawing in it. */
function lines(el: Element): DOMRect[] {
  const range = document.createRange();
  range.selectNodeContents(el);
  return [...range.getClientRects(), ...[...el.querySelectorAll("svg, input, button, a, iframe")].map((s) => s.getBoundingClientRect())];
}

/** The titles' letters, exactly where the page has them, as what stands in the light. */
function cut(section: Element, box: DOMRect, scale: number): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = Math.round(box.width * scale);
  c.height = Math.round(box.height * scale);
  const g = c.getContext("2d")!;
  g.scale(scale, scale);
  for (const el of section.querySelectorAll("[data-stands]")) {
    const css = getComputedStyle(el);
    g.font = `${css.fontWeight} ${css.fontSize} ${css.fontFamily}`;
    // The canvas knows a font's widths by name; the page's exact one is reached by scaling the line to it.
    if ("fontStretch" in g) g.fontStretch = "expanded";
    if ("letterSpacing" in g) g.letterSpacing = css.letterSpacing;
    g.fontKerning = "normal";
    const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    for (let n = walk.nextNode(); n; n = walk.nextNode()) {
      const text = (n.textContent ?? "").trim();
      if (!text) continue;
      const range = document.createRange();
      range.selectNodeContents(n);
      const at = range.getBoundingClientRect();
      const m = g.measureText(text);
      const tall = m.fontBoundingBoxAscent + m.fontBoundingBoxDescent;
      g.save();
      g.translate(at.left - box.left, at.top - box.top + (m.fontBoundingBoxAscent * at.height) / tall);
      g.scale(at.width / m.width, 1);
      g.fillText(text, 0, 0);
      g.restore();
    }
  }
  return c;
}

export function Storm({ figure, strikes = true, rest: stays = REST, className }: {
  /** The figure for this ground. Keep it the same function while it draws the same thing. */
  figure: (g: Ground) => Trace;
  /** Whether it comes down when it is first seen; otherwise it is simply there. */
  strikes?: boolean;
  /** How much stays lit. */
  rest?: number;
  className?: string;
}) {
  const place = useRef<HTMLDivElement>(null);
  const opens = useRef(strikes);

  useEffect(() => {
    const holder = place.current;
    const section = holder?.parentElement;
    if (!holder || !section) return;
    const c = document.createElement("canvas"); // made here: a card's context can't be used again once ended
    c.className = "h-full w-full";
    let made: ReturnType<typeof storm> = null;
    try {
      made = storm(c);
    } catch (e) {
      console.warn(e); // a driver that won't take the shaders: the words are still there
    }
    if (!made) return;
    const sky = made;
    holder.append(c);
    const still = matchMedia("(prefers-reduced-motion: reduce)");
    let frame = 0;
    let size: readonly [number, number] = [0, 0];
    let where: number | null = null;
    let turn = 0;

    const look = (): Look => {
      const css = getComputedStyle(c);
      return { ground: rgb(css.getPropertyValue("--bg")), ink: rgb(css.getPropertyValue("--fg")), day: css.colorScheme === "light" };
    };
    const rest = () => sky.draw({ front: 1, flash: 0, rest: stays });

    const strike = (move: boolean) => {
      cancelAnimationFrame(frame);
      const box = holder.getBoundingClientRect();
      const width = Math.round(box.width);
      const height = Math.round(box.height);
      if (!width || !height) return;
      const scale = Math.min(2, devicePixelRatio || 1);
      if (width !== size[0] || height !== size[1]) {
        size = [width, height];
        sky.stage(width, height, scale, cut(section, box, scale));
        section.dataset.lit = ""; // the title is drawn by the light now (globals.css)
      }
      const boxes = [...section.querySelectorAll("[data-insulator]")].flatMap((el) => lines(el).map((r): Box => [r.left - box.left - 14, r.top - box.top - 6, r.right - box.left + 18, r.bottom - box.top + 6]));
      sky.figure(figure({ width, height, box, section, boxes, where, turn }));
      sky.look(look());
      if (!move || still.matches) return rest();
      const from = performance.now();
      const tick = (now: number) => {
        const t = now - from;
        const after = t - GROW_MS;
        const flash = after < 0 ? 0 : after < FLASH_MS ? after / FLASH_MS : Math.exp(-(after - FLASH_MS) / 330);
        const over = Math.min(1, Math.max(0, after / REST_MS));
        sky.draw({ front: Math.min(1, 0.01 + 0.99 * (t / GROW_MS) ** 1.7), flash: flash * (1 - over ** 3), rest: after < 0 ? 0.1 : 0.1 + (stays - 0.1) * Math.min(1, after / 300) });
        if (t < GROW_MS + REST_MS) frame = requestAnimationFrame(tick);
      };
      frame = requestAnimationFrame(tick);
    };

    let first = true;
    let wait: ReturnType<typeof setTimeout>;
    // Once the letters are in place (their real edges), and again when the section changes size.
    const sized = new ResizeObserver(() => {
      const box = holder.getBoundingClientRect();
      if (!first && Math.round(box.width) === size[0] && Math.round(box.height) === size[1]) return;
      clearTimeout(wait);
      wait = setTimeout(() => void document.fonts.ready.then(() => (strike(first && opens.current), (first = false))), first ? 0 : 150);
    });
    sized.observe(section);
    const theme = new MutationObserver(() => (sky.look(look()), rest()));
    theme.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    const press = (e: MouseEvent) => {
      if ((e.target as Element).closest("a, button, input, textarea, label, dialog, [data-insulator]") || e.clientY > holder.getBoundingClientRect().bottom) return;
      where = Math.min(0.98, Math.max(0.02, (e.clientX - holder.getBoundingClientRect().left) / holder.clientWidth));
      turn++;
      strike(true);
    };
    section.addEventListener("click", press);
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(wait);
      sized.disconnect();
      theme.disconnect();
      section.removeEventListener("click", press);
      delete section.dataset.lit;
      c.remove();
      sky.end();
    };
  }, [figure, stays]);

  return <div ref={place} aria-hidden className={cn("pointer-events-none absolute inset-0 -z-10", className)} />;
}
