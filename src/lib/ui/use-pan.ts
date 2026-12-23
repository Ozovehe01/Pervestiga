"use client";
import { useEffect, useRef } from "react";

/**
 * A finger, or the wheel, over a program that has the whole screen. What the page covers of that screen is moved
 * into view first; the rest of the way goes to `turn`, for the program to scroll what it shows, in whole lines (`wheel`: by a mouse or trackpad).
 * A finger that lets go while moving is followed by what it threw, as any page is.
 *
 * The program goes on drawing under the finger, and a browser tells of a finger only where it came down, even
 * when that piece of the page is gone: so that is where it is listened to. `tap`: it came down and up again on a
 * piece that went in between, for which the browser makes no click.
 */
export function usePan(at: React.RefObject<HTMLElement | null>, on: boolean, line: () => number, turn: (lines: number, x: number, y: number, wheel: boolean) => void, tap: (x: number, y: number) => void) {
  const now = useRef({ line, turn, tap });
  useEffect(() => void (now.current = { line, turn, tap }));
  useEffect(() => {
    const el = at.current;
    if (!el || !on) return;
    let left = 0;
    let frame = 0;
    /** `d` pixels on: down the text is more than 0. */
    const move = (d: number, x: number, y: number, wheel = false) => {
      const was = el.scrollTop;
      el.scrollTop = was + d;
      left += d - (el.scrollTop - was);
      const lines = Math.trunc(left / now.current.line());
      if (!lines) return;
      left -= lines * now.current.line();
      now.current.turn(lines, x, y, wheel);
    };
    let finger: { id: number; x: number; y: number; from: number; moved: boolean; trail: { t: number; y: number }[] } | null = null;
    let under: EventTarget | null = null;
    const rest = () => cancelAnimationFrame(frame);
    const leave = () => {
      under?.removeEventListener("touchmove", drag as EventListener);
      under?.removeEventListener("touchend", up as EventListener);
      under?.removeEventListener("touchcancel", up as EventListener);
    };
    const down = (e: TouchEvent) => {
      rest();
      leave();
      under = e.target;
      under?.addEventListener("touchmove", drag as EventListener, { passive: false });
      under?.addEventListener("touchend", up as EventListener);
      under?.addEventListener("touchcancel", up as EventListener);
      const f = e.touches[0]!;
      finger = e.touches.length === 1 ? { id: f.identifier, x: f.clientX, y: f.clientY, from: f.clientY, moved: false, trail: [{ t: e.timeStamp, y: f.clientY }] } : null;
      left = 0;
    };
    const drag = (e: TouchEvent) => {
      const f = finger && [...e.touches].find((o) => o.identifier === finger!.id);
      if (!finger || !f || window.getSelection()?.toString()) return;
      if (!finger.moved && Math.abs(f.clientY - finger.from) < 6) return;
      finger.moved = true;
      if (e.cancelable) e.preventDefault();
      move(finger.y - f.clientY, f.clientX, f.clientY);
      finger.y = f.clientY;
      finger.trail = [...finger.trail.filter((p) => e.timeStamp - p.t < 100), { t: e.timeStamp, y: f.clientY }];
    };
    const up = (e: TouchEvent) => {
      const f = finger;
      finger = null;
      if (f && !f.moved && e.type === "touchend" && !el.contains(e.target as Node)) return now.current.tap(f.x, f.y);
      const first = f?.moved ? f.trail.find((p) => e.timeStamp - p.t < 100) : undefined;
      if (!f || !first || e.timeStamp <= first.t) return;
      let speed = (first.y - f.y) / (e.timeStamp - first.t);
      let before = performance.now();
      const on = (t: number) => {
        const d = Math.min(t - before, 40);
        before = t;
        move(speed * d, f.x, f.y);
        speed *= Math.exp(-d / 325);
        if (Math.abs(speed) > 0.03) frame = requestAnimationFrame(on);
      };
      if (Math.abs(speed) > 0.25) frame = requestAnimationFrame(on);
    };
    const wheel = (e: WheelEvent) => {
      if (e.ctrlKey || !e.deltaY) return; // zooming, or sideways
      e.preventDefault();
      move(e.deltaY * (e.deltaMode === 1 ? now.current.line() : e.deltaMode === 2 ? el.clientHeight : 1), e.clientX, e.clientY, true);
    };
    el.addEventListener("touchstart", down, { passive: true });
    el.addEventListener("wheel", wheel, { passive: false });
    return () => {
      rest();
      leave();
      el.removeEventListener("touchstart", down);
      el.removeEventListener("wheel", wheel);
    };
  }, [at, on]);
}
