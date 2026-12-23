"use client";
// The note's assistant: one conversation, one Send (typed or spoken). Every request goes to the
// agent (lib/ai/agent.ts), which answers in words or does the work in the note itself: it writes
// and runs code cells, reads what they gave, fixes what failed, and writes into the note's text when
// asked. The thread reads like a chat with a colleague who works in your notebook:
//   - your message on the right; the reply as plain text, full width;
//   - while it works, what it says as it says it, with what it did between folded into one line each
//     time ("Ran 5 commands"), and one live line of what it's doing and for how long;
//   - when it's done, the work folds into one line ("Worked 41 s · ran 2 cells") above the answer,
//     with Copy, Undo (everything it changed, in one tap) and Delete under it;
//   - the composer: a growing box, the microphone, and one button that sends, or stops. It takes
//     messages while the Assistant works too: each is read after the call it is making (or at once,
//     with "Read now"), and one it didn't get to is sent as the next request (lib/ai/steer.ts).
// The conversation is kept with the note (assistant_turns, 30 days, then a summary) and sent with each
// request, so "insert it" or "undo that" mean what you'd expect. The panel can close while it
// works; a bar at the bottom of the page says what it's doing.
import { useRouter } from "next/navigation";
import { addDatasetFromUrl, listDatasets } from "@/lib/data/datasets";
import { findDatasetsForAgent } from "@/lib/data/dataset-search";
import { findPapers } from "@/lib/data/paper-search";
import { modelLab } from "@/lib/lab/client";
import { useEffect, useMemo, useRef, useState } from "react";
import { aiPerDay, aiUsedText } from "@/lib/ai/budget";
import { agentSummary, hasChanges, keptChanges, runAgent, undoAgent, undoFromKept, type AgentNote, type AgentPlan, type AgentState, type AgentUndo, type AgentCheckpoint } from "@/lib/ai/agent";
import { keptAnswer, seconds, toldInOrder } from "@/lib/ai/agent-answer";
import { atIt, type AgentJob, type JobState } from "@/lib/ai/agent-job";
import { dropRun, handOver, keepRun, keptRun, LEAVING } from "@/lib/ai/agent-resume";
import { ASSISTANT_HISTORY, ASSISTANT_LIMITS, ASSISTANT_SUGGESTIONS, followUps, assistantHistory, type LatestRun, type SavedTurn } from "@/lib/ai/assistant";
import { wholeRequest } from "@/lib/ai/steer";
import { aiModel, useAiModel } from "@/lib/ai/model-choice";
import { MODELS, WHAT } from "../account/ai-model";
import { AI_MODEL_NAMES } from "@/config/app";
import { clearAssistant, deleteAssistantTurn, loadAssistantHistory, resaveAssistantTurn, saveAssistantTurn } from "@/lib/data";
import { claimJob, JobKeeper, readJob, readJobState, stopJob, WATCH_MS } from "@/lib/data/agent-jobs";
import { cn } from "@/lib/ui/format";
import { useKeyboardInset } from "@/lib/ui/use-keyboard-inset";
import { canListen, useSpeech } from "@/lib/ui/use-speech";
import { userMessage } from "@/lib/ui/user-message";
import { askIn, pickText, type UserAsk } from "@/lib/ai/ask";
import { isLanguageId } from "@/lib/code/languages";
import { StaticCode } from "../code/static-code";
import { Actions, Composer, CopyAction, Finished, IconAction, ModelTrigger, AskPrompt, Reply, RoundButton, UserMessage, WaitingMessage, WorkingThoughts } from "./assistant-parts";
import { IconCheck, IconChevron, IconStop, IconTrash, IconX, MoreMenu, Notice, Arc } from "../ui";
import { machineHere } from "@/lib/machine-client";
import { GitHubPart, MachineProvider } from "./github";

interface Props {
  noteId: string;
  /** Where this experiment's Assistant memory note is (null until the Assistant first keeps something). */
  memoryHref?: string | null;
  open: boolean;
  onClose: () => void;
  /** The note's most recent run, so the assistant can offer to follow up on it. */
  latest: LatestRun | null;
  /** The note as the agent reads and changes it. */
  agentNote: AgentNote;
  /** Stops every cell's run in flight (Stop). */
  stopCells: () => void;
  /** Opens the panel again (the bar at the bottom of the page while it works). */
  onOpen: () => void;
  /** Scrolls the note to a cell (a line in the activity list). */
  onGoToCell: (id: string) => void;
  /** Told when a request starts and ends (the note marks the cell it works on meanwhile). */
  onWorking?: (on: boolean) => void;
  /** The note's cells are on the page, so a request left mid-way can be picked up again. */
  ready?: boolean;
  /** Lets go of the run the agent has going (the page is leaving it to the server): not stopped where it runs, only not followed here. */
  letGo?: () => void;
  /** The server changed the note meanwhile: the page takes in what it did. */
  onElsewhere?: () => Promise<void>;
}

/** One request in this session: what was asked, how the agent is doing, and what Undo puts back. */
interface Run {
  id: number;
  request: string;
  /** What the user wrote while it worked, as far as it has read. */
  said?: string[];
  voice: boolean;
  at: string;
  ended?: string;
  state: AgentState;
  undo: AgentUndo;
  undone?: "working" | "done" | "failed";
  /** Its assistant_turns row once saved (hides the saved copy when the history is read again). */
  saved?: SavedTurn;
  /** The page can be left now: the server would go on with it. */
  leavable?: boolean;
  /** The server is at it: this page only shows it. */
  away?: boolean;
}

type ThreadItem = { at: string; key: string; saved?: SavedTurn; run?: Run };

