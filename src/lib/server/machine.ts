// Server-side only: the user's cloud machine on Modal, a computer that stays while it is used, for the
// Assistant's shell and the GitHub part (lib/ai/machine.ts). One per user, found again by its name;
// it starts on the first request and ends by itself ten minutes after the last (pv_machine.py `serve`),
// so it costs nothing between. Its files are in the user's own storage (/lab/work/<note>), where server
// cells read and write them too, and outlive it. No GPU: that stays with cells, which the user agrees to.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { z } from "zod";
import { MACHINE_WAIT_S, type machineRequest } from "../ai/machine";
import { cacheEnv, LAB_DIR } from "../run/server-languages";
import { findMachine, startMachine, type CloudMachine } from "./sandbox";

const PROGRAM = "/opt/pv/machine.py";
/** What the program is told: where the storage is. */
const MACHINE_ENV = { PV_LAB: LAB_DIR, PV_WORK: `${LAB_DIR}/work`, PV_KEPT: `${LAB_DIR}/.kept`, PV_VOLUME: LAB_DIR, PV_ENVS: `${LAB_DIR}/env`, PV_GITCONFIG: "/etc/gitconfig" };
/** The program last: what waits for it finds the rest there. */
const PARTS = [["/opt/pv/pv_shell.sh", "pv_shell.sh"], ["/opt/pv/pv_complete.sh", "pv_complete.sh"], ["/opt/pv/pv_get.sh", "pv_get.sh"], [PROGRAM, "pv_machine.py"]] as const;
let sources: string[] | undefined;
const parts = () => (sources ??= PARTS.map(([, file]) => readFileSync(join(process.cwd(), "src/lib/server", file), "utf8")));

/** The machine's name: the user's, and the program's version, so a deploy's change starts a new one. */
export const machineName = (userId: string) => `machine-${userId}-${createHash("sha256").update(parts().join("\0")).digest("hex").slice(0, 8)}`;

/** Words for the person, from the machine (a missing file, text that isn't there). */
export class MachineSaid extends Error {}
/** Starting one more was refused: the answer to send. */
export class MachineRefused extends Error {
  constructor(readonly response: Response) {
    super("refused");
  }
}

/** What this needs from outside: the provider's machines, the user's keys, and the hour's limit. */
interface Deps {
  find?: typeof findMachine;
  start?: typeof startMachine;
  env: () => Promise<Record<string, string>>;
  /** git's settings there: the way to the user's GitHub (github.ts). */
  git?: () => Promise<string>;
  /** Asked before one more is started: null, or the refusal to send. */
  allow: () => Promise<Response | null>;
}

const whenThere = (then: string) => ["sh", "-c", `while [ ! -f ${PROGRAM} ]; do sleep 0.1; done; exec python3 ${PROGRAM} ${then}`];

/** The user's machine: the one running, or a new one. */
async function theMachine(userId: string, { find = findMachine, start = startMachine, allow }: Deps): Promise<CloudMachine> {
  const name = machineName(userId);
  const now = await find(name);
  if (now) return now;
  const no = await allow();
  if (no) throw new MachineRefused(no);
  const made = await start(userId, name, whenThere("serve"));
  if (made === "taken") {
    // Two requests started it at once: the other one's is used.
    const other = await find(name);
    if (!other) throw new Error("the machine started elsewhere, and is gone");
    return other;
  }
  try {
    // Moved into place whole: `serve` starts as soon as the program is there.
    await Promise.all(PARTS.map(([to], i) => made.put(to === PROGRAM ? `${to}.part` : to, parts()[i]!)));
    await made.exec(["mv", `${PROGRAM}.part`, PROGRAM]);
    return made;
  } catch (e) {
    made.end();
    throw e;
  }
}

/** The user's own keys, with their names said, so the shell never writes them down (pv_shell.sh). */
const hidden = (env: Record<string, string>) => ({ ...env, PV_PRIVATE: Object.keys(env).join(" ") });

/** One question to the program inside, answered by its one line. */
async function askIn(m: CloudMachine, body: unknown, env: Record<string, string>): Promise<Record<string, unknown>> {
  const { out, err, code } = await m.exec(whenThere("ask"), { input: JSON.stringify(body), env: { ...cacheEnv(), ...MACHINE_ENV, ...env }, timeoutMs: (MACHINE_WAIT_S + 60) * 1000 });
  if (code !== 0) throw new Error(`the machine's program ended with ${code}: ${err.slice(-500)}`);
  return JSON.parse(out.trim().split("\n").at(-1) ?? "") as Record<string, unknown>;
}

/** Asks the user's machine, starting it when it isn't there. Throws MachineSaid with words for the person. */
export async function askMachine(userId: string, { note, fresh, ...ask }: z.output<typeof machineRequest>, deps: Deps): Promise<Record<string, unknown>> {
  // Only looking: never a reason to start one.
  if (ask.op === "jobs") {
    const now = await (deps.find ?? findMachine)(machineName(userId));
    if (!now) return { jobs: [], cwd: "", asleep: true };
    const { ok: _, ...seen } = await askIn(now, { op: "jobs", space: note }, {});
    return seen;
  }
  if (ask.op === "complete" && !(await (deps.find ?? findMachine)(machineName(userId)))) return { word: "", options: [] };
  if (ask.op === "clear" && !(await (deps.find ?? findMachine)(machineName(userId)))) return {};
  const m = await theMachine(userId, deps);
  // What cells wrote since shows after the storage is read again, which it can't be while a file in it is open.
  if ((fresh || ask.op === "mark") && (await askIn(m, { op: "settle", space: note }, {})).free) await m.readAgain().catch((e: unknown) => console.warn("machine: storage not read again", e));
  const { ok, said, ...answer } = await askIn(m, { ...ask, space: note, ...(ask.op === "run" ? { git: await deps.git?.() } : {}) }, ask.op === "run" ? hidden(await deps.env()) : {});
  if (!ok) throw new MachineSaid(typeof said === "string" ? said : "The machine couldn't do that.");
  return answer;
}

