"use client";
import { useEffect, useState } from "react";

/** Distance from the layout viewport's bottom to the visual viewport's bottom (the keyboard height). */
export function useKeyboardInset(): number {
  const [inset, setInset] = useState(0);
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const update = () => {
      // Pinch-zoom shrinks visualViewport without a keyboard; don't lift fixed sheets.
      if (vv.scale > 1.01) {
        setInset(0);
        return;
      }
      // Measure against the layout viewport (the containing block of `fixed inset-0`), not window.innerHeight.
      const layoutH = document.documentElement.clientHeight || window.innerHeight;
      const diff = Math.round(layoutH - (vv.offsetTop + vv.height));
      // Mobile browser address/navigation bars shift the viewport by ~50–100px; virtual keyboards are >= 150px.
      setInset(diff >= 120 ? diff : 0);
    };
    const onFocusOut = () => setTimeout(update, 150);
    update();
    vv.addEventListener("resize", update);
    vv.addEventListener("scroll", update);
    window.addEventListener("resize", update);
    document.addEventListener("focusout", onFocusOut);
    return () => {
      vv.removeEventListener("resize", update);
      vv.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
      document.removeEventListener("focusout", onFocusOut);
    };
  }, []);
  return inset;
}