export function AssistantPanel({ noteId, memoryHref = null, open, onClose, latest, agentNote, stopCells, onOpen, onGoToCell, onWorking, ready = true, letGo, onElsewhere }: Props) {
  const router = useRouter();
  const [input, setInput] = useState("");
  /** The GitHub part is open, above the composer. */
  const [hub, setHub] = useState(false);
  const machine = useMemo(() => machineHere(noteId), [noteId]);
  const theMachine = useRef(machine);
  theMachine.current = machine;
  /** The question the user hid (its thread key): it stays answerable by typing. */
  const [hidden, setHidden] = useState<string | null>(null);
  const [saved, setSaved] = useState<SavedTurn[]>([]);
  const [summary, setSummary] = useState("");
  const [runs, setRuns] = useState<Run[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const abort = useRef<AbortController | null>(null);
  /** Written while it works, not read yet. The ref is what the loop takes from; the state shows it. */
  const waitingNow = useRef<string[]>([]);
  const [waiting, setWaitingShown] = useState<string[]>([]);
  /** Cuts short the call being made, so what is waiting is read at once. */
  const cut = useRef<AbortController | null>(null);
  const [cuttable, setCuttable] = useState(false);
  /** Keeps the request again, with what is waiting now (the page may be left before its next step). */
  const keepAgain = useRef<(() => void) | null>(null);
  const setWaiting = (texts: string[]) => {
    waitingNow.current = texts;
    setWaitingShown(texts);
    keepAgain.current?.();
  };
  /** What it finished without reading: sent as the next request. */
  const [next, setNext] = useState<string | null>(null);
  const nextId = useRef(1);
  const field = useRef<HTMLTextAreaElement>(null);
  const end = useRef<HTMLDivElement>(null);
  const inset = useKeyboardInset();
  const sheet = useSheetSize(onClose);
  // The day's allowance, so a long request doesn't use it up unseen: this account's AI requests in
  // the last 24 hours (Pervestiga's own count).
  const [aiUsed, setAiUsed] = useState<{ used: number; perDay: number } | null>(null);
  const busy = runs.some((r) => r.state.status === "working");
  // Read when the panel opens, again when a request ends, and every 30 s while one runs (each of
  // its steps counts), so the line shows even when the panel opens mid-request.
  useEffect(() => {
    if (!open) return;
    let live = true;
    const read = () =>
      fetch("/api/usage", { cache: "no-store" })
        .then((r) => (r.ok ? (r.json() as Promise<{ ai_own_24h?: number; ai_extra_per_day?: number | null }>) : null))
        .then((u) => live && typeof u?.ai_own_24h === "number" && setAiUsed({ used: u.ai_own_24h, perDay: aiPerDay(u.ai_extra_per_day) }), () => {});
    void read();
    const timer = busy ? setInterval(read, 30_000) : undefined;
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [open, busy]);
  const working = runs.find((r) => r.state.status === "working");
  const note = useRef(agentNote);
  note.current = agentNote;
  // The note as of the latest render, whenever the agent asks (a request outlives many renders).
  const liveNote = useRef<AgentNote>({
    // Its experiment memory and the Referee's standards are kept by it (lib/ai/memory.ts).
    get id() {
      return note.current.id;
    },
    read: () => note.current.read(),
    add: (l, c) => note.current.add(l, c),
    setCode: (id, c) => note.current.setCode(id, c),
    run: (id, where, agent) => note.current.run(id, where, agent),
    see: (id, signal) => note.current.see?.(id, signal) ?? Promise.resolve(),
    others: { find: (q, from) => note.current.others?.find(q, from) ?? Promise.resolve([]), open: (id) => note.current.others?.open(id) ?? Promise.resolve(null) },
    remove: (id) => note.current.remove(id),
    setBody: (t) => note.current.setBody(t),
    setCellNote: (id, side, t) => note.current.setCellNote?.(id, side, t) ?? Promise.reject(new Error("this cell’s notes can’t be written here")),
    data: { list: () => listDatasets(), save: (url, name) => addDatasetFromUrl(url, name), find: (q) => findDatasetsForAgent(q) },
    papers: (q, since) => findPapers(q, since),
    models: modelLab,
    get machine() {
      return theMachine.current;
    },
    // Code checked before a Python run (ruff), and try_code's throwaway runs.
    check: (code) => import("@/lib/run/ruff").then((m) => m.guardPython(code)),
    scratch: (language, code, where, signal) => import("@/lib/run/scratch").then((m) => m.scratchRun(language, code, where, signal)),
  }).current;
  // What was heard goes in the box, to be read and sent by the user.
  const spoken = useRef(false);
  const speech = useSpeech((text) => {
    spoken.current = true;
    setInput((t) => joinSpoken(t, text));
    requestAnimationFrame(() => {
      const el = field.current;
      el?.focus();
      el?.setSelectionRange(el.value.length, el.value.length);
    });
  });
  const listening = speech.state.state === "listening" ? speech.state : null;
  const [micShown, setMicShown] = useState(false);
  useEffect(() => setMicShown(canListen()), []);

  useEffect(() => {
    if (open) field.current?.focus();
    // On a wide screen the note makes room for the panel (globals.css .assistant-open), so you watch it work.
    document.documentElement.classList.toggle("assistant-open", open);
    return () => document.documentElement.classList.remove("assistant-open");
  }, [open]);
  // Below full height on a phone, the page gets room at its end, so all of the note can scroll above the sheet.
  const half = open && sheet.height < FULL;
  useEffect(() => {
    document.documentElement.classList.toggle("assistant-half", half);
    return () => document.documentElement.classList.remove("assistant-half");
  }, [half]);
  const tell = useRef(onWorking);
  tell.current = onWorking;
  const isWorking = !!working;
  useEffect(() => {
    tell.current?.(isWorking);
  }, [isWorking]);

  // Each open reads the conversation again (it may have moved on, on the phone).
  useEffect(() => {
    if (!open) return;
    let live = true;
    loadAssistantHistory(noteId).then(
      (h) => live && (setSaved(h.turns), setSummary(h.summary)),
      (e: unknown) => live && setNotice(userMessage(e, "history_load")),
    );
    return () => void (live = false);
  }, [open, noteId]);

  // The phone's Back closes the sheet, as it closes any sheet, instead of leaving the note (which
  // ended the Assistant's work with the page). The open sheet is one step in the history.
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    if (!open) return;
    const state = (window.history.state ?? {}) as Record<string, unknown>;
    window.history.pushState({ ...state, pvSheet: true }, "");
    const onPop = () => closeRef.current();
    window.addEventListener("popstate", onPop);
    return () => {
      window.removeEventListener("popstate", onPop);
      // Closed some other way (X, Escape, a tap on the note): its history step goes too.
      if ((window.history.state as { pvSheet?: boolean } | null)?.pvSheet) window.history.back();
    };
  }, [open]);

  // Leaving the note while it works: the server goes on from the last step it kept (lib/data/
  // agent-jobs.ts); when it can't, the request waits on this device (agent-resume) for next time.
  const keeper = useRef<JobKeeper | null>(null);
  const letGoRef = useRef(letGo);
  letGoRef.current = letGo;
  const leave = useRef((gone: boolean) => {
    const at = abort.current;
    if (!at) return false;
    const handed = !!keeper.current?.leave(gone);
    if (handed) {
      handOver(noteId);
      letGoRef.current?.();
    }
    abort.current = null;
    at.abort(LEAVING);
    return handed;
  }).current;
  useEffect(() => {
    const goodbye = () => void leave(true);
    window.addEventListener("pagehide", goodbye);
    return () => {
      window.removeEventListener("pagehide", goodbye);
      leave(false);
    };
  }, [leave]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  const thread = useMemo<ThreadItem[]>(() => {
    const mine = new Set(runs.map((r) => r.saved?.id).filter(Boolean));
    return [
      ...saved.filter((t) => !mine.has(t.id)).map((t) => ({ at: t.created_at, key: `s${t.id}`, saved: t })),
      ...runs.map((r) => ({ at: r.at, key: `r${r.id}`, run: r })),
    ].sort((a, b) => (Date.parse(a.at) || 0) - (Date.parse(b.at) || 0));
  }, [saved, runs]);

  // New words in the thread: keep the newest in view, until the reader scrolls up; and again once they are back at the end.
  const reading = useRef({ up: false, at: 0 });
  const lastState = working ? `${working.state.steps.length}:${working.state.status === "working" ? working.state.doing : ""}` : "";
  useEffect(() => {
    reading.current.up = false; // a message was sent
    end.current?.scrollIntoView({ block: "end", behavior: "smooth" });
  }, [thread.length, waiting.length]);
  useEffect(() => {
    if (!reading.current.up) end.current?.scrollIntoView({ block: "end", behavior: "smooth" });
  }, [lastState]);

  const setRun = (id: number, patch: Partial<Run>) => setRuns((rs) => rs.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  const runsRef = useRef(runs);
  runsRef.current = runs;

  /** The conversation so far, oldest first, as the agent reads it. */
  function conversation() {
    const undid = "\n\nThe user undid everything this changed.";
    const fromSaved = thread.flatMap((e) => {
      if (!e.saved) return [];
      const a = e.saved.answer;
      return [{ task: e.saved.task, request: e.saved.request, answer: a.kind === "prose" && a.undone ? { ...a, text: a.text + undid } : a }];
    });
    const fromRuns = thread.flatMap((e) => (e.run && e.run.state.status !== "working" ? [{ task: "ask" as const, request: wholeRequest(e.run.request, e.run.said), answer: { kind: "prose" as const, text: agentSummary(e.run.state.steps) + (e.run.undone === "done" ? undid : ""), ...(e.run.state.steps.at(-1)?.proposal ? { proposal: true } : {}) } }] : []));
    return assistantHistory(summary, [...fromSaved, ...fromRuns]);
  }

  /** The cells the assistant wrote and hasn't undone (it's told which cells are its own). */
  function ownCells(): Set<string> {
    const ids = new Set<string>();
    for (const t of saved) if (t.answer.kind === "prose" && t.answer.changes && !t.answer.undone) t.answer.changes.added.forEach((id) => ids.add(id));
    for (const r of runs) if (r.undone !== "done") r.undo.added.forEach((id) => ids.add(id));
    return ids;
  }

  /** Send (typed or spoken): the agent answers, or does the work in the note. While it works, the message waits for it to read. */
  async function send(text: string, voice = false) {
    const request = text.trim().slice(0, ASSISTANT_LIMITS.maxRequestChars);
    if (!request) return;
    if (working) {
      setInput("");
      setWaiting([...waitingNow.current, request]);
      return void takeBack();
    }
    // First whether a request of this note is still going somewhere: two would work over each other.
    if (looking.current) {
      await looking.current;
      if (abort.current || watching.current) return;
    }
    setInput("");
    const run: Run = { id: nextId.current++, request, voice, at: new Date().toISOString(), state: { status: "working", steps: [], doing: "Reading the note…", step: 1 }, undo: { added: [], changed: [], note: [] } };
    setRuns((rs) => [...rs, run]);
    await drive(run, conversation(), ownCells());
  }

  /** What waits is read by the page: a request the server is at (the page was away) is taken back here first, from where it is. */
  async function takeBack() {
    if (!working?.away || !watching.current) return;
    const id = working.id;
    try {
      const job = await readJob(noteId);
      if (!job || job.status === "stopping" || !watching.current) return; // ended meanwhile: what waits is sent next
      const got = await claimJob(noteId, job.holder);
      if (!got || !mounted.current) return;
      if (watching.current) clearTimeout(watching.current);
      watching.current = null;
      setRuns((rs) => rs.filter((r) => r.id !== id));
      resume(got.state, got.holder, false);
    } catch (e) {
      setNotice(userMessage(e, "agent"));
    }
  }

  /** Read now: the call being made is cut short (a run of a cell included). */
  function readNow() {
    cut.current?.abort();
    stopCells();
  }

  // Sent once the request before it has ended and is in the conversation.
  const isBusy = !!working;
  useEffect(() => {
    if (next === null || isBusy) return;
    setNext(null);
    void send(next);
    // send reads the latest render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [next, isBusy]);

  // A request that was left (another page, a reload, the tab closed): the server has it, or had to
  // give it back, or it was kept on this device only. Looked for once the note's cells are on the
  // page, whether or not the panel is open, and again when the page is back on the screen.
  const looking = useRef<Promise<void> | null>(null);
  const watching = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mounted = useRef(true);
  const look = useRef(() => {});
  look.current = () => {
    if (looking.current || abort.current || watching.current) return;
    looking.current = lookForLeft().catch(() => {}).finally(() => (looking.current = null));
  };
  async function lookForLeft() {
    const kept = keptRun(noteId);
    let job: Omit<AgentJob, "state"> | null | undefined;
    try {
      job = await readJob(noteId);
    } catch {
      job = undefined; // can't tell now
    }
    if (!mounted.current) return;
    if (job && atIt(job)) return void (await watch(job));
    // Paused or gone quiet on the server, or never picked up there: gone on with here.
    if (job && (job.driver === "server" || job.holder === kept?.holder)) {
      const got = await claimJob(noteId, job.holder);
      if (!got || !mounted.current) return;
      return resume(got.state, got.holder, job.status === "stopping");
    }
    if (kept?.handed) {
      if (job === undefined) return void setTimeout(() => look.current(), 5_000); // offline: asked again
      if (job === null) await endedAway(); // finished while the page was away
      setRuns(others);
      return;
    }
    if (kept) resume({ ...kept, model: aiModel() }, undefined, false);
  }
  /** The thread without a request it shows as going (it goes on under a new entry). */
  const others = (rs: Run[]) => rs.filter((r) => r.state.status !== "working");
  function resume(kept: JobState, holder: string | undefined, stopped: boolean) {
    const { checkpoint } = kept;
    // What it had yet to read when the page was left, then what was written here since.
    if (kept.waiting?.length) setWaiting([...kept.waiting, ...waitingNow.current]);
    const run: Run = { id: nextId.current++, request: kept.request, said: checkpoint.said, voice: kept.voice, at: kept.at, state: { status: "working", steps: checkpoint.shown, doing: "Picking up where it left off…", step: checkpoint.sent.length + 1, ...(checkpoint.plan ? { plan: checkpoint.plan } : {}) }, undo: kept.undo };
    setRuns((rs) => [...others(rs), run]);
    if (!stopped) return void drive(run, kept.history, new Set(kept.mine), checkpoint, holder);
    // Stop was tapped and the server never got to it: ended here.
    if (holder) void new JobKeeper(noteId, () => {}, () => {}, holder).end();
    finish(run, { status: "stopped", steps: checkpoint.shown });
  }
  /** Shows the request the server is at, and what it does in the note, until it ends or gives it back. */
  async function watch(first: Omit<AgentJob, "state">) {
    const asked = await readJobState(noteId).catch(() => null);
    if (!asked || !mounted.current) return;
    const id = nextId.current++;
    const starting: AgentState = { status: "working", steps: asked.checkpoint.shown, doing: "Picking up where it left off…", step: asked.checkpoint.sent.length + 1 };
    setRuns((rs) => [...others(rs), { id, request: asked.request, said: asked.checkpoint.said, voice: asked.voice, at: asked.at, state: first.shown?.status === "working" ? first.shown : starting, undo: asked.undo, away: true }]);
    let made = "";
    const next = (ms: number) => (watching.current = setTimeout(() => void check(), ms));
    const show = (job: Omit<AgentJob, "state">) => {
      const s = job.shown;
      if (s?.status !== "working") return;
      setRun(id, { state: job.status === "stopping" ? { ...s, doing: "Stopping…" } : s });
      const now = `${s.steps.length}:${s.steps.at(-1)?.actions.length ?? 0}`;
      if (now !== made) {
        made = now;
        void onElsewhereRef.current?.().catch(() => {});
      }
    };
    const check = async () => {
      const job = await readJob(noteId).catch(() => undefined);
      if (!mounted.current || watching.current === null) return;
      if (job && atIt(job)) {
        show(job);
        return void next(WATCH_MS);
      }
      if (job === undefined) return void next(WATCH_MS * 2);
      watching.current = null;
      if (job) return look.current();
      await endedAway();
      setRuns((rs) => rs.filter((r) => r.id !== id));
    };
    show(first);
    next(WATCH_MS);
  }
  const onElsewhereRef = useRef(onElsewhere);
  onElsewhereRef.current = onElsewhere;
  /** It ended on the server: its turn is with the note now, as is what it did. */
  async function endedAway() {
    const unread = [...(keptRun(noteId)?.waiting ?? []), ...waitingNow.current];
    dropRun(noteId);
    let newest = "";
    await Promise.all([loadAssistantHistory(noteId).then((h) => (setSaved(h.turns), setSummary(h.summary), (newest = h.turns.at(-1)?.request ?? "")), () => {}), onElsewhereRef.current?.().catch(() => {})]);
    // It ended without reading these: back in the box, for the user to send or drop.
    const left = [...new Set(unread)].filter((t) => !newest.includes(t));
    setWaiting([]);
    if (left.length) setInput((t) => [left.join("\n\n"), t].filter(Boolean).join("\n\n"));
  }
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      if (watching.current) clearTimeout(watching.current);
      watching.current = null;
    };
  }, []);
  useEffect(() => {
    if (!ready) return;
    // The cells register their controls after they render: a moment, then go on.
    const t = setTimeout(() => look.current(), 600);
    // A phone's browser stops a page soon after it leaves the screen, often without a word: it is
    // left to the server then, and looked for when the page is back. A computer's goes on by itself.
    let away: ReturnType<typeof setTimeout> | undefined;
    const seen = () => {
      clearTimeout(away);
      if (document.visibilityState === "visible") look.current();
      else if (window.matchMedia("(pointer: coarse)").matches) away = setTimeout(() => void (keeper.current?.stored && leave(false)), 2_000);
    };
    const back = (e: PageTransitionEvent) => void (e.persisted && look.current());
    document.addEventListener("visibilitychange", seen);
    window.addEventListener("pageshow", back);
    return () => {
      clearTimeout(t);
      clearTimeout(away);
      document.removeEventListener("visibilitychange", seen);
      window.removeEventListener("pageshow", back);
    };
  }, [ready, noteId, leave]);

  async function drive(run: Run, history: ReturnType<typeof conversation>, mine: Set<string>, resume?: AgentCheckpoint, claimed?: string) {
    setNotice(null);
    const id = run.id;
    const ctrl = new AbortController();
    abort.current = ctrl;
    // Taken over elsewhere meanwhile (this note open on another device): it isn't worked on twice.
    const lost = () => {
      if (abort.current !== ctrl) return;
      abort.current = null;
      ctrl.abort(LEAVING);
      dropRun(noteId);
      setRuns((rs) => rs.map((r) => (r.id === id ? { ...r, state: { status: "stopped", steps: r.state.steps }, ended: new Date().toISOString() } : r)));
    };
    const job = (keeper.current = new JobKeeper(noteId, () => setRun(id, { leavable: true }), lost, claimed));
    if (claimed) setRun(id, { leavable: true });
    const { requestAgentStep } = await import("@/lib/run/server-client");
    let final: AgentState;
    let keptNow: Omit<JobState, "model"> | null = null;
    const keepNow = () => {
      if (!keptNow || abort.current !== ctrl) return;
      const kept = { ...keptNow, waiting: [...waitingNow.current] };
      keepRun(noteId, { ...kept, holder: job.holder });
      job.keep({ ...kept, model: aiModel() });
    };
    keepAgain.current = keepNow;
    try {
      final = await runAgent(run.request, liveNote, (body, signal) => requestAgentStep(body, signal), (state) => void (ctrl.signal.reason === LEAVING || setRun(id, { state })), run.undo, ctrl.signal, history, mine, {
        ...(resume ? { resume } : {}),
        onCheckpoint: (checkpoint) => {
          keptNow = { request: run.request, voice: run.voice, at: run.at, undo: run.undo, history, mine: [...mine], checkpoint };
          keepNow();
        },
        steer: {
          waiting: () => waitingNow.current.length > 0,
          take: () => {
            const wrote = waitingNow.current;
            run.said = [...(run.said ?? []), ...wrote];
            setRun(id, { said: run.said });
            // Kept with the checkpoint that follows, which has them as read.
            keepAgain.current = null;
            setWaiting([]);
            keepAgain.current = keepNow;
            return wrote;
          },
          call: (c) => {
            cut.current = c;
            setCuttable(!!c);
          },
        },
      });
    } catch (e) {
      const steps = (e as { steps?: AgentState["steps"] } | null)?.steps ?? [];
      const plan = (e as { plan?: AgentPlan } | null)?.plan;
      final = { status: "failed", steps, message: userMessage(e, "agent"), ...(plan ? { plan } : {}) };
    } finally {
      if (abort.current === ctrl) abort.current = null;
      if (keepAgain.current === keepNow) keepAgain.current = null;
      cut.current = null;
      setCuttable(false);
    }
    // The page was left: the server goes on with it, or it is kept as it is for next time; not ended.
    if (ctrl.signal.aborted && ctrl.signal.reason === LEAVING) return;
    void job.end();
    finish(run, final);
  }

  /** A request ended here: shown so, and kept with the note. */
  function finish(run: Run, final: AgentState) {
    const id = run.id;
    dropRun(noteId);
    const ended = new Date().toISOString();
    const request = wholeRequest(run.request, run.said);
    setRun(id, { state: final, ended });
    // Not read before it ended: sent next when it finished; back in the box when it was stopped or failed.
    const left = waitingNow.current.join("\n\n");
    if (left) {
      setWaiting([]);
      if (final.status === "done") setNext(left);
      else setInput((t) => [left, t].filter(Boolean).join("\n\n"));
    }
    // Kept with the note: what was asked, what it did (so the thread reads the same after a reload),
    // its answer, and what Undo needs (so Undo still works after a reload). Stopped and failed
    // requests that changed something are kept too, so their Undo isn't lost.
    const changed = hasChanges(keptChanges(run.undo));
    if (final.status === "done" || changed) {
      const answer = keptAnswer(final, run, ended);
      saveAssistantTurn(noteId, { task: "ask", request, answer }).then(
        async (savedId) => {
          const saved: SavedTurn = { id: savedId, task: "ask", request, answer, created_at: run.at };
          setRun(id, { saved });
          // Undone before it finished saving: the kept turn says so too, or a reload would offer Undo again
          // and put back code over what the user has written since.
          if (runsRef.current.find((r) => r.id === id)?.undone === "done" && answer.kind === "prose") {
            const undone = { ...answer, undone: true };
            const again = await resaveAssistantTurn(noteId, saved, undone).catch(() => null);
            if (again) setRun(id, { saved: { ...saved, id: again, answer: undone } });
          }
        },
        (e: unknown) => setNotice(userMessage(e, "history_save")),
      );
    }
  }

  function stop() {
    if (working?.away) {
      setRun(working.id, { state: { ...working.state, doing: "Stopping…" } as AgentState });
      return void stopJob(noteId).catch((e: unknown) => setNotice(userMessage(e, "agent")));
    }
    abort.current?.abort();
    abort.current = null;
    stopCells();
  }

  /** Undo, for a request of this session: everything it changed goes back; the kept turn says so. */
  async function undo(run: Run) {
    setRun(run.id, { undone: "working" });
    try {
      await undoAgent(liveNote, run.undo);
      setRun(run.id, { undone: "done" });
      if (run.saved?.answer.kind === "prose") {
        const answer = { ...run.saved.answer, undone: true };
        const id = await resaveAssistantTurn(noteId, run.saved, answer);
        setRun(run.id, { saved: { ...run.saved, id, answer } });
      }
    } catch {
      setRun(run.id, { undone: "failed" });
    }
  }

  /** Undo, for a request kept from before (after a reload): from what was kept with its turn. */
  const [undoing, setUndoing] = useState<Record<string, "working" | "failed">>({});
  async function undoSaved(turn: SavedTurn) {
    if (turn.answer.kind !== "prose" || !turn.answer.changes) return;
    setUndoing((u) => ({ ...u, [turn.id]: "working" }));
    try {
      await undoAgent(liveNote, undoFromKept(turn.answer.changes));
      const answer = { ...turn.answer, undone: true };
      const id = await resaveAssistantTurn(noteId, turn, answer);
      setSaved((ts) => ts.map((t) => (t.id === turn.id ? { ...t, id, answer } : t)));
      setUndoing((u) => (({ [turn.id]: _, ...rest }) => rest)(u));
    } catch {
      setUndoing((u) => ({ ...u, [turn.id]: "failed" }));
    }
  }

  function remove(item: ThreadItem) {
    setNotice(null);
    const id = item.saved?.id ?? item.run?.saved?.id;
    const drop = () => {
      if (item.saved) setSaved((s) => s.filter((t) => t.id !== item.saved!.id));
      if (item.run) setRuns((rs) => rs.filter((r) => r.id !== item.run!.id));
    };
    if (!id) return drop();
    deleteAssistantTurn(id).then(drop, (e: unknown) => setNotice(userMessage(e, "history_clear")));
  }

  // Clearing can't be undone (there's no Recently Deleted for turns), so it asks first, as the
  // platforms ask before any action that destroys data for good.
  async function clearAll() {
    if (!window.confirm("Clear this conversation? Its turns and summary are deleted for good. This can’t be undone.")) return;
    setNotice(null);
    try {
      await clearAssistant(noteId);
      setSaved([]);
      setRuns((rs) => rs.filter((r) => r.state.status === "working"));
      setSummary("");
    } catch (e) {
      setNotice(userMessage(e, "history_clear"));
    }
  }

  async function insertCode(code: string, language: string) {
    try {
      const id = await liveNote.add(isLanguageId(language) ? language : "python", code);
      onClose();
      onGoToCell(id);
    } catch (e) {
      setNotice(userMessage(e, "upload"));
    }
  }

  const empty = thread.length === 0 && !summary;
  // The last answer asks the user a decision (lib/ai/ask.ts): it pops out above the composer until answered or hidden.
  const last = thread.at(-1);
  const asked = !working && last ? askOf(last) : null;
  const pending = asked && hidden !== last!.key ? { key: last!.key, ask: asked } : null;
  const lastAsked = Math.max(0, ...thread.map((e) => Date.parse(e.at) || 0));
  const recent = latest && (!lastAsked || Date.parse(latest.ranAt) > lastAsked) ? followUps(latest) : [];
  // The last run's follow-ups first; the general starters fill in (one "what next" is enough).
  const starters = [...recent, ...ASSISTANT_SUGGESTIONS.filter((l) => !(recent.length && /next/i.test(l))).map((l) => ({ label: l, request: l }))].slice(0, 3);

  return (
    <>
      {!open && working && (
        <div className="fixed inset-x-3 bottom-[calc(max(env(safe-area-inset-bottom),12px)+var(--dock,0px))] z-30 mx-auto flex max-w-xl items-center gap-3 rounded-xl border border-line bg-raise/95 py-1.5 pl-4 pr-1.5 shadow-float">
          <Arc className="size-3.5" />
          <button type="button" onClick={onOpen} className="min-w-0 flex-1 truncate text-left text-sm">
            <span>{working.state.status === "working" ? working.state.doing : ""}</span>
          </button>
          <RoundButton label="Stop" onClick={stop} tone="neutral">
            <IconStop className="size-4" />
          </RoundButton>
        </div>
      )}
      <div hidden={!open} className={cn("fixed inset-0 z-40 sm:pointer-events-none sm:left-auto sm:w-[clamp(340px,32vw,440px)]", sheet.height < FULL && "pointer-events-none")}>
        {/* On a phone the sheet covers the note; on a wider screen it sits beside it, so you watch it work. */}
        {/* Below full height the note stays fully usable above the sheet (read it, scroll it, watch the
            assistant work in it); at full height it's dimmed and a tap on it closes the sheet. */}
        {sheet.height >= FULL && <div aria-hidden className="absolute inset-0 bg-bg/60 sm:hidden" onClick={onClose} />}
        <div
          role="dialog"
          aria-labelledby="assistant-title"
          style={{ bottom: inset, ["--sheet-h" as string]: `calc(${sheet.height * 100}% - ${inset}px)` }}
          className={cn(
            "pointer-events-auto absolute inset-x-0 flex h-[var(--sheet-h)] max-h-full flex-col rounded-t-3xl border-t border-line bg-bg shadow-float sm:pointer-events-auto sm:inset-x-0 sm:bottom-0 sm:top-0 sm:h-auto sm:rounded-none sm:border-l sm:border-t-0",
            !sheet.dragging && "transition-[height] duration-200 ease-out motion-reduce:transition-none",
          )}
        >
          {/* The handle: drag it (or the header) up or down to size the sheet; it settles at half or full
              height, and dragged well down it closes. A tap, or the arrow keys, switch half and full. */}
          <button
            type="button"
            aria-label={sheet.height < FULL ? "Make the panel taller" : "Make the panel shorter"}
            onClick={sheet.toggle}
            onKeyDown={(e) => (e.key === "ArrowUp" ? (e.preventDefault(), sheet.set(FULL)) : e.key === "ArrowDown" ? (e.preventDefault(), sheet.set(HALF)) : undefined)}
            {...sheet.drag}
            className="flex h-6 w-full shrink-0 touch-none items-center justify-center rounded-t-3xl outline-none focus-visible:ring-2 focus-visible:ring-fg/40 sm:hidden"
          >
            <span aria-hidden className="h-1 w-10 bg-line" />
          </button>
          <header {...sheet.drag} className="flex min-h-12 shrink-0 touch-none items-center gap-1 px-4 sm:min-h-14 sm:touch-auto">
            <h2 id="assistant-title" className="min-w-0 flex-1 text-[15px] font-medium">
              Assistant
            </h2>
            {((!empty && !working) || memoryHref) && (
              <MoreMenu
                label="Assistant options"
                items={[
                  ...(memoryHref ? [{ label: "Assistant memory", onSelect: () => router.push(memoryHref) }] : []),
                  ...(!empty && !working ? [{ label: "Clear conversation", onSelect: () => void clearAll() }] : []),
                ]}
              />
            )}
            {/* Close: top left on a phone's sheet (Apple's sheet layout), top right on the side panel. */}
            <span className="-order-1 flex sm:order-none">
              <IconAction label="Close" onClick={onClose}>
                <IconX className="size-[18px]" />
              </IconAction>
            </span>
          </header>

          <div
            aria-live="polite"
            onScroll={({ currentTarget: el }) => {
              const r = reading.current;
              if (el.scrollHeight - el.scrollTop - el.clientHeight < 80) r.up = false;
              else if (el.scrollTop < r.at) r.up = true;
              r.at = el.scrollTop;
            }}
            className="min-h-0 flex-1 overflow-y-auto px-4 [overscroll-behavior:contain]"
          >
            {empty && (
              <section aria-label="Start" className="flex min-h-full flex-col justify-center py-8">
                <p className="mighty text-[28px] leading-[1.05] text-fg">What should we do with this note?</p>
                <p className="mt-2 text-sm leading-relaxed text-muted">Ask a question, or say what to do. Undo puts everything back.</p>
                <div className="mt-7 divide-y divide-line border-y border-line">
                  {starters.map(({ label, request }) => (
                    <button key={label} type="button" onClick={() => void send(request)} data-charge className="relative flex min-h-12 w-full items-center py-2 text-left text-sm text-fg transition-colors hover:bg-tint/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-fg/40">
                      {label}
                    </button>
                  ))}
                </div>
              </section>
            )}
            {summary && (
              <details className="group border-b border-line py-3 text-sm">
                <summary className="flex cursor-pointer list-none items-center gap-2 text-muted [&::-webkit-details-marker]:hidden">
                  <IconChevron className="size-3.5 transition-transform group-open:rotate-90" />
                  Earlier, condensed after {ASSISTANT_HISTORY.days} days
                </summary>
                <p className="mt-2 whitespace-pre-wrap break-words text-muted">{summary}</p>
              </details>
            )}
            <MachineProvider value={machine}>
            <div className="space-y-6 py-4">
              {thread.map((e) => (
                <div key={e.key} className="space-y-3">
                  <UserMessage text={e.saved?.request ?? e.run!.request} voice={!!e.run?.voice} />
                  {e.run?.said?.map((text, i) => <UserMessage key={i} text={text} voice={false} />)}
                  {e.saved && <SavedReply turn={e.saved} onInsert={insertCode} onUndo={() => void undoSaved(e.saved!)} undoing={undoing[e.saved.id]} onDelete={() => remove(e)} onGoToCell={(id) => (onClose(), onGoToCell(id))} />}
                  {e.run && <RunReply run={e.run} onUndo={() => void undo(e.run!)} onRetry={working ? undefined : () => void send(wholeRequest(e.run!.request, e.run!.said))} onDelete={() => remove(e)} onGoToCell={(id) => (onClose(), onGoToCell(id))} />}
                </div>
              ))}
            </div>
            </MachineProvider>
            {working && waiting.length > 0 && (
              <div className="space-y-2 pb-4">
                {waiting.map((text, i) => (
                  <WaitingMessage key={`${i}:${text}`} text={text} onRemove={() => setWaiting(waitingNow.current.filter((_, k) => k !== i))} />
                ))}
                <p className="flex items-center justify-end gap-2 text-[13px] text-muted">
                  {cuttable ? "It reads this after the step it’s on." : "It reads this next."}
                  {cuttable && (
                    <button type="button" onClick={readNow} className="min-h-9 rounded-md px-1.5 text-fg underline underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-fg/40">
                      Read now
                    </button>
                  )}
                </p>
              </div>
            )}
            {working && (working.away || working.leavable) && (
              <p className="pb-4 text-[13px] leading-relaxed text-muted">{working.away ? "It kept going while you were away, and is still at it." : "You can leave this page. It keeps going."}</p>
            )}
            <div ref={end} />
          </div>

          <div className="shrink-0 px-4 pb-[max(env(safe-area-inset-bottom),12px)] pt-2">
            {notice && <Notice className="mb-2" onDismiss={() => setNotice(null)}>{notice}</Notice>}
            {speech.state.state === "denied" && <Notice className="mb-2" onDismiss={speech.clear}>{speech.state.message}</Notice>}
            {pending && (
              <AskPrompt key={pending.key} ask={pending.ask} onPick={(o) => void send(pickText(o))} onDismiss={() => setHidden(pending.key)} />
            )}
            {!empty && !working && !pending && recent.length > 0 && (
              <div aria-label="Follow up on your last run" className="-mx-4 mb-2 flex gap-2 overflow-x-auto px-4 [scrollbar-width:none]">
                {recent.map((f) => (
                  <button key={f.label} type="button" onClick={() => void send(f.request)} data-charge className="relative min-h-9 shrink-0 rounded-lg border border-line px-3.5 text-sm text-fg transition-colors hover:border-faint hover:bg-tint">
                    {f.label}
                  </button>
                ))}
              </div>
            )}
            {hub && open && (
              <GitHubPart
                machine={machine}
                title={async () => (await note.current.read()).title}
                onOpened={(repo) => {
                  setHub(false);
                  setInput((t) => t || `In ${repo}, `);
                  field.current?.focus();
                }}
                onClose={() => setHub(false)}
              />
            )}
            <Composer
              github={{ open: hub, toggle: () => setHub((h) => !h) }}
              field={field}
              value={listening ? joinSpoken(input, listening.heard) : input}
              listening={listening ? { seconds: listening.seconds, on: listening.on, level: speech.level } : null}
              onChange={(v) => {
                if (!v.trim()) spoken.current = false;
                if (speech.state.state === "denied") speech.clear();
                setInput(v);
              }}
              onSend={() => {
                const voice = spoken.current;
                spoken.current = false;
                void send(input, voice);
              }}
              working={!!working}
              onStop={stop}
              mic={micShown ? { start: () => (speech.clear(), speech.start()), finish: speech.finish, cancel: speech.cancel } : null}
            />
            <ChatModel used={aiUsed} />
          </div>
        </div>
      </div>
    </>
  );
}


/** Heard words after what is already in the box. */
const joinSpoken = (before: string, heard: string) => [before.trimEnd(), heard].filter(Boolean).join(" ").slice(0, ASSISTANT_LIMITS.maxRequestChars);

/** The question a thread item's answer ends with, for the user to pick from (lib/ai/ask.ts), else null. */
function askOf(e: ThreadItem): UserAsk | null {
  if (e.run) {
    const s = e.run.state;
    return s.status === "done" ? askIn(s.steps.at(-1)?.message ?? "") : null;
  }
  const a = e.saved?.answer;
  return a?.kind === "prose" && !a.undone ? askIn(a.answer ?? a.text) : null;
}

/** A reply read back from the conversation kept with the note. */
function SavedReply({ turn, onInsert, onUndo, undoing, onDelete, onGoToCell }: { turn: SavedTurn; onInsert: (code: string, language: string) => void; onUndo: () => void; undoing?: "working" | "failed"; onDelete: () => void; onGoToCell: (id: string) => void }) {
  const a = turn.answer;
  // What it changed on the user's phone is undone there, where the originals are.
  const onPhone = a.kind === "prose" && (!!a.changes?.files?.length || !!a.changes?.phoneMachine?.files.length);
  if (a.kind === "prose" && a.log) {
    // A request the agent carried out: shown as it was when it finished, Undo included.
    return (
      <Finished
        secs={a.log.secs}
        narration={a.log.narration}
        actions={a.log.actions}
        plan={a.log.plan}
        answer={a.answer ?? ""}
        canUndo={hasChanges(a.changes) && !onPhone && !a.undone}
        undoElsewhere={onPhone && !a.undone}
        undone={a.undone ? "done" : undoing}
        onUndo={onUndo}
        onDelete={onDelete}
        onGoToCell={onGoToCell}
      />
    );
  }
  const text = a.kind === "code" ? a.summary : a.text;
  return (
    <div className="space-y-3">
      {text && <Reply text={text} />}
      {a.kind === "code" && (
        <div className="max-h-[320px] overflow-auto rounded-xl border border-line px-3">
          <StaticCode code={a.code} language={a.language} label="Code from an earlier answer" />
        </div>
      )}
      <Actions>
        {a.kind === "code" && <IconAction label="Insert as a new cell" onClick={() => onInsert(a.code, a.language)}><IconCode /></IconAction>}
        <CopyAction text={a.kind === "code" ? a.code : a.text} />
        <IconAction label="Delete" onClick={onDelete}><IconTrash className="size-4" /></IconAction>
      </Actions>
    </div>
  );
}

const IconCode = () => <span aria-hidden className="font-mono text-[11px] font-medium">{"</>"}</span>;

/** A request the agent is working on, or has finished. */
function RunReply({ run, onUndo, onRetry, onDelete, onGoToCell }: { run: Run; onUndo: () => void; onRetry?: () => void; onDelete: () => void; onGoToCell: (id: string) => void }) {
  const s = run.state;
  const { narration, actions } = toldInOrder(s);
  const now = useTicker(s.status === "working");
  const secs = seconds(run.at, s.status === "working" ? new Date(now).toISOString() : run.ended);
  if (s.status === "working") {
    return (
      <WorkingThoughts
        doing={s.doing}
        secs={secs}
        plan={s.plan}
        narration={narration}
        actions={actions}
        live={s.live}
        onGoToCell={onGoToCell}
      />
    );
  }
  return (
    <Finished
      secs={secs}
      narration={narration}
      actions={actions}
      plan={s.plan}
      answer={s.status === "done" ? (s.steps.findLast((st) => st.message.trim())?.message.trim() ?? "") : ""}
      failed={s.status === "failed" ? { message: s.message, offer: s.offer, onRetry } : undefined}
      stopped={s.status === "stopped"}
      canUndo={hasChanges(run.undo)}
      undone={run.undone}
      onUndo={onUndo}
      onDelete={onDelete}
      onGoToCell={onGoToCell}
    />
  );
}















/** Now, updated every second while `on` (the elapsed time while it works). */
function useTicker(on: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!on) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [on]);
  return now;
}

