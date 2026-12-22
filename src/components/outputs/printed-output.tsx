"use client";
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { Messages, PrintedBlock } from "@/lib/run/printed";
import { cn } from "@/lib/ui/format";

/** Longer tables show their first and last rows; one tap opens the rest. */
const WHOLE = 14;
const ENDS = 5;

function PrintedTable({ table }: { table: Extract<PrintedBlock, { kind: "table" }> }) {
  const [all, setAll] = useState(false);
  const { columns, rows, index, numeric } = table;
  const folded = !all && rows.length > WHOLE;
  const cellClass = (c: number) => (numeric[c] ? "text-right tabular-nums" : c < index ? "text-muted" : "");
  const row = (r: string[], key: number) => (
    <tr key={key}>
      {r.map((v, c) => (
        <td key={c} className={`max-w-[28rem] border-b border-line px-2 py-1 align-top first:pl-0 ${v.length > 48 ? "min-w-64" : "whitespace-nowrap"} ${cellClass(c)}`}>
          {v}
        </td>
      ))}
    </tr>
  );
  return (
    <div className="relative">
      <div className="overflow-x-auto pr-4">
        <table className="border-collapse font-mono text-xs">
          {columns.some(Boolean) && (
            <thead>
              <tr>
                {columns.map((c, i) => (
                  <th key={i} scope="col" className={`whitespace-nowrap border-b border-line px-2 py-1.5 font-medium text-muted first:pl-0 ${numeric[i] ? "text-right" : "text-left"}`}>
                    {c}
                  </th>
                ))}
              </tr>
            </thead>
          )}
          <tbody>
            {(folded ? rows.slice(0, ENDS) : rows).map(row)}
            {folded && (
              <tr>
                <td colSpan={columns.length} className="border-b border-line p-0">
                  <button type="button" onClick={() => setAll(true)} className="min-h-9 w-full whitespace-nowrap text-left text-muted hover:text-fg">
                    … {rows.length - 2 * ENDS} more rows
                  </button>
                </td>
              </tr>
            )}
            {folded && rows.slice(-ENDS).map((r, i) => row(r, rows.length + i))}
          </tbody>
        </table>
      </div>
      <div aria-hidden className="pointer-events-none absolute inset-y-0 right-0 w-6 bg-gradient-to-l from-raise to-transparent" />
    </div>
  );
}

function Block({ block }: { block: PrintedBlock }) {
  switch (block.kind) {
    case "heading":
      return <p className="pt-2 text-sm font-medium break-words first:pt-0">{block.text}</p>;
    case "table":
      return <PrintedTable table={block} />;
    case "pairs":
      return (
        // Two columns, so the values line up; a long name wraps before it takes half the width.
        <dl className="grid grid-cols-[fit-content(45%)_minmax(0,1fr)] gap-x-4 gap-y-1 text-sm">
          {block.rows.map(([name, value], i) => (
            <div key={i} className="contents">
              {name && <dt className="min-w-0 break-words text-muted">{name}</dt>}
              <dd className={cn("min-w-0 whitespace-pre-wrap break-words tabular-nums", !name && "col-span-2")}>{value}</dd>
            </div>
          ))}
        </dl>
      );
    case "passage":
      return (
        <div className="text-sm">
          <p className="text-xs text-muted">{block.label}</p>
          <p className="whitespace-pre-wrap break-words leading-relaxed">{block.text}</p>
        </div>
      );
    case "text":
      return <p className="text-sm leading-relaxed whitespace-pre-wrap break-words">{block.text}</p>;
    case "pre":
      return <pre className="overflow-x-auto font-mono text-[13px] leading-relaxed">{block.text}</pre>;
  }
}

/** An output taller than the screen shows its first part and a button for all of it (no scrolling inside the page). */
export function TallOutput({ children }: { children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const [tall, setTall] = useState(false);
  const [all, setAll] = useState(false);
  useEffect(() => {
    const inner = box.current?.firstElementChild;
    if (!inner) return;
    const measure = () => setTall(inner.scrollHeight > window.innerHeight * 0.8);
    measure();
    const seen = new ResizeObserver(measure);
    seen.observe(inner);
    return () => seen.disconnect();
  }, []);
  return (
    <>
      <div ref={box} className={`relative ${all ? "" : "max-h-[80vh] overflow-hidden"}`}>
        <div className="space-y-3 pb-1">{children}</div>
        {tall && !all && <div aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 h-12 bg-gradient-to-t from-raise to-transparent" />}
      </div>
      {tall && (
        <button type="button" onClick={() => setAll((v) => !v)} className="min-h-9 text-sm text-muted hover:text-fg">
          {all ? "Show less" : "Show all of the output"}
        </button>
      )}
    </>
  );
}

/** What a run printed, laid out: see src/lib/run/printed.ts. */
export function PrintedBlocks({ blocks }: { blocks: readonly PrintedBlock[] }) {
  return blocks.map((b, i) => <Block key={i} block={b} />);
}

/** What a run wrote besides its results: Pervestiga's own lines, then libraries' messages, folded. */
export function RunMessages({ messages, open }: { messages: Messages; open: boolean }) {
  const { ours, others } = messages;
  if (!ours.length && !others.length) return null;
  return (
    <div className="space-y-1 text-xs text-muted">
      {ours.map((l, i) => (
        <p key={i} className="break-words">{l}</p>
      ))}
      {others.length > 0 && (
        <details open={open}>
          <summary className="flex min-h-8 w-fit cursor-pointer items-center hover:text-fg">
            {others.length === 1 ? "1 message from the libraries" : `${others.length} messages from the libraries`}
          </summary>
          <ul className="space-y-1.5 pb-1 font-mono">
            {others.map((m, i) => (
              <li key={i} className="whitespace-pre-wrap break-words">
                {m.text}
                {m.times > 1 && <span className="text-faint"> ×{m.times}</span>}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
