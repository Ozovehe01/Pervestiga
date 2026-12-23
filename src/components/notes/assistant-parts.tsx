"use client";
// The Assistant's pieces as the panel draws them: the user's message, the plan, what it did in the note,
// its narration and answer, the action buttons and the composer. Presentational only (no data access),
// so the landing's tour is made of the very same components (components/app/tour.tsx).
import Link from "next/link";
import { useEffect, useState, useRef } from "react";
import type { ActionDetail, AgentAction, AgentPlan, NoteProposal } from "@/lib/ai/agent";
import { diffHunks, lineDiff } from "@/lib/ai/fix";
import type { AskOption, UserAsk } from "@/lib/ai/ask";
import { ASSISTANT_LIMITS } from "@/lib/ai/assistant";
import { copyText } from "@/lib/ui/copy";
import { cn } from "@/lib/ui/format";
import { StaticCode } from "../code/static-code";
import { IconCheck, IconChevron, IconCopy, IconDatabase, IconMic, IconArrowUp, IconPen, IconSend, IconStop, IconTrash, IconUndo, IconX, Notice, Arc, Mark } from "../ui";
import { Markdown } from "../ui/markdown";
import { didLine, inOrder } from "@/lib/ai/agent-answer";
import { WithReferee } from "./referee-card";
import { AskedToSave } from "./github";
import { TerminalBlock } from "./terminal";
import { useApplyProposal } from "./proposal-context";
import { removeDataset } from "@/lib/data/datasets";

/** What waits for the user's tap, shown in the open; every other detail opens from its line. */
type Ask = Extract<ActionDetail, { kind: "proposal" | "delete_data" | "github" }>;
const isAsk = (d: ActionDetail | undefined): d is Ask => d?.kind === "proposal" || d?.kind === "delete_data" || d?.kind === "github";