/** The phone sheet's heights, as a share of the screen: half, full, and below which letting go closes it. */
const HALF = 0.55;
const FULL = 0.94;
const CLOSE_BELOW = 0.35;

/**
 * Dragging the sheet's handle (or its header, not its buttons) sizes it, as phone sheets do: it
 * follows the finger, then settles at the nearer of half and full height; let go low enough and it
 * closes. A tap switches half and full. Wider screens show a side panel, so none of this applies.
 */
function useSheetSize(onClose: () => void) {
  const [height, setHeight] = useState(FULL);
  const [dragging, setDragging] = useState(false);
  const start = useRef<{ y: number; h: number; moved: boolean } | null>(null);
  const dragged = useRef(false); // the click that ends a drag isn't a tap
  const settle = (h: number) => {
    if (h < CLOSE_BELOW) {
      onClose();
      setHeight(FULL);
    } else setHeight(Math.abs(h - HALF) < Math.abs(h - FULL) ? HALF : FULL);
  };
  const drag = {
    onPointerDown: (e: React.PointerEvent<HTMLElement>) => {
      if (window.matchMedia?.("(min-width: 640px)").matches) return;
      if ((e.target as HTMLElement).closest("button") && e.currentTarget.tagName !== "BUTTON") return; // the header's own buttons
      start.current = { y: e.clientY, h: height, moved: false };
      e.currentTarget.setPointerCapture?.(e.pointerId);
    },
    onPointerMove: (e: React.PointerEvent<HTMLElement>) => {
      const s = start.current;
      if (!s) return;
      const dy = e.clientY - s.y;
      if (!s.moved && Math.abs(dy) < 6) return; // a tap, not a drag
      s.moved = true;
      setDragging(true);
      setHeight(Math.min(0.97, Math.max(0.15, s.h - dy / window.innerHeight)));
    },
    onPointerUp: (e: React.PointerEvent<HTMLElement>) => {
      const s = start.current;
      start.current = null;
      setDragging(false);
      if (!s?.moved) return;
      dragged.current = true;
      e.preventDefault();
      settle(s.h - (e.clientY - s.y) / window.innerHeight);
    },
    onPointerCancel: () => {
      start.current = null;
      setDragging(false);
      setHeight((h) => (Math.abs(h - HALF) < Math.abs(h - FULL) ? HALF : FULL));
    },
  };
  const toggle = () => {
    if (dragged.current) return void (dragged.current = false);
    setHeight((h) => (h < FULL ? FULL : HALF));
  };
  return { height, dragging, drag, toggle, set: setHeight };
}

