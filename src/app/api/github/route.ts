// /api/github — the user's GitHub connection (lib/server/github.ts). GET: whether it is connected, as
// whom, and the repositories they let Pervestiga save to. POST: save a pasted token; make a repository
// ready to be saved to (the user tapped Save); take one back. DELETE: disconnect. Never the key.
import { NextResponse } from "next/server";
import { githubAsk } from "@/lib/ai/github";
import { disallow, disconnect, GitHubSaid, pastedGrant, readyRepo, recentRepos, saveGrant, status } from "@/lib/server/github";
import { canSeal } from "@/lib/server/secret-box";
import { apiError, jsonError, readBody, requireSession, type Session } from "@/lib/server/session";

export const runtime = "nodejs";

async function answered(request: Request, work: (session: Session) => Promise<unknown>): Promise<Response> {
  const session = await requireSession(request);
  if (session instanceof NextResponse) return session;
  try {
    const answer = await work(session);
    return answer instanceof Response ? answer : NextResponse.json(answer, { headers: { "cache-control": "no-store" } });
  } catch (e) {
    if (e instanceof GitHubSaid) return jsonError(422, e.message);
    console.error("github failed", e);
    return apiError("server", 502);
  }
}

export const GET = (request: Request) => answered(request, status);

export const POST = (request: Request) =>
  answered(request, async (session) => {
    const ask = await readBody(request, (v) => githubAsk.safeParse(v));
    if (ask instanceof NextResponse) return ask;
    if (ask.op === "save") return readyRepo(session, ask.repo, ask.private);
    if (ask.op === "repos") return { repos: await recentRepos(session) };
    if (ask.op === "disallow") await disallow(session, ask.repo);
    else {
      if (!canSeal()) throw new GitHubSaid("Connecting isn’t available right now. Try again later.");
      await saveGrant(session, await pastedGrant(ask.token));
    }
    return status(session);
  });

export const DELETE = (request: Request) => answered(request, async (session) => (await disconnect(session), status(session)));
