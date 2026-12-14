"use client";
// The reading pages' tools (legal-page.tsx): headings you can link to (/guide#the-referee scrolls
// there) and, on a wide screen, a contents column that follows the reader. Read from the page
// itself, so every reading page gets them. Finding a word is the browser's own find.
import { useEffect, useState } from "react";

/** Scrolls to the heading the address names, on load (once the page is laid out) and on hash change. */
export function OpenFromHash() {
  useEffect(() => {
    const go = () => {
      const id = decodeURIComponent(window.location.hash.slice(1));
      if (id) document.getElementById(id)?.scrollIntoView({ block: "start" });
    };
    const t = setTimeout(go, 0);
    window.addEventListener("hashchange", go);
    return () => (clearTimeout(t), window.removeEventListener("hashchange", go));
  }, []);
  return null;
}

type Entry = { id: string; title: string; group: string };

/** The contents column (wide screens): every topic, grouped by section, the one in view marked. */
export function ReadingTools() {
  const [entries, setEntries] = useState<Entry[]>([]);
  const [current, setCurrent] = useState<string | null>(null);

  useEffect(() => {
    const topics = [...document.querySelectorAll<HTMLHeadingElement>("main .reading h3[id]")];
    setEntries(topics.map((h) => ({ id: h.id, title: h.textContent?.replace(/^#/, "") ?? h.id, group: h.closest("section")?.getAttribute("aria-label") ?? "" })));
    // The topic in view: the last heading that has passed the upper third of the screen.
    const spy = () => {
      const line = window.innerHeight / 3;
      let id: string | null = null;
      for (const h of topics) if (h.getBoundingClientRect().top < line) id = h.id;
      setCurrent(id ?? topics[0]?.id ?? null);
    };
    spy();
    window.addEventListener("scroll", spy, { passive: true });
    return () => window.removeEventListener("scroll", spy);
  }, []);

  if (entries.length <= 2) return null;
  return (
    <nav aria-label="On this page" className="fixed top-28 hidden w-52 xl:block" style={{ left: "calc(50% + 380px)" }}>
      <p className="eyebrow mb-2">On this page</p>
      <ul className="max-h-[70dvh] space-y-0.5 overflow-y-auto border-l border-line">
        {entries.map((e, i) => (
          <li key={e.id}>
            {e.group && e.group !== entries[i - 1]?.group && <p className="mb-0.5 mt-3 pl-3 text-[11px] uppercase tracking-wide text-faint first:mt-0">{e.group}</p>}
            <a
              href={`#${e.id}`}
              aria-current={current === e.id ? "location" : undefined}
              className={`-ml-px block border-l py-1 pl-3 text-[13px] transition-colors ${current === e.id ? "border-fg text-fg" : "border-transparent text-muted hover:text-fg"}`}
            >
              {e.title}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}