/** 41 s, or 7 min 16 s. */
export const duration = (s: number) => (s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${s % 60} s`);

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

/** Written while it works and not read yet: outlined until it is, and it can be taken back. */
export function WaitingMessage({ text, onRemove }: { text: string; onRemove: () => void }) {
  return (
    <div className="flex items-center justify-end gap-1">
      <IconAction label="Take this message back" onClick={onRemove}>
        <IconX className="size-3.5" />
      </IconAction>
      <p className="max-w-[85%] whitespace-pre-wrap break-words rounded-2xl rounded-br-md border border-line px-3.5 py-2 text-[15px] leading-relaxed text-muted">{text}</p>
    </div>
  );
}

/** Each thing done in the note, one under the other; what failed carries its mark. Each opens to show what it was: the code, the change, what the run gave, the text. */
export function ActivityList({ actions, onGoToCell }: { actions: readonly AgentAction[]; onGoToCell: (id: string) => void }) {
  if (!actions.length) return null;
  return (
    <ul aria-label="Done in the note" className="space-y-0.5">
      {actions.map((a, i) => (
        <li key={i}>
          <ActivityRow action={a} onGoToCell={onGoToCell} />
        </li>
      ))}
    </ul>
  );
}

export function ActivityRow({ action: a, onGoToCell }: { action: AgentAction; onGoToCell: (id: string) => void }) {
  const [open, setOpen] = useState(false);
  const line = (
    <>
      <span className="min-w-0 truncate">
        {a.tone === "fail" && <span className="sr-only">Failed: </span>}
        {a.text}
      </span>
      {a.tone === "fail" && <Mark worked={false} className="text-fail" />}
      {a.detail && !isAsk(a.detail) && <IconChevron aria-hidden className={cn("ml-auto size-3 shrink-0 text-faint transition-transform", open && "rotate-90")} />}
    </>
  );
  const rowClass = "flex min-h-8 w-full items-center gap-2 text-left font-mono text-xs text-muted";
  return (
    <div>
      {(a.detail && !isAsk(a.detail)) || a.cellId ? (
        <button type="button" aria-expanded={a.detail ? open : undefined} onClick={() => (a.detail ? setOpen((o) => !o) : onGoToCell(a.cellId!))} className={cn(rowClass, "transition-colors hover:text-fg")}>
          {line}
        </button>
      ) : (
        <div className={rowClass}>{line}</div>
      )}
      {a.detail?.kind === "proposal" && <ProposalCard proposal={a.detail} />}
      {a.detail?.kind === "delete_data" && <DeleteDataCard name={a.detail.name} size={a.detail.size} />}
      {a.detail?.kind === "github" && (
        <AskCard label="Save to GitHub" icon={<IconSend className="size-3.5" />} title="The Assistant asks to save to GitHub">
          <AskedToSave folder={a.detail.folder} repo={a.detail.repo} message={a.detail.message} onPhone={a.detail.where === "phone"} />
        </AskCard>
      )}
      {open && a.detail && !isAsk(a.detail) && (
        <div className="mb-2 mt-1 space-y-1.5">
          <DetailView detail={a.detail} />
          {a.cellId && (
            <button type="button" onClick={() => onGoToCell(a.cellId!)} className="text-xs text-muted underline underline-offset-4 transition-colors hover:text-fg">
              Go to the cell
            </button>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * A question the Assistant put to the user (lib/ai/ask.ts), popped out above the composer: its own
 * options, the recommended one first. Picking one sends it; typing in the box answers it too.
 */
export function AskPrompt({ ask, onPick, onDismiss }: { ask: UserAsk; onPick: (o: AskOption) => void; onDismiss: () => void }) {
  useEffect(() => {
    // 1 to 4 pick an option, as in a question dialog (not while typing in a field); Escape hides it.
    const key = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (e.metaKey || e.ctrlKey || e.altKey || t?.closest("input, textarea, [contenteditable=true]")) return;
      if (e.key === "Escape") return onDismiss();
      const o = ask.options[Number(e.key) - 1];
      if (o) (e.preventDefault(), onPick(o));
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  });
  return (
    <section role="dialog" aria-label="The Assistant is asking you" className="pop-in mb-3 border-t border-line bg-bg">
      <header className="flex items-start gap-2 pt-3.5">
        <p className="min-w-0 flex-1 text-[15px] font-medium leading-snug text-fg">{ask.question}</p>
        <button type="button" onClick={onDismiss} aria-label="Hide the question" className="-mr-1.5 -mt-1 grid size-8 shrink-0 place-items-center rounded-lg text-faint hover:bg-tint hover:text-fg">
          <IconX className="size-4" />
        </button>
      </header>
      <div className="mt-2 divide-y divide-line border-y border-line">
        {ask.options.map((o, i) => (
          <button
            key={o.label}
            type="button"
            onClick={() => onPick(o)}
            className="flex min-h-12 w-full items-start gap-3 py-2.5 text-left text-fg transition-colors hover:bg-tint focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-fg/40"
          >
            <span aria-hidden className="mt-0.5 w-4 shrink-0 text-center font-mono text-xs text-faint">{i + 1}</span>
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-medium">{o.label}</span>
              {o.description && <span className="block text-xs leading-snug text-muted">{o.description}</span>}
            </span>
          </button>
        ))}
      </div>
      <p className="pt-2 text-xs text-faint">Or type your own answer below.</p>
    </section>
  );
}

/** The frame the Assistant's asks share: a line down its side, its title, its body, and its buttons. */
function AskCard({ label, icon, title, aside, children, actions }: { label: string; icon: React.ReactNode; title: React.ReactNode; aside?: React.ReactNode; children?: React.ReactNode; actions?: React.ReactNode }) {
  return (
    <section aria-label={label} className="mb-3 ml-6 mt-2 border-l-2 border-fg/70 pl-3.5">
      <header className="flex min-w-0 items-center gap-2 text-xs">
        <span aria-hidden className="flex shrink-0 text-muted">{icon}</span>
        <span className="min-w-0 truncate text-muted">{title}</span>
        {aside && <span className="ml-auto shrink-0 text-faint">{aside}</span>}
      </header>
      {children && <div className="pt-2.5">{children}</div>}
      {actions && <div className="flex flex-wrap items-center gap-2 pt-3">{actions}</div>}
    </section>
  );
}

const BUTTON = "relative inline-flex h-8 items-center gap-1.5 rounded-md px-3 text-xs font-medium transition-colors disabled:opacity-60";

/** How a failed tap says so, next to its button. */
function TapFailed({ children }: { children: React.ReactNode }) {
  return (
    <span role="alert" className="inline-flex items-center gap-1 text-xs text-fg">
      <IconX className="size-3.5 text-fail" />
      {children}
    </span>
  );
}

/**
 * A change proposed to another note: what would be added and where, shown as an insertion, with Apply.
 * Nothing changes there until the user taps it; a second tap (or a reload) never adds it twice.
 */
export function ProposalCard({ proposal }: { proposal: NoteProposal }) {
  const apply = useApplyProposal();
  const [state, setState] = useState<"idle" | "working" | "applied" | "already" | "failed">("idle");
  const where = proposal.after ? `under “${proposal.after}”` : "at the end";
  const done = state === "applied" || state === "already";
  const note = (
    <Link href={`/n/${proposal.noteId}`} className="font-medium text-fg underline-offset-2 hover:underline">
      {proposal.title}
    </Link>
  );
  return (
    <AskCard
      label={`Proposed change to ${proposal.title}`}
      icon={<IconPen className="size-3.5" />}
      title={<>Proposed for {note}</>}
      aside={where}
      actions={
        apply && (
          <>
            {done ? (
              <span className="inline-flex h-8 items-center gap-1.5 text-xs text-fg">
                <IconCheck className="size-3.5 text-ok" />
                {state === "already" ? "Already in that note" : "Applied"}
                <span className="text-faint">·</span>
                <Link href={`/n/${proposal.noteId}`} className="text-muted underline-offset-2 hover:text-fg hover:underline">Open the note</Link>
              </span>
            ) : (
              <button
                type="button"
                disabled={state === "working"}
                onClick={async () => {
                  setState("working");
                  try {
                    setState(await apply(proposal));
                  } catch {
                    setState("failed");
                  }
                }}
                className={cn(BUTTON, "bg-fg text-bg hover:bg-fg/85")}
              >
                {state === "working" && <Arc className="size-3.5" />}
                Apply to {proposal.title}
              </button>
            )}
            {state === "failed" && <TapFailed>It couldn’t be applied. Try again.</TapFailed>}
          </>
        )
      }
    >
      {/* An insertion, as in a diff: the bar marks what's new. */}
      <div aria-label="What would be added" className="max-h-[240px] overflow-auto border-l-2 border-ok/70 pl-3 text-sm">
        <Markdown>{proposal.text}</Markdown>
      </div>
    </AskCard>
  );
}

/**
 * A Data library file the Assistant asked to delete: gone only when the user taps Delete; Keep it says no.
 * Neutral, not red: in this app red means something failed, and the words and the icon say what this is.
 */
export function DeleteDataCard({ name, size }: { name: string; size: number }) {
  const [state, setState] = useState<"idle" | "working" | "deleted" | "kept" | "failed">("idle");
  const mb = size >= 1048576 ? `${(size / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(size / 1024))} KB`;
  if (state === "deleted" || state === "kept")
    return (
      <p role="status" className="mb-2 ml-6 mt-1 inline-flex items-center gap-1.5 text-xs text-muted">
        {state === "deleted" ? <IconCheck className="size-3.5 text-ok" /> : <IconX className="size-3.5 text-faint" />}
        {state === "deleted" ? <>Deleted <span className="font-mono text-fg">{name}</span> from your Data library.</> : <>Kept <span className="font-mono text-fg">{name}</span>. Nothing was deleted.</>}
      </p>
    );
  return (
    <AskCard
      label={`Delete ${name} from your Data library?`}
      icon={<IconTrash className="size-3.5" />}
      title="The Assistant asks to delete a file"
      actions={
        <>
          <button
            data-charge
            type="button"
            disabled={state === "working"}
            onClick={async () => {
              setState("working");
              try {
                await removeDataset(name);
                setState("deleted");
              } catch {
                setState("failed");
              }
            }}
            className={cn(BUTTON, "border border-line text-fg hover:bg-tint")}
          >
            {state === "working" ? <Arc className="size-3.5" /> : <IconTrash className="size-3.5" />}
            Delete {name}
          </button>
          <button type="button" disabled={state === "working"} onClick={() => setState("kept")} className={cn(BUTTON, "text-muted hover:bg-tint hover:text-fg")}>
            Keep it
          </button>
          {state === "failed" && <TapFailed>It couldn’t be deleted. Try again.</TapFailed>}
        </>
      }
    >
      <div className="flex min-w-0 items-center gap-2.5 rounded-md border border-line bg-bg px-3 py-2">
        <IconDatabase aria-hidden className="size-4 shrink-0 text-muted" />
        <span className="min-w-0 truncate font-mono text-sm text-fg">{name}</span>
        <span className="ml-auto shrink-0 text-xs tabular-nums text-faint">{mb}</span>
      </div>
      <p className="mt-2 text-xs leading-relaxed text-muted">Cells that open it by name won’t find it any more. This can’t be undone.</p>
    </AskCard>
  );
}

/** A thing done, opened: the code it added, the change it made (a line diff), what a run gave, or the text it wrote. */
export function DetailView({ detail }: { detail: Exclude<ActionDetail, Ask> }) {
  const box = "max-h-[300px] overflow-auto border-l-2 border-line";
  if (detail.kind === "code") return <div className={cn(box, "px-3")}><StaticCode code={detail.code} language={detail.language} label="Code it added" /></div>;
  if (detail.kind === "text") return <div className={cn(box, "px-3 py-2 text-sm")}><Markdown>{detail.text}</Markdown></div>;
  if (detail.kind === "output") return <pre className={cn(box, "whitespace-pre-wrap break-words px-3 py-2 font-mono text-xs leading-relaxed text-fg")}>{detail.text}</pre>;
  if (detail.kind === "terminal") return <TerminalBlock command={detail.command} output={detail.output} exit={detail.exit} />;
  const hunks = diffHunks(lineDiff(detail.before, detail.after));
  return (
    <pre aria-label="What it changed" className={cn(box, "py-1.5 font-mono text-xs leading-relaxed")}>
      {hunks.length === 0 && <div className="px-3 text-muted">No change.</div>}
      {hunks.map((h, i) =>
        h === null ? (
          <div key={i} className="px-3 text-faint">⋯</div>
        ) : (
          <div key={i} className={cn("flex px-2", h.kind === "add" && "bg-tint text-fg", h.kind === "del" && "text-muted line-through decoration-faint", h.kind === "same" && "text-faint")}>
            <span aria-hidden className="w-4 shrink-0 select-none">{h.kind === "add" ? "+" : h.kind === "del" ? "−" : " "}</span>
            <span className="whitespace-pre-wrap break-words">{h.text || " "}</span>
          </div>
        ),
      )}
    </pre>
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

/** What it said and what it did, in the order it happened. */
export function Told({ narration, actions, onGoToCell }: { narration: readonly string[]; actions: readonly AgentAction[]; onGoToCell: (id: string) => void }) {
  return (
    <div className="space-y-3">
      {inOrder(narration, actions).map((x, i) => (typeof x === "string" ? <Narration key={i} text={x} /> : <ActivityList key={i} actions={x} onGoToCell={onGoToCell} />))}
    </div>
  );
}

/** What it says while it works: Markdown, quieter than the answer. */
export function Narration({ text }: { text: string }) {
  return (
    <div className="break-words text-sm leading-relaxed text-muted [&_.prose-notes]:text-muted">
      <WithReferee text={text} />
    </div>
  );
}

export function Reply({ text }: { text: string }) {
  return (
    <div className="break-words text-[15px] leading-relaxed text-fg">
      <WithReferee text={text} />
    </div>
  );
}

export function Actions({ children }: { children: React.ReactNode }) {
  return <div className="-ml-2 flex items-center gap-0.5 text-muted">{children}</div>;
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

export function RoundButton({ label, onClick, disabled, tone = "primary", children }: { label: string; onClick: () => void; disabled?: boolean; tone?: "primary" | "neutral"; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      title={label}
      data-charge
      className={cn(
        "relative flex size-9 shrink-0 items-center justify-center rounded-lg transition-[background-color,opacity] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-fg/40 disabled:opacity-30",
        tone === "primary" ? "bg-fg text-bg" : "bg-tint text-fg hover:bg-line",
      )}
    >
      {children}
    </button>
  );
}

/** How many bars the voice pattern shows: the last seconds of sound, the newest at the right (a narrow box shows fewer). */
const BARS = 120;

/** The sound being heard, as bars moving left: the microphone's own level where the browser gives it, else the words arriving (lib/ui/use-speech.ts). */
export function VoiceBars({ level }: { level: { readonly current: number } }) {
  const box = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const heights: number[] = Array(BARS).fill(0);
    const t = setInterval(() => {
      heights.shift();
      heights.push(level.current);
      heights.forEach((h, i) => {
        const bar = box.current?.children[i] as HTMLElement | undefined;
        if (bar) bar.style.transform = `scaleY(${Math.max(0.1, Math.min(1, h))})`;
      });
    }, 70);
    return () => clearInterval(t);
  }, [level]);
  return (
    <span ref={box} aria-hidden className="flex h-6 min-w-0 flex-1 items-center justify-end gap-[2px] overflow-hidden">
      {Array.from({ length: BARS }, (_, i) => (
        <span key={i} className="h-full w-[2px] shrink-0 bg-fg" style={{ transform: "scaleY(0.1)" }} />
      ))}
    </span>
  );
}

/**
 * The box: grows with what you write; Enter sends (Shift+Enter for a new line; on a phone, the
 * button). The microphone turns its row into the sound being heard, with Cancel and Done; what was
 * heard is left in the box to read and send. While the Assistant works it can still be written to,
 * and Stop is beside Send.
 */
export function Composer({ field, value, listening, onChange, onSend, working, onStop, mic, github }: {
  field: React.RefObject<HTMLTextAreaElement | null>;
  value: string;
  listening: { seconds: number; on: boolean; level: { readonly current: number } } | null;
  onChange: (v: string) => void;
  onSend: () => void;
  working: boolean;
  onStop: () => void;
  mic: { start: () => void; finish: () => void; cancel: () => void } | null;
  /** Opens a repository to work on, or saves what was made. */
  github: { open: boolean; toggle: () => void };
}) {
  useEffect(() => {
    const el = field.current;
    if (!el || !el.scrollHeight) return; // hidden: measured when it shows
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 200)}px`;
  });
  const fine = typeof window !== "undefined" && window.matchMedia?.("(pointer: fine)").matches;
  return (
    <div className="rounded-2xl border border-line bg-raise transition-[border-color] focus-within:border-faint">
      <textarea
        ref={field}
        value={value}
        readOnly={listening !== null}
        onChange={(e) => onChange(e.target.value.slice(0, ASSISTANT_LIMITS.maxRequestChars))}
        onKeyDown={(e) => {
          if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
          if (e.metaKey || e.ctrlKey || (fine && !e.shiftKey)) {
            e.preventDefault();
            onSend();
          }
        }}
        rows={1}
        placeholder={listening !== null ? (listening.on ? "Listening…" : "Starting the microphone…") : working ? "Add something, or change its course" : "Ask, or say what to do"}
        aria-label="Ask, or say what to do"
        className="block max-h-[200px] min-h-12 w-full resize-none bg-transparent px-4 pt-3 text-[15px] leading-relaxed text-fg outline-none placeholder:text-faint"
      />
      <div className="flex items-center justify-end gap-1 px-2 pb-2 pt-1">
        {listening === null && (
          <button type="button" aria-expanded={github.open} onClick={github.toggle} className="mr-auto min-h-9 rounded-lg px-2 text-[13px] text-muted transition-colors hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-fg/40">
            GitHub
          </button>
        )}
        {mic && listening === null && (
          <IconAction label="Speak" onClick={mic.start}>
            <IconMic className="size-[18px]" />
          </IconAction>
        )}
        {mic && listening !== null && (
          <>
            <IconAction label="Cancel" onClick={mic.cancel}>
              <IconX className="size-4" />
            </IconAction>
            <VoiceBars level={listening.level} />
            <span className="px-1.5 font-mono text-xs tabular-nums text-muted">
              {Math.floor(listening.seconds / 60)}:{String(listening.seconds % 60).padStart(2, "0")}
            </span>
          </>
        )}
        {listening !== null && mic ? (
          <RoundButton label="Done: put the words in the box" onClick={mic.finish}>
            <IconCheck className="size-4" />
          </RoundButton>
        ) : (
          <>
            {working && (
              <RoundButton label="Stop" onClick={onStop} tone="neutral">
                <IconStop className="size-3.5" />
              </RoundButton>
            )}
            {(!working || value.trim()) && (
              <RoundButton label="Send" onClick={onSend} disabled={!value.trim()}>
                <IconArrowUp className="size-[18px]" />
              </RoundButton>
            )}
          </>
        )}
      </div>
    </div>
  );
}

