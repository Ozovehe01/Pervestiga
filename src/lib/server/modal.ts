// Server-side only: runs one cell in a fresh Modal Sandbox and returns its output.
// Limits (CPU, memory, time, optional GPU) come from server-languages.ts.
// The network is closed while the code runs unless the cell asks (`# network:`): `# pip:`
// packages are installed into the image as a cached layer, not inside the sandbox.
//
// A run that waits in the request (runOnModal) runs as an exec in an idle sandbox: a sandbox
// command's stdout reaches us through Modal's log stream, which cuts lines at 64 KiB and drops
// output that arrives fast (pv_capture's outputs bundle is one long line), while an exec's stdout
// is streamed whole. A background run (startOnModal) is the sandbox's own command, pv_job.py, which
// writes the output to files and sends it back itself, so no stream is involved.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { AlreadyExistsError, ModalClient, NotFoundError, type Image, type Sandbox, type Volume } from "modal";
import {
  autoInstallNote,
  buildCommand,
  finishRun,
  CACHE_DIR,
  cacheEnv,
  cacheVolumeName,
  labVolumeName,
  LAB_DIR,
  capturesOutputs,
  imageLayers,
  machineLayers,
  IMAGES,
  LIMITS,
  pythonImageLayers,
  sandboxNetwork,
  SERVER_LANGUAGES,
  SERVER_OUTPUT_BYTES,
  sourceFiles,
  WORKDIR,
  type Directives,
  type ImageId,
  type ServerLanguageId,
  type ServerRunResponse,
} from "../run/server-languages";

const APP_NAME = "pervestiga-runs";
let capture: string | undefined;
/** public/workers/pv_capture.py: the same capture the browser runs (bundled via next.config outputFileTracingIncludes). */
let get: string | null = null;
/** What a cell's shell lines need next to pv_capture.py: commands that install themselves, as in the note's terminal. */
const shellFiles = (language: ServerLanguageId): Record<string, string> => (language === "python" ? { "pv_get.sh": (get ??= readFileSync(join(process.cwd(), "src/lib/server/pv_get.sh"), "utf8")) } : {});
const captureSource = () => (capture ??= readFileSync(join(process.cwd(), "public/workers/pv_capture.py"), "utf8"));
let job: string | undefined;
/** src/lib/server/pv_job.py: runs a background run's code and sends its result back (bundled like pv_capture). */
const jobSource = () => (job ??= readFileSync(join(process.cwd(), "src/lib/server/pv_job.py"), "utf8"));
let client: ModalClient | undefined;

function modal(): ModalClient {
  const tokenId = process.env.MODAL_TOKEN_ID;
  const tokenSecret = process.env.MODAL_TOKEN_SECRET;
  if (!tokenId || !tokenSecret) throw new Error("Server runs are not configured (MODAL_TOKEN_ID / MODAL_TOKEN_SECRET)");
  client ??= new ModalClient({ tokenId, tokenSecret });
  return client;
}

/** The image a run starts from: the language's base, and for Python the preinstalled set plus the cell's `# pip:` layer. */
function image(m: ModalClient, id: ImageId, packages: readonly string[] = []): Image {
  const base = m.images.fromRegistry(IMAGES[id]);
  const layers = id === "python" ? pythonImageLayers(packages) : imageLayers(id);
  return layers.reduce((img, layer) => img.dockerfileCommands(layer), base);
}

/** The hosts PV_DATA's files download from and PV_SAVE's go to (the app's Storage), reachable whatever the cell's network says: the user's own files. */
export function dataHosts(env: Record<string, string>): string[] {
  const hosts = new Set<string>();
  for (const key of ["PV_DATA", "PV_SAVE"]) {
    try {
      for (const f of JSON.parse(env[key] ?? "[]") as { url: string }[]) hosts.add(new URL(f.url).hostname);
    } catch {
      /* a malformed list adds no host */
    }
  }
  return [...hosts];
}

