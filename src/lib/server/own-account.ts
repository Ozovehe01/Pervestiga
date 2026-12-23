// Server-side only: a run on the user's own Hugging Face account (`# where: huggingface`): which of
// its machines, what it costs, what is installed there, and what the user is told and must agree to.
// Hugging Face bills them, not Pervestiga, so nothing starts without a price read from Hugging Face
// and the user's yes to the most the run can cost. The jobs themselves: hf-jobs.ts.
import { distributionFor, isStdlib, neededModules } from "@/lib/run/python-imports";
import image from "@/lib/run/python-image.json";
import { needsShell } from "@/lib/run/shell-lines";
import type { Directives, Gpu } from "@/lib/run/server-languages";
import { timeText, type RunPlan } from "./run-plan";

const PRICES_URL = "https://huggingface.co/api/jobs/hardware";
const PRICES_FOR_MS = 60 * 60_000;
/** Time a run's machine gets on top of the code's own limit, to install packages and send the result. It is paid for too. */
export const OWN_SETUP_SEC = 600;
/** The longest a run there may take: the time limit and the setup must fit in what a run's row holds (a day). */
const OWN_MAX_SEC = 23 * 3600;

/** Hugging Face's machine for each card. It has no H100, and its A100 has 80 GB. */
const FLAVORS: Partial<Record<Gpu, string>> = { T4: "t4-small", L4: "l4x1", A10G: "a10g-small", L40S: "l40sx1", A100: "a100-large", "A100-80GB": "a100-large" };
const CPU_FLAVOR = "cpu-upgrade";

export interface OwnMachine {
  /** Hugging Face's name for it. */
  flavor: string;
  /** In words: "T4 GPU, 16 GB". */
  name: string;
  /** US dollars a minute. */
  perMinute: number;
}

type Hardware = { name?: unknown; cpu?: unknown; ram?: unknown; accelerator?: { model?: unknown; vram?: unknown } | null; unitCostUSD?: unknown; unitLabel?: unknown };
let prices: { at: number; list: Hardware[] } | null = null;
/** For tests. */
export const forgetPrices = () => void (prices = null);

async function hardware(): Promise<Hardware[] | null> {
  if (prices && Date.now() - prices.at < PRICES_FOR_MS) return prices.list;
  try {
    const res = await fetch(PRICES_URL, { signal: AbortSignal.timeout(8_000) });
    const list = res.ok ? ((await res.json()) as unknown) : null;
    if (!Array.isArray(list) || !list.length) throw new Error(`prices answered ${res.status}`);
    prices = { at: Date.now(), list: list as Hardware[] };
    return prices.list;
  } catch (e) {
    console.error("hf prices unavailable", e);
    return null;
  }
}

const NO_PRICE = "Hugging Face’s prices can’t be read right now, so nothing was started on your account. Try again in a minute.";

/** The machine for a run and its price now, or why there is none. */
export async function ownMachine(gpu: Gpu | null): Promise<OwnMachine | { problem: string }> {
  const flavor = gpu ? FLAVORS[gpu] : CPU_FLAVOR;
  if (!flavor) return { problem: `Hugging Face has no ${gpu}. Its largest here is the A100 with 80 GB: write # gpu: A100, or run this on Pervestiga’s server.` };
  const list = await hardware();
  if (!list) return { problem: NO_PRICE };
  const h = list.find((x) => x.name === flavor);
  // Anything but a price per minute would make the sum below wrong: say so instead of guessing.
  if (!h || typeof h.unitCostUSD !== "number" || !(h.unitCostUSD > 0) || h.unitLabel !== "minute") return { problem: h ? NO_PRICE : "Hugging Face doesn’t offer this machine right now. Pick another one." };
  const words = (v: unknown) => (typeof v === "string" ? v.replace(/[^\w .-]/g, "").slice(0, 30) : "");
  const name = h.accelerator ? `${words(h.accelerator.model)} GPU, ${words(h.accelerator.vram)}` : `${words(h.cpu).replace(/ ?vCPU/, "")} processor cores, ${words(h.ram)} of memory`;
  return { flavor, name, perMinute: h.unitCostUSD };
}

/** The most a run can cost, in dollars, rounded up to the cent. */
export function mostItCosts(m: OwnMachine, timeoutSec: number): number {
  return Math.ceil(((timeoutSec + OWN_SETUP_SEC) / 60) * m.perMinute * 100 - 1e-6) / 100;
}

const usd = (n: number) => `$${n.toFixed(2)}`;
const hourly = (m: OwnMachine) => usd(Math.max(0.01, m.perMinute * 60));

