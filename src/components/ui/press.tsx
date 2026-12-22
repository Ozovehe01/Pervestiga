"use client";
// A press goes through a button: from where it was touched, a discharge spreads over the button's face
// and fades (lib/ui/trace.ts, the same figures as everywhere else). One listener for the whole app; the
// buttons that carry it are marked `data-charge`. With reduced motion there is none.
import { useEffect } from "react";
import { grow } from "@/lib/ui/trace";

const FADE_MS = 460;

function discharge(button: HTMLElement, x: number, y: number) {
  const { clientWidth: width, clientHeight: height } = button;
  if (!width || !height) return;
  const far = Math.min(width, 190);
  const t = grow({ width, height, root: [x, y], charge: Math.round((far * height) / 26), holds: (px, py) => Math.max(0, 1 - Math.hypot(px - x, (py - y) * 1.6) / far), reach: 40, step: 2.5, seed: Math.round(x * 31 + y * 7) + 1 });
  const c = document.createElement("canvas");
  const scale = Math.min(3, devicePixelRatio || 1);
  c.width = width * scale;
  c.height = height * scale;
  c.ariaHidden = "true";
  c.style.cssText = "position:absolute;inset:0;width:100%;height:100%;pointer-events:none;border-radius:inherit";
  const g = c.getContext("2d");
  if (!g) return;
  g.scale(scale, scale);
  g.strokeStyle = getComputedStyle(button).color;
  g.lineCap = "square";
  let top = 1;
  for (let i = 1; i < t.length; i++) top = Math.max(top, t.flow[i]!);
  for (let i = 1; i < t.length; i++) {
    const p = t.parent[i]!;
    const q = Math.sqrt(t.flow[i]! / top);
    g.globalAlpha = 0.25 + 0.75 * q;
    g.lineWidth = 0.5 + 1.9 * q;
    g.beginPath();
    g.moveTo(t.x[p]!, t.y[p]!);
    g.lineTo(t.x[i]!, t.y[i]!);
    g.stroke();
  }
  button.append(c);
  c.animate([{ opacity: 0.9 }, { opacity: 0.35, offset: 0.25 }, { opacity: 0 }], { duration: FADE_MS, easing: "ease-out" }).finished.catch(() => {}).finally(() => c.remove());
}

export function Press() {
  useEffect(() => {
    const down = (e: PointerEvent) => {
      const button = (e.target as Element | null)?.closest?.<HTMLElement>("[data-charge]");
      if (!button || (button as HTMLButtonElement).disabled || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
      const box = button.getBoundingClientRect();
      discharge(button, e.clientX - box.left - button.clientLeft, e.clientY - box.top - button.clientTop);
    };
    document.addEventListener("pointerdown", down);
    return () => document.removeEventListener("pointerdown", down);
  }, []);
  return null;
}