/** The sandbox's size and lifetime for a run (`extraSec`: time it may live past the code's limit). */
function sandboxOptions(d: Directives, extraSec: number, alwaysHosts: readonly string[] = []) {
  return {
    cpu: LIMITS.cpu,
    cpuLimit: LIMITS.cpu,
    memoryMiB: LIMITS.memoryMiB,
    memoryLimitMiB: d.gpu ? LIMITS.gpuMemoryLimitMiB : LIMITS.memoryLimitMiB,
    timeoutMs: (d.timeoutSec + extraSec) * 1000,
    ...sandboxNetwork(d.network, alwaysHosts),
    ...(d.gpu ? { gpu: d.gpu } : {}),
  };
}

/**
 * A sandbox from the run's image. The cell's other imports install with its `# pip:` packages; a
 * name pip can't find fails that layer's build, so the run goes ahead without them and says why.
 */
async function createSandbox(m: ModalClient, language: ServerLanguageId, d: Directives, base: Parameters<ModalClient["sandboxes"]["create"]>[2], userId?: string): Promise<{ sb: Sandbox; note: string }> {
  const app = await m.apps.fromName(APP_NAME, { createIfMissing: true });
  const options = { ...base, ...(await userCache(m, userId, base?.env)) };
  const imageId = SERVER_LANGUAGES[language].image;
  try {
    return { sb: await m.sandboxes.create(app, image(m, imageId, [...d.packages, ...d.auto]), options), note: "" };
  } catch (e) {
    if (!d.auto.length) throw e;
    console.error("auto-install layer failed", d.auto, e);
    return { sb: await m.sandboxes.create(app, image(m, imageId, d.packages), options), note: autoInstallNote(d.auto) };
  }
}

/**
 * The user's own download cache: a persistent volume mounted at CACHE_DIR, with the loaders'
 * caches pointed at it (cacheEnv), so a dataset or model downloaded once is there next time.
 * One volume per user: a shared one would let a user plant files another user's code loads.
 * Without a user, or if the volume can't be had, the run goes ahead without a cache.
 */
async function userCache(m: ModalClient, userId: string | undefined, env: Record<string, string> | undefined) {
  const name = userId ? cacheVolumeName(userId) : null;
  const lab = userId ? labVolumeName(userId) : null;
  if (!name || !lab) return {};
  const volumes: Record<string, Volume> = {};
  let vars: Record<string, string> = {};
  try {
    volumes[CACHE_DIR] = await m.volumes.fromName(name, { createIfMissing: true });
    vars = cacheEnv();
  } catch (e) {
    console.error("cache volume unavailable", e);
  }
  // The user's lab storage (models, checkpoints, large data), kept between runs; version 2 volumes
  // hold large files (up to 1 TiB each) and any number of them. Without it the run still goes ahead.
  try {
    volumes[LAB_DIR] = await m.volumes.fromName(lab, { createIfMissing: true, version: 2 });
    vars = { ...vars, PV_LAB: LAB_DIR };
  } catch (e) {
    console.error("lab volume unavailable", e);
  }
  return Object.keys(volumes).length ? { volumes, env: { ...vars, ...(env ?? {}) } } : {};
}

/**
 * Starts a background run (any server language): the sandbox's own command waits for its files, then pv_job.py
 * runs the code under its time limit and POSTs the raw result to `callback` with `token`. Returns
 * at once; the sandbox ends when the job has sent its result (or at its own deadline).
 * `appHost`: reachable whatever the cell's network says, so the result can come back.
 */
