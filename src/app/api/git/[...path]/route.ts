// /api/git/<owner>/<repo>.git/… — git on the user's cloud machine reaches GitHub through here (its
// settings say so: lib/ai/github.ts). The ticket it carries was made for that machine's last command, and
// only this server can open it: the user's key is added here, and the Assistant's
// push goes through only to a repository they said yes to; what they run themselves is up to them. Nothing else of GitHub is reachable this way.
import { GIT_TICKET_HEADER, gitAsk, notAllowed } from "@/lib/ai/github";
import { openGitTicket } from "@/lib/server/github";

export const runtime = "nodejs";
export const maxDuration = 300;

/** git shows a plain-text answer to whoever ran it. */
const said = (status: number, text: string) => new Response(`${text}\n`, { status, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" } });

async function pass(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const ask = gitAsk(request.method, decodeURIComponent(url.pathname.replace(/^\/api\/git\//, "")), url.searchParams.get("service"));
  if (!ask) return said(404, "Not something git asks for.");
  const ticket = openGitTicket(request.headers.get(GIT_TICKET_HEADER));
  if (!ticket) return said(403, "GitHub's sign-in for this command has ended. Run the command again.");
  if (ask.writes && !ticket.own && !ticket.repos.includes(ask.repo.toLowerCase())) return said(403, notAllowed(ask.repo));
  const headers = new Headers({ authorization: `Basic ${Buffer.from(`x-access-token:${ticket.a}`).toString("base64")}`, "user-agent": request.headers.get("user-agent") ?? "git", "accept-encoding": "identity" });
  for (const h of ["accept", "content-type", "content-encoding", "git-protocol"]) {
    const v = request.headers.get(h);
    if (v) headers.set(h, v);
  }
  const init: RequestInit & { duplex?: "half" } = { method: request.method, headers, redirect: "follow", cache: "no-store", signal: request.signal };
  if (request.method === "POST") Object.assign(init, { body: request.body, duplex: "half", redirect: "manual" });
  const res = await fetch(ask.to, init).catch((e: unknown) => {
    console.error("git gate: GitHub didn't answer", e);
    return null;
  });
  if (!res) return said(502, "GitHub didn't answer. Try again.");
  if (res.status === 401) return said(403, "GitHub doesn't let this connection in there. Connect GitHub again in Settings.");
  if (res.status === 404) return said(404, `There is no ${ask.repo} that the user's GitHub account can open.`);
  return new Response(res.body, { status: res.status, headers: { "content-type": res.headers.get("content-type") ?? "application/octet-stream", "cache-control": "no-store" } });
}

export { pass as GET, pass as POST };
