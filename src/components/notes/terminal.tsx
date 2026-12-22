"use client";
// The workspace's terminal (lib/ai/machine.ts): the same shell the Assistant works in. Every command is a
// block of its own, whoever gave it: what was typed, what it printed, how it ended. The folder and the
// variables carry over from one to the next.
import { useCallback, useEffect, useRef, useState } from "react";
import { plainOutput, shortFolder, type Machine, type TerminalJob } from "@/lib/ai/machine";
import { commandShown } from "@/lib/ai/github";
import { cn } from "@/lib/ui/format";
import { IconSend, IconStop, Notice, Arc, TextButton } from "../ui";
import { CopyAction } from "./assistant-parts";
import { GitHubPart } from "./github";

/** How a command ended, in a word or two; nothing when it simply worked. */
function ended(done: TerminalJob["done"]): string {
  if (!done) return "";
  if (done.why) return done.why === "stopped" ? "stopped" : done.why === "limit" ? "out of time" : "ended";
  return done.exit === 0 ? "" : `failed (${done.exit})`;
}

/** One command and what it printed. `live`: still going. */
export function TerminalBlock({ command, output, exit, status, live, cut, onStop }: { command: string; output: string; exit?: number | null; status?: string; live?: boolean; cut?: boolean; onStop?: () => void }) {
  const said = status ?? (exit ? `failed (${exit})` : "");
  return (
    <div className="border-l-2 border-line pl-3 font-mono text-xs leading-relaxed" data-live={live || undefined}>
      <div className="flex items-start gap-2">
        <pre className="min-w-0 flex-1 whitespace-pre-wrap break-words text-fg">
          <span aria-hidden className="select-none text-faint">$ </span>
          {commandShown(command)}
        </pre>
        {live && <Arc className="mt-0.5 size-3.5 shrink-0" />}
        {said && <span className={cn("shrink-0", exit || said.startsWith("failed") ? "text-fail" : "text-faint")}>{said}</span>}
        {onStop && (
          <button type="button" onClick={onStop} className="-my-1 inline-flex min-h-8 shrink-0 items-center gap-1.5 rounded-md px-2 text-muted transition-colors hover:bg-tint hover:text-fg">
            <IconStop aria-hidden className="size-3" />
            Stop
          </button>
        )}
      </div>
      {cut && <p className="text-faint">Earlier output not shown</p>}
      {output.trim() && <pre className="mt-1 max-h-[320px] overflow-auto whitespace-pre-wrap break-words text-muted">{output.replace(/\s+$/, "")}</pre>}
    </div>
  );
}

const TRY = [
  { label: "See my files", command: "ls -lh" },
  { label: "Check Python", command: "python3 --version && pip list | wc -l" },
];