/** "Worked 41 s · ran 2 cells · wrote in the note". */
export function workedLine(secs: number, actions: readonly AgentAction[]): string {
  const ran = actions.filter((a) => a.text.startsWith("Ran cell")).length;
  const failed = actions.filter((a) => a.tone === "fail").length;
  const wrote = actions.some((a) => a.text.startsWith("Wrote in the note") || a.text.includes("note’s text") || a.text.startsWith("Removed text"));
  const parts = [`Worked ${duration(secs)}`];
  if (ran) parts.push(`ran ${ran} cell${ran === 1 ? "" : "s"}`);
  if (wrote) parts.push("wrote in the note");
  if (failed) parts.push(`${failed} failed on the way`);
  return parts.join(" · ");
}

/** What it's doing right now, while it works: the charge crossing (Arc), the step in words, and the time so far. */
export function WorkingLine({ doing, secs }: { doing: string; secs: number }) {
  return (
    <div role="status" className="flex items-center gap-2.5 text-sm">
      <Arc className="size-3.5" />
      <span className="min-w-0 truncate">{doing}</span>
      <span className="ml-auto shrink-0 font-mono text-xs text-faint">{duration(secs)}</span>
    </div>
  );
}

/**
 * A request under way, read like a colleague's messages: what it says, as it says it, and between
 * the words what it did, folded into one line each time ("Ran 5 commands"). Under them, the line of
 * what it's doing now; a tap opens the plan and the command that is running. No command, code or
 * output shows unless it's opened. Cards that ask the user something are always in view.
 */
