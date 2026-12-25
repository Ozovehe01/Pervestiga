// POST /api/machine — one question to the caller's cloud machine (lib/ai/machine.ts): run a command, read
// more of its output, stop it, read or change a file, keep and undo. The Assistant and the user's own
// GitHub part both come here. The machine is found or started by lib/server/machine.ts.
import { NextResponse } from "next/server";
import { cloudFailure } from "@/lib/server/cloud-failure";
import { machineRequest } from "@/lib/ai/machine";
import { appOrigin } from "@/lib/server/background-runs";
import { machineGitConfig } from "@/lib/server/github";
import { askMachine, MachineRefused, MachineSaid } from "@/lib/server/machine";
import { machineGpu } from "@/lib/server/machine-gpu";
import { runEnv } from "@/lib/server/run-prep";
import { jsonError, readBody, requireSession } from "@/lib/server/session";

export const runtime = "nodejs";
export const maxDuration = 300; // a first start may wait for its image

export async function POST(request: Request) {
  const session = await requireSession(request);
  if (session instanceof NextResponse) return session;
  const input = await readBody(request, (v) => machineRequest.safeParse(v));
  if (input instanceof NextResponse) return input;
  try {
    return NextResponse.json(await askMachine(session.userId, input, { env: () => runEnv(session, request), git: () => machineGitConfig(session, appOrigin(request)), gpu: (want) => machineGpu(session, want) }));
  } catch (e) {
    if (e instanceof MachineSaid) return jsonError(422, e.message);
    if (e instanceof MachineRefused) return e.response;
    console.error("machine failed", e);
    return cloudFailure(e);
  }
}
