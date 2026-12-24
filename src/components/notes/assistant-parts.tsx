"use client";
// The Assistant's pieces as the app draws them, for the landing's tour (components/app/tour.tsx): the
// user's message and the plan. Presentational only (no data access).
import { useState } from "react";
import type { AgentPlan } from "@/lib/ai/agent";
import { copyText } from "@/lib/ui/copy";
import { cn } from "@/lib/ui/format";
import { IconCheck, IconCopy, IconMic, Arc, Mark } from "../ui";

/** What was asked, as a bubble on the right; Copy under it (always on touch, on hover or focus with a mouse). */
export function UserMessage({ text, voice }: { text: string; voice: boolean }) {
  return (
    <div className="group/ask flex flex-col items-end">
      <p className="max-w-[85%] whitespace-pre-wrap break-words rounded-2xl rounded-br-md bg-tint px-3.5 py-2 text-[15px] leading-relaxed text-fg">
        {voice && <IconMic aria-label="Spoken" className="-mt-0.5 mr-1.5 inline size-3.5 text-faint" />}
        {text}
      </p>
      <div className="-mb-2 mt-0.5 transition-opacity [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:focus-within:opacity-100 [@media(hover:hover)]:group-hover/ask:opacity-100">
        <CopyAction text={text} label="Copy message" />
      </div>
    </div>
  );
}

/** The plan as a checklist: finished steps ticked, the one it's on turning (while it works), the rest waiting. */
export function PlanList({ plan, working = false }: { plan: AgentPlan; working?: boolean }) {
  return (
    <ol aria-label="Plan" className="space-y-1">
      {plan.steps.map((step, i) => {
        const done = i < plan.done;
        const now = working && i === plan.done;
        return (
          <li key={i} className="flex items-start gap-2.5 text-sm">
            <span aria-hidden className="mt-[3px] flex size-4 shrink-0 items-center justify-center">
              {done ? <Mark worked className="text-ok" /> : now ? <Arc className="size-3.5" /> : <Mark worked={null} className="text-faint" />}
            </span>
            <span className={cn("leading-relaxed", done ? "text-muted" : now ? "text-fg" : "text-muted")}>
              <span className="sr-only">{done ? "Done: " : now ? "Doing: " : "To do: "}</span>
              {step}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

export function IconAction({ label, onClick, disabled, children }: { label: string; onClick: () => void; disabled?: boolean; children: React.ReactNode }) {
  return (
    <button type="button" onClick={onClick} disabled={disabled} aria-label={label} title={label} data-charge className="relative flex size-9 items-center justify-center rounded-lg text-muted transition-colors hover:bg-tint hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-fg/40 disabled:pointer-events-none disabled:opacity-40">
      {children}
    </button>
  );
}

export function CopyAction({ text, label = "Copy" }: { text: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <IconAction label={copied ? "Copied" : label} onClick={() => void copyText(text).then((ok) => ok && (setCopied(true), setTimeout(() => setCopied(false), 1500)))}>
      {copied ? <IconCheck className="size-4" /> : <IconCopy className="size-4" />}
    </IconAction>
  );
}
