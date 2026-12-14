/**
 * The Assistant's code goes into the editor line by line, as if written there: the lines it keeps
 * stay, the rest is written out one line at a time (about 2.5 s at most, however long the code).
 * At once when the user prefers less motion or the tab isn't showing.
 */
export async function writeLineByLine(before: string, code: string, show: (c: string) => void): Promise<void> {
  const still = typeof window !== "undefined" && (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches || document.hidden);
  if (still || before === code) return show(code);
  const was = before.split("\n");
  const lines = code.split("\n");
  let keep = 0;
  while (keep < was.length && keep < lines.length && was[keep] === lines[keep]) keep++;
  const each = Math.max(8, Math.min(40, 2500 / Math.max(lines.length - keep, 1)));
  for (let i = keep; i < lines.length; i++) {
    show(lines.slice(0, i + 1).join("\n"));
    await new Promise((r) => setTimeout(r, each));
  }
  show(code);
}
