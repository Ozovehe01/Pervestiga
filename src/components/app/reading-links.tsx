"use client";
// The reading pages' contents (legal-page.tsx): at the left of a wide screen, the part being read marked;
// folded on a phone. Every heading can be linked to (/guide#the-referee). Finding a word is the browser's own find.
import { useEffect, useState } from "react";
import { IconChevron } from "../ui";
import { cn } from "@/lib/ui/format";

/** Scrolls to the heading the address names, once the page is laid out. */
export function OpenFromHash() {
  useEffect(() => {
    const id = decodeURIComponent(window.location.hash.slice(1));
    const t = setTimeout(() => id && document.getElementById(id)?.scrollIntoView({ block: "start" }), 0);
    return () => clearTimeout(t);
  }, []);
  return null;
}

export type Part = { id: string; title: string; topics: readonly { id: string; title: string }[] };

export function ReadingContents({ parts, fold }: { parts: readonly Part[]; /** Also on a phone, folded: for a page long enough to need it. */ fold: boolean }) {
  const [at, setAt] = useState<string | null>(null);

  useEffect(() => {
    const headings = [...document.querySelectorAll<HTMLHeadingElement>("main .reading :is(h2, h3)[id]")];
    // The part in view: the last heading that has passed the upper third of the screen; at the very end, the last one.
    const look = () => {
      const line = window.innerHeight / 3;
      const end = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 2;
      setAt((end ? headings.at(-1) : headings.findLast((h) => h.getBoundingClientRect().top < line))?.id ?? null);
    };
    look();
    window.addEventListener("scroll", look, { passive: true });
    return () => window.removeEventListener("scroll", look);
  }, []);

  const list = (row: string) =>
    parts.map((p) => (
      <li key={p.id}>
        <Go id={p.id} at={at} head={p.topics.length > 0} className={row}>{p.title}</Go>
        {p.topics.length > 0 && (
          <ul className="pb-2.5">
            {p.topics.map((t) => (
              <li key={t.id}>
                <Go id={t.id} at={at} className={row}>{t.title}</Go>
              </li>
            ))}
          </ul>
        )}
      </li>
    ));

  return (
    <nav aria-label="On this page" className="lg:sticky lg:top-8">
      {fold && (
        <details className="group mt-8 border-y border-line lg:hidden" onClick={(e) => (e.target as Element).closest("a") && e.currentTarget.removeAttribute("open")}>
          <summary className="flex h-13 cursor-pointer list-none items-center justify-between text-[15px] font-medium [&::-webkit-details-marker]:hidden">
            On this page
            <IconChevron aria-hidden className="size-4 rotate-90 text-muted transition-transform group-open:-rotate-90" />
          </summary>
          <ul className="pb-3">{list("min-h-11 items-center text-[15px]")}</ul>
        </details>
      )}
      <ul className="hidden max-h-[calc(100dvh-4rem)] overflow-y-auto pr-6 [scrollbar-width:thin] lg:block">{list("py-[5px] text-[14px] leading-snug")}</ul>
    </nav>
  );
}

function Go({ id, at, head, className, children }: { id: string; at: string | null; /** A section with topics under it. */ head?: boolean; className: string; children: React.ReactNode }) {
  const here = at === id;
  return (
    <a href={`#${id}`} aria-current={here ? "location" : undefined} className={cn("flex transition-colors hover:text-fg", className, head ? "font-semibold text-fg" : here ? "text-fg" : "text-muted", here && "underline decoration-1 underline-offset-[0.3em]")}>
      {children}
    </a>
  );
}
