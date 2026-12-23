// Server-side only: the user's GitHub connection, and the only file that talks to GitHub as them. It is
// made with one tap (GitHub's own sign-in; GITHUB_CLIENT_ID and GITHUB_CLIENT_SECRET, of an OAuth app, or of a
// GitHub App with its GITHUB_APP_SLUG too: the user then picks the repositories it may open) or with a token they paste. It is kept sealed (secret-box.ts) and never goes into a machine: git there
// asks /api/git with a short-lived ticket, and that adds it (lib/ai/github.ts).
import { createHash, randomBytes } from "node:crypto";
import { gitConfig, repoName, type GitHubRepo, type GitHubStatus } from "../ai/github";
import { isSealed, open, seal } from "./secret-box";
import type { Session } from "./session";

const API = "https://api.github.com";
const CALLBACK_PATH = "/api/github/callback";
/** The cookie that holds one connect's verifier and state (sent only to /api/github). */
export const GITHUB_COOKIE = "pv_github_connect";
/** Longer than a command usually takes; a new one comes with every command. */
const TICKET_MS = 2 * 3600_000;
/** What the user has open (an agent of their own, say) goes on for as long as its machine may. */
const OWN_TICKET_MS = 24 * 3600_000;

const oauth = () => {
  const id = process.env.GITHUB_CLIENT_ID?.trim();
  const secret = process.env.GITHUB_CLIENT_SECRET?.trim();
  return id && secret ? { id, secret } : null;
};
/** Whether connecting with one tap is set up on this server. */
export const canSignIn = () => oauth() !== null;
/** Where the user picks the repositories a GitHub App may open, the first time and later. */
const choosePage = () => {
  const slug = process.env.GITHUB_APP_SLUG?.trim();
  return slug && oauth() ? `https://github.com/apps/${encodeURIComponent(slug)}/installations/new` : null;
};
const isPasted = (token: string) => /^(?:github_pat_|ghp_)/.test(token);
/** The page to send someone to who has signed in and not picked any repository yet; null when there is nothing left to do. */
export async function mustChoose(g: GitHubGrant): Promise<string | null> {
  const page = choosePage();
  if (!page) return null;
  const res = await api(g.a, "/user/installations?per_page=1").catch(() => null);
  const n = res?.ok ? ((await res.json().catch(() => null)) as { total_count?: unknown } | null)?.total_count : null;
  return n === 0 ? page : null;
}

/** Words for the person: what GitHub refused, and why. */
export class GitHubSaid extends Error {}

/** What is stored: the key (`a`), its renewal and end when it has them, and whose it is. */
export interface GitHubGrant { a: string; r?: string; e?: number; u: string; id: number }

const b64url = (b: Buffer) => b.toString("base64url");
export function newConnect(): { verifier: string; challenge: string; state: string } {
  const verifier = b64url(randomBytes(32));
  return { verifier, challenge: b64url(createHash("sha256").update(verifier).digest()), state: b64url(randomBytes(16)) };
}

/** GitHub's sign-in and Authorize page. `repo`: making and saving to repositories, private ones too (a GitHub App asks for what it was set up with). */
export function authorizeUrl(origin: string, challenge: string, state: string): string {
  const q = new URLSearchParams({ client_id: oauth()?.id ?? "", redirect_uri: `${origin}${CALLBACK_PATH}`, scope: "repo", state, code_challenge: challenge, code_challenge_method: "S256" });
  return `https://github.com/login/oauth/authorize?${q}`;
}