/** The user's own terminal, on the note's machine. `busy`: the Assistant is working, so it may be typing here too. */
export function Terminal({ machine, busy, title }: { machine: Machine; busy: boolean; /** The note's, to name a repository made from it. */ title: () => Promise<string> }) {
  /** The GitHub part is open: the name a repository made from this folder starts with. */
  const [github, setGithub] = useState<string | null>(null);
  const [jobs, setJobs] = useState<TerminalJob[] | null>(null);
  const [cwd, setCwd] = useState("");
  const [asleep, setAsleep] = useState(false);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [typed, setTyped] = useState<string[]>([]);
  const at = useRef(-1);
  const end = useRef<HTMLDivElement>(null);
  const live = useRef(true);
  const field = useRef<HTMLTextAreaElement>(null);

  const look = useCallback(async () => {
    try {
      const now = await machine.ask({ op: "jobs" });
      if (!live.current) return;
      setJobs(now.jobs);
      setCwd(now.cwd);
      setAsleep(!!now.asleep);
      setProblem(null);
    } catch (e) {
      if (live.current) setProblem(e instanceof Error ? e.message : "The terminal didn’t answer.");
    }
  }, [machine]);

  const going = !!sending || !!jobs?.some((j) => !j.done);
  // Read again while something runs, and less often while the Assistant works; still otherwise.
  useEffect(() => {
    live.current = true;
    void look();
    return () => void (live.current = false);
  }, [look]);
  useEffect(() => {
    if (!going && !busy) return;
    let timer: ReturnType<typeof setTimeout>;
    let on = true;
    const again = () => {
      timer = setTimeout(() => {
        if (document.hidden) return again();
        void look().then(() => on && again());
      }, going ? 1_000 : 3_000);
    };
    again();
    return () => {
      on = false;
      clearTimeout(timer);
      void look(); // how it ended
    };
  }, [going, busy, look]);

  const last = jobs?.at(-1);
  const grew = `${jobs?.length ?? 0}:${last?.text.length ?? 0}:${sending ?? ""}`;
  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" });
  }, [grew]);

  async function run(command: string) {
    const c = command.trim();
    if (!c || sending) return;
    setInput("");
    setProblem(null);
    setTyped((t) => [...t.filter((x) => x !== c), c].slice(-50));
    at.current = -1;
    setSending(c);
    try {
      await machine.ask({ op: "run", command: c, wait: 0.3 });
      await look();
    } catch (e) {
      setInput(c); // not lost: it can be sent again
      setProblem(e instanceof Error ? e.message : "The command wasn’t run.");
    } finally {
      setSending(null);
      field.current?.focus();
    }
  }

  async function stop(job: string) {
    await machine.ask({ op: "stop", job }).catch((e: unknown) => setProblem(e instanceof Error ? e.message : "It couldn’t be stopped."));
    await look();
  }

  /** Up and down go through what was typed, as in any terminal. */
  function recall(by: 1 | -1): boolean {
    const n = at.current + by;
    if (n < -1 || n >= typed.length) return false;
    at.current = n;
    setInput(n < 0 ? "" : typed[typed.length - 1 - n]!);
    return true;
  }

  return (
    <>
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-4 [overscroll-behavior:contain]" role="log" aria-label="Terminal">
        {jobs === null && !problem && <Arc className="size-4" />}
        {jobs?.length === 0 && !sending && (
          <section aria-label="Start">
            <p className="text-[17px] font-medium leading-snug text-fg">A Linux computer for this note</p>
            <p className="mt-1.5 text-sm leading-relaxed text-muted">
              The Assistant works in this terminal, and so can you. Files in this folder are kept.{asleep ? " It’s asleep now and wakes with your first command." : ""}
            </p>
            <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1">
              {TRY.map((t) => (
                <TextButton key={t.label} onClick={() => void run(t.command)}>
                  {t.label}
                </TextButton>
              ))}
            </div>
          </section>
        )}
        {jobs?.map((j) => (
          <TerminalBlock key={j.job} command={j.command} output={plainOutput(j.text)} exit={j.done?.exit} status={ended(j.done)} cut={j.cut} live={!j.done} onStop={j.done ? undefined : () => void stop(j.job)} />
        ))}
        {sending && <TerminalBlock command={sending} output={asleep ? "Waking the computer…" : ""} live />}
        <div ref={end} />
      </div>
      <div className="shrink-0 px-4 pb-[max(env(safe-area-inset-bottom),12px)] pt-2">
        {problem && <Notice className="mb-2" onDismiss={() => setProblem(null)}>{problem}</Notice>}
        {github !== null ? (
          <GitHubPart machine={machine} folder={cwd} name={github} onDone={() => void look()} onClose={() => setGithub(null)} />
        ) : (
          <TextButton onClick={async () => setGithub(!cwd || shortFolder(cwd) === "~" ? await title().catch(() => "") : cwd.split("/").pop()!)}>GitHub</TextButton>
        )}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void run(input);
          }}
          className="flex items-end gap-2 rounded-2xl border border-line bg-raise py-1.5 pl-3.5 pr-1.5 focus-within:border-faint"
        >
          <label className="min-w-0 flex-1 py-1.5">
            <span className="block truncate font-mono text-[11px] text-faint">{shortFolder(cwd) || "~"}</span>
            <textarea
              ref={field}
              aria-label="Command"
              rows={Math.min(6, input.split("\n").length)}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  void run(input);
                } else if (e.key === "ArrowUp" && !input.includes("\n") && recall(1)) e.preventDefault();
                else if (e.key === "ArrowDown" && !input.includes("\n") && recall(-1)) e.preventDefault();
              }}
              placeholder="Type a command"
              autoCapitalize="none"
              autoCorrect="off"
              autoComplete="off"
              spellCheck={false}
              className="block w-full resize-none bg-transparent font-mono text-base leading-snug text-fg outline-none placeholder:text-faint sm:text-[13px]"
            />
          </label>
          {last && !input && <CopyAction text={`$ ${last.command}\n${plainOutput(last.text)}`} label="Copy the last output" />}
          <button type="submit" aria-label="Run" disabled={!input.trim() || !!sending} data-charge className="relative grid size-10 shrink-0 place-items-center rounded-lg bg-fg text-bg transition-opacity disabled:opacity-30">
            <IconSend className="size-4" />
          </button>
        </form>
      </div>
    </>
  );
}
