// Run contracts shared by the UI and the runners (no heavy imports here).
import type { CapturedOutputs, Logged } from "./outputs";

export type Stream = "stdout" | "stderr";

export interface RunResult {
  outcome: "ok" | "error" | "timeout" | "stopped";
  error: { text: string; line: number | null } | null;
  ms: number;
  /** A background server run's id: the page clears its stored result once it saved the run. */
  serverRunId?: string;
  /** The limit a "timeout" run hit, in ms (the stop message says it). */
  limitMs?: number;
  /** Figures, tables and charts the run produced (Python), before upload. */
  outputs?: CapturedOutputs | null;
  /** What the code logged with log(), kept even when the run drew nothing (experiment tracking). */
  logged?: Logged | null;
  /**
   * The browser can't run this code (Python that needs TensorFlow, PyTorch, or an R package with
   * no browser build); nothing of it ran. Run sends it to the server instead.
   */
  needsServer?: boolean;
  /** Not ended: only no longer followed here (RunHandle.detach). Nothing to show or save. */
  detached?: boolean;
}