export function WorkingThoughts({
  doing,
  secs,
  plan,
  narration,
  actions,
  live,
  onGoToCell,
}: {
  doing: string;
  secs: number;
  plan?: AgentPlan;
  narration: readonly string[];
  actions: readonly AgentAction[];
  /** The command running now, and the end of what it has printed. */
  live?: { command: string; output: string };
  onGoToCell: (id: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const cards = actions.filter((a) => isAsk(a.detail));
  const steps = actions.filter((a) => !isAsk(a.detail));
  const more = Boolean(plan || live);

  return (
    <div className="space-y-3">
      {inOrder(narration, steps).map((x, i) => (typeof x === "string" ? <Reply key={i} text={x} /> : <DidLine key={i} actions={x} onGoToCell={onGoToCell} />))}
      {cards.length > 0 && <ActivityList actions={cards} onGoToCell={onGoToCell} />}
      {more ? (
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen((o) => !o)}
          className="flex min-h-9 w-full items-center gap-2 rounded-lg text-left text-sm transition-colors hover:bg-tint/60"
        >
          <Arc className="size-3.5" />
          <span className="min-w-0 flex-1 truncate">{doing}</span>
          <span className="shrink-0 font-mono text-xs text-faint">{duration(secs)}</span>
          <IconChevron aria-hidden className={cn("size-3.5 shrink-0 text-faint transition-transform", open && "rotate-90")} />
        </button>
      ) : (
        <WorkingLine doing={doing} secs={secs} />
      )}
      {open && more && (
        <div className="space-y-3">
          {plan && <PlanList plan={plan} working />}
          {live && <TerminalBlock command={live.command} output={live.output.split("\n").slice(-12).join("\n")} live />}
        </div>
      )}
    </div>
  );
}

/** What it did between two things it said: one thing as its own line, more as one line that opens to them. */
function DidLine({ actions, onGoToCell }: { actions: readonly AgentAction[]; onGoToCell: (id: string) => void }) {
  const [open, setOpen] = useState(false);
  if (actions.length === 1) return <ActivityRow action={actions[0]!} onGoToCell={onGoToCell} />;
  return (
    <div>
      <button type="button" aria-expanded={open} onClick={() => setOpen((o) => !o)} className="flex min-h-8 w-full items-center gap-2 text-left font-mono text-xs text-muted transition-colors hover:text-fg">
        <span className="min-w-0 truncate">{didLine(actions)}</span>
        <IconChevron aria-hidden className={cn("ml-auto size-3 shrink-0 text-faint transition-transform", open && "rotate-90")} />
      </button>
      {open && (
        <div className="border-l border-line pl-3">
          <ActivityList actions={actions} onGoToCell={onGoToCell} />
        </div>
      )}
    </div>
  );
}

/** The model under the chat box: its name and a chevron; a tap opens the menu. */
export function ModelTrigger({ name, open, onClick }: { name: string; open: boolean; onClick: () => void }) {
  return (
    <button type="button" aria-haspopup="menu" aria-expanded={open} aria-label={`Model: ${name}`} onClick={onClick} className={cn("inline-flex min-h-8 items-center gap-1 rounded-md px-2 transition-colors hover:bg-tint hover:text-fg", open && "bg-tint text-fg")}>
      {name}
      <IconChevron className={cn("size-3 transition-transform", open ? "-rotate-90" : "rotate-90")} />
    </button>
  );
}

/** A finished request: the steps folded into one line, the answer, then Copy, Undo and Delete. */
export function Finished({ secs, narration, actions, plan, answer, failed, stopped, canUndo, undoElsewhere, undone, onUndo, onDelete, onGoToCell }: {
  secs: number;
  narration: readonly string[];
  actions: readonly AgentAction[];
  plan?: AgentPlan;
  answer: string;
  failed?: { message: string; offer?: string; onRetry?: () => void };
  stopped?: boolean;
  canUndo: boolean;
  /** It changed files on the user's phone: only the Android app can put those back. */
  undoElsewhere?: boolean;
  undone?: "working" | "done" | "failed";
  onUndo: () => void;
  onDelete: () => void;
  onGoToCell: (id: string) => void;
}) {
  return (
    <div className="space-y-3">
      {(actions.length > 0 || narration.length > 0) && (
        <details className="group">
          <summary className="flex min-h-8 cursor-pointer list-none items-center gap-2 text-sm text-muted transition-colors hover:text-fg [&::-webkit-details-marker]:hidden">
            <IconChevron className="size-3.5 transition-transform group-open:rotate-90" />
            {workedLine(secs, actions)}
          </summary>
          <div className="mt-2 max-h-[320px] space-y-3 overflow-y-auto pr-1">
            {plan && <PlanList plan={plan} />}
            <Told narration={narration} actions={actions} onGoToCell={onGoToCell} />
          </div>
        </details>
      )}
      {answer && <Reply text={answer} />}
      {failed && (
        <>
          <Notice actions={failed.onRetry ? [{ label: "Try again", onClick: failed.onRetry }] : []}>{failed.message}</Notice>
        </>
      )}
      {stopped && <p className="text-sm text-muted">Stopped.</p>}
      <Actions>
        {answer && <CopyAction text={answer} />}
        {canUndo && undone !== "done" && (
          <IconAction label={undone === "failed" ? "Undo didn’t finish. Try again" : "Undo everything it changed"} onClick={onUndo} disabled={undone === "working"}>
            {undone === "working" ? <Arc /> : <IconUndo className="size-4" />}
          </IconAction>
        )}
        {undone === "done" && <span className="px-2 text-xs text-faint">Undone</span>}
        {undoElsewhere && <span className="px-2 text-xs text-faint">It changed files on your phone. Undo it in the Android app.</span>}
        <IconAction label="Delete" onClick={onDelete}><IconTrash className="size-4" /></IconAction>
      </Actions>
    </div>
  );
}
