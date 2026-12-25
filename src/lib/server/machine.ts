// Server-side only: the user's cloud machines on Modal, computers that stay while they are used, for the
// Assistant's shell and the user's terminal (lib/ai/machine.ts). Each user has one of their own, found
// again by its name; it starts on the first request and ends by itself ten minutes after the last
// (pv_machine.py `serve`), so it costs nothing between. Its files are in the user's own storage
// (/lab/work/<note>), where server cells read and write them too, and what is installed on it is kept there.
// CPU work has no allowance and no time limit of ours: a machine lives for a day at most, the provider's
// longest. A command may start with another machine's name (elsewhere): `on test1 …` is a separate one
// with a system of its own, `gpu …` one with a card, which counts against the day's GPU hours.
import { createHash, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { z } from "zod";
import { elsewhere, MACHINE_WAIT_S, type Elsewhere, type machineRequest } from "../ai/machine";
import { cacheEnv, GPUS, LAB_DIR } from "../run/server-languages";
import { findMachine, MACHINE_LIFE_S, otherMachines, startMachine, type CloudMachine } from "./sandbox";

const PROGRAM = "/opt/pv/machine.py";
const VERSION = "/opt/pv/version";
/** What the program is told: where the storage is. */
const MACHINE_ENV = { PV_LAB: LAB_DIR, PV_WORK: `${LAB_DIR}/work`, PV_KEPT: `${LAB_DIR}/.kept`, PV_VOLUME: LAB_DIR, PV_ENVS: `${LAB_DIR}/env`, PV_GITCONFIG: "/etc/gitconfig" };
/** The program last: what waits for it finds the rest there. */
const PARTS = [["/opt/pv/pv_shell.sh", "pv_shell.sh"], ["/opt/pv/pv_complete.sh", "pv_complete.sh"], ["/opt/pv/pv_get.sh", "pv_get.sh"], ["/opt/pv/pv_gh.py", "pv_gh.py"], [PROGRAM, "pv_machine.py"]] as const;
let sources: string[] | undefined;
const parts = () => (sources ??= PARTS.map(([, file]) => readFileSync(join(process.cwd(), "src/lib/server", file), "utf8")));

/**
 * What a machine keeps on its own disk (its jobs, its shells) is of this form. A machine of another form isn't found
 * any more, and what runs on it is lost to its user: changed only when the program can't read what an earlier one left.
 */
const FORM = "6cf21c44";
/** A machine's name: the user's, and which of theirs it is. */
export const machineName = (userId: string, on = "") => `machine-${userId}-${FORM}${on && `-${on}`}`;
/** The program's version. A machine that has another is given this one as it runs (update): what runs on it goes on. */
const version = () => (versionIs ??= createHash("sha256").update(parts().join("\0")).digest("hex").slice(0, 12));
let versionIs: string | undefined;
/** The machine's program is of another version. */
const OLD = 97;

/** A GPU for this long, when the command doesn't say; and the longest it may ask for. */
const GPU_TIME_S = { default: 3600, max: 12 * 3600 } as const;
/** An unused GPU ends sooner: it costs by the minute. */
const GPU_IDLE_S = 120;
const systemDir = (on: string) => `${LAB_DIR}/.system/${on === "gpu" || !on ? "own" : on}`;
/** What a machine's program is told of which one it is. A separate one has its own installs; one with a card has the user's own. */
const settings = (on: string, lifeSec: number, gpu = ""): Record<string, string> => ({
  ...MACHINE_ENV,
  PV_ON: on,
  PV_LIFE: String(lifeSec),
  PV_SYSTEM: systemDir(on),
  ...(on === "gpu" ? { PV_SYSTEM_READ: "1", PV_IDLE: String(GPU_IDLE_S), PV_GPU: gpu } : on ? { PV_ENVS: `${systemDir(on)}/env` } : {}),
});

/** Words for the person, from the machine (a missing file, text that isn't there). */
export class MachineSaid extends Error {}
/** A GPU was refused: the answer to send. */
export class MachineRefused extends Error {
  constructor(readonly response: Response) {
    super("refused");
  }
}

/** What this needs from outside: the provider's machines, the user's keys, and their GPU hours. */
interface Deps {
  find?: typeof findMachine;
  start?: typeof startMachine;
  others?: typeof otherMachines;
  env: () => Promise<Record<string, string>>;
  /** git's settings there: the way to the user's GitHub (github.ts). */
  git?: () => Promise<{ git: string; own: string }>;
  /**
   * Asked before a GPU is started: how long it may have, counted against the user's GPU hours, with what gives them
   * back if it never started; or the refusal to send. `agent`: the Assistant asks, and whether the user agreed to a GPU.
   */
  gpu: (want: { note: string; card: string; seconds: number; agent: { gpuOk: boolean } | null }) => Promise<{ seconds: number; back: () => Promise<void> } | Response>;
}

/** Puts the program there, each file whole at once: a machine that is starting waits for the last, one that runs goes on with the new ones. */
async function give(m: CloudMachine, running: boolean): Promise<void> {
  const tag = randomUUID().slice(0, 8);
  await Promise.all(PARTS.map(([to], i) => m.put(`${to}.${tag}`, parts()[i]!)));
  const placed = PARTS.map(([to]) => `mv ${to}.${tag} ${to}`);
  const said = `printf %s ${version()} > ${VERSION}`;
  const { code, err } = await m.exec(["sh", "-c", (running ? [...placed, `python3 ${PROGRAM} update`, said] : [...placed.slice(0, -1), said, placed.at(-1)!]).join(" && ")]);
  if (code !== 0) throw new Error(`the machine's program wasn't put there (${code}): ${err.slice(-500)}`);
}

/** Waits for the program to be there, and gives up when it never comes: a machine nobody finished starting must not stay. */
const whenThere = (then: string) => ["sh", "-c", `n=0; while [ ! -f ${PROGRAM} ]; do n=$((n+1)); [ $n -gt 6000 ] && exit 1; sleep 0.1; done; ${then === "serve" ? "" : `[ "$(cat ${VERSION} 2>/dev/null)" = ${version()} ] || { cat >/dev/null; exit ${OLD}; }; `}exec python3 ${PROGRAM} ${then}`];

/** One of the user's machines: the one running, or a new one. */
async function theMachine(userId: string, { find = findMachine, start = startMachine }: Deps, on = "", lifeSec: number = MACHINE_LIFE_S, gpu?: string): Promise<CloudMachine> {
  const name = machineName(userId, on);
  const now = await find(name);
  if (now) return now;
  const made = await start(userId, { name, on, command: whenThere("serve"), env: settings(on, lifeSec, gpu), lifeSec, ...(gpu ? { gpu } : {}) });
  if (made === "taken") {
    // Two requests started it at once: the other one's is used.
    const other = await find(name);
    if (!other) throw new Error("the machine started elsewhere, and is gone");
    return other;
  }
  try {
    await give(made, false);
    return made;
  } catch (e) {
    made.end();
    throw e;
  }
}

/** The user's own keys, with their names said, so the shell never writes them down (pv_shell.sh). */
const hidden = (env: Record<string, string>) => ({ ...env, PV_PRIVATE: Object.keys(env).join(" ") });

/** One question to the program inside, answered by its one line. */
async function askIn(m: CloudMachine, body: unknown, env: Record<string, string>, on = ""): Promise<Record<string, unknown>> {
  const once = () => m.exec(whenThere("ask"), { input: JSON.stringify(body), env: { ...cacheEnv(), ...settings(on, MACHINE_LIFE_S), ...env }, timeoutMs: (MACHINE_WAIT_S + 120) * 1000 });
  let answer = await once();
  if (answer.code === OLD) {
    await give(m, true);
    answer = await once();
  }
  const { out, err, code } = answer;
  if (code !== 0) throw new Error(`the machine's program ended with ${code}: ${err.slice(-500)}`);
  return JSON.parse(out.trim().split("\n").at(-1) ?? "") as Record<string, unknown>;
}

const spent = (s: number) => (s < 5400 ? `${Math.max(1, Math.round(s / 60))} min` : `${Math.round(s / 360) / 10} h`);

/** The user's machine with a card: the one running, when it will do, or a new one, once their GPU hours cover it. */
async function theGpu(userId: string, note: string, want: Elsewhere, agent: { gpuOk: boolean } | null, deps: Deps): Promise<CloudMachine> {
  const now = await (deps.find ?? findMachine)(machineName(userId, "gpu"));
  if (now) {
    const is = await askIn(now, { op: "settle", space: note }, {}, "gpu");
    const left = Number(is.left ?? 0);
    const does = (!want.card || want.card === is.gpu) && (want.seconds ? want.seconds <= left + 60 : left > 120);
    if (does) {
      // Its hours are taken already; the Assistant still needs the user's yes to use it.
      if (!agent || agent.gpuOk) return now;
    } else if (!is.free) {
      throw new MachineSaid(`Your ${String(is.gpu)} GPU is in use (${spent(left)} left). Wait for it to finish, or end it with: gpu off`);
    }
  }
  const card = want.card ?? "T4";
  const got = await deps.gpu({ note, card, seconds: Math.min(want.seconds ?? GPU_TIME_S.default, GPU_TIME_S.max), agent });
  if (got instanceof Response) throw new MachineRefused(got);
  now?.end();
  try {
    // The one ended a moment ago may still hold the name.
    for (let i = 0; now && i < 20 && (await (deps.find ?? findMachine)(machineName(userId, "gpu"))); i++) await new Promise((r) => setTimeout(r, 500));
    return await theMachine(userId, deps, "gpu", got.seconds, card);
  } catch (e) {
    await got.back();
    throw e;
  }
}

const HOW_GPU = `Put a command after gpu to run it on a machine with a GPU, on the same files:
  gpu python3 train.py          a T4 (16 GB), for up to an hour
  gpu 3h A100 python3 train.py  a bigger one, for longer
  gpu off                       end it
Cards: ${GPUS.join(", ")}. Each hour counts as one of your GPU runs for the day.`;
const howOn = (name: string) => `Put a command after the name to run it on a separate machine: on ${name} make test. Its files in /lab are yours; its installs are its own. End it with: on ${name} off`;

/** An answer from another machine, its jobs named as that one's. */
function from(on: string, answer: Record<string, unknown>): Record<string, unknown> {
  const at = (j: unknown) => `${String(j)}@${on}`;
  return { ...answer, ...("job" in answer ? { job: at(answer.job) } : {}), ...(Array.isArray(answer.running) ? { running: answer.running.map(at) } : {}) };
}

type Seen = { job: string; began?: number };
/** The note's terminals as they stand, whichever machine each command is on, in the order they were given. */
async function allJobs(userId: string, note: string, deps: Deps): Promise<Record<string, unknown>> {
  const [own, others] = await Promise.all([
    (deps.find ?? findMachine)(machineName(userId)).then((m) => m && askIn(m, { op: "jobs", space: note }, {})),
    beside(userId, deps).then((all) => Promise.all(all.map(({ on, machine }) => askIn(machine, { op: "jobs", space: note }, {}, on).then((a) => (a.jobs as Seen[]).map((j) => ({ ...j, job: `${j.job}@${on}` })), () => [])))),
  ]);
  const jobs = [...((own?.jobs as Seen[] | undefined) ?? []), ...others.flat()].sort((a, b) => (a.began ?? 0) - (b.began ?? 0)).map(({ began: _, ...j }) => j);
  if (!own) return { jobs, cwd: "", asleep: true };
  const { ok: _, ...seen } = own;
  return { ...seen, jobs };
}

const beside = (userId: string, deps: Deps) =>
  (deps.others ?? otherMachines)(userId).catch((e: unknown) => {
    console.warn("machine: the others weren't listed", e);
    return [];
  });

/** Asks the user's machine, starting it when it isn't there. Throws MachineSaid with words for the person. */
export async function askMachine(userId: string, { note, fresh, ...request }: z.output<typeof machineRequest>, deps: Deps): Promise<Record<string, unknown>> {
  const find = deps.find ?? findMachine;
  let ask: Record<string, unknown> & { op: string } = request;
  let on = "";
  /** Typed by the user in their terminal, not run by the Assistant. */
  let mine = false;
  let m: CloudMachine | null = null;
  // Only looking: never a reason to start one.
  if (request.op === "jobs") return allJobs(userId, note, deps);
  if (request.op === "complete" && !(await find(machineName(userId)))) return { word: "", options: [] };
  if (request.op === "clear") {
    const own = await find(machineName(userId));
    await Promise.all([...(own ? [askIn(own, { ...request, space: note }, {})] : []), ...(await beside(userId, deps)).map((o) => askIn(o.machine, { ...request, space: note }, {}, o.on))]);
    return {};
  }
  if ("job" in request && request.job.includes("@")) {
    const [job, name] = request.job.split("@") as [string, string];
    on = name;
    ask = { ...request, job };
    m = await find(machineName(userId, on));
    if (!m) throw new MachineSaid(on === "gpu" ? "GPU machine ended. Files in the note's folder are kept." : `Machine ${on} ended. Files in the note's folder are kept.`);
  }
  if (request.op === "run") {
    const { gpuOk, ...run } = request;
    // An app that doesn't say so yet: only the user's own terminal has a screen.
    const agent = gpuOk === undefined && run.tty ? null : { gpuOk: !!gpuOk };
    ask = run;
    mine = !agent;
    const other = elsewhere(run.command, GPUS);
    if (other) {
      on = other.on;
      if (!other.command) throw new MachineSaid(on === "gpu" ? HOW_GPU : howOn(on));
      if (other.command === "off") {
        const there = await find(machineName(userId, on));
        there?.end();
        throw new MachineSaid(there ? (on === "gpu" ? "GPU machine stopped." : `Machine ${on} stopped.`) : on === "gpu" ? "No GPU machine is running." : `No machine named ${on} is running.`);
      }
      // It starts in the folder the user's own shell is in.
      const own = await find(machineName(userId)).then((o) => o && askIn(o, { op: "jobs", space: note }, {})).catch(() => null);
      const tabs = (own?.tabs as { tab: number; cwd: string }[] | undefined) ?? [];
      const cwd = (run.tab ?? 1) === 1 ? own?.cwd : tabs.find((t) => t.tab === run.tab)?.cwd;
      m = on === "gpu" ? await theGpu(userId, note, other, agent, deps) : await theMachine(userId, deps, on);
      ask = { ...run, command: other.command, ...(typeof cwd === "string" && cwd ? { cwd } : {}) };
    }
  }
  m ??= await theMachine(userId, deps);
  // What cells and other machines wrote since shows after the storage is read again, which it can't be while a file in it is open.
  if ((fresh || ask.op === "mark" || (on && ask.op === "run")) && (await askIn(m, { op: "settle", space: note }, {}, on)).free) await m.readAgain().catch((e: unknown) => console.warn("machine: storage not read again", e));
  const git = ask.op === "run" ? await deps.git?.() : undefined;
  const { ok, said, ...answer } = await askIn(m, { ...ask, space: note, ...(git && { git: git.git }), ...(mine ? { own: git?.own ?? "" } : {}) }, ask.op === "run" ? hidden(await deps.env()) : {}, on);
  if (!ok) throw new MachineSaid(typeof said === "string" ? said : "The machine couldn't do that.");
  return on ? from(on, answer) : answer;
}
