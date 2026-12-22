"use client";
// The workspace's cloud machine from the browser: POST /api/machine with the page's own fetch.
import { machineOver } from "./ai/machine";
import { said } from "./lab/routes";

export const machineHere = (noteId: string) =>
  machineOver(noteId, async (body, signal) => said(await fetch("/api/machine", { method: "POST", cache: "no-store", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal }), "The cloud machine didn’t answer. Try again."));