export async function startOnModal(language: ServerLanguageId, code: string, d: Directives, env: Record<string, string>, job: { callback: string; token: string; appHost: string; userId?: string }): Promise<{ sandboxId: string; note: string }> {
  const m = modal();
  const { sb, note } = await createSandbox(m, language, d, {
    ...sandboxOptions(d, 180, [job.appHost, ...dataHosts(env)]),
    env: { ...env, PV_MAX_TOTAL_BYTES: String(SERVER_OUTPUT_BYTES) },
    command: ["sh", "-c", `while [ ! -f ${WORKDIR}/.go ]; do sleep 0.2; done; exec python3 -u ${WORKDIR}/.pv_job.py`],
  }, job.userId);
  try {
    for (const [name, text] of Object.entries({ ...sourceFiles(language, code, capturesOutputs(language) ? captureSource() : ""), ...shellFiles(language) })) await sb.filesystem.writeText(text, `${WORKDIR}/${name}`);
    await sb.filesystem.writeText(jobSource(), `${WORKDIR}/.pv_job.py`);
    await sb.filesystem.writeText(JSON.stringify({ command: buildCommand(language, d), callback: job.callback, token: job.token, watch: d.watch }), `${WORKDIR}/.job.json`);
    await sb.filesystem.writeText("", `${WORKDIR}/.go`);
    return { sandboxId: sb.sandboxId, note };
  } catch (e) {
    void sb.terminate().catch(() => {});
    throw e;
  }
}

/** Deletes a user's own persistent volumes (lab and download cache), for account deletion. Gone already is fine. */
export async function deleteUserVolumes(userId: string): Promise<void> {
  // The machines beside their own end first: one still going would write there again.
  await otherMachines(userId).then((all) => all.forEach((o) => o.machine.end())).catch(() => {});
  const mine = [labVolumeName(userId), cacheVolumeName(userId)].filter((n): n is string => n !== null);
  await Promise.all(mine.map((n) => modal().volumes.delete(n, { allowMissing: true }).catch(() => {})));
}

/** Stops a background run's sandbox (gone already is fine). */
export async function stopOnModal(sandboxId: string): Promise<void> {
  const sb = await modal().sandboxes.fromId(sandboxId).catch(() => null);
  await sb?.terminate().catch(() => {});
}

/**
 * What a background run is doing right now, from the .status.json its sandbox keeps (pv_job.py):
 * the phase, how long the code has run, and its latest line of output. null while the machine is
 * still starting (no file yet), or when it can't be read in `withinMs` (the page just asks again).
 */
export async function liveStatus(sandboxId: string, withinMs = 4000): Promise<unknown | null> {
  const read = (async () => {
    const sb = await modal().sandboxes.fromId(sandboxId);
    return JSON.parse(await sb.filesystem.readText(`${WORKDIR}/.status.json`)) as unknown;
  })().catch(() => null);
  return Promise.race([read, new Promise<null>((resolve) => setTimeout(() => resolve(null), withinMs))]);
}

/** Whether a background run's sandbox has certainly ended (false when it can't be asked). */
export async function sandboxEnded(sandboxId: string): Promise<boolean> {
  try {
    const sb = await modal().sandboxes.fromId(sandboxId);
    return (await sb.poll()) !== null;
  } catch {
    return false;
  }
}

/** Whether a background run's sandbox is still running (false when it ended or can't be found). */
export async function sandboxRunning(sandboxId: string): Promise<boolean> {
  try {
    const sb = await modal().sandboxes.fromId(sandboxId);
    return (await sb.poll()) === null;
  } catch {
    return false;
  }
}

/** `env`: extra environment for the code (the caller's dataset keys, datasetEnv). */
export async function runOnModal(language: ServerLanguageId, code: string, d: Directives, signal?: AbortSignal, env: Record<string, string> = {}, userId?: string): Promise<ServerRunResponse> {
  const m = modal();
  const started = Date.now();
  // No command: the sandbox idles until terminated; timeoutMs is the hard backstop
  // (`timeout` inside the command stops the code first).
  const { sb, note } = await createSandbox(m, language, d, sandboxOptions(d, 60, dataHosts(env)), userId);
  const cached = userId && cacheVolumeName(userId) ? cacheEnv() : {};
  const stop = () => void sb.terminate().catch(() => {});
  signal?.addEventListener("abort", stop, { once: true });
  try {
    for (const [name, text] of Object.entries({ ...sourceFiles(language, code, capturesOutputs(language) ? captureSource() : ""), ...shellFiles(language) })) {
      await sb.filesystem.writeText(text, `${WORKDIR}/${name}`);
    }
    const run = await sb.exec(buildCommand(language, d), {
      mode: "text",
      env: capturesOutputs(language) ? { ...cached, ...env, PV_MAX_TOTAL_BYTES: String(SERVER_OUTPUT_BYTES) } : { ...cached, ...env },
    });
    const [raw, stderr, exitCode] = await Promise.all([run.stdout.readText(), run.stderr.readText(), run.wait()]);
    return finishRun({ language, gpu: d.gpu, network: d.network, note }, raw, stderr, exitCode, Date.now() - started);
  } finally {
    signal?.removeEventListener("abort", stop);
    stop();
  }
}