/** What the cell can't do there, or null. */
export function ownRefusal(code: string, d: Directives): string | null {
  const bare = code.replace(/^\s*#.*$/gm, "");
  if (/(?<![\w./-])\/lab\b|\bPV_LAB\b/.test(bare)) return "This cell uses /lab, your storage on Pervestiga’s server, which isn’t on your Hugging Face account. Run it on Pervestiga’s server, or keep its files on Hugging Face instead.";
  if (d.timeoutSec > OWN_MAX_SEC) return `A run on your Hugging Face account can take up to ${OWN_MAX_SEC / 3600} h. Lower # timeout:.`;
  return null;
}

/** The plan shown before it runs ("Where it runs"). `allowed`: the user has let Pervestiga start runs there. */
export function ownPlan(m: OwnMachine, timeoutSec: number, reasons: readonly string[], allowed: boolean): RunPlan {
  return {
    machine: `${m.name}, on your Hugging Face account`,
    why: reasons.length ? `Chosen from your code: ${reasons.join(", ")}.` : "",
    time: `Stops after ${timeText(timeoutSec)} if it isn’t done. Files it leaves there are deleted when it ends.`,
    cost: `${hourly(m)} an hour, about ${usd(mostItCosts(m, timeoutSec))} at most, billed to you by Hugging Face.${allowed ? " It uses none of your GPU runs." : " Allow Pervestiga to start runs there first."}`,
    ok: allowed,
    ...(allowed ? {} : { offer: "hf-jobs" as const }),
  };
}

/** What the user is asked before a run there starts. */
export const ownQuestion = (m: OwnMachine, timeoutSec: number) =>
  `This runs on your own Hugging Face account: ${m.name}. It costs ${hourly(m)} an hour, about ${usd(mostItCosts(m, timeoutSec))} at most for this run, and Hugging Face bills you.`;

/** Said with the run's output. */
export const ownNotice = (m: OwnMachine) => `[Pervestiga] Ran on your Hugging Face account: ${m.name}, ${hourly(m)} an hour.\n`;

export const OWN_NOT_ALLOWED = "Pervestiga isn’t allowed to run on your Hugging Face account yet, so nothing was started. Allow it under Where it runs in the cell’s menu.";

/** Said to the Assistant: only the user spends their money. */
export const AGENT_OWN_ASK =
  "Not run: this cell runs on the user's own Hugging Face account, which costs them money, so only they can start it. Ask them to press Run on it (call finish and say what it is for), or remove its # where: huggingface line to run it on Pervestiga's server.";

const norm = (p: string) => p.toLowerCase().replace(/[-_.]+/g, "-");
const nameOf = (spec: string) => norm(spec.replace(/[[<>=!~;].*$/, ""));
const PINS = new Map(image.packages.map((p) => [nameOf(p), p]));
/** Reads and runs a cell's notebook commands. */
const JUPYTER = /'(.+)'/.exec(image.jupyter[0]!)![1]!;
/** What figures and tables need, always there. */
const BASE = ["numpy", "pandas", "matplotlib", "pillow"];
/** Packages some libraries load only when used, which Pervestiga's own server always has. */
const ALONGSIDE: Record<string, readonly string[]> = {
  transformers: ["accelerate", "sentencepiece", "protobuf"],
  trl: ["peft", "accelerate", "datasets", "transformers"],
  peft: ["accelerate", "transformers"],
  diffusers: ["transformers", "accelerate"],
  keras: ["tensorflow"],
  "sentence-transformers": ["transformers"],
};
const LOADED_BY: readonly [RegExp, string][] = [
  [/\b(?:read_excel|to_excel|ExcelWriter)\b/, "openpyxl"],
  [/\b(?:read_parquet|to_parquet|read_feather|to_feather)\b/, "pyarrow"],
  [/\bto_markdown\b/, "tabulate"],
  [/\bload_in_[48]bit\b|\bBitsAndBytesConfig\b/, "bitsandbytes"],
  [/\badd_scalar\b|\bSummaryWriter\b/, "tensorboard"],
];
/** The imports whose package has another name on Pervestiga's server. */
const SAME: Record<string, string> = { "opencv-python": "opencv-python-headless" };

/**
 * What to install for a cell: what it asks for (`# pip:`), what it imports, and what those load
 * later, at the versions Pervestiga's server has. `auto`: its imports that PyPI has and the server
 * doesn't (an import in neither is the code's own file, or a mistake the run will report).
 */
export function ownPackages(code: string, d: Pick<Directives, "packages" | "auto">): string[] {
  const asked = new Set(d.packages.map(nameOf));
  const known = new Set([...image.installed.map(norm), ...PINS.keys()]);
  const wanted = [...BASE];
  for (const m of neededModules(code)) {
    if (isStdlib(m) || m.startsWith("_")) continue;
    const dist = SAME[norm(distributionFor(m))] ?? distributionFor(m);
    if (known.has(norm(dist)) || d.auto.some((a) => norm(a) === norm(dist))) wanted.push(dist);
  }
  if (needsShell(code)) wanted.push(JUPYTER);
  for (const [re, dist] of LOADED_BY) if (re.test(code)) wanted.push(dist);
  // A Keras cell that brings its own engine doesn't need TensorFlow too.
  const engine = wanted.some((w) => ["torch", "jax"].includes(norm(w)));
  for (let i = 0; i < wanted.length; i++) for (const more of ALONGSIDE[norm(wanted[i]!)] ?? []) if (!(engine && more === "tensorflow") && !wanted.includes(more)) wanted.push(more);
  const out = new Map(d.packages.map((p) => [nameOf(p), p]));
  for (const w of wanted) if (!asked.has(norm(w)) && !out.has(norm(w))) out.set(norm(w), PINS.get(norm(w)) ?? w);
  return [...out.values()];
}
