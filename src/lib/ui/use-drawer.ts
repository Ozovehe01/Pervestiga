"use client";
import { useEffect, useRef, useState } from "react";

/** The most of the screen a drawer takes: an edge of the note is left, to pull it down by. */
export const MOST = 0.98;

/**
 * The height of a drawer (the terminal, the Assistant), as a share of the window. It stays exactly where it is
 * let go, and is the same next time (kept under `key`); let go below `least` it goes to that, and near the
 * bottom it closes. A tap on its bar is full height and back. A program that takes the `whole` screen has all
 * of it, and it stays so until the user makes it shorter.
 */
export function useDrawer({ key, first, least, onClose, whole = false, only, room = () => window.innerHeight }: { key: string; first: number; least: number; onClose: () => void; whole?: boolean; /** A media query: elsewhere it isn't a drawer, and dragging does nothing. */ only?: string; /** The height it has its share of. */ room?: () => number }) {
  const [chosen, setChosen] = useState(() => {
    const kept = Number(typeof window === "undefined" ? 0 : safely(() => localStorage.getItem(key)));
    return kept >= least && kept <= MOST ? kept : first;
  });
  const [filled, setFilled] = useState(false);
  const [grown, setGrown] = useState(false);
  if (whole && !grown) {
    setGrown(true);
    setFilled(true);
  }
  const height = filled ? MOST : chosen;
  // It glides to a height it was sent to. A keyboard, or the browser's own bars, coming and going only change
  // the room there is, and it is there at once.
  const [settled, setSettled] = useState(height);
  useEffect(() => {
    const later = setTimeout(() => setSettled(height), 220);
    return () => clearTimeout(later);
  }, [height]);
  const setHeight = (h: number) => {
    setFilled(false);
    setChosen(h);
  };
  const [dragging, setDragging] = useState(false);
  const start = useRef<{ y: number; h: number; was: number; moved: boolean } | null>(null);
  const before = useRef(0.45);
  const dragged = useRef(false); // the click that ends a drag isn't a tap
  const keep = (h: number) => {
    setHeight(h);
    safely(() => localStorage.setItem(key, String(h)));
  };
  const end = (e: React.PointerEvent) => {
    const s = start.current;
    start.current = null;
    setDragging(false);
    if (!s?.moved) return;
    dragged.current = true;
    const h = s.h - (e.clientY - s.y) / room();
    if (h < least * 0.6) {
      setHeight(s.was);
      onClose();
    } else keep(clamp(h, least, MOST));
  };
  const drag = {
    onPointerDown: (e: React.PointerEvent<HTMLElement>) => {
      if (only && !window.matchMedia(only).matches) return;
      if ((e.target as HTMLElement).closest("button") && e.currentTarget.tagName !== "BUTTON") return;
      dragged.current = false;
      // With the keyboard up it can be shorter than it asks to be: it follows the finger from where it is.
      const seen = (e.currentTarget.closest("[data-drawer]")?.getBoundingClientRect().height ?? Infinity) / room();
      start.current = { y: e.clientY, h: Math.min(height, seen), was: height, moved: false };
      e.currentTarget.setPointerCapture?.(e.pointerId);
    },
    onPointerMove: (e: React.PointerEvent<HTMLElement>) => {
      const s = start.current;
      if (!s || (!s.moved && Math.abs(e.clientY - s.y) < 5)) return;
      s.moved = true;
      setDragging(true);
      setHeight(clamp(s.h - (e.clientY - s.y) / room(), 0.08, MOST));
    },
    onPointerUp: end,
    onPointerCancel: end,
  };
  const tall = height > MOST - 0.05;
  const toggle = () => {
    if (!tall) before.current = height;
    else if (filled && chosen < MOST - 0.05) return setFilled(false);
    keep(tall ? before.current : MOST);
  };
  const by = (d: number) => keep(clamp(height + d, least, MOST));
  return {
    height,
    dragging,
    /** On its way to another height by itself. */
    moving: !dragging && settled !== height,
    drag,
    tall,
    toggle,
    tap: () => {
      if (dragged.current) dragged.current = false;
      else toggle();
    },
    /** The arrow keys, on its bar. */
    onKeyDown: (e: React.KeyboardEvent) => {
      if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
      e.preventDefault();
      by(e.key === "ArrowUp" ? 0.08 : -0.08);
    },
  };
}
const clamp = (v: number, least: number, most: number) => Math.max(least, Math.min(most, v));
function safely<T>(f: () => T): T | null {
  try {
    return f();
  } catch {
    return null;
  }
}