// ------------------------------------------------------------------ the workspace's machine (machine.ts)

/** Longest one lives, whatever it is doing (the provider's own longest); it ends by itself long before when nobody uses it. */
export const MACHINE_LIFE_S = 24 * 3600;
/**
 * What a machine may grow to. It holds the first of each pair and pays for more only while it uses it,
 * so the size is a ceiling, not a price.
 */
const MACHINE_SIZE = { cpu: 2, cpuLimit: 16, memoryMiB: 2048, memoryLimitMiB: 65_536 } as const;
const GPU_MACHINE_SIZE = { cpu: 2, cpuLimit: 8, memoryMiB: 8192, memoryLimitMiB: 32_768 } as const;

/** What a machine is started as: its name, its program, that program's settings, how long it lives, and its card. */
export interface MachineStart {
  name: string;
  command: string[];
  env: Record<string, string>;
  lifeSec: number;
  /** Which of the user's machines it is: "" their own, "gpu", or a separate one's name. */
  on: string;
  gpu?: string;
}

/** A machine that stays: what machine.ts needs of it, whoever provides it. */
export interface CloudMachine {
  /** Runs a program to its end, with `input` on its standard input. */
  exec(command: string[], opts?: { input?: string; env?: Record<string, string>; timeoutMs?: number }): Promise<{ out: string; err: string; code: number }>;
  put(path: string, text: string): Promise<void>;
  /** Reads the user's storage again: what other machines wrote there. Fails while a file in it is open. */
  readAgain(): Promise<void>;
  end(): void;
}

const machineOf = (sb: Sandbox): CloudMachine => ({
  async exec(command, { input, env, timeoutMs } = {}) {
    const p = await sb.exec(command, { mode: "text", ...(env ? { env } : {}), ...(timeoutMs ? { timeoutMs } : {}) });
    if (input !== undefined) {
      const w = p.stdin.getWriter();
      await w.write(input);
      await w.close();
    }
    const [out, err, code] = await Promise.all([p.stdout.readText(), p.stderr.readText(), p.wait()]);
    return { out, err, code };
  },
  put: (path, text) => sb.filesystem.writeText(text, path),
  readAgain: () => sb.reloadVolumes({ timeoutMs: 15_000 }),
  end: () => void sb.terminate().catch(() => {}),
});

/** The machine running under a name, or null. */
export async function findMachine(name: string): Promise<CloudMachine | null> {
  try {
    return machineOf(await modal().sandboxes.fromName(APP_NAME, name));
  } catch (e) {
    if (e instanceof NotFoundError) return null;
    throw e;
  }
}

/** The user's machines running beside their own: which each is, and how to ask it. */
export async function otherMachines(userId: string): Promise<{ on: string; machine: CloudMachine }[]> {
  const m = modal();
  const app = await m.apps.fromName(APP_NAME, { createIfMissing: true });
  const out: { on: string; machine: CloudMachine }[] = [];
  for await (const sb of m.sandboxes.list({ appId: app.appId, tags: { beside: userId } })) {
    const { on } = await sb.getTags();
    if (on) out.push({ on, machine: machineOf(sb) });
  }
  return out;
}

