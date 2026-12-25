// /api/git/<owner>/<repo>.git/…, and /api/git/api.github.com/… for gh — git on the user's cloud machine reaches GitHub through here (its
// settings say so: lib/ai/github.ts). The ticket it carries was made for that machine's last command, and
// only this server can open it: the user's key is added here, and the Assistant's
// push goes through only to a repository they said yes to; what they run themselves is up to them. With gh the Assistant only reads.
import { GIT_TICKET_HEADER, gitAsk, gitHubAsk, notAllowed, ONLY_READS, onlyReads } from "@/lib/ai/github";
import { openGitTicket } from "@/lib/server/github";

export const runtime = "nodejs";
export const maxDuration = 300;

/** git shows a plain-text answer to whoever ran it. */
const said = (status: number, text: string) => new Response(`${text}\n`, { status, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" } });

/** What is between two ends of one connection, and what is said here itself. */
const NOT_PASSED = new Set(["host", "connection", "authorization", "accept-encoding", "content-encoding", "content-length", "transfer-encoding", "keep-alive", "expect", "set-cookie", "cookie", "upgrade", "te", "trailer", "proxy-connection", "proxy-authorization", GIT_TICKET_HEADER.toLowerCase()]);
const passed = (from: Headers) => new Headers([...from].filter(([h]) => !NOT_PASSED.has(h) && !/^(x-vercel|x-forwarded|x-real|forwarded|x-matched)/.test(h)));

/** gh's question to GitHub, and all of GitHub's answer. */
async function tell(request: Request, to: string): Promise<Response> {
  const answer = (status: number, message: string) => Response.json({ message }, { status, headers: { "cache-control": "no-store" } });
  const ticket = openGitTicket(request.headers.get(GIT_TICKET_HEADER));
  if (!ticket) return answer(403, "GitHub's sign-in for this command has ended. Run the command again.");
  const reads = request.method === "GET" || request.method === "HEAD";
  let body: BodyInit | null = reads ? null : request.body;
  if (!ticket.own && !reads) {
    if (request.method !== "POST" || to.split("?")[0] !== "https://api.github.com/graphql") return answer(403, ONLY_READS);
    // Sent on as it was understood here, so there is no other way to read it.
    const asked = (await request.json().catch(() => null)) as { query?: unknown; variables?: unknown; operationName?: unknown } | null;
    if (typeof asked?.query !== "string" || !onlyReads(asked.query)) return answer(403, ONLY_READS);
    body = JSON.stringify({ query: asked.query, variables: asked.variables, operationName: asked.operationName });
  }
  const headers = passed(request.headers);
  headers.set("authorization", `token ${ticket.a}`);
  headers.set("accept-encoding", "identity");
  // The key goes to GitHub alone: gh follows by itself.
  const init: RequestInit & { duplex?: "half" } = { method: request.method, headers, body, redirect: "manual", cache: "no-store", signal: request.signal, ...(body ? { duplex: "half" } : {}) };
  const res = await fetch(to, init).catch((e: unknown) => {
    console.error("git gate: GitHub didn't answer gh", e);
    return null;
  });
  if (!res) return answer(502, "GitHub didn't answer. Try again.");
  const back = passed(res.headers);
  back.set("cache-control", "no-store");
  return new Response(res.body, { status: res.status, headers: back });
}

async function pass(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const to = gitHubAsk(url.pathname.replace(/^\/api\/git\//, ""));
  if (to) return tell(request, to + url.search);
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

export { pass as GET, pass as HEAD, pass as POST, pass as PUT, pass as PATCH, pass as DELETE };
