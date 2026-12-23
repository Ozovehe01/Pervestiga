"use client";
import { useEffect, useState } from "react";

/** How far the keyboard covers what is fixed to the bottom of the window. */
export function useKeyboardInset(): number {
  const [inset, setInset] = useState(0);
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    // Where the bottom is, is measured on something fixed there: a browser that hides or shows its own bars as
    // the keyboard opens moves it, and the window's heights don't all follow.
    const probe = document.createElement("div");
    probe.setAttribute("aria-hidden", "true");
    probe.style.cssText = "position:fixed;top:0;bottom:0;left:0;width:0;visibility:hidden;pointer-events:none";
    document.body.append(probe);
    const update = () => {
      // Pinch-zoom shrinks visualViewport without a keyboard; don't lift fixed sheets.
      if (vv.scale > 1.01) return setInset(0);
      const diff = Math.round(probe.getBoundingClientRect().bottom - (vv.offsetTop + vv.height));
      // Mobile browser address/navigation bars shift the viewport by ~50–100px; virtual keyboards are >= 150px.
      setInset(diff >= 120 ? diff : 0);
    };
    // Its bars go on moving after the keyboard is up, not always saying so: looked at again until they rest.
    let later: ReturnType<typeof setTimeout>[] = [];
    const changed = () => {
      later.forEach(clearTimeout);
      update();
      later = [150, 350, 700].map((ms) => setTimeout(update, ms));
    };
    changed();
    const seen = new ResizeObserver(changed);
    seen.observe(probe);
    vv.addEventListener("resize", changed);
    vv.addEventListener("scroll", update);
    document.addEventListener("focusin", changed);
    document.addEventListener("focusout", changed);
    return () => {
      later.forEach(clearTimeout);
      seen.disconnect();
      probe.remove();
      vv.removeEventListener("resize", changed);
      vv.removeEventListener("scroll", update);
      document.removeEventListener("focusin", changed);
      document.removeEventListener("focusout", changed);
    };
  }, []);
  return inset;
}