/** Starts one of the user's cloud machines: the cells' Python with a terminal's tools, their storage, and the whole web. "taken" when one of that name started meanwhile. */
export async function startMachine(userId: string, { name, command, env, lifeSec, on, gpu }: MachineStart): Promise<CloudMachine | "taken"> {
  const m = modal();
  const app = await m.apps.fromName(APP_NAME, { createIfMissing: true });
  const kept = await userCache(m, userId, env);
  // Its files would go with it: better to say it can't start than to lose them.
  if (!("volumes" in kept) || !kept.volumes?.[LAB_DIR]) throw new Error("the user's storage isn't available");
  const image = machineLayers().reduce((img, layer) => img.dockerfileCommands(layer), m.images.fromRegistry(IMAGES.python));
  try {
    return machineOf(await m.sandboxes.create(app, image, { ...(gpu ? { ...GPU_MACHINE_SIZE, gpu } : MACHINE_SIZE), timeoutMs: lifeSec * 1000, name, command, ...(on ? { tags: { beside: userId, on } } : {}), ...kept }));
  } catch (e) {
    if (e instanceof AlreadyExistsError) return "taken";
    throw e;
  }
}

// ------------------------------------------------------------------ the lab (Models library)

/** The lab's sandboxes use a plain Python image (no packages): listing and serving files need none. */
const LAB_IMAGE = "python:3.12-slim";

/** A small CPU sandbox with the user's lab mounted read-only; null for an id that isn't a UUID. */
async function labSandbox(userId: string, opts: { timeoutMs: number; encryptedPorts?: number[]; env?: Record<string, string>; command?: string[] }): Promise<Sandbox | null> {
  const name = labVolumeName(userId);
  if (!name) return null;
  const m = modal();
  const app = await m.apps.fromName(APP_NAME, { createIfMissing: true });
  const volume = await m.volumes.fromName(name, { createIfMissing: true, version: 2 });
  return m.sandboxes.create(app, m.images.fromRegistry(LAB_IMAGE), {
    cpu: 1,
    memoryMiB: 1024,
    timeoutMs: opts.timeoutMs,
    volumes: { [LAB_DIR]: volume.withMountOptions({ readOnly: true }) },
    env: { PV_LAB: LAB_DIR, ...(opts.env ?? {}) },
    ...(opts.encryptedPorts ? { encryptedPorts: opts.encryptedPorts } : {}),
    ...(opts.command ? { command: opts.command } : {}),
  });
}

/** What the user's lab holds (SCAN_LAB's JSON); [] when it's empty or can't be read. */
export async function listLabOnModal(userId: string, scan: string): Promise<unknown[]> {
  const sb = await labSandbox(userId, { timeoutMs: 120_000 });
  if (!sb) return [];
  try {
    const p = await sb.exec(["python3", "-c", scan]);
    const [out, code] = await Promise.all([p.stdout.readText(), p.wait()]);
    if (code !== 0) return [];
    const list = JSON.parse(out.trim().split("\n").at(-1) ?? "[]") as unknown;
    return Array.isArray(list) ? list : [];
  } finally {
    void sb.terminate().catch(() => {});
  }
}

/**
 * A short-lived private download of one lab path: a sandbox serves just that file (a folder zipped)
 * at an unguessable address for `minutes`, then ends. Returns the address once it answers.
 */
export async function labDownloadOnModal(userId: string, path: string, fileName: string, serve: string, token: string, minutes = 30): Promise<string | null> {
  const sb = await labSandbox(userId, { timeoutMs: minutes * 60_000, encryptedPorts: [8000], env: { PV_PATH: path, PV_TOKEN: token }, command: ["python3", "-c", serve] });
  if (!sb) return null;
  const tunnel = (await sb.tunnels(60_000))[8000];
  if (!tunnel) {
    void sb.terminate().catch(() => {});
    return null;
  }
  const base = `https://${tunnel.host}${tunnel.port === 443 ? "" : `:${tunnel.port}`}`;
  // The server answers within seconds of starting (a folder is zipped as it's sent): wait for it, well
  // within the route's time, so a machine that never answers is ended here, not left for 30 minutes.
  for (let i = 0; i < 45; i++) {
    const res = await fetch(`${base}/`, { method: "GET" }).catch(() => null);
    if (res && res.status === 404) return `${base}/${token}/${encodeURIComponent(fileName)}`;
    await new Promise((r) => setTimeout(r, 1000));
  }
  void sb.terminate().catch(() => {});
  return null;
}
