"use client";
// The workspace's cloud machine from the browser: POST /api/machine with the page's own fetch.
import { machineOver, type Machine, Unreached } from "./ai/machine";
import { said } from "./lab/routes";

const here = new Map<string, Machine>();

/** The user ran a server cell in the note: what it saved in /lab is there for the next command. */
export const serverRan = (noteId: string) => here.get(noteId)?.cellRan();

export function machineHere(noteId: string): Machine {
  const m = machineOver(noteId, async (body, signal) => {
    const answer = await fetch("/api/machine", { method: "POST", cache: "no-store", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal }).catch((e: unknown) => {
      throw signal?.aborted ? e : new Unreached();
    });
    return said(answer, "The cloud machine didn’t answer. Try again.");
  });
  here.set(noteId, m);
  return m;
}
