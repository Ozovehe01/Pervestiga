// GitHub for the workspace: names, git's settings, the gate, and the save script run for real: git on
// this machine, through the real /api/git route, to a git server standing in for github.com.
import { randomBytes } from "node:crypto";
import { execFile, spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from "node:fs";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { commandShown, GIT_TICKET_HEADER, gitAsk, gitConfig, gitHubAsk, onlyReads, openCommand, repoName, repoSlug, saveCommand, saveScript } from "@/lib/ai/github";
import { machineCall } from "@/lib/ai/agent-machine";
import type { AgentUndo } from "@/lib/ai/agent";
import type { Machine } from "@/lib/ai/machine";
import { disallow, disconnect, machineGitConfig, openGitTicket, pastedGrant, readyRepo, saveGrant, status } from "@/lib/server/github";
import type { Session } from "@/lib/server/session";
import { seal } from "@/lib/server/secret-box";

const KEY = "gho_theUsersOwnKeyNeverOnTheMachine";

describe("names", () => {
  it("reads a repository however it is written", () => {
    for (const t of ["ada/notes", "https://github.com/ada/notes", "https://github.com/ada/notes.git", "git@github.com:ada/notes.git", " github.com/ada/notes/ "]) expect(repoName(t)).toBe("ada/notes");
    for (const t of ["notes", "ada/notes/tree/main", "../notes", "ada/..", "ada/no tes", "ada/$(id)", "https://evil.com/ada/notes"]) expect(repoName(t)).toBeNull();
  });
  it("makes a name GitHub takes", () => {
    expect(repoSlug("My Thesis (final)")).toBe("My-Thesis-final");
    expect(repoSlug("Étude nº 2")).toBe("Etude-no-2");
    expect(repoSlug("数据")).toBe("my-project");
  });
});

describe("the gate", () => {
  it("knows git's own requests and nothing else", () => {
    expect(gitAsk("GET", "ada/notes.git/info/refs", "git-upload-pack")).toMatchObject({ repo: "ada/notes", writes: false });
    expect(gitAsk("GET", "ada/notes.git/info/refs", "git-receive-pack")?.writes).toBe(true);
    expect(gitAsk("POST", "ada/notes/git-receive-pack", null)).toEqual({ repo: "ada/notes", to: "https://github.com/ada/notes.git/git-receive-pack", writes: true });
    for (const [m, p, s] of [["GET", "ada/notes/settings", null], ["GET", "ada/notes/info/refs", null], ["GET", "ada/notes/git-receive-pack", null], ["POST", "../../git-receive-pack", null], ["DELETE", "ada/notes/git-upload-pack", null]] as const) expect(gitAsk(m, p, s)).toBeNull();
  });
});

describe("gh through the gate", () => {
  it("tells reading from changing (the same words as the Android app's GitHubAskTest)", () => {
    for (const q of ["{ viewer { login } }", "query { viewer { login } }", 'query A($n: Int = 3, $o: O = {a: 1}) @x { a(b: "mutation {") }\nfragment F on Repository { id }', "# mutation { x }\nquery{a}", "fragment F on R{id} query Q{...F}", '{ a(b: """} mutation { \\""" } mutation { """) }']) expect(onlyReads(q), q).toBe(true);
    for (const q of ["mutation { a }", "query A { a } mutation B { b }", "subscription { a }", "", "#", "{ a } }", "{ a", "\uFEFFmutation{a}", ",,mutation{a}", "query A{a}#\nmutation B{b}", "query A{a}#\rmutation B{b}", '{a(b:"\\\\")} mutation {c}', '{a(b:"""x""")} mutation {c}', "extend type A{b:C}"]) expect(onlyReads(q), q).toBe(false);
    for (const p of ["github.com/a/b", "api.github.com.evil.org/x", "ada/notes.git/info/refs", "api.github.com@evil.org/", ""]) expect(gitHubAsk(p)).toBeNull();
  });

  it("adds the key outside, lets the user do anything, and the Assistant only read", async () => {
    process.env.KEY_ENCRYPTION_SECRET ??= "a".repeat(64);
    const asked: { to: string; init: RequestInit }[] = [];
    vi.stubGlobal("fetch", async (to: string, init: RequestInit) => (asked.push({ to, init }), new Response('{"login":"ada"}', { headers: { "content-type": "application/json", link: "<https://api.github.com/x?page=2>; rel=next", "x-oauth-scopes": "repo" } })));
    const route = await import("@/app/api/git/[...path]/route");
    const ask = (method: "GET" | "POST" | "DELETE" | "PATCH", path: string, own?: true, body?: string) =>
      route[method](new Request(`https://app/api/git/api.github.com/${path}`, { method, body, headers: { [GIT_TICKET_HEADER]: seal(JSON.stringify({ a: KEY, repos: ["ada/notes"], x: Date.now() + 60_000, own })), authorization: "token connected-in-pervestiga" } }));
    try {
      const r = await ask("GET", "user/repos?page=1");
      expect([r.status, r.headers.get("link"), await r.text()]).toEqual([200, "<https://api.github.com/x?page=2>; rel=next", '{"login":"ada"}']);
      expect(asked[0]!.to).toBe("https://api.github.com/user/repos?page=1");
      expect(new Headers(asked[0]!.init.headers).get("authorization")).toBe(`token ${KEY}`);
      expect(new Headers(asked[0]!.init.headers).has(GIT_TICKET_HEADER)).toBe(false);
      expect((await ask("POST", "graphql", undefined, '{"query":"query{a}","variables":{"n":1}}')).status).toBe(200);
      const before = asked.length;
      for (const [m, p, b] of [["DELETE", "repos/ada/notes", undefined], ["PATCH", "repos/ada/notes", "{}"], ["POST", "repos/ada/notes/issues", "{}"], ["POST", "graphql", '{"query":"mutation{a}"}'], ["POST", "graphql", "[]"]] as const) expect((await ask(m, p, undefined, b)).status).toBe(403);
      expect(asked.length).toBe(before);
      expect((await ask("DELETE", "repos/ada/notes", true)).status).toBe(200);
      expect((await route.GET(new Request("https://app/api/git/api.github.com/user"))).status).toBe(403);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe("the Assistant asking to save", () => {
  it("shows a button and sends nothing", async () => {
    const ask = vi.fn();
    const machine = { ask, cellRan() {} } as unknown as Machine;
    const r = await machineCall({ tool: "save_to_github", folder: "", repo: "Sleep study", message: "" }, machine, { added: [], changed: [], note: [] } as unknown as AgentUndo, new AbortController().signal);
    expect(r.action.detail).toEqual({ kind: "github", folder: "", repo: "Sleep-study", message: "Saved from Pervestiga" });
    expect(r.result).toContain("Nothing is sent until they tap");
    expect(ask).not.toHaveBeenCalled();
  });
  it("reads in the terminal as what it does", () => {
    expect(commandShown(saveCommand({ folder: "", repo: "ada/notes", message: "x" }))).toBe("Save to GitHub: ada/notes");
    expect(commandShown(openCommand("ada/notes"))).toBe("Open from GitHub: ada/notes");
    expect(commandShown("ls -lh")).toBe("ls -lh");
  });
});

/** GitHub's API and the database, standing in: what each was asked. */
describe("/api/github", () => {
  let row: { key?: string; login?: string; repos?: string[] } = {};
  const made: unknown[] = [];
  const db = {
    rpc: async (fn: string, a: Record<string, unknown> = {}) => {
      if (fn === "github_save") row = a.key ? { key: a.key as string, login: a.login as string, repos: [] } : {};
      if (fn === "github_allow") row.repos = [...(row.repos ?? []).filter((r) => r !== String(a.repo).toLowerCase()), ...(a.allowed ? [String(a.repo).toLowerCase()] : [])];
      return { data: fn === "github_saved" ? row : null, error: null };
    },
  };
  const session = { userId: "u", db } as unknown as Session;
  beforeAll(() => {
    process.env.KEY_ENCRYPTION_SECRET ??= "a".repeat(64);
    vi.stubGlobal("fetch", async (url: string, init: RequestInit = {}) => {
      const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status });
      const path = new URL(url).pathname;
      if ((init.headers as Record<string, string>).authorization !== `Bearer ${KEY}`) return json({}, 401);
      if (path === "/user") return json({ login: "Ada", id: 7 });
      if (path === "/user/repos") return made.push(JSON.parse(init.body as string)), json({ full_name: "Ada/new-one", html_url: "https://github.com/Ada/new-one", private: true }, 201);
      if (path === "/repos/Ada/old") return json({ full_name: "Ada/old", html_url: "https://github.com/Ada/old", private: false, permissions: { push: true } });
      if (path === "/repos/big/lib") return json({ full_name: "big/lib", html_url: "x", private: false, permissions: { push: false } });
      return json({}, 404);
    });
  });
  afterAll(() => void vi.unstubAllGlobals());

  it("keeps the key sealed, and never says it", async () => {
    await expect(pastedGrant("ghp_wrongwrongwrongwrong")).rejects.toThrow("doesn’t accept");
    await saveGrant(session, await pastedGrant(KEY));
    expect(row.key).toMatch(/^enc:v1:/);
    const s = await status(session);
    expect(s).toMatchObject({ connected: true, login: "Ada", repos: [] });
    expect(JSON.stringify([s, row])).not.toContain(KEY);
  });
  it("makes a repository once, private unless told, and allows only that one", async () => {
    expect(await readyRepo(session, "new-one", true)).toMatchObject({ repo: "Ada/new-one", made: true });
    expect(made).toEqual([{ name: "new-one", private: true, auto_init: false }]);
    expect(await readyRepo(session, "Ada/old", true)).toMatchObject({ made: false, private: false });
    await expect(readyRepo(session, "big/lib", true)).rejects.toThrow("not change it");
    await expect(readyRepo(session, "someone/else", true)).rejects.toThrow("There is no someone/else");
    expect((await status(session)).repos).toEqual(["ada/new-one", "ada/old"]);
    // The machine gets a ticket only this server can open, never the key.
    const { git: settings, own } = await machineGitConfig(session, "https://app");
    expect(settings + own).not.toContain(KEY);
    expect(openGitTicket(/x-pervestiga-git: ([^"]+)/.exec(own)![1]!)).toMatchObject({ a: KEY, own: true });
    expect(openGitTicket(/x-pervestiga-git: ([^"]+)/.exec(settings)![1]!)).not.toHaveProperty("own");
    expect(settings).toContain("name = Ada");
    expect(openGitTicket(/x-pervestiga-git: ([^"]+)/.exec(settings)![1]!)).toMatchObject({ a: KEY, repos: ["ada/new-one", "ada/old"] });
    await disallow(session, "Ada/old");
    expect((await status(session)).repos).toEqual(["ada/new-one"]);
    await disconnect(session);
    expect((await status(session)).connected).toBe(false);
    expect((await machineGitConfig(session, "https://app")).own).not.toContain("insteadOf");
  });
  it("a GitHub App: signs in, has the repositories picked, and ends where it began", async () => {
    vi.stubEnv("GITHUB_CLIENT_ID", "id");
    vi.stubEnv("GITHUB_CLIENT_SECRET", "secret");
    vi.stubEnv("GITHUB_APP_SLUG", "pervestiga");
    const page = "https://github.com/apps/pervestiga/installations/new";
    const { mustChoose } = await import("@/lib/server/github");
    const plain = globalThis.fetch;
    let picked = 0;
    vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => (url.includes("/user/installations") ? new Response(JSON.stringify({ total_count: picked })) : plain(url, init)));
    const grant = { a: KEY, u: "Ada", id: 7 };
    expect(await mustChoose(grant)).toBe(page);
    picked = 1;
    expect(await mustChoose(grant)).toBeNull();
    await saveGrant(session, grant);
    expect(await status(session)).toMatchObject({ signIn: true, choose: page });
    await saveGrant(session, { ...grant, a: "ghp_pasted" });
    vi.stubGlobal("fetch", plain);
    const { GET } = await import("@/app/api/github/installed/route");
    const back = (kept?: object) => GET(new Request("https://app/api/github/installed?installation_id=1&setup_action=install", { headers: kept ? { cookie: `pv_github_connect=${encodeURIComponent(JSON.stringify(kept))}` } : {} }));
    expect(back({ next: "/n/1" }).headers.get("location")).toBe("https://app/n/1?github=connected");
    expect(back({ next: "https://evil.com" }).headers.get("location")).toBe("https://app/?github=connected");
    const app = { uid: "u", nonce: "n".repeat(20) };
    const to = await back({ app, grant: seal(JSON.stringify(grant)) }).text();
    expect(to).toContain("pervestiga://connected");
    expect(to).not.toContain(KEY);
    expect(await back({ app }).text()).toContain("error=expired");
    expect(await back().text()).toContain("Repository access updated");
    vi.unstubAllEnvs();
    process.env.KEY_ENCRYPTION_SECRET ??= "a".repeat(64);
  });
  it("gives the key to the app's own sign-in only, never to a page", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://localhost:9");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "x");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "x");
    const { GET } = await import("@/app/api/github/token/route");
    expect((await GET(new Request("https://app/api/github/token", { headers: { cookie: "sb=1" } }))).status).toBe(403);
  });
});

const run = (cmd: string, cwd: string, env: Record<string, string> = {}) =>
  new Promise<{ code: number; out: string }>((done) =>
    execFile("bash", ["-c", cmd], { cwd, env: { PATH: process.env.PATH!, LANG: "C.UTF-8", HOME: cwd, GIT_TERMINAL_PROMPT: "0", GIT_CONFIG_GLOBAL: "/dev/null", no_proxy: "*", ...env } as unknown as NodeJS.ProcessEnv }, (e, out, err) => done({ code: e ? Number(e.code ?? 1) : 0, out: out + err })),
  );
const body = async (r: IncomingMessage) => {
  const parts: Buffer[] = [];
  for await (const c of r) parts.push(c as Buffer);
  return Buffer.concat(parts);
};
const listen = async (on: (q: IncomingMessage, a: ServerResponse) => void) => {
  const s = createServer(on);
  await new Promise<void>((ok) => s.listen(0, "127.0.0.1", ok));
  return { s, at: `http://127.0.0.1:${(s.address() as AddressInfo).port}` };
};

describe("saving a folder", () => {
  let root = "", hub = "", gate = "";
  const servers: Server[] = [];
  const seen: { auth?: string }[] = [];
  const realFetch = globalThis.fetch;

  beforeAll(async () => {
    process.env.KEY_ENCRYPTION_SECRET ??= "a".repeat(64);
    root = mkdtempSync(join(tmpdir(), "pv-github-"));
    // github.com, as far as git can tell: git's own server program.
    const backend = `${(await run("git --exec-path", root)).out.trim()}/git-http-backend`;
    const g = await listen(async (q, a) => {
      seen.push({ auth: q.headers.authorization });
      const u = new URL(q.url!, "http://x");
      const p = spawn(backend, { env: { PATH: process.env.PATH!, GIT_PROJECT_ROOT: join(root, "hub"), GIT_HTTP_EXPORT_ALL: "1", PATH_INFO: u.pathname, QUERY_STRING: u.search.slice(1), REQUEST_METHOD: q.method!, CONTENT_TYPE: q.headers["content-type"] ?? "", REMOTE_USER: "ada", HTTP_CONTENT_ENCODING: String(q.headers["content-encoding"] ?? ""), GIT_PROTOCOL: String(q.headers["git-protocol"] ?? "") } as unknown as NodeJS.ProcessEnv });
      p.stdin.on("error", () => {}); // it can answer before it has read everything
      p.stdin.end(await body(q));
      const out: Buffer[] = [];
      p.stdout.on("data", (c: Buffer) => out.push(c));
      p.on("close", () => {
        const all = Buffer.concat(out);
        const cut = all.indexOf("\r\n\r\n");
        for (const l of all.subarray(0, cut).toString().split("\r\n")) {
          const [k, v] = l.split(": ") as [string, string];
          if (k === "Status") a.statusCode = parseInt(v);
          else a.setHeader(k, v);
        }
        a.end(all.subarray(cut + 4));
      });
    });
    hub = g.at;
    vi.stubGlobal("fetch", (to: string, init: RequestInit) => realFetch(to.replace("https://github.com", hub), init));
    const route = await import("@/app/api/git/[...path]/route");
    const w = await listen(async (q, a) => {
      const post = q.method === "POST";
      const sent = post ? new Uint8Array(await body(q)) : null;
      if (sent && sent.length > 4_500_000) return void a.writeHead(413).end("Request Entity Too Large"); // the host's own limit
      const r = await (post ? route.POST : route.GET)(new Request(`http://app${q.url}`, { method: q.method, headers: q.headers as Record<string, string>, ...(sent ? { body: sent } : {}) }));
      a.writeHead(r.status, Object.fromEntries(r.headers));
      a.end(Buffer.from(await r.arrayBuffer()));
    });
    gate = `${w.at}/api/git`;
    servers.push(g.s, w.s);
  });
  afterAll(() => {
    vi.unstubAllGlobals();
    servers.forEach((s) => s.close());
    rmSync(root, { recursive: true, force: true });
  });
  beforeEach(async () => {
    rmSync(join(root, "hub"), { recursive: true, force: true });
    rmSync(join(root, "work"), { recursive: true, force: true });
    mkdirSync(join(root, "hub/ada"), { recursive: true });
    mkdirSync(join(root, "work/My folder"), { recursive: true });
    await run("git init -q --bare -b main hub/ada/notes.git", root);
    seen.length = 0;
  });

  const save = (repos = ["ada/notes"], x = Date.now() + 60_000, own?: true) => {
    const settings = join(root, "gitconfig");
    writeFileSync(settings, gitConfig({ base: gate, ticket: seal(JSON.stringify({ a: KEY, repos, x, own })), user: { login: "Ada", id: 7 } }));
    return run(saveScript({ folder: join(root, "work/My folder"), repo: "ada/notes", message: "Ada's first save" }), root, { GIT_CONFIG_SYSTEM: settings });
  };
  const there = (path: string) => run(`git -C hub/ada/notes.git show main:${path}`, root).then((r) => (r.code ? null : r.out));
  const put = (name: string, text: string) => writeFileSync(join(root, "work/My folder", name), text);

  it("without a connection, git says how to connect; a public one needs none", async () => {
    const settings = join(root, "alone");
    writeFileSync(settings, gitConfig(null));
    const fill = (host: string) => run(`printf 'protocol=https\\nhost=${host}\\n\\n' | GIT_TERMINAL_PROMPT=0 git credential fill`, root, { GIT_CONFIG_SYSTEM: settings });
    expect((await fill("github.com")).out).toContain("not connected yet");
    expect((await fill("example.com")).out).not.toContain("Pervestiga");
  });

  it("starts a repository, and saves again only what changed", async () => {
    put("a.txt", "one\n");
    put(".env", "SECRET=1\n");
    const first = await save();
    expect(first).toMatchObject({ code: 0, out: expect.stringContaining("Saved to github.com/ada/notes") as string });
    expect(await there("a.txt")).toBe("one\n");
    expect(await there(".env")).toBeNull();
    put("a.txt", "two\n");
    expect((await save()).code).toBe(0);
    expect(await there("a.txt")).toBe("two\n");
    expect((await save()).code).toBe(0); // nothing new: still fine
    expect((await run("git -C hub/ada/notes.git log --format=%an,%ae,%s", root)).out.trim().split("\n")).toEqual(Array(2).fill("Ada,7+Ada@users.noreply.github.com,Ada's first save"));
    // The key went to GitHub, and nowhere on the machine.
    expect(seen.every((s) => s.auth === `Basic ${Buffer.from(`x-access-token:${KEY}`).toString("base64")}`)).toBe(true);
    expect((await run(`grep -r "${KEY}" work gitconfig`, root)).code).toBe(1);
  });

  it("adds to what is on GitHub, never over it", async () => {
    await run(`git clone -q hub/ada/notes.git other && cd other && git config user.name B && git config user.email b@b && mkdir d && echo readme > README.md && echo there > a.txt && echo x > d/x && git add -A && git commit -qm there && git push -q origin HEAD:main`, root);
    put("b.txt", "mine\n");
    const r = await save();
    expect(r, r.out).toMatchObject({ code: 0 });
    expect([await there("README.md"), await there("a.txt"), await there("b.txt")]).toEqual(["readme\n", "there\n", "mine\n"]);
    expect(existsSync(join(root, "work/My folder/README.md"))).toBe(true); // brought in
    // Both sides moved on, in different files: brought together.
    await run("cd other && git pull -q origin main && echo more >> README.md && git commit -qam more && git push -q origin HEAD:main", root);
    put("b.txt", "mine 2\n");
    expect((await save()).code).toBe(0);
    expect([await there("README.md"), await there("b.txt")]).toEqual(["readme\nmore\n", "mine 2\n"]);
    // The same line changed on both: nothing is sent, and theirs stays as they left it.
    await run("cd other && git pull -q origin main && echo theirs > b.txt && git commit -qam theirs && git push -q origin HEAD:main", root);
    put("b.txt", "mine 3\n");
    const clash = await save();
    expect(clash.code).toBe(1);
    expect(clash.out).toContain("nothing was sent");
    expect(readFileSync(join(root, "work/My folder/b.txt"), "utf8")).toBe("mine 3\n");
    expect(await there("b.txt")).toBe("theirs\n");
    rmSync(join(root, "other"), { recursive: true, force: true });
  });

  it("says when there is too much for the cloud, and saves once the large file is out", async () => {
    put("a.txt", "one\n");
    writeFileSync(join(root, "work/My folder/big.bin"), randomBytes(5_000_000));
    const r = await save();
    expect(r.code).toBe(1);
    expect(r.out.trim().split("\n").pop()).toContain("more than 4 MB to send");
    rmSync(join(root, "work/My folder/big.bin"));
    const again = await save();
    expect(again, again.out).toMatchObject({ code: 0 });
    expect(await there("a.txt")).toBe("one\n");
  });

  it("refuses a repository the user hasn't said yes to, and an old ticket", async () => {
    put("a.txt", "one\n");
    const no = await save(["ada/other"]);
    expect(no.code).toBe(1);
    expect(no.out).toContain("Nothing was sent: the user hasn't said yet");
    expect(await there("a.txt")).toBeNull();
    expect((await save(["ada/notes"], Date.now() - 1)).code).toBe(1);
    expect(await there("a.txt")).toBeNull();
    // What the user runs themselves is up to them.
    expect((await save([], undefined, true)).code).toBe(0);
    expect(await there("a.txt")).toBe("one\n");
  });
});