/** Under the chat box: which model answers (change it right here, in Pervestiga's own menu) and today's requests. */
function ChatModel({ used }: { used: { used: number; perDay: number } | null }) {
  const [model, setModel] = useAiModel();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => void (ref.current?.contains(e.target as Node) || setOpen(false));
    const onKey = (e: KeyboardEvent) => void (e.key === "Escape" && setOpen(false));
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);
  return (
    <div className="relative flex items-center justify-center gap-1.5 px-2 pt-2 text-xs text-faint">
      <div ref={ref}>
        <ModelTrigger name={model ? AI_MODEL_NAMES[model] : ""} open={open} onClick={() => setOpen((o) => !o)} />
        {open && (
          <div role="menu" aria-label="Model" className="absolute inset-x-0 bottom-full z-30 mx-auto mb-2 w-64 overflow-hidden rounded-lg border border-line bg-bg p-1 text-left shadow-[0_8px_30px_rgb(0_0_0/0.35)]">
            {MODELS.map((m) => (
              <button
                key={m}
                type="button"
                role="menuitemradio"
                aria-checked={m === model}
                onClick={() => {
                  setModel(m);
                  setOpen(false);
                }}
                className="flex w-full items-start gap-2.5 rounded-md px-3 py-2.5 text-left transition-colors hover:bg-tint"
              >
                <IconCheck className={cn("mt-0.5 size-3.5 shrink-0", m === model ? "text-fg" : "invisible")} />
                <span>
                  <span className="block text-sm text-fg">{AI_MODEL_NAMES[m]}</span>
                  <span className="mt-0.5 block text-xs leading-snug text-muted">{WHAT[m]}</span>
                </span>
              </button>
            ))}
          </div>
        )}
      </div>
      {used !== null && (
        <span aria-live="polite" title="Each step the Assistant takes counts as one request" className="whitespace-nowrap tabular-nums">
          · {aiUsedText(used.used, used.perDay)}
        </span>
      )}
    </div>
  );
}
