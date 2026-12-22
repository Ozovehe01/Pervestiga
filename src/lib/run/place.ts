// Where a cell runs, in plain words: automatic, the server, a card of the server's, or the user's own
// Hugging Face account (which they pay for); and the longest it may take. The choice is kept in the cell itself, as the comment lines the server reads
// (server-languages.ts parseDirectives) plus `# where: server`, which the apps read before they run it (`# where: huggingface` the server reads too).
// Pure. The Android app's core/Place.kt is a port (shared cases: tests/fixtures/place.ts).
import { languageConfig } from "../code/languages";

export type PlaceKind = "auto" | "server" | "gpu" | "own";
export interface Place {
  kind: PlaceKind;
  /** The card, when kind is "gpu"; for "own", the card or null for none. */
  gpu: string | null;
  /** The longest it may run, in minutes; null when the cell doesn't say (an hour). */
  minutes: number | null;
}

/** The cards a person picks from, smallest first: what each is for, in plain words. Any other card can still be written as `# gpu:`. */
export const PLACE_GPUS: readonly { id: string; label: string; for: string }[] = [
  { id: "T4", label: "T4 · 16 GB", for: "Most training and pretrained models" },
  { id: "A10G", label: "A10G · 24 GB", for: "Bigger models, about twice as fast" },
  { id: "A100", label: "A100 · 40 GB", for: "Large models" },
  { id: "H100", label: "H100 · 80 GB", for: "The largest models, and the fastest" },
];
/** What a person picks from on their own Hugging Face account ("none": no GPU). Its A100 has 80 GB, and it has no H100. */
export const OWN_GPUS: readonly { id: string; label: string; for: string }[] = [
  { id: "none", label: "No GPU", for: "Data work and scikit-learn, for a few cents an hour" },
  { id: "T4", label: "T4 · 16 GB", for: "Most training and pretrained models" },
  { id: "A10G", label: "A10G · 24 GB", for: "Bigger models, about twice as fast" },
  { id: "L40S", label: "L40S · 48 GB", for: "Large models" },
  { id: "A100", label: "A100 · 80 GB", for: "The largest models, and the fastest" },
];
/** The time limits offered, in minutes. */
export const PLACE_MINUTES = [60, 180, 360, 720] as const;

const token = (language: string) => languageConfig(language).comment ?? "#";
const escaped = (s: string) => s.replace(/[/\\^$*+?.()|[\]{}]/g, "\\$&");
const line = (language: string, keys: string) => new RegExp(`^[ \\t]*${escaped(token(language))}[ \\t]*(${keys})[ \\t]*:[ \\t]*(.*)$`, "gim");

/** The time a `# timeout:` value stands for, in minutes; null when it can't be read. */
function minutesOf(value: string): number | null {
  const m = /^(\d+(?:\.\d+)?)\s*(s|sec|m|min|h|hr|hours?)?$/i.exec(value.trim());
  if (!m) return null;
  const unit = (m[2] ?? "s").toLowerCase();
  return Math.ceil((Number(m[1]) * (unit.startsWith("h") ? 3600 : unit.startsWith("m") ? 60 : 1)) / 60);
}

/** The place a cell's own lines ask for. */
export function readPlace(language: string, code: string): Place {
  const out: Place = { kind: "auto", gpu: null, minutes: null };
  for (const [, key, raw] of code.matchAll(line(language, "where|gpu|timeout"))) {
    const v = (raw ?? "").trim();
    const k = key!.toLowerCase();
    if (k === "timeout") out.minutes = minutesOf(v);
    else if (k === "where") {
      if (v.toLowerCase() === "huggingface" && language === "python") out.kind = "own";
      else if (v.toLowerCase() === "server" && out.kind === "auto") out.kind = "server";
    } else if (language === "python" && v && !["none", "cpu", "off", "no", "auto"].includes(v.toLowerCase())) {
      if (out.kind !== "own") out.kind = "gpu";
      out.gpu = PLACE_GPUS.find((g) => g.id.toLowerCase() === v.toLowerCase())?.id ?? v;
    }
  }
  return out;
}

/** The cell's code with its place written at the top, in place of what it said before. The rest is untouched. */
export function writePlace(language: string, code: string, place: Place): string {
  const t = token(language);
  const is = line(language, "where|gpu|timeout");
  const rest = code.split("\n").filter((l) => ((is.lastIndex = 0), !is.test(l)));
  const top: string[] = [];
  if (place.kind === "gpu") top.push(`${t} gpu: ${place.gpu ?? PLACE_GPUS[0]!.id}`);
  if (place.kind === "server") {
    top.push(`${t} where: server`);
    if (language === "python") top.push(`${t} gpu: none`);
  }
  if (place.kind === "own") top.push(`${t} where: huggingface`, `${t} gpu: ${place.gpu ?? "none"}`);
  if (place.minutes !== null) top.push(`${t} timeout: ${place.minutes % 60 ? `${place.minutes}m` : `${place.minutes / 60}h`}`);
  const at = /^(#!|<\?)/.test(rest[0] ?? "") ? 1 : 0; // a first line that must stay first
  return [...rest.slice(0, at), ...top, ...rest.slice(at)].join("\n");
}

/** What the cell's header says of a place someone chose: "T4 GPU", "Server", "Your Hugging Face · T4"; "" when it's automatic. */
export function placeLabel(p: Place): string {
  if (p.kind === "own") return `Your Hugging Face${p.gpu ? ` · ${p.gpu}` : ""}`;
  return p.kind === "gpu" ? `${p.gpu} GPU` : p.kind === "server" ? "Server" : "";
}