async function tokenRequest(form: Record<string, string>): Promise<Omit<GitHubGrant, "u" | "id"> | null> {
  const app = oauth();
  if (!app) return null;
  const res = await fetch("https://github.com/login/oauth/access_token", {
    method: "POST",
    headers: { accept: "application/json", "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: app.id, client_secret: app.secret, ...form }),
    signal: AbortSignal.timeout(15_000),
  }).catch(() => null);
  const t = (await res?.json().catch(() => null)) as { access_token?: unknown; refresh_token?: unknown; expires_in?: unknown; error?: unknown } | null;
  if (typeof t?.access_token !== "string" || !t.access_token) {
    console.error("github token request refused", res?.status, typeof t?.error === "string" ? t.error : "");
    return null;
  }
  return {
    a: t.access_token,
    ...(typeof t.refresh_token === "string" && t.refresh_token ? { r: t.refresh_token } : {}),
    ...(typeof t.expires_in === "number" && t.expires_in > 0 ? { e: Date.now() + t.expires_in * 1000 } : {}),
  };
}

const api = (token: string, path: string, init: RequestInit = {}) =>
  fetch(`${API}${path}`, { ...init, headers: { accept: "application/vnd.github+json", authorization: `Bearer ${token}`, "user-agent": "Pervestiga", "x-github-api-version": "2022-11-28", ...(init.body ? { "content-type": "application/json" } : {}) }, signal: AbortSignal.timeout(20_000) });

/** Whose key it is; null when GitHub doesn't take it. */
async function whose(token: string): Promise<{ u: string; id: number } | null> {
  const res = await api(token, "/user").catch(() => null);
  const me = res?.ok ? ((await res.json().catch(() => null)) as { login?: unknown; id?: unknown } | null) : null;
  return typeof me?.login === "string" && typeof me.id === "number" ? { u: me.login, id: me.id } : null;
}

export async function exchangeCode(origin: string, code: string, verifier: string): Promise<GitHubGrant | null> {
  const t = await tokenRequest({ code, redirect_uri: `${origin}${CALLBACK_PATH}`, code_verifier: verifier });
  const me = t && (await whose(t.a));
  return t && me ? { ...t, ...me } : null;
}

/** A pasted token, once GitHub says whose it is. */
export async function pastedGrant(token: string): Promise<GitHubGrant> {
  const me = await whose(token);
  if (!me) throw new GitHubSaid("GitHub doesn’t accept that token. Check it is still active and copied whole.");
  return { a: token, ...me };
}

export function readGrant(plain: string | null | undefined): GitHubGrant | null {
  try {
    const g = JSON.parse(plain ?? "") as GitHubGrant;
    return typeof g.a === "string" && typeof g.u === "string" && typeof g.id === "number" ? g : null;
  } catch {
    return null;
  }
}

async function call(session: Session, fn: string, args?: Record<string, unknown>): Promise<unknown> {
  const { data, error } = await session.db.rpc(fn, args);
  if (error) {
    console.error(`${fn} failed`, error);
    throw new GitHubSaid("GitHub can’t be reached from Pervestiga right now. Try again later.");
  }
  return data;
}

export const saveGrant = (session: Session, g: GitHubGrant) => call(session, "github_save", { key: seal(JSON.stringify(g)), login: g.u });

/** The connection, renewed first when it is about to end; null when there is none (or it couldn't be read). */
export async function githubAccess(session: Session): Promise<(GitHubGrant & { repos: string[] }) | null> {
  const s = (await call(session, "github_saved")) as { key?: string; repos?: string[] } | null;
  const g = readGrant(isSealed(s?.key) ? open(s?.key) : null);
  if (!g) return null;
  const repos = Array.isArray(s?.repos) ? s.repos : [];
  if (!g.e || g.e > Date.now() + 10 * 60_000) return { ...g, repos };
  const t = g.r ? await tokenRequest({ grant_type: "refresh_token", refresh_token: g.r }) : null;
  if (!t) return g.e > Date.now() ? { ...g, repos } : null;
  const fresh: GitHubGrant = { ...t, r: t.r ?? g.r, u: g.u, id: g.id };
  await saveGrant(session, fresh);
  return { ...fresh, repos };
}

/** What the app shows; never the key. */
export async function status(session: Session): Promise<GitHubStatus> {
  const g = await githubAccess(session);
  return { connected: !!g, login: g?.u ?? null, repos: g?.repos ?? [], signIn: canSignIn(), choose: g && !isPasted(g.a) ? choosePage() : null };
}

/** Lets go of the connection here, and of the permission on GitHub (one made by a tap; a pasted token stays the user's to delete). */
export async function disconnect(session: Session): Promise<void> {
  const g = await githubAccess(session).catch(() => null);
  await call(session, "github_save", { key: "", login: "" });
  const app = oauth();
  if (g && app && !isPasted(g.a)) {
    await fetch(`${API}/applications/${app.id}/grant`, {
      method: "DELETE",
      headers: { accept: "application/vnd.github+json", "user-agent": "Pervestiga", authorization: `Basic ${Buffer.from(`${app.id}:${app.secret}`).toString("base64")}`, "content-type": "application/json" },
      body: JSON.stringify({ access_token: g.a }),
      signal: AbortSignal.timeout(10_000),
    }).catch(() => {});
  }
}

const NOT_CONNECTED = "GitHub isn’t connected. Connect it first.";

/** Makes the repository ready to be saved to, the user having said so: made if it isn't there (in their own account), and allowed. */
export async function readyRepo(session: Session, asked: string, isPrivate: boolean): Promise<GitHubRepo> {
  const g = await githubAccess(session);
  if (!g) throw new GitHubSaid(NOT_CONNECTED);
  const repo = repoName(asked.includes("/") ? asked : `${g.u}/${asked}`);
  if (!repo) throw new GitHubSaid("A repository’s name can hold letters, digits, dots, dashes and underscores.");
  const [owner, name] = repo.split("/") as [string, string];
  const gone = () => new GitHubSaid("GitHub didn’t answer. Try again.");
  type Repo = { full_name: string; html_url: string; private: boolean; archived?: boolean; permissions?: { push?: boolean } };
  const got = await api(g.a, `/repos/${repo}`).catch(() => { throw gone(); });
  if (got.status === 401) throw new GitHubSaid("GitHub no longer accepts this connection. Disconnect it in Settings and connect again.");
  let r = got.ok ? ((await got.json()) as Repo) : null;
  const made = !r;
  if (!r) {
    if (got.status !== 404) throw gone();
    if (owner.toLowerCase() !== g.u.toLowerCase()) throw new GitHubSaid(`There is no ${repo} that your GitHub account can open.`);
    const res = await api(g.a, "/user/repos", { method: "POST", body: JSON.stringify({ name, private: isPrivate, auto_init: false }) }).catch(() => { throw gone(); });
    if (!res.ok) {
      console.error("github repo not made", res.status, (await res.text().catch(() => "")).slice(0, 300));
      if (res.status === 422 && choosePage() && !isPasted(g.a)) throw new GitHubSaid(`GitHub didn’t make ${name}. If you already have one with that name, let Pervestiga open it: tap Choose repositories.`);
      throw new GitHubSaid(res.status === 403 || res.status === 404 ? "This connection can’t make repositories. Make one on github.com, then save to it here." : `GitHub didn’t make ${name}. Try another name.`);
    }
    r = (await res.json()) as Repo;
  } else if (r.archived || r.permissions?.push === false) throw new GitHubSaid(r.archived ? `${r.full_name} is archived, so nothing can be saved to it.` : `Your GitHub account can open ${r.full_name} but not change it.`);
  await call(session, "github_allow", { repo: r.full_name, allowed: true });
  return { repo: r.full_name, url: r.html_url, made, private: r.private };
}

/** The repositories the user last worked on, theirs and those they help with. */
export async function recentRepos(session: Session): Promise<string[]> {
  const g = await githubAccess(session);
  if (!g) throw new GitHubSaid(NOT_CONNECTED);
  const res = await api(g.a, "/user/repos?per_page=100&sort=pushed").catch(() => null);
  const list = res?.ok ? ((await res.json().catch(() => [])) as { full_name?: unknown }[]) : [];
  return list.map((r) => r.full_name).filter((n): n is string => typeof n === "string");
}

export const disallow = (session: Session, repo: string) => call(session, "github_allow", { repo: repoName(repo) ?? "", allowed: false });

// ------------------------------------------------------------------ the cloud's machine

/** `own`: for what the user runs themselves, which may save wherever their account may. */
interface Ticket { a: string; repos: string[]; x: number; own?: boolean }

/**
 * git's settings for the user's cloud machine: the way through /api/git, with a ticket only this server can
 * open. `git` is for what the Assistant runs, `own` for what the user typed.
 */
export async function machineGitConfig(session: Session, origin: string): Promise<{ git: string; own: string }> {
  const g = await githubAccess(session).catch(() => null);
  if (!g) return { git: gitConfig(null), own: gitConfig(null) };
  const settings = (more: Omit<Ticket, "a" | "repos">) => gitConfig({ base: `${origin}/api/git`, ticket: seal(JSON.stringify({ a: g.a, repos: g.repos, ...more } satisfies Ticket)), user: { login: g.u, id: g.id } });
  return { git: settings({ x: Date.now() + TICKET_MS }), own: settings({ x: Date.now() + OWN_TICKET_MS, own: true }) };
}

export function openGitTicket(t: string | null, now = Date.now()): Ticket | null {
  if (!isSealed(t)) return null;
  try {
    const v = JSON.parse(open(t) ?? "") as Ticket;
    return typeof v.a === "string" && Array.isArray(v.repos) && v.x > now ? v : null;
  } catch {
    return null;
  }
}
